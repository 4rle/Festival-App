import scanTools from './scan-coordinator.cjs';
import jsQR from "jsqr";
import { syncColorTabs } from "./color-tabs.js";
import {
  S,
  $,
  $$,
  esc,
  list,
  btn,
  input,
  select,
  check,
  empty,
  unit,
  statuses,
  time,
  topbar,
  effectiveNotice,
  modal,
  closeModal,
  confirmAction,
  api,
  mutate,
  toast,
  poll,
  params,
  uid,
  icon,
  menuButton,
} from "./client.js";
let cameraStream = null,
  cameraTimer = null,
  scanGeneration = 0,
  hidBuffer = null,
  hidTimer = null;
export async function adminPage() {
  if (!S.festivalId) {
    $("#app").innerHTML =
      topbar() + empty("Monitorで文化祭を選び、係員画面のURLを開いてください");
    return;
  }
  S.pid = sessionStorage.getItem(`staff:${S.festivalId}:${S.env}`) || "";
  S.adminTab = "tickets";
  S.queueFilter = "active";
  S.selection.clear();
  S.scanDirection =
    sessionStorage.getItem(`direction:${S.festivalId}:${S.env}`) || "enter";
  S.hidEnabled = false;
  S.pauseReader = pauseReader;
  S.handlers.staffView = (b) => setDirection(b.dataset.direction);
  S.handlers.returnQueue = () => {pauseReader();window.scrollTo(0,0);};
  S.handlers.readerSection = () => {
    $("#scannerPanel").focus({preventScroll:true});
    $("#scannerPanel").scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});
  };
  S.handlers.staffLogout = async () => {
    scanGeneration++;
    stopCamera();
    S.hidEnabled = false;
    await api("staffLogout");
    sessionStorage.removeItem(`staff:${S.festivalId}:${S.env}`);
    S.pid = "";
    renderLogin();
  };
  S.handlers.ticketOperation = async (b) => {
    const t = S.adminTickets.find((t) => t.id === b.dataset.id);
    const op = b.dataset.op;
    if (op === "people") {
      modal(
        "組の人数を変更",
        `<form data-form="changePeople">${input("人数", "people", t.people, "number", `min="1" max="${S.queue.project.maxPeople}"`)}<button type="submit" class="primary">変更</button></form>`,
      );
      S.forms.changePeople = async (d) => {
        await perform(t, "people", { people: Number(d.people) });
        closeModal();
      };
      return;
    }
    if (op === "restore" || op === "cancel") {
      confirmAction(
        op === "restore" ? "退場済み券を復帰" : "整理券を取消",
        `${t.id} を${op === "restore" ? "入場中へ戻します。元の退場履歴は残ります。" : "取り消します。"}`,
        () =>
          perform(t, op === "restore" ? "enter" : op, {
            explicitRestore: op === "restore",
          }),
      );
      return;
    }
    await perform(t, op);
  };
  S.handlers.clearSelection = () => { S.selection.clear(); renderTable(); };
  S.handlers.bulk = async (b) => {
    const ids = [...S.selection];
    const op = b.dataset.op;
    if (!ids.length) { toast("整理券を選択してください"); return; }
    if (op === "cancel") {
      confirmAction("選択した整理券を取り消す", `${ids.length}枚を取り消します。元には戻せません。`, () => applyBulk(op, ids));
      return;
    }
    await applyBulk(op, ids);
  };
  S.handlers.bulkMore = () => {
    if (!S.selection.size) { toast("整理券を選択してください"); return; }
    const ids = [...S.selection];
    modal("選択した整理券の操作", '<p>'+ids.length+'枚を選択中</p><div class="actions">'+(S.scanDirection==='enter' ? btn('保留にする','bulkExtra','data-op="hold"')+btn('保留を解除する','bulkExtra','data-op="release"') : '')+(ids.length===1 && S.queue.project.unit==='groups' ? btn('組の人数を変更','bulkPeople') : '')+'</div>');
    S.handlers.bulkExtra = async button => { closeModal(); await applyBulk(button.dataset.op, ids); };
    S.handlers.bulkPeople = () => S.handlers.ticketOperation({dataset:{id:ids[0],op:'people'}});
  };
  S.handlers.queueFilter = async (b) => {
    S.queueFilter = b.dataset.filter;
    S.historyBefore = null;
    if (S.queueFilter === "history") await history();
    else renderTable();
  };
  S.handlers.searchDesk = () => modal("整理券を検索", '<form data-form="adminSearch">'+input('整理券番号','ticketId','','text','required')+'<button type="submit" class="primary">検索</button></form>');
  S.handlers.moreHistory = history;
  S.handlers.call = async () => {
    await mutate("call", { projectId: S.pid });
    await refreshQueue();
  };
  S.handlers.startCamera = startCamera;
  S.handlers.stopCamera = stopCamera;
  S.handlers.toggleHid = () => {
    S.hidEnabled = !S.hidEnabled;
    $("#hidLabel").textContent = S.hidEnabled
      ? "外付けリーダー：受付中（F9 → QR → Enter）"
      : "外付けリーダー：停止";
  };
  S.handlers.copyLast = async () => {
    if (!S.lastPaper) return;
    await navigator.clipboard.writeText(S.lastPaper.id);
    toast("番号をコピーしました");
  };
  S.onRecovered = (operation, result) => {
    if (
      operation.action === "issuePaper" &&
      operation.data.projectId === S.pid &&
      result?.ticket
    )
      showPaperTicket(result.ticket);
  };
  S.forms.paper = async (d) => {
    if (S.paperIssuing || $('[data-form=paper]')?.dataset.blocked==='true') return;
    S.paperIssuing = true;
    paperProgress("発券を確認しています…", "processing");
    try {
      const r = await mutate("issuePaper", {
        projectId: S.pid,
        people: Number(d.people || 1),
        immediate: d.immediate,
      });
      showPaperTicket(r.ticket);
    } catch (e) {
      paperProgress(
        e.pending
          ? "発券の結果を確認できませんでした。右上メニューの「操作結果を確認」から確認してください。"
          : "発券できませんでした。入力・受付状態を確認してください。",
        "error",
      );
      throw e;
    } finally {
      S.paperIssuing = false;
    }
    await refreshQueue().catch(() =>
      toast("発券は完了しました。一覧の再読込みをお待ちください。", true),
    );
  };
  S.forms.scanManual = async (d,form) => {
    clearReaderInput();
    if (!readerBlocked() && d.qr.trim()) await enqueueScan(d.qr);
  };
  S.forms.adminSearch = async (d) => {
    const r = await api("search", { projectId: S.pid, ticketId: d.ticketId });
    modal(
      "整理券の状態",
      `<h3>${esc(r.ticket.id)} · ${esc(statuses[r.ticket.status])}</h3><p>前に ${r.ticket.ahead}${unit(r.ticket.unit)} · 目安 ${r.ticket.waitMinutes}分</p>`,
    );
  };
  window.addEventListener("keydown", hidCapture, true);
  S.refresh = refreshQueue;
  if (S.env !== "live" && params.get("testCode") && params.get("project")) {
    const code = params.get("testCode");
    params.delete("testCode");
    window.history.replaceState(null, "", location.pathname + "?" + params.toString());
    await api("staffLogin", { projectId: params.get("project"), code });
    S.pid = params.get("project");
    sessionStorage.setItem("staff:" + S.festivalId + ":" + S.env, S.pid);
  }
  if (S.pid) {
    try {
      await loadPublic();
      renderShell();
      await refreshQueue();
    } catch (e) {
      if (["functions/permission-denied", "functions/unauthenticated"].includes(e.code)) renderLogin();
      else throw e;
    }
  } else renderLogin();
  poll(async () => {
    if (S.pid) await refreshQueue();else return false;
  }, 15000);
}
async function loadPublic() {
  try {
    S.public = await api("public");
    S.content = S.public.content;
  } catch {
    S.public = null;
  }
}
function renderLogin() {
  $("#app").innerHTML =
    topbar() +
    `<main class="wrap"><div class="card login"><div class="eyebrow">STAFF DESK</div><h1>係員ログイン</h1><p class="muted">担当する企画と、Monitorで発行されたパスワードを入力してください。</p><form data-form="staffLogin"><div class="fields">${input("企画ID", "projectId", params.get("project") || "", "text", 'required placeholder="A"')}${input("パスワード", "code", "", "password", "required")}</div><button type="submit" class="primary">ログイン</button></form></div></main>`;
  S.forms.staffLogin = async (d) => {
    await api("staffLogin", d);
    S.pid = d.projectId;
    sessionStorage.setItem(`staff:${S.festivalId}:${S.env}`, S.pid);
    await loadPublic();
    renderShell();
    await refreshQueue();
  };
}
function renderShell() {
  document.body.dataset.direction=S.scanDirection;
  $("#app").innerHTML = `<main class="staff-main"><h1 class="visually-hidden">${esc(S.content?.projects?.[S.pid]?.name||S.pid)}の受付</h1><div id="staffNotice"></div><section class="staff-dashboard" aria-label="受付の操作"><section class="card staff-queue-tile"><div class="tile-heading"><h2 id="queueHeading">入場待ち</h2><span id="selectionCount" role="status">0枚選択</span></div><button type="button" class="queue-reader-link" data-act="readerSection" aria-controls="scannerPanel">${icon("qr")}<span id="readerShortcut">入場QRを読む</span></button><div id="queueOccupancy" class="queue-occupancy"></div><p id="nextCall" class="next-call" aria-live="polite">受付情報を取得しています</p><div id="queueToolbar" class="queue-toolbar" aria-label="選択した整理券の操作"></div><p class="queue-instruction">行をタップして選択し、上のボタンで操作できます。</p><div id="queueTable" class="table-wrap"></div></section>
  <section class="card staff-capacity-tile"><p class="eyebrow">ただいまの入場人数</p><h2>現在の収容状況</h2><div id="capacitySummary"></div><p class="muted">空き枠ができると次の方を自動で呼び出します。</p></section>
  <form class="card staff-paper-tile" data-form="paper"><div><p class="eyebrow">PAPER TICKET</p><h2>紙の整理券を発行</h2><p class="muted">発行した番号を紙の整理券に書き写してください。</p></div><div id="paperPeople"></div>${check('発行してすぐに入場させる','immediate',false)}<button class="primary paper-issue-button" type="submit">紙券を発行</button><div id="paperReceipt" class="paper-receipt is-empty" role="status" aria-live="polite" aria-atomic="true"><p id="paperReceiptLabel">発行した番号</p><div id="lastTicket" class="paper-ticket-number">—</div><p id="paperTicketDetails">ここに番号が大きく表示されます</p><p id="paperPrevious" hidden></p></div><div class="actions">${btn('番号をコピー','copyLast','disabled','small')}</div></form></section>
  <section id="scannerPanel" tabindex="-1" class="staff-scanner" aria-label="QRコード読取り"><div class="scanner-intro"><p class="eyebrow">SCAN & GO</p><h2><span id="readerDirection">${S.scanDirection==='enter'?'入場':'退場'}</span>用QRリーダー</h2><p class="muted">整理券のQRを枠に合わせてください</p></div><div class="actions scanner-camera-actions">${btn('カメラを開始','startCamera','','primary')}${btn('停止','stopCamera')}</div><p id="cameraHelp" class="notice" hidden>設定後に「カメラを開始」を押してください。カメラが使えない場合は、番号を確認し、上の一覧から入退場を操作できます。 <button type="button" data-act="returnQueue">一覧へ</button></p><div class="scanner-feedback"><div class="reader-result" id="scanResult" role="status" aria-live="polite">整理券のQRを読み取ってください</div></div><div class="camera-shell"><video id="camera" muted playsinline></video><div class="camera-reticle" aria-hidden="true">${icon('qr')}</div><span class="camera-hint">カメラを開始するとここに映ります</span></div><form data-form="scanManual" class="scanner-input"><div class="fields">${input('専用入力欄（QR文字列／リーダー入力）','qr','','text','autocomplete="off" required placeholder="QR文字列を入力"')}</div><button type="submit" disabled>読み取ったQRを処理</button></form><p class="muted text-small">外付けリーダーはメニューからONにできます。先頭F9・末尾Enterに設定してください。</p><div id="scanLog" role="region" class="reader-log" aria-label="QR読取り履歴"></div></section><span id="connection" class="visually-hidden">接続済み</span></main>
  <nav class="staff-bottom-nav" aria-label="係員メニュー">${menuButton()}<button type="button" data-act="staffView" data-direction="enter" aria-pressed="false">${icon('enter')}<span>入場用</span></button><button type="button" data-act="staffView" data-direction="exit" aria-pressed="false">${icon('exit')}<span>退場用</span></button></nav>`;
  S.lastPaper=null;
  try {const previous=JSON.parse(sessionStorage.getItem(paperStorageKey())||'null');if(previous?.id)showPaperTicket(previous,true);}catch{}
  const manual=$('[data-form=scanManual]');
  manual.elements.qr.oninput=()=>{manual.querySelector('button[type=submit]').disabled=!manual.elements.qr.value.trim()};
  setDirection(S.scanDirection,false);
}
function setDirection(direction,notify=true) {
  if(!['enter','exit'].includes(direction))return;
  if(S.scanDirection!==direction){scanGeneration++;clearReaderInput();stopCamera();if($('#cameraHelp'))$('#cameraHelp').hidden=true;clearTimeout(S.toastTimer);if($('#scanResult')){$('#scanResult').className='reader-result';$('#scanResult').textContent='整理券のQRを読み取ってください';}}
  S.scanDirection=direction;
  document.body.dataset.direction=direction;
  sessionStorage.setItem('direction:'+S.festivalId+':'+S.env,direction);
  syncColorTabs($('.staff-bottom-nav'), direction);
  const project=S.content?.projects?.[S.pid]?.name||S.pid;
  $('#queueHeading').textContent = project+' · '+(direction === 'enter' ? '入場待ち' : '入場中');
  $('#readerShortcut').textContent = direction === 'enter' ? '入場QRを読む' : '退場QRを読む';
  $('#nextCall').hidden = direction === 'exit';
  if($('#readerDirection'))$('#readerDirection').textContent=project+' · '+(direction==='enter'?'入場':'退場');
  if($('.staff-paper-tile'))$('.staff-paper-tile').hidden=direction==='exit';
  if($('.staff-capacity-tile'))$('.staff-capacity-tile').hidden=direction==='enter';
  S.selection.clear();
  if(notify){S.queueFilter=direction==='exit'?'inside':'active';if(S.queue?.effective.running){S.adminTickets=S.queue.tickets||[];S.historyBefore=null;renderTable();}toast((direction==='enter'?'入場':'退場')+'用に切り替えました');}
}
function paperStorageKey() {
  return `lastPaper:${S.festivalId}:${S.env}:${S.pid}:${S.auth.currentUser.uid}`;
}
function paperProgress(message, state) {
  const panel = $("#paperReceipt");
  if (!panel) return;
  panel.className = `paper-receipt is-${state}`;
  $("#paperReceiptLabel").textContent = message;
  $("#paperTicketDetails").textContent = S.lastPaper
    ? "表示中の番号は前回のものです。今回の番号として書かないでください。"
    : "番号の確定をお待ちください。";
  $("[data-act=copyLast]").disabled = true;
}
function showPaperTicket(ticket, restored = false) {
  const panel = $("#paperReceipt");
  if (!panel) return;
  const previous = S.lastPaper?.id;
  S.lastPaper = {
    id: ticket.id,
    people: ticket.people,
    unit: ticket.unit,
    status: ticket.status,
    issuedAtMs: ticket.issuedAtMs,
  };
  sessionStorage.setItem(paperStorageKey(), JSON.stringify(S.lastPaper));
  panel.className = `paper-receipt ${restored ? "is-restored" : "is-confirmed"}`;
  $("#paperReceiptLabel").textContent = restored
    ? "前回確認した発行番号（再読込み前）"
    : "紙にこの番号を書いてください";
  $("#lastTicket").textContent = ticket.id;
  $("#paperTicketDetails").textContent =
    `${ticket.unit === "people" ? "1人分" : `1組・${ticket.people}人`} ／ ${ticket.status === "inside" ? "発行時に入場処理済み" : "発行完了"} ／ ${time(ticket.issuedAtMs)}`;
  $("#paperPrevious").hidden = !previous || previous === ticket.id || restored;
  $("#paperPrevious").textContent = previous ? `前の発行番号：${previous}` : "";
  $("[data-act=copyLast]").disabled = false;
  if (!restored) panel.scrollIntoView({ block: "nearest" });
}
async function refreshQueue() {
  if (!S.pid) return;
  const q = await api("queue", { projectId: S.pid });
  S.queue = q;
  const notice = $("#staffNotice");
  if (!notice) return;
  notice.innerHTML = effectiveNotice(q.effective);
  const paper=$('[data-form=paper]'),enabled=!!(q.effective.running && q.project?.paperOpen && !q.status?.carry);
  paper.dataset.blocked=String(!enabled);
  const issue=paper.querySelector('.paper-issue-button');
  issue.disabled=!enabled||!!S.paperIssuing;
  issue.textContent=enabled?'紙券を発行':'紙券の新規受付は停止中';
  if (!q.effective.running) {
    $("#nextCall").textContent = "受付は停止中です";
    $("#queueTable").innerHTML = empty(q.effective.reason);
    $("#queueOccupancy").textContent = "受付は停止中です";
    $("#queueToolbar").innerHTML = "";
    $("#capacitySummary").innerHTML = '<div class="big">—</div>';
    stopCamera();
    return;
  }
  if (!$("#paperPeople").dataset.initialized) {
    $("#paperPeople").innerHTML =
      q.project.unit === "groups"
        ? `<div class="fields">${input("組の人数", "people", 1, "number", `min="1" max="${q.project.maxPeople}" required`)}</div>`
        : '<p>人数方式：1枚につき1人</p><input type="hidden" name="people" value="1">';
    $("#paperPeople").dataset.initialized = "1";
  }
  const s = q.status;
  $("#queueOccupancy").innerHTML = '<strong>入場中 '+s.inside+unit(s.unit)+'</strong><span>定員 '+s.capacity+unit(s.unit)+' · 呼び出し予約 '+s.called+unit(s.unit)+'</span>';

  $("#nextCall").innerHTML = s.calledIds?.length ? "呼出し中 <strong>"+esc(s.calledIds.join(" / "))+"</strong>" : "呼出し待ちの整理券はありません";
  $("#capacitySummary").innerHTML =
    `<div class="big">${s.inside}<small> / ${s.capacity}${unit(s.unit)} 入場中</small></div><div class="meta">呼出し予約 ${s.called}${unit(s.unit)} · 待機 ${s.waiting}${unit(s.unit)} · ${s.waitMinutes ?? "—"}分</div>${s.overCapacityBy ? `<div class="notice warn">定員を${s.overCapacityBy}${unit(s.unit)}超過しています</div>` : ""}${s.carry ? '<div class="notice warn">前の期間の残券があります。Monitorで確認してください。</div>' : ""}`;
  if (S.queueFilter !== "history") {
    S.adminTickets = q.tickets || [];
    renderTable();
  }
}
async function applyBulk(operation, ids) {
  if (S.bulkBusy) return;
  S.bulkBusy = true;
  updateSelection();
  const errors = [];
  let processed = 0;
  try {
    if (operation === "call") {
      const result = await mutate("call", { projectId: S.pid, ticketIds: ids });
      ids.forEach(id => S.selection.delete(id));
      processed = ids.length;
      if (result.displacedIds?.length) toast(result.displacedIds.join(' / ')+' を待機に戻しました');
    } else {
      for (const id of ids) {
        try {
          await mutate("ticketAction", { projectId: S.pid, ticketId: id, operation });
          S.selection.delete(id);
          processed++;
        } catch (e) { errors.push(id+': '+e.message); }
      }
    }
    await refreshQueue();
    toast(errors.length ? errors.join('\n') : processed+'枚を処理しました', !!errors.length);
  } finally { S.bulkBusy = false; updateSelection(); }
}
function visibleQueueTickets() {
  const states = S.scanDirection === 'exit' ? ['inside'] : ['waiting','called','held'];
  return (S.adminTickets || []).filter(t => states.includes(t.status));
}
function updateSelection() {
  const tickets = visibleQueueTickets();
  const visibleIds = new Set(tickets.map(t=>t.id));
  for (const id of S.selection) if (!visibleIds.has(id)) S.selection.delete(id);
  const selected = tickets.filter(t=>S.selection.has(t.id));
  const toolbar = $('#queueToolbar');
  if (!toolbar) return;
  $('#selectionCount').textContent = selected.length+'枚選択';
  const none = !selected.length || S.bulkBusy;
  const enter = S.scanDirection !== 'exit';
  const exitLabel = selected.length === 1 ? selected[0].id + ' を退場' : selected.length ? selected.length + '枚を退場' : '退場';
  toolbar.innerHTML = (enter ? btn('呼び出し','bulk','data-op="call" '+(none?'disabled':''),'small')+btn('入場','bulk','data-op="enter" '+(none||selected.some(t=>t.status!=='called')?'disabled':''),'primary small')+btn('取り消し','bulk','data-op="cancel" '+(none?'disabled':''),'small danger') : btn(exitLabel,'bulk','data-op="exit" '+(none?'disabled':''),'primary small'))+btn('その他','bulkMore',none?'disabled':'','small')+btn('選択解除','clearSelection',none?'disabled':'','small ghost');
  for (const row of $$('#queueTable [data-ticket-row]')) {
    const active = S.selection.has(row.dataset.ticketRow);
    row.classList.toggle('is-selected',active);
    row.setAttribute('aria-selected',String(active));
    row.querySelector('input[type=checkbox]').checked=active;
  }
}
function renderTable() {
  const tickets = visibleQueueTickets();
  $('#queueTable').innerHTML = tickets.length
    ? `<table aria-label="${S.scanDirection==='exit'?'入場中':'未入場'}の整理券"><thead><tr><th>選択</th><th>番号</th><th>状態</th><th>人数</th><th>順番</th></tr></thead><tbody>${tickets.map(t=>`<tr data-ticket-row="${esc(t.id)}" tabindex="0" aria-selected="false"><td class="queue-select"><input type="checkbox" data-select-ticket="${esc(t.id)}" aria-label="${esc(t.id)}を選択"></td><td class="queue-number"><strong>${esc(t.id)}</strong><br><small>${t.kind==='paper'?'紙':'デジタル'}</small></td><td class="queue-state"><span class="queue-status status-${t.status}">${esc(statuses[t.status])}</span></td><td class="queue-people">${t.unit==='people'?'1人':t.people+'人'}</td><td class="queue-order" data-label="順番の調整">${S.scanDirection==='enter'&&t.status==='waiting'?'<div class="reorder-actions">'+opButton('1つ後ろ',t,'back')+opButton('最後尾',t,'last')+'</div>':'—'}</td></tr>`).join('')}</tbody></table>`
    : empty(S.scanDirection==='exit'?'現在、入場中の整理券はありません':'未入場の整理券はありません');
  for (const row of $$('#queueTable [data-ticket-row]')) {
    const toggle = () => { const id=row.dataset.ticketRow; S.selection.has(id)?S.selection.delete(id):S.selection.add(id); updateSelection(); };
    row.onclick=e=>{ if(e.target.closest('button,a,input,select,summary'))return; toggle(); };
    row.onkeydown=e=>{ if(e.target!==row || ![' ','Enter'].includes(e.key))return; e.preventDefault();toggle(); };
    row.querySelector('input').onchange=toggle;
  }
  updateSelection();
}
const opButton = (label, t, op) =>
  btn(
    label,
    "ticketOperation",
    `data-id="${esc(t.id)}" data-op="${op}"`,
    "small",
  );
async function perform(t, operation, more = {}) {
  await mutate("ticketAction", {
    projectId: S.pid,
    ticketId: t.id,
    operation,
    ...more,
  });
  toast(`${t.id} を更新しました`);
  if (S.queueFilter === "history") {
    S.historyBefore = null;
    await history();
  } else await refreshQueue();
}
async function history() {
  const r = await api("history", {
    projectId: S.pid,
    before: S.historyBefore || undefined,
  });
  S.adminTickets = S.historyBefore
    ? [...S.adminTickets, ...r.tickets]
    : r.tickets;
  S.historyBefore = r.before;
  renderTable();
}
function result(message, kind) {
  clearTimeout(S.toastTimer);
  const el = $("#scanResult");
  if (el) {
    el.hidden = false;el.scrollTop=0;
    el.className = `reader-result scan-result-fixed ${kind}`;
    el.textContent = (S.content?.projects?.[S.pid]?.name||S.pid)+' · '+message;
  }
  const log = $("#scanLog");
  if (log) {
    const line = document.createElement("div");
    line.textContent = new Date().toLocaleTimeString() + " " + message;
    log.prepend(line);
    while (log.children.length > 20) log.lastChild.remove();
  }
  if (kind === "ok" || kind === "error") {
    try {
      const ctx = new AudioContext(),
        osc = ctx.createOscillator(),
        gain = ctx.createGain();
      osc.frequency.value = kind === "ok" ? 880 : 220;
      gain.gain.value = 0.06;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.12);
      osc.onended = () => ctx.close();
    } catch {}
  }
}
const frameLatch=scanTools.createFrameLatch();
const enqueueScan=scanTools.createScanCoordinator({
  context:()=>JSON.stringify([scanGeneration,S.pid,S.scanDirection]),
  pending:ctx=>result(`${JSON.parse(ctx)[2]==='enter'?'入場':'退場'}を確認中…`,'pending'),
  execute:(qr,ctx)=>{const [,projectId,direction]=JSON.parse(ctx);return mutate('scan',{projectId,qr,direction,requestId:uid()});},
  success:(r,ctx)=>result(`${r.ticket.id} ${JSON.parse(ctx)[2]==='enter'?'入場':'退場'}${r.changed?'完了':'済み（二重処理なし）'}`,'ok'),
  failure:e=>result(e.message,e.pending?'pending':'error'),
  refresh:refreshQueue,
  refreshFailure:()=>{if($('#connection'))$('#connection').textContent='処理は完了しました。待ち列の再読込みを待っています';},
});
function hidCapture(e) {
  if (!S.pid || !S.hidEnabled || readerBlocked()) {hidBuffer=null;return;}
  if (e.key === "F9") {
    e.preventDefault();
    e.stopImmediatePropagation();
    hidBuffer = "";
    clearTimeout(hidTimer);
    hidTimer = setTimeout(() => (hidBuffer = null), 2500);
    return;
  }
  if (hidBuffer === null) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.key === "Escape") {
    hidBuffer = null;
    return;
  }
  if (e.key === "Enter") {
    const qr = hidBuffer;
    hidBuffer = null;
    clearTimeout(hidTimer);
    enqueueScan(qr);
    return;
  }
  if (e.key.length === 1) hidBuffer += e.key;
  if (hidBuffer.length > 1500) hidBuffer = null;
}
let cameraSession=0;
function readerBlocked(){
  return document.hidden || !!document.querySelector('dialog[open]') || !S.pid;
}
function clearReaderInput(){
  hidBuffer=null;
  clearTimeout(hidTimer);
  const form=$('[data-form=scanManual]');
  if(form){form.elements.qr.value='';form.querySelector('button[type=submit]').disabled=true;}
}
function pauseReader(){
  clearReaderInput();
  const wasActive=cameraStream || $('[data-act=startCamera]')?.getAttribute('aria-busy')==='true';
  stopCamera();
  if(wasActive && $('#scanResult'))$('#scanResult').textContent='読取り停止中。枠を空にして再開してください。';
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pauseReader()});
document.addEventListener('toggle',e=>{if(e.target.matches('dialog[open]'))pauseReader()},true);
async function startCamera() {
  stopCamera();
  if (!navigator.mediaDevices?.getUserMedia)
    throw Error("カメラはlocalhostまたはHTTPSで開いてください");
  const session=cameraSession,button=$('[data-act=startCamera]');
  $('#cameraHelp').hidden=true;
  button.setAttribute('aria-busy','true');
  try {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "environment" },
    audio: false,
  });
  if(session!==cameraSession||readerBlocked()){stream.getTracks().forEach(t=>t.stop());if(session===cameraSession)stopCamera();return;}
  cameraStream=stream;
  const video = $("#camera");
  video.srcObject = cameraStream;
  await video.play();
  if(session!==cameraSession)return;
  button.hidden=true;
  $('#scanResult').className='reader-result';
  let armed=false, blank=0;
  $('#scanResult').textContent='読取り準備中。いったんQRを枠から外してください。';
  $(".camera-shell").classList.add("is-streaming");
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  cameraTimer = setInterval(() => {
    if(session!==cameraSession)return;
    const rect=video.getBoundingClientRect();
    if(readerBlocked()||rect.bottom<=0||rect.top>=innerHeight){pauseReader();return;}
    if(!video.videoWidth)return;
    canvas.width = Math.min(900, video.videoWidth);
    canvas.height = Math.round(
      (video.videoHeight * canvas.width) / video.videoWidth,
    );
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(frame.data, frame.width, frame.height, {
      inversionAttempts: "dontInvert",
    });
    if(!armed){
      blank=code?.data?0:blank+1;
      if(blank>=2){armed=true;$('#scanResult').textContent='読取り中 · 整理券のQRをかざしてください';}
      return;
    }
    if (frameLatch.read(code?.data) && !readerBlocked()) enqueueScan(code.data);
  }, 350);
  }catch(error){
    if(session!==cameraSession)return;
    stopCamera();
    const why={NotAllowedError:'サイト設定でカメラを許可してください。',NotFoundError:'カメラが見つかりません。',NotReadableError:'他のアプリで使用中のカメラを閉じてください。'};
    result(why[error.name]||'カメラを開始できませんでした。','error');
    $('#cameraHelp').hidden=false;
  }
}
function stopCamera() {
  cameraSession++;
  const start=$('[data-act=startCamera]');
  if(start){start.hidden=false;start.removeAttribute('aria-busy');}
  if($('#camera'))$('#camera').srcObject=null;
  if(cameraStream && $('#scanResult')){
    $('#scanResult').className='reader-result';
    $('#scanResult').textContent='カメラを停止しました';
  }
  frameLatch.reset();
  clearInterval(cameraTimer);
  cameraStream?.getTracks().forEach((t) => t.stop());
  cameraStream = null;
  $(".camera-shell")?.classList.remove("is-streaming");
}
window.addEventListener("pagehide", pauseReader);
