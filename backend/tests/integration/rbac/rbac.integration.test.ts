jest.mock("../../../src/lib/email/init", () => ({
    emailProvider: require("../../helpers/stubs/email-stub").emailStub,
}));

jest.mock("../../../src/lib/cache/init", () => ({
    cacheProvider: require("../../helpers/stubs/cache-stub").cacheStub,
}));

import request from "supertest";
import {createApp} from "../../../src/app";
import {truncateAll} from "../../helpers/db";
import {SystemRole} from "../../../src/app/user/enums";
import {emailStub} from "../../helpers/stubs/email-stub";
import {cacheStub} from "../../helpers/stubs/cache-stub";
import {authCookie, internalHeaders, seedBranch, seedRestaurantWithOwner} from "../../helpers/fixtures";

const app = createApp();

describe("RBAC & Restaurant Members API", () => {
    beforeEach(async () => {
        await truncateAll();
        emailStub.reset();
        cacheStub.reset();
    });

    it("serves seeded public and internal role permissions", async () => {
        const publicRes = await request(app).get("/api/roles/branch_manager/permissions");
        expect(publicRes.statusCode).toBe(200);
        expect(publicRes.body.data.role).toBe("branch_manager");
        expect(publicRes.body.data.permissions.length).toBeGreaterThan(0);

        const missingQuery = await request(app)
            .get("/api/internal/rbac/permissions")
            .set(internalHeaders());
        expect(missingQuery.statusCode).toBe(400);

        const internalRes = await request(app)
            .get("/api/internal/rbac/permissions?role=staff")
            .set(internalHeaders());
        expect(internalRes.statusCode).toBe(200);
        expect(internalRes.body.data.permissions).toEqual(
            expect.arrayContaining(["core:product:read", "orders:read"]),
        );
    });

    it("invites members, updates roles and branch assignments, enforces RBAC on staff, and protects the owner", async () => {
        const {restaurantId, ownerMemberId, ownerCookie} = await seedRestaurantWithOwner();
        const b1 = await seedBranch(restaurantId, {label: "Branch 1"});
        const b2 = await seedBranch(restaurantId, {label: "Branch 2"});
        const other = await seedRestaurantWithOwner();
        const foreignBranch = await seedBranch(other.restaurantId);

        const badBranchInvite = await request(app)
            .post(`/api/restaurants/${restaurantId}/members`)
            .set("Cookie", ownerCookie)
            .send({
                email: "bad@test.com",
                name: "Bad",
                phoneNumber: "01011112222",
                role: "staff",
                branchIds: [foreignBranch.id],
            });
        expect(badBranchInvite.statusCode).toBe(400);

        const inviteRes = await request(app)
            .post(`/api/restaurants/${restaurantId}/members`)
            .set("Cookie", ownerCookie)
            .send({
                email: "staff@test.com",
                name: "Staff Member",
                phoneNumber: "01033334444",
                role: "staff",
                branchIds: [b1.id],
            });
        expect(inviteRes.statusCode).toBe(201);
        expect(emailStub.sent).toHaveLength(1);
        const memberId = Number(inviteRes.body.data.member.id);
        const staffUserId = Number(inviteRes.body.data.member.userId);

        const staffCookie = authCookie({
            userId: staffUserId,
            role: SystemRole.RESTAURANT_USER,
            email: "staff@test.com",
            restaurantId,
            restaurantRole: "staff",
            branchIds: [b1.id],
        });

        const staffCreateProduct = await request(app)
            .post(`/api/restaurants/${restaurantId}/products`)
            .set("Cookie", staffCookie)
            .send({name: "Forbidden Product"});
        expect(staffCreateProduct.statusCode).toBe(403);

        const listRes = await request(app)
            .get(`/api/restaurants/${restaurantId}/members`)
            .set("Cookie", ownerCookie);
        expect(listRes.statusCode).toBe(200);
        expect(listRes.body.data.data).toHaveLength(2);

        const promoteRes = await request(app)
            .patch(`/api/restaurants/${restaurantId}/members/${memberId}`)
            .set("Cookie", ownerCookie)
            .send({role: "branch_manager", status: "active"});
        expect(promoteRes.statusCode).toBe(200);

        const reassignRes = await request(app)
            .put(`/api/restaurants/${restaurantId}/members/${memberId}/branches`)
            .set("Cookie", ownerCookie)
            .send({branchIds: [b1.id, b2.id]});
        expect(reassignRes.statusCode).toBe(200);
        expect(reassignRes.body.data.branchIds).toEqual([b1.id, b2.id]);

        const deleteOwnerAttempt = await request(app)
            .delete(`/api/restaurants/${restaurantId}/members/${ownerMemberId}`)
            .set("Cookie", ownerCookie);
        expect(deleteOwnerAttempt.statusCode).toBe(400);

        const deleteStaffRes = await request(app)
            .delete(`/api/restaurants/${restaurantId}/members/${memberId}`)
            .set("Cookie", ownerCookie);
        expect(deleteStaffRes.statusCode).toBe(200);
    });
});
