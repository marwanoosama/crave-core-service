const mockTrx = {
    commit: jest.fn(),
    rollback: jest.fn(),
};

jest.mock("../../../src/lib/knex/knex", () => ({
    db: {
        transaction: jest.fn(() => Promise.resolve(mockTrx)),
    },
}));

jest.mock("../../../src/app/user/repository/users.repo", () => ({
    findUserByEmail: jest.fn(),
    updateUserPassword: jest.fn(),
}));

jest.mock("../../../src/app/auth/repository/password-reset.repo", () => ({
    createPasswordReset: jest.fn(),
    findLatestPasswordResetByUserId: jest.fn(),
    updatePasswordResetConsumedAt: jest.fn(),
}));

jest.mock("../../../src/app/rbac/repository/restaurant_member.repo", () => ({
    activateMemberByUserId: jest.fn(),
    findRestaurantMemberWithRole: jest.fn(),
}));

jest.mock("../../../src/app/rbac/repository/member-branch.repo", () => ({
    findBranchIdsByMemberId: jest.fn(),
}));

import {findUserByEmail, updateUserPassword} from "../../../src/app/user/repository/users.repo";
import {
    createPasswordReset,
    findLatestPasswordResetByUserId,
    updatePasswordResetConsumedAt,
} from "../../../src/app/auth/repository/password-reset.repo";
import {activateMemberByUserId, findRestaurantMemberWithRole} from "../../../src/app/rbac/repository/restaurant_member.repo";
import {findBranchIdsByMemberId} from "../../../src/app/rbac/repository/member-branch.repo";
import {AuthService} from "../../../src/app/auth/service/auth.service";
import {PasswordReset} from "../../../src/app/auth/entity/password-reset.entity";
import {
    CannotSignupAsSystemAdmin,
    IncorrectCredentials,
    InvalidOTPError,
    RestaurantDataRequiredError,
} from "../../../src/app/auth/errors";
import {
    createRefreshToken,
    hashOTP,
    hashPassword,
    verifyAccessToken,
} from "../../../src/app/auth/utils";
import {SystemRole} from "../../../src/app/user/enums";
import {User} from "../../../src/app/user/entity/user.entity";
import {EmailStub} from "../../helpers/stubs/email-stub";

const findUserByEmailMock = findUserByEmail as jest.Mock;
const updateUserPasswordMock = updateUserPassword as jest.Mock;
const createPasswordResetMock = createPasswordReset as jest.Mock;
const findLatestResetMock = findLatestPasswordResetByUserId as jest.Mock;
const consumeResetMock = updatePasswordResetConsumedAt as jest.Mock;
const activateMemberMock = activateMemberByUserId as jest.Mock;
const findMemberWithRoleMock = findRestaurantMemberWithRole as jest.Mock;
const findBranchIdsMock = findBranchIdsByMemberId as jest.Mock;

describe("AuthService", () => {
    let restaurantService: {create: jest.Mock};
    let userService: {create: jest.Mock};
    let memberService: {createOwnerMember: jest.Mock};
    let emailStub: EmailStub;
    let service: AuthService;

    beforeEach(() => {
        jest.clearAllMocks();
        restaurantService = {create: jest.fn()};
        userService = {create: jest.fn()};
        memberService = {createOwnerMember: jest.fn()};
        emailStub = new EmailStub();
        service = new AuthService(
            restaurantService as never,
            userService as never,
            memberService as never,
            emailStub,
        );
    });

    describe("register", () => {
        it("forbids registering as system_admin", async () => {
            await expect(service.register({
                email: "admin@example.com",
                phone: "01012345678",
                name: "Admin",
                password: "Str0ng!Password",
                role: SystemRole.SYSTEM_ADMIN,
            })).rejects.toBe(CannotSignupAsSystemAdmin);

            expect(userService.create).not.toHaveBeenCalled();
        });

        it("rolls back when a restaurant_user omits restaurant details", async () => {
            userService.create.mockResolvedValue(new User({
                id: 1,
                email: "owner@example.com",
                phone: "01012345678",
                name: "Owner",
                systemRole: SystemRole.RESTAURANT_USER,
            }));

            await expect(service.register({
                email: "owner@example.com",
                phone: "01012345678",
                name: "Owner",
                password: "Str0ng!Password",
                role: SystemRole.RESTAURANT_USER,
            })).rejects.toBe(RestaurantDataRequiredError);

            expect(mockTrx.rollback).toHaveBeenCalledTimes(1);
            expect(mockTrx.commit).not.toHaveBeenCalled();
        });

        it("registers a restaurant owner, creates restaurant and owner member, and embeds claims", async () => {
            userService.create.mockResolvedValue(new User({
                id: 7,
                email: "owner@example.com",
                phone: "01012345678",
                name: "Owner",
                systemRole: SystemRole.RESTAURANT_USER,
            }));
            restaurantService.create.mockResolvedValue({id: 42, name: "Crave Grill"});
            memberService.createOwnerMember.mockResolvedValue({id: 3});

            const res = await service.register({
                email: "owner@example.com",
                phone: "01012345678",
                name: "Owner",
                password: "Str0ng!Password",
                role: SystemRole.RESTAURANT_USER,
                restaurant: {name: "Crave Grill", primaryCountry: "EG"},
            });

            expect(mockTrx.commit).toHaveBeenCalledTimes(1);
            expect(memberService.createOwnerMember).toHaveBeenCalledWith(42, 7, mockTrx);
            const claims = verifyAccessToken(res.accessToken);
            expect(claims).toMatchObject({
                userId: 7,
                role: SystemRole.RESTAURANT_USER,
                restaurantId: 42,
                restaurantRole: "owner",
                branchIds: [],
            });
        });
    });

    describe("login", () => {
        it("rejects unknown email with IncorrectCredentials", async () => {
            findUserByEmailMock.mockResolvedValue(null);

            await expect(service.login({email: "nobody@example.com", password: "x"})).rejects.toBe(IncorrectCredentials);
        });

        it("rejects wrong password with IncorrectCredentials", async () => {
            const passwordHash = await hashPassword("Right!Pass1");
            findUserByEmailMock.mockResolvedValue(new User({
                id: 1,
                email: "cust@example.com",
                passwordHash,
                systemRole: SystemRole.CUSTOMER,
            }));

            await expect(service.login({email: "cust@example.com", password: "Wrong!Pass1"})).rejects.toBe(IncorrectCredentials);
        });

        it("attaches restaurant role and branchIds when logging in a restaurant_user", async () => {
            const passwordHash = await hashPassword("Right!Pass1");
            findUserByEmailMock.mockResolvedValue(new User({
                id: 9,
                email: "mgr@example.com",
                phone: "01011112222",
                passwordHash,
                systemRole: SystemRole.RESTAURANT_USER,
            }));
            findMemberWithRoleMock.mockResolvedValue({
                member: {id: 15, restaurantId: 33},
                roleName: "branch_manager",
            });
            findBranchIdsMock.mockResolvedValue([101, 102]);

            const res = await service.login({email: "mgr@example.com", password: "Right!Pass1"});

            const claims = verifyAccessToken(res.accessToken);
            expect(claims).toMatchObject({
                userId: 9,
                role: SystemRole.RESTAURANT_USER,
                restaurantId: 33,
                restaurantRole: "branch_manager",
                branchIds: [101, 102],
            });
        });
    });

    describe("forgetPassword", () => {
        it("returns silently without sending email when email is not registered", async () => {
            findUserByEmailMock.mockResolvedValue(null);

            await service.forgetPassword({email: "unknown@example.com"});

            expect(createPasswordResetMock).not.toHaveBeenCalled();
            expect(emailStub.sent).toHaveLength(0);
        });

        it("stores hashed OTP and emails the user when registered", async () => {
            findUserByEmailMock.mockResolvedValue(new User({id: 4, email: "u@example.com"}));

            await service.forgetPassword({email: "u@example.com"});

            expect(createPasswordResetMock).toHaveBeenCalledWith(expect.objectContaining({
                userId: 4,
                otpHash: expect.any(String),
            }));
            expect(emailStub.sent).toHaveLength(1);
            expect(emailStub.sent[0].to).toBe("u@example.com");
        });
    });

    describe("resetPassword & acceptInvite", () => {
        it("rejects mismatched OTP with InvalidOTPError", async () => {
            findUserByEmailMock.mockResolvedValue(new User({id: 4, email: "u@example.com"}));
            findLatestResetMock.mockResolvedValue(new PasswordReset({
                id: 1,
                userId: 4,
                otpHash: hashOTP("123456"),
                expiresAt: new Date(Date.now() + 60_000),
                createdAt: new Date(),
            }));

            await expect(service.resetPassword({
                email: "u@example.com",
                otp: "000000",
                newPassword: "New!Password1",
            })).rejects.toBe(InvalidOTPError);
            expect(updateUserPasswordMock).not.toHaveBeenCalled();
        });

        it("rejects expired OTP with InvalidOTPError", async () => {
            findUserByEmailMock.mockResolvedValue(new User({id: 4, email: "u@example.com"}));
            findLatestResetMock.mockResolvedValue(new PasswordReset({
                id: 1,
                userId: 4,
                otpHash: hashOTP("123456"),
                expiresAt: new Date(Date.now() - 1_000),
                createdAt: new Date(),
            }));

            await expect(service.resetPassword({
                email: "u@example.com",
                otp: "123456",
                newPassword: "New!Password1",
            })).rejects.toBe(InvalidOTPError);
        });

        it("updates password, consumes reset, and activates member on acceptInvite", async () => {
            findUserByEmailMock.mockResolvedValue(new User({id: 4, email: "staff@example.com"}));
            findLatestResetMock.mockResolvedValue(new PasswordReset({
                id: 8,
                userId: 4,
                otpHash: hashOTP("654321"),
                expiresAt: new Date(Date.now() + 60_000),
                createdAt: new Date(),
            }));

            await service.acceptInvite({
                email: "staff@example.com",
                otp: "654321",
                newPassword: "New!Password1",
            });

            expect(updateUserPasswordMock).toHaveBeenCalledWith(4, expect.any(String));
            expect(consumeResetMock).toHaveBeenCalledWith(8);
            expect(activateMemberMock).toHaveBeenCalledWith(4);
        });
    });

    describe("refresh", () => {
        it("rejects missing refresh token with IncorrectCredentials", async () => {
            await expect(service.refresh("")).rejects.toBe(IncorrectCredentials);
        });

        it("mints a fresh access token preserving restaurant claims", async () => {
            const refreshToken = createRefreshToken({
                userId: 9,
                role: SystemRole.RESTAURANT_USER,
                email: "mgr@example.com",
                restaurantId: 33,
                restaurantRole: "branch_manager",
                branchIds: [5],
            });

            const {accessToken} = await service.refresh(refreshToken);

            expect(verifyAccessToken(accessToken)).toMatchObject({
                userId: 9,
                restaurantId: 33,
                restaurantRole: "branch_manager",
                branchIds: [5],
            });
        });
    });
});
