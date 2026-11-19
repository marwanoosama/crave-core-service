import {sendSuccess, sendPaginated} from "../../../src/lib/http/response";

function makeResponse() {
    const res: any = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
}

describe("sendSuccess", () => {
    it("responds with 200 and the data by default", () => {
        const res = makeResponse();

        sendSuccess(res, {id: 1});

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({success: true, data: {id: 1}});
    })

    it("uses the provided status code", () => {
        const res = makeResponse();

        sendSuccess(res, {id: 1}, 201);

        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith({success: true, data: {id: 1}});
    })

    it("includes meta when provided", () => {
        const res = makeResponse();
        const meta = {nextCursor: "1", hasMore: true, count: 1};

        sendSuccess(res, [], 200, meta);

        expect(res.json).toHaveBeenCalledWith({success: true, data: [], meta});
    })

    it("omits meta when not provided", () => {
        const res = makeResponse();

        sendSuccess(res, null);

        expect(res.json).toHaveBeenCalledWith({success: true, data: null});
    })
});

describe("sendPaginated", () => {
    it("responds with 200, data and pagination meta", () => {
        const res = makeResponse();
        const data = [{id: 1}, {id: 2}];
        const meta = {nextCursor: "2", hasMore: false, count: 2};

        sendPaginated(res, data, meta);

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({success: true, data, meta});
    })
});
