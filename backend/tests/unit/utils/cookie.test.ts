import {setAuthCookies} from "../../../src/lib/utils/cookie";
import {env} from "../../../src/lib/config/env";

function makeResponse() {
    const res: any = {};
    res.cookie = jest.fn().mockReturnValue(res);
    return res;
}

describe("setAuthCookies", () => {
    it("sets an http only access token cookie for one hour", () => {
        const res = makeResponse();

        setAuthCookies(res, "access-token", "refresh-token");

        expect(res.cookie).toHaveBeenNthCalledWith(1, "access_token", "access-token", {
            httpOnly: true,
            secure: env.isProduction,
            maxAge: 60 * 60 * 1000,
        });
    })

    it("sets an http only refresh token cookie for seven days scoped to refresh", () => {
        const res = makeResponse();

        setAuthCookies(res, "access-token", "refresh-token");

        expect(res.cookie).toHaveBeenNthCalledWith(2, "refresh_token", "refresh-token", {
            httpOnly: true,
            secure: env.isProduction,
            maxAge: 7 * 24 * 60 * 60 * 1000,
            path: "/api/auth/refresh",
        });
    })
});
