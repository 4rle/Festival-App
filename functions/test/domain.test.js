"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  D = require("../lib/domain");
const now = Date.parse("2026-09-16T01:00:00Z");
const period = {
  start: new Date(now).toISOString(),
  end: new Date(now + 3600000).toISOString(),
};
const config = () => ({
  ...D.defaultOps(),
  receptionEnabled: true,
  periods: [period],
  projects: {
    A: D.normalizeProjectOps({ capacity: 1 }),
    B: D.normalizeProjectOps({ unit: "people", capacity: 2 }),
  },
});
const actor = { uid: "staff1", kind: "staff" };
const newT = (rt, ops, pid = "A", owner = "", people = 1) =>
  D.newTicket(
    rt,
    pid,
    ops.projects[pid],
    owner,
    "digital",
    people,
    now,
    "live",
    D.token(),
  );
test("期間境界は開始を含み終了を含まない", () => {
  const ops = config(),
    meta = { publication: "published" };
  assert.equal(D.effective(meta, ops, { id: "live" }, now).running, true);
  assert.equal(
    D.effective(meta, ops, { id: "live" }, now + 3600000).running,
    false,
  );
  assert.equal(D.effective(meta, ops, { id: "live" }, now - 1).running, false);
});
test("未設定期間・下書き・緊急休止は停止", () => {
  for (const [meta, ops] of [
    [{ publication: "draft" }, config()],
    [{ publication: "published" }, { ...config(), periods: [] }],
    [{ publication: "published" }, { ...config(), emergency: true }],
  ])
    assert.equal(D.effective(meta, ops, { id: "live" }, now).running, false);
});
test("新規受付を締めても期間内の既存券処理は可能", () => {
  const ops = {
    ...config(),
    receptionPeriods: [
      { start: period.start, end: new Date(now + 1000).toISOString() },
    ],
  };
  const e = D.effective(
    { publication: "published" },
    ops,
    { id: "live" },
    now + 2000,
  );
  assert.equal(e.running, true);
  assert.equal(e.reception, false);
});
test("期間の重複・逆転・受付のはみ出しを拒否", () => {
  assert.throws(() => D.normalizePeriods([period, period]));
  assert.throws(() =>
    D.normalizePeriods([{ start: period.end, end: period.start }]),
  );
  assert.throws(() =>
    D.normalizeOps({
      ...config(),
      receptionPeriods: [
        { start: period.start, end: new Date(now + 7200000).toISOString() },
      ],
    }),
  );
});
test("人数方式は1枚1人・組数方式は1枚1組", () => {
  const rt = {},
    ops = config(),
    a = newT(rt, ops, "A", "u", 4),
    b = newT(rt, ops, "B", "v", 4);
  assert.equal(a.people, 4);
  assert.equal(b.people, 1);
  assert.equal(D.Q.countStatuses(rt.queues.A).waiting, 1);
  assert.equal(D.Q.countStatuses(rt.queues.B).waiting, 1);
});
test("初期権限で呼出し前の保留・入場・定員超過が可能", () => {
  const rt = {},
    ops = config(),
    a = newT(rt, ops),
    b = newT(rt, ops);
  D.transition(rt, "A", a.id, "hold", ops, actor, now);
  D.transition(rt, "A", a.id, "enter", ops, actor, now);
  D.transition(rt, "A", b.id, "enter", ops, actor, now);
  assert.equal(D.Q.countStatuses(rt.queues.A).inside, 2);
  assert.equal(D.Q.availableCallSlots(rt.queues.A, ops.projects.A), 0);
});
test("権限OFFは旧画面相当の要求も拒否", () => {
  const rt = {},
    ops = config(),
    a = newT(rt, ops);
  ops.permissions.holdBeforeCall = false;
  ops.permissions.enterBeforeCall = false;
  assert.throws(() => D.transition(rt, "A", a.id, "hold", ops, actor, now));
  assert.throws(() => D.transition(rt, "A", a.id, "enter", ops, actor, now));
});
test("来場者に係員の例外権限を渡さない", () => {
  const rt = {},
    ops = config(),
    t = newT(rt, ops, "A", "v");
  assert.throws(() =>
    D.transition(
      rt,
      "A",
      t.id,
      "enter",
      ops,
      { uid: "v", kind: "visitor" },
      now,
    ),
  );
  D.Q.fillAvailableCallSlots(rt.queues.A, ops.projects.A, now);
  assert.throws(() =>
    D.transition(
      rt,
      "A",
      t.id,
      "enter",
      ops,
      { uid: "other", kind: "visitor" },
      now,
    ),
  );
});
test("同じQRに相当する入退場再実行は二重加算しない", () => {
  const rt = {},
    ops = config(),
    t = newT(rt, ops);
  D.transition(rt, "A", t.id, "enter", ops, actor, now);
  assert.equal(
    D.transition(rt, "A", t.id, "enter", ops, actor, now + 10).changed,
    false,
  );
  D.transition(rt, "A", t.id, "exit", ops, actor, now + 20);
  assert.equal(
    D.transition(rt, "A", t.id, "exit", ops, actor, now + 30).changed,
    false,
  );
  assert.equal(t.entries.length, 1);
});
test("退場済み復帰は権限と明示操作が必要・履歴を保持", () => {
  const rt = {},
    ops = config(),
    t = newT(rt, ops);
  D.transition(rt, "A", t.id, "enter", ops, actor, now);
  D.transition(rt, "A", t.id, "exit", ops, actor, now + 10);
  assert.throws(() =>
    D.transition(rt, "A", t.id, "enter", ops, actor, now + 20, {
      explicitRestore: true,
    }),
  );
  ops.permissions.restoreCompleted = true;
  assert.throws(() =>
    D.transition(rt, "A", t.id, "enter", ops, actor, now + 20),
  );
  D.transition(rt, "A", t.id, "enter", ops, actor, now + 20, {
    explicitRestore: true,
  });
  assert.equal(t.entries.length, 2);
  assert.equal(t.entries[0].exitedAtMs, now + 10);
});
test("復帰時も所有者の有効券上限を守る", () => {
  const rt = {},
    ops = config(),
    t = newT(rt, ops, "A", "v");
  D.transition(rt, "A", t.id, "enter", ops, actor, now);
  D.transition(rt, "A", t.id, "exit", ops, actor, now + 1);
  newT(rt, ops, "A", "v");
  ops.permissions.restoreCompleted = true;
  assert.throws(() =>
    D.transition(rt, "A", t.id, "enter", ops, actor, now + 2, {
      explicitRestore: true,
    }),
  );
});
test("取消済みの復活と人数方式の人数変更は拒否", () => {
  const rt = {},
    ops = config(),
    t = newT(rt, ops),
    p = newT(rt, ops, "B");
  D.transition(rt, "A", t.id, "cancel", ops, actor, now);
  assert.throws(() => D.transition(rt, "A", t.id, "enter", ops, actor, now));
  assert.throws(() =>
    D.transition(rt, "B", p.id, "people", ops, actor, now, { people: 4 }),
  );
});
test("超過入場の予測は余分な収容枠を作らない", () => {
  const rt = {},
    ops = config(),
    a = newT(rt, ops),
    b = newT(rt, ops);
  D.transition(rt, "A", a.id, "enter", ops, actor, now - 300000);
  D.transition(rt, "A", b.id, "enter", ops, actor, now);
  const c = newT(rt, ops);
  assert.equal(
    D.Q.predictQueue(rt.queues.A, ops.projects.A, now).predictions[c.id]
      .waitMinutes,
    10,
  );
});
test("翌期間の残券は確認まで新規と混ぜない", () => {
  const rt = {},
    ops = config();
  newT(rt, ops);
  const q = rt.queues.A;
  q.periodStart = "previous";
  assert.throws(() => D.rollGuard(q, { periodStart: period.start }));
  D.rollGuard(q, { periodStart: period.start }, true);
  assert.equal(q.periodStart, period.start);
});
test("テストの期限・終了・本番開始・無操作を強制", () => {
  const ops = config(),
    env = {
      id: "test1",
      startedAt: now,
      expiresAt: now + 3600000,
      lastActivity: now,
      idleMinutes: 30,
    };
  for (const e of [
    { ...env, ended: true },
    { ...env, expiresAt: now },
    { ...env, lastActivity: now - 31 * 60000 },
  ])
    assert.equal(
      D.effective({ publication: "draft", livePeriods: [] }, ops, e, now)
        .running,
      false,
    );
  assert.equal(
    D.effective(
      { publication: "published", livePeriods: [period] },
      ops,
      env,
      now,
    ).running,
    false,
  );
});
test("公開コンテンツの不正URL・危険キーを拒否", () => {
  assert.throws(() =>
    D.normalizeContent({
      projects: { A: { name: "A", imageUrl: "javascript:alert(1)" } },
    }),
  );
  assert.throws(() => D.id("other/tenant"));
  assert.throws(() =>
    D.normalizeContent({
      map: {
        floors: [
          { id: "f", name: "F", imageUrl: "data:image/svg+xml;base64,eA==" },
        ],
      },
    }),
  );
});
