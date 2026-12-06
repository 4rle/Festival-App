const { spawn, spawnSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const java = spawnSync("java", ["-version"], { encoding: "utf8" });
const ver = (java.stderr || java.stdout || "").match(/version\s+"(\d+)/);
if (java.error || !ver || Number(ver[1]) < 21) {
  console.error(
    "Java 21以上が必要です。java -versionで確認し、導入後にVS Codeを開き直してください。",
  );
  process.exit(1);
}
if (!existsSync(path.join(root, "public/app.js"))) {
  require("./build.cjs");
}
const args = [
  require.resolve("firebase-tools/lib/bin/firebase.js"),
  "emulators:start",
  "--project",
  "demo-nisui-local",
  "--config",
  require("./emulator-config.cjs")(root, "demo-nisui-local"),
  "--only",
  "auth,database,functions,hosting",
  "--export-on-exit=./emulator-data",
];
if (existsSync(path.join(root, "emulator-data/firebase-export-metadata.json")))
  args.push("--import=./emulator-data");
console.log("ローカル専用 demo-nisui-local / 本番へはデプロイしません");
const child = spawn(process.execPath, args, { cwd: root, stdio: "inherit" });
process.on("SIGINT", () => {});
const timer = setInterval(() => {
  fetch("http://127.0.0.1:5001/demo-nisui-local/us-central1/localTick", {
    method: "POST",
    signal: AbortSignal.timeout(10000),
  }).catch(() => {});
}, 30000);
child.on("exit", (code) => {
  clearInterval(timer);
  process.exitCode = code || 0;
});
