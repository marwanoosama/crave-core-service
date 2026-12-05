jest.mock("../../../src/lib/email/init", () => ({
    emailProvider: require("../../helpers/stubs/email-stub").emailStub,
}));

jest.mock("../../../src/lib/cache/init", () => ({
    cacheProvider: require("../../helpers/stubs/cache-stub").cacheStub,
}));

import request from "supertest";
import {createApp} from "../../../src/app";
import {truncateAll} from "../../helpers/db";
import {SystemRole} from "../../../src/app/user/enums";
import {authCookie, internalHeaders, seedUser} from "../../helpers/fixtures";

const app = createApp();

describe("User API", () => {
    beforeEach(async () => {
        await truncateAll();
    });

    describe("GET & PATCH /api/user/me", () => {
        it("rejects unauthenticated requests with 401", async () => {
            const res = await request(app).get("/api/user/me");
            expect(res.statusCode).toBe(401);
        });

        it("returns and updates the authenticated user's profile", async () => {
            const user = await seedUser({name: "Marwan", phone: "01012345678"});
            const cookie = authCookie({userId: user.id, role: user.systemRole, email: user.email});

            const getRes = await request(app)
                .get("/api/user/me")
                .set("Cookie", cookie);
            expect(getRes.statusCode).toBe(200);
            expect(getRes.body.data).toMatchObject({
                id: user.id,
                email: user.email,
                name: "Marwan",
            });
            expect(getRes.body.data.passwordHash).toBeUndefined();

            const patchRes = await request(app)
                .patch("/api/user/me")
                .set("Cookie", cookie)
                .send({name: "Marwan Updated", phone: "01087654321"});
            expect(patchRes.statusCode).toBe(200);
            expect(patchRes.body.data.user).toMatchObject({
                name: "Marwan Updated",
                phone: "01087654321",
            });
        });
    });

    describe("GET /api/user/internal/agents/:id", () => {
        it("requires a valid internal api-key", async () => {
            const res = await request(app).get("/api/user/internal/agents/1");
            expect(res.statusCode).toBe(401);
        });

        it("returns delivery agent details and hides non-agent users with 404", async () => {
            const agent = await seedUser({
                name: "Agent Sami",
                phone: "01055554444",
                systemRole: SystemRole.DELIVERY_AGENT,
            });
            const customer = await seedUser({systemRole: SystemRole.CUSTOMER});

            const okRes = await request(app)
                .get(`/api/user/internal/agents/${agent.id}`)
                .set(internalHeaders());
            expect(okRes.statusCode).toBe(200);
            expect(okRes.body.data).toEqual({
                id: agent.id,
                name: "Agent Sami",
                phone: "01055554444",
            });

            const hiddenRes = await request(app)
                .get(`/api/user/internal/agents/${customer.id}`)
                .set(internalHeaders());
            expect(hiddenRes.statusCode).toBe(404);
        });
    });
});
