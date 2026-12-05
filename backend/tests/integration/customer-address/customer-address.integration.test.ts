jest.mock("../../../src/lib/email/init", () => ({
    emailProvider: require("../../helpers/stubs/email-stub").emailStub,
}));

jest.mock("../../../src/lib/cache/init", () => ({
    cacheProvider: require("../../helpers/stubs/cache-stub").cacheStub,
}));

import request from "supertest";
import {createApp} from "../../../src/app";
import {truncateAll} from "../../helpers/db";
import {AddressType} from "../../../src/app/customer-address/enums";
import {authCookie, internalHeaders, seedUser} from "../../helpers/fixtures";

const app = createApp();

describe("Customer Address API", () => {
    beforeEach(async () => {
        await truncateAll();
    });

    it("manages addresses, switches default atomically, and enforces per-user ownership", async () => {
        const alice = await seedUser();
        const bob = await seedUser();
        const aliceCookie = authCookie({userId: alice.id, role: alice.systemRole, email: alice.email});
        const bobCookie = authCookie({userId: bob.id, role: bob.systemRole, email: bob.email});

        const first = await request(app)
            .post("/api/customer/addresses")
            .set("Cookie", aliceCookie)
            .send({
                label: "Home",
                country: "EG",
                city: "Cairo",
                street: "Street 9",
                building: "10",
                apartmentNumber: "3",
                type: AddressType.HOME,
                lat: 29.9602,
                lng: 31.2569,
                isDefault: true,
            });
        expect(first.statusCode).toBe(201);
        const homeId = first.body.data.address.id as number;

        const second = await request(app)
            .post("/api/customer/addresses")
            .set("Cookie", aliceCookie)
            .send({
                label: "Office",
                country: "EG",
                city: "Cairo",
                street: "Smart Village",
                type: AddressType.OFFICE,
                lat: 30.0711,
                lng: 31.0167,
                isDefault: true,
            });
        expect(second.statusCode).toBe(201);
        const officeId = second.body.data.address.id as number;

        const listRes = await request(app)
            .get("/api/customer/addresses")
            .set("Cookie", aliceCookie);
        expect(listRes.statusCode).toBe(200);
        const byId = new Map<number, {isDefault: boolean}>(
            listRes.body.data.map((a: {id: number; isDefault: boolean}) => [a.id, a]),
        );
        expect(byId.get(homeId)?.isDefault).toBe(false);
        expect(byId.get(officeId)?.isDefault).toBe(true);

        const crossUserPatch = await request(app)
            .patch(`/api/customer/addresses/${homeId}`)
            .set("Cookie", bobCookie)
            .send({label: "Hijacked"});
        expect(crossUserPatch.statusCode).toBe(404);

        const internalRes = await request(app)
            .get(`/api/customer/addresses/internal/${officeId}`)
            .set(internalHeaders());
        expect(internalRes.statusCode).toBe(200);
        expect(internalRes.body.data).toMatchObject({
            id: officeId,
            userId: alice.id,
            label: "Office",
        });

        const delRes = await request(app)
            .delete(`/api/customer/addresses/${homeId}`)
            .set("Cookie", aliceCookie);
        expect(delRes.statusCode).toBe(200);
    });
});
