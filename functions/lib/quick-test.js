"use strict";
const D = require("./domain");
function preset(content, currentOps) {
  content = D.normalizeContent(D.clone(content || D.blankContent()));
  if (!Object.values(content.projects).some((p) => p.visible && p.queueEnabled)) {
    const id = Object.keys(content.projects).length ? "QR_DEMO" : "A";
    content.projects[id] = { id, name: "QR受付テスト", category: "体験", room: "テスト受付", floor: "", description: "整理券の発行からQRでの入退場まで試せます。", imageUrl: "", visible: true, queueEnabled: true, order: -1 };
  }
  const ops = D.clone(currentOps || D.defaultOps());
  Object.assign(ops, { periods: [], receptionPeriods: [], receptionEnabled: true, emergency: false, visitorButtons: false, qrEnabled: true, allowSearch: true, maxActive: 20 });
  ops.permissions = { holdBeforeCall: true, enterBeforeCall: true, overCapacity: true, restoreCompleted: true };
  ops.projects = {};
  for (const [id, p] of Object.entries(content.projects)) {
    if (!p.queueEnabled) continue;
    ops.projects[id] = D.normalizeProjectOps({ ...currentOps?.projects?.[id], receptionEnabled: true, acceptDigital: true, acceptPaper: true, qrRequired: true, receptionPeriods: [] });
  }
  return { content, ops: D.normalizeOps(ops) };
}
module.exports = { preset };
