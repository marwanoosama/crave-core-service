jest.mock("../../../src/app/customer-address/repository/customer-address.repo", () => ({
    findAddressesByUserId: jest.fn(),
    findAddressById: jest.fn(),
    createAddress: jest.fn(),
    updateAddress: jest.fn(),
    deleteAddress: jest.fn(),
    clearDefaultByUserId: jest.fn(),
}));

import {
    findAddressesByUserId,
    findAddressById,
    createAddress,
    updateAddress,
    deleteAddress,
    clearDefaultByUserId,
} from "../../../src/app/customer-address/repository/customer-address.repo";
import {CustomerAddressService} from "../../../src/app/customer-address/service/customer-address.service";
import {AddressType} from "../../../src/app/customer-address/enums";
import {AddressNotFoundError} from "../../../src/app/customer-address/errors";

const findByUserMock = findAddressesByUserId as jest.Mock;
const findByIdMock = findAddressById as jest.Mock;
const createAddressMock = createAddress as jest.Mock;
const updateAddressMock = updateAddress as jest.Mock;
const deleteAddressMock = deleteAddress as jest.Mock;
const clearDefaultMock = clearDefaultByUserId as jest.Mock;

function makeAddress(overrides: Record<string, unknown> = {}) {
    return {
        id: 5,
        userId: 1,
        label: "Home",
        country: "EG",
        city: "Cairo",
        street: "Tahrir St",
        building: "12",
        apartmentNumber: "4A",
        type: AddressType.HOME,
        lat: 30.0444,
        lng: 31.2357,
        isDefault: true,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        ...overrides,
    };
}

describe("CustomerAddressService", () => {
    let service: CustomerAddressService;

    beforeEach(() => {
        jest.clearAllMocks();
        service = new CustomerAddressService();
    });

    describe("getByUserId", () => {
        it("maps addresses without leaking userId or timestamps", async () => {
            findByUserMock.mockResolvedValue([makeAddress()]);

            const result = await service.getByUserId(1);

            expect(result).toEqual([{
                id: 5,
                label: "Home",
                country: "EG",
                city: "Cairo",
                street: "Tahrir St",
                building: "12",
                apartmentNumber: "4A",
                type: AddressType.HOME,
                lat: 30.0444,
                lng: 31.2357,
                isDefault: true,
            }]);
        });
    });

    describe("getById", () => {
        it("throws AddressNotFoundError when missing", async () => {
            findByIdMock.mockResolvedValue(undefined);

            await expect(service.getById(999)).rejects.toBe(AddressNotFoundError);
        });

        it("returns internal address view including userId", async () => {
            findByIdMock.mockResolvedValue(makeAddress());

            await expect(service.getById(5)).resolves.toEqual({
                id: 5,
                userId: 1,
                label: "Home",
                country: "EG",
                city: "Cairo",
                street: "Tahrir St",
                building: "12",
                apartmentNumber: "4A",
                lat: 30.0444,
                lng: 31.2357,
            });
        });
    });

    describe("create", () => {
        const dto = {
            label: "Work",
            country: "EG",
            city: "Cairo",
            street: "Nile St",
            type: AddressType.OFFICE,
            lat: 30.05,
            lng: 31.24,
            isDefault: true,
        };

        it("clears existing defaults before creating a new default address", async () => {
            createAddressMock.mockResolvedValue(makeAddress({...dto}));

            await service.create(1, dto);

            expect(clearDefaultMock).toHaveBeenCalledWith(1);
            expect(createAddressMock).toHaveBeenCalledWith({userId: 1, ...dto});
        });

        it("does not clear existing defaults when isDefault is false", async () => {
            createAddressMock.mockResolvedValue(makeAddress({...dto, isDefault: false}));

            await service.create(1, {...dto, isDefault: false});

            expect(clearDefaultMock).not.toHaveBeenCalled();
        });
    });

    describe("update", () => {
        it("throws AddressNotFoundError when address belongs to another user", async () => {
            findByIdMock.mockResolvedValue(makeAddress({userId: 2}));

            await expect(service.update(1, 5, {label: "Stolen"})).rejects.toBe(AddressNotFoundError);
            expect(updateAddressMock).not.toHaveBeenCalled();
        });

        it("clears previous defaults when promoting an address to default", async () => {
            findByIdMock.mockResolvedValue(makeAddress({userId: 1, isDefault: false}));
            updateAddressMock.mockResolvedValue(makeAddress({userId: 1, isDefault: true, label: "Primary"}));

            const result = await service.update(1, 5, {label: "Primary", isDefault: true});

            expect(clearDefaultMock).toHaveBeenCalledWith(1);
            expect(updateAddressMock).toHaveBeenCalledWith(5, {label: "Primary", isDefault: true});
            expect(result.isDefault).toBe(true);
        });
    });

    describe("remove", () => {
        it("throws AddressNotFoundError when missing or owned by another user", async () => {
            findByIdMock.mockResolvedValue(makeAddress({userId: 99}));

            await expect(service.remove(1, 5)).rejects.toBe(AddressNotFoundError);
            expect(deleteAddressMock).not.toHaveBeenCalled();
        });

        it("deletes the address when owned by the caller", async () => {
            findByIdMock.mockResolvedValue(makeAddress({userId: 1}));

            await service.remove(1, 5);

            expect(deleteAddressMock).toHaveBeenCalledWith(5);
        });
    });
});
