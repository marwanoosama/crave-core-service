jest.mock("../../../src/app/user/repository/users.repo", () => ({
    findUserById: jest.fn(),
    findUserExistsByEmailOrPhone: jest.fn(),
    createUser: jest.fn(),
    updateUser: jest.fn(),
}));

jest.mock("../../../src/app/auth/utils", () => ({
    hashPassword: jest.fn(),
}));

import {
    findUserById,
    findUserExistsByEmailOrPhone,
    createUser,
    updateUser,
} from "../../../src/app/user/repository/users.repo";
import {hashPassword} from "../../../src/app/auth/utils";
import {UserService} from "../../../src/app/user/service/user.service";
import {User} from "../../../src/app/user/entity/user.entity";
import {SystemRole} from "../../../src/app/user/enums";
import {UserNotFoundError} from "../../../src/app/user/errors";
import {UserAlreadyExistsError} from "../../../src/app/auth/errors";

const findUserByIdMock = findUserById as jest.Mock;
const findExistsMock = findUserExistsByEmailOrPhone as jest.Mock;
const createUserMock = createUser as jest.Mock;
const updateUserMock = updateUser as jest.Mock;
const hashPasswordMock = hashPassword as jest.Mock;

function makeUser(overrides: Partial<User> = {}): User {
    return new User({
        id: 1,
        email: "alice@example.com",
        phone: "01012345678",
        name: "Alice",
        passwordHash: "hashed-pw",
        systemRole: SystemRole.CUSTOMER,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
        ...overrides,
    });
}

describe("UserService", () => {
    let service: UserService;

    beforeEach(() => {
        jest.clearAllMocks();
        service = new UserService();
    });

    describe("create", () => {
        it("rejects duplicate email or phone with UserAlreadyExistsError", async () => {
            findExistsMock.mockResolvedValue(true);

            await expect(service.create({
                email: "alice@example.com",
                phone: "01012345678",
                name: "Alice",
                password: "Str0ng!Password",
                systemRole: SystemRole.CUSTOMER,
            })).rejects.toBe(UserAlreadyExistsError);

            expect(createUserMock).not.toHaveBeenCalled();
        });

        it("hashes a non-empty password and forwards the transaction", async () => {
            findExistsMock.mockResolvedValue(false);
            hashPasswordMock.mockResolvedValue("hashed-secret");
            const created = makeUser({passwordHash: "hashed-secret"});
            createUserMock.mockResolvedValue(created);
            const fakeTrx = {} as never;

            const result = await service.create({
                email: "alice@example.com",
                phone: "01012345678",
                name: "Alice",
                password: "Str0ng!Password",
                systemRole: SystemRole.CUSTOMER,
            }, fakeTrx);

            expect(hashPasswordMock).toHaveBeenCalledWith("Str0ng!Password");
            expect(createUserMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    email: "alice@example.com",
                    passwordHash: "hashed-secret",
                    systemRole: SystemRole.CUSTOMER,
                }),
                fakeTrx,
            );
            expect(result).toBe(created);
        });

        it("stores an empty passwordHash when creating an invited user without a password", async () => {
            findExistsMock.mockResolvedValue(false);
            createUserMock.mockResolvedValue(makeUser({passwordHash: ""}));

            await service.create({
                email: "staff@example.com",
                phone: "01099999999",
                name: "Staff",
                password: "",
                systemRole: SystemRole.RESTAURANT_USER,
            });

            expect(hashPasswordMock).not.toHaveBeenCalled();
            expect(createUserMock).toHaveBeenCalledWith(
                expect.objectContaining({passwordHash: ""}),
                undefined,
            );
        });
    });

    describe("getByUserId", () => {
        it("throws UserNotFoundError when user does not exist", async () => {
            findUserByIdMock.mockResolvedValue(null);

            await expect(service.getByUserId(99)).rejects.toBe(UserNotFoundError);
        });

        it("returns public profile fields without passwordHash", async () => {
            findUserByIdMock.mockResolvedValue(makeUser());

            await expect(service.getByUserId(1)).resolves.toEqual({
                id: 1,
                email: "alice@example.com",
                name: "Alice",
                phone: "01012345678",
                systemRole: SystemRole.CUSTOMER,
            });
        });
    });

    describe("updateProfile", () => {
        it("throws UserNotFoundError when user does not exist", async () => {
            findUserByIdMock.mockResolvedValue(null);

            await expect(service.updateProfile(99, {name: "Updated"})).rejects.toBe(UserNotFoundError);
            expect(updateUserMock).not.toHaveBeenCalled();
        });

        it("updates and returns the public profile", async () => {
            findUserByIdMock.mockResolvedValue(makeUser());
            updateUserMock.mockResolvedValue(makeUser({name: "Alice Updated", phone: "01011112222"}));

            await expect(service.updateProfile(1, {name: "Alice Updated", phone: "01011112222"})).resolves.toEqual({
                id: 1,
                email: "alice@example.com",
                name: "Alice Updated",
                phone: "01011112222",
                systemRole: SystemRole.CUSTOMER,
            });
        });
    });

    describe("getAgentById", () => {
        it("throws UserNotFoundError when user is missing", async () => {
            findUserByIdMock.mockResolvedValue(null);

            await expect(service.getAgentById(10)).rejects.toBe(UserNotFoundError);
        });

        it("throws UserNotFoundError when user is not a delivery agent", async () => {
            findUserByIdMock.mockResolvedValue(makeUser({id: 10, systemRole: SystemRole.CUSTOMER}));

            await expect(service.getAgentById(10)).rejects.toBe(UserNotFoundError);
        });

        it("returns agent contact details when user is a delivery agent", async () => {
            findUserByIdMock.mockResolvedValue(makeUser({
                id: 10,
                name: "Rider One",
                phone: "01055556666",
                systemRole: SystemRole.DELIVERY_AGENT,
            }));

            await expect(service.getAgentById(10)).resolves.toEqual({
                id: 10,
                name: "Rider One",
                phone: "01055556666",
            });
        });
    });
});
