"use strict";
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const { api, anonymous, signIn } = require("./local-api.cjs");
const { seed } = require("./seed-demo.cjs");
async function run() {
  const { f, codes, auth } = await seed();
  const owner = (action, data = {}) =>
    api(auth.idToken, action, { festivalId: f, ...data });
  let m = await owner("monitor"),
    ops = structuredClone(m.ops);
  ops.projects.A.capacity = 2;
  await owner("saveOps", {
    version: m.version,
    ops,
    reason: "v4.1ローカル検証",
  });
  const issued = [];
  for (let i = 0; i < 7; i++)
    issued.push(
      (
        await owner("issuePaper", {
          projectId: "A",
          people: (i % 4) + 1,
          immediate: i === 0,
          requestId: randomUUID(),
        })
      ).ticket,
    );
  await owner("ticketAction", {
    projectId: "A",
    ticketId: issued[6].id,
    operation: "hold",
    requestId: randomUUID(),
  });
  for (let i = 0; i < 4; i++)
    await owner("issuePaper", {
      projectId: "B",
      people: 1,
      immediate: i === 0,
      requestId: randomUUID(),
    });
  // Backdate only emulator fixtures so screenshots show elapsed waiting/entry time.
  if (
    process.env.FUNCTIONS_EMULATOR === "true" &&
    process.env.GCLOUD_PROJECT === "demo-nisui-local"
  ) {
    const db = require("node:module")
      .createRequire(
        require.resolve("../functions/index.js"),
      )("firebase-admin/database")
      .getDatabase();
    const base = `v4/festivals/${f}/envs/live/runtime/queues/A`;
    const patch = {};
    issued.forEach((t, i) => {
      patch[`tickets/${t.id}/issuedAtMs`] = Date.now() - (12 - i) * 60000;
    });
    patch[`tickets/${issued[0].id}/enteredAtMs`] = Date.now() - 4 * 60000;
    patch.lastEntryAtMs = Date.now() - 4 * 60000;
    await db.ref(base).update(patch);
  }
  const chart = await owner("queueTimeline", { projectId: "A" });
  assert.equal(chart.totalRows, 7);
  assert.equal(chart.rows.filter((t) => t.status === "held").length, 1);
  assert(!JSON.stringify(chart).includes("qrSecret"));
  const anon = await anonymous(),
    other = await signIn("no-access@example.test", "NotAMonitor123!");
  await assert.rejects(
    () => api(anon.idToken, "queueTimeline", { festivalId: f, projectId: "A" }),
    /管理者/,
  );
  await assert.rejects(
    () =>
      api(other.idToken, "queueTimeline", { festivalId: f, projectId: "A" }),
    /権限/,
  );
  assert.equal(
    (await owner("queueTimeline", { projectId: "B" })).unit,
    "people",
  );
  console.log("PASS タイムチャートAPI・認可・人数方式・保留・秘密値除外");
  const { chromium } = require("playwright");
  const browser = await chromium.launch({
    executablePath: process.env.FESTIVAL_CHROMIUM || undefined,
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--use-gl=angle",
      "--use-angle=swiftshader",
    ],
  });
  const context = await browser.newContext({
      viewport: { width: 1440, height: 1100 },
    }),
    errors = [];
  context.on("page", (page) =>
    page.on("pageerror", (e) => errors.push(e.message)),
  );
  fs.mkdirSync("test-results", { recursive: true });
  try {
    const admin = await context.newPage();
    admin.setDefaultTimeout(15000);
    await admin.goto(`http://127.0.0.1:5000/admin.html?f=${f}`);
    await admin.locator("[name=projectId]").fill("A");
    await admin.locator("[name=code]").fill(codes.A);
    await admin
      .locator("form[data-form=staffLogin] button[type=submit]")
      .click();
    await admin.locator("form[data-form=paper] [name=people]").fill("4");
    await admin.locator("form[data-form=paper] button[type=submit]").click();
    await admin.locator("#paperReceipt.is-confirmed").waitFor();
    const first = (await admin.locator("#lastTicket").textContent()).trim();
    assert(first.startsWith("A-"));
    const font = await admin
      .locator("#lastTicket")
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    assert(font >= 64);
    await admin.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await admin.waitForTimeout(300);
    assert.equal(
      (await admin.locator("#lastTicket").textContent()).trim(),
      first,
    );
    await admin.reload();
    await admin.locator("#paperReceipt.is-restored").waitFor();
    assert.equal(
      (await admin.locator("#lastTicket").textContent()).trim(),
      first,
    );
    console.log("PASS 大きな発券番号・一覧更新後の保持・再読込みの前回表示");
    // Commit issuance, then lose its response and the first result lookup.
    let lostId;
    await admin.route("**/festivalApi", async (route) => {
      const request = route.request();
      let body;
      try {
        body = request.postDataJSON();
      } catch {}
      if (body?.data?.action === "issuePaper") {
        const response = await route.fetch();
        const json = await response.json();
        lostId = json.result.ticket.id;
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              status: "UNAVAILABLE",
              message: "simulated lost response",
            },
          }),
        });
      }
      if (body?.data?.action === "receipt")
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              status: "UNAVAILABLE",
              message: "simulated offline lookup",
            },
          }),
        });
      return route.continue();
    });
    await admin.locator("form[data-form=paper] button[type=submit]").click();
    await admin.locator("#paperReceipt.is-error").waitFor();
    assert(
      (await admin.locator("#paperReceiptLabel").textContent()).includes(
        "未確定",
      ),
    );
    assert.equal(await admin.locator("[data-act=copyLast]").isDisabled(), true);
    assert.equal(
      (await admin.locator("#lastTicket").textContent()).trim(),
      first,
    );
    await admin.unroute("**/festivalApi");
    await admin.locator("[data-act=pending]").first().click();
    await admin.locator("[data-act=retryPending]").click();
    await admin.locator("#paperReceipt.is-confirmed").waitFor();
    assert.equal(
      (await admin.locator("#lastTicket").textContent()).trim(),
      lostId,
    );
    assert.equal(
      (await owner("queueTimeline", { projectId: "A" })).totalRows,
      9,
    );
    await admin.screenshot({
      path: "test-results/admin-v4.1.png",
      fullPage: true,
    });
    console.log(
      "PASS 応答喪失時の前回番号混同防止・再送で同じ番号を復元（二重発券なし）",
    );
    const monitor = await context.newPage();
    monitor.setDefaultTimeout(15000);
    await monitor.goto(`http://127.0.0.1:5000/monitor.html?f=${f}`);
    await monitor.locator("[name=email]").fill("monitor@example.test");
    await monitor.locator("[name=password]").fill("FestivalDemo2026!");
    await monitor
      .getByRole("button", { name: "ログイン", exact: true })
      .click();
    await monitor.locator("[data-act=openTimeline][data-pid=A]").click();
    await monitor.locator(".queue-time-row").first().waitFor();
    assert.equal(await monitor.locator(".queue-time-row").count(), 8);
    await monitor.locator(".queue-time-row").first().click();
    await monitor.locator(".queue-detail").waitFor();
    await monitor.locator("[data-act=closeModal]").click();
    await monitor.locator('[name=timelineProject] .md-select-trigger').click();
    await monitor.locator('[name=timelineProject] [role=option][data-value="B"]').click();
    await monitor.waitForFunction(() =>
      document
        .querySelector(".queue-chart-card")
        ?.textContent.includes("人数方式"),
    );
    await monitor.locator('[name=timelineProject] .md-select-trigger').click();
    await monitor.locator('[name=timelineProject] [role=option][data-value="A"]').click();
    await monitor.waitForFunction(() =>
      document
        .querySelector(".queue-chart-card")
        ?.textContent.includes("お化け屋敷"),
    );
    await monitor.locator('[name=timelineRange] .md-select-trigger').click();
    await monitor.locator('[name=timelineRange] [role=option][data-value="30"]').click();
    await monitor.locator('[name=timelineRange] .md-select-trigger').click();
    await monitor.locator('[name=timelineRange] [role=option][data-value="60"]').click();
    await monitor.screenshot({
      path: "test-results/monitor-timeline-v4.1.png",
      fullPage: true,
    });
    await monitor.setViewportSize({ width: 390, height: 844 });
    assert.equal(
      await monitor.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
      true,
    );
    console.log(
      "PASS 企画別チャート・保留別表示・券詳細・企画切替・時間幅・モバイル横スクロール",
    );
    m = await owner("monitor");
    ops = structuredClone(m.ops);
    ops.emergency = true;
    await owner("saveOps", {
      version: m.version,
      ops,
      reason: "停止時チャート検証",
    });
    assert.deepEqual(
      (await owner("queueTimeline", { projectId: "A" })).rows,
      [],
    );
    await monitor.locator("[data-act=refreshTimeline]").click();
    await monitor.waitForFunction(() =>
      document.querySelector("#queueTimeline")?.textContent.includes("休止"),
    );
    console.log("PASS 休止時にチャートを非表示・待ち列を取得しない");
    assert.deepEqual(errors, []);
    console.log("v4.1 API・ブラウザ確認すべて成功 / pageerror 0");
  } finally {
    await browser.close();
  }
}
if (require.main === module)
  run().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = { run };
