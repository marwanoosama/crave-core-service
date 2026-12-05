import {db} from "../../src/lib/knex/knex";
import {env} from "../../src/lib/config/env";
import {createAccessToken, hashPassword} from "../../src/app/auth/utils";
import {SystemRole} from "../../src/app/user/enums";
import {RestaurantStatus} from "../../src/app/restaurant/enums";
import {Currency} from "../../src/app/branch/enums";
import {MemberStatus} from "../../src/app/rbac/enums";

let seq = 0;

export function authCookie(payload: {
    userId: number;
    role: SystemRole;
    email: string;
    restaurantId?: number;
    restaurantRole?: string;
    branchIds?: number[];
}): string {
    return `access_token=${createAccessToken(payload)}`;
}

export function internalHeaders(): Record<string, string> {
    return {"api-key": env.internal.apiKey};
}

export async function seedUser(overrides: {
    email?: string;
    phone?: string;
    name?: string;
    password?: string;
    systemRole?: SystemRole;
} = {}): Promise<{id: number; email: string; phone: string; name: string; systemRole: SystemRole}> {
    seq += 1;
    const now = new Date();
    const email = overrides.email ?? `user${seq}@test.com`;
    const phone = overrides.phone ?? `010${String(10000000 + seq).slice(-8)}`;
    const name = overrides.name ?? `User ${seq}`;
    const systemRole = overrides.systemRole ?? SystemRole.CUSTOMER;
    const passwordHash = await hashPassword(overrides.password ?? "Str0ng!Pass1");

    const [row] = await db("users").insert({
        email,
        phone,
        name,
        password_hash: passwordHash,
        system_role: systemRole,
        created_at: now,
        updated_at: now,
    }).returning(["id", "email", "phone", "name", "system_role"]);

    return {
        id: Number(row.id),
        email: row.email,
        phone: row.phone,
        name: row.name,
        systemRole: row.system_role as SystemRole,
    };
}

export async function seedRestaurantWithOwner(overrides: {
    name?: string;
    status?: RestaurantStatus;
    primaryCountry?: string;
    ownerEmail?: string;
} = {}): Promise<{
    owner: {id: number; email: string; phone: string; name: string; systemRole: SystemRole};
    restaurantId: number;
    ownerMemberId: number;
    ownerCookie: string;
}> {
    const owner = await seedUser({
        email: overrides.ownerEmail,
        systemRole: SystemRole.RESTAURANT_USER,
    });
    const now = new Date();
    const [rest] = await db("restaurants").insert({
        owner_id: owner.id,
        name: overrides.name ?? "Test Kitchen",
        logo_url: "",
        status: overrides.status ?? RestaurantStatus.ACTIVE,
        primary_country: overrides.primaryCountry ?? "EG",
        created_at: now,
        updated_at: now,
        status_updated_at: now,
    }).returning(["id"]);

    const roleRow = await db("roles").select("id").where("name", "owner").first();
    const [member] = await db("restaurant_members").insert({
        restaurant_id: Number(rest.id),
        user_id: owner.id,
        role_id: roleRow.id,
        status: MemberStatus.ACTIVE,
        created_at: now,
        updated_at: now,
    }).returning(["id"]);

    const restaurantId = Number(rest.id);
    const ownerCookie = authCookie({
        userId: owner.id,
        role: SystemRole.RESTAURANT_USER,
        email: owner.email,
        restaurantId,
        restaurantRole: "owner",
        branchIds: [],
    });

    return {
        owner,
        restaurantId,
        ownerMemberId: Number(member.id),
        ownerCookie,
    };
}

export async function seedBranch(restaurantId: number, overrides: {
    label?: string;
    lat?: number;
    lng?: number;
    isActive?: boolean;
    acceptOrders?: boolean;
    deliveryRadius?: number;
    deliveryFee?: number;
    commission?: number;
    currency?: Currency;
} = {}): Promise<{id: number}> {
    seq += 1;
    const now = new Date();
    const [row] = await db("restaurant_branches").insert({
        restaurant_id: restaurantId,
        country_code: "EG",
        address_text: "123 Nile Corniche",
        label: overrides.label ?? `Branch ${seq}`,
        lat: overrides.lat ?? 30.0444,
        lng: overrides.lng ?? 31.2357,
        is_active: overrides.isActive ?? true,
        opens_at: "09:00:00",
        closes_at: "23:00:00",
        accept_orders: overrides.acceptOrders ?? true,
        delivery_radius: overrides.deliveryRadius ?? 5,
        delivery_fee: overrides.deliveryFee ?? 2000,
        currency: overrides.currency ?? Currency.EGP,
        commission: overrides.commission ?? 10,
        created_at: now,
        updated_at: now,
    }).returning(["id"]);

    return {id: Number(row.id)};
}

export async function seedProductWithStock(
    restaurantId: number,
    branchId: number,
    overrides: {
        name?: string;
        price?: number;
        stock?: number;
        isAvailable?: boolean;
    } = {},
): Promise<{productId: number}> {
    seq += 1;
    const now = new Date();
    const [prod] = await db("products").insert({
        name: overrides.name ?? `Product ${seq}`,
        description: "Fresh item",
        restaurant_id: restaurantId,
        created_at: now,
        updated_at: now,
    }).returning(["id"]);

    const productId = Number(prod.id);
    await db("product_branch_details")
        .where({branch_id: branchId, product_id: productId})
        .update({
            price: overrides.price ?? 12000,
            stock: overrides.stock ?? 10,
            is_available: overrides.isAvailable ?? true,
        });

    return {productId};
}
