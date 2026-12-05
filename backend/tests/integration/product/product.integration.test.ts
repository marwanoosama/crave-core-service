jest.mock("../../../src/lib/email/init", () => ({
    emailProvider: require("../../helpers/stubs/email-stub").emailStub,
}));

jest.mock("../../../src/lib/cache/init", () => ({
    cacheProvider: require("../../helpers/stubs/cache-stub").cacheStub,
}));

import request from "supertest";
import {createApp} from "../../../src/app";
import {truncateAll} from "../../helpers/db";
import {db} from "../../../src/lib/knex/knex";
import {EVENT_TYPES} from "../../../src/lib/events/event-types";
import {
    internalHeaders,
    seedBranch,
    seedProductWithStock,
    seedRestaurantWithOwner,
} from "../../helpers/fixtures";

const app = createApp();

describe("Product & Stock Reservation API", () => {
    beforeEach(async () => {
        await truncateAll();
    });

    it("creates product, auto-populates branch details via DB trigger, updates price/stock, and emits outbox events", async () => {
        const {restaurantId, ownerCookie} = await seedRestaurantWithOwner();
        const branch = await seedBranch(restaurantId);

        const createRes = await request(app)
            .post(`/api/restaurants/${restaurantId}/products`)
            .set("Cookie", ownerCookie)
            .send({
                name: "Crispy Chicken",
                description: "Spicy",
                categoryName: "Sandwiches",
            });
        expect(createRes.statusCode).toBe(201);
        const productId = Number(createRes.body.data.product.id);

        const triggerRow = await db("product_branch_details")
            .where({branch_id: branch.id, product_id: productId})
            .first();
        expect(triggerRow).toMatchObject({
            price: 0,
            stock: 0,
            is_available: false,
        });

        const patchRes = await request(app)
            .patch(`/api/products/${productId}?branchId=${branch.id}`)
            .set("Cookie", ownerCookie)
            .send({price: 18500, stock: 12, isAvailable: true});
        expect(patchRes.statusCode).toBe(200);

        const categoriesRes = await request(app).get(`/api/restaurants/${restaurantId}/categories`);
        expect(categoriesRes.statusCode).toBe(200);
        expect(categoriesRes.body.data[0].name).toBe("Sandwiches");

        const branchProducts = await request(app).get(`/api/branches/${branch.id}/products`);
        expect(branchProducts.statusCode).toBe(200);
        expect(branchProducts.body.data[0]).toMatchObject({
            name: "Crispy Chicken",
            categoryName: "Sandwiches",
            price: 18500,
            stock: 12,
            isAvailable: true,
        });

        const internalProducts = await request(app)
            .get(`/api/internal/branches/${branch.id}/products?ids=${productId}`)
            .set(internalHeaders());
        expect(internalProducts.statusCode).toBe(200);
        expect(internalProducts.body.data[0]).toMatchObject({
            price: 18500,
            stock: 12,
            isAvailable: true,
        });

        const outboxTypes = await db("events_outbox").pluck("event_type");
        expect(outboxTypes).toEqual(expect.arrayContaining([
            EVENT_TYPES.PRODUCT_PRICE_CHANGED,
            EVENT_TYPES.PRODUCT_STOCK_CHANGED,
        ]));
    });

    it("rolls back the entire basket and writes zero outbox events when any item is out of stock", async () => {
        const {restaurantId} = await seedRestaurantWithOwner();
        const branch = await seedBranch(restaurantId);
        const p1 = await seedProductWithStock(restaurantId, branch.id, {stock: 5});
        const p2 = await seedProductWithStock(restaurantId, branch.id, {stock: 1});

        const res = await request(app)
            .post(`/api/internal/branches/${branch.id}/reserve-stock`)
            .set(internalHeaders())
            .send({
                items: [
                    {productId: p1.productId, quantity: 3},
                    {productId: p2.productId, quantity: 2},
                ],
            });

        expect(res.statusCode).toBe(409);

        const rows = await db("product_branch_details")
            .where({branch_id: branch.id})
            .orderBy("product_id", "asc");
        expect(rows.map((r: {stock: number}) => r.stock)).toEqual([5, 1]);

        const outboxCount = await db("events_outbox").count("* as n").first();
        expect(Number(outboxCount?.n)).toBe(0);
    });

    it("serializes concurrent reserve-stock requests with FOR UPDATE so stock never underflows, then releases stock", async () => {
        const {restaurantId} = await seedRestaurantWithOwner();
        const branch = await seedBranch(restaurantId);
        const p = await seedProductWithStock(restaurantId, branch.id, {stock: 3});

        const [r1, r2] = await Promise.all([
            request(app)
                .post(`/api/internal/branches/${branch.id}/reserve-stock`)
                .set(internalHeaders())
                .send({items: [{productId: p.productId, quantity: 2}]}),
            request(app)
                .post(`/api/internal/branches/${branch.id}/reserve-stock`)
                .set(internalHeaders())
                .send({items: [{productId: p.productId, quantity: 2}]}),
        ]);

        const statuses = [r1.statusCode, r2.statusCode].sort();
        expect(statuses).toEqual([200, 409]);

        const afterReserve = await db("product_branch_details")
            .where({branch_id: branch.id, product_id: p.productId})
            .first();
        expect(afterReserve.stock).toBe(1);

        const releaseRes = await request(app)
            .post(`/api/internal/branches/${branch.id}/release-stock`)
            .set(internalHeaders())
            .send({items: [{productId: p.productId, quantity: 2}]});
        expect(releaseRes.statusCode).toBe(200);
        expect(releaseRes.body.data.applied).toEqual([{productId: p.productId, newStock: 3}]);

        const afterRelease = await db("product_branch_details")
            .where({branch_id: branch.id, product_id: p.productId})
            .first();
        expect(afterRelease.stock).toBe(3);

        const outboxEvents = await db("events_outbox")
            .where({event_type: EVENT_TYPES.PRODUCT_STOCK_CHANGED});
        expect(outboxEvents).toHaveLength(2);
    });
});
