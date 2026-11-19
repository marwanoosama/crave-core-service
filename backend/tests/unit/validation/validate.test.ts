import {validateBody} from "../../../src/lib/validation/validate";
import {ForgetPasswordDTO} from "../../../src/app/auth/dto/auth.dto";
import {AppError} from "../../../src/lib/error/AppError";

describe("validateBody", () => {
    beforeEach(() => {
        jest.spyOn(console, "log").mockImplementation(() => {});
    })

    afterEach(() => {
        jest.restoreAllMocks();
    })

    it("returns a populated DTO for a valid body", async () => {
        const dto = await validateBody(ForgetPasswordDTO, {email: "user@example.com"});

        expect(dto).toBeInstanceOf(ForgetPasswordDTO);
        expect(dto.email).toBe("user@example.com");
    })

    it("rejects an invalid body with a 400 AppError", async () => {
        await expect(validateBody(ForgetPasswordDTO, {email: "not-an-email"}))
            .rejects.toMatchObject({statusCode: 400});
    })

    it("throws an AppError subclass instance", async () => {
        await expect(validateBody(ForgetPasswordDTO, {email: "not-an-email"}))
            .rejects.toBeInstanceOf(AppError);
    })

    it("strips properties that are not part of the DTO", async () => {
        const dto = await validateBody(ForgetPasswordDTO, {
            email: "user@example.com",
            isAdmin: true,
        } as any);

        expect((dto as any).isAdmin).toBeUndefined();
    })
});
