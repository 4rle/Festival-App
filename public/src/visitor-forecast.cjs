"use strict";
// The same pure scheduler used by Monitor, bundled for the visitor's device.
// It has no database, authentication or network dependency.
const Q = require("../../functions/lib/queue");
function visitorForecast(snapshot) {
  const { ticket, config = {}, generatedAt: now, carry } = snapshot;
  if (!ticket) return null;
  const before = (snapshot.ahead || []).map((value, index) => ({
    ...value, id: `anonymous:${index}`, queueOrder: index * 10,
    issuedAtMs: now, people: 1, own: false,
  }));
  const own = { ...ticket, queueOrder: before.length * 10, own: true };
  const queue = {
    lastEntryAtMs: snapshot.lastEntryAtMs || 0,
    tickets: Object.fromEntries([...before, own].map(t => [t.id, t])),
  };
  const view = Q.predictQueue(queue, config, now);
  const duration = Q.normalizeConfig(config).durationMinutes * Q.MINUTE_MS;
  const rows = [...before, own].map(t => {
    const entry = carry || t.status === "held" || !Q.ACTIVE_STATUSES.has(t.status) ? null :
      t.status === "inside" ? t.enteredAtMs || now :
      t.status === "called" ? now : view.predictions[t.id]?.predictedEntryAtMs ?? null;
    return {
      own: t.own, status: t.status,
      entryAt: entry, exitAt: entry === null ? null : entry + duration,
      id: t.own ? ticket.id : null,
    };
  });
  const self = rows[rows.length - 1];
  return {
    rows, self, generatedAt: now, durationMinutes: duration / Q.MINUTE_MS,
    waitingAhead: ticket.status === "waiting" ? before.filter(t => t.status === "waiting").length : null,
    servingAhead: before.filter(t => ["inside", "called"].includes(t.status)).length,
    overdue: ticket.status === "inside" && self.exitAt !== null && self.exitAt < now,
  };
}
module.exports = { visitorForecast };
