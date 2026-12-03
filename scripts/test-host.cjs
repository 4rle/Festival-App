// Test harness for environments where Firebase CLI's Unix IPC sockets are unavailable.
// Uses the real Firebase onCall HTTP handler and its authentication verification over TCP.
// Auth, Database and Hosting still run in the official Firebase Emulator Suite.
"use strict";
process.env.GCLOUD_PROJECT = "demo-nisui-local";
process.env.FIREBASE_CONFIG = JSON.stringify({
  projectId: "demo-nisui-local",
  databaseURL: "https://demo-nisui-local-default-rtdb.firebaseio.com",
});
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.FIREBASE_DATABASE_EMULATOR_HOST = "127.0.0.1:9000";
process.env.FUNCTIONS_EMULATOR = "true";
process.env.SERVICE_ADMIN_EMAILS = "monitor@example.test";
const express = require("../functions/node_modules/express");
const functions = require("../functions/index");
const app = express();
app.use(express.json({ limit: "7mb" }));
app.all("/demo-nisui-local/us-central1/festivalApi", functions.festivalApi);
app.all("/demo-nisui-local/us-central1/localTick", functions.localTick);
const server = app.listen(5001, "127.0.0.1", async () => {
  try {
    if (process.env.FESTIVAL_CHECK_V42 === "1") {
      await require("./check-v4.2.cjs").run();
    } else if (process.env.FESTIVAL_CHECK_V41 === "1") {
      await require("./check-v4.1.cjs").run();
    } else if (process.env.FESTIVAL_BROWSER_ONLY === "1") {
      const seeded = await require("./seed-demo.cjs").seed();
      await require("./browser-check.cjs").run(seeded);
    } else await require("./integration.cjs").run();
    server.close();
    process.exit(0);
  } catch (e) {
    console.error(e);
    server.close();
    process.exit(1);
  }
});
