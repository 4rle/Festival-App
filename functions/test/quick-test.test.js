"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Q = require("../lib/quick-test");
const D = require("../lib/domain");
test("ワンクリックで未設定の文化祭にもQR受付の練習企画ができる", () => {
  const { content, ops } = Q.preset(D.blankContent(), D.defaultOps());
  assert.equal(content.projects.A.queueEnabled, true);
  assert.equal(ops.qrEnabled, true);
  assert.equal(ops.receptionEnabled, true);
  assert.equal(ops.visitorButtons, false);
  assert.equal(ops.projects.A.acceptPaper, true);
  assert.equal(ops.projects.A.acceptDigital, true);
  assert.equal(ops.projects.A.qrRequired, true);
  assert.ok(Object.values(ops.permissions).every(Boolean));
});

test("スマホ発券の受付QRは設定から無効化できない", () => {
  assert.equal(D.normalizeProjectOps({qrRequired:false}).qrRequired, true);
});
test("テスト用の全機能設定で本番の企画や期間を書き換えない", () => {
  const content = D.blankContent();
  content.projects.B = { name: "展示", visible: true, queueEnabled: false };
  const ops = D.defaultOps();
  const before = JSON.stringify({ content, ops });
  const testData = Q.preset(content, ops);
  assert.equal(JSON.stringify({ content, ops }), before);
  assert.ok(Object.values(testData.content.projects).some((p) => p.visible && p.queueEnabled));
});
test("ワンクリックテストは本番期間中にも独立稼働し、期限で停止する", () => {
  const now = Date.now();
  const { ops } = Q.preset({}, D.defaultOps());
  const meta = { publication: "draft", livePeriods: [{ start: new Date(now - 1000).toISOString(), end: new Date(now + 60000).toISOString() }] };
  const env = { id: "test_demo", quick: true, startedAt: now - 1, expiresAt: now + 1000, idleMinutes: 0 };
  assert.equal(D.effective(meta, ops, env, now).reception, true);
  assert.equal(D.effective(meta, ops, { ...env, quick: false }, now).running, false);
  assert.equal(D.effective(meta, ops, env, now + 1000).running, false);
  assert.equal(D.effective(meta, ops, { ...env, ended: true }, now).running, false);
});
