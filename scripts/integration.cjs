"use strict";
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { api, anonymous, signIn, dbGet } = require("./local-api.cjs");
const { seed } = require("./seed-demo.cjs");
async function run() {
  const { f, codes, auth } = await seed();
  const owner = (action, d = {}) =>
    api(auth.idToken, action, { festivalId: f, ...d });
  const u = await anonymous(),
    u2 = await anonymous(),
    staff = await anonymous(),
    other = await signIn("other@example.test", "AnotherPassword1!");
  const receptionSecrets = new Map();
  const receiptSecret = (env,projectId) => {
    const key=env+":"+projectId;
    if(!receptionSecrets.has(key))receptionSecrets.set(key,owner("receptionQr",{env,projectId}).then(r=>r.secret));
    return receptionSecrets.get(key);
  };
  const visitor = async (action, d = {}) =>
    api(u.idToken, action, { festivalId: f, ...d, ...(action==="issueDigital" && !d.receptionSecret ? {receptionSecret:await receiptSecret(d.env||"live",d.projectId)} : {}) });
  const staffApi = (action, d = {}) =>
    api(staff.idToken, action, { festivalId: f, projectId: "A", ...d });
  let passed = 0;
  const ok = (msg) => {
    passed++;
    console.log("PASS", msg);
  };
  async function rejects(fn, pattern) {
    await assert.rejects(fn, pattern);
  }
  await staffApi("staffLogin", { code: codes.A });
  ok("企画別の係員認証");
  let req = { projectId: "A", people: 4, requestId: randomUUID() };
  const [one, two] = await Promise.all([
    visitor("issueDigital", req),
    visitor("issueDigital", req),
  ]);
  assert.equal(one.ticket.id, two.ticket.id);
  assert.equal(one.ticket.people, 4);
  ok("同時再送でデジタル券を二重発行しない");
  const ticket = one.ticket,
    qr =
      "FEST1:" +
      Buffer.from(
        JSON.stringify({
          f,
          e: "live",
          p: "A",
          t: ticket.id,
          s: ticket.qrSecret,
        }),
      ).toString("base64url");
  const scan = (dir) =>
    staffApi("scan", { qr, direction: dir, requestId: randomUUID() });
  const results = await Promise.all([scan("enter"), scan("enter")]);
  assert(results.some((r) => r.changed));
  const q = await staffApi("queue");
  assert.equal(q.status.inside, 1);
  ok("QR同時入場で二重加算しない");
  const paper = await staffApi("issuePaper", {
    people: 2,
    immediate: true,
    requestId: randomUUID(),
  });
  assert.equal((await staffApi("queue")).status.inside, 2);
  ok("待ち列があっても紙の即入場・定員超過");
  await scan("exit");
  await scan("exit");
  assert.equal((await staffApi("queue")).status.inside, 1);
  ok("QR退場の再読取りは二重減算しない");
  await rejects(() => scan("enter"), /退場済み/);
  let m = await owner("monitor");
  let ops = structuredClone(m.ops);
  ops.permissions.restoreCompleted = true;
  await owner("saveOps", { ops, version: m.version });
  await rejects(() => scan("enter"), /退場済み/);
  await staffApi("ticketAction", {
    ticketId: ticket.id,
    operation: "enter",
    explicitRestore: true,
    requestId: randomUUID(),
  });
  assert.equal((await staffApi("queue")).status.inside, 2);
  ok("復帰ONでも通常QRは復帰せず、明示操作で復帰");
  await rejects(() => api(other.idToken, "monitor", { festivalId: f }), /権限/);
  await rejects(
    () =>
      api(u2.idToken, "ownAction", {
        festivalId: f,
        projectId: "A",
        ticketId: ticket.id,
        operation: "cancel",
        requestId: randomUUID(),
      }),
    /自分の整理券/,
  );
  await rejects(
    () => visitor("ownAction", {
      projectId: "A", ticketId: ticket.id, operation: "exit", requestId: randomUUID(),
    }),
    /係員/,
  );
  await rejects(
    () => api(u2.idToken, "ownAction", {
      festivalId: f, projectId: "A", ticketId: ticket.id, operation: "exit", requestId: randomUUID(),
    }),
    /係員/,
  );
  await rejects(
    () =>
      staffApi("scan", {
        qr: qr.replace("FEST1:", "BAD:"),
        direction: "enter",
        requestId: randomUUID(),
      }),
    /整理券/,
  );
  ok("他管理者・他人の券の取消・来場者による退場・無効QRを拒否");
  // Verify the emulator namespace actually contains our fixture before checking denial.
  const local = "http://127.0.0.1:9000/v4/festivals.json?shallow=true&ns=demo-nisui-local";
  const fixture = await fetch(local, { headers: { Authorization: "Bearer owner" }, redirect: "error" });
  assert.equal(fixture.status, 200);
  assert.equal((await fixture.json())?.[f], true, "テスト対象DBに作成した文化祭がありません");
  for (const token of [undefined, u.idToken]) {
    assert.equal((await dbGet("v4", token)).status, 401);
    assert.equal((await dbGet(`v4/festivals/${f}`, token)).status, 401);
  }
  ok("親パスから下書き・他校内部情報を読めない");
  m = await owner("monitor");
  ops = structuredClone(m.ops);
  ops.projects.A.unit = "people";
  await rejects(
    () =>
      owner("saveOps", { ops, version: m.version, reason: "不正な方式変更" }),
    /受付方式/,
  );
  ok("発行後の受付方式変更を拒否");
  await rejects(
    () =>
      visitor("issueDigital", {
        projectId: "B",
        people: 4,
        requestId: randomUUID(),
      }),
    /1枚につき1人/,
  );
  const b = await visitor("issueDigital", {
    projectId: "B",
    people: 1,
    requestId: randomUUID(),
  });
  assert.equal(b.ticket.unit, "people");
  ok("人数方式は1枚1人をサーバーで強制");
  const pending = await api(u2.idToken, "issueDigital", {
    festivalId: f,
    projectId: "A",
    receptionSecret: await receiptSecret("live","A"),
    people: 2,
    requestId: randomUUID(),
  });
  assert.equal(pending.ticket.status, "waiting");
  await staffApi("ticketAction", {
    ticketId: pending.ticket.id,
    operation: "hold",
    requestId: randomUUID(),
  });
  const enterPending = () => staffApi("ticketAction", {
    ticketId: pending.ticket.id, operation: "enter", requestId: randomUUID(),
  });
  await rejects(enterPending, /まだ呼び出し中ではありません/);
  await scan("exit");
  await rejects(() => staffApi("call", { ticketIds: [pending.ticket.id], requestId: randomUUID() }), /0枠/);
  await staffApi("ticketAction", { ticketId: paper.ticket.id, operation: "exit", requestId: randomUUID() });
  await staffApi("call", { ticketIds: [pending.ticket.id], requestId: randomUUID() });
  await enterPending();
  assert.equal((await staffApi("queue")).status.inside, 1);
  ok("保留中の入場を拒否し、空き枠への呼び出し後に入場");
  m = await owner("monitor");
  ops = structuredClone(m.ops);
  ops.permissions.enterBeforeCall = false;
  ops.permissions.overCapacity = false;
  await owner("saveOps", { ops, version: m.version, reason: "権限OFF検証" });
  await rejects(
    () =>
      staffApi("issuePaper", {
        people: 1,
        immediate: true,
        requestId: randomUUID(),
      }),
    /まだ呼び出し中ではありません|定員/,
  );
  ok("Monitorの権限変更が係員の古い要求に適用");
  const draft = structuredClone(m.draft.content);
  draft.projects.A.name = "下書きだけの変更";
  await owner("saveDraft", { content: draft, version: m.draft.version });
  const p = await visitor("public");
  assert.notEqual(p.content.projects.A.name, "下書きだけの変更");
  await rejects(
    () => owner("saveDraft", { content: draft, version: m.draft.version }),
    /更新/,
  );
  ok("下書き公開分離と共同編集競合");
  m = await owner("monitor");
  await owner("publish", { version: m.version, draftVersion: m.draft.version });
  assert.equal(
    (await visitor("public")).content.projects.A.name,
    "下書きだけの変更",
  );
  ok("明示公開で案内反映");
  m = await owner("monitor");
  ops = structuredClone(m.ops);
  ops.receptionEnabled = false;
  await owner("saveOps", { ops, version: m.version, reason: "締切検証" });
  await rejects(
    () =>
      visitor("issueDigital", {
        projectId: "A",
        people: 1,
        requestId: randomUUID(),
      }),
    /停止/,
  );
  await staffApi("ticketAction", {
    ticketId: pending.ticket.id,
    operation: "exit",
    requestId: randomUUID(),
  });
  ok("新規受付停止後も既存券の退場可");
  m = await owner("monitor");
  ops = structuredClone(m.ops);
  ops.emergency = true;
  await owner("saveOps", { ops, version: m.version, reason: "緊急休止検証" });
  await rejects(() => scan("exit"), /緊急休止/);
  ok("緊急休止を係員の権限で迂回できない");
  m = await owner("monitor");
  ops = structuredClone(m.ops);
  ops.emergency = false;
  ops.periods = [
    {
      start: new Date(Date.now() + 86400000).toISOString(),
      end: new Date(Date.now() + 90000000).toISOString(),
    },
  ];
  ops.receptionEnabled = true;
  await owner("saveOps", {
    ops,
    version: m.version,
    reason: "期間外テスト準備",
  });
  const session = await owner("startTest", {
    name: "統合試験",
    hours: 1,
    idleMinutes: 30,
    maxParticipants: 10,
  });
  await rejects(() => visitor("public", { env: session.env }), /招待/);
  await visitor("joinTest", { env: session.env, invite: session.invite });
  const testTicket = await visitor("issueDigital", {
    env: session.env,
    projectId: "A",
    people: 1,
    requestId: randomUUID(),
  });
  assert(testTicket.ticket.id.startsWith("TEST-"));
  assert.equal((await owner("testStats", { env: session.env })).issuedCount, 1);
  await rejects(
    () =>
      visitor("issueDigital", {
        projectId: "A",
        people: 1,
        requestId: randomUUID(),
      }),
    /期間外/,
  );
  ok("期間外テストは招待必須・本番と採番分離");
  const testCode = (
    await owner("createCode", { env: session.env, projectId: "A" })
  ).code;
  await staffApi("staffLogin", { env: session.env, code: testCode });
  await rejects(
    () =>
      staffApi("scan", {
        env: session.env,
        qr,
        direction: "enter",
        requestId: randomUUID(),
      }),
    /別の文化祭/,
  );
  ok("本番QRをテストでは処理できない");
  await owner("endTest", { env: session.env });
  await rejects(
    () =>
      visitor("issueDigital", {
        env: session.env,
        projectId: "B",
        people: 1,
        requestId: randomUUID(),
      }),
    /テストは終了/,
  );
  ok("終了したテストの古いタブから新規発行を拒否");
  const clone = await owner("createFestival", {
    schoolId: "demo-school",
    year: String(new Date().getFullYear() + 1) + "-check",
    name: "翌年度コピー",
    cloneFrom: f,
  });
  const copy = await owner("monitor", { festivalId: clone.id });
  assert.equal(copy.meta.publication, "draft");
  assert.deepEqual(copy.status, {});
  assert.equal(Object.keys(copy.staffCodes).length, 0);
  assert.equal(copy.ops.receptionEnabled, false);
  ok("翌年度複製は設定のみ、券・係員コードを引き継がない");
  await rejects(() => owner("invite", { email: "other@example.test", role: "monitor" }), /Owner/);
  await rejects(() => api(other.idToken, "addOperator", { email: "intruder@example.test" }), /Owner/);
  await rejects(() => api(other.idToken, "monitor", { festivalId: f }), /権限/);
  ok("運営者追加はOwnerのみ、他人の文化祭の共同管理は不可");
  const tick = await fetch(
    "http://127.0.0.1:5001/demo-nisui-local/us-central1/localTick",
    { method: "POST" },
  );
  assert.equal(tick.status, 200);
  ok("ローカル定期更新のHTTP処理");
  // Leave demo in an immediately testable state for browser checks.
  m = await owner("monitor");
  ops = structuredClone(m.ops);
  ops.periods = [
    {
      start: new Date(Date.now() - 3600000).toISOString(),
      end: new Date(Date.now() + 8 * 3600000).toISOString(),
    },
  ];
  ops.permissions = {
    holdBeforeCall: true,
    enterBeforeCall: true,
    overCapacity: true,
    restoreCompleted: false,
  };
  await owner("saveOps", {
    ops,
    version: m.version,
    reason: "ブラウザ確認用に再開",
  });
  await owner("acknowledgeCarry", { projectId: "A", requestId: randomUUID() });
  await owner("acknowledgeCarry", { projectId: "B", requestId: randomUUID() });
  console.log(`統合テスト ${passed}項目 成功`);
  if (process.env.FESTIVAL_BROWSER_TEST === "1")
    await require("./browser-check.cjs").run({ f, codes });
  return { f, codes };
}
if (require.main === module)
  run().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = { run };
