"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
async function run({ f, codes }) {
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
    viewport: { width: 1365, height: 950 },
  });
  const errors = [];
  context.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
  const p = await context.newPage();
  p.setDefaultTimeout(15000);
  fs.mkdirSync("test-results", { recursive: true });
  try {
    await p.goto(`http://127.0.0.1:5000/monitor.html?f=${f}`);
    await p.locator("[name=email]").fill("monitor@example.test");
    await p.locator("[name=password]").fill("FestivalDemo2026!");
    await p.getByRole("button", { name: "ログイン", exact: true }).click();
    await p.getByRole("heading", { name: "概要・待ち時間" }).waitFor();
    await p.screenshot({ path: "test-results/monitor.png", fullPage: true });
    console.log("BROWSER PASS monitorログイン・概要");
    await p.locator("[data-section=map]").click();
    await p.locator(".map-stage").waitFor();
    await p.locator(".map-stage").click({ position: { x: 300, y: 270 } });
    await p.locator("#pinForm [name=name]").fill("ブラウザで追加した案内");
    await p.locator("#pinForm button[type=submit]").click();
    await p.locator("[data-act=saveDraft]").click();
    await p.waitForFunction(() =>
      document.querySelector("#draftState").textContent.includes("保存済み"),
    );
    await p.screenshot({ path: "test-results/map-editor.png", fullPage: true });
    console.log("BROWSER PASS 地図クリック編集・下書き保存");
    await p.locator("[data-section=schedule]").click();
    await p.locator("[data-act=addEvent]").click();
    await p.locator("#eventForm [name=name]").fill("ブラウザ追加イベント");
    await p.locator("#eventForm [name=place]").fill("中庭");
    await p.locator("#eventForm button[type=submit]").click();
    await p.locator("[data-act=saveDraft]").click();
    await p.waitForFunction(() =>
      document.querySelector("#draftState").textContent.includes("保存済み"),
    );
    console.log("BROWSER PASS タイムスケジュール編集・保存");
    for (const section of [
      "projects",
      "messages",
      "periods",
      "permissions",
      "tests",
      "access",
      "members",
      "data",
      "basic",
    ]) {
      await p.locator(`[data-section=${section}]`).click();
      await p.locator("#monitorBody").waitFor();
      assert(!(await p.getByText("画面を開けませんでした").count()));
    }
    console.log("BROWSER PASS 管理メニュー全画面");
    await p.locator("[data-act=publish]").click();
    await p.locator("[data-act=confirmAction]").click();
    await p.waitForFunction(() =>
      document.querySelector("#toast").textContent.includes("公開しました"),
    );
    console.log("BROWSER PASS 公開操作");
    const v = await context.newPage();
    v.setDefaultTimeout(15000);
    await v.goto(`http://127.0.0.1:5000/index.html?f=${f}`);
    await v.locator("[data-act=issue][data-pid=A]").waitFor();
    await v.screenshot({
      path: "test-results/visitor-desktop.png",
      fullPage: true,
    });
    await v.locator("[data-act=issue][data-pid=A]").click();
    await v.locator("form[data-form=issue] [name=people]").fill("3");
    await v.locator("form[data-form=issue] button[type=submit]").click();
    await v.locator("[data-act=ticketQr]").waitFor();
    const ticketId = await v.locator(".ticket-id").first().textContent();
    await v.locator("[data-act=ticketQr]").first().click();
    await v.locator("#ticketQR canvas").waitFor();
    const dataUrl = await v
      .locator("#ticketQR canvas")
      .evaluate((c) => c.toDataURL());
    const { PNG } = require("pngjs");
    const img = PNG.sync.read(Buffer.from(dataUrl.split(",")[1], "base64"));
    const jsQR = require("jsqr");
    const qr = jsQR(
      new Uint8ClampedArray(img.data),
      img.width,
      img.height,
    ).data;
    assert(qr.startsWith("FEST1:"));
    await v.locator("[data-act=closeModal]").click();
    console.log("BROWSER PASS 来場者発券・個別QR描画とデコード");
    for (const tab of ["map", "schedule", "congestion", "tickets"]) {
      await v.locator(`[data-tab=${tab}]`).click();
    }
    await v.setViewportSize({ width: 390, height: 844 });
    await v.locator(".ticket-id").first().waitFor();
    await v.screenshot({
      path: "test-results/visitor-mobile.png",
      fullPage: true,
    });
    console.log("BROWSER PASS 来場者4タブ・モバイル");
    const a = await context.newPage();
    a.setDefaultTimeout(15000);
    await a.goto(`http://127.0.0.1:5000/admin.html?f=${f}`);
    await a.locator("[name=projectId]").fill("A");
    await a.locator("[name=code]").fill(codes.A);
    await a.locator("form[data-form=staffLogin] button[type=submit]").click();
    await a.locator("[data-tab=scanner]").waitFor();
    await a.locator("[data-tab=scanner]").click();
    await a.locator("[name=qr]").fill(qr);
    await a.locator("form[data-form=scanManual] button[type=submit]").click();
    await a.waitForFunction(() =>
      document.querySelector("#scanResult").textContent.includes("入場完了"),
    );
    console.log("BROWSER PASS QR入場");
    await a.waitForTimeout(2600);
    await a.locator("[data-tab=tickets]").click();
    await a.locator("form[data-form=paper] [name=people]").fill("4");
    await a.locator("[data-act=toggleHid]").click();
    await a.locator("form[data-form=paper] [name=people]").focus();
    await a.keyboard.press("F9");
    await a.keyboard.type(qr);
    await a.keyboard.press("Enter");
    await a.waitForFunction(() =>
      document
        .querySelector("#scanResult")
        .textContent.includes("二重処理なし"),
    );
    assert.equal(
      await a.locator("form[data-form=paper] [name=people]").inputValue(),
      "4",
    );
    console.log("BROWSER PASS 外付けリーダー相当入力が紙券入力欄に混入しない");
    await a.locator("[name=direction]").selectOption("exit");
    await a.keyboard.press("F9");
    await a.keyboard.type(qr);
    await a.keyboard.press("Enter");
    await a.waitForFunction(() =>
      document.querySelector("#scanResult").textContent.includes("退場完了"),
    );
    await a.screenshot({ path: "test-results/admin.png", fullPage: true });
    console.log("BROWSER PASS QR退場");
    const tv = await context.newPage();
    await tv.goto(`http://127.0.0.1:5000/display.html?f=${f}`);
    await tv.locator(".tv-card").first().waitFor();
    await tv.screenshot({ path: "test-results/display.png", fullPage: true });
    console.log("BROWSER PASS 掲示画面");
    assert.deepEqual(errors, []);
    console.log("ブラウザ検証11項目成功・pageerror 0件");
  } finally {
    await browser.close();
  }
}
module.exports = { run };
