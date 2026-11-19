import {AppError} from "../../../src/lib/error/AppError";

describe("AppError", () => {
    it("defaults to a 500 operational error", () => {
        const error = new AppError("something failed");

        expect(error).toBeInstanceOf(Error);
        expect(error.message).toBe("something failed");
        expect(error.statusCode).toBe(500);
        expect(error.isOperational).toBe(true);
    })

    it("stores the provided status code", () => {
        const error = new AppError("bad input", 400);

        expect(error.statusCode).toBe(400);
    })

    it("stores whether the error is operational", () => {
        const error = new AppError("unexpected", 500, false);

        expect(error.isOperational).toBe(false);
    })
});
