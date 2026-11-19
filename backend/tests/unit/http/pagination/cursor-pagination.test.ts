import {
    applyCursorPagination,
    applyFilters,
    buildPaginationResult,
} from "../../../../src/lib/http/pagination/cursor-pagination";

function makeQuery() {
    const query: any = {};
    query.where = jest.fn().mockReturnValue(query);
    query.whereLike = jest.fn().mockReturnValue(query);
    query.whereIn = jest.fn().mockReturnValue(query);
    query.orderBy = jest.fn().mockReturnValue(query);
    query.limit = jest.fn().mockReturnValue(query);
    return query;
}

describe("applyCursorPagination", () => {
    it("returns the query untouched when there is no sort field", () => {
        const query = makeQuery();

        const result = applyCursorPagination(query, {
            limit: 10,
            sortBy: "",
            sortOrder: "asc",
        });

        expect(result).toBe(query);
        expect(query.orderBy).not.toHaveBeenCalled();
        expect(query.limit).not.toHaveBeenCalled();
    })

    it("orders by the snake case column and fetches one extra row", () => {
        const query = makeQuery();

        applyCursorPagination(query, {
            limit: 10,
            sortBy: "createdAt",
            sortOrder: "desc",
        });

        expect(query.where).not.toHaveBeenCalled();
        expect(query.orderBy).toHaveBeenCalledWith("created_at", "desc");
        expect(query.limit).toHaveBeenCalledWith(11);
    })

    it("uses a greater-than cursor for ascending order", () => {
        const query = makeQuery();

        applyCursorPagination(query, {
            cursor: "2026-01-01",
            limit: 5,
            sortBy: "createdAt",
            sortOrder: "asc",
        });

        expect(query.where).toHaveBeenCalledWith("created_at", ">", "2026-01-01");
    })

    it("uses a less-than cursor for descending order", () => {
        const query = makeQuery();

        applyCursorPagination(query, {
            cursor: "2026-01-01",
            limit: 5,
            sortBy: "createdAt",
            sortOrder: "desc",
        });

        expect(query.where).toHaveBeenCalledWith("created_at", "<", "2026-01-01");
    })
});

describe("applyFilters", () => {
    it.each([
        ["eq", "status", "active", "where", ["status", "active"]],
        ["gt", "age", "25", "where", ["age", ">", "25"]],
        ["lt", "age", "25", "where", ["age", "<", "25"]],
        ["lte", "age", "25", "where", ["age", "<=", "25"]],
        ["gte", "age", "25", "where", ["age", ">=", "25"]],
    ] as const)("applies the %s operator", (operator, field, value, method, args) => {
        const query = makeQuery();

        applyFilters(query, [{field, operator, value}]);

        expect(query[method]).toHaveBeenCalledWith(...args);
    })

    it("wraps like values with wildcards", () => {
        const query = makeQuery();

        applyFilters(query, [{field: "name", operator: "like", value: "abdullah"}]);

        expect(query.whereLike).toHaveBeenCalledWith("name", "%abdullah%");
    })

    it("passes an array to whereIn", () => {
        const query = makeQuery();

        applyFilters(query, [{field: "id", operator: "in", value: ["1", "2"]}]);

        expect(query.whereIn).toHaveBeenCalledWith("id", ["1", "2"]);
    })

    it("wraps a single in value in an array", () => {
        const query = makeQuery();

        applyFilters(query, [{field: "id", operator: "in", value: "1"}]);

        expect(query.whereIn).toHaveBeenCalledWith("id", ["1"]);
    })

    it("returns the same query", () => {
        const query = makeQuery();

        expect(applyFilters(query, [])).toBe(query);
    })
});

describe("buildPaginationResult", () => {
    it("returns an empty page when there are no rows", () => {
        expect(buildPaginationResult([], 10, "createdAt")).toEqual({
            data: [],
            meta: {nextCursor: null, hasMore: false, count: 0},
        });
    })

    it("returns all rows when there is no extra row", () => {
        const rows = [{createdAt: "a"}, {createdAt: "b"}];

        const result = buildPaginationResult(rows, 2, "createdAt");

        expect(result.data).toEqual(rows);
        expect(result.meta).toEqual({nextCursor: null, hasMore: false, count: 2});
    })

    it("trims the extra row and uses the last returned row as the cursor", () => {
        const rows = [{createdAt: "a"}, {createdAt: "b"}, {createdAt: "c"}];

        const result = buildPaginationResult(rows, 2, "createdAt");

        expect(result.data).toEqual([{createdAt: "a"}, {createdAt: "b"}]);
        expect(result.meta).toEqual({nextCursor: "b", hasMore: true, count: 2});
    })

    it("returns a null cursor when the extra row exists but the sort field is missing", () => {
        const rows = [{id: 1}, {id: 2}, {id: 3}];

        const result = buildPaginationResult(rows, 2, "createdAt");

        expect(result.meta).toEqual({nextCursor: null, hasMore: true, count: 2});
    })
});
