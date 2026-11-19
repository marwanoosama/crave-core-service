jest.mock("../../../src/lib/di/container", () => ({
    container: {resolve: jest.fn()},
}));

import {container} from "../../../src/lib/di/container";
import {rbac, requireRestaurantMember, requireBranchAccess} from "../../../src/lib/auth/rbac";
import {NotAuthenticated} from "../../../src/lib/auth/errors";
import {SystemRole} from "../../../src/app/user/enums";

const resolveMock = container.resolve as jest.Mock;

function makeResponse() {
    const res: any = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
}

function makePermissionService(allowed: boolean) {
    return {
        getPermissions: jest.fn().mockResolvedValue(["product:create"]),
        hasPermission: jest.fn().mockReturnValue(allowed),
    };
}

describe("rbac", () => {
    afterEach(() => {
        jest.clearAllMocks();
        resolveMock.mockReset();
    })

    it("passes NotAuthenticated to next when there is no user", async () => {
        const next = jest.fn();

        await rbac({resource: "product", action: "create"})({} as any, makeResponse(), next);

        expect(next).toHaveBeenCalledWith(NotAuthenticated);
    })

    it("lets system admins bypass permission checks by default", async () => {
        const req: any = {user: {role: SystemRole.SYSTEM_ADMIN}};
        const res = makeResponse();
        const next = jest.fn();

        await rbac({resource: "product", action: "create"})(req, res, next);

        expect(next).toHaveBeenCalledWith();
        expect(res.status).not.toHaveBeenCalled();
        expect(resolveMock).not.toHaveBeenCalled();
    })

    it("does not let system admins bypass when allowSystemAdmin is false", async () => {
        const req: any = {user: {role: SystemRole.SYSTEM_ADMIN}};
        const res = makeResponse();
        const next = jest.fn();

        await rbac({resource: "product", action: "create", allowSystemAdmin: false})(req, res, next);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(next).not.toHaveBeenCalled();
    })

    it("allows a restaurant user with the required permission", async () => {
        const service = makePermissionService(true);
        resolveMock.mockReturnValue(service);
        const req: any = {user: {role: SystemRole.RESTAURANT_USER, restaurantRole: "owner"}};
        const res = makeResponse();
        const next = jest.fn();

        await rbac({resource: "product", action: "create"})(req, res, next);

        expect(service.getPermissions).toHaveBeenCalledWith("owner");
        expect(service.hasPermission).toHaveBeenCalledWith(["product:create"], "product", "create");
        expect(next).toHaveBeenCalledWith();
    })

    it("denies a restaurant user without the required permission", async () => {
        resolveMock.mockReturnValue(makePermissionService(false));
        const req: any = {user: {role: SystemRole.RESTAURANT_USER, restaurantRole: "waiter"}};
        const res = makeResponse();
        const next = jest.fn();

        await rbac({resource: "product", action: "create"})(req, res, next);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith({error: "Permission denied"});
        expect(next).not.toHaveBeenCalled();
    })

    it("denies users with a non restaurant role", async () => {
        const req: any = {user: {role: SystemRole.CUSTOMER}};
        const res = makeResponse();
        const next = jest.fn();

        await rbac({resource: "product", action: "create"})(req, res, next);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(next).not.toHaveBeenCalled();
    })

    it("passes permission lookup errors to next", async () => {
        const error = new Error("lookup failed");
        resolveMock.mockReturnValue({
            getPermissions: jest.fn().mockRejectedValue(error),
            hasPermission: jest.fn(),
        });
        const req: any = {user: {role: SystemRole.RESTAURANT_USER, restaurantRole: "owner"}};
        const next = jest.fn();

        await rbac({resource: "product", action: "create"})(req, makeResponse(), next);

        expect(next).toHaveBeenCalledWith(error);
    })
});

describe("requireRestaurantMember", () => {
    it("responds with 500 when the restaurant id is missing", () => {
        const res = makeResponse();
        const next = jest.fn();

        requireRestaurantMember()({params: {}} as any, res, next);

        expect(res.status).toHaveBeenCalledWith(500);
        expect(next).not.toHaveBeenCalled();
    })

    it("lets system admins through", () => {
        const req: any = {params: {restaurantId: "5"}, user: {role: SystemRole.SYSTEM_ADMIN}};
        const next = jest.fn();

        requireRestaurantMember()(req, makeResponse(), next);

        expect(next).toHaveBeenCalledWith();
    })

    it("lets a member of the restaurant through", () => {
        const req: any = {
            params: {restaurantId: "5"},
            user: {role: SystemRole.RESTAURANT_USER, restaurantId: 5},
        };
        const next = jest.fn();

        requireRestaurantMember()(req, makeResponse(), next);

        expect(next).toHaveBeenCalledWith();
    })

    it("denies a member of another restaurant", () => {
        const req: any = {
            params: {restaurantId: "5"},
            user: {role: SystemRole.RESTAURANT_USER, restaurantId: 6},
        };
        const res = makeResponse();
        const next = jest.fn();

        requireRestaurantMember()(req, res, next);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(next).not.toHaveBeenCalled();
    })

    it("supports a custom parameter name", () => {
        const req: any = {
            params: {id: "5"},
            user: {role: SystemRole.RESTAURANT_USER, restaurantId: 5},
        };
        const next = jest.fn();

        requireRestaurantMember("id")(req, makeResponse(), next);

        expect(next).toHaveBeenCalledWith();
    })
});

describe("requireBranchAccess", () => {
    it("lets system admins through", () => {
        const req: any = {params: {}, query: {}, user: {role: SystemRole.SYSTEM_ADMIN}};
        const next = jest.fn();

        requireBranchAccess()(req, makeResponse(), next);

        expect(next).toHaveBeenCalledWith();
    })

    it("lets owners through to every branch", () => {
        const req: any = {
            params: {branchId: "99"},
            query: {},
            user: {role: SystemRole.RESTAURANT_USER, restaurantRole: "owner", branchIds: [1]},
        };
        const next = jest.fn();

        requireBranchAccess()(req, makeResponse(), next);

        expect(next).toHaveBeenCalledWith();
    })

    it("lets requests without a branch through", () => {
        const req: any = {
            params: {},
            query: {},
            user: {role: SystemRole.RESTAURANT_USER, restaurantRole: "manager", branchIds: [1]},
        };
        const next = jest.fn();

        requireBranchAccess()(req, makeResponse(), next);

        expect(next).toHaveBeenCalledWith();
    })

    it("lets a user with access to the route branch through", () => {
        const req: any = {
            params: {branchId: "2"},
            query: {},
            user: {role: SystemRole.RESTAURANT_USER, restaurantRole: "manager", branchIds: [1, 2]},
        };
        const next = jest.fn();

        requireBranchAccess()(req, makeResponse(), next);

        expect(next).toHaveBeenCalledWith();
    })

    it("checks the query parameter when the route parameter is absent", () => {
        const req: any = {
            params: {},
            query: {branchId: "2"},
            user: {role: SystemRole.RESTAURANT_USER, restaurantRole: "manager", branchIds: [2]},
        };
        const next = jest.fn();

        requireBranchAccess()(req, makeResponse(), next);

        expect(next).toHaveBeenCalledWith();
    })

    it("denies a user without access to the branch", () => {
        const req: any = {
            params: {branchId: "3"},
            query: {},
            user: {role: SystemRole.RESTAURANT_USER, restaurantRole: "manager", branchIds: [1, 2]},
        };
        const res = makeResponse();
        const next = jest.fn();

        requireBranchAccess()(req, res, next);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith({error: "You do not have access to this branch"});
        expect(next).not.toHaveBeenCalled();
    })
});
