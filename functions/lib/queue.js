"use strict";

const MINUTE_MS = 60 * 1000;

const ACTIVE_STATUSES = new Set(["waiting", "called", "held", "inside"]);

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizeConfig(raw = {}) {
  return {
    capacityGroups: Math.max(
      1,
      Math.floor(finiteNumber(raw.capacity ?? raw.capacityGroups, 1)),
    ),
    durationMinutes: Math.max(1, finiteNumber(raw.durationMinutes, 10)),
    minEntryIntervalMinutes: Math.max(
      0,
      finiteNumber(raw.minEntryIntervalMinutes, 0),
    ),
    manualWaitMinutesEnabled: raw.manualWaitMinutesEnabled === true,
    manualWaitMinutes: Math.max(
      0,
      Math.floor(finiteNumber(raw.manualWaitMinutes, 0)),
    ),
  };
}

function sortByQueueOrder(tickets) {
  return [...tickets].sort((left, right) => {
    return (
      finiteNumber(left.queueOrder, Number.MAX_SAFE_INTEGER) -
        finiteNumber(right.queueOrder, Number.MAX_SAFE_INTEGER) ||
      finiteNumber(left.issuedAtMs, Number.MAX_SAFE_INTEGER) -
        finiteNumber(right.issuedAtMs, Number.MAX_SAFE_INTEGER) ||
      String(left.id || "").localeCompare(String(right.id || ""), "ja")
    );
  });
}

function ticketsOf(queue) {
  return Object.values((queue && queue.tickets) || {}).filter(Boolean);
}

function ticketsWithStatus(queue, status) {
  const tickets = ticketsOf(queue).filter((ticket) => ticket.status === status);
  return status === "waiting" || status === "called"
    ? sortByQueueOrder(tickets)
    : tickets;
}

function countStatuses(queue) {
  const counts = {
    total: 0,
    waiting: 0,
    called: 0,
    held: 0,
    inside: 0,
    completed: 0,
    cancelled: 0,
  };

  for (const ticket of ticketsOf(queue)) {
    counts.total += 1;
    if (Object.hasOwn(counts, ticket.status)) {
      counts[ticket.status] += 1;
    }
  }

  return counts;
}

function availableCallSlots(queue, rawConfig) {
  const config = normalizeConfig(rawConfig);
  const counts = countStatuses(queue);
  return Math.max(0, config.capacityGroups - counts.inside - counts.called);
}

/**
 * 空き枠分をまとめて呼び出す。
 * 同じ実行で呼び出された整理券には同一callBatchIdを付けるため、
 * そのバッチ内では入場順を問わない。
 */
function fillAvailableCallSlots(queue, rawConfig, nowMs, batchId) {
  const slots = availableCallSlots(queue, rawConfig);
  const waiting = ticketsWithStatus(queue, "waiting");
  const selected = waiting.slice(0, slots);

  if (selected.length === 0) {
    queue.counts = countStatuses(queue);
    return [];
  }

  const resolvedBatchId =
    batchId ||
    `batch-${Math.floor(nowMs)}-${finiteNumber(queue.nextCallBatchNumber, 0) + 1}`;
  queue.nextCallBatchNumber = finiteNumber(queue.nextCallBatchNumber, 0) + 1;

  for (const ticket of selected) {
    ticket.status = "called";
    ticket.calledAtMs = nowMs;
    ticket.callBatchId = resolvedBatchId;
    ticket.updatedAtMs = nowMs;
  }

  queue.lastCallAtMs = nowMs;
  queue.lastCallBatchId = resolvedBatchId;
  queue.counts = countStatuses(queue);
  return selected.map((ticket) => ticket.id);
}

function nextQueueOrder(queue) {
  const next =
    Math.max(
      finiteNumber(queue.nextQueueOrder, 0),
      ...ticketsOf(queue).map((ticket) => finiteNumber(ticket.queueOrder, 0)),
    ) + 10;
  queue.nextQueueOrder = next;
  return next;
}

function nextTicketNumber(queue) {
  const next =
    Math.max(0, Math.floor(finiteNumber(queue.nextTicketNumber, 0))) + 1;
  queue.nextTicketNumber = next;
  return next;
}

function moveBackOne(queue, ticket) {
  const waitingBehind = sortByQueueOrder(
    ticketsOf(queue).filter((candidate) => {
      return (
        candidate.id !== ticket.id &&
        candidate.status === "waiting" &&
        finiteNumber(candidate.queueOrder, 0) >
          finiteNumber(ticket.queueOrder, 0)
      );
    }),
  );

  const next = waitingBehind[0];
  if (!next) return false;

  const originalOrder = finiteNumber(ticket.queueOrder, 0);
  ticket.queueOrder = finiteNumber(next.queueOrder, originalOrder + 10);
  next.queueOrder = originalOrder;
  return true;
}

function moveToEnd(queue, ticket) {
  ticket.queueOrder = nextQueueOrder(queue);
  return ticket.queueOrder;
}

function predictQueue(queue, rawConfig, nowMs) {
  const config = normalizeConfig(rawConfig);
  const waiting = ticketsWithStatus(queue, "waiting");
  const called = ticketsWithStatus(queue, "called");
  const inside = ticketsWithStatus(queue, "inside");
  const held = ticketsWithStatus(queue, "held");
  const durationMs = config.durationMinutes * MINUTE_MS;
  const intervalMs = config.minEntryIntervalMinutes * MINUTE_MS;
  const slots = [];

  for (const ticket of inside) {
    const enteredAtMs = finiteNumber(ticket.enteredAtMs, nowMs);
    slots.push(Math.max(nowMs, enteredAtMs + durationMs));
  }

  // 呼出し済みは収容枠を予約している。まだ入場していなくても、
  // 今から入場するものとして予測枠へ入れる。
  for (const ticket of called) {
    const calledAtMs = finiteNumber(ticket.calledAtMs, nowMs);
    slots.push(Math.max(nowMs, calledAtMs) + durationMs);
  }

  while (slots.length < config.capacityGroups) slots.push(nowMs);

  // 超過分の退場で新しい枠は生まれない。定員に戻るまでの早い退場を除外する。
  slots.sort((a, b) => a - b);
  while (slots.length > config.capacityGroups) slots.shift();
  if (slots.length === 0) slots.push(nowMs);

  const predictions = {};
  let previousPredictedAtMs = finiteNumber(queue.lastEntryAtMs, 0);

  for (const ticket of waiting) {
    let slotIndex = 0;
    for (let index = 1; index < slots.length; index += 1) {
      if (slots[index] < slots[slotIndex]) slotIndex = index;
    }

    const intervalReadyAtMs =
      previousPredictedAtMs > 0 ? previousPredictedAtMs + intervalMs : nowMs;
    const predictedEntryAtMs = Math.max(
      nowMs,
      slots[slotIndex],
      intervalReadyAtMs,
    );
    const waitMinutes = Math.max(
      0,
      Math.ceil((predictedEntryAtMs - nowMs) / MINUTE_MS),
    );
    predictions[ticket.id] = { predictedEntryAtMs, waitMinutes };
    slots[slotIndex] = predictedEntryAtMs + durationMs;
    previousPredictedAtMs = predictedEntryAtMs;
  }

  let newTicketEntryAtMs = nowMs;
  if (waiting.length > 0) {
    const lastWaiting = waiting[waiting.length - 1];
    const lastPrediction = predictions[lastWaiting.id];
    newTicketEntryAtMs = lastPrediction.predictedEntryAtMs + intervalMs;
  } else if (called.length + inside.length >= config.capacityGroups) {
    newTicketEntryAtMs = Math.min(...slots);
  }

  let waitMinutes = Math.max(
    0,
    Math.ceil((newTicketEntryAtMs - nowMs) / MINUTE_MS),
  );
  if (config.manualWaitMinutesEnabled) {
    waitMinutes = config.manualWaitMinutes;
    newTicketEntryAtMs = nowMs + waitMinutes * MINUTE_MS;
  }

  const counts = countStatuses(queue);
  const calledIds = called.map((ticket) => ticket.id);
  const waitingIds = waiting.map((ticket) => ticket.id);

  return {
    config,
    counts,
    waiting,
    called,
    held,
    inside,
    predictions,
    waitingIds,
    calledIds,
    nextWaitingId: waitingIds[0] || null,
    waitMinutes,
    estimatedReadyAtMs: newTicketEntryAtMs,
    availableCallSlots: availableCallSlots(queue, config),
    reservedSlots: counts.called,
    occupiedSlots: counts.inside,
    overCapacityBy: Math.max(
      0,
      counts.inside + counts.called - config.capacityGroups,
    ),
  };
}

function congestionFor(queueView, receptionOpen = true) {
  if (!receptionOpen) return { key: "closed", label: "受付停止中" };
  if (queueView.waitMinutes <= 0) {
    return { key: "available", label: "すぐ案内できます" };
  }
  if (queueView.waitMinutes <= 10) {
    return { key: "low", label: "比較的スムーズ" };
  }
  if (queueView.waitMinutes <= 30) {
    return { key: "medium", label: "混雑" };
  }
  return { key: "high", label: "たいへん混雑" };
}

module.exports = {
  ACTIVE_STATUSES,
  MINUTE_MS,
  availableCallSlots,
  congestionFor,
  countStatuses,
  fillAvailableCallSlots,
  moveBackOne,
  moveToEnd,
  nextQueueOrder,
  nextTicketNumber,
  normalizeConfig,
  predictQueue,
  sortByQueueOrder,
  ticketsOf,
  ticketsWithStatus,
};
