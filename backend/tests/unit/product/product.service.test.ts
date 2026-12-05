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
    findRestaurantById: jest.fn(),
}));

jest.mock("../../../src/app/product/repository/product.repository", () => ({
    createProduct: jest.fn(),
    findProductById: jest.fn(),
    findProductsByBranch: jest.fn(),
    findProductsByRestaurant: jest.fn(),
    findProductsByBranchAndIds: jest.fn(),
    updateProduct: jest.fn(),
}));

jest.mock("../../../src/app/product/repository/category.repository", () => ({
    findCategoryByName: jest.fn(),
    findCategoriesByRestaurant: jest.fn(),
    createCategory: jest.fn(),
}));

jest.mock("../../../src/app/product/repository/product-branch-details.repository", () => ({
    bulkUpdateStock: jest.fn(),
    lockBranchDetails: jest.fn(),
    updateBranchDetails: jest.fn(),
}));

jest.mock("../../../src/lib/events/outbox.repo", () => ({
    insertOutboxEvent: jest.fn(),
    insertOutboxEvents: jest.fn(),
}));

import {findRestaurantById} from "../../../src/app/restaurant/repository/restaurant.repo";
import {
    createProduct,
    findProductById,
    findProductsByBranchAndIds,
    updateProduct,
} from "../../../src/app/product/repository/product.repository";
import {findCategoryByName, createCategory} from "../../../src/app/product/repository/category.repository";
import {
    bulkUpdateStock,
    lockBranchDetails,
    updateBranchDetails,
} from "../../../src/app/product/repository/product-branch-details.repository";
import {insertOutboxEvent, insertOutboxEvents} from "../../../src/lib/events/outbox.repo";
import {EVENT_TYPES} from "../../../src/lib/events/event-types";
import {ProductService} from "../../../src/app/product/service/product.service";
import {Product} from "../../../src/app/product/entity/product.entity";
import {ProductBranchDetails} from "../../../src/app/product/entity/product-branch-details.entity";
import {InvalidReserveItemsError, ProductNotFoundError} from "../../../src/app/product/errors";
import {UnAuthorisedError} from "../../../src/lib/auth/errors";
import {SystemRole} from "../../../src/app/user/enums";

const findRestaurantByIdMock = findRestaurantById as jest.Mock;
const createProductMock = createProduct as jest.Mock;
const findProductByIdMock = findProductById as jest.Mock;
const findByBranchAndIdsMock = findProductsByBranchAndIds as jest.Mock;
const updateProductMock = updateProduct as jest.Mock;
const findCategoryByNameMock = findCategoryByName as jest.Mock;
const createCategoryMock = createCategory as jest.Mock;
const bulkUpdateStockMock = bulkUpdateStock as jest.Mock;
const lockBranchDetailsMock = lockBranchDetails as jest.Mock;
const updateBranchDetailsMock = updateBranchDetails as jest.Mock;
const insertOutboxEventMock = insertOutboxEvent as jest.Mock;
const insertOutboxEventsMock = insertOutboxEvents as jest.Mock;

function makeProduct(overrides: Partial<Product> = {}): Product {
    return new Product({
        id: 50,
        name: "Smash Burger",
        description: "Double patty",
        restaurantId: 10,
        categoryId: 3,
        ...overrides,
    });
}

describe("ProductService", () => {
    let service: ProductService;

    beforeEach(() => {
        jest.clearAllMocks();
        service = new ProductService();
    });

    describe("create", () => {
        it("forbids non-owner restaurant users", async () => {
            findRestaurantByIdMock.mockResolvedValue({id: 10, ownerId: 5});

            await expect(
                service.create(10, 99, SystemRole.RESTAURANT_USER, {name: "Burger"}),
            ).rejects.toBe(UnAuthorisedError);
        });

        it("creates missing category on the fly and links its id", async () => {
            findRestaurantByIdMock.mockResolvedValue({id: 10, ownerId: 5});
            findCategoryByNameMock.mockResolvedValue(undefined);
            createCategoryMock.mockResolvedValue({id: 12, name: "Burgers"});
            createProductMock.mockResolvedValue(makeProduct({categoryId: 12}));

            await service.create(10, 5, SystemRole.RESTAURANT_USER, {name: "Smash Burger", categoryName: "Burgers"});

            expect(createCategoryMock).toHaveBeenCalledWith(10, "Burgers");
            expect(createProductMock).toHaveBeenCalledWith(expect.objectContaining({categoryId: 12}));
        });
    });

    describe("findById & findByBranchAndIds", () => {
        it("throws ProductNotFoundError when product does not exist", async () => {
            findProductByIdMock.mockResolvedValue(undefined);

            await expect(service.findById(999)).rejects.toBe(ProductNotFoundError);
        });

        it("short-circuits empty productIds without querying", async () => {
            await expect(service.findByBranchAndIds(1, [])).resolves.toEqual([]);
            expect(findByBranchAndIdsMock).not.toHaveBeenCalled();
        });
    });

    describe("update", () => {
        it("updates product metadata without opening a branch transaction when branchId is absent", async () => {
            findProductByIdMock.mockResolvedValue(makeProduct());
            findRestaurantByIdMock.mockResolvedValue({id: 10, ownerId: 5});
            updateProductMock.mockResolvedValue(makeProduct({name: "Updated"}));

            const res = await service.update(50, 5, SystemRole.RESTAURANT_USER, {name: "Updated"});

            expect(res.branchDetails).toBeUndefined();
            expect(updateBranchDetailsMock).not.toHaveBeenCalled();
        });

        it("emits both price and stock outbox events when price and stock change on a branch", async () => {
            findProductByIdMock.mockResolvedValue(makeProduct());
            findRestaurantByIdMock.mockResolvedValue({id: 10, ownerId: 5});
            updateProductMock.mockResolvedValue(makeProduct());
            updateBranchDetailsMock.mockResolvedValue(new ProductBranchDetails({
                id: 1,
                branchId: 20,
                productId: 50,
                price: 15000,
                stock: 25,
                isAvailable: true,
            }));

            await service.update(50, 5, SystemRole.RESTAURANT_USER, {
                price: 15000,
                stock: 25,
                isAvailable: true,
            }, 20);

            expect(insertOutboxEventMock).toHaveBeenCalledWith(mockTrx, expect.objectContaining({
                eventType: EVENT_TYPES.PRODUCT_PRICE_CHANGED,
                payload: {branchId: 20, productId: 50, newPrice: 15000},
            }));
            expect(insertOutboxEventMock).toHaveBeenCalledWith(mockTrx, expect.objectContaining({
                eventType: EVENT_TYPES.PRODUCT_STOCK_CHANGED,
                payload: {branchId: 20, productId: 50, newStock: 25, isAvailable: true},
            }));
            expect(mockTrx.commit).toHaveBeenCalledTimes(1);
        });
    });

    describe("reserveStock", () => {
        it("rejects non-positive or non-integer quantities before opening a transaction", async () => {
            await expect(service.reserveStock(20, [{productId: 50, quantity: 0}])).rejects.toBe(InvalidReserveItemsError);
            await expect(service.reserveStock(20, [{productId: 50, quantity: 1.5}])).rejects.toBe(InvalidReserveItemsError);
            expect(lockBranchDetailsMock).not.toHaveBeenCalled();
        });

        it("rolls back the whole basket on unavailable or understocked items", async () => {
            lockBranchDetailsMock.mockResolvedValue([
                new ProductBranchDetails({id: 1, branchId: 20, productId: 50, price: 100, stock: 5, isAvailable: true}),
                new ProductBranchDetails({id: 2, branchId: 20, productId: 51, price: 100, stock: 1, isAvailable: true}),
                new ProductBranchDetails({id: 3, branchId: 20, productId: 52, price: 100, stock: 10, isAvailable: false}),
            ]);

            await expect(service.reserveStock(20, [
                {productId: 50, quantity: 2},
                {productId: 51, quantity: 3},
                {productId: 52, quantity: 1},
                {productId: 99, quantity: 1},
            ])).rejects.toMatchObject({
                statusCode: 409,
                message: expect.stringContaining("OutOfStock"),
            });

            expect(bulkUpdateStockMock).not.toHaveBeenCalled();
            expect(insertOutboxEventsMock).not.toHaveBeenCalled();
            expect(mockTrx.rollback).toHaveBeenCalledTimes(1);
        });

        it("decrements stock and bulk-inserts outbox events when all items are available", async () => {
            lockBranchDetailsMock.mockResolvedValue([
                new ProductBranchDetails({id: 1, branchId: 20, productId: 50, price: 100, stock: 5, isAvailable: true}),
                new ProductBranchDetails({id: 2, branchId: 20, productId: 51, price: 100, stock: 4, isAvailable: true}),
            ]);

            const res = await service.reserveStock(20, [
                {productId: 50, quantity: 2},
                {productId: 51, quantity: 4},
            ]);

            expect(res).toEqual({
                ok: true,
                applied: [
                    {productId: 50, newStock: 3},
                    {productId: 51, newStock: 0},
                ],
            });
            expect(bulkUpdateStockMock).toHaveBeenCalledWith(mockTrx, 20, res.applied);
            expect(insertOutboxEventsMock).toHaveBeenCalledWith(mockTrx, [
                expect.objectContaining({
                    eventType: EVENT_TYPES.PRODUCT_STOCK_CHANGED,
                    payload: {branchId: 20, productId: 50, newStock: 3},
                }),
                expect.objectContaining({
                    eventType: EVENT_TYPES.PRODUCT_STOCK_CHANGED,
                    payload: {branchId: 20, productId: 51, newStock: 0},
                }),
            ]);
            expect(mockTrx.commit).toHaveBeenCalledTimes(1);
        });
    });

    describe("releaseStock", () => {
        it("increments known products and skips unknown ones without failing", async () => {
            lockBranchDetailsMock.mockResolvedValue([
                new ProductBranchDetails({id: 1, branchId: 20, productId: 50, price: 100, stock: 3, isAvailable: true}),
            ]);

            const res = await service.releaseStock(20, [
                {productId: 50, quantity: 2},
                {productId: 999, quantity: 1},
            ]);

            expect(res).toEqual({
                ok: true,
                applied: [{productId: 50, newStock: 5}],
            });
            expect(bulkUpdateStockMock).toHaveBeenCalledWith(mockTrx, 20, [{productId: 50, newStock: 5}]);
            expect(mockTrx.commit).toHaveBeenCalledTimes(1);
        });

        it("skips SQL updates and outbox writes when no products match", async () => {
            lockBranchDetailsMock.mockResolvedValue([]);

            const res = await service.releaseStock(20, [{productId: 999, quantity: 1}]);

            expect(res).toEqual({ok: true, applied: []});
            expect(bulkUpdateStockMock).not.toHaveBeenCalled();
            expect(insertOutboxEventsMock).not.toHaveBeenCalled();
            expect(mockTrx.commit).toHaveBeenCalledTimes(1);
        });
    });
});
