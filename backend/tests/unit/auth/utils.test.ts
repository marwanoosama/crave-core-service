import jwt from "jsonwebtoken";
import {env} from "../../../src/lib/config/env";
import {
    hashPassword,
    comparePassword,
    createAccessToken,
    createRefreshToken,
    verifyAccessToken,
    verifyRefreshToken,
    generateOTP,
    hashOTP,
} from "../../../src/app/auth/utils";
import type {JwtPayload} from "../../../src/app/auth/utils";

const payload: JwtPayload = {userId: 1, email: "user@example.com", role: "customer"};

describe("comparePassword", () => {
    it("matches the hash produced by hash password correctly", async () => {
        const password = "StrongPass";
        const hashedPassword = await hashPassword(password);

        expect(await comparePassword(password, hashedPassword)).toBe(true);
    })

    it("doesn't match the hash produced by hash password", async () => {
        const password = "StrongPass";
        const hashedPassword = await hashPassword(password);

        expect(await comparePassword("WrongPass", hashedPassword)).toBe(false);
    })
});

describe("access tokens", () => {
    it("verifies a token created with the access secret", () => {
        const token = createAccessToken(payload);

        expect(verifyAccessToken(token)).toMatchObject(payload);
    })

    it("preserves restaurant membership fields", () => {
        const restaurantPayload: JwtPayload = {
            ...payload,
            role: "restaurant_user",
            restaurantId: 10,
            restaurantRole: "owner",
            branchIds: [1, 2],
        };

        expect(verifyAccessToken(createAccessToken(restaurantPayload))).toMatchObject(restaurantPayload);
    })

    it("rejects a token signed with the refresh secret", () => {
        const refreshToken = createRefreshToken(payload);

        expect(() => verifyAccessToken(refreshToken)).toThrow();
    })

    it("rejects a tampered token", () => {
        const token = createAccessToken(payload);

        expect(() => verifyAccessToken(`${token}x`)).toThrow();
    })

    it("rejects an expired token", () => {
        const token = jwt.sign(payload, env.jwt.accessSecret, {expiresIn: -1});

        expect(() => verifyAccessToken(token)).toThrow(/expired/i);
    })
});

describe("refresh tokens", () => {
    it("verifies a token created with the refresh secret", () => {
        const token = createRefreshToken(payload);

        expect(verifyRefreshToken(token)).toMatchObject(payload);
    })

    it("rejects a token signed with the access secret", () => {
        const accessToken = createAccessToken(payload);

        expect(() => verifyRefreshToken(accessToken)).toThrow();
    })
});

describe("generateOTP", () => {
    it("returns a six digit numeric code", () => {
        expect(generateOTP()).toMatch(/^\d{6}$/);
    })

    it("returns codes within the expected range", () => {
        for (let i = 0; i < 50; i++) {
            const otp = Number(generateOTP());

            expect(otp).toBeGreaterThanOrEqual(100000);
            expect(otp).toBeLessThanOrEqual(999999);
        }
    })
});

describe("hashOTP", () => {
    it("returns the SHA-256 hash of the OTP", () => {
        expect(hashOTP("123456")).toBe("8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92");
    })

    it("is deterministic", () => {
        expect(hashOTP("123456")).toBe(hashOTP("123456"));
    })

    it("produces different hashes for different OTPs", () => {
        expect(hashOTP("123456")).not.toBe(hashOTP("654321"));
    })
});
