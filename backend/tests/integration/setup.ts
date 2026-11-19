import "../helpers/load-test-env";

export default async function globalSetup() {
    const {db} = require("../../src/lib/knex/knex");
    await db.migrate.latest();
}
