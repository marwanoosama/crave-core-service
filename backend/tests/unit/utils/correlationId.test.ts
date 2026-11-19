import {correlationId} from "../../../src/lib/correlation/correlationId";

describe("correlationId", () => {
    it("sets the request and response to the same generated uuid", () => {
        const req: any = {};
        const res: any = {setHeader: jest.fn()};
        const next = jest.fn();

        correlationId(req, res, next);

        expect(req.correlationId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
        expect(res.setHeader).toHaveBeenCalledWith("X-CorrelationId", req.correlationId);
        expect(next).toHaveBeenCalledWith();
    })
});
