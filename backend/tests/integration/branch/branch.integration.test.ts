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
import {Currency} from "../../../src/app/branch/enums";
import {SystemRole} from "../../../src/app/user/enums";
import {EVENT_TYPES} from "../../../src/lib/events/event-types";
import {cacheStub} from "../../helpers/stubs/cache-stub";
import {authCookie, internalHeaders, seedBranch, seedRestaurantWithOwner, seedUser} from "../../helpers/fixtures";

const app = createApp();

describe("Branch API", () => {
    beforeEach(async () => {
        await truncateAll();
        cacheStub.reset();
    });

    it("creates, updates, toggles status with outbox events, and serves internal single/batch lookups", async () => {
        const {restaurantId, owner, ownerCookie} = await seedRestaurantWithOwner();
        const admin = await seedUser({systemRole: SystemRole.SYSTEM_ADMIN});
        const adminCookie = authCookie({userId: admin.id, role: SystemRole.SYSTEM_ADMIN, email: admin.email});

        const createRes = await request(app)
            .post(`/api/restaurants/${restaurantId}/branches`)
            .set("Cookie", ownerCookie)
            .send({
                countryCode: "EG",
                label: "Downtown",
                addressText: "15 Kasr El Nil",
                lat: 30.0478,
                lng: 31.2396,
                opensAt: "09:00:00",
                closesAt: "23:00:00",
                deliveryRadius: 6,
                currency: Currency.EGP,
            });
        expect(createRes.statusCode).toBe(201);
        const branchId = Number(createRes.body.data.branch.id);
        expect(createRes.body.data.branch.isActive).toBe(false);

        const activateRes = await request(app)
            .patch(`/api/branches/${branchId}/status`)
            .set("Cookie", adminCookie)
            .send({isActive: true, commission: 15});
        expect(activateRes.statusCode).toBe(200);

        const internalSingle = await request(app)
            .get(`/api/internal/branches/${branchId}`)
            .set(internalHeaders());
        expect(internalSingle.statusCode).toBe(200);
        expect(Number(internalSingle.body.data.id)).toBe(branchId);
        expect(Number(internalSingle.body.data.restaurantId)).toBe(restaurantId);
        expect(internalSingle.body.data).toMatchObject({
            restaurantOwnerId: owner.id,
            isActive: true,
            commissionBps: 1500,
        });

        const patchRes = await request(app)
            .patch(`/api/branches/${branchId}`)
            .set("Cookie", ownerCookie)
            .send({label: "Downtown Hub", deliveryFee: 3500});
        expect(patchRes.statusCode).toBe(200);

        const refreshedInternal = await request(app)
            .get(`/api/internal/branches/${branchId}`)
            .set(internalHeaders());
        expect(refreshedInternal.body.data).toMatchObject({
            name: "Downtown Hub",
            deliveryFee: 3500,
        });

        const batchRes = await request(app)
            .get(`/api/internal/branches?ids=${branchId},99999`)
            .set(internalHeaders());
        expect(batchRes.statusCode).toBe(200);
        expect(batchRes.body.data).toHaveLength(1);
        expect(Number(batchRes.body.data[0].id)).toBe(branchId);

        const tooManyIds = Array.from({length: 101}, (_, i) => i + 1).join(",");
        const maxIdsRes = await request(app)
            .get(`/api/internal/branches?ids=${tooManyIds}`)
            .set(internalHeaders());
        expect(maxIdsRes.statusCode).toBe(400);

        const deactivateRes = await request(app)
            .patch(`/api/branches/${branchId}/status`)
            .set("Cookie", adminCookie)
            .send({isActive: false});
        expect(deactivateRes.statusCode).toBe(200);

        const events = await db("events_outbox")
            .where({aggregate_type: "restaurant_branches", aggregate_id: String(branchId)})
            .orderBy("id", "asc");
        expect(events.map((e: {event_type: string}) => e.event_type)).toEqual([
            EVENT_TYPES.BRANCH_UPDATED,
            EVENT_TYPES.BRANCH_UPDATED,
            EVENT_TYPES.BRANCH_DEACTIVATED,
        ]);
    });

    it("filters /api/branches/nearby using PostGIS delivery radius and active state", async () => {
        const {restaurantId} = await seedRestaurantWithOwner();
        const nearActive = await seedBranch(restaurantId, {
            label: "Near Active",
            lat: 30.0444,
            lng: 31.2357,
            deliveryRadius: 5,
            isActive: true,
        });
        await seedBranch(restaurantId, {
            label: "Near Inactive",
            lat: 30.0445,
            lng: 31.2358,
            deliveryRadius: 5,
            isActive: false,
        });
        await seedBranch(restaurantId, {
            label: "Far Active",
            lat: 31.2001,
            lng: 29.9187,
            deliveryRadius: 5,
            isActive: true,
        });

        const res = await request(app).get("/api/branches/nearby?lat=30.045&lng=31.236");

        expect(res.statusCode).toBe(200);
        expect(res.body.data).toHaveLength(1);
        expect(Number(res.body.data[0].id)).toBe(nearActive.id);
    });
});
