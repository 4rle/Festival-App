"use strict";
const fs = require("node:fs");
const path = require("node:path");

// The demo Functions runtime and CLI rules loader may choose different
// namespaces. Keep existing exports usable and protect both local names.
module.exports = function emulatorConfig(root, project) {
  if (!/^demo-[a-z0-9-]+$/.test(project)) throw Error("ローカル専用です");
  const config = JSON.parse(fs.readFileSync(path.join(root, "firebase.json"), "utf8"));
  const rules = config.database?.rules;
  if (!rules || !fs.existsSync(path.join(root, rules))) throw Error("DBルールを確認してください");
  config.database = [project, project + "-default-rtdb"].map(instance => ({ instance, rules }));
  const file = path.join(root, ".firebase-local.generated.json");
  fs.writeFileSync(file, JSON.stringify(config, null, 2));
  return file;
};
