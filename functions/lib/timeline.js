"use strict";
const Q = require("./queue");

// The chart shares queue predictions with issuance/visitor wait estimates.
// It never changes ticket state and never assumes an overdue visitor has left.
function buildTimeline(queue, config, nowMs, { carry = false } = {}) {
  const view = Q.predictQueue(queue, config, nowMs);
  const durationMs = Q.normalizeConfig(config).durationMinutes * Q.MINUTE_MS;
  const order = { inside: 0, called: 1, waiting: 2, held: 3 };
  const tickets = Q.sortByQueueOrder(
    Q.ticketsOf(queue).filter((t) => Q.ACTIVE_STATUSES.has(t.status)),
  ).sort((a, b) => order[a.status] - order[b.status]);
  const rows = tickets.map((t) => {
    const issuedAtMs = Number(t.issuedAtMs) || nowMs;
    const enteredAtMs =
      t.status === "inside" ? Number(t.enteredAtMs) || nowMs : null;
    const predictedEntryAtMs =
      carry || t.status === "held"
        ? null
        : t.status === "inside"
          ? enteredAtMs
          : t.status === "called"
            ? nowMs
            : (view.predictions[t.id]?.predictedEntryAtMs ?? null);
    const predictedExitAtMs =
      predictedEntryAtMs === null ? null : predictedEntryAtMs + durationMs;
    return {
      id: t.id,
      status: t.status,
      kind: t.kind || "paper",
      people: config.unit === "people" ? 1 : Number(t.people) || 1,
      issuedAtMs,
      enteredAtMs,
      calledAtMs: Number(t.calledAtMs) || null,
      predictedEntryAtMs,
      predictedExitAtMs,
      overdue: t.status === "inside" && enteredAtMs + durationMs < nowMs,
    };
  });
  return {
    generatedAt: nowMs,
    unit: config.unit,
    capacity: config.capacity,
    durationMinutes: durationMs / Q.MINUTE_MS,
    minEntryIntervalMinutes: config.minEntryIntervalMinutes || 0,
    manualWait: config.manualWaitMinutesEnabled === true,
    carry,
    counts: view.counts,
    overCapacityBy: view.overCapacityBy,
    totalRows: rows.length,
    rows,
  };
}
module.exports = { buildTimeline };
