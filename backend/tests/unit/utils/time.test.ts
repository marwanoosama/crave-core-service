import {toMs, toSeconds} from "../../../src/pkg/utils/time";

describe("toMs", () => {
    it("converts seconds to milliseconds", () => {
        expect(toMs(1, 's')).toBe(1000);
    })

    it("converts minutes to milliseconds", () => {
        expect(toMs(2, 'm')).toBe(120000);
    })

    it("converts hours to milliseconds", () => {
        expect(toMs(1, 'h')).toBe(3600000);
    })

    it("converts days to milliseconds", () => {
        expect(toMs(2, 'd')).toBe(172800000);
    })

    it("handles zero", () => {
        expect(toMs(0, 'h')).toBe(0);
    })
});

describe("toSeconds", () => {
    it("converts seconds to seconds", () => {
        expect(toSeconds(5, 's')).toBe(5);
    })

    it("converts minutes to seconds", () => {
        expect(toSeconds(2, 'm')).toBe(120);
    })

    it("converts hours to seconds", () => {
        expect(toSeconds(1, 'h')).toBe(3600);
    })

    it("converts days to seconds", () => {
        expect(toSeconds(1, 'd')).toBe(86400);
    })
});
