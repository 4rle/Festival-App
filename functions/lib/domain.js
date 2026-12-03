"use strict";
const crypto = require("node:crypto");
const Q = require("./queue");
class DomainError extends Error {
  constructor(message, code = "failed-precondition") {
    super(message);
    this.code = code;
  }
}
const fail = (message, code) => {
  throw new DomainError(message, code);
};
const clone = (x) => JSON.parse(JSON.stringify(x));
const hash = (x) => crypto.createHash("sha256").update(String(x)).digest("hex");
const token = () => crypto.randomBytes(24).toString("base64url");
const id = (x, label = "ID") => {
  if (typeof x !== "string" || ["__proto__", "constructor", "prototype"].includes(x) || !/^[A-Za-z0-9_-]{1,64}$/.test(x))
    fail(`${label}の形式が不正です`, "invalid-argument");
  return x;
};
const text = (x, n = 300) =>
  String(x ?? "")
    .trim()
    .slice(0, n);
const num = (x, min, max, label) => {
  const n = Number(x);
  if (!Number.isFinite(n) || n < min || n > max)
    fail(`${label}は${min}〜${max}で入力してください`, "invalid-argument");
  return n;
};
const integer = (x, min, max, label) => {
  const n = num(x, min, max, label);
  if (!Number.isInteger(n)) fail(`${label}は整数です`, "invalid-argument");
  return n;
};
const safeUrl = (x, images = false) => {
  x = text(x, 1500000);
  if (!x) return "";
  if (/^https?:\/\//.test(x) || x.startsWith("/assets/")) return x;
  if (images && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(x))
    return x;
  fail(
    "画像はHTTPS URLまたはPNG/JPEG/WebP画像を指定してください",
    "invalid-argument",
  );
};
const list = (x) => (Array.isArray(x) ? x : Object.values(x || {}));
function defaultOps() {
  return {
    receptionEnabled: false,
    emergency: false,
    periods: [],
    receptionPeriods: [],
    maxActive: 3,
    allowSearch: true,
    visitorButtons: false,
    qrEnabled: true,
    permissions: {
      holdBeforeCall: true,
      enterBeforeCall: true,
      overCapacity: true,
      restoreCompleted: false,
    },
    projects: {},
  };
}
function blankContent() {
  return {
    projects: {},
    map: { floors: [], pins: [] },
    timetable: [],
    messages: [],
  };
}
function normalizePeriods(raw = []) {
  const periods = list(raw)
    .map((x) => ({ start: Date.parse(x.start), end: Date.parse(x.end) }))
    .sort((a, b) => a.start - b.start);
  if (periods.length > 60) fail("期間は60件以内です");
  for (let i = 0; i < periods.length; i++) {
    const p = periods[i];
    if (
      !Number.isFinite(p.start) ||
      !Number.isFinite(p.end) ||
      p.end <= p.start
    )
      fail("期間の開始・終了を確認してください");
    if (i && p.start < periods[i - 1].end) fail("期間が重複しています");
  }
  return periods.map((p) => ({
    start: new Date(p.start).toISOString(),
    end: new Date(p.end).toISOString(),
  }));
}
const within = (periods, now) =>
  list(periods).find(
    (p) => Date.parse(p.start) <= now && now < Date.parse(p.end),
  );
function contained(children, parents) {
  for (const c of children)
    if (
      !parents.some(
        (p) =>
          Date.parse(p.start) <= Date.parse(c.start) &&
          Date.parse(c.end) <= Date.parse(p.end),
      )
    )
      fail("受付時間は本番動作期間の内側に設定してください");
}
function normalizeProjectOps(raw = {}) {
  const unit = raw.unit || "groups";
  if (!["people", "groups"].includes(unit))
    fail("人数方式か組数方式を選んでください");
  return {
    unit,
    capacity: integer(raw.capacity ?? raw.capacityGroups ?? 1, 1, 1000, "定員"),
    durationMinutes: num(raw.durationMinutes ?? 10, 0.1, 600, "所要時間"),
    minEntryIntervalMinutes: num(
      raw.minEntryIntervalMinutes ?? 0,
      0,
      600,
      "最小間隔",
    ),
    maxPeople: integer(raw.maxPeople ?? 10, 1, 100, "1組の人数上限"),
    receptionEnabled: raw.receptionEnabled !== false,
    acceptDigital: raw.acceptDigital !== false,
    acceptPaper: raw.acceptPaper !== false,
    qrRequired: true,
    manualWaitMinutesEnabled: raw.manualWaitMinutesEnabled === true,
    manualWaitMinutes: integer(
      raw.manualWaitMinutes ?? 0,
      0,
      1440,
      "手動待ち時間",
    ),
    receptionPeriods: normalizePeriods(raw.receptionPeriods || []),
  };
}
function normalizeOps(raw) {
  const out = { ...defaultOps(), ...raw };
  out.periods = normalizePeriods(raw.periods);
  out.receptionPeriods = normalizePeriods(raw.receptionPeriods);
  contained(out.receptionPeriods, out.periods);
  out.maxActive = integer(out.maxActive, 1, 20, "有効券上限");
  out.permissions = { ...defaultOps().permissions, ...raw.permissions };
  for (const k of Object.keys(defaultOps().permissions))
    out.permissions[k] = out.permissions[k] === true;
  for (const k of [
    "receptionEnabled",
    "emergency",
    "allowSearch",
    "visitorButtons",
    "qrEnabled",
  ])
    out[k] = out[k] === true;
  // Kept as a false compatibility field for older visitor clients.
  out.visitorButtons = false;
  // Management labels stay in environment settings, outside the visitor guide.
  if (raw.projectTags) {
    const labels = {};
    for (const [pid, values] of Object.entries(raw.projectTags)) {
      if (!values) continue;
      id(pid, "企画ID");
      const entries = [...new Set(list(values).map(v=>String(v).trim()).filter(Boolean))];
      if (entries.length>20 || entries.some(t=>t.length>30 || /[,，、\r\n]/.test(t))) fail("管理タグは各30文字以内、1企画20個までです");
      if (entries.length) labels[pid]=entries;
    }
    out.projectTags=labels;
  }
  out.projects = {};
  for (const [pid, p] of Object.entries(raw.projects || {})) {
    id(pid, "企画ID");
    out.projects[pid] = normalizeProjectOps(p);
    contained(out.projects[pid].receptionPeriods, out.periods);
  }
  return out;
}
function normalizeContent(raw) {
  if (!raw || typeof raw !== "object") fail("取込みデータが不正です");
  const out = blankContent();
  const projects = Array.isArray(raw.projects)
    ? Object.fromEntries(raw.projects.map((p) => [p.id || p.projectId, p]))
    : raw.projects || {};
  if (Object.keys(projects).length > 200) fail("企画は200件以内です");
  for (const [pid, p] of Object.entries(projects)) {
    id(pid, "企画ID");
    if (!text(p.name)) fail("企画名を入力してください");
    out.projects[pid] = {
      id: pid,
      name: text(p.name, 100),
      description: text(p.description, 4000),
      category: text(p.category, 60),
      room: text(p.room, 100),
      floor: text(p.floor, 60),
      imageUrl: safeUrl(p.imageUrl || "", true),
      ticketDesign: {
        color: /^#[0-9a-f]{6}$/i.test(p.ticketDesign?.color || "") ? p.ticketDesign.color : "#1667b8",
        template: ["plain", "wash", "confetti"].includes(p.ticketDesign?.template) ? p.ticketDesign.template : "plain",
        artwork: safeUrl(p.ticketDesign?.artwork || "", true),
      },
      visible: p.visible !== false,
      queueEnabled: p.queueEnabled !== false,
      order: Number(p.order || 0),
    };
  }
  const map = raw.map || {};
  out.map.floors = list(map.floors).map((f, i) => ({
    id: id(f.id || `floor-${i}`),
    name: text(f.name || `${i + 1}F`, 60),
    imageUrl: safeUrl(f.imageUrl, true),
    width: integer(f.width || 1200, 1, 12000, "画像幅"),
    height: integer(f.height || 800, 1, 12000, "画像高さ"),
  }));
  if (out.map.floors.length > 30) fail("地図は30枚以内です");
  out.map.pins = list(map.pins).map((p, i) => ({
    id: id(p.id || `pin-${i}`),
    floorId: id(p.floorId || out.map.floors[0]?.id || "floor-0"),
    projectId: p.projectId ? id(p.projectId) : "",
    name: text(p.name, 100),
    x: num(p.x, 0, 1, "ピンの横位置"),
    y: num(p.y, 0, 1, "ピンの縦位置"),
    organizer: text(p.organizer, 100),
    description: text(p.description, 4000),
    genre: text(p.genre, 60),
    kind: ["game","food","star","rest"].includes(p.kind)?p.kind:"",
    color: /^#[0-9a-f]{6}$/i.test(p.color || p.pinColor || "") ? (p.color || p.pinColor) : "#1667b8",
    images: list(p.images || [p.img1, p.img2, p.img3, p.img4]).filter(Boolean).slice(0, 4).map(x => safeUrl(x, true)),
  }));
  if (out.map.pins.length > 1000) fail("ピンは1000件以内です");
  if (new Set(out.map.pins.map(p => p.id)).size !== out.map.pins.length) fail("ピンIDが重複しています");
  for (const p of out.map.pins) {
    if (!out.map.floors.some((f) => f.id === p.floorId))
      fail("ピンの階が存在しません");
    if (p.projectId && !out.projects[p.projectId])
      fail("ピンの企画が存在しません");
  }
  out.timetable = list(raw.timetable).map((e, i) => {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(e.date) ||
      !/^\d{2}:\d{2}$/.test(e.start) ||
      !/^\d{2}:\d{2}$/.test(e.end)
    )
      fail("予定の日付と時刻を確認してください");
    const mins = (s) => {
      const [h, m] = s.split(":").map(Number);
      if (h > 23 || m > 59) fail("予定の時刻が不正です");
      return h * 60 + m;
    };
    if (mins(e.end) <= mins(e.start))
      fail("予定の終了は開始より後にしてください");
    return {
      id: id(e.id || `event-${i}`),
      date: e.date,
      start: e.start,
      end: e.end,
      name: text(e.name, 100),
      place: text(e.place, 100),
      description: text(e.description, 4000),
      category: text(e.category, 60),
    };
  });
  if (out.timetable.length > 1000) fail("予定は1000件以内です");
  out.messages = list(raw.messages).map((m, i) => ({
    id: id(m.id || `message-${i}`),
    text: text(m.text, 2000),
    type: ["info", "warning"].includes(m.type) ? m.type : "info",
    projectId: m.projectId ? id(m.projectId) : "",
    start: m.start || "",
    end: m.end || "",
    order: Number(m.order || 0),
  }));
  for (const m of out.messages)
    if (
      (m.start && !Number.isFinite(Date.parse(m.start))) ||
      (m.end && !Number.isFinite(Date.parse(m.end))) ||
      (m.start && m.end && Date.parse(m.end) <= Date.parse(m.start))
    )
      fail("お知らせの期間が不正です");
  return out;
}
function effective(meta, ops, env, now) {
  let reason = "",
    period = null,
    next = null;
  if (meta.suspended || ops.emergency) reason = "緊急休止中";
  else if (env.id !== "live") {
    if (env.ended || now >= env.expiresAt || now < env.startedAt)
      reason = "テストは終了しました";
    else if (!env.quick && within(meta.livePeriods || ops.periods, now))
      reason = "本番開始によりテストを終了しました";
    else if (
      env.idleMinutes &&
      now > env.lastActivity + env.idleMinutes * 60000
    )
      reason = "無操作のためテストを終了しました";
    else
      period = {
        start: new Date(env.startedAt).toISOString(),
        end: new Date(env.expiresAt).toISOString(),
      };
  } else if (meta.publication !== "published")
    reason =
      meta.publication === "archived"
        ? "この文化祭は終了しました"
        : "公開されていません";
  else {
    period = within(ops.periods, now);
    if (!period) reason = "本番動作期間外";
  }
  const endpoints = list(ops.periods)
    .flatMap((p) => [Date.parse(p.start), Date.parse(p.end)])
    .filter((t) => t > now);
  if (env.id !== "live") endpoints.push(env.expiresAt);
  next = endpoints.length ? Math.min(...endpoints) : null;
  const running = !reason;
  const reception =
    running &&
    ops.receptionEnabled &&
    (env.id !== "live" ||
      !list(ops.receptionPeriods).length ||
      !!within(ops.receptionPeriods, now));
  return {
    running,
    reception,
    reason: reason || (!reception ? "新規受付停止中" : ""),
    periodStart: period?.start || null,
    endsAt: period ? Date.parse(period.end) : null,
    next,
    serverNow: now,
  };
}
function assertRunning(meta, ops, env, now) {
  const e = effective(meta, ops, env, now);
  if (!e.running) fail(e.reason);
  return e;
}
function queue(rt, pid) {
  rt.queues ??= {};
  return (rt.queues[pid] ??= {
    tickets: {},
    nextTicketNumber: 0,
    nextQueueOrder: 0,
  });
}
function rollGuard(q, e, confirm = false) {
  const active = Q.ticketsOf(q).some((t) => Q.ACTIVE_STATUSES.has(t.status));
  if (q.periodStart && q.periodStart !== e.periodStart && active && !confirm)
    fail(
      "前の動作期間の残券があります。Monitorで残券を確認して再開してください",
    );
  q.periodStart = e.periodStart;
}
function newTicket(rt, pid, op, owner, kind, people, now, envId, secret) {
  const q = queue(rt, pid);
  const n = Q.nextTicketNumber(q);
  const ticketId = `${envId === "live" ? "" : "TEST-"}${pid}-${String(n).padStart(4, "0")}`;
  const t = {
    id: ticketId,
    projectId: pid,
    owner: owner || "",
    kind,
    people:
      op.unit === "people" ? 1 : integer(people || 1, 1, op.maxPeople, "人数"),
    unit: op.unit,
    status: "waiting",
    queueOrder: Q.nextQueueOrder(q),
    issuedAtMs: now,
    updatedAtMs: now,
    qrHash: hash(secret),
    qrSecret: secret,
    entries: [],
  };
  q.tickets ??= {};
  q.tickets[t.id] = t;
  q.unitLocked = op.unit;
  rt.issuedCount = (rt.issuedCount || 0) + 1;
  return t;
}
function ownerActive(rt, uid) {
  return Object.values(rt.queues || {})
    .flatMap(Q.ticketsOf)
    .filter((t) => t.owner === uid && Q.ACTIVE_STATUSES.has(t.status));
}
function assertOwnerLimit(rt, uid, pid, max) {
  if (!uid) return;
  const tickets = ownerActive(rt, uid);
  if (tickets.some((t) => t.projectId === pid))
    fail("この企画の有効な整理券をすでに持っています");
  if (tickets.length >= max) fail(`有効な整理券は${max}枚までです`);
}
function transition(rt, pid, tid, action, ops, actor, now, opts = {}) {
  const q = queue(rt, pid),
    t = q.tickets?.[tid];
  if (!t) fail("整理券が見つかりません", "not-found");
  const p = ops.projects[pid];
  if (!p) fail("企画設定がありません");
  const admin = actor.kind === "staff" || actor.kind === "monitor";
  const perms = ops.permissions;
  let changed = true;
  if (!admin && t.owner !== actor.uid)
    fail("この整理券を操作できません", "permission-denied");
  if (!admin && action !== "cancel")
    fail("入退場は係員にQRを提示するか、係員の操作で行ってください", "permission-denied");
  if (action === "enter") {
    if (t.status === "inside") return { ticket: t, changed: false };
    if (t.status === "completed") {
      if (!admin || !perms.restoreCompleted || !opts.explicitRestore)
        fail(
          "退場済み券は通常の入場では戻せません。復帰権限と明示的な復帰操作が必要です",
        );
      assertOwnerLimit(rt, t.owner, pid, ops.maxActive);
    } else if (!["waiting", "called", "held"].includes(t.status))
      fail("この状態から入場できません");
    if (
      t.status !== "called" &&
      t.status !== "completed" &&
      (opts.requireCalled || !admin || !perms.enterBeforeCall)
    )
      fail("まだ呼び出し中ではありません");
    const counts = Q.countStatuses(q);
    const used =
      counts.inside + counts.called - (t.status === "called" ? 1 : 0);
    if (used >= p.capacity && (opts.requireCalled || !admin || !perms.overCapacity))
      fail("定員に達しています");
    t.status = "inside";
    t.enteredAtMs = now;
    t.entries = list(t.entries);
    t.entries.push({
      enteredAtMs: now,
      by: actor.uid,
      restored: opts.explicitRestore === true,
    });
    q.lastEntryAtMs = now;
  } else if (action === "exit") {
    if (t.status === "completed") return { ticket: t, changed: false };
    if (t.status !== "inside") fail("入場中の券だけ退場できます");
    t.status = "completed";
    t.completedAtMs = now;
    const entries = list(t.entries);
    if (entries.length) entries[entries.length - 1].exitedAtMs = now;
    t.entries = entries;
  } else if (action === "hold") {
    if (!admin) fail("係員の操作が必要です", "permission-denied");
    if (t.status === "held") return { ticket: t, changed: false };
    if (!["waiting", "called"].includes(t.status))
      fail("待機・呼出し済みの券だけ保留できます");
    if (t.status === "waiting" && !perms.holdBeforeCall)
      fail("呼出し前の保留は許可されていません");
    t.heldOrder = t.queueOrder;
    t.status = "held";
  } else if (action === "release") {
    if (!admin || t.status !== "held") fail("保留中の券だけ解除できます");
    t.status = "waiting";
    t.queueOrder = t.heldOrder ?? t.queueOrder;
  } else if (action === "cancel") {
    if (t.status === "cancelled") return { ticket: t, changed: false };
    if (!["waiting", "called", "held"].includes(t.status))
      fail("入場中・退場済みの券は取消できません");
    t.status = "cancelled";
    t.cancelledAtMs = now;
  } else if (action === "back" || action === "last") {
    if (!admin || t.status !== "waiting")
      fail("待機中の券だけ順番を変更できます");
    action === "back" ? Q.moveBackOne(q, t) : Q.moveToEnd(q, t);
  } else if (action === "people") {
    if (!admin || p.unit !== "groups" || !Q.ACTIVE_STATUSES.has(t.status))
      fail("組数方式の有効券だけ人数を変更できます");
    t.people = integer(opts.people, 1, p.maxPeople, "人数");
  } else fail("不明な操作です", "invalid-argument");
  t.updatedAtMs = now;
  return { ticket: t, changed };
}
// Explicit selections replace only the last existing reservations needed to fit.
// Run inside the same queue transaction as automatic filling.
function callSelected(q, op, ids, now) {
  ids = [...new Set(list(ids).map(x => id(x, "整理券ID")))];
  if (!ids.length) fail("呼び出す整理券を選択してください");
  const capacity = Math.max(0, op.capacity - Q.countStatuses(q).inside);
  if (ids.length > capacity) fail(`呼び出せるのは${capacity}枠までです。選択を減らしてください`);
  const selected = ids.map(tid => q.tickets?.[tid]);
  if (selected.some(t => !t || !["waiting", "called", "held"].includes(t.status)))
    fail("未入場の整理券だけ呼び出せます");
  const others = Q.ticketsWithStatus(q, "called").filter(t => !ids.includes(t.id));
  const displaced = others.slice(Math.max(0, capacity - ids.length));
  for (const t of displaced) {
    t.status = "waiting";
    t.calledAtMs = null;
    t.callBatchId = null;
    t.updatedAtMs = now;
  }
  const batch = `manual-${now}-${(q.nextCallBatchNumber || 0) + 1}`;
  q.nextCallBatchNumber = (q.nextCallBatchNumber || 0) + 1;
  for (const t of selected) {
    if (t.status === "called") continue;
    t.status = "called";
    t.calledAtMs = now;
    t.callBatchId = batch;
    t.updatedAtMs = now;
  }
  q.lastCallAtMs = now;
  q.lastCallBatchId = batch;
  Q.fillAvailableCallSlots(q, op, now);
  return { calledIds: Q.ticketsWithStatus(q, "called").map(t => t.id), displacedIds: displaced.map(t => t.id) };
}
function ticketView(t, q, op, now, privateView = false) {
  const v = Q.predictQueue(q, op, now);
  const waiting = v.waiting;
  const pos = waiting.findIndex((x) => x.id === t.id);
  const out = {
    id: t.id,
    projectId: t.projectId,
    kind: t.kind,
    unit: t.unit,
    people: t.people,
    status: t.status,
    issuedAtMs: t.issuedAtMs,
    enteredAtMs: t.enteredAtMs || null,
    completedAtMs: t.completedAtMs || null,
    ahead: pos < 0 ? 0 : pos,
    waitMinutes: v.predictions[t.id]?.waitMinutes ?? 0,
    predictedEntryAtMs: v.predictions[t.id]?.predictedEntryAtMs ?? null,
  };
  if (privateView) out.qrSecret = t.qrSecret;
  return out;
}
function summary(rt, ops, e, now) {
  const out = {};
  for (const [pid, p] of Object.entries(ops.projects || {})) {
    const q = rt.queues?.[pid] || {},
      v = Q.predictQueue(q, p, now);
    const carry = !!(
      q.periodStart &&
      q.periodStart !== e.periodStart &&
      Q.ticketsOf(q).some((t) => Q.ACTIVE_STATUSES.has(t.status))
    );
    out[pid] = {
      unit: p.unit,
      capacity: p.capacity,
      waitMinutes: e.running && !carry ? v.waitMinutes : null,
      waiting: v.counts.waiting,
      called: v.counts.called,
      inside: v.counts.inside,
      held: v.counts.held,
      calledIds: v.calledIds,
      nextWaitingId: v.nextWaitingId,
      overCapacityBy: v.overCapacityBy,
      reception: e.reception && p.receptionEnabled && !carry,
      carry,
      unitLocked: !!q.unitLocked,
    };
  }
  return out;
}
function normalizeLegacy(bundle) {
  if (bundle.content) bundle = bundle.content;
  const out = { ...bundle };
  out.projects = {};
  for (const [key, p] of Object.entries(bundle.projects || {})) {
    const pid = p.projectId || p.id || key;
    out.projects[pid] = { ...p, id: pid };
  }
  const m = bundle.map || {};
  if (!Array.isArray(m.floors) && m.floorImages) {
    const w = m.meta?.width || 6352,
      h = m.meta?.height || 4492;
    out.map = {
      floors: Object.entries(m.floorImages).map(([k, v]) => ({
        id: `floor-${k}`,
        name: `${k}F`,
        imageUrl: typeof v === "string" ? v : v.url || v.imageUrl,
        width: w,
        height: h,
      })),
      pins: list(m.pins).map((p, i) => ({
        ...p,
        id: p.id || `pin-${i}`,
        floorId: `floor-${String(p.floor).replace(/F/i, "")}`,
        x: p.x / w,
        y: m.meta?.origin === "bottom-left" ? 1 - p.y / h : p.y / h,
      })),
    };
  }
  if (bundle.timetable && !Array.isArray(bundle.timetable)) {
    const entries = list(
      bundle.timetable.events || bundle.timetable.items || bundle.timetable,
    );
    if (entries.some((e) => !e.date))
      fail(
        "旧時間割には日付がありません。各予定にdate（YYYY-MM-DD）を指定して取り込んでください",
      );
    out.timetable = entries.map((e) => ({
      ...e,
      start: e.start || e.startTime,
      end: e.end || e.endTime,
    }));
  }
  return normalizeContent(out);
}
module.exports = {
  DomainError,
  fail,
  clone,
  hash,
  token,
  id,
  text,
  num,
  integer,
  safeUrl,
  list,
  defaultOps,
  blankContent,
  normalizePeriods,
  within,
  normalizeProjectOps,
  normalizeOps,
  normalizeContent,
  effective,
  assertRunning,
  queue,
  rollGuard,
  newTicket,
  ownerActive,
  assertOwnerLimit,
  transition,
  callSelected,
  ticketView,
  summary,
  normalizeLegacy,
  Q,
};
