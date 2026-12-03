"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildTimeline } = require("../lib/timeline");
const Q = require("../lib/queue");
const now = Date.UTC(2026, 8, 17, 1),
  M = 60000;
const config = {
  unit: "groups",
  capacity: 2,
  durationMinutes: 10,
  minEntryIntervalMinutes: 1,
};
const t = (id, status, extra = {}) => ({
  id,
  status,
  people: 4,
  issuedAtMs: now - 15 * M,
  queueOrder: Number(id.slice(1)) * 10,
  owner: "private-owner",
  qrSecret: "private-secret",
  ...extra,
});
const queue = () => ({
  tickets: {
    A1: t("A1", "inside", { enteredAtMs: now - 5 * M }),
    A2: t("A2", "called"),
    A3: t("A3", "waiting"),
    A4: t("A4", "held"),
    A5: t("A5", "completed"),
  },
});
test("券別チャートは受付で使う予測時刻と一致し、個人・QR情報を含まない", () => {
  const q = queue(),
    before = JSON.stringify(q),
    chart = buildTimeline(q, config, now);
  assert.deepEqual(
    chart.rows.map((r) => r.id),
    ["A1", "A2", "A3", "A4"],
  );
  assert.equal(
    chart.rows[2].predictedEntryAtMs,
    Q.predictQueue(q, config, now).predictions.A3.predictedEntryAtMs,
  );
  assert.equal(chart.rows[2].predictedEntryAtMs, now + 5 * M);
  assert(!JSON.stringify(chart).includes("private-"));
  assert.equal(JSON.stringify(q), before);
});
test("呼出しは現在入場の想定、保留は予測未定", () => {
  const chart = buildTimeline(queue(), config, now);
  assert.equal(chart.rows[1].predictedEntryAtMs, now);
  assert.equal(chart.rows[1].predictedExitAtMs, now + 10 * M);
  assert.equal(chart.rows[3].predictedEntryAtMs, null);
  assert.equal(chart.rows[3].predictedExitAtMs, null);
});
test("予定超過でも入場中を保持し、超過した時刻を明示する", () => {
  const q = {
    tickets: { A1: t("A1", "inside", { enteredAtMs: now - 20 * M }) },
  };
  const r = buildTimeline(q, config, now).rows[0];
  assert.equal(r.overdue, true);
  assert.equal(r.status, "inside");
  assert.equal(r.predictedExitAtMs, now - 10 * M);
});
test("前期間の残券は将来予測を表示しない", () => {
  const chart = buildTimeline(queue(), config, now, { carry: true });
  assert(
    chart.rows.every(
      (r) => r.predictedEntryAtMs === null && r.predictedExitAtMs === null,
    ),
  );
  assert.equal(chart.rows[0].enteredAtMs, now - 5 * M);
});
test("人数方式・過剰収容・最小入場間隔も共通予測に従う", () => {
  const c = {
    ...config,
    unit: "people",
    capacity: 1,
    minEntryIntervalMinutes: 2,
  };
  const q = {
    lastEntryAtMs: now,
    tickets: {
      A1: t("A1", "inside", { enteredAtMs: now - 3 * M }),
      A2: t("A2", "inside", { enteredAtMs: now - 5 * M }),
      A3: t("A3", "waiting"),
      A4: t("A4", "waiting"),
    },
  };
  const chart = buildTimeline(q, c, now),
    prediction = Q.predictQueue(q, c, now);
  assert.equal(chart.overCapacityBy, 1);
  assert(chart.rows.every((r) => r.people === 1));
  for (const r of chart.rows.filter((r) => r.status === "waiting"))
    assert.equal(
      r.predictedEntryAtMs,
      prediction.predictions[r.id].predictedEntryAtMs,
    );
  assert.equal(
    chart.rows.find((r) => r.id === "A3").predictedEntryAtMs,
    now + 7 * M,
  );
});
test("手動待ち時間を券別予測へ誤って適用しない", () => {
  const chart = buildTimeline(
    queue(),
    { ...config, manualWaitMinutesEnabled: true, manualWaitMinutes: 200 },
    now,
  );
  assert.equal(chart.manualWait, true);
  assert.equal(chart.rows[2].predictedEntryAtMs, now + 5 * M);
});
