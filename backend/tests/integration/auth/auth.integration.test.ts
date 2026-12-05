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
import {hashOTP} from "../../../src/app/auth/utils";
import {SystemRole} from "../../../src/app/user/enums";
import {MemberStatus} from "../../../src/app/rbac/enums";
import {emailStub} from "../../helpers/stubs/email-stub";
import {cacheStub} from "../../helpers/stubs/cache-stub";
import {seedRestaurantWithOwner, seedUser} from "../../helpers/fixtures";

const app = createApp();

describe("Auth API", () => {
    beforeEach(async () => {
        await truncateAll();
        emailStub.reset();
        cacheStub.reset();
    });

    describe("POST /api/auth/register", () => {
        it("registers a customer, sets auth cookies, and persists the user", async () => {
            const res = await request(app)
                .post("/api/auth/register")
                .send({
                    email: "cust@test.com",
                    phone: "01012345678",
                    name: "Customer",
                    password: "Str0ng!Pass1",
                    role: SystemRole.CUSTOMER,
                });

            expect(res.statusCode).toBe(201);
            expect(res.body.data.user.email).toBe("cust@test.com");
            expect(res.headers["set-cookie"]).toEqual(
                expect.arrayContaining([
                    expect.stringContaining("access_token="),
                    expect.stringContaining("refresh_token="),
                ]),
            );
        });

        it("registers a restaurant owner along with a pending restaurant and owner membership", async () => {
            const res = await request(app)
                .post("/api/auth/register")
                .send({
                    email: "owner@test.com",
                    phone: "01087654321",
                    name: "Chef Owner",
                    password: "Str0ng!Pass1",
                    role: SystemRole.RESTAURANT_USER,
                    restaurant: {
                        name: "Nile Bites",
                        primaryCountry: "EG",
                    },
                });

            expect(res.statusCode).toBe(201);
            expect(res.body.data.restaurant.status).toBe("pending");

            const member = await db("restaurant_members")
                .where({user_id: res.body.data.user.id})
                .first();
            expect(member?.status).toBe("active");
        });

        it("rejects duplicate email or system_admin self-signup", async () => {
            await seedUser({email: "taken@test.com", phone: "01011112222"});

            const dup = await request(app)
                .post("/api/auth/register")
                .send({
                    email: "taken@test.com",
                    phone: "01099998888",
                    name: "Dup",
                    password: "Str0ng!Pass1",
                    role: SystemRole.CUSTOMER,
                });
            expect(dup.statusCode).toBe(400);

            const adminAttempt = await request(app)
                .post("/api/auth/register")
                .send({
                    email: "root@test.com",
                    phone: "01033334444",
                    name: "Root",
                    password: "Str0ng!Pass1",
                    role: SystemRole.SYSTEM_ADMIN,
                });
            expect(adminAttempt.statusCode).toBe(403);
        });
    });

    describe("POST /api/auth/login & /api/auth/refresh", () => {
        it("logs in a restaurant owner and refreshes the access token from cookie", async () => {
            const {owner} = await seedRestaurantWithOwner({ownerEmail: "login-owner@test.com"});

            const loginRes = await request(app)
                .post("/api/auth/login")
                .send({email: owner.email, password: "Str0ng!Pass1"});

            expect(loginRes.statusCode).toBe(200);
            const cookies = loginRes.headers["set-cookie"] as unknown as string[];
            const refreshCookie = cookies.find((c) => c.startsWith("refresh_token="))!;

            const refreshRes = await request(app)
                .post("/api/auth/refresh")
                .set("Cookie", refreshCookie);

            expect(refreshRes.statusCode).toBe(200);
            expect(refreshRes.headers["set-cookie"]).toEqual(
                expect.arrayContaining([expect.stringContaining("access_token=")]),
            );
        });

        it("returns 401 for wrong password", async () => {
            const user = await seedUser({email: "wrongpw@test.com"});

            const res = await request(app)
                .post("/api/auth/login")
                .send({email: user.email, password: "WrongPassword!1"});

            expect(res.statusCode).toBe(401);
        });
    });

    describe("POST /api/auth/forget-password & /api/auth/reset-password", () => {
        it("persists a reset row, emails the user once under idempotency replay, and resets password", async () => {
            const user = await seedUser({email: "test@test.com"});

            const first = await request(app)
                .post("/api/auth/forget-password")
                .set("Idempotency-Key", "k1")
                .send({email: user.email});
            expect(first.statusCode).toBe(200);

            const replay = await request(app)
                .post("/api/auth/forget-password")
                .set("Idempotency-Key", "k1")
                .send({email: user.email});
            expect(replay.statusCode).toBe(200);

            const resetCount = await db("password_resets").count("* as n").first();
            expect(Number(resetCount?.n)).toBe(1);
            expect(emailStub.sent).toHaveLength(1);
            expect(emailStub.sent[0].to).toBe(user.email);

            const otpMatch = emailStub.sent[0].html.match(/\b(\d{6})\b/);
            expect(otpMatch).not.toBeNull();

            const resetRes = await request(app)
                .post("/api/auth/reset-password")
                .send({
                    email: user.email,
                    otp: otpMatch![1],
                    newPassword: "Updated!Pass9",
                });
            expect(resetRes.statusCode).toBe(200);

            const loginWithNew = await request(app)
                .post("/api/auth/login")
                .send({email: user.email, password: "Updated!Pass9"});
            expect(loginWithNew.statusCode).toBe(200);
        });
    });

    describe("POST /api/auth/accept-invite", () => {
        it("consumes the invite OTP, sets password, and activates the invited restaurant member", async () => {
            const {restaurantId} = await seedRestaurantWithOwner();
            const invited = await seedUser({
                email: "invited@test.com",
                systemRole: SystemRole.RESTAURANT_USER,
            });
            const staffRole = await db("roles").select("id").where("name", "staff").first();
            const now = new Date();
            await db("restaurant_members").insert({
                restaurant_id: restaurantId,
                user_id: invited.id,
                role_id: staffRole.id,
                status: MemberStatus.INACTIVE,
                created_at: now,
                updated_at: now,
            });
            await db("password_resets").insert({
                user_id: invited.id,
                otp_hash: hashOTP("998877"),
                expires_at: new Date(Date.now() + 60_000),
                created_at: now,
            });

            const res = await request(app)
                .post("/api/auth/accept-invite")
                .send({
                    email: invited.email,
                    otp: "998877",
                    newPassword: "Invited!Pass1",
                });

            expect(res.statusCode).toBe(200);
            const updatedMember = await db("restaurant_members").where({user_id: invited.id}).first();
            expect(updatedMember.status).toBe(MemberStatus.ACTIVE);
        });
    });
});
