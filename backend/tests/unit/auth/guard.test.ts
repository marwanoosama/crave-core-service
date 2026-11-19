import {authenticate} from "../../../src/lib/auth/guard";
import {createAccessToken} from "../../../src/app/auth/utils";

function makeResponse() {
    const res: any = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
}

describe("authenticate", () => {
    it("throws when there is no access token", () => {
        const req: any = {cookies: {}};

        expect(() => authenticate(req, makeResponse(), jest.fn())).toThrow("User not authenticated");
    })

    it("sets req.user from a valid access token", () => {
        const payload = {userId: 1, email: "user@example.com", role: "customer"};
        const req: any = {cookies: {access_token: createAccessToken(payload)}};
        const next = jest.fn();

        authenticate(req, makeResponse(), next);

        expect(req.user).toMatchObject(payload);
        expect(next).toHaveBeenCalledWith();
    })

    it("throws for an invalid access token", () => {
        const req: any = {cookies: {access_token: "not-a-token"}};

        expect(() => authenticate(req, makeResponse(), jest.fn())).toThrow();
    })
});
