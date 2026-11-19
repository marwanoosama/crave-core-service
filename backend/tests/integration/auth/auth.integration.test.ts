import request from "supertest";
import {createApp} from "../../../src/app";
import {truncateAll} from "../../helpers/db";
import {db} from "../../../src/lib/knex/knex";
import {hashPassword} from "../../../src/app/auth/utils";
import {emailStub as mockEmailStub} from "../../helpers/stubs/email-stub";
import {cacheStub as mockCacheStub} from "../../helpers/stubs/cache-stub";

jest.mock("../../../src/lib/email/init", () => ({
    emailProvider: require("../../helpers/stubs/email-stub").emailStub,
}));

jest.mock("../../../src/lib/cache/init", () => ({
    cacheProvider: require("../../helpers/stubs/cache-stub").cacheStub,
}));

const app = createApp();

describe("POST /api/auth/forget-password", () => {
    beforeEach(async () => {
        // AAA Pattern
        await truncateAll();
        mockEmailStub.reset();
        mockCacheStub.reset();
    })

    it("persists a reset row and emails the user", async () => {
        const now = new Date();
        await db("users").insert({
            email: "test@test.com",
            phone: "0100000000001",
            name: 'user',
            password_hash: await hashPassword('Str0ng!Pass'),
            system_role: 'customer',
            created_at: now,
            updated_at: now
        });

        const res = await request(app)
            .post('/api/auth/forget-password')
            .set('Idempotency-Key', 'k1')
            .send({email: "test@test.com"});

        expect(res.statusCode).toBe(200);

        const resetCount = await db("password_resets").count("* as n").first();
        expect(Number(resetCount?.n)).toBe(1);
        expect(mockEmailStub.sent[0].to).toBe("test@test.com");
    });
});
