import type {Knex} from "knex";

/**
 * Seed of the analytics-service permission (see crave-analytics-service docs/system-design.md §RBAC).
 *
 * The unique index on (resource, action) and the ON CONFLICT DO NOTHING
 * clauses make re-seeding safe.
 *
 *   Resource:  analytics
 *   Actions:   read
 *   Grants:    owner | branch_manager  (system_admin bypasses RBAC; staff/customer ⇒ 403)
 */
export async function up(knex: Knex): Promise<void> {
    await knex.raw(`
        INSERT INTO permissions (resource, action, created_at) VALUES
            ('analytics', 'read', NOW())
        ON CONFLICT (resource, action) DO NOTHING;
    `);

    await knex.raw(`
        INSERT INTO role_permissions (role_id, permission_id, created_at)
        SELECT r.id, p.id, NOW()
        FROM roles r, permissions p
        WHERE r.name IN ('owner', 'branch_manager')
          AND p.resource = 'analytics'
          AND p.action = 'read'
        ON CONFLICT DO NOTHING;
    `);
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw(`
        DELETE FROM role_permissions
        WHERE permission_id IN (
            SELECT id FROM permissions WHERE resource = 'analytics'
        );
        DELETE FROM permissions WHERE resource = 'analytics';
    `);
}
