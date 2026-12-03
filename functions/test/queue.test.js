"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  availableCallSlots,
  countStatuses,
  fillAvailableCallSlots,
  moveBackOne,
  moveToEnd,
  predictQueue,
} = require("../lib/queue");

function queueOf(records) {
  return {
    projectId: "A",
    tickets: Object.fromEntries(records.map((ticket) => [ticket.id, ticket])),
    nextQueueOrder: records.reduce(
      (max, ticket) => Math.max(max, Number(ticket.queueOrder || 0)),
      0,
    ),
    nextCallBatchNumber: 0,
  };
}

test("空き3枠なら先頭3組を同じバッチで呼び出す", () => {
  const nowMs = 1_000_000;
  const queue = queueOf([
    { id: "A-0001", status: "waiting", queueOrder: 10 },
    { id: "A-0002", status: "waiting", queueOrder: 20 },
    { id: "A-0003", status: "waiting", queueOrder: 30 },
    { id: "A-0004", status: "waiting", queueOrder: 40 },
  ]);
  const called = fillAvailableCallSlots(queue, { capacityGroups: 3 }, nowMs);

  assert.deepEqual(called, ["A-0001", "A-0002", "A-0003"]);
  assert.equal(queue.tickets["A-0001"].status, "called");
  assert.equal(
    queue.tickets["A-0002"].callBatchId,
    queue.tickets["A-0001"].callBatchId,
  );
  assert.equal(
    queue.tickets["A-0003"].callBatchId,
    queue.tickets["A-0001"].callBatchId,
  );
  assert.equal(queue.tickets["A-0004"].status, "waiting");
});

test("呼出し済み整理券は収容枠を予約する", () => {
  const queue = queueOf([
    { id: "A-0001", status: "inside", queueOrder: 10 },
    { id: "A-0002", status: "called", queueOrder: 20 },
    { id: "A-0003", status: "called", queueOrder: 30 },
    { id: "A-0004", status: "waiting", queueOrder: 40 },
  ]);
  assert.equal(availableCallSlots(queue, { capacityGroups: 3 }), 0);
  assert.deepEqual(
    fillAvailableCallSlots(queue, { capacityGroups: 3 }, 2_000_000),
    [],
  );
  assert.equal(queue.tickets["A-0004"].status, "waiting");
});

test("呼出し済みを保留すると次の待機組が呼ばれる", () => {
  const nowMs = 3_000_000;
  const queue = queueOf([
    { id: "A-0001", status: "called", queueOrder: 10 },
    { id: "A-0002", status: "waiting", queueOrder: 20 },
  ]);
  queue.tickets["A-0001"].status = "held";
  queue.tickets["A-0001"].calledAtMs = null;
  queue.tickets["A-0001"].callBatchId = null;
  const called = fillAvailableCallSlots(queue, { capacityGroups: 1 }, nowMs);

  assert.deepEqual(called, ["A-0002"]);
  assert.equal(countStatuses(queue).held, 1);
  assert.equal(countStatuses(queue).called, 1);
});

test("1組後ろへ移動すると次の組と順番が入れ替わる", () => {
  const queue = queueOf([
    { id: "A-0001", status: "waiting", queueOrder: 10 },
    { id: "A-0002", status: "waiting", queueOrder: 20 },
    { id: "A-0003", status: "waiting", queueOrder: 30 },
  ]);
  assert.equal(moveBackOne(queue, queue.tickets["A-0001"]), true);
  assert.equal(queue.tickets["A-0001"].queueOrder, 20);
  assert.equal(queue.tickets["A-0002"].queueOrder, 10);
});

test("最後尾へ移動すると最大のqueueOrderになる", () => {
  const queue = queueOf([
    { id: "A-0001", status: "waiting", queueOrder: 10 },
    { id: "A-0002", status: "waiting", queueOrder: 20 },
  ]);
  moveToEnd(queue, queue.tickets["A-0001"]);
  assert.ok(
    queue.tickets["A-0001"].queueOrder > queue.tickets["A-0002"].queueOrder,
  );
});

test("満員時は入場中の終了時刻から待ち時間を予測する", () => {
  const nowMs = 4_000_000;
  const queue = queueOf([
    { id: "A-0001", status: "inside", enteredAtMs: nowMs - 5 * 60_000 },
    { id: "A-0002", status: "waiting", queueOrder: 20 },
  ]);
  const view = predictQueue(
    queue,
    {
      capacityGroups: 1,
      durationMinutes: 10,
      minEntryIntervalMinutes: 0,
    },
    nowMs,
  );
  assert.equal(view.predictions["A-0002"].waitMinutes, 5);
});

test("手動待ち時間が有効なら公開値を上書きする", () => {
  const nowMs = 5_000_000;
  const queue = queueOf([]);
  const view = predictQueue(
    queue,
    {
      capacityGroups: 2,
      durationMinutes: 10,
      manualWaitMinutesEnabled: true,
      manualWaitMinutes: 25,
    },
    nowMs,
  );
  assert.equal(view.waitMinutes, 25);
  assert.equal(view.estimatedReadyAtMs, nowMs + 25 * 60_000);
});
