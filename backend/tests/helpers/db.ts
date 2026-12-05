import { db } from "../../src/lib/knex/knex";

export async function truncateAll(): Promise<void> {
    const result: { rows: { tableName: string }[] } =
        await db.raw<{ rows: { tableName: string }[] }>(`
      SELECT tablename AS "tableName" FROM pg_tables
      WHERE schemaname = 'public'
      AND tablename NOT IN (
        'knex_migrations',
        'knex_migrations_lock',
        'spatial_ref_sys',
        'roles',
        'permissions',
        'role_permissions'
      )
    `);

    if (result.rows.length === 0) return;

    const tableNames: string = result.rows
        .map((r: { tableName: string }): string => `"${r.tableName}"`)
        .join(', ');

    await db.raw(`TRUNCATE TABLE ${tableNames} RESTART IDENTITY CASCADE`);
}