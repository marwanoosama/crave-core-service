jest.mock("../../../src/lib/di/container", () => ({
    container: {resolve: jest.fn()},
}));

import {container} from "../../../src/lib/di/container";
import {idempotency} from "../../../src/lib/idempotency/idempotency";

const resolveMock = container.resolve as jest.Mock;
const cache = {
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
};

function makeRequest(overrides: Record<string, any> = {}) {
    return {
        method: "POST",
        originalUrl: "/api/auth/forget-password",
        headers: {"idempotency-key": "k1"},
        ...overrides,
    } as any;
}

function makeResponse() {
    const res: any = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
}

describe("idempotency", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        cache.get.mockResolvedValue(null);
        resolveMock.mockReturnValue(cache);
    })

    afterEach(() => {
        resolveMock.mockReset();
    })

    it("skips methods that are not mutating", async () => {
        const next = jest.fn();

        await idempotency()(makeRequest({method: "GET"}), makeResponse(), next);

        expect(next).toHaveBeenCalledWith();
        expect(cache.get).not.toHaveBeenCalled();
    })

    it("responds with 400 for strict requests without a key", async () => {
        const res = makeResponse();
        const next = jest.fn();

        await idempotency({strict: true})(makeRequest({headers: {}}), res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({error: "Missing Idempotency-Key header"});
        expect(next).not.toHaveBeenCalled();
    })

    it("continues for non strict requests without a key", async () => {
        const next = jest.fn();

        await idempotency()(makeRequest({headers: {}}), makeResponse(), next);

        expect(next).toHaveBeenCalledWith();
        expect(cache.get).not.toHaveBeenCalled();
    })

    it("replays a cached response", async () => {
        cache.get.mockResolvedValue(JSON.stringify({success: true}));
        const res = makeResponse();
        const next = jest.fn();

        await idempotency()(makeRequest(), res, next);

        expect(cache.get).toHaveBeenCalledWith("idempotency:POST:/api/auth/forget-password:k1");
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({success: true});
        expect(next).not.toHaveBeenCalled();
    })

    it("caches the response of a keyed request", async () => {
        const res = makeResponse();
        const originalJson = res.json;
        const next = jest.fn();

        await idempotency()(makeRequest(), res, next);
        res.json({success: true});

        expect(next).toHaveBeenCalledWith();
        expect(cache.set).toHaveBeenCalledWith(
            "idempotency:POST:/api/auth/forget-password:k1",
            JSON.stringify({success: true}),
            86400,
        );
        expect(originalJson).toHaveBeenCalledWith({success: true});
    })

    it("responds with 503 for strict requests when the cache is unavailable", async () => {
        cache.get.mockRejectedValue(new Error("cache down"));
        const res = makeResponse();
        const next = jest.fn();

        await idempotency({strict: true})(makeRequest(), res, next);

        expect(res.status).toHaveBeenCalledWith(503);
        expect(res.json).toHaveBeenCalledWith({error: "Idempotency service unavailable"});
        expect(next).not.toHaveBeenCalled();
    })

    it("continues without idempotency when the cache is unavailable in non strict mode", async () => {
        cache.get.mockRejectedValue(new Error("cache down"));
        const next = jest.fn();

        await idempotency()(makeRequest(), makeResponse(), next);

        expect(next).toHaveBeenCalledWith();
    })
});
