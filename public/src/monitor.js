import {projectList} from './monitor-projects.js';
import {defaults,tags,setTags} from './project-batch.mjs';
import {fileDrop,bindFileDrops} from './file-drop.js';
import {workbookImportPanel,openWorkbookImport} from './festival-import-ui.js';
import {applySettings,approveChanges,observeMonitorControls} from './monitor-controls.js';
import { mapImportPanel, bindMapImport } from './map-import-ui.js';
import { renderTicketDesignEditor } from './ticket-design.js';
import {
  S,
  $,
  $$,
  esc,
  clone,
  list,
  uid,
  btn,
  input,
  area,
  select,
  check,
  empty,
  unit,
  time,
  topbar,
  effectiveNotice,
  modal,
  closeModal,
  confirmAction,
  formData,
  api,
  mutate,
  toast,
  poll,
  params,
  link,
  appUrl,
  qrCanvas,
  download,
  loginScreen,
  local,
} from "./client.js";
import {
  renderMap,
  renderTimetable,
  eventForm,
  resizeImage,
} from "./widgets.js";
import { renderQueueTimeline, refreshQueueTimeline } from "./queue-timeline.js";
const menu = [
  ["overview", "概要・待ち時間"],
  ["timeline", "待ち行列タイムチャート"],
  ["basic", "文化祭・表示設定"],
  ["projects", "企画・受付方式"],
  ["ticketDesign", "整理券デザイン"],
  ["map", "マップ編集"],
  ["schedule", "タイムスケジュール"],
  ["messages", "お知らせ"],
  ["periods", "動作期間・受付"],
  ["permissions", "係員・入退場権限"],
  ["tests", "テスト・QR練習"],
  ["access", "係員パスワード・QR"],
  ["data", "取込み・書出し"],
  ["logs", "操作履歴"],
];
const projectOptions = () =>
  Object.entries(S.draft.projects || {}).map(([id, p]) => [
    id,
    `${id} · ${p.name}`,
  ]);
const dirty = () => {
  S.dirty = true;
  if ($("#draftState")) $("#draftState").textContent = "未反映の変更があります";
};
async function applyEdit(change,options={}) {
  const previous=S.draft,wasDirty=S.dirty;
  S.draft=clone(previous);change();
  try {if(await saveDraft(options))return true;}
  catch(error){S.draft=previous;S.dirty=wasDirty;throw error;}
  S.draft=previous;S.dirty=wasDirty;return false;
}
async function saveDraft(options={}) {
  if(!await applySettings(options))return false;
  await reload();
  toast(S.env==='live'?'本番の画面に反映しました':'テストの画面に反映しました');
  return true;
}
async function reload() {
  S.monitor = await api("monitor");
  S.draft = clone(S.monitor.draft.content);
  S.dirty = false;
  draw();
}
async function applyInline() {
  dirty();
  try{return await saveDraft();}catch(error){toast(error.message,true);return false;}
}
async function saveOps(ops) {
  const old=S.monitor.ops;
  const labels={emergency:'緊急停止',receptionEnabled:'新規受付',allowSearch:'番号検索',qrEnabled:'係員QR',maxActive:'有効券の上限',holdBeforeCall:'呼び出し前の保留',enterBeforeCall:'即時入場',overCapacity:'定員超過の入場',restoreCompleted:'退場済みからの復帰'};
  const prev={...old,...old.permissions},next={...ops,...ops.permissions};
  const value=v=>typeof v==='boolean'?(v?'オン':'オフ'):String(v??'未設定');
  const changes=Object.keys(labels).filter(k=>prev[k]!==next[k]).map(k=>labels[k]+'　'+value(prev[k])+' → '+value(next[k]));
  for(const [k,label] of [['periods','動作期間'],['receptionPeriods','新規受付時間']]){
    if(JSON.stringify(old[k])!==JSON.stringify(ops[k]))changes.push(label+'　'+(list(ops[k]).map(p=>time(p.start)+' ～ '+time(p.end)).join('、')||(k==='periods'?'期間なし・停止':'動作期間に従う')));
  }
  let action='反映する';
  if(old.emergency!==ops.emergency){
    action=ops.emergency?'緊急停止する':'緊急停止を解除する';
    const count=Object.values(S.monitor.status||{}).reduce((n,s)=>n+['waiting','called','inside','held'].reduce((a,k)=>a+(Number(s[k])||0),0),0);
    changes.unshift(ops.emergency?'全企画の発券と、発行済みの券の入退場を停止します。直近の集計で対象は '+count+' 件です。':'期間と各企画の設定に従って処理を再開します。');
  }else if(old.receptionEnabled&&!ops.receptionEnabled)changes.unshift('新規発券を停止します。動作期間内で緊急停止していなければ既存券の入退場は続けられます。');
  return saveDraft({ops,title:'運用設定を反映',summary:changes.join('\n')||'設定を確認しました。',action});
}
export async function monitorPage() {
  observeMonitorControls();
  if (!S.auth.currentUser || S.auth.currentUser.isAnonymous) {
    await loginScreen(monitorPage);
    return;
  }
  bindFileDrops();
  S.handlers.home = () => {
    if (S.dirty && !confirm("未反映の変更を破棄して文化祭一覧に戻りますか？"))
      return;
    location.href = appUrl("/monitor.html");
  };
  S.handlers.monitorSection = (b) => {
    if (S.dirty && !confirm("未反映の変更を破棄して移動しますか？")) return;
    S.dirty = false;
    S.draft = clone(S.monitor.draft.content);
    S.section = b.dataset.section;
    draw();
  };
  S.handlers.openTimeline = (b) => {
    S.timelineProject = b.dataset.pid;
    S.timelineOffset = 0;
    S.section = "timeline";
    draw();
  };
  S.handlers.saveDraft = () => saveDraft();
  S.handlers.openWorkbookImport = () => openWorkbookImport(async result=>{
    const previous=S.draft;S.draft=result.content;
    try {if(await saveDraft({ops:result.ops,meta:result.meta,title:'取り込み内容を反映',summary:`企画 ${result.counts.projects}件、ピン ${result.counts.pins}件、予定 ${result.counts.events}件、受付条件 ${result.counts.queueProjects}件を反映します。受付QRと係員パスワードは維持します。`}))return true;}
    catch(error){S.draft=previous;throw error;}
    S.draft=previous;return false;
  });
  S.handlers.reload = async () => {
    if (S.dirty && !confirm("未反映の変更を破棄して再読込みしますか？")) return;
    await reload();
  };
  S.handlers.publish = () => saveDraft({resume:true,title:'案内と受付を再開',summary:'案内を反映し、休止中の本番運用を再開します。設定した動作期間・受付時間に従います。'});
  S.handlers.applyTestContent = async()=>{
    if(!await approveChanges('テストの案内を本番に反映','整理券デザイン・企画の案内・マップ・予定を本番に反映します。本番の受付条件、動作期間、整理券、掲示済みQRは維持します。新規企画は受付OFFで追加します。',{live:true}))return;
    await api('applyTestContent',{sourceVersion:S.monitor.draft.version,controlVersion:S.monitor.version,requestId:uid(),confirmed:true});
    toast('テストの案内を本番に反映しました');await reload();
  };
  S.handlers.publication = (b) =>
    confirmAction(
      "公開状態を変更",
      `${b.dataset.state === "archived" ? "終了アーカイブ" : "非公開・休止"}にします。通常の受付操作は停止します。`,
      async () => {
        await api("publication", {
          publication: b.dataset.state,
          version: S.monitor.version,
        });
        await reload();
      },
    );
  S.handlers.recalculate = async () => {
    await api("recalculate");
    await refreshOverview();
    toast("再計算しました");
  };
  S.handlers.acknowledgeCarry = async (b) => {
    confirmAction(
      "残券を確認して再開",
      `${b.dataset.pid} の前の期間の残券を引き継ぎ、今回の待ち列として再開します。`,
      async () => {
        await mutate("acknowledgeCarry", { projectId: b.dataset.pid });
        await refreshOverview();
      },
    );
  };
  S.handlers.projectEdit = (b) => projectEditor(b.dataset.pid || "");
  S.handlers.projectDelete = async b => {
    const ops=clone(S.monitor.ops);setTags(ops,b.dataset.pid,[]);
    await applyEdit(()=>{delete S.draft.projects[b.dataset.pid];},{ops,title:'企画を削除',summary:'案内からこの企画を削除します。有効な整理券がある場合は削除できません。'});
  };
  S.handlers.addFloor = () => floorEditor();
  S.handlers.editFloor = (b) => floorEditor(b.dataset.id);
  S.handlers.deleteFloor = async b => {
    await applyEdit(()=>{S.draft.map.floors=list(S.draft.map.floors).filter(f=>f.id!==b.dataset.id);S.draft.map.pins=list(S.draft.map.pins).filter(p=>p.floorId!==b.dataset.id);},{title:'地図を削除',summary:'この地図と、地図上のピンを削除します。'});
  };
  S.handlers.addEvent = () => {
    modal(
      "予定を追加",
      eventForm({ date: list(S.monitor.meta.dates)[0] || "" }),
    );
    $("#eventForm").onsubmit = async (e) => {
      e.preventDefault();
      const d = formData(e.target);
      if (d.end <= d.start) {
        toast("終了は開始より後にしてください", true);
        return;
      }
      if(await applyEdit(()=>{S.draft.timetable=list(S.draft.timetable);S.draft.timetable.push({id:"event-"+uid().slice(0,8),...d});},{title:"予定を反映"}))closeModal();
    };
  };
  S.handlers.messageEdit = (b) => messageEditor(b.dataset.id);
  S.handlers.messageDelete = async b => {
    await applyEdit(()=>{S.draft.messages=list(S.draft.messages).filter(m=>m.id!==b.dataset.id);},{title:'お知らせを削除'});
  };
  S.section = menu.some(([key]) => key === params.get("section")) ? params.get("section") : S.section;
  S.handlers.quickTest = async (button) => {
    if (S.quickStarting || (S.monitor && S.env!=="live")) return;
    if(S.dirty && !confirm("未反映の変更を破棄してテストを開きますか？"))return;
    S.quickStarting = true;
    button.disabled = true;
    button.textContent = "テストを準備しています…";
    try {
      const festivalId = button.dataset.fid || S.festivalId;
      const result = await api("quickTest", { festivalId, env: "live" });
      location.href = appUrl("/monitor.html?f=" + encodeURIComponent(festivalId) + "&env=" + encodeURIComponent(result.env) + "&section=tests");
    } finally { S.quickStarting = false; button.disabled = false; }
  };
  S.handlers.quickQr = async (button) => {
    const pid = button.dataset.pid;
    const access = S.monitor.quickAccess;
    if(pid){const r=await credential(button.dataset.kind==="staff"?"staff":"reception",pid);if(!r)return;access.codes[pid]=r.code||access.codes[pid];access.receptionSecrets[pid]=r.secret||access.receptionSecrets[pid];}
    const more = { env: S.env, invite: access.invite };
    if (pid) { more.project = pid; more.qr = access.receptionSecrets[pid]; }
    if (button.dataset.kind === "staff") more.testCode = access.codes[pid];
    await showLink(button.dataset.kind === "staff" ? "係員画面のテストQR" : "来場者画面のテストQR", link(button.dataset.kind === "staff" ? "admin" : "index", more));
  };
  S.handlers.startTest = startTestDialog;
  S.handlers.endTest = (b) =>
    confirmAction(
      "テストを終了する",
      "このテストの券・QR・係員セッションは以後の操作に使えなくなります。新しいテストは別データで開始します。",
      async () => {
        await api("endTest", { env: b.dataset.env });
        location.href=appUrl("/monitor.html?f="+encodeURIComponent(S.festivalId));
      },
    );
  S.handlers.testStats = async (b) => {
    const r = await api("testStats", { env: b.dataset.env });
    modal(
      "テストの利用状況",
      `<p>参加 ${r.participants}人 · 発行 ${r.issuedCount}枚</p><p>設定版 v${r.sourceVersion} · ${r.differentFromLive ? "本番と異なる設定があります" : "本番と同じ設定です"}</p>`,
    );
  };
  S.handlers.applyTest = () =>
    confirmAction(
      "テスト設定を本番へ適用",
      "受付方式・係員権限などを本番へ適用します。本番動作期間と受付ON/OFFは維持します。",
      async () => {
        await api("applyTestOps", { version: S.monitor.version });
        toast("本番設定に反映しました");
        await reload();
      },
    );
  S.handlers.exportData = async () =>
    download(`festival-${S.monitor.meta.year}.json`, await api("export"));
  S.handlers.gasKey = async () => {
    const r = await api("gasKey");
    modal(
      "GAS取込みキー",
      `<p>この文化祭の下書きだけを書き換えるキーです。再発行で以前のキーは失効します。</p><div class="link-box code">${esc(r.key)}</div><p>呼出し例は同梱の docs/GAS連携.md を参照してください。</p>`,
    );
  };
  S.handlers.createCode = async(b)=>{
    const r=await credential('staff',b.dataset.pid);if(!r)return;
    modal('係員パスワード',`<h2 class="code">${esc(r.code)}</h2><p>表示してもパスワードと係員のログインは変わりません。</p>`);
  };
  S.handlers.rotateCredential = async(b)=>{
    const kind=b.dataset.kind,pid=b.dataset.pid;
    if(!await approveChanges('手動で再発行',kind==='staff'?'現在のパスワードとログインが無効になります。新しいパスワードを係員に配布してください。':'掲示済みの受付QRが無効になります。すべての掲示を新しいQRに貼り替えてください。'))return;
    const r=await api(kind==='staff'?'rotateCode':'rotateReceptionQr',{projectId:pid,confirmReset:true});
    await reload();
    if(kind==='staff')modal('新しい係員パスワード',`<h2 class="code">${esc(r.code)}</h2>`);
    else await showLink('新しい企画受付QR',link('index',{project:pid,qr:r.secret}));
  };
  S.handlers.revokeCode = (b) =>
    confirmAction(
      "係員パスワードを失効",
      "現在のログインを含めて、この企画の係員操作を止めます。",
      async () => {
        await api("revokeCode", { projectId: b.dataset.pid });
        toast("失効しました");
      },
    );
  S.handlers.receptionQr = async(b)=>{
    const r=await credential('reception',b.dataset.pid);if(!r)return;
    await showLink('企画受付QR',link('index',{project:b.dataset.pid,qr:r.secret}));
  };
  S.handlers.guideQr = () => showLink("案内URL・QR", link());
  S.handlers.inviteMember = inviteDialog;
  S.handlers.removeMember = (b) =>
    confirmAction(
      "共同管理者を外す",
      "対象アカウントの管理権限を取り消します。",
      async () => {
        await api("removeMember", { uid: b.dataset.uid });
        await reload();
      },
    );
  S.handlers.logsMore = loadLogs;
  S.handlers.importPreview = importPreview;
  S.handlers.applyImport = async () => {
    S.draft = S.importContent;
    dirty();
    if(await saveDraft())closeModal();
  };
  S.forms.basic = async(d)=>{if(await saveDraft({meta:{name:d.name,dates:d.dates.split(',').map(s=>s.trim()).filter(Boolean)},title:'基本情報を反映'}))closeModal();};
  S.forms.renameUrl = async (d) => {
    if (!await approveChanges("文化祭のURLを変更", "新しいURL末尾は " + d.year + " です。")) return;
    await api("renameUrl", { year: d.year, version: S.monitor.version });
    await reload();
  };
  S.forms.permissions = async (d) => {
    const ops = clone(S.monitor.ops);
    ops.permissions = {
      holdBeforeCall: d.holdBeforeCall,
      enterBeforeCall: d.enterBeforeCall,
      overCapacity: d.overCapacity,
      restoreCompleted: d.restoreCompleted,
    };
    ops.visitorButtons = false;
    ops.qrEnabled = d.qrEnabled;
    await saveOps(ops);
  };
  S.forms.periods = async (d) => {
    const ops = clone(S.monitor.ops);
    ops.periods = periodRows($("#operatingPeriods"));
    ops.receptionPeriods = periodRows($("#receptionPeriods"));
    ops.receptionEnabled = d.receptionEnabled;
    ops.emergency = d.emergency;
    ops.maxActive = Number(d.maxActive);
    ops.allowSearch = d.allowSearch;
    await saveOps(ops);
  };
  if (params.get("memberInvite")) {
    await api("acceptInvite", { invite: params.get("memberInvite") });
    params.delete("memberInvite");
    history.replaceState(null, "", location.pathname + "?" + params);
    toast("招待を受諾しました");
  }
  if (params.get("schoolInvite")) {
    await api("acceptSchoolTransfer", { invite: params.get("schoolInvite") });
    params.delete("schoolInvite");
    history.replaceState(null, "", location.pathname + "?" + params);
    toast("学校の所有権を引き継ぎました");
  }
  try { S.share = await api("developmentShare"); } catch { S.share = null; }
  if (!S.festivalId) {
    await home();
    return;
  }
  await reload();
  S.refresh = reload;
  poll(async () => {
    if (S.section === "overview" && !S.dirty) return refreshOverview();
    if (S.section === "timeline") return refreshQueueTimeline();
    return false;
  }, 15000);
  window.addEventListener("beforeunload", (e) => {
    if (S.dirty || ($("#modal").open && $("#modal").dataset.edited)) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}
async function home() {
  const r = await api("list");
  S.home = r;
  $("#app").innerHTML = topbar(btn("ログアウト", "logout", "", "small")) + `
    <main class="wrap management-home">
      <div class="section-head"><div><div class="eyebrow">WORKSPACE</div><h1>文化祭を管理</h1><p class="muted">${esc(S.auth.currentUser.email)} ${r.serviceAdmin ? '<span class="badge owner-badge">Owner</span>' : ''}</p></div>
      ${r.canCreate ? '<div class="row">' + btn("学校を登録", "createSchool") + btn("文化祭を作成", "createFestival", "", "primary") + '</div>' : ''}</div>
      ${!r.canCreate ? '<div class="notice">文化祭を新しく作成するには、Ownerにメールアドレスを登録してもらってください。</div>' : ''}
      <div class="grid festival-grid">${r.festivals.map(f => '<article class="card festival-tile"><div class="eyebrow">' + esc(f.schoolName) + ' / ' + esc(f.year) + '</div><h2>' + esc(f.name) + '</h2><span class="badge">' + esc({draft:'下書き',published:'公開中',paused:'休止',archived:'終了'}[f.publication]) + '</span><div class="actions"><a class="btn primary" href="' + esc(appUrl("/monitor.html?f=" + f.id)) + '">管理する</a>' + btn(f.activeTest?'テストを開く':'テストモード', 'quickTest', 'data-fid="'+esc(f.id)+'"', 'test-button') + '</div></article>').join('') || empty('管理する文化祭はまだありません')}</div>
      ${r.serviceAdmin ? '<section class="card operator-panel mt-lg"><div class="section-head"><div><div class="eyebrow">OWNER SETTINGS</div><h2>運営者の登録</h2><p class="muted">登録した人は文化祭を作成し、自分が作った文化祭だけを管理できます。</p></div></div><form data-form="addOperator" class="operator-form"><div class="fields">' + input('追加するメールアドレス','email','','email','required autocomplete="email"') + '</div><button type="submit" class="primary">運営者を登録</button></form><div class="operator-list">' + r.operators.map(o=>'<div class="operator-row"><div><strong>'+esc(o.email)+'</strong><p class="muted">'+(o.active?'登録済み':'利用停止中')+'</p></div>'+btn(o.active?'利用を停止':'再登録',o.active?'removeOperator':'restoreOperator','data-email="'+esc(o.email)+'"','small '+(o.active?'ghost':'primary'))+'</div>').join('') + '</div></section>' : ''}
      ${r.schools.length ? '<section class="card mt-lg"><h2>自分の学校</h2><div class="school-tiles">'+r.schools.map(s=>'<div><strong>'+esc(s.name)+'</strong><p class="muted">'+esc(s.id)+'</p></div>').join('')+'</div></section>' : ''}
    </main>`;
  S.handlers.createSchool = () => modal("学校を登録", '<form data-form="createSchool"><div class="fields">'+input('学校名','name','','text','required')+input('学校URL名','slug','','text','required pattern="[a-z][a-z0-9-]{2,39}" placeholder="nisui"')+'</div><button type="submit" class="primary">登録する</button></form>');
  S.forms.createSchool = async d => { await api("createSchool",d); closeModal(); await home(); toast("学校を登録しました"); };
  S.handlers.createFestival = () => r.schools.length ? festivalDialog() : S.handlers.createSchool();
  S.handlers.cloneFestival = b => festivalDialog(b.dataset.id);
  S.forms.addOperator = async d => { await api("addOperator",d); await home(); toast("運営者を登録しました"); };
  S.handlers.restoreOperator = async b => { await api("addOperator",{email:b.dataset.email}); await home(); };
  S.handlers.removeOperator = b => confirmAction("運営者の利用を停止", b.dataset.email+" の作成・管理権限を停止します。登録済みの文化祭は残ります。", async()=>{await api("removeOperator",{email:b.dataset.email});await home();});
}

function festivalDialog(cloneFrom = "") {
  modal(
    cloneFrom ? "翌年度へ設定を複製" : "文化祭を作成",
    `<form data-form="createFestival"><div class="fields">${select(
      "学校",
      "schoolId",
      S.home.schools
        .filter((s) => s.approved && !s.suspended)
        .map((s) => [s.id, s.name]),
      "",
    )}${input("年度・URL末尾", "year", String(new Date().getFullYear() + (cloneFrom ? 1 : 0)), "text", "required")}${input("文化祭名", "name", "", "text", "required")}${input("開催日（カンマ区切り）", "dates", "", "text", 'placeholder="2027-08-21,2027-08-22"')}${input("タイムゾーン", "timezone", "Asia/Tokyo")}</div><p class="muted">${cloneFrom ? "企画・地図・時間割・設定だけを複製します。整理券、係員パスワード、QR、個人情報は引き継ぎません。" : "作成後は下書き・本番期間未設定・テストOFFです。"}</p><button type="submit" class="primary">作成する</button></form>`,
  );
  S.forms.createFestival = async (d) => {
    const r = await api("createFestival", {
      ...d,
      dates: d.dates.split(",").map((s) => s.trim()),
      cloneFrom: cloneFrom || undefined,
    });
    location.href = appUrl("/monitor.html?f=" + r.id);
  };
}
function draw() {
  // Keep the independently scrolled menu in place when a section or saved draft redraws.
  const previousNav=$(".monitor-desktop .sidebar nav");
  const menuTop=previousNav?.scrollTop;
  const menuFocused=previousNav?.contains(document.activeElement);
  const m = S.monitor;
  $("#app").innerHTML =
    `<div class="shell monitor-desktop"><aside class="sidebar" aria-label="管理の操作領域"><div class="monitor-context">${select("操作する環境", "environment", [["live", "本番"], ...m.tests.filter((t) => t.id===S.env || t.id===m.activeTest?.id).map((t) => [t.id, "テストモード"])], S.env)}</div><nav aria-label="管理項目">${menu.map(([k, l]) => btn(l, "monitorSection", `data-section="${k}"${k === S.section ? ' aria-current="page"' : ''}`, k === S.section ? "active" : "")).join("")}</nav>${topbar(`${btn("文化祭一覧", "home", "", "small")}${btn(S.env!=="live"?"テストモード中":m.activeTest?"テストを開く":"テストモード", "quickTest", S.env!=="live"?"disabled":"", "test-button primary")}${btn("再読込み", "reload", "", "small")}`)}</aside><main class="workspace"><div class="monitor-section-picker">${select("設定する項目", "monitorSection", menu, S.section)}</div><div class="section-head"><div><h1>${menu.find(([k]) => k === S.section)?.[1]}</h1><small id="draftState">${S.dirty ? "未反映の変更があります" : (S.env==="live"?"本番の設定":"テストの設定")}</small></div><div class="row">${["map", "schedule"].includes(S.section) ? btn("変更を確認して反映", "saveDraft", "", "primary") : ""}</div></div><div id="monitorBody"></div></main></div>`;
  $("[name=environment]").onchange = (e) => {
    if (S.dirty && !confirm("未反映の変更を破棄して環境を切り替えますか？")) {
      e.target.value = S.env;
      return;
    }
    const url = new URL(location.href);
    url.searchParams.set("env", e.target.value);
    location.href = url.href;
  };
  $("[name=monitorSection]").onchange = e => {
    if (S.dirty && !confirm("未反映の変更を破棄して移動しますか？")) {
      e.target.value = S.section;
      return;
    }
    S.handlers.monitorSection({dataset:{section:e.target.value}});
  };
  const nav=$(".monitor-desktop .sidebar nav");
  const active=$('[aria-current="page"]',nav);
  if(menuTop!=null) {
    nav.scrollTop=menuTop;
    if(menuFocused) active?.focus({preventScroll:true});
    requestAnimationFrame(()=>{if(nav.isConnected) nav.scrollTop=menuTop;});
  } else if(active && nav.clientHeight) {
    const rect=active.getBoundingClientRect(),box=nav.getBoundingClientRect();
    if(rect.bottom>box.bottom) nav.scrollTop=rect.bottom-box.bottom+4;
  }
  drawSection();
  // Long tables scroll locally; forms and the page retain their viewport width.
  for (const table of $$("#monitorBody table")) {
    if (table.closest(".table-wrap,.queue-time-scroll")) continue;
    const wrap = document.createElement("div");
    wrap.className = "table-wrap";
    wrap.tabIndex = 0;
    wrap.setAttribute("role", "region");
    wrap.setAttribute("aria-label", "表（横にスクロールできます）");
    table.before(wrap);
    wrap.append(table);
  }
}
function drawSection() {
  const body = $("#monitorBody"),
    m = S.monitor;
  body.dataset.section = S.section;
  if (S.section === "overview") {
    overview(body);
    return;
  }
  if (S.section === "timeline") {
    renderQueueTimeline(body);
    return;
  }
  if (S.section === "basic") {
    body.innerHTML = `<div class="card"><h2>基本情報</h2><form data-form="basic"><div class="fields">${input("文化祭名", "name", m.meta.name, "text", "required")}${input("開催日（カンマ区切り）", "dates", list(m.meta.dates).join(","))}</div><p class="muted">学校 ${esc(m.meta.schoolName)} / ${esc(m.meta.timezone)}</p><button type="submit" class="primary">変更を確認して反映</button></form></div><div class="card"><h2>案内の公開</h2><p>現在：<b>${esc({ draft: "下書き", published: "公開中", paused: "休止", archived: "アーカイブ" }[m.meta.publication])}</b></p><p>各設定の「反映する」で、選択中の画面にすぐ反映されます。別の公開操作は不要です。</p><div class="actions"><a class="btn" href="${esc(link("index"))}" target="_blank" rel="noopener">来場者表示を確認</a>${m.owner && S.env==="live" && ["paused","archived"].includes(m.meta.publication) ? btn("案内と受付を再開", "publish", "", "primary") : ""}${m.owner && S.env==="live" ? btn("非公開・休止", "publication", 'data-state="paused"', "danger") + btn("終了アーカイブ", "publication", 'data-state="archived"') : ""}</div><div class="link-box mt-md">${esc(link())}</div><div class="actions">${btn("案内QRを表示", "guideQr")}<a class="btn" href="${esc(link())}" target="_blank" rel="noopener">来場者画面</a><a class="btn" href="${esc(link("admin"))}" target="_blank" rel="noopener">係員画面</a><a class="btn" href="${esc(link("display"))}" target="_blank" rel="noopener">掲示画面</a></div>${!m.meta.publishedOnce && m.owner && S.env==="live" ? `<form data-form="renameUrl"><div class="fields">${input("公開前のURL末尾変更", "year", m.meta.year)}</div><button type="submit">URLを変更</button></form>` : ""}</div>`;
  }
  if (S.section === "projects") {
    projectList(body,{applyEdit,renderPeriods,periodRows,toLocal});
  }
  if (S.section === "ticketDesign") { renderTicketDesignEditor(body,()=>saveDraft({title:"整理券デザインを反映"})); }
  if (S.section === "map") {
    body.innerHTML = workbookImportPanel("map") + '<details class="legacy-pin-import"><summary>従来形式のピン取り込み・ひな形</summary>' + mapImportPanel() + '</details>' + `<div class="card"><div class="row between"><h2>フロアと画像</h2>${btn("地図を追加", "addFloor", "", "primary")}</div><div class="row">${list(
      S.draft.map?.floors,
    )
      .map(
        (f) =>
          `<div class="badge">${esc(f.name)} <small>${f.imageUrl ? `${f.width}×${f.height}` : "画像未登録"}</small> ${btn(f.imageUrl ? "編集" : "画像を登録", "editFloor", `data-id="${esc(f.id)}"`, "small")}${btn("削除", "deleteFloor", `data-id="${esc(f.id)}"`, "small danger")}</div>`,
      )
      .join("")}</div><div id="mapEditor"></div></div>`;
    const mapped=new Set(list(S.draft.map?.pins).map(p=>p.projectId));
    const missing=Object.entries(S.draft.projects||{}).filter(([id,p])=>p.visible&&!mapped.has(id));
    if(missing.length)$("#mapEditor").insertAdjacentHTML('beforebegin','<details class="notice"><summary>地図に未配置の企画 · '+missing.length+'件</summary>'+missing.map(([,p])=>esc(p.name)).join('、')+'</details>');
    renderMap($("#mapEditor"), S.draft, { edit: true, onChange: applyInline });
    bindMapImport(applyInline);
  }
  if (S.section === "schedule") {
    body.innerHTML = `<div class="card"><div class="row between"><h2>予定を配置する</h2>${btn("Excel・CSVを取り込む", "openWorkbookImport")}${btn("予定を追加", "addEvent", "", "primary")}</div><div id="scheduleEditor"></div></div>`;
    renderTimetable($("#scheduleEditor"), S.draft, {
      edit: true,
      onChange: applyInline,
      dates: list(m.meta.dates),
    });
  }
  if (S.section === "messages") {
    body.innerHTML = `<div class="row between"><p class="muted">変更内容を確認すると、選択中の画面にすぐ反映されます。</p>${btn("お知らせを追加", "messageEdit", "", "primary")}</div>${list(
      S.draft.messages,
    )
      .map(
        (v) =>
          `<div class="card"><p>${esc(v.text)}</p><small>${esc(v.start || "開始指定なし")}〜${esc(v.end || "終了指定なし")}</small><div class="actions">${btn("編集", "messageEdit", `data-id="${esc(v.id)}"`)}${btn("削除", "messageDelete", `data-id="${esc(v.id)}"`, "danger")}</div></div>`,
      )
      .join("")}`;
  }
  if (S.section === "periods") {
    body.innerHTML = `${effectiveNotice(m.effective)}<form class="card" data-form="periods"><h2>本番動作期間と新規受付時間</h2><p class="muted">期間未設定では停止します。入力時刻は文化祭のタイムゾーン（${esc(m.meta.timezone)}）です。開始を含み、終了を含みません。受付時間を空欄にすると動作期間全体を使います。</p><h3>本番動作期間</h3><div id="operatingPeriods"></div><h3 class="mt-md">全体の新規受付時間</h3><div id="receptionPeriods"></div>${check("新規受付をONにする", "receptionEnabled", m.ops.receptionEnabled)}${check("緊急休止（既存券の処理も停止）", "emergency", m.ops.emergency)}${check("来場者のID検索を許可", "allowSearch", m.ops.allowSearch)}<div class="fields">${input("有効券の保持上限（枚）", "maxActive", m.ops.maxActive, "number", 'min="1" max="20"')}</div><div class="notice">期間を短縮すると、残っている券の通常処理も期間終了で止まります。概要の残券数を確認してください。券は削除されません。</div><button type="submit" class="primary">期間・受付設定を反映</button></form>`;
    renderPeriods($("#operatingPeriods"), m.ops.periods);
    renderPeriods($("#receptionPeriods"), m.ops.receptionPeriods);
  }
  if (S.section === "permissions") {
    const p = m.ops.permissions;
    body.innerHTML = `<form class="card" data-form="permissions"><h2>全企画共通の係員権限</h2><p>QR読取りと一覧上部からの通常入場は、呼出し中の整理券だけ受け付けます。紙券の即時入場などの例外権限を設定できます。</p>${check("呼出し前の保留を許可", "holdBeforeCall", p.holdBeforeCall)}${check("紙券の即時入場を許可", "enterBeforeCall", p.enterBeforeCall)}${check("定員を超える入場を許可", "overCapacity", p.overCapacity)}${check("退場済み券を入場中へ戻す操作を許可", "restoreCompleted", p.restoreCompleted)}<hr class="separator"><h3>入退場の確認方法</h3><p>来場者は係員にQRを提示して入退場します。係員はadminから直接操作することもできます。</p>${check("係員のQR読取りを使う", "qrEnabled", m.ops.qrEnabled)}<p class="muted">来場者側の自己入退場は利用できません。紙の整理券は引き続き係員が操作できます。</p><button type="submit" class="primary">権限を反映する</button></form>`;
  }
  if (S.section === "tests") {
    body.innerHTML = quickTestPanel(m) + `<div class="card"><h2>テスト環境</h2><p>券・採番・QR・係員ログインをテストごとに分離します。ワンクリックテストは期間入力なしで使え、8時間で終了します。</p><div class="actions">${btn("詳細な条件でテストを開始", "startTest", (S.env!=="live"||m.activeTest)?"disabled":"", "")}${S.env !== "live" ? btn("テストの案内を本番に反映", "applyTestContent") : ""}</div></div>${m.tests.filter(t=>t.id===S.env||t.id===m.activeTest?.id).map((t) => `<article class="card"><h3>${esc(t.name)}</h3><p>${esc(time(t.startedAt))}〜${esc(time(t.expiresAt))}</p><p class="badge">${t.ended ? "終了" : Date.now() >= t.expiresAt ? "期限切れ" : "開始済み"} · 設定版 v${t.sourceVersion}</p><div class="actions">${btn("利用状況", "testStats", `data-env="${esc(t.id)}"`)}${!t.ended ? btn("終了する", "endTest", `data-env="${esc(t.id)}"`, "danger") : ""}<a class="btn" href="${esc(appUrl("/monitor.html?f="+S.festivalId+"&env="+t.id))}">この環境を管理</a></div></article>`).join("")}`;
  }
  if (S.section === "access") {
    body.innerHTML = `<div class="notice">現在の対象は <b>${S.env === "live" ? "本番" : "テストモード"}</b> です。表示しても現在のコード・QRは変わりません。</div><div class="card"><h2>係員・受付の入口</h2><table><thead><tr><th>企画</th><th>係員パスワード</th><th>受付QR</th></tr></thead><tbody>${projectOptions()
      .filter(([pid])=>m.ops.projects[pid])
      .map(
        ([pid, name]) =>
          `<tr><td>${esc(name)}</td><td><div class="actions">${btn("表示", "createCode", `data-pid="${esc(pid)}"`, "small")}${btn("失効", "revokeCode", `data-pid="${esc(pid)}"`, "danger small")}</div></td><td>${btn("受付QRを表示", "receptionQr", `data-pid="${esc(pid)}"`, "small")}</td></tr>`,
      )
      .join(
        "",
      )}</tbody></table><div class="actions"><a class="btn" target="_blank" rel="noopener" href="${esc(link("admin"))}">係員画面を開く</a><a class="btn" target="_blank" rel="noopener" href="${esc(link("display"))}">掲示画面を開く</a></div><p class="muted mt-sm">各ボタンから画面やQRを開けます。テストの入口は「テスト・QR練習」にまとめています。</p></div>`;
  }
  if (S.section === "members") {
    body.innerHTML = m.owner
      ? `<div class="card"><div class="row between"><h2>共同管理者</h2>${btn("招待・所有権の移管", "inviteMember", "", "primary")}</div><table><thead><tr><th>アカウント</th><th>役割</th><th></th></tr></thead><tbody>${Object.entries(
          m.members || {},
        )
          .map(
            ([id, p]) =>
              `<tr><td>${esc(p.email)}</td><td>${p.role === "owner" ? "文化祭所有者" : "Monitor"}</td><td>${p.role !== "owner" ? btn("権限を外す", "removeMember", `data-uid="${esc(id)}"`, "small danger") : ""}</td></tr>`,
          )
          .join(
            "",
          )}</tbody></table><p class="muted">所有権は相手が招待を受諾した時点で移管されます。URLや整理券は変わりません。</p></div>`
      : empty("メンバーの変更は所有者が行います");
  }
  if (S.section === "data") {
    body.innerHTML = workbookImportPanel() + `<div class="card"><h2>JSONを取り込む</h2><p>差分と反映先を確認してから反映します。券・採番・権限は取り込みで削除しません。</p><div class="fields">${fileDrop('JSONファイル', 'importFile', 'application/json,.json', 'JSON')}${select(
      "企画一覧の扱い",
      "importMode",
      [
        ["replace", "置換（案内全体）"],
        ["merge", "企画を追加・更新（地図・時間割は置換）"],
      ],
      "replace",
    )}${area("またはJSONを貼り付け", "importJson", "")}</div>${btn("差分を確認", "importPreview", "", "primary")}</div><div class="card"><h2>書出し</h2><div class="actions">${btn("案内と設定をJSONで書き出す", "exportData")}</div><p class="muted">書出しには整理券、係員パスワード、QR秘密値、メールアドレスを含めません。</p></div>`;
  }
  if (S.section === "logs") {
    S.logsBefore = null;
    body.innerHTML =
      '<div class="card"><label class="field">読み込んだ履歴を検索<input id="auditSearch" type="search" placeholder="企画・日時・操作・環境"></label><div id="auditRows"></div><div class="actions">' +
      btn("さらに読み込む", "logsMore") +
      "</div></div>";
    $('#auditSearch').oninput=filterLogs;
    loadLogs().catch((e) => toast(e.message, true));
  }
  for (const f of $$("form", body)) f.addEventListener("input", dirty);
}
function overview(body) {
  const m = S.monitor,
    status = Object.entries(m.status || {}),
    active = m.effective.running;
  const groups = status.filter(([, s]) => s.unit === "groups"),
    people = status.filter(([, s]) => s.unit === "people");
  const sum = (rows, k) => rows.reduce((n, [, s]) => n + (s[k] || 0), 0);
  const max = Math.max(10, ...status.map(([, s]) => s.waitMinutes || 0));
  body.innerHTML = `${effectiveNotice(m.effective)}<div class="grid monitor-metrics"><div class="metric"><p class="muted">人数方式 / 待機</p><div class="big">${sum(people, "waiting")}<small> 人</small></div></div><div class="metric"><p class="muted">組数方式 / 待機</p><div class="big">${sum(groups, "waiting")}<small> 組</small></div></div><div class="metric"><p class="muted">有効な整理券</p><div class="big">${status.reduce((n, [, s]) => n + s.waiting + s.called + s.inside + s.held, 0)}<small> 枚</small></div></div></div><div class="card overview-waits"><div class="row between"><h2>企画ごとの現在の待ち時間</h2>${btn("再計算", "recalculate", "", "small")}</div>${status.map(([pid, s]) => `<div class="bar-row"><span>${esc(S.draft.projects[pid]?.name || pid)}</span><div class="bar-track"><div class="bar-fill" style="--bar-width:${active ? ((s.waitMinutes || 0) / max) * 100 : 0}%"></div></div><strong>${active ? (s.waitMinutes ?? "—") : "—"} 分</strong></div>`).join("") || empty("企画設定と受付開始後に表示されます")}</div><div class="card overview-capacity"><h2>収容と残券</h2><div class="table-wrap" tabindex="0" role="region" aria-label="表（横にスクロールできます）"><table><thead><tr><th>企画</th><th>待機</th><th>呼出し</th><th>入場中 / 定員</th><th>保留</th><th>操作</th></tr></thead><tbody>${status.map(([pid, s]) => `<tr><td>${esc(S.draft.projects?.[pid]?.name||pid)}<br><small>${esc(pid)}</small></td><td>${s.waiting}${unit(s.unit)}</td><td>${s.called}${unit(s.unit)}</td><td>${s.inside} / ${s.capacity}${unit(s.unit)} ${s.overCapacityBy ? '<b class="danger">超過</b>' : ""}</td><td>${s.held}${unit(s.unit)}</td><td>${btn("タイムチャート", "openTimeline", `data-pid="${esc(pid)}"`, "small")}${s.carry ? btn("残券確認・再開", "acknowledgeCarry", `data-pid="${esc(pid)}"`, "small") : ""}</td></tr>`).join("")}</tbody></table></div></div>`;
}
async function refreshOverview() {
  const m = await api("monitor", { includeDraft: false });
  S.monitor = { ...S.monitor, ...m };
  if (S.section === "overview") overview($("#monitorBody"));
}
function projectEditor(pid) {
  const isNew = !pid,
    p = S.draft.projects[pid] || {
      name: "",
      description: "",
      room: "",
      floor: "",
      category: "",
      imageUrl: "",
      order: 0,
      visible: true,
      queueEnabled: true,
    },
    op = S.monitor.ops.projects[pid] || defaults(),
    locked = S.monitor.status[pid]?.unitLocked;
  modal(
    isNew ? "企画を追加" : "企画を編集",
    `<form data-form="project"><h3>来場者向け案内</h3><div class="fields">${input("企画ID", "id", pid, "text", `required pattern="[A-Za-z0-9_-]{1,64}" ${isNew ? "" : "readonly"}`)}${input("企画名", "name", p.name, "text", "required")}${input("分類", "category", p.category)}${input("管理タグ（カンマ区切り・来場者には非表示）","projectLabels",(S.monitor.ops.projectTags?.[pid] || []).join("、"))}${input("会場", "room", p.room)}${input("階・棟", "floor", p.floor)}${input("表示順", "order", p.order, "number")}${area("説明・注意事項", "description", p.description)}${input("写真URL", "imageUrl", p.imageUrl)}${fileDrop('企画の写真', 'projectPhoto', 'image/png,image/jpeg,image/webp', 'PNG・JPEG・WebP（15 MBまで）')}</div>${check("案内に表示する", "visible", p.visible)}${check("整理券を使う企画", "queueEnabled", p.queueEnabled)}<hr class="separator"><h3>受付の運用設定</h3><div class="fields">${select(
      "受付単位",
      "unit",
      [
        ["people", "人数方式（1枚＝1人）"],
        ["groups", "組数方式（1枚＝1組）"],
      ],
      op.unit,
    )}${input("定員（選択した単位）", "capacity", op.capacity, "number", 'min="1" max="1000" required')}${input("所要時間（分）", "durationMinutes", op.durationMinutes, "number", 'min="0.1" max="600" step="0.1" required')}${input("最小入場間隔（分・予測用）", "minEntryIntervalMinutes", op.minEntryIntervalMinutes, "number", 'min="0" max="600" step="0.1"')}${input("組数方式：1組の人数上限", "maxPeople", op.maxPeople, "number", 'min="1" max="100"')}${input("手動の待ち時間（分）", "manualWaitMinutes", op.manualWaitMinutes, "number", 'min="0" max="1440"')}</div>${locked ? '<p class="notice">発行済みのため受付方式は変更できません。</p>' : ""}${check("この企画の新規受付", "receptionEnabled", op.receptionEnabled)}${check("デジタル整理券を受け付ける", "acceptDigital", op.acceptDigital)}${check("紙整理券を受け付ける", "acceptPaper", op.acceptPaper)}<p class="muted">スマホでの発券には受付QRが必須です。</p>${check("待ち時間を手動で上書き", "manualWaitMinutesEnabled", op.manualWaitMinutesEnabled)}<h3 class="mt-md">企画の新規受付時間（空欄なら全体に従う）</h3><div id="projectPeriods"></div><div class="pm-submit"><button type="submit" class="primary">変更を確認して反映</button></div></form>`,
  );
  if (locked) $("[name=unit]", $("#modal")).disabled = true;
  renderPeriods($("#projectPeriods"), op.receptionPeriods, false);
  S.forms.project = async (d, f) => {
    const key = d.id;
    if (isNew && S.draft.projects[key]) throw Error("この企画IDは使用済みです");
    let photo = d.imageUrl;
    const file = $("[name=projectPhoto]", f).files[0];
    if (file) photo = (await resizeImage(file)).imageUrl;
    const nextProject = {
      id: key,
      name: d.name,
      category: d.category,
      room: d.room,
      floor: d.floor,
      order: Number(d.order),
      description: d.description,
      imageUrl: photo,
      ticketDesign: p.ticketDesign,
      visible: d.visible,
      queueEnabled: d.queueEnabled,
    };
    const ops = clone(S.monitor.ops);
    setTags(ops,key,tags(d.projectLabels));
    ops.projects[key] = {
      unit: locked ? op.unit : d.unit,
      capacity: Number(d.capacity),
      durationMinutes: Number(d.durationMinutes),
      minEntryIntervalMinutes: Number(d.minEntryIntervalMinutes),
      maxPeople: Number(d.maxPeople),
      manualWaitMinutes: Number(d.manualWaitMinutes),
      manualWaitMinutesEnabled: d.manualWaitMinutesEnabled,
      receptionEnabled: d.receptionEnabled,
      acceptDigital: d.acceptDigital,
      acceptPaper: d.acceptPaper,
      qrRequired: true,
      receptionPeriods: periodRows($("#projectPeriods")),
    };
    if(await applyEdit(()=>{S.draft.projects[key]=nextProject;},{ops,title:"企画と受付条件を反映"}))closeModal();
  };
}
function floorEditor(fid) {
  S.draft.map ??= { floors: [], pins: [] };
  S.draft.map.floors = list(S.draft.map.floors);
  const f = clone(S.draft.map.floors.find((f) => f.id === fid) || {
    id: "floor-" + uid().slice(0, 8),
    name: "",
    imageUrl: "",
    width: 1200,
    height: 800,
  });
  modal(
    fid ? "地図を編集" : "地図を追加",
    `<form data-form="floor"><div class="fields">${input("階・棟の名前", "name", f.name, "text", 'required placeholder="本館 1F"')}${input("地図画像URL", "imageUrl", f.imageUrl)}${fileDrop('フロアの地図画像', 'file', 'image/png,image/jpeg,image/webp,image/svg+xml,.svg', 'PNG・JPEG・WebP・SVG（15 MBまで）')}${input("画像幅", "width", f.width, "number", 'min="1" max="12000"')}${input("画像高さ", "height", f.height, "number", 'min="1" max="12000"')}</div><p class="muted">表示画像は長辺2000px以内へ縮小しますが、座標用の幅・高さは元画像の寸法を保持します。旧マップの座標なら6352×4492など、その座標を測った画像の寸法を指定してください。</p><button type="submit" class="primary">変更を確認して反映</button></form>`,
  );
  let preparedMap=null,preparedFile=null;
  $("[name=file]",$("#modal")).onchange = async e => {
    const file=e.target.files[0];if(!file)return;
    const submit=$('#modal button[type=submit]');submit.disabled=true;
    try {preparedMap=await resizeImage(file,{map:true});preparedFile=file;$('[name=width]',$('#modal')).value=preparedMap.sourceWidth;$('[name=height]',$('#modal')).value=preparedMap.sourceHeight;}
    catch(error){preparedMap=null;preparedFile=null;toast(error.message,true);}
    finally{submit.disabled=false;}
  };
  S.forms.floor = async (d, form) => {
    const file = $("[name=file]", form).files[0];
    Object.assign(f, {
      name: d.name,
      imageUrl: d.imageUrl,
      width: Number(d.width),
      height: Number(d.height),
    });
    if (file) f.imageUrl = (preparedFile===file&&preparedMap?preparedMap:await resizeImage(file,{map:true})).imageUrl;
    if(await applyEdit(()=>{if(!fid)S.draft.map.floors.push(clone(f));else S.draft.map.floors=S.draft.map.floors.map(x=>x.id===fid?clone(f):x);},{title:"地図を反映"}))closeModal();
  };
}
function messageEditor(id) {
  const m = clone(list(S.draft.messages).find((x) => x.id === id) || {
    id: "msg-" + uid().slice(0, 8),
    text: "",
    type: "info",
    projectId: "",
    start: "",
    end: "",
    order: 0,
  });
  modal(
    "お知らせを編集",
    `<form data-form="message"><div class="fields">${area("本文", "text", m.text, "required")}${select(
      "種類",
      "type",
      [
        ["info", "お知らせ"],
        ["warning", "重要"],
      ],
      m.type,
    )}${select("対象企画", "projectId", [["", "全体"], ...projectOptions()], m.projectId)}${input("表示開始", "start", toLocal(m.start), "datetime-local")}${input("表示終了", "end", toLocal(m.end), "datetime-local")}${input("表示順", "order", m.order, "number")}</div><button type="submit" class="primary">変更を確認して反映</button></form>`,
  );
  S.forms.message = async (d) => {
    Object.assign(m, d, {
      start: fromLocal(d.start),
      end: fromLocal(d.end),
      order: Number(d.order),
    });
    if(await applyEdit(()=>{S.draft.messages=list(S.draft.messages);if(!id)S.draft.messages.push(clone(m));else S.draft.messages=S.draft.messages.map(x=>x.id===id?clone(m):x);},{title:"お知らせを反映"}))closeModal();
  };
}
function toLocal(iso) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: S.monitor.meta.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(new Date(iso))
    .replace(" ", "T");
}
function fromLocal(s) {
  if (!s) return "";
  const target = Date.parse(s + "Z");
  if (!Number.isFinite(target)) throw Error("日時を確認してください");
  let value = target;
  for (let i = 0; i < 3; i++) {
    const displayed = Date.parse(toLocal(new Date(value).toISOString()) + "Z");
    value += target - displayed;
  }
  const iso = new Date(value).toISOString();
  if (toLocal(iso) !== s) throw Error("指定のタイムゾーンに存在しない時刻です");
  return iso;
}
function renderPeriods(el, periods = [], track = true) {
  el.innerHTML = `<div class="period-rows"></div><button type="button" class="small add-period">期間を追加</button>`;
  if (!track) {
    const hint=document.createElement("p");
    hint.className="muted";
    const windows=list(S.monitor.ops.periods);
    hint.textContent=(S.env==="live"?"":"テスト中は受付時間の制限がかかりません。")+
      (windows.length?"設定できる動作期間　"+windows.map(p=>time(p.start)+" ～ "+time(p.end)).join("、"):
        "個別の時間を保存するには、先に「動作期間・受付」で動作期間を設定してください。");
    el.prepend(hint);
  }
  const rows = $(".period-rows", el);
  function add(p = {}) {
    const row = document.createElement("div");
    row.className = "row period-row";
    row.classList.add("period-row");
    row.innerHTML =
      input("開始", "start", toLocal(p.start), "datetime-local", "required") +
      input("終了", "end", toLocal(p.end), "datetime-local", "required") +
      '<button type="button" class="small danger remove-period">削除</button>';
    $(".remove-period", row).onclick = () => {
      row.remove();
      if(track) dirty();
    };
    if(track) row.oninput = dirty;
    rows.append(row);
  }
  list(periods).forEach(add);
  $(".add-period", el).onclick = () => {
    add();
    if(track) dirty();
  };
}
function periodRows(el) {
  return $$(".period-row", el).map((row) => ({
    start: fromLocal($("[name=start]", row).value),
    end: fromLocal($("[name=end]", row).value),
  }));
}
function quickTestPanel(m) {
  if (!m.quickAccess && S.env!=="live") return '<section class="card"><h2>テストモード中</h2><p>このテストの設定を編集できます。終了後は本番に戻ってください。</p></section>';
  if (!m.quickAccess && m.activeTest) return '<section class="card"><h2>テストを再開できます</h2><p>作成済みのテストを開きます。受付QRと整理券は維持されます。</p>'+btn('テストを開く','quickTest','','primary')+'</section>';
  if (!m.quickAccess) return '<section class="card quick-test-callout"><div><span class="badge test">ワンクリック</span><h2>すぐに受付を試す</h2><p>期間の入力なしで、QR・紙券・入退場操作をまとめて使えます。</p></div>'+btn('テストモードを開始','quickTest','','primary')+'</section>';
  const access=m.quickAccess;
  const more={env:S.env,invite:access.invite};
  return '<section class="card quick-test-callout"><div><span class="badge test">テストモード ON</span><h2>受付の準備ができました</h2><p>QR・紙券・入退場の全機能がONです。有効期限 '+esc(time(m.tests.find(t=>t.id===S.env)?.expiresAt))+'。</p></div><a class="btn primary" target="_blank" rel="noopener" href="'+esc(link('index',more))+'">来場者画面を開く</a>'+btn('来場者用QRを表示','quickQr')+'</section><div class="grid quick-access-grid">'+Object.entries(access.codes).map(([pid,code])=>'<article class="card"><div class="eyebrow">受付テスト / '+esc(pid)+'</div><h3>'+esc(m.draft.content.projects?.[pid]?.name||'QR受付テスト')+'</h3><p class="muted">係員パスワード</p><code class="staff-test-code">'+esc(code)+'</code><div class="actions"><a class="btn primary" target="_blank" rel="noopener" href="'+esc(link('admin',{...more,project:pid,testCode:code}))+'">係員画面を開く</a>'+btn('受付QR','quickQr','data-pid="'+esc(pid)+'"')+btn('係員用QR','quickQr','data-kind="staff" data-pid="'+esc(pid)+'"')+'</div></article>').join('')+'</div>';
}
function startTestDialog() {
  if(S.env!=="live"||S.monitor.activeTest)return;
  modal(
    "期間外テストを開始",
    `<form data-form="startTest"><div class="fields">${input("テスト名", "name", "運営練習", "text", "required")}${input("有効時間（時間）", "hours", 2, "number", 'min="0.1" max="8" step="0.1" required')}${input("無操作で終了するまで（分・0で無効）", "idleMinutes", 30, "number", 'min="0" max="240"')}${input("参加者上限", "maxParticipants", 100, "number", 'min="1" max="500"')}</div><p>保存済みの下書きと現在の本番運用設定から、空のテストを作成します。定期通信だけでは無操作時間は延長しません。</p><button type="submit" class="primary">開始する</button></form>`,
  );
  S.forms.startTest = async (d) => {
    const r = await api("startTest", {
      ...d,
      hours: Number(d.hours),
      idleMinutes: Number(d.idleMinutes),
      maxParticipants: Number(d.maxParticipants),
    });
    location.href=appUrl("/monitor.html?f="+encodeURIComponent(S.festivalId)+"&env="+encodeURIComponent(r.env)+"&section=tests");
  };
}
async function credential(kind,pid) {
  const action=kind==='staff'?'createCode':'receptionQr';
  const r=await api(action,{projectId:pid});
  if(!r.needsExisting)return r;
  modal(kind==='staff'?'登録済みパスワードを確認':'掲示済みQRを登録',`<p>以前の版では元の値を保存していないため、そのまま再表示できません。現在の値を登録すると、今後は同じ値を表示できます。自動再発行はしません。</p><form data-form="recoverCredential"><div class="fields">${input(kind==='staff'?'現在の係員パスワード':'掲示済みQRのリンクを貼り付け','existing','','text','required')}</div><button type="submit" class="primary">現在の値を登録して表示</button></form><details><summary>現在の値が分からない場合</summary><p>手動で再発行すると、以前のQRや係員ログインは使えなくなります。</p>${btn('手動で再発行','rotateCredential',`data-kind="${kind}" data-pid="${esc(pid)}"`,'danger')}</details>`);
  S.forms.recoverCredential=async d=>{
    let existing=d.existing.trim();if(kind!=='staff'){try{existing=new URL(existing).searchParams.get('qr')||existing;}catch{}}
    const v=await api(action,{projectId:pid,existing});
    if(kind==='staff')modal('係員パスワード',`<h2 class="code">${esc(v.code)}</h2><p>以前のパスワードとログインは維持されています。</p>`);
    else await showLink('企画受付QR',link('index',{project:pid,qr:v.secret}));
  };
  return null;
}
async function showLink(title, url) {
  if(S.env!=='live')title='練習用 · '+title;
  modal(
    title,
    `${S.env==="live"?"":"<strong>練習用 · 本番では使用できません</strong>"}<div id="shareQR" class="text-center"></div><div class="link-box">${esc(url)}</div><div class="actions"><a href="${esc(url)}" class="btn" target="_blank" rel="noopener">開く</a>${btn("コピー", "copyShare")}</div>`,
  );
  await qrCanvas(url, $("#shareQR"));
  S.handlers.copyShare = async () => {
    await navigator.clipboard.writeText(url);
    toast("コピーしました");
  };
}
function inviteDialog() {
  modal(
    "管理者を招待",
    `<form data-form="inviteMember"><div class="fields">${input("相手のメールアドレス", "email", "", "email", "required")}${select(
      "役割",
      "role",
      [
        ["monitor", "Monitor（設定・運営）"],
        ["owner-transfer", "文化祭所有権を移管する"],
      ],
      "monitor",
    )}</div><p>招待は7日間有効です。対象のアカウントでログインし、受諾すると権限が反映されます。</p><button type="submit" class="primary">招待リンクを作成</button></form>`,
  );
  S.forms.inviteMember = async (d) => {
    const r = await api("invite", d);
    await showLink("招待リンク", link("monitor", { memberInvite: r.invite }));
  };
}
async function importPreview() {
  let source = $("[name=importJson]").value;
  const file = $("[name=importFile]").files[0];
  if (file) source = await file.text();
  let bundle;
  try {
    bundle = JSON.parse(source);
  } catch {
    throw Error("JSONの形式を確認してください");
  }
  const r = await api("importPreview", {
    bundle,
    mode: $("[name=importMode]").value,
  });
  S.importContent = r.content;
  modal(
    "取込み前の差分",
    `<p>追加：${esc(r.diff.added.join(", ") || "なし")}</p><p>変更：${esc(r.diff.changed.join(", ") || "なし")}</p><p>削除：${esc(r.diff.removed.join(", ") || "なし")}</p><p>マップ：${r.diff.mapChanged ? "変更あり" : "変更なし"} / タイムスケジュール：${r.diff.timetableChanged ? "変更あり" : "変更なし"}</p><div class="notice">案内を更新します。受付方式・定員は企画設定で確認してください。</div>${btn("変更を確認して反映", "applyImport", "", "primary")}`,
  );
}
const auditNames={issuePaper:'紙券を発行',issueDigital:'デジタル券を発行',credentialAvailable:'受付情報を準備',credentialReset:'受付情報を再発行',revokeCode:'パスワードを失効',scan:'QRを処理',ticketAction:'整理券を操作',call:'呼び出し',applyChanges:'変更を反映',saveDraft:'下書きを保存',publish:'案内を公開',publication:'公開状態を変更',saveMeta:'基本情報を変更',saveOps:'運用設定を変更',quickTest:'練習を開始',startTest:'テストを開始',endTest:'テスト終了',invite:'招待',acceptInvite:'招待を承認',removeMember:'担当を解除',createFestival:'文化祭を作成',ownAction:'来場者が整理券を操作'};
function filterLogs(){
  const query=$('#auditSearch').value.trim().toLowerCase();
  for(const row of $$('#auditRows details'))row.hidden=!row.textContent.toLowerCase().includes(query);
}
function auditLabel(v){
  const pid=v.details?.projectId||v.projectId,env=v.details?.env||v.env;
  return [time(v.at),env?(env==='live'?'本番':'テスト'):'',pid&&[pid,S.draft.projects?.[pid]?.name].filter(Boolean).join(' '),auditNames[v.action]||v.action].filter(Boolean).join(' · ');
}
async function loadLogs() {
  const r = await api("audit", { before: S.logsBefore || undefined });
  const target = $("#auditRows");
  if (!target) return;
  target.insertAdjacentHTML(
    "beforeend",
    r.rows
      .map(
        (v) =>
          `<details class="audit-entry"><summary>${esc(auditLabel(v))}</summary><small>${esc(v.action)}</small><pre class="code">${esc(JSON.stringify(v.details, null, 2))}</pre></details>`,
      )
      .join("") || "<p>履歴はありません</p>",
  );
  filterLogs();
  S.logsBefore = r.before;
}
