import {parsePaginationQuery, parseFilters} from "../../../../src/lib/http/pagination/parse-query";

describe("parsePaginationQuery", () => {
    it("defaults to createdAt ascending", () => {
        const result = parsePaginationQuery({limit: "10"});

        expect(result.sortBy).toBe("createdAt");
        expect(result.sortOrder).toBe("asc");
        expect(result.limit).toBe(10);
    })

    it("accepts an allowed sort field", () => {
        const result = parsePaginationQuery({sortBy: "name", limit: "5"}, ["name"]);

        expect(result.sortBy).toBe("name");
    })

    it("falls back to createdAt for a disallowed sort field", () => {
        const result = parsePaginationQuery({sortBy: "password_hash", limit: "5"}, ["name"]);

        expect(result.sortBy).toBe("createdAt");
    })

    it("accepts desc as the sort order", () => {
        const result = parsePaginationQuery({sortOrder: "desc", limit: "5"});

        expect(result.sortOrder).toBe("desc");
    })

    it("defaults any other sort order to asc", () => {
        const result = parsePaginationQuery({sortOrder: "sideways", limit: "5"});

        expect(result.sortOrder).toBe("asc");
    })

    it("caps the limit at 1000", () => {
        const result = parsePaginationQuery({limit: "5000"});

        expect(result.limit).toBe(1000);
    })

    it("passes the cursor through", () => {
        const result = parsePaginationQuery({cursor: "2026-01-01", limit: "20"});

        expect(result.cursor).toBe("2026-01-01");
    })
});

describe("parseFilters", () => {
    it("returns an empty list when no filters are provided", () => {
        expect(parseFilters({}, ["status"])).toEqual([]);
    })

    it("returns an empty list when filter is not an object", () => {
        expect(parseFilters({filter: "status"}, ["status"])).toEqual([]);
    })

    it("parses allowed fields and operators", () => {
        const result = parseFilters(
            {filter: {status: {eq: "active"}, age: {gte: "25", lte: "40"}}},
            ["status", "age"],
        );

        expect(result).toEqual([
            {field: "status", operator: "eq", value: "active"},
            {field: "age", operator: "gte", value: "25"},
            {field: "age", operator: "lte", value: "40"},
        ]);
    })

    it("ignores fields that are not allowed", () => {
        const result = parseFilters(
            {filter: {status: {eq: "active"}, password_hash: {eq: "secret"}}},
            ["status"],
        );

        expect(result).toEqual([{field: "status", operator: "eq", value: "active"}]);
    })

    it("ignores operators that are not allowed", () => {
        const result = parseFilters(
            {filter: {status: {eq: "active", drop: "table"}}},
            ["status"],
        );

        expect(result).toEqual([{field: "status", operator: "eq", value: "active"}]);
    })

    it("ignores fields whose filters are not objects", () => {
        const result = parseFilters(
            {filter: {status: "active", age: {gte: "25"}}},
            ["status", "age"],
        );

        expect(result).toEqual([{field: "age", operator: "gte", value: "25"}]);
    })

    it("passes in values through unchanged", () => {
        const result = parseFilters({filter: {id: {in: "1,2,3"}}}, ["id"]);

        expect(result).toEqual([{field: "id", operator: "in", value: "1,2,3"}]);
    })
});
