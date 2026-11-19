import {errorHandler} from "../../../src/lib/error/errorHandler";
import {logger} from "../../../src/lib/logger/logger";
import {AppError} from "../../../src/lib/error/AppError";

function makeResponse() {
    const res: any = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
}

describe("errorHandler", () => {
    let logSpy: jest.SpyInstance;

    beforeEach(() => {
        logSpy = jest.spyOn(logger, "error").mockImplementation(() => {});
    })

    afterEach(() => {
        logSpy.mockRestore();
    })

    it("returns the status and message of an operational error", () => {
        const res = makeResponse();
        const error = new AppError("bad input", 400);

        errorHandler(error, {body: {}, correlationId: "corr"} as any, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({error: "bad input"});
        expect(logSpy).toHaveBeenCalledWith("bad input", expect.objectContaining({
            statusCode: 400,
            operational: true,
        }));
    })

    it("hides the message of a non operational error behind a 500", () => {
        const res = makeResponse();
        const error = new AppError("database exploded", 500, false);

        errorHandler(error, {body: {}, correlationId: "corr"} as any, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({error: "Something went wrong"});
    })

    it("treats a plain Error as not operational", () => {
        const res = makeResponse();

        errorHandler(new Error("boom") as any, {body: {}, correlationId: "corr"} as any, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({error: "Something went wrong"});
    })
});
