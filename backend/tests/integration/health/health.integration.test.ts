import request from "supertest";
import {createApp} from "../../../src/app";

const app = createApp();

describe("GET /api/health", () => {
    it("returns 200 OK when Postgres is reachable", async () => {
        const res = await request(app).get("/api/health");

        expect(res.statusCode).toBe(200);
        expect(res.text).toBe("OK");
    });
});
