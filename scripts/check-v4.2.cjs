"use strict";
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const { api } = require("./local-api.cjs");
const { seed } = require("./seed-demo.cjs");
async function run() {
  const { f, codes, auth } = await seed(),
    owner = (action, data = {}) =>
      api(auth.idToken, action, { festivalId: f, ...data });
  let m = await owner("monitor"),
    ops = structuredClone(m.ops);
  ops.projects.A.capacity = 2;
  await owner("saveOps", {
    version: m.version,
    ops,
    reason: "白基調UIの表示確認",
  });
  const tickets = [];
  for (let i = 0; i < 5; i++)
    tickets.push(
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
    ticketId: tickets[4].id,
    operation: "hold",
    requestId: randomUUID(),
  });
  await owner("issuePaper", {
    projectId: "B",
    people: 1,
    immediate: true,
    requestId: randomUUID(),
  });
  if (
    process.env.FUNCTIONS_EMULATOR === "true" &&
    process.env.GCLOUD_PROJECT === "demo-nisui-local"
  ) {
    const db = require("node:module")
      .createRequire(
        require.resolve("../functions/index.js"),
      )("firebase-admin/database")
      .getDatabase();
    const patch = { lastEntryAtMs: Date.now() - 4 * 60000 };
    tickets.forEach(
      (t, i) =>
        (patch[`tickets/${t.id}/issuedAtMs`] = Date.now() - (12 - i) * 60000),
    );
    patch[`tickets/${tickets[0].id}/enteredAtMs`] = Date.now() - 4 * 60000;
    await db.ref(`v4/festivals/${f}/envs/live/runtime/queues/A`).update(patch);
  }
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
      viewport: { width: 1440, height: 1080 },
    }),
    errors = [],
    badResponses = [];
  context.on("page", (p) => {
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("response", (r) => {
      if (r.status() >= 400) badResponses.push(r.url() + ":" + r.status());
    });
  });
  fs.mkdirSync("test-results/v4.2", { recursive: true });
  const screenshot = async (page, name, fullPage = true) => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `test-results/v4.2/${name}.png`, fullPage });
  };
  const noOverflow = async (page, label) =>
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      label + " horizontal overflow",
    );
  try {
    const visitor = await context.newPage();
    visitor.setDefaultTimeout(15000);
    await visitor.goto(`http://127.0.0.1:5000/index.html?f=${f}`);
    await visitor.locator("[data-act=issue][data-pid=A]").waitFor();
    await screenshot(visitor, "index");
    await visitor.locator("[data-act=issue][data-pid=A]").click();
    await visitor.locator("form[data-form=issue] [name=people]").fill("3");
    await visitor.locator("form[data-form=issue] button[type=submit]").click();
    await visitor.locator("[data-act=ticketQr]").first().waitFor();
    await screenshot(visitor, "my-tickets");
    await visitor.locator("[data-act=ticketQr]").first().click();
    await visitor.locator("#ticketQR canvas").waitFor();
    await screenshot(visitor, "ticket-qr");
    await visitor.locator("[data-act=closeModal]").click();
    for (const [tab, name] of [
      ["map", "map"],
      ["schedule", "schedule"],
    ]) {
      await visitor.locator(`[data-tab=${tab}]`).click();
      await screenshot(visitor, name);
    }
    await visitor.locator("[data-tab=congestion]").click();
    await visitor.setViewportSize({ width: 390, height: 844 });
    await noOverflow(visitor, "index mobile");
    await screenshot(visitor, "index-mobile");
    console.log("PASS 来場者4タブ・発券・QR表示・スマートフォン幅");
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
    assert(
      await admin
        .locator("#lastTicket")
        .evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 64),
    );
    await screenshot(admin, "admin");
    await admin.locator("[data-tab=scanner]").click();
    await screenshot(admin, "admin-qr");
    await admin.locator("[data-tab=tickets]").click();
    await admin.setViewportSize({ width: 390, height: 844 });
    await noOverflow(admin, "admin mobile");
    await screenshot(admin, "admin-mobile");
    console.log("PASS Adminログイン・紙券番号・QR画面・スマートフォン幅");
    const monitor = await context.newPage();
    monitor.setDefaultTimeout(15000);
    await monitor.goto(`http://127.0.0.1:5000/monitor.html?f=${f}`);
    await monitor.locator("[name=email]").waitFor();
    await screenshot(monitor, "login");
    await monitor.locator("[name=email]").fill("monitor@example.test");
    await monitor.locator("[name=password]").fill("FestivalDemo2026!");
    await monitor
      .getByRole("button", { name: "ログイン", exact: true })
      .click();
    await monitor.getByRole("heading", { name: "概要・待ち時間" }).waitFor();
    await screenshot(monitor, "monitor");
    await monitor.locator("[data-act=openTimeline][data-pid=A]").click();
    await monitor.locator(".queue-time-row").first().waitFor();
    await screenshot(monitor, "monitor-timeline");
    await monitor.setViewportSize({ width: 390, height: 844 });
    await noOverflow(monitor, "timeline mobile");
    await screenshot(monitor, "monitor-mobile");
    await monitor.setViewportSize({ width: 1440, height: 1080 });
    for (const section of [
      "basic",
      "projects",
      "map",
      "schedule",
      "messages",
      "periods",
      "permissions",
      "tests",
      "access",
      "members",
      "data",
      "logs",
    ]) {
      await monitor.locator(`[data-section=${section}]`).click();
      await monitor.locator("#monitorBody").waitFor();
      await noOverflow(monitor, "monitor " + section);
    }
    await monitor.locator("[data-section=map]").click();
    await monitor.locator(".map-stage").waitFor();
    await monitor.locator(".map-stage").click({ position: { x: 300, y: 260 } });
    await monitor.locator("#pinForm [name=name]").fill("総合案内");
    await monitor.locator("#pinForm button[type=submit]").click();
    await monitor.locator("[data-act=saveDraft]").click();
    await monitor.waitForFunction(() =>
      document.querySelector("#draftState").textContent.includes("保存済み"),
    );
    await screenshot(monitor, "monitor-map");
    console.log(
      "PASS Monitor全メニュー・タイムチャート・地図編集・スマートフォン幅",
    );
    const tv = await context.newPage();
    await tv.setViewportSize({ width: 1600, height: 900 });
    await tv.goto(`http://127.0.0.1:5000/display.html?f=${f}`);
    await tv.locator(".tv-card").first().waitFor();
    await screenshot(tv, "display");
    await noOverflow(tv, "display");
    await tv.setViewportSize({ width: 390, height: 844 });
    await noOverflow(tv, "display mobile");
    assert.deepEqual(errors, []);
    assert.deepEqual(badResponses, []);
    console.log("PASS Display白基調・画面幅 / pageerror 0 / HTTPエラー 0");
    console.log("v4.2 UI検証成功");
  } finally {
    await browser.close();
  }
}
module.exports = { run };
