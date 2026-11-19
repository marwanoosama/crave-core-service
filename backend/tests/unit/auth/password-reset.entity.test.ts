import {PasswordReset} from "../../../src/app/auth/entity/password-reset.entity";

function makeReset(expiresAt: Date) {
    return new PasswordReset({
        id: 1,
        userId: 2,
        otpHash: "hash",
        expiresAt,
        createdAt: new Date(),
    });
}

describe("PasswordReset.isExpired", () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    })

    afterEach(() => {
        jest.useRealTimers();
    })

    it("is false when the reset expires in the future", () => {
        expect(makeReset(new Date("2026-01-01T00:00:01.000Z")).isExpired()).toBe(false);
    })

    it("is true when the reset expired in the past", () => {
        expect(makeReset(new Date("2025-12-31T23:59:59.000Z")).isExpired()).toBe(true);
    })

    it("is false when the reset expires now", () => {
        expect(makeReset(new Date("2026-01-01T00:00:00.000Z")).isExpired()).toBe(false);
    })
});
