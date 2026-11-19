jest.mock("../../../src/lib/di/container", () => ({
    container: {resolve: jest.fn()},
}));

import {container} from "../../../src/lib/di/container";
import {withCache} from "../../../src/lib/cache/withCache";

const resolveMock = container.resolve as jest.Mock;
const cache = {
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
};

function makeRequest(overrides: Record<string, any> = {}) {
    return {method: "GET", originalUrl: "/api/restaurants", ...overrides} as any;
}

function makeResponse(statusCode = 200) {
    const res: any = {
        statusCode,
        setHeader: jest.fn(),
        json: jest.fn(),
    };
    res.status = jest.fn((code: number) => {
        res.statusCode = code;
        return res;
    });
    res.json.mockReturnValue(res);
    return res;
}

describe("withCache", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        cache.get.mockResolvedValue(null);
        resolveMock.mockReturnValue(cache);
    })

    afterEach(() => {
        resolveMock.mockReset();
    })

    it("returns a cached response without calling next", async () => {
        cache.get.mockResolvedValue(JSON.stringify({id: 1}));
        const res = makeResponse();
        const next = jest.fn();

        await withCache()(makeRequest(), res, next);

        expect(cache.get).toHaveBeenCalledWith("GET:/api/restaurants");
        expect(res.setHeader).toHaveBeenCalledWith("X-Cache", "HIT");
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({id: 1});
        expect(next).not.toHaveBeenCalled();
    })

    it("caches a successful response on a miss", async () => {
        const res = makeResponse();
        const originalJson = res.json;
        const next = jest.fn();

        await withCache(120)(makeRequest(), res, next);
        res.json({id: 1});

        expect(next).toHaveBeenCalledWith();
        expect(cache.set).toHaveBeenCalledWith("GET:/api/restaurants", JSON.stringify({id: 1}), 120);
        expect(res.setHeader).toHaveBeenCalledWith("X-Cache", "MISS");
        expect(originalJson).toHaveBeenCalledWith({id: 1});
    })

    it("includes the user id in the key when user scoped", async () => {
        const res = makeResponse();
        const next = jest.fn();
        const req = makeRequest({user: {userId: 7}});

        await withCache(60, true)(req, res, next);

        expect(cache.get).toHaveBeenCalledWith("GET:/api/restaurants:7");
        expect(next).toHaveBeenCalledWith();
    })

    it("does not cache a non successful response", async () => {
        const res = makeResponse();
        const next = jest.fn();

        await withCache()(makeRequest(), res, next);
        res.statusCode = 400;
        res.json({error: "bad request"});

        expect(cache.set).not.toHaveBeenCalled();
        expect(res.setHeader).toHaveBeenCalledWith("X-Cache", "MISS");
    })

    it("passes cache failures to next", async () => {
        const error = new Error("cache down");
        cache.get.mockRejectedValue(error);
        const next = jest.fn();

        await withCache()(makeRequest(), makeResponse(), next);

        expect(next).toHaveBeenCalledWith(error);
    })
});
