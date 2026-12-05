const mockTrx = {
    commit: jest.fn(),
    rollback: jest.fn(),
};

jest.mock("../../../src/lib/knex/knex", () => ({
    db: {
        transaction: jest.fn(() => Promise.resolve(mockTrx)),
    },
}));

jest.mock("../../../src/app/branch/repository/branch.repository", () => ({
    findNearbyBranches: jest.fn(),
    createBranch: jest.fn(),
    findBranchesByRestaurant: jest.fn(),
    findBranchById: jest.fn(),
    findBranchesByIds: jest.fn(),
    updateBranch: jest.fn(),
    updateBranchStatus: jest.fn(),
}));

jest.mock("../../../src/app/restaurant/repository/restaurant.repo", () => ({
    findRestaurantById: jest.fn(),
    findRestaurantsByIds: jest.fn(),
}));

jest.mock("../../../src/lib/events/outbox.repo", () => ({
    insertOutboxEvent: jest.fn(),
}));

jest.mock("../../../src/lib/cache/init", () => ({
    cacheProvider: {
        del: jest.fn(),
    },
}));

import {
    createBranch,
    findBranchById,
    findBranchesByIds,
    updateBranch,
    updateBranchStatus,
} from "../../../src/app/branch/repository/branch.repository";
import {findRestaurantById, findRestaurantsByIds} from "../../../src/app/restaurant/repository/restaurant.repo";
import {insertOutboxEvent} from "../../../src/lib/events/outbox.repo";
import {EVENT_TYPES} from "../../../src/lib/events/event-types";
import {cacheProvider} from "../../../src/lib/cache/init";
import {BranchService} from "../../../src/app/branch/service/branch.service";
import {Branch} from "../../../src/app/branch/entity/branch.entity";
import {Currency} from "../../../src/app/branch/enums";
import {BranchNotFoundError} from "../../../src/app/branch/errors";
import {RestaurantNotFoundError} from "../../../src/app/restaurant/errors";
import {RestaurantStatus} from "../../../src/app/restaurant/enums";
import {UnAuthorisedError} from "../../../src/lib/auth/errors";
import {SystemRole} from "../../../src/app/user/enums";

const createBranchMock = createBranch as jest.Mock;
const findBranchByIdMock = findBranchById as jest.Mock;
const findBranchesByIdsMock = findBranchesByIds as jest.Mock;
const updateBranchMock = updateBranch as jest.Mock;
const updateBranchStatusMock = updateBranchStatus as jest.Mock;
const findRestaurantByIdMock = findRestaurantById as jest.Mock;
const findRestaurantsByIdsMock = findRestaurantsByIds as jest.Mock;
const insertOutboxMock = insertOutboxEvent as jest.Mock;
const cacheDelMock = cacheProvider.del as jest.Mock;

function makeBranch(overrides: Partial<Branch> = {}): Branch {
    return new Branch({
        id: 20,
        restaurantId: 10,
        countryCode: "EG",
        addressText: "10 Zamalek St",
        label: "Zamalek",
        lat: 30.06,
        lng: 31.22,
        isActive: true,
        opensAt: "09:00:00",
        closesAt: "23:00:00",
        acceptOrders: true,
        deliveryRadius: 5,
        deliveryFee: 2500,
        currency: Currency.EGP,
        commission: 12,
        ...overrides,
    });
}

describe("BranchService", () => {
    let service: BranchService;

    beforeEach(() => {
        jest.clearAllMocks();
        service = new BranchService();
    });

    describe("findByIdWithRestaurant & findByIdsWithRestaurant", () => {
        it("returns null when branch or restaurant does not exist", async () => {
            findBranchByIdMock.mockResolvedValue(undefined);
            await expect(service.findByIdWithRestaurant(99)).resolves.toBeNull();

            findBranchByIdMock.mockResolvedValue(makeBranch());
            findRestaurantByIdMock.mockResolvedValue(undefined);
            await expect(service.findByIdWithRestaurant(20)).resolves.toBeNull();
        });

        it("short-circuits empty batch lookup without hitting repositories", async () => {
            await expect(service.findByIdsWithRestaurant([])).resolves.toEqual([]);
            expect(findBranchesByIdsMock).not.toHaveBeenCalled();
        });

        it("joins branches with deduplicated restaurants and drops orphaned branches", async () => {
            findBranchesByIdsMock.mockResolvedValue([
                makeBranch({id: 1, restaurantId: 10}),
                makeBranch({id: 2, restaurantId: 10}),
                makeBranch({id: 3, restaurantId: 99}),
            ]);
            findRestaurantsByIdsMock.mockResolvedValue([
                {id: 10, ownerId: 5, status: RestaurantStatus.ACTIVE},
            ]);

            const result = await service.findByIdsWithRestaurant([1, 2, 3]);

            expect(findRestaurantsByIdsMock).toHaveBeenCalledWith([10, 99]);
            expect(result).toHaveLength(2);
            expect(result.map((r) => r.branch.id)).toEqual([1, 2]);
        });
    });

    describe("create", () => {
        const dto = {
            countryCode: "EG",
            label: "Maadi",
            addressText: "Road 9",
            lat: 29.96,
            lng: 31.25,
            opensAt: "10:00:00",
            closesAt: "22:00:00",
            deliveryRadius: 7,
            currency: Currency.EGP,
        };

        it("throws RestaurantNotFoundError when restaurant does not exist", async () => {
            findRestaurantByIdMock.mockResolvedValue(undefined);

            await expect(service.create(10, 5, SystemRole.RESTAURANT_USER, dto)).rejects.toBe(RestaurantNotFoundError);
        });

        it("forbids non-owner restaurant users", async () => {
            findRestaurantByIdMock.mockResolvedValue({id: 10, ownerId: 5});

            await expect(service.create(10, 77, SystemRole.RESTAURANT_USER, dto)).rejects.toBe(UnAuthorisedError);
        });

        it("creates branch inactive with zero commission and acceptOrders enabled", async () => {
            findRestaurantByIdMock.mockResolvedValue({id: 10, ownerId: 5});
            createBranchMock.mockImplementation(async (b: Partial<Branch>) => makeBranch(b));

            await service.create(10, 5, SystemRole.RESTAURANT_USER, dto);

            expect(createBranchMock).toHaveBeenCalledWith(expect.objectContaining({
                restaurantId: 10,
                isActive: false,
                commission: 0,
                acceptOrders: true,
            }));
        });
    });

    describe("update", () => {
        it("updates branch, records branch.updated outbox event, and invalidates internal cache", async () => {
            findBranchByIdMock.mockResolvedValue(makeBranch({id: 20, restaurantId: 10}));
            findRestaurantByIdMock.mockResolvedValue({id: 10, ownerId: 5});
            updateBranchMock.mockResolvedValue(makeBranch({id: 20, label: "New Label"}));

            const updated = await service.update(20, 5, SystemRole.RESTAURANT_USER, {label: "New Label"});

            expect(insertOutboxMock).toHaveBeenCalledWith(mockTrx, {
                aggregateType: "restaurant_branches",
                aggregateId: 20,
                eventType: EVENT_TYPES.BRANCH_UPDATED,
                payload: {branchId: 20},
            });
            expect(mockTrx.commit).toHaveBeenCalledTimes(1);
            expect(cacheDelMock).toHaveBeenCalledWith("GET:/api/internal/branches/20");
            expect(updated.label).toBe("New Label");
        });

        it("rolls back and skips cache invalidation when update fails", async () => {
            findBranchByIdMock.mockResolvedValue(makeBranch({id: 20, restaurantId: 10}));
            findRestaurantByIdMock.mockResolvedValue({id: 10, ownerId: 5});
            updateBranchMock.mockRejectedValueOnce(new Error("boom"));

            await expect(service.update(20, 5, SystemRole.RESTAURANT_USER, {label: "Fail"})).rejects.toThrow("boom");
            expect(mockTrx.rollback).toHaveBeenCalledTimes(1);
            expect(cacheDelMock).not.toHaveBeenCalled();
        });
    });

    describe("updateStatus", () => {
        it("forbids non-admin callers and missing branches", async () => {
            await expect(service.updateStatus(20, SystemRole.RESTAURANT_USER, {isActive: true})).rejects.toBe(UnAuthorisedError);

            findBranchByIdMock.mockResolvedValue(undefined);
            await expect(service.updateStatus(20, SystemRole.SYSTEM_ADMIN, {isActive: true})).rejects.toBe(BranchNotFoundError);
        });

        it("emits branch.deactivated when isActive is set to false", async () => {
            findBranchByIdMock.mockResolvedValue(makeBranch({id: 20}));
            updateBranchStatusMock.mockResolvedValue(makeBranch({id: 20, isActive: false}));

            await service.updateStatus(20, SystemRole.SYSTEM_ADMIN, {isActive: false});

            expect(insertOutboxMock).toHaveBeenCalledWith(mockTrx, expect.objectContaining({
                eventType: EVENT_TYPES.BRANCH_DEACTIVATED,
                payload: {branchId: 20},
            }));
            expect(cacheDelMock).toHaveBeenCalledWith("GET:/api/internal/branches/20");
        });

        it("emits branch.updated when activating or changing commission", async () => {
            findBranchByIdMock.mockResolvedValue(makeBranch({id: 20}));
            updateBranchStatusMock.mockResolvedValue(makeBranch({id: 20, isActive: true, commission: 15}));

            await service.updateStatus(20, SystemRole.SYSTEM_ADMIN, {isActive: true, commission: 15});

            expect(insertOutboxMock).toHaveBeenCalledWith(mockTrx, expect.objectContaining({
                eventType: EVENT_TYPES.BRANCH_UPDATED,
            }));
        });
    });
});
