import "../helpers/load-test-env";

export default async function globalSetup(): Promise<void> {
    const {db} = require("../../src/lib/knex/knex");
    await db.migrate.latest();

    const {up: seedRbac} = require("../../src/migrations/20260327014716_seed_rbac_data");
    const {up: seedOrdersRbac} = require("../../src/migrations/20260418000001_seed_order_service_permissions");
    const {up: seedAnalyticsRbac} = require("../../src/migrations/20261112000001_seed_analytics_permissions");
    await seedRbac(db);
    await seedOrdersRbac(db);
    await seedAnalyticsRbac(db);
}
