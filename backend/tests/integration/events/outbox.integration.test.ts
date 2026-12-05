jest.mock("../../../src/lib/events/init", () => ({
    messageBroker: {
        connect: jest.fn(() => Promise.resolve()),
        publishConfirmed: jest.fn(() => Promise.resolve()),
    },
}));

import {truncateAll} from "../../helpers/db";
import {db} from "../../../src/lib/knex/knex";
import {messageBroker} from "../../../src/lib/events/init";
import {EVENT_TYPES} from "../../../src/lib/events/event-types";
import {claimBatch, insertOutboxEvents, markFailed} from "../../../src/lib/events/outbox.repo";
import {drainOutbox} from "../../../src/lib/events/outbox-drain";

const publishMock = messageBroker.publishConfirmed as jest.Mock;

describe("Transactional Outbox (Postgres + drainOutbox)", () => {
    beforeEach(async () => {
        await truncateAll();
        publishMock.mockClear();
        publishMock.mockResolvedValue(undefined);
    });

    it("prevents duplicate claims across concurrent workers via FOR UPDATE SKIP LOCKED", async () => {
        await insertOutboxEvents(db, [
            {
                aggregateType: "restaurants",
                aggregateId: 1,
                eventType: EVENT_TYPES.RESTAURANT_SUSPENDED,
                payload: {restaurantId: 1},
            },
            {
                aggregateType: "restaurants",
                aggregateId: 2,
                eventType: EVENT_TYPES.RESTAURANT_SUSPENDED,
                payload: {restaurantId: 2},
            },
            {
                aggregateType: "restaurants",
                aggregateId: 3,
                eventType: EVENT_TYPES.RESTAURANT_SUSPENDED,
                payload: {restaurantId: 3},
            },
        ]);

        const trx1 = await db.transaction();
        const trx2 = await db.transaction();
        try {
            const batch1 = await claimBatch(trx1, 2);
            const batch2 = await claimBatch(trx2, 2);

            expect(batch1.map((r) => r.aggregate_id)).toEqual(["1", "2"]);
            expect(batch2.map((r) => r.aggregate_id)).toEqual(["3"]);
        } finally {
            await trx1.rollback();
            await trx2.rollback();
        }
    });

    it("drains pending rows once, marks dispatched_at, and records retry attempts on broker failure", async () => {
        await insertOutboxEvents(db, [
            {
                aggregateType: "restaurant_branches",
                aggregateId: 10,
                eventType: EVENT_TYPES.BRANCH_UPDATED,
                payload: {branchId: 10},
            },
            {
                aggregateType: "restaurant_branches",
                aggregateId: 11,
                eventType: EVENT_TYPES.BRANCH_DEACTIVATED,
                payload: {branchId: 11},
            },
        ]);

        publishMock
            .mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce(new Error("broker down"));

        await drainOutbox();

        const afterFirstPass = await db("events_outbox").orderBy("id", "asc");
        expect(afterFirstPass[0].dispatched_at).not.toBeNull();
        expect(afterFirstPass[1].dispatched_at).toBeNull();
        expect(afterFirstPass[1].attempts).toBe(1);
        expect(afterFirstPass[1].last_error).toBe("broker down");

        publishMock.mockResolvedValue(undefined);
        await drainOutbox();

        const afterSecondPass = await db("events_outbox").orderBy("id", "asc");
        expect(afterSecondPass[1].dispatched_at).not.toBeNull();

        publishMock.mockClear();
        await drainOutbox();
        expect(publishMock).not.toHaveBeenCalled();
    });

    it("truncates oversized error messages in markFailed", async () => {
        await insertOutboxEvents(db, [{
            aggregateType: "restaurants",
            aggregateId: 1,
            eventType: EVENT_TYPES.RESTAURANT_SUSPENDED,
            payload: {restaurantId: 1},
        }]);
        const row = await db("events_outbox").first();

        await markFailed(db, row.id, "x".repeat(2500));

        const updated = await db("events_outbox").where({id: row.id}).first();
        expect(updated.attempts).toBe(1);
        expect(updated.last_error).toHaveLength(2000);
    });
});
