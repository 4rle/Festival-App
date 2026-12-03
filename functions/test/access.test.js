"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../lib/access");
const auth = (uid, email, verified = true) => ({ uid, token: { email, email_verified: verified } });
test("Ownerは指定メールのみで、本番はメール確認も必要", () => {
  assert.equal(A.isOwner(auth("o", "testOwner@example.com")), true);
  assert.equal(A.isOwner(auth("o", "TESTOWNER@EXAMPLE.COM")), true);
  assert.equal(A.isOwner(auth("x", "other@example.com")), false);
  assert.equal(A.isOwner(auth("o", "testOwner@example.com", false)), false);
  assert.equal(A.isOwner(auth("o", "testOwner@example.com", false), undefined, true), true);
  assert.equal(A.isOwner({ uid: "o", token: {} }), false);
});
test("サービスOwnerも共同管理者も他人の文化祭の作成者権限を取得しない", () => {
  const c = { meta: { createdBy: "creator" }, members: { creator: { role: "owner" }, collaborator: { role: "monitor" }, intruder: { role: "owner" } } };
  assert.equal(A.ownsFestival(c, auth("creator", "creator@example.com")), true);
  for (const uid of ["serviceOwner", "collaborator", "intruder"]) assert.equal(A.ownsFestival(c, auth(uid, "testOwner@example.com")), false);
});
test("旧文化祭は所有者を作成者として扱い、メールの大文字小文字で登録が重複しない", () => {
  assert.equal(A.creatorUid({ members: { legacy: { role: "owner" } } }), "legacy");
  assert.equal(A.emailKey(" User@Example.com "), A.emailKey("user@example.com"));
});
