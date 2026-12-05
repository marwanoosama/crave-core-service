const mockTrx = {
    commit: jest.fn(),
    rollback: jest.fn(),
};

jest.mock("../../../src/lib/knex/knex", () => ({
    db: {
        transaction: jest.fn(() => Promise.resolve(mockTrx)),
    },
}));

jest.mock("../../../src/app/restaurant/repository/restaurant.repo", () => ({
    createRestaurant: jest.fn(),
    findAllRestaurants: jest.fn(),
    findRestaurantById: jest.fn(),
    updateRestaurant: jest.fn(),
    updateRestaurantStatus: jest.fn(),
}));

jest.mock("../../../src/lib/events/outbox.repo", () => ({
    insertOutboxEvent: jest.fn(),
}));

const mockCreateOwnerMember = jest.fn();
jest.mock("../../../src/lib/di/container", () => ({
    container: {
        resolve: jest.fn(() => ({createOwnerMember: mockCreateOwnerMember})),
    },
}));

import {
    createRestaurant,
    findAllRestaurants,
    findRestaurantById,
    updateRestaurant,
    updateRestaurantStatus,
} from "../../../src/app/restaurant/repository/restaurant.repo";
import {insertOutboxEvent} from "../../../src/lib/events/outbox.repo";
import {EVENT_TYPES} from "../../../src/lib/events/event-types";
import {RestaurantService} from "../../../src/app/restaurant/service/restaurant.service";
import {RestaurantEntity} from "../../../src/app/restaurant/entity/restaurant.entity";
import {RestaurantStatus} from "../../../src/app/restaurant/enums";
import {RestaurantNotFoundError} from "../../../src/app/restaurant/errors";
import {UnAuthorisedError} from "../../../src/lib/auth/errors";
import {SystemRole} from "../../../src/app/user/enums";
import {User} from "../../../src/app/user/entity/user.entity";

const createRestaurantMock = createRestaurant as jest.Mock;
const findAllMock = findAllRestaurants as jest.Mock;
const findByIdMock = findRestaurantById as jest.Mock;
const updateRestaurantMock = updateRestaurant as jest.Mock;
const updateStatusMock = updateRestaurantStatus as jest.Mock;
const insertOutboxMock = insertOutboxEvent as jest.Mock;

function makeRestaurant(overrides: Partial<RestaurantEntity> = {}): RestaurantEntity {
    return new RestaurantEntity({
        id: 10,
        ownerId: 2,
        name: "Burger Lab",
        logoURL: "",
        primaryCountry: "EG",
        status: RestaurantStatus.ACTIVE,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
        statusUpdatedAt: new Date("2026-01-01T00:00:00.000Z"),
        ...overrides,
    });
}

describe("RestaurantService", () => {
    let userService: {create: jest.Mock};
    let service: RestaurantService;

    beforeEach(() => {
        jest.clearAllMocks();
        userService = {create: jest.fn()};
        service = new RestaurantService(userService as never);
    });

    describe("createWithOwner", () => {
        const dto = {
            name: "Burger Lab",
            primaryCountry: "EG",
            owner: {
                email: "owner@burger.com",
                phone: "01012345678",
                name: "Owner",
                password: "Str0ng!Password",
            },
        };

        it("forbids non-admin callers", async () => {
            await expect(service.createWithOwner(SystemRole.RESTAURANT_USER, dto)).rejects.toBe(UnAuthorisedError);
            expect(userService.create).not.toHaveBeenCalled();
        });

        it("creates owner user, active restaurant, and owner member atomically for system_admin", async () => {
            userService.create.mockResolvedValue(new User({
                id: 2,
                email: dto.owner.email,
                phone: dto.owner.phone,
                name: dto.owner.name,
                systemRole: SystemRole.RESTAURANT_USER,
            }));
            createRestaurantMock.mockResolvedValue(makeRestaurant({status: RestaurantStatus.ACTIVE}));

            const result = await service.createWithOwner(SystemRole.SYSTEM_ADMIN, dto);

            expect(mockCreateOwnerMember).toHaveBeenCalledWith(10, 2, mockTrx);
            expect(mockTrx.commit).toHaveBeenCalledTimes(1);
            expect(result.restaurant.status).toBe(RestaurantStatus.ACTIVE);
            expect(result.owner.id).toBe(2);
        });

        it("rolls back transaction when member creation fails", async () => {
            userService.create.mockResolvedValue(new User({id: 2, email: dto.owner.email, systemRole: SystemRole.RESTAURANT_USER}));
            createRestaurantMock.mockResolvedValue(makeRestaurant());
            mockCreateOwnerMember.mockRejectedValueOnce(new Error("db error"));

            await expect(service.createWithOwner(SystemRole.SYSTEM_ADMIN, dto)).rejects.toThrow("db error");
            expect(mockTrx.rollback).toHaveBeenCalledTimes(1);
        });
    });

    describe("create", () => {
        it("creates self-registered restaurants in pending status", async () => {
            createRestaurantMock.mockImplementation(async (entity: RestaurantEntity) => entity);

            const result = await service.create(2, {name: "Pending Bistro", primaryCountry: "EG"}, mockTrx as never);

            expect(result.status).toBe(RestaurantStatus.PENDING);
        });
    });

    describe("findById & findAll", () => {
        it("throws RestaurantNotFoundError when missing", async () => {
            findByIdMock.mockResolvedValue(undefined);

            await expect(service.findById(404)).rejects.toBe(RestaurantNotFoundError);
        });

        it("paginates findAll results", async () => {
            findAllMock.mockResolvedValue([makeRestaurant({id: 1}), makeRestaurant({id: 2})]);

            const res = await service.findAll({limit: 1, sortBy: "createdAt", sortOrder: "desc"}, []);

            expect(res.data).toHaveLength(1);
            expect(res.meta.hasMore).toBe(true);
        });
    });

    describe("update", () => {
        it("throws UnAuthorisedError when caller is neither owner nor system_admin", async () => {
            findByIdMock.mockResolvedValue(makeRestaurant({ownerId: 2}));

            await expect(service.update(10, 99, SystemRole.RESTAURANT_USER, {name: "New"})).rejects.toBe(UnAuthorisedError);
            expect(updateRestaurantMock).not.toHaveBeenCalled();
        });

        it("allows the owner to update their restaurant", async () => {
            findByIdMock.mockResolvedValue(makeRestaurant({ownerId: 2}));
            updateRestaurantMock.mockResolvedValue(makeRestaurant({name: "Renamed"}));

            const updated = await service.update(10, 2, SystemRole.RESTAURANT_USER, {name: "Renamed"});

            expect(updated.name).toBe("Renamed");
        });
    });

    describe("updateStatus", () => {
        it("forbids non-admin callers", async () => {
            await expect(
                service.updateStatus(10, SystemRole.RESTAURANT_USER, {status: RestaurantStatus.SUSPENDED}),
            ).rejects.toBe(UnAuthorisedError);
        });

        it("inserts restaurant.suspended outbox event when suspending", async () => {
            findByIdMock.mockResolvedValue(makeRestaurant());
            updateStatusMock.mockResolvedValue(makeRestaurant({status: RestaurantStatus.SUSPENDED}));

            await service.updateStatus(10, SystemRole.SYSTEM_ADMIN, {status: RestaurantStatus.SUSPENDED});

            expect(insertOutboxMock).toHaveBeenCalledWith(mockTrx, {
                aggregateType: "restaurants",
                aggregateId: 10,
                eventType: EVENT_TYPES.RESTAURANT_SUSPENDED,
                payload: {restaurantId: 10},
            });
            expect(mockTrx.commit).toHaveBeenCalledTimes(1);
        });

        it("does not emit restaurant.suspended when activating", async () => {
            findByIdMock.mockResolvedValue(makeRestaurant({status: RestaurantStatus.PENDING}));
            updateStatusMock.mockResolvedValue(makeRestaurant({status: RestaurantStatus.ACTIVE}));

            await service.updateStatus(10, SystemRole.SYSTEM_ADMIN, {status: RestaurantStatus.ACTIVE});

            expect(insertOutboxMock).not.toHaveBeenCalled();
            expect(mockTrx.commit).toHaveBeenCalledTimes(1);
        });
    });
});
