const mockTrx = {
    commit: jest.fn(),
    rollback: jest.fn(),
};

jest.mock("../../../src/lib/knex/knex", () => ({
    db: {
        transaction: jest.fn(() => Promise.resolve(mockTrx)),
    },
}));

jest.mock("../../../src/app/rbac/repository/role.repo", () => ({
    findRoleByName: jest.fn(),
}));

jest.mock("../../../src/app/rbac/repository/restaurant_member.repo", () => ({
    createRestaurantMember: jest.fn(),
    findMembersByRestaurantId: jest.fn(),
    findMemberWithRoleName: jest.fn(),
    updateMember: jest.fn(),
    deleteMember: jest.fn(),
}));

jest.mock("../../../src/app/rbac/repository/member-branch.repo", () => ({
    setMemberBranches: jest.fn(),
    countBranchesByIdsAndRestaurant: jest.fn(),
}));

jest.mock("../../../src/app/rbac/repository/permission.repo", () => ({
    getPermissionsDetailsByRoleName: jest.fn(),
    getPermissionsByRoleName: jest.fn(),
}));

jest.mock("../../../src/app/auth/repository/password-reset.repo", () => ({
    createPasswordReset: jest.fn(),
}));

import {findRoleByName} from "../../../src/app/rbac/repository/role.repo";
import {
    createRestaurantMember,
    findMemberWithRoleName,
    updateMember,
    deleteMember,
} from "../../../src/app/rbac/repository/restaurant_member.repo";
import {setMemberBranches, countBranchesByIdsAndRestaurant} from "../../../src/app/rbac/repository/member-branch.repo";
import {createPasswordReset} from "../../../src/app/auth/repository/password-reset.repo";
import {MemberService} from "../../../src/app/rbac/service/member.service";
import {MemberStatus} from "../../../src/app/rbac/enums";
import {
    CannotAssignBranchesToOwnerError,
    CannotCreateOwnerUserError,
    CannotDeleteOwnerError,
    InvalidBranchIdsError,
    MemberNotFoundError,
    RoleNotFoundError,
} from "../../../src/app/rbac/errors";
import {User} from "../../../src/app/user/entity/user.entity";
import {EmailStub} from "../../helpers/stubs/email-stub";

const findRoleByNameMock = findRoleByName as jest.Mock;
const createMemberMock = createRestaurantMember as jest.Mock;
const findMemberWithRoleMock = findMemberWithRoleName as jest.Mock;
const updateMemberMock = updateMember as jest.Mock;
const deleteMemberMock = deleteMember as jest.Mock;
const setMemberBranchesMock = setMemberBranches as jest.Mock;
const countBranchesMock = countBranchesByIdsAndRestaurant as jest.Mock;
const createPasswordResetMock = createPasswordReset as jest.Mock;

describe("MemberService", () => {
    let userService: {create: jest.Mock};
    let emailStub: EmailStub;
    let service: MemberService;

    beforeEach(() => {
        jest.clearAllMocks();
        userService = {create: jest.fn()};
        emailStub = new EmailStub();
        service = new MemberService(userService as never, emailStub);
    });

    describe("createMember", () => {
        const dto = {
            email: "mgr@example.com",
            name: "Manager",
            phoneNumber: "01012345678",
            role: "branch_manager",
            branchIds: [11, 12],
        };

        it("blocks creating another owner via createMember", async () => {
            await expect(service.createMember(10, {...dto, role: "owner"})).rejects.toBe(CannotCreateOwnerUserError);
        });

        it("throws RoleNotFoundError for an unknown role", async () => {
            findRoleByNameMock.mockResolvedValue(undefined);

            await expect(service.createMember(10, {...dto, role: "ghost"})).rejects.toBe(RoleNotFoundError);
        });

        it("throws InvalidBranchIdsError when any branch does not belong to the restaurant", async () => {
            findRoleByNameMock.mockResolvedValue(2);
            countBranchesMock.mockResolvedValue(1);

            await expect(service.createMember(10, dto)).rejects.toBe(InvalidBranchIdsError);
            expect(userService.create).not.toHaveBeenCalled();
        });

        it("creates user, inactive member, branch assignments, and invite email atomically", async () => {
            findRoleByNameMock.mockResolvedValue(2);
            countBranchesMock.mockResolvedValue(2);
            userService.create.mockResolvedValue(new User({id: 55, email: dto.email}));
            createMemberMock.mockResolvedValue({id: 88});

            const res = await service.createMember(10, dto);

            expect(createMemberMock).toHaveBeenCalledWith(
                expect.objectContaining({restaurantId: 10, userId: 55, roleId: 2, status: MemberStatus.INACTIVE}),
                mockTrx,
            );
            expect(setMemberBranchesMock).toHaveBeenCalledWith(88, expect.any(Array), mockTrx);
            expect(createPasswordResetMock).toHaveBeenCalledTimes(1);
            expect(emailStub.sent).toHaveLength(1);
            expect(mockTrx.commit).toHaveBeenCalledTimes(1);
            expect(res.member).toMatchObject({id: 88, status: MemberStatus.INACTIVE, branchIds: [11, 12]});
        });
    });

    describe("updateMember & deleteMember", () => {
        it("rejects cross-restaurant member access with MemberNotFoundError", async () => {
            findMemberWithRoleMock.mockResolvedValue({
                member: {id: 88, restaurantId: 999},
                roleName: "staff",
            });

            await expect(service.updateMember(10, 88, {status: "active"})).rejects.toBe(MemberNotFoundError);
            await expect(service.deleteMember(10, 88)).rejects.toBe(MemberNotFoundError);
            expect(updateMemberMock).not.toHaveBeenCalled();
            expect(deleteMemberMock).not.toHaveBeenCalled();
        });

        it("blocks deleting the restaurant owner", async () => {
            findMemberWithRoleMock.mockResolvedValue({
                member: {id: 1, restaurantId: 10},
                roleName: "owner",
            });

            await expect(service.deleteMember(10, 1)).rejects.toBe(CannotDeleteOwnerError);
            expect(deleteMemberMock).not.toHaveBeenCalled();
        });

        it("deletes non-owner members belonging to the restaurant", async () => {
            findMemberWithRoleMock.mockResolvedValue({
                member: {id: 88, restaurantId: 10},
                roleName: "staff",
            });

            await service.deleteMember(10, 88);

            expect(deleteMemberMock).toHaveBeenCalledWith(88);
        });
    });

    describe("updateMemberBranches", () => {
        it("blocks assigning explicit branches to an owner", async () => {
            findMemberWithRoleMock.mockResolvedValue({
                member: {id: 1, restaurantId: 10},
                roleName: "owner",
            });

            await expect(service.updateMemberBranches(10, 1, {branchIds: [11]})).rejects.toBe(CannotAssignBranchesToOwnerError);
        });

        it("replaces branch assignments after verifying ownership", async () => {
            findMemberWithRoleMock.mockResolvedValue({
                member: {id: 88, restaurantId: 10},
                roleName: "branch_manager",
            });
            countBranchesMock.mockResolvedValue(2);

            const res = await service.updateMemberBranches(10, 88, {branchIds: [11, 12]});

            expect(setMemberBranchesMock).toHaveBeenCalledWith(88, expect.any(Array));
            expect(res.branchIds).toEqual([11, 12]);
        });
    });
});
