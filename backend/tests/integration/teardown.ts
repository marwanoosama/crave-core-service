import "../helpers/load-test-env";

export default async function globalTeardown() {
    const {db} = require("../../src/lib/knex/knex");
    await db.destroy();
}
