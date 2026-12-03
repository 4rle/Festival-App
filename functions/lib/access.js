"use strict";
const crypto = require("node:crypto");
const normalizeEmail = (value) => String(value || "").trim().toLowerCase();
const emailKey = (email) => crypto.createHash("sha256").update(normalizeEmail(email)).digest("hex");
const verified = (auth, emulator = false) => !!auth?.uid && !!auth.token?.email && (emulator || auth.token.email_verified === true);
const isOwner = (auth, email = "testOwner@example.com", emulator = false) => verified(auth, emulator) && normalizeEmail(auth.token.email) === normalizeEmail(email);
function creatorUid(control) {
  return control?.meta?.createdBy || Object.entries(control?.members || {}).find(([, member]) => member.role === "owner")?.[0] || "";
}
const ownsFestival = (control, auth) => !!auth?.uid && creatorUid(control) === auth.uid;
module.exports = { normalizeEmail, emailKey, verified, isOwner, creatorUid, ownsFestival };
