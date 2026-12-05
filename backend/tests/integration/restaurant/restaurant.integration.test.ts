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
import {SystemRole} from "../../../src/app/user/enums";
import {RestaurantStatus} from "../../../src/app/restaurant/enums";
import {EVENT_TYPES} from "../../../src/lib/events/event-types";
import {authCookie, seedRestaurantWithOwner, seedUser} from "../../helpers/fixtures";

const app = createApp();

describe("Restaurant API", () => {
    beforeEach(async () => {
        await truncateAll();
    });

    it("lets system_admin create an active restaurant with owner and forbids non-admins", async () => {
        const admin = await seedUser({systemRole: SystemRole.SYSTEM_ADMIN});
        const customer = await seedUser({systemRole: SystemRole.CUSTOMER});
        const adminCookie = authCookie({userId: admin.id, role: SystemRole.SYSTEM_ADMIN, email: admin.email});
        const customerCookie = authCookie({userId: customer.id, role: SystemRole.CUSTOMER, email: customer.email});

        const payload = {
            name: "Koshary Palace",
            primaryCountry: "EG",
            owner: {
                email: "kp-owner@test.com",
                phone: "01099887766",
                name: "KP Owner",
                password: "Str0ng!Pass1",
            },
        };

        const forbidden = await request(app)
            .post("/api/restaurants")
            .set("Cookie", customerCookie)
            .send(payload);
        expect(forbidden.statusCode).toBe(403);

        const created = await request(app)
            .post("/api/restaurants")
            .set("Cookie", adminCookie)
            .send(payload);
        expect(created.statusCode).toBe(201);
        expect(created.body.data.restaurant.status).toBe(RestaurantStatus.ACTIVE);
    });

    it("lists with cursor pagination, gets by id, updates as owner, and writes outbox event on suspend", async () => {
        const r1 = await seedRestaurantWithOwner({name: "Alpha Diner", status: RestaurantStatus.ACTIVE});
        const r2 = await seedRestaurantWithOwner({name: "Beta Cafe", status: RestaurantStatus.PENDING});
        const admin = await seedUser({systemRole: SystemRole.SYSTEM_ADMIN});
        const adminCookie = authCookie({userId: admin.id, role: SystemRole.SYSTEM_ADMIN, email: admin.email});

        const listRes = await request(app).get("/api/restaurants?limit=1&status=active");
        expect(listRes.statusCode).toBe(200);
        expect(listRes.body.data).toHaveLength(1);
        expect(Number(listRes.body.data[0].id)).toBe(r1.restaurantId);

        const getRes = await request(app).get(`/api/restaurants/${r1.restaurantId}`);
        expect(getRes.statusCode).toBe(200);
        expect(getRes.body.data.name).toBe("Alpha Diner");

        const crossTenantUpdate = await request(app)
            .patch(`/api/restaurants/${r1.restaurantId}`)
            .set("Cookie", r2.ownerCookie)
            .send({name: "Blocked"});
        expect(crossTenantUpdate.statusCode).toBe(403);

        const ownerUpdate = await request(app)
            .patch(`/api/restaurants/${r1.restaurantId}`)
            .set("Cookie", r1.ownerCookie)
            .send({name: "Alpha Prime"});
        expect(ownerUpdate.statusCode).toBe(200);
        expect(ownerUpdate.body.data.restaurant.name).toBe("Alpha Prime");

        const suspendRes = await request(app)
            .patch(`/api/restaurants/${r1.restaurantId}/status`)
            .set("Cookie", adminCookie)
            .send({status: RestaurantStatus.SUSPENDED});
        expect(suspendRes.statusCode).toBe(200);

        const outbox = await db("events_outbox").where({
            aggregate_type: "restaurants",
            aggregate_id: String(r1.restaurantId),
            event_type: EVENT_TYPES.RESTAURANT_SUSPENDED,
        }).first();
        expect(outbox).toBeDefined();
        expect(outbox.payload).toEqual({restaurantId: r1.restaurantId});
    });
});
