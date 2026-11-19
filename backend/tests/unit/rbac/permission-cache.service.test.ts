jest.mock("../../../src/app/rbac/repository/permission.repo", () => ({
    getPermissionsByRoleName: jest.fn(),
}));

import {getPermissionsByRoleName} from "../../../src/app/rbac/repository/permission.repo";
import {PermissionCacheService} from "../../../src/app/rbac/service/permission-cache.service";

const getPermissionsMock = getPermissionsByRoleName as jest.Mock;

describe("PermissionCacheService", () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
        getPermissionsMock.mockReset();
    })

    afterEach(() => {
        jest.useRealTimers();
    })

    describe("hasPermission", () => {
        it("is true when the resource:action is present", () => {
            const service = new PermissionCacheService();

            expect(service.hasPermission(["product:read", "product:create"], "product", "create")).toBe(true);
        })

        it("is false when the resource:action is absent", () => {
            const service = new PermissionCacheService();

            expect(service.hasPermission(["product:read"], "product", "delete")).toBe(false);
        })

        it("is false for an empty permission list", () => {
            const service = new PermissionCacheService();

            expect(service.hasPermission([], "product", "read")).toBe(false);
        })
    })

    describe("getPermissions", () => {
        it("fetches permissions from the repository on a cache miss", async () => {
            getPermissionsMock.mockResolvedValue(["product:read"]);
            const service = new PermissionCacheService();

            await expect(service.getPermissions("owner")).resolves.toEqual(["product:read"]);

            expect(getPermissionsMock).toHaveBeenCalledWith("owner");
        })

        it("serves a cached role without hitting the repository again", async () => {
            getPermissionsMock.mockResolvedValue(["product:read"]);
            const service = new PermissionCacheService();

            await service.getPermissions("owner");
            await expect(service.getPermissions("owner")).resolves.toEqual(["product:read"]);

            expect(getPermissionsMock).toHaveBeenCalledTimes(1);
        })

        it("refetches once the one hour ttl expires", async () => {
            getPermissionsMock
                .mockResolvedValueOnce(["product:read"])
                .mockResolvedValueOnce(["product:read", "product:create"]);
            const service = new PermissionCacheService();

            await service.getPermissions("owner");
            jest.advanceTimersByTime(60 * 60 * 1000 + 1);

            await expect(service.getPermissions("owner")).resolves.toEqual(["product:read", "product:create"]);
            expect(getPermissionsMock).toHaveBeenCalledTimes(2);
        })

        it("caches roles independently", async () => {
            getPermissionsMock.mockImplementation(async (role: string) => [`${role}:read`]);
            const service = new PermissionCacheService();

            await expect(service.getPermissions("owner")).resolves.toEqual(["owner:read"]);
            await expect(service.getPermissions("manager")).resolves.toEqual(["manager:read"]);
            await expect(service.getPermissions("owner")).resolves.toEqual(["owner:read"]);

            expect(getPermissionsMock).toHaveBeenCalledTimes(2);
        })
    })
});
