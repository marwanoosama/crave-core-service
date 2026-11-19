import {env} from "../../../src/lib/config/env";
import {requireInternalApiKey} from "../../../src/lib/auth/api-key";

function makeResponse() {
    const res: any = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
}

describe("requireInternalApiKey", () => {
    const originalApiKey = env.internal.apiKey;

    afterEach(() => {
        env.internal.apiKey = originalApiKey;
    })

    it("responds with 500 when no internal api key is configured", () => {
        env.internal.apiKey = "";
        const res = makeResponse();
        const next = jest.fn();

        requireInternalApiKey({headers: {}} as any, res, next);

        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({error: "Internal api key not configured"});
        expect(next).not.toHaveBeenCalled();
    })

    it("responds with 401 when the api key is missing", () => {
        env.internal.apiKey = "secret";
        const res = makeResponse();
        const next = jest.fn();

        requireInternalApiKey({headers: {}} as any, res, next);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({error: "Invalid api key"});
        expect(next).not.toHaveBeenCalled();
    })

    it("responds with 401 when the api key is wrong", () => {
        env.internal.apiKey = "secret";
        const res = makeResponse();
        const next = jest.fn();

        requireInternalApiKey({headers: {"api-key": "wrong"}} as any, res, next);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(next).not.toHaveBeenCalled();
    })

    it("calls next when the api key matches", () => {
        env.internal.apiKey = "secret";
        const res = makeResponse();
        const next = jest.fn();

        requireInternalApiKey({headers: {"api-key": "secret"}} as any, res, next);

        expect(next).toHaveBeenCalledWith();
        expect(res.status).not.toHaveBeenCalled();
    })
});
