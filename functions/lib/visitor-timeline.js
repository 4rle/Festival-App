"use strict";
const D = require("./domain");
const Q = require("./queue");

const stamp = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null;
function ownTicket(ticket) {
  return {
    id: ticket.id, projectId: ticket.projectId, kind: ticket.kind,
    unit: ticket.unit, people: Number(ticket.people) || 1, status: ticket.status,
    issuedAtMs: stamp(ticket.issuedAtMs), enteredAtMs: stamp(ticket.enteredAtMs),
    completedAtMs: stamp(ticket.completedAtMs),
  };
}

// This is an input snapshot, not a saved forecast. Other ticket IDs, owners,
// QR secrets, issuance times and request receipts never cross this boundary.
function visitorSnapshot(queue, ticket, config, generatedAt, effective) {
  const carry = !!(queue.periodStart && queue.periodStart !== effective.periodStart &&
    Q.ticketsOf(queue).some(t => Q.ACTIVE_STATUSES.has(t.status)));
  const ordered = Q.sortByQueueOrder(Q.ticketsOf(queue));
  const waiting = ordered.filter(t => t.status === "waiting");
  const ownIndex = waiting.findIndex(t => t.id === ticket.id);
  let preceding = [];
  if (!carry && ticket.status === "waiting" && ownIndex >= 0) {
    preceding = [
      ...ordered.filter(t => t.status === "inside"),
      ...ordered.filter(t => t.status === "called"),
      ...waiting.slice(0, ownIndex),
    ];
  } else if (!carry && ticket.status === "called") {
    const called = ordered.filter(t => t.status === "called");
    preceding = [...ordered.filter(t => t.status === "inside"),
      ...called.slice(0, called.findIndex(t => t.id === ticket.id))];
  } else if (!carry && ticket.status === "inside") {
    preceding = ordered.filter(t => t.id !== ticket.id && t.status === "inside" &&
      (stamp(t.enteredAtMs) || generatedAt) <= (stamp(ticket.enteredAtMs) || generatedAt));
  }
  return {
    generatedAt, effective, projectId: ticket.projectId, carry,
    ticket: ownTicket(ticket),
    config: {
      unit: ticket.unit || config.unit, capacity: config.capacity,
      durationMinutes: config.durationMinutes,
      minEntryIntervalMinutes: config.minEntryIntervalMinutes || 0,
      manualWaitMinutesEnabled: config.manualWaitMinutesEnabled === true,
    },
    lastEntryAtMs: stamp(queue.lastEntryAtMs),
    ahead: preceding.map(t => ({
      status: t.status,
      enteredAtMs: t.status === "inside" ? stamp(t.enteredAtMs) : null,
      calledAtMs: t.status === "called" ? stamp(t.calledAtMs) : null,
    })),
  };
}

async function readVisitorTimeline({ get, path, projectId, ticketId, uid, config, effective, now = Date.now }) {
  if (!effective.running) return { effective, ticket: null, ahead: [], generatedAt: now() };
  const queuePath = `${path}/runtime/queues/${projectId}`;
  let ticket = (await get(`${queuePath}/tickets/${ticketId}`)) ||
    (await get(`${queuePath}/outbox/history/${ticketId}`)) ||
    (await get(`${path}/history/${ticketId}`));
  const authorize = value => {
    if (!value || value.owner !== uid || value.projectId !== projectId)
      D.fail("自分の整理券だけ確認できます", "permission-denied");
  };
  authorize(ticket);
  let queue = {};
  if (Q.ACTIVE_STATUSES.has(ticket.status)) {
    queue = (await get(queuePath)) || {};
    // Recheck against the same snapshot used by the chart, including an exit
    // that happened between the first ownership read and the queue read.
    ticket = queue.tickets?.[ticketId] || queue.outbox?.history?.[ticketId] ||
      (await get(`${path}/history/${ticketId}`));
    authorize(ticket);
  }
  return visitorSnapshot(queue, ticket, config, now(), effective);
}

module.exports = { visitorSnapshot, readVisitorTimeline };
