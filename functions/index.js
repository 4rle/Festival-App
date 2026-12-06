"use strict";
const { initializeApp } = require("firebase-admin/app");
const { getDatabase } = require("firebase-admin/database");
const {
  onCall,
  onRequest,
  HttpsError,
} = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const D = require("./lib/domain");
const Access = require("./lib/access");
const QuickTest = require("./lib/quick-test");
const Management = require("./lib/management");
const { buildTimeline } = require("./lib/timeline");
const { readVisitorTimeline } = require("./lib/visitor-timeline");
const { retryContention } = require("./lib/transaction-retry");
initializeApp();
const db = getDatabase();
const ROOT = "v4";
const ref = (p) => db.ref(`${ROOT}/${p}`);
async function transaction(target, update, onComplete, applyLocally = false) {
  // Keep a value listener during CAS so the initial callback sees the existing data.
  const listener = () => {};
  target.on("value", listener);
  try {
    return await retryContention(async () => {
      await target.once("value");
      return target.transaction(update, onComplete, applyLocally);
    });
  } finally {
    target.off("value", listener);
  }
}
const get = async (p) => (await ref(p).get()).val();
const account = (a) => {
  if (!a?.uid) D.fail("ログインしてください", "unauthenticated");
  if (!a.token?.email || a.token.firebase?.sign_in_provider === "anonymous")
    D.fail("管理者アカウントでログインしてください", "permission-denied");
  return a;
};
const signed = (a) => {
  if (!a?.uid) D.fail("ログインしてください", "unauthenticated");
  return a;
};
const admin = (a) => Access.isOwner(a, process.env.SERVICE_OWNER_EMAIL || "testOwner@example.com", process.env.FUNCTIONS_EMULATOR === "true");
async function creatorAllowed(a) {
  if (admin(a)) return true;
  if (!Access.verified(a, process.env.FUNCTIONS_EMULATOR === "true")) return false;
  const registration = await get(`operators/${Access.emailKey(a.token.email)}`);
  return registration?.active === true;
}
async function requireCreator(a) {
  account(a);
  if (!(await creatorAllowed(a))) D.fail("Ownerから運営者として登録されていません", "permission-denied");
}
const base = (f) => `festivals/${D.id(f)}`;
const envPath = (f, e) => `${base(f)}/envs/${D.id(e)}`;
const slug = (x) => {
  x = D.text(x, 60).toLowerCase();
  if (
    !/^[a-z][a-z0-9-]{2,39}$/.test(x) ||
    [
      "admin",
      "monitor",
      "display",
      "api",
      "public",
      "firebase",
      "system",
      "new",
      "test",
    ].includes(x)
  )
    D.fail("URL名は英字から始まる3〜40文字の英小文字・数字・ハイフンです");
  return x;
};
const audit = async (f, a, action, details = {}) =>
  ref(`${base(f)}/audit`).push({
    at: Date.now(),
    actor: a.uid || "system",
    action,
    details,
  });
async function transact(path, fn) {
  let result;
  await transaction(
    ref(path),
    (current) => {
      result = fn(current);
      return current;
    },
    undefined,
    false,
  );
  return result;
}
async function context(data, a, required = "public") {
  const f = D.id(data.festivalId, "文化祭ID");
  const e = D.id(data.env || "live", "環境ID");
  const c = await get(`${base(f)}/control`);
  if (!c) D.fail("文化祭が見つかりません", "not-found");
  const school = await get(`schools/${c.meta.schoolId}`);
  const service = admin(a);
  const registration = a?.token?.email ? await get(`operators/${Access.emailKey(a.token.email)}`) : null;
  const manager = Access.ownsFestival(c, a) && registration?.active !== false;
  const owner = manager;
  const role = manager ? "owner" : null;
  if (required === "manager" && !manager)
    D.fail("この文化祭を管理する権限がありません", "permission-denied");
  if (required === "owner" && !owner)
    D.fail("所有者の操作が必要です", "permission-denied");
  const env = e === "live" ? { id: "live" } : c.tests?.[e];
  if (!env) D.fail("テストが存在しません", "not-found");
  const ops = D.normalizeOps(e === "live" ? c.ops : env.ops);
  const meta = {
    ...c.meta,
    ...(e !== "live" && env.meta ? {name:env.meta.name,dates:env.meta.dates} : {}),
    livePeriods: c.ops.periods,
    suspended: c.meta.suspended || school?.suspended || !school?.approved,
  };
  return {
    f,
    e,
    c,
    env: { ...env, id: e },
    ops,
    meta,
    role,
    manager,
    owner,
    service,
    school,
  };
}
async function participant(ctx, a) {
  if (ctx.e === "live" || ctx.manager) return;
  signed(a);
  const p = await get(`${envPath(ctx.f, ctx.e)}/participants/${a.uid}`);
  if (!p) D.fail("テストの招待URLから参加してください", "permission-denied");
}
function writeControl(c, a, fn) {
  if (!c) D.fail("文化祭が見つかりません", "not-found");
  fn(c);
  c.version = (c.version || 0) + 1;
  c.updatedAt = Date.now();
  c.updatedBy = a.uid;
}
async function saveControl(ctx, a, fn, expected) {
  let next;
  await transaction(
    ref(`${base(ctx.f)}/control`),
    (c) => {
      if (expected !== undefined && c.version !== expected)
        D.fail(
          "別の管理者が変更しました。再読込みしてから保存してください",
          "aborted",
        );
      writeControl(c, a, fn);
      next = c;
      return c;
    },
    undefined,
    false,
  );
  await syncIndex(ctx.f, next);
  return next;
}
async function syncIndex(f, c) {
  await ref(`activity/${f}`).set({
    publication: c.meta.publication,
    suspended: c.meta.suspended || false,
    periods: c.ops.periods || [],
    emergency: c.ops.emergency,
    tests: Object.fromEntries(
      Object.entries(c.tests || {}).map(([k, t]) => [
        k,
        {
          startedAt: t.startedAt,
          expiresAt: t.expiresAt,
          ended: t.ended || false,
          lastActivity: t.lastActivity,
          idleMinutes: t.idleMinutes,
          quick: t.quick === true,
        },
      ]),
    ),
  });
}
async function staff(ctx, a, pid) {
  signed(a);
  if (ctx.manager) return { uid: a.uid, kind: "monitor" };
  const s = await get(`${envPath(ctx.f, ctx.e)}/staffSessions/${a.uid}`);
  const code = ctx.c.staffCodes?.[ctx.e]?.[pid];
  if (
    !s ||
    s.projectId !== pid ||
    s.expiresAt <= Date.now() ||
    !code ||
    s.codeVersion !== code.version
  )
    D.fail("係員ログインが必要です", "permission-denied");
  return { uid: a.uid, kind: "staff" };
}
async function rate(key, limit, windowMs = 60000) {
  const now = Date.now();
  await transaction(
    ref(`rates/${D.hash(key)}`),
    (x) => {
      x = x && x.until > now ? x : { count: 0, until: now + windowMs };
      if (x.count >= limit)
        D.fail("操作が多すぎます。少し待ってください", "resource-exhausted");
      x.count++;
      return x;
    },
    undefined,
    false,
  );
}
async function flushProject(ctx, pid, q) {
  const path = envPath(ctx.f, ctx.e),
    outbox = q.outbox || {};
  for (const [tid, t] of Object.entries(outbox.history || {})) {
    await transaction(ref(`${path}/history/${tid}`), (old) =>
      old && old.updatedAtMs > t.updatedAtMs ? undefined : t,
    );
  }
  const updates = {};
  for (const [key, v] of Object.entries(outbox.requests || {}))
    updates[`${path}/receipts/${key}`] = v;
  for (const [key, v] of Object.entries(outbox.audits || {}))
    updates[`${base(ctx.f)}/audit/${key}`] = v;
  if (Object.keys(updates).length) await ref("").update(updates);
  await transaction(ref(`${path}/usage/${pid}`), (old) => ({
    issuedCount: Math.max(old?.issuedCount || 0, q.nextTicketNumber || 0),
  }));
  if (q.outbox)
    await transaction(ref(`${path}/runtime/queues/${pid}/outbox`), (o) => {
      if (!o) return o;
      for (const kind of ["history", "requests", "audits"])
        for (const [key, v] of Object.entries(outbox[kind] || {}))
          if (
            o[kind]?.[key] &&
            JSON.stringify(o[kind][key]) === JSON.stringify(v)
          )
            delete o[kind][key];
      return o;
    });
}
async function syncRuntime(ctx, rt, now = Date.now()) {
  const e = D.effective(ctx.meta, ctx.ops, ctx.env, now),
    statuses = D.summary(rt, ctx.ops, e, now),
    path = envPath(ctx.f, ctx.e);
  for (const [pid, status] of Object.entries(statuses)) {
    const q = rt.queues?.[pid] || {},
      revision = q.revision || 0;
    const next = {
      ...status,
      _controlVersion: ctx.c.version,
      _runtimeRevision: revision,
    };
    await transaction(ref(`${path}/status/${pid}`), (old) => {
      if (
        old &&
        ((old._controlVersion || 0) > ctx.c.version ||
          ((old._controlVersion || 0) === ctx.c.version &&
            (old._runtimeRevision || 0) > revision))
      )
        return;
      return JSON.stringify(old) === JSON.stringify(next) ? undefined : next;
    });
    if (q.outbox) await flushProject(ctx, pid, q);
  }
  return statuses;
}
async function acquireVisitorLock(lease, request, token, waitForOtherRequests) {
  const deadline = Date.now() + 5000;
  while (true) {
    const result = await transaction(lease, (old) => {
      if (old?.until > Date.now()) return;
      return { request, token, until: Date.now() + 90000 };
    });
    if (result.committed) return;
    const active = result.snapshot.val();
    if (!waitForOtherRequests && active?.request !== request && active?.token !== request)
      D.fail("別の受付処理が進行中です。少し待って再試行してください", "aborted");
    if (Date.now() >= deadline)
      D.fail("受付処理が進行中です。少し待って結果を確認してください", "unavailable");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
async function runtimeMutation(ctx, a, data, callback, validateIssue) {
  signed(a);
  const requestId = D.id(data.requestId, "操作ID"),
    pid = D.id(data.projectId);
  const key = D.hash(`${a.uid}:${requestId}`),
    fingerprint = D.hash(JSON.stringify({ ...data, requestId: undefined })),
    path = envPath(ctx.f, ctx.e),
    receiptPath = `${path}/receipts/${key}`,
    routePath = `${path}/requestRoutes/${key}`,
    queuePath = `${path}/runtime/queues/${pid}`;
  const assertFingerprint = (record) => {
    if (record && record.fingerprint !== fingerprint)
      D.fail("同じ操作IDを別の操作には使えません", "invalid-argument");
  };
  const receipt = await get(receiptPath);
  assertFingerprint(receipt);
  if (receipt) return receipt.result;
  let validationError;
  if (validateIssue) {
    try {
      await validateIssue();
    } catch (error) {
      if (!(error instanceof D.DomainError)) throw error;
      // A committed operation must still be recoverable after the reception closes.
      const route = await get(routePath);
      assertFingerprint(route);
      if (!route) throw error;
      const committedRequest =
        (await get(`${queuePath}/requests/${key}`)) ||
        (await get(`${queuePath}/outbox/requests/${key}`)) ||
        (await get(receiptPath));
      if (!committedRequest) throw error;
      validationError = error;
    }
  }
  // Issuance and restoration can increase a visitor's active count. Serialize only
  // that visitor across projects. Paper requests serialize per staff account so
  // a rejected issuance cannot remove a route in use by a concurrent retry.
  let owner = data.action === "issueDigital" ? a.uid : "";
  if (data.action === "ticketAction" && data.explicitRestore === true && data.ticketId) {
    const tid = D.id(data.ticketId);
    const archived =
      (await get(`${path}/history/${tid}`)) ||
      (await get(`${path}/runtime/queues/${pid}/outbox/history/${tid}`));
    owner = archived?.owner || "";
  }
  const paper = data.action === "issuePaper";
  const lockOwner = owner || (paper ? a.uid : "");
  const lease = lockOwner ? ref(`${path}/visitorLocks/${lockOwner}`) : null;
  const leaseToken = D.token();
  const ownerProjectPath = owner ? `${path}/ownerProjects/${owner}/${pid}` : null;
  let acquired = false, createdRoute = false, createdOwnerProject = false;
  let validationFailedInQueue = false;
  const related = {};
  try {
    if (lease) {
      await acquireVisitorLock(lease, D.hash(key + fingerprint), leaseToken, paper);
      acquired = true;
      const settled = await get(receiptPath);
      assertFingerprint(settled);
      if (settled) return settled.result;
    }
    const route = await transaction(ref(routePath), (old) => {
      assertFingerprint(old);
      if (!old) return { projectId: pid, fingerprint };
    });
    createdRoute = route.committed;
    if (owner) {
      // Reserve the project index BEFORE issuing. A process crash cannot hide a
      // committed ticket from the next visitor-limit check or My Tickets.
      const projects = (await get(`${path}/ownerProjects/${owner}`)) || {};
      if (!projects[pid]) {
        await ref(ownerProjectPath).set(true);
        createdOwnerProject = true;
      }
      for (const other of Object.keys(projects)) {
        if (other === pid) continue;
        const q = (await get(`${path}/runtime/queues/${other}`)) || {};
        related[other] = {
          tickets: Object.fromEntries(
            D.Q.ticketsOf(q)
              .filter(
                (t) => t.owner === owner && D.Q.ACTIVE_STATUSES.has(t.status),
              )
              .map((t) => [t.id, t]),
          ),
        };
      }
    }
    let output, committed;
    const now = Date.now();
    await transaction(ref(queuePath), (q) => {
      q ??= { tickets: {}, nextTicketNumber: 0, nextQueueOrder: 0 };
      const old = q.requests?.[key] || q.outbox?.requests?.[key];
      if (old) {
        if (old.fingerprint !== fingerprint)
          D.fail("操作IDが重複しています", "invalid-argument");
        output = old.result;
        committed = q;
        return q;
      }
      const rt = {
        queues: { ...D.clone(related), [pid]: q },
        outbox: q.outbox || {},
      };
      try {
        if (validationError) throw validationError;
        output = callback(rt, now);
      } catch (error) {
        validationFailedInQueue = error instanceof D.DomainError;
        throw error;
      }
      q = rt.queues[pid];
      q.requests ??= {};
      q.outbox = rt.outbox;
      const record = { fingerprint, result: output, at: now, uid: a.uid };
      q.requests[key] = record;
      q.outbox.requests ??= {};
      q.outbox.requests[key] = record;
      q.outbox.audits ??= {};
      q.outbox.audits[key] = {
        at: now,
        actor: a.uid,
        action: data.action,
        details: {
          env: ctx.e,
          projectId: pid,
          ticketId: data.ticketId || "",
          operation: data.operation || "",
          requestId,
        },
      };
      for (const [tid, t] of Object.entries(q.tickets || {}))
        if (["completed", "cancelled"].includes(t.status)) {
          q.outbox.history ??= {};
          q.outbox.history[tid] = { ...t, archivedAt: now };
          delete q.tickets[tid];
        }
      const recent = Object.entries(q.requests).sort(
        (a, b) => b[1].at - a[1].at,
      );
      for (const [k] of recent.slice(100)) delete q.requests[k];
      q.lastActivity = now;
      q.revision = (q.revision || 0) + 1;
      committed = q;
      return q;
    });
    const narrow = {
      ...ctx,
      ops: { ...ctx.ops, projects: { [pid]: ctx.ops.projects[pid] } },
    };
    await syncRuntime(narrow, { queues: { [pid]: committed } }, now);
    if (ctx.e !== "live")
      await ref(`${base(ctx.f)}/control/tests/${ctx.e}/lastActivity`).set(now);
    return output;
  } catch (error) {
    if (validateIssue && validationFailedInQueue) {
      const cleanup = {};
      if (createdRoute) cleanup[routePath] = null;
      if (createdOwnerProject) cleanup[ownerProjectPath] = null;
      if (Object.keys(cleanup).length) await ref("").update(cleanup);
    }
    throw error;
  } finally {
    if (acquired)
      await transaction(lease, (x) =>
        x?.token === leaseToken ? null : undefined,
      );
  }
}
async function checkAccessForResult(ctx, a, data) {
  if (
    ["issuePaper", "ticketAction", "scan", "call", "acknowledgeCarry"].includes(
      data.action,
    )
  )
    return staff(ctx, a, D.id(data.projectId));
  await participant(ctx, a);
  return { kind: "visitor", uid: signed(a).uid };
}
const publicContentVersion = (version) => `visible-${version}`;
function publicContent(content) {
  const projects = Object.fromEntries(
    Object.entries(content.projects).filter(([, project]) => project.visible),
  );
  const isPublic = ({ projectId }) => !projectId || Object.hasOwn(projects, projectId);
  return {
    ...content,
    projects,
    map: { ...content.map, pins: content.map.pins.filter(isPublic) },
    messages: content.messages.filter(isPublic),
  };
}
async function contentFor(ctx, knownPublicVersion) {
  const path =
    ctx.e === "live"
      ? `${base(ctx.f)}/published`
      : `${envPath(ctx.f, ctx.e)}/content`;
  if (knownPublicVersion !== undefined) {
    const version = (await get(`${path}/version`)) || 0;
    if (knownPublicVersion === publicContentVersion(version)) return { version };
  }
  const doc = (await get(path)) || { version: 0 };
  doc.content = D.normalizeContent(doc.content || {});
  return doc;
}
const handlers = {};
handlers.list = async (d, a) => {
  account(a);
  const schools = (await get("schools")) || {};
  const ids = Object.keys((await get(`userFestivals/${a.uid}`)) || {});
  const festivals = [];
  for (const f of ids) {
    const c = await get(`${base(f)}/control`);
    if (
      c &&
      Access.ownsFestival(c, a)
    )
      festivals.push({
        ...c.meta,
        id: f,
        role: c.members?.[a.uid]?.role || "schoolOwner",
        activeTest: Management.activeTests(c,Date.now()).map(([id,t])=>({id,name:t.name,expiresAt:t.expiresAt}))[0] || null,
      });
  }
  return {
    serviceAdmin: admin(a),
    canCreate: await creatorAllowed(a),
    operators: admin(a) ? Object.values((await get("operators")) || {}) : [],
    schools: Object.entries(schools)
      .filter(([, s]) => s.owner === a.uid)
      .map(([id, s]) => ({ ...s, id })),
    festivals,
  };
};
handlers.addOperator = async (d, a) => {
  account(a);
  if (!admin(a)) D.fail("運営者を登録できるのはOwnerだけです", "permission-denied");
  const email = Access.normalizeEmail(d.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) D.fail("メールアドレスを確認してください", "invalid-argument");
  if (email === Access.normalizeEmail(process.env.SERVICE_OWNER_EMAIL || "testOwner@example.com")) D.fail("Ownerは登録済みです");
  const operator = { email, active: true, registeredAt: Date.now(), registeredBy: a.uid };
  await ref(`operators/${Access.emailKey(email)}`).set(operator);
  return { operator };
};
handlers.removeOperator = async (d, a) => {
  account(a);
  if (!admin(a)) D.fail("運営者を変更できるのはOwnerだけです", "permission-denied");
  const key = Access.emailKey(d.email);
  await transaction(ref(`operators/${key}`), (operator) => {
    if (!operator) D.fail("運営者が見つかりません", "not-found");
    return { ...operator, active: false, revokedAt: Date.now(), revokedBy: a.uid };
  });
  return { ok: true };
};
handlers.createSchool = async (d, a) => {
  await requireCreator(a);
  const sid = slug(d.slug);
  const name = D.text(d.name, 100);
  if (!name) D.fail("学校名を入力してください");
  await rate(`school:${a.uid}`, 5, 86400000);
  await transaction(
    ref(`schools/${sid}`),
    (s) => {
      if (s) D.fail("この学校URL名は使用済みです", "already-exists");
      return {
        name,
        slug: sid,
        owner: a.uid,
        ownerEmail: a.token.email,
        approved: true,
        suspended: false,
        maxFestivals: 10,
        createdAt: Date.now(),
      };
    },
    undefined,
    false,
  );
  return { id: sid, approved: true };
};
handlers.approveSchool = async (d, a) => {
  account(a);
  if (!admin(a)) D.fail("サービス管理者の操作が必要です", "permission-denied");
  const sid = D.id(d.schoolId);
  await transaction(ref(`schools/${sid}`), (s) => {
    if (!s) D.fail("学校がありません");
    s.approved = d.approved === true;
    s.suspended = d.suspended === true;
    s.maxFestivals = D.integer(d.maxFestivals || 10, 1, 100, "文化祭上限");
    return s;
  });
  return { ok: true };
};
handlers.createFestival = async (d, a) => {
  await requireCreator(a);
  const sid = D.id(d.schoolId);
  const s = await get(`schools/${sid}`);
  if (!s || s.owner !== a.uid)
    D.fail("この学校に文化祭を作成できません", "permission-denied");
  if (!s.approved || s.suspended) D.fail("学校の承認が必要です");
  const year = D.text(d.year, 20);
  if (!/^\d{4}(-[a-z0-9-]{1,20})?$/.test(year))
    D.fail("年度は2027などの4桁、または2027-autumnの形式です");
  const f = `f_${D.token().slice(0, 16)}`;
  const name = D.text(d.name, 100);
  if (!name) D.fail("文化祭名を入力してください");
  const timezone = d.timezone || "Asia/Tokyo";
  try {
    new Intl.DateTimeFormat("ja", { timeZone: timezone });
  } catch {
    D.fail("タイムゾーンが不正です");
  }
  await transaction(ref(`schools/${sid}`), (s) => {
    s.festivals ??= {};
    if (Object.keys(s.festivals).length >= s.maxFestivals)
      D.fail("文化祭数の上限に達しています");
    s.festivals[f] = true;
    return s;
  });
  try {
    await transaction(
      ref(`routes/${sid}/${year}`),
      (x) => {
        if (x) D.fail("この学校・年度のURLは使用済みです", "already-exists");
        return f;
      },
      undefined,
      false,
    );
  } catch (err) {
    await ref(`schools/${sid}/festivals/${f}`).remove();
    throw err;
  }
  let content = D.blankContent(),
    ops = D.defaultOps();
  if (d.cloneFrom) {
    const from = await context({ festivalId: d.cloneFrom }, a, "manager");
    const draft = await get(`${base(from.f)}/draft`);
    content = draft?.content || content;
    ops = {
      ...from.c.ops,
      periods: [],
      receptionPeriods: [],
      receptionEnabled: false,
      emergency: false,
    };
    for (const p of Object.values(ops.projects || {})) p.receptionPeriods = [];
  }
  const meta = {
    id: f,
    schoolId: sid,
    schoolName: s.name,
    year,
    name,
    timezone,
    dates: D.list(d.dates).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)),
    publication: "draft",
    publishedOnce: false,
    createdAt: Date.now(),
    createdBy: a.uid,
    suspended: false,
  };
  const c = {
    version: 1,
    meta,
    ops,
    members: { [a.uid]: { email: a.token.email, role: "owner" } },
    tests: {},
  };
  await ref("").update({
    [`${base(f)}/control`]: c,
    [`${base(f)}/draft`]: { version: 1, content },
    [`userFestivals/${a.uid}/${f}`]: true,
    [`catalog/${f}`]: { schoolId: sid, year },
  });
  await syncIndex(f, c);
  return { id: f, url: `/f/${sid}/${year}` };
};
handlers.resolve = async (d) => {
  const f = await get(`routes/${slug(d.school)}/${D.id(d.year)}`);
  if (!f) D.fail("文化祭が見つかりません", "not-found");
  return { festivalId: f };
};
handlers.public = async (d, a) => {
  const ctx = await context(d, a);
  await participant(ctx, a);
  const e = D.effective(ctx.meta, ctx.ops, ctx.env, Date.now());
  const allowed =
    ctx.e !== "live" ||
    ["published", "archived"].includes(ctx.meta.publication);
  const meta = {
    id: ctx.f,
    schoolId: ctx.meta.schoolId,
    schoolName: ctx.meta.schoolName,
    name: ctx.meta.name,
    year: ctx.meta.year,
    timezone: ctx.meta.timezone,
    dates: ctx.meta.dates || [],
    publication: ctx.meta.publication,
  };
  if (!allowed || ctx.meta.suspended || (ctx.e !== "live" && !e.running))
    return { meta, effective: e, content: null, status: {}, version: 0 };
  const pub = await contentFor(ctx, d.version);
  const version = publicContentVersion(pub.version);
  const out = {
    meta,
    effective: e,
    version,
    ...(d.version === version ? {} : { content: publicContent(pub.content) }),
    status: e.running
      ? (await get(`${envPath(ctx.f, ctx.e)}/status`)) || {}
      : {},
    settings: {
      visitorButtons: ctx.ops.visitorButtons,
      qrEnabled: ctx.ops.qrEnabled,
      allowSearch: ctx.ops.allowSearch,
      maxActive: ctx.ops.maxActive,
      projects: Object.fromEntries(
        Object.entries(ctx.ops.projects || {}).map(([pid, p]) => [
          pid,
          {
            unit: p.unit,
            maxPeople: p.maxPeople,
            qrRequired: true,
            ...reception(ctx,p,e,Date.now()),
            acceptDigital: p.acceptDigital,
            receptionEnabled: p.receptionEnabled,
          },
        ]),
      ),
    },
  };
  return out;
};
handlers.monitor = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "manager");
  const out = {
    festivalId: ctx.f,
    env: ctx.e,
    version: ctx.c.version,
    meta: ctx.meta,
    ops: ctx.ops,
    role: ctx.role,
    owner: ctx.owner,
    effective: D.effective(ctx.meta, ctx.ops, ctx.env, Date.now()),
    status: (await get(`${envPath(ctx.f, ctx.e)}/status`)) || {},
    tests: Object.entries(ctx.c.tests || {}).map(([id, t]) => ({
      id,
      name: t.name,
      startedAt: t.startedAt,
      expiresAt: t.expiresAt,
      ended: t.ended || false,
      maxParticipants: t.maxParticipants,
      lastActivity: t.lastActivity,
      sourceVersion: t.sourceVersion,
      ops: t.ops,
      quick: t.quick === true,
    })),
    staffCodes: Object.fromEntries(
      Object.entries(ctx.c.staffCodes?.[ctx.e] || {}).map(([pid, v]) => [
        pid,
        { version: v.version, createdAt: v.createdAt },
      ]),
    ),
    members: ctx.owner ? ctx.c.members : {},
  };
  if (d.includeDraft !== false) {
    const scoped = ctx.e === "live" ? await get(`${base(ctx.f)}/draft`)
      : (await get(`${envPath(ctx.f,ctx.e)}/draft`)) || (await get(`${envPath(ctx.f,ctx.e)}/content`));
    out.draft = scoped || {version:0,content:D.blankContent()};
    out.draft.content = D.normalizeContent(out.draft.content || {});
  }
  out.activeTest = Management.activeTests(ctx.c,Date.now()).map(([id,t])=>({id,name:t.name,expiresAt:t.expiresAt}))[0] || null;
  if (ctx.e !== "live" && Management.activeTests(ctx.c,Date.now()).some(([id])=>id===ctx.e)) {
    const saved=(await get(`${base(ctx.f)}/testAccess/${ctx.e}`)) || (await get(`${base(ctx.f)}/quickTestAccess/${ctx.e}`)) || {};
    const access=Management.accessOf(ctx.c,ctx.e,saved);
    if(access.invite)out.quickAccess=access;
  }
  return out;
};
handlers.queueTimeline = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "manager");
  const pid = D.id(d.projectId);
  const config = ctx.ops.projects[pid];
  if (!config) D.fail("企画設定がありません", "not-found");
  const now = Date.now();
  const effective = D.effective(ctx.meta, ctx.ops, ctx.env, now);
  if (!effective.running)
    return {
      projectId: pid,
      effective,
      generatedAt: now,
      rows: [],
      totalRows: 0,
    };
  const queue =
    (await get(`${envPath(ctx.f, ctx.e)}/runtime/queues/${pid}`)) || {};
  const carry = !!(
    queue.periodStart &&
    queue.periodStart !== effective.periodStart &&
    D.Q.ticketsOf(queue).some((t) => D.Q.ACTIVE_STATUSES.has(t.status))
  );
  const data = buildTimeline(queue, config, now, { carry });
  // Page the read-only display; predict with the whole queue so later rows keep their real position.
  const limit = 100;
  const lastPage = Math.max(0, Math.ceil(data.rows.length / limit) - 1) * limit;
  const offset = Math.min(
    lastPage,
    Math.max(0, Math.floor(Number(d.offset) || 0)),
  );
  return {
    ...data,
    projectId: pid,
    effective,
    offset,
    limit,
    rows: data.rows.slice(offset, offset + limit),
  };
};
handlers.saveDraft = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "manager");
  const content = D.normalizeContent(d.content);
  if (Buffer.byteLength(JSON.stringify(content)) > 5 * 1024 * 1024)
    D.fail("下書きは5MiB以内です");
  const scopedDraft=ctx.e === "live" ? null : (await get(`${envPath(ctx.f,ctx.e)}/draft`)) || (await get(`${envPath(ctx.f,ctx.e)}/content`));
  let version;
  await transaction(
    ref(ctx.e === "live" ? `${base(ctx.f)}/draft` : `${envPath(ctx.f,ctx.e)}/draft`),
    (x) => {
      x ??= ctx.e === "live" ? null : scopedDraft;
      if ((x?.version || 0) !== d.version)
        D.fail(
          "下書きが更新されています。再読込みして変更を確認してください",
          "aborted",
        );
      version = (x?.version || 0) + 1;
      return { version, content, updatedAt: Date.now(), updatedBy: a.uid };
    },
    undefined,
    false,
  );
  await audit(ctx.f, a, "saveDraft", { version });
  return { version };
};
handlers.applyChanges = async (d,a) => {
  account(a);const ctx=await context(d,a,"manager");
  const auditKey=ref(`${base(ctx.f)}/audit`).push().key;
  let result,nextControl;
  await transaction(ref(base(ctx.f)),festival=>{
    if(!festival?.control || !Access.ownsFestival(festival.control,a))D.fail("管理する権限がありません","permission-denied");
    if(d.sourceEnv) {
      const source=Management.draftOf(festival,D.id(d.sourceEnv));
      if(source.version!==d.sourceVersion)D.fail("テストの変更が更新されています。再確認してください","aborted");
    }
    result=Management.applyChanges(festival,{...d,env:ctx.e},a.uid,Date.now());
    if(result.reused)return;
    festival.audit ??= {};festival.audit[auditKey]={at:Date.now(),actor:a.uid,action:"applyChanges",details:{env:ctx.e,version:result.version,content:true,ops:!!d.ops,meta:!!d.meta}};
    nextControl=festival.control;return festival;
  });
  if(nextControl)await syncIndex(ctx.f,nextControl);
  if(result.reused)return result;
  const fresh=await context(d,a,"manager");
  if(d.ops && D.effective(fresh.meta,fresh.ops,fresh.env,Date.now()).running)await handlers.recalculate(d,a);
  return result;
};
handlers.applyTestContent = async (d,a) => {
  account(a);const ctx=await context(d,a,"manager");
  if(ctx.e==='live')D.fail("テストを選んでください");
  const source=(await get(`${envPath(ctx.f,ctx.e)}/draft`)) || (await get(`${envPath(ctx.f,ctx.e)}/content`));
  const target=await get(`${base(ctx.f)}/draft`);
  if(!source || source.version!==d.sourceVersion)D.fail("テストの変更が更新されています。再確認してください","aborted");
  const ops=Management.promotionOps(ctx.c.ops,ctx.ops,source.content);
  return handlers.applyChanges({...d,env:'live',sourceEnv:ctx.e,content:source.content,ops,version:target?.version || 0},a);
};
handlers.importPreview = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "manager");
  const incoming = D.normalizeLegacy(d.bundle);
  const old = D.normalizeContent(
    ((await get(ctx.e === "live" ? `${base(ctx.f)}/draft` : `${envPath(ctx.f,ctx.e)}/draft`)) || (ctx.e !== "live" ? await get(`${envPath(ctx.f,ctx.e)}/content`) : null))?.content || {},
  );
  const content =
    d.mode === "merge"
      ? D.normalizeContent({
          ...old,
          ...incoming,
          projects: { ...old.projects, ...incoming.projects },
        })
      : incoming;
  const added = Object.keys(content.projects).filter((k) => !old.projects[k]);
  const removed = Object.keys(old.projects).filter((k) => !content.projects[k]);
  const changed = Object.keys(content.projects).filter(
    (k) =>
      old.projects[k] &&
      JSON.stringify(content.projects[k]) !== JSON.stringify(old.projects[k]),
  );
  return {
    content,
    diff: {
      added,
      removed,
      changed,
      mapChanged: JSON.stringify(content.map) !== JSON.stringify(old.map),
      timetableChanged:
        JSON.stringify(content.timetable) !== JSON.stringify(old.timetable),
    },
  };
};
handlers.publish = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "owner");
  const draft = await get(`${base(ctx.f)}/draft`);
  if (!draft || draft.version !== d.draftVersion)
    D.fail("下書きが更新されています。確認してから公開してください", "aborted");
  draft.content = D.normalizeContent(draft.content || {});
  for (const [pid, p] of Object.entries(draft.content.projects || {}))
    if (p.queueEnabled && !ctx.c.ops.projects?.[pid])
      D.fail(`${p.name}の受付方式・定員を先に設定してください`);
  const old = await get(`${base(ctx.f)}/published`);
  const rt = (await get(`${envPath(ctx.f, "live")}/runtime/queues`)) || {};
  for (const [pid, q] of Object.entries(rt))
    if (D.Q.ticketsOf(q).length && !draft.content.projects?.[pid])
      D.fail("有効券が残っている企画は公開版から削除できません");
  const updated = await saveControl(
    ctx,
    a,
    (c) => {
      c.meta.publication = "published";
      c.meta.publishedOnce = true;
    },
    d.version,
  );
  await transaction(ref(`${base(ctx.f)}/published`), (previous) => {
    if ((previous?.version || 0) > updated.version) return;
    return {
      version: updated.version,
      content: draft.content,
      publishedAt: Date.now(),
      sourceVersion: draft.version,
    };
  });
  await audit(ctx.f, a, "publish", { draftVersion: draft.version });
  return { ok: true };
};
handlers.publication = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "owner");
  if (!["draft", "paused", "archived"].includes(d.publication))
    D.fail("公開状態が不正です");
  await saveControl(
    ctx,
    a,
    (c) => {
      c.meta.publication = d.publication;
    },
    d.version,
  );
  await audit(ctx.f, a, "publication", {
    before: ctx.meta.publication,
    after: d.publication,
  });
  return { ok: true };
};
handlers.saveMeta = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "manager");
  const name = D.text(d.name, 100);
  if (!name) D.fail("文化祭名を入力してください");
  await saveControl(
    ctx,
    a,
    (c) => {
      c.meta.name = name;
      c.meta.dates = D.list(d.dates).filter((x) =>
        /^\d{4}-\d{2}-\d{2}$/.test(x),
      );
    },
    d.version,
  );
  await audit(ctx.f, a, "saveMeta", { name });
  return { ok: true };
};
handlers.saveOps = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "manager");
  const ops = D.normalizeOps(d.ops);
  const rt = (await get(`${envPath(ctx.f, ctx.e)}/runtime`)) || {};
  for (const [pid, q] of Object.entries(rt.queues || {})) {
    if (q.unitLocked && ops.projects?.[pid]?.unit !== q.unitLocked)
      D.fail(`${pid}は発行済みのため受付方式を変更・削除できません`);
  }

  await saveControl(
    ctx,
    a,
    (c) => {
      if (ctx.e === "live") c.ops = ops;
      else c.tests[ctx.e].ops = ops;
    },
    d.version,
  );
  await audit(ctx.f, a, "saveOps", {
    env: ctx.e,
    before: ctx.ops,
    after: ops,
    ...(D.text(d.reason) ? { reason: D.text(d.reason, 1000) } : {}),
  });
  const fresh = await context(d, a, "manager");
  await syncRuntime(fresh, rt);
  return { ok: true };
};
async function startManagedTest(d,a,quick) {
  account(a);
  const ctx=await context(d,a,"manager"),now=Date.now();
  if(ctx.e!=="live")D.fail("テスト中は新しいテストを開始できません","failed-precondition");
  const eid=`test_${D.token().slice(0,12)}`,invite=D.token(),seed=D.token();
  const hours=quick?8:D.num(d.hours || 2,.1,8,"テスト時間");
  let result,created=false,nextControl;
  await transaction(ref(base(ctx.f)),festival=>{
    const c=festival?.control;
    if(!c || !Access.ownsFestival(c,a))D.fail("この文化祭を管理する権限がありません","permission-denied");
    const active=Management.activeTests(c,Date.now())[0];
    if(active) {
      if(!quick)D.fail("実行中のテストを終了してから開始してください","failed-precondition");
      const saved=festival.testAccess?.[active[0]] || festival.quickTestAccess?.[active[0]] || {};
      result={...Management.accessOf(c,active[0],saved),env:active[0],expiresAt:active[1].expiresAt,reused:true};
      created=false;return;
    }
    if(!quick && D.within(c.ops.periods,now))D.fail("本番動作期間中は詳細テストを開始できません");
    const draft=festival.draft || {version:1,content:D.blankContent()};
    const preset=quick?QuickTest.preset(draft.content,c.ops):{content:D.normalizeContent(draft.content),ops:D.clone(c.ops)};
    if(!quick){Object.assign(preset.ops,{receptionEnabled:true,receptionPeriods:[],periods:[]});for(const p of Object.values(preset.ops.projects || {}))p.receptionPeriods=[];}
    const codes={},receptionSecrets={};
    c.tests ??= {};c.staffCodes ??= {};c.receptionSecrets ??= {};c.receptionPlain ??= {};
    c.staffCodes[eid]={};c.receptionSecrets[eid]={};c.receptionPlain[eid]={};
    for(const pid of Object.keys(preset.ops.projects)) {
      const code=D.hash(seed+':code:'+pid).slice(0,10).toUpperCase(),secret=D.hash(seed+':qr:'+pid);
      codes[pid]=code;receptionSecrets[pid]=secret;
      c.staffCodes[eid][pid]={hash:D.hash(code),code,version:D.hash(seed+':version:'+pid).slice(0,10),createdAt:now};
      c.receptionSecrets[eid][pid]=D.hash(secret);c.receptionPlain[eid][pid]=secret;
    }
    const expiresAt=now+hours*3600000;
    c.tests[eid]={name:quick?"ワンクリックテスト":D.text(d.name || "運営練習",80),quick,startedAt:now,expiresAt,idleMinutes:quick?0:D.integer(d.idleMinutes ?? 30,0,240,"無操作終了（分）"),lastActivity:now,maxParticipants:quick?500:D.integer(d.maxParticipants || 100,1,500,"参加上限"),inviteHash:D.hash(invite),ops:D.normalizeOps(preset.ops),sourceVersion:draft.version,ended:false};
    writeControl(c,a,()=>{});nextControl=c;
    festival.envs ??= {};festival.envs[eid]={content:{version:draft.version,content:preset.content},draft:{version:draft.version,content:preset.content}};
    const access={invite,codes,receptionSecrets};
    festival.testAccess ??= {};festival.testAccess[eid]=access;
    if(quick){festival.quickTestAccess ??= {};festival.quickTestAccess[eid]=access;}
    result={...access,env:eid,expiresAt,reused:false};created=true;
    return festival;
  });
  if(created){await syncIndex(ctx.f,nextControl);await audit(ctx.f,a,quick?"quickTest":"startTest",{env:eid});}
  return result;
}
handlers.startTest=(d,a)=>startManagedTest(d,a,false);
handlers.quickTest=(d,a)=>startManagedTest(d,a,true);
handlers.developmentShare = async (d, a) => {
  account(a);
  if (process.env.FUNCTIONS_EMULATOR !== "true") return null;
  if (d.festivalId) await context(d, a, "manager");
  else await requireCreator(a);
  return (await get("development/phone")) || null;
};
handlers.endTest = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "manager");
  if (ctx.e === "live") D.fail("テスト環境を選んでください");
  await saveControl(ctx, a, (c) => {
    c.tests[ctx.e].ended = true;
  });
  await audit(ctx.f, a, "endTest", { env: ctx.e });
  await ref(`${base(ctx.f)}/quickTestAccess/${ctx.e}`).remove();
  return { ok: true };
};
handlers.joinTest = async (d, a) => {
  signed(a);
  const ctx = await context(d, a);
  if (ctx.e === "live") D.fail("テストURLではありません");
  D.assertRunning(ctx.meta, ctx.ops, ctx.env, Date.now());
  if (D.hash(d.invite) !== ctx.env.inviteHash)
    D.fail("招待コードが無効です", "permission-denied");
  await transaction(ref(`${envPath(ctx.f, ctx.e)}/participants`), (ps) => {
    ps ??= {};
    if (!ps[a.uid] && Object.keys(ps).length >= ctx.env.maxParticipants)
      D.fail("参加人数の上限に達しています");
    ps[a.uid] = { joinedAt: Date.now() };
    return ps;
  });
  return { ok: true };
};
handlers.testStats = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "manager");
  return {
    participants: Object.keys(
      (await get(`${envPath(ctx.f, ctx.e)}/participants`)) || {},
    ).length,
    issuedCount: Object.values(
      (await get(`${envPath(ctx.f, ctx.e)}/usage`)) || {},
    ).reduce((n, p) => n + (p.issuedCount || 0), 0),
    sourceVersion: ctx.env.sourceVersion || 0,
    differentFromLive: JSON.stringify(ctx.ops) !== JSON.stringify(ctx.c.ops),
  };
};
handlers.applyTestOps = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "manager");
  if (ctx.e === "live") D.fail("テストを選んでください");
  const ops = {
    ...ctx.ops,
    periods: ctx.c.ops.periods || [],
    receptionPeriods: ctx.c.ops.receptionPeriods || [],
    receptionEnabled: ctx.c.ops.receptionEnabled,
  };
  return handlers.saveOps(
    { ...d, env: "live", ops, reason: d.reason || "テスト設定を本番へ適用" },
    a,
  );
};
async function credential(d,a,kind,rotate=false) {
  account(a);const ctx=await context(d,a,"manager"),pid=D.id(d.projectId),now=Date.now();
  if(!ctx.ops.projects[pid])D.fail("企画設定がありません");
  if(ctx.e!=="live")D.assertRunning(ctx.meta,ctx.ops,ctx.env,now);
  const saved=ctx.e==='live'?{}:(await get(`${base(ctx.f)}/testAccess/${ctx.e}`)) || (await get(`${base(ctx.f)}/quickTestAccess/${ctx.e}`)) || {};
  const candidate=D.token(),candidateVersion=D.token().slice(0,10);
  let result;
  await transaction(ref(`${base(ctx.f)}/control`),c=>{
    if(!Access.ownsFestival(c,a))D.fail("管理する権限がありません","permission-denied");
    const options={candidate:kind==='staff'?candidate.slice(0,10).toUpperCase():candidate,candidateVersion,existing:D.text(d.existing),fallback:kind==='staff'?saved.codes?.[pid]:saved.receptionSecrets?.[pid],rotate,confirmed:d.confirmReset===true,now};
    result=kind==='staff'?Management.staffCredential(c,ctx.e,pid,options):Management.receptionCredential(c,ctx.e,pid,options);
    return result.changed?c:undefined;
  });
  if(result.changed)await audit(ctx.f,a,rotate?"credentialReset":"credentialAvailable",{env:ctx.e,projectId:pid,kind,created:result.created || false});
  return result;
}
handlers.createCode=(d,a)=>credential(d,a,'staff');
handlers.rotateCode=(d,a)=>credential(d,a,'staff',true);
handlers.revokeCode = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "manager");
  const pid = D.id(d.projectId);
  await saveControl(ctx, a, (c) => {
    if (c.staffCodes?.[ctx.e]) delete c.staffCodes[ctx.e][pid];
  });
  await audit(ctx.f, a, "revokeCode", { env: ctx.e, projectId: pid });
  return { ok: true };
};
handlers.staffLogin = async (d, a) => {
  signed(a);
  const ctx = await context(d, a);
  const pid = D.id(d.projectId);
  await rate(`login:${ctx.f}:${ctx.e}:${a.uid}`, 10);
  const code = ctx.c.staffCodes?.[ctx.e]?.[pid];
  if (!code || code.hash !== D.hash(D.text(d.code)))
    D.fail("企画またはパスワードが違います", "permission-denied");
  if (ctx.e !== "live") {
    D.assertRunning(ctx.meta, ctx.ops, ctx.env, Date.now());
    await ref(`${envPath(ctx.f, ctx.e)}/participants/${a.uid}`).set({
      staff: true,
      joinedAt: Date.now(),
    });
  }
  await ref(`${envPath(ctx.f, ctx.e)}/staffSessions/${a.uid}`).set({
    projectId: pid,
    codeVersion: code.version,
    expiresAt: Math.min(
      Date.now() + 16 * 3600000,
      ctx.env.expiresAt || Infinity,
    ),
  });
  return { projectId: pid };
};
handlers.staffLogout = async (d, a) => {
  signed(a);
  const ctx = await context(d, a);
  await ref(`${envPath(ctx.f, ctx.e)}/staffSessions/${a.uid}`).remove();
  return { ok: true };
};
handlers.receptionQr=(d,a)=>credential(d,a,'reception');
handlers.rotateReceptionQr=(d,a)=>credential(d,a,'reception',true);
handlers.queue = async (d, a) => {
  const ctx = await context(d, a);
  const pid = D.id(d.projectId);
  await staff(ctx, a, pid);
  const e = D.effective(ctx.meta, ctx.ops, ctx.env, Date.now());
  if (!e.running)
    return {
      effective: e,
      tickets: [],
      status: {},
      permissions: ctx.ops.permissions,
    };
  const q = (await get(`${envPath(ctx.f, ctx.e)}/runtime/queues/${pid}`)) || {};
  const p = ctx.ops.projects[pid];
  if (!p) D.fail("企画がありません");
  return {
    effective: e,
    project: {...p,...reception(ctx,p,e,Date.now())},
    permissions: ctx.ops.permissions,
    status: D.summary(
      { queues: { [pid]: q } },
      { projects: { [pid]: p } },
      e,
      Date.now(),
    )[pid],
    tickets: D.Q.sortByQueueOrder(D.Q.ticketsOf(q)).map((t) =>
      D.ticketView(t, q, p, Date.now()),
    ),
  };
};
handlers.history = async (d, a) => {
  const ctx = await context(d, a);
  const pid = D.id(d.projectId);
  await staff(ctx, a, pid);
  let query = ref(`${envPath(ctx.f, ctx.e)}/history`)
    .orderByChild("projectId")
    .startAt(pid);
  query = d.before ? query.endBefore(pid, D.id(d.before)) : query.endAt(pid);
  const values = (await query.limitToLast(100).get()).val() || {};
  const rows = Object.values(values)
    .filter((t) => t.projectId === pid)
    .reverse();
  return {
    tickets: rows.map((t) => ({
      ...D.ticketView(t, {}, ctx.ops.projects[pid], Date.now()),
      entries: t.entries || [],
    })),
    before: Object.keys(values).sort()[0] || null,
  };
};
handlers.myTickets = async (d, a) => {
  signed(a);
  const ctx = await context(d, a);
  await participant(ctx, a);
  const now = Date.now(),
    e = D.effective(ctx.meta, ctx.ops, ctx.env, now);
  if (!e.running) return { tickets: [], effective: e };
  const path = envPath(ctx.f, ctx.e);
  const pids = (await get(`${path}/ownerProjects/${a.uid}`)) || {};
  const tickets = [];
  for (const pid of Object.keys(pids)) {
    const q = (await get(`${path}/runtime/queues/${pid}`)) || {};
    for (const t of D.Q.ticketsOf(q))
      if (t.owner === a.uid)
        tickets.push(D.ticketView(t, q, ctx.ops.projects[pid], now, true));
  }
  // Completed tickets remain accessible by their owner's locally retained IDs, without a full-history scan.
  for (const tid of D.list(d.knownIds).slice(0, 30)) {
    if (tickets.some((t) => t.id === tid)) continue;
    D.id(tid);
    const t = await get(`${path}/history/${tid}`);
    if (t?.owner === a.uid)
      tickets.push(
        D.ticketView(t, {}, ctx.ops.projects[t.projectId], now, true),
      );
  }
  return { tickets, effective: e };
};
handlers.ticketStatus = async (d, a) => {
  signed(a);
  const ctx = await context(d, a);
  await participant(ctx, a);
  const pid = D.id(d.projectId), tid = D.id(d.ticketId);
  const effective = D.effective(ctx.meta, ctx.ops, ctx.env, Date.now());
  if (!effective.running) return { ticket: null, effective };
  const path = envPath(ctx.f, ctx.e);
  const ticket = (await get(`${path}/runtime/queues/${pid}/tickets/${tid}`))
    || (await get(`${path}/runtime/queues/${pid}/outbox/history/${tid}`))
    || (await get(`${path}/history/${tid}`));
  if (!ticket || ticket.owner !== a.uid || ticket.projectId !== pid)
    D.fail("自分の整理券だけ確認できます", "permission-denied");
  return { effective, ticket: { id: ticket.id, status: ticket.status, enteredAtMs: ticket.enteredAtMs || null, completedAtMs: ticket.completedAtMs || null } };
};
handlers.ticketTimeline = async (d, a) => {
  signed(a);
  const ctx = await context(d, a);
  await participant(ctx, a);
  const pid = D.id(d.projectId), tid = D.id(d.ticketId);
  const config = ctx.ops.projects[pid];
  if (!config) D.fail("企画設定がありません", "not-found");
  const effective = D.effective(ctx.meta, ctx.ops, ctx.env, Date.now());
  return readVisitorTimeline({
    get, path: envPath(ctx.f, ctx.e), projectId: pid, ticketId: tid,
    uid: a.uid, config, effective,
  });
};
handlers.search = async (d, a) => {
  signed(a);
  const ctx = await context(d, a);
  await participant(ctx, a);
  if (!ctx.ops.allowSearch && !ctx.manager) D.fail("検索は停止しています");
  await rate(`search:${a.uid}`, 30);
  D.assertRunning(ctx.meta, ctx.ops, ctx.env, Date.now());
  const tid = D.id(d.ticketId),
    pid = D.id(d.projectId);
  const q = (await get(`${envPath(ctx.f, ctx.e)}/runtime/queues/${pid}`)) || {};
  const t =
    q.tickets?.[tid] || (await get(`${envPath(ctx.f, ctx.e)}/history/${tid}`));
  if (!t || t.projectId !== pid) D.fail("整理券がありません", "not-found");
  return { ticket: D.ticketView(t, q, ctx.ops.projects[pid], Date.now()) };
};
function reception(ctx,op,effective,now) {
  const open=!!(effective.reception && op.receptionEnabled &&
    (ctx.e!=="live" || !op.receptionPeriods?.length || D.within(op.receptionPeriods,now)));
  return {open,digitalOpen:open && !!op.acceptDigital,paperOpen:open && !!op.acceptPaper};
}
function assertIssuance(ctx, data, pid, op, effective, now) {
  const paper = data.action === "issuePaper";
  const gate=reception(ctx,op,effective,now);
  if (!gate.open) D.fail("現在は新規受付を停止しています");
  if (paper ? !gate.paperOpen : !gate.digitalOpen)
    D.fail("この券種は受け付けていません");
  if (
    !paper &&
    (typeof data.receptionSecret !== "string" || !data.receptionSecret ||
      ctx.c.receptionSecrets?.[ctx.e]?.[pid] !== D.hash(data.receptionSecret))
  )
    D.fail("企画の受付QRから開いてください");
  if (!paper && data.immediate)
    D.fail("入退場は係員にQRを提示するか、係員の操作で行ってください", "permission-denied");
  const people = data.people ?? 1;
  if (op.unit === "people") {
    if (Number(people) !== 1) D.fail("人数方式は1枚につき1人です");
  } else {
    D.integer(people, 1, op.maxPeople, "人数");
  }
}
async function mutateTicket(d, a) {
  signed(a);
  const ctx = await context(d, a);
  const actor = await checkAccessForResult(ctx, a, d);
  if (d.action === "ownAction" && d.operation !== "cancel")
    D.fail("入退場は係員にQRを提示するか、係員の操作で行ってください", "permission-denied");
  const pid = D.id(d.projectId);
  const op = ctx.ops.projects?.[pid];
  if (!op) D.fail("企画設定がありません");
  const paper = d.action === "issuePaper";
  const issuing = paper || d.action === "issueDigital";
  const path = envPath(ctx.f, ctx.e);
  let archive = null;
  const secret = D.token();
  if (d.ticketId) {
    D.id(d.ticketId);
    archive = await get(`${path}/history/${d.ticketId}`);
  }
  let scan = null;
  if (d.action === "scan") {
    if (!ctx.ops.qrEnabled) D.fail("QR入退場は無効です");
    if (typeof d.qr !== "string" || d.qr.length > 1000)
      D.fail("整理券QRが不正です");
    try {
      const value = d.qr.startsWith("FEST1:")
        ? d.qr.slice(6)
        : new URL(d.qr).hash.slice(1);
      scan = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    } catch {
      D.fail("このQRは整理券ではありません");
    }
    if (scan.f !== ctx.f || scan.e !== ctx.e || scan.p !== pid)
      D.fail("別の文化祭・環境・企画の整理券です");
    D.id(scan.t);
    archive = await get(`${path}/history/${scan.t}`);
    if (!["enter", "exit"].includes(d.direction))
      D.fail("入場用または退場用を選んでください");
  }
  const validateIssue = issuing ? async () => {
    const now = Date.now();
    const effective = D.assertRunning(ctx.meta, ctx.ops, ctx.env, now);
    assertIssuance(ctx, d, pid, op, effective, now);
    const { content } = await contentFor(ctx);
    const project = content.projects[pid];
    if (!project?.visible || !project.queueEnabled)
      D.fail("この企画は受付対象ではありません");
  } : undefined;
  return runtimeMutation(ctx, a, d, (rt, now) => {
    const e = D.assertRunning(ctx.meta, ctx.ops, ctx.env, now);
    const q = D.queue(rt, pid);
    if (q.unitLocked && q.unitLocked !== op.unit)
      D.fail("発行後に受付方式が変更されています。設定を確認してください");
    D.rollGuard(q, e, d.action === "acknowledgeCarry" && ctx.manager);
    if (d.action === "acknowledgeCarry") {
      if (!ctx.manager) D.fail("管理者の確認が必要です", "permission-denied");
      D.Q.fillAvailableCallSlots(q, op, now);
      return { ok: true };
    }
    if (issuing) {
      assertIssuance(ctx, d, pid, op, e, now);
      if (!paper) D.assertOwnerLimit(rt, a.uid, pid, ctx.ops.maxActive);
      const t = D.newTicket(
        rt,
        pid,
        op,
        paper ? "" : a.uid,
        paper ? "paper" : "digital",
        d.people,
        now,
        ctx.e,
        secret,
      );
      if (d.immediate)
        D.transition(rt, pid, t.id, "enter", ctx.ops, actor, now);
      D.Q.fillAvailableCallSlots(q, op, now);
      return { ticket: D.ticketView(t, q, op, now, !paper) };
    }
    if (d.action === "call") {
      if (d.ticketIds !== undefined) return D.callSelected(q, op, d.ticketIds, now);
      D.Q.fillAvailableCallSlots(q, op, now);
      return { calledIds: D.Q.ticketsWithStatus(q, "called").map((t) => t.id) };
    }
    const tid = scan ? scan.t : D.id(d.ticketId);
    let t = q.tickets?.[tid] || rt.outbox?.history?.[tid] || archive;
    if (!t || t.projectId !== pid) D.fail("整理券がありません", "not-found");
    if (scan && D.hash(scan.s) !== t.qrHash)
      D.fail("整理券QRの照合に失敗しました", "permission-denied");
    if (actor.kind === "visitor" && t.owner !== a.uid)
      D.fail("自分の整理券だけ操作できます", "permission-denied");
    q.tickets ??= {};
    q.tickets[tid] = D.clone(t);
    const operation = scan ? d.direction : d.operation;
    const result = D.transition(rt, pid, tid, operation, ctx.ops, actor, now, {
      people: d.people,
      explicitRestore: !scan && d.explicitRestore === true && t.status === "completed",
      requireCalled: !!scan || actor.kind === "visitor" || (d.action === "ticketAction" && !(d.explicitRestore === true && t.status === "completed")),
    });
    D.Q.fillAvailableCallSlots(q, op, now);
    return {
      ticket: D.ticketView(result.ticket, q, op, now, actor.kind === "visitor"),
      changed: result.changed,
    };
  }, validateIssue);
}
for (const name of [
  "issueDigital",
  "issuePaper",
  "ticketAction",
  "ownAction",
  "scan",
  "call",
  "acknowledgeCarry",
])
  handlers[name] = mutateTicket;
handlers.receipt = async (d, a) => {
  signed(a);
  const ctx = await context(d, a);
  await participant(ctx, a);
  const key = D.hash(`${a.uid}:${D.id(d.requestId)}`);
  const route = await get(`${envPath(ctx.f, ctx.e)}/requestRoutes/${key}`);
  const value =
    (await get(`${envPath(ctx.f, ctx.e)}/receipts/${key}`)) ||
    (route
      ? await get(
          `${envPath(ctx.f, ctx.e)}/runtime/queues/${route.projectId}/requests/${key}`,
        )
      : null);
  return { found: !!value, result: value?.result || null };
};
handlers.invite = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "owner");
  const email = D.text(d.email, 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    D.fail("メールアドレスが不正です");
  const role = ["monitor", "owner-transfer"].includes(d.role)
    ? d.role
    : "monitor";
  const secret = D.token(),
    key = D.hash(secret);
  await ref(`${base(ctx.f)}/invites/${key}`).set({
    email,
    role,
    expiresAt: Date.now() + 7 * 86400000,
    createdBy: a.uid,
  });
  await audit(ctx.f, a, "invite", { email, role });
  return { invite: secret };
};
handlers.acceptInvite = async (d, a) => {
  account(a);
  if (!process.env.FUNCTIONS_EMULATOR && !a.token.email_verified)
    D.fail("メールアドレスを確認してから招待を受けてください");
  const f = D.id(d.festivalId),
    key = D.hash(d.invite);
  const invitation = await get(`${base(f)}/invites/${key}`);
  if (
    !invitation ||
    invitation.expiresAt <= Date.now() ||
    invitation.email !== a.token.email.toLowerCase()
  )
    D.fail("招待が無効か、対象アカウントが違います", "permission-denied");
  await transaction(ref(`${base(f)}/control`), (c) => {
    if (!c) D.fail("文化祭がありません");
    if (invitation.role === "owner-transfer") {
      for (const m of Object.values(c.members || {}))
        if (m.role === "owner") m.role = "monitor";
    }
    c.members ??= {};
    c.members[a.uid] = {
      email: a.token.email,
      role: invitation.role === "owner-transfer" ? "owner" : "monitor",
    };
    c.version++;
    return c;
  });
  await ref("").update({
    [`userFestivals/${a.uid}/${f}`]: true,
    [`${base(f)}/invites/${key}`]: null,
  });
  await audit(f, a, "acceptInvite", { role: invitation.role });
  return { festivalId: f };
};
handlers.removeMember = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "owner");
  const uid = D.id(d.uid);
  await saveControl(ctx, a, (c) => {
    if (c.members?.[uid]?.role === "owner")
      D.fail("所有者を削除できません。先に所有権を移管してください");
    if (c.members) delete c.members[uid];
  });
  await ref(`userFestivals/${uid}/${ctx.f}`).remove();
  await audit(ctx.f, a, "removeMember", { uid });
  return { ok: true };
};
handlers.schoolTransfer = async (d, a) => {
  account(a);
  const sid = D.id(d.schoolId);
  const s = await get(`schools/${sid}`);
  if (!s || s.owner !== a.uid)
    D.fail("学校所有者の操作が必要です", "permission-denied");
  const secret = D.token();
  await ref(`schoolTransfers/${D.hash(secret)}`).set({
    schoolId: sid,
    email: D.text(d.email, 200).toLowerCase(),
    expiresAt: Date.now() + 7 * 86400000,
    owner: a.uid,
  });
  return { invite: secret };
};
handlers.acceptSchoolTransfer = async (d, a) => {
  account(a);
  if (!process.env.FUNCTIONS_EMULATOR && !a.token.email_verified)
    D.fail("メールアドレスの確認が必要です");
  const key = D.hash(d.invite),
    inv = await get(`schoolTransfers/${key}`);
  if (
    !inv ||
    inv.email !== a.token.email.toLowerCase() ||
    inv.expiresAt <= Date.now()
  )
    D.fail("引き継ぎ招待が無効です");
  await transaction(ref(`schools/${inv.schoolId}`), (s) => {
    if (s.owner !== inv.owner) D.fail("所有者が変更されています");
    s.owner = a.uid;
    s.ownerEmail = a.token.email;
    return s;
  });
  const s = await get(`schools/${inv.schoolId}`);
  for (const f of Object.keys(s.festivals || {}))
    await ref(`userFestivals/${a.uid}/${f}`).set(true);
  await ref(`schoolTransfers/${key}`).remove();
  return { ok: true };
};
handlers.audit = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "manager");
  let query = ref(`${base(ctx.f)}/audit`).orderByKey();
  if (d.before) query = query.endBefore(D.id(d.before));
  const rows = (await query.limitToLast(50).get()).val() || {};
  return {
    rows: Object.entries(rows)
      .map(([id, v]) => ({ id, ...v }))
      .reverse(),
    before: Object.keys(rows).sort()[0] || null,
  };
};
handlers.export = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "manager");
  const draft = (await get(ctx.e === "live" ? `${base(ctx.f)}/draft` : `${envPath(ctx.f,ctx.e)}/draft`)) || (ctx.e !== "live" ? await get(`${envPath(ctx.f,ctx.e)}/content`) : null);
  return {
    schemaVersion: 4,
    content: draft?.content || D.blankContent(),
    ops: ctx.ops,
    meta: {
      name: ctx.meta.name,
      dates: ctx.meta.dates,
      timezone: ctx.meta.timezone,
    },
    exportedAt: new Date().toISOString(),
  };
};
handlers.gasKey = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "owner");
  const key = D.token();
  await ref(`${base(ctx.f)}/gasKey`).set(D.hash(key));
  return { key };
};
handlers.renameUrl = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "owner");
  if (ctx.meta.publishedOnce) D.fail("公開済みのURLは固定です");
  const year = D.id(d.year);
  if (!/^\d{4}(-[a-z0-9-]{1,20})?$/.test(year)) D.fail("年度の形式が不正です");
  if (year === ctx.meta.year) return { ok: true };
  await transaction(ref(`routes/${ctx.meta.schoolId}/${year}`), (v) => {
    if (v) D.fail("URLは使用済みです", "already-exists");
    return ctx.f;
  });
  await saveControl(
    ctx,
    a,
    (c) => {
      if (c.meta.publishedOnce) D.fail("公開済みのURLは固定です");
      c.meta.year = year;
    },
    d.version,
  );
  await ref(`routes/${ctx.meta.schoolId}/${ctx.meta.year}`).remove();
  return { ok: true };
};
handlers.recalculate = async (d, a) => {
  account(a);
  const ctx = await context(d, a, "manager");
  const eff = D.assertRunning(ctx.meta, ctx.ops, ctx.env, Date.now());
  const rt = { queues: {} };
  for (const [pid, op] of Object.entries(ctx.ops.projects || {})) {
    await transaction(
      ref(`${envPath(ctx.f, ctx.e)}/runtime/queues/${pid}`),
      (q) => {
        q ??= { tickets: {} };
        if (!q.periodStart || q.periodStart === eff.periodStart) {
          D.Q.fillAvailableCallSlots(q, op, Date.now());
          q.revision = (q.revision || 0) + 1;
        }
        rt.queues[pid] = q;
        return q;
      },
    );
  }
  await syncRuntime(ctx, rt);
  return { ok: true };
};
async function dispatch(data, auth) {
  if (!data || typeof data.action !== "string" || !handlers[data.action])
    D.fail("API操作が不正です", "invalid-argument");
  if (Buffer.byteLength(JSON.stringify(data)) > 6 * 1024 * 1024)
    D.fail("送信データが大きすぎます", "invalid-argument");
  try {
    if (["invite", "acceptInvite", "schoolTransfer", "acceptSchoolTransfer"].includes(data.action))
      D.fail("運営者の登録はOwnerが行います。文化祭は作成者だけが管理できます", "permission-denied");
    return await handlers[data.action](data, auth);
  } catch (err) {
    if (err instanceof D.DomainError)
      throw new HttpsError(err.code, err.message);
    console.error(err);
    throw new HttpsError(
      "internal",
      "処理に失敗しました。操作IDで結果を照会してください",
    );
  }
}
exports.festivalApi = onCall(
  {
    region: "us-central1",
    memory: "512MiB",
    timeoutSeconds: 60,
    maxInstances: 20,
  },
  (req) => dispatch(req.data, req.auth),
);
exports.importFromGas = onRequest(
  { region: "us-central1", memory: "512MiB", timeoutSeconds: 60, cors: false },
  async (req, res) => {
    try {
      if (req.method !== "POST") return res.status(405).send("POST required");
      const f = D.id(req.body.festivalId);
      const expected = await get(`${base(f)}/gasKey`);
      if (!expected || D.hash(req.headers["x-festival-key"]) !== expected)
        return res.status(403).json({ error: "invalid key" });
      const content = D.normalizeLegacy(req.body.content);
      if (Buffer.byteLength(JSON.stringify(content)) > 5 * 1024 * 1024)
        D.fail("5MiBを超えています");
      let version;
      await transaction(ref(`${base(f)}/draft`), (x) => {
        if (x?.version !== req.body.version)
          D.fail("設定版が変更されています", "aborted");
        version = x.version + 1;
        return { version, content, updatedAt: Date.now(), updatedBy: "gas" };
      });
      await audit(f, { uid: "gas" }, "gasImport", { version });
      return res.json({ ok: true, version });
    } catch (e) {
      res.status(e.code === "aborted" ? 409 : 400).json({ error: e.message });
    }
  },
);
async function refreshActiveEnvironments() {
  const indexes = (await get("activity")) || {},
    now = Date.now();
  for (const [f, idx] of Object.entries(indexes)) {
    const envs = [];
    if (
      !idx.emergency &&
      !idx.suspended &&
      idx.publication === "published" &&
      D.within(idx.periods, now)
    )
      envs.push("live");
    for (const [e, t] of Object.entries(idx.tests || {}))
      if ((t.quick || !D.within(idx.periods, now)) && !t.ended && t.startedAt <= now && now < t.expiresAt) envs.push(e);
    for (const env of envs) {
      try {
        const ctx = await context({ festivalId: f, env }, null);
        if (!D.effective(ctx.meta, ctx.ops, ctx.env, now).running) continue;
        const rt = (await get(`${envPath(f, env)}/runtime`)) || {};
        await syncRuntime(ctx, rt, now);
      } catch (e) {
        console.error("refresh", f, env, e.message);
      }
    }
  }
}
exports.refreshActiveFestivals = onSchedule(
  {
    schedule: "every 1 minutes",
    region: "us-central1",
    timeZone: "Asia/Tokyo",
    timeoutSeconds: 120,
  },
  refreshActiveEnvironments,
);
// This endpoint has no production effect. The local launcher provides the timer
// that Cloud Scheduler would otherwise provide after a production deployment.
exports.localTick = onRequest(
  { region: "us-central1", timeoutSeconds: 120 },
  async (req, res) => {
    if (
      process.env.FUNCTIONS_EMULATOR !== "true" ||
      process.env.GCLOUD_PROJECT !== "demo-nisui-local"
    )
      return res.status(404).end();
    await refreshActiveEnvironments();
    res.json({ ok: true });
  },
);
exports.cleanupFestivalReceipts = onSchedule(
  { schedule: "every 24 hours", region: "us-central1", timeoutSeconds: 120 },
  async () => {
    const rates = (await get("rates")) || {},
      now = Date.now();
    const changes = {};
    for (const [k, v] of Object.entries(rates))
      if (v.until < now) changes[`rates/${k}`] = null;
    if (Object.keys(changes).length) await ref("").update(changes);
  },
);
