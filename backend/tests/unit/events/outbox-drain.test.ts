const mockTrx = {
    commit: jest.fn(),
    rollback: jest.fn(),
};

jest.mock("../../../src/lib/knex/knex", () => ({
    db: {
        transaction: jest.fn(() => Promise.resolve(mockTrx)),
    },
}));

jest.mock("../../../src/lib/events/init", () => ({
    messageBroker: {
        connect: jest.fn(() => Promise.resolve()),
        publishConfirmed: jest.fn(),
    },
}));

jest.mock("../../../src/lib/events/outbox.repo", () => ({
    claimBatch: jest.fn(),
    bulkMarkDispatched: jest.fn(),
    markFailed: jest.fn(),
}));

jest.mock("../../../src/lib/logger/logger", () => ({
    logger: {
        error: jest.fn(),
    },
}));

import {messageBroker} from "../../../src/lib/events/init";
import {claimBatch, bulkMarkDispatched, markFailed} from "../../../src/lib/events/outbox.repo";
import {env} from "../../../src/lib/config/env";
import {drainOutbox} from "../../../src/lib/events/outbox-drain";
import {OutboxRow} from "../../../src/lib/events/types";

const publishMock = messageBroker.publishConfirmed as jest.Mock;
const claimBatchMock = claimBatch as jest.Mock;
const bulkMarkMock = bulkMarkDispatched as jest.Mock;
const markFailedMock = markFailed as jest.Mock;

function makeRow(id: string, eventType = "product.stock.changed"): OutboxRow {
    return {
        id,
        aggregate_type: "product_branch_details",
        aggregate_id: "20:50",
        event_type: eventType,
        event_id: `00000000-0000-0000-0000-00000000000${id}`,
        payload: {branchId: 20, productId: 50, newStock: 4},
        attempts: 0,
    };
}

describe("drainOutbox", () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it("commits immediately when there are no pending outbox rows", async () => {
        claimBatchMock.mockResolvedValue([]);

        await drainOutbox();

        expect(publishMock).not.toHaveBeenCalled();
        expect(bulkMarkMock).not.toHaveBeenCalled();
        expect(mockTrx.commit).toHaveBeenCalledTimes(1);
    });

    it("publishes claimed rows with JSON envelopes and marks them dispatched", async () => {
        claimBatchMock.mockResolvedValue([makeRow("1"), makeRow("2", "branch.updated")]);
        publishMock.mockResolvedValue(undefined);

        await drainOutbox();

        expect(publishMock).toHaveBeenCalledTimes(2);
        const [exchange, routingKey, body] = publishMock.mock.calls[0];
        expect(exchange).toBe(env.rabbit.exchange);
        expect(routingKey).toBe("product.stock.changed");
        expect(JSON.parse((body as Buffer).toString("utf8"))).toMatchObject({
            eventId: "00000000-0000-0000-0000-000000000001",
            eventType: "product.stock.changed",
            aggregateType: "product_branch_details",
            aggregateId: "20:50",
            payload: {branchId: 20, productId: 50, newStock: 4},
        });
        expect(bulkMarkMock).toHaveBeenCalledWith(mockTrx, ["1", "2"]);
        expect(mockTrx.commit).toHaveBeenCalledTimes(1);
    });

    it("marks the failing row, bails out of remaining rows, and still marks earlier rows dispatched", async () => {
        claimBatchMock.mockResolvedValue([makeRow("1"), makeRow("2"), makeRow("3")]);
        publishMock
            .mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce({errors: [new Error("ECONNREFUSED 127.0.0.1:5672")]});

        await drainOutbox();

        expect(publishMock).toHaveBeenCalledTimes(2);
        expect(markFailedMock).toHaveBeenCalledWith(mockTrx, "2", "ECONNREFUSED 127.0.0.1:5672");
        expect(bulkMarkMock).toHaveBeenCalledWith(mockTrx, ["1"]);
        expect(mockTrx.commit).toHaveBeenCalledTimes(1);
    });

    it("rolls back transaction when claiming or marking throws unexpectedly", async () => {
        claimBatchMock.mockRejectedValueOnce(new Error("deadlock detected"));

        await expect(drainOutbox()).rejects.toThrow("deadlock detected");
        expect(mockTrx.rollback).toHaveBeenCalledTimes(1);
    });
});
