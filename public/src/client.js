import { createMenuIsland } from './fullscreen-menu.js';
import { materialSelect as select } from './material-select.js';
export { select };
import { initializeApp } from "firebase/app";
import {
  getAuth,
  connectAuthEmulator,
  signInAnonymously,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  sendEmailVerification,
} from "firebase/auth";
import {
  getFunctions,
  connectFunctionsEmulator,
  httpsCallable,
} from "firebase/functions";
import QRCode from "qrcode";
export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const clone = (x) => JSON.parse(JSON.stringify(x));
export const list = (x) => (Array.isArray(x) ? x : Object.values(x || {}));
export const uid = () => crypto.randomUUID();
export const params = new URLSearchParams(location.search);
export const S = {
  page: params.get("view") || document.body.dataset.page || "index",
  festivalId: params.get("f") || "",
  env: params.get("env") || "live",
  tab: "congestion",
  section: "overview",
  preview: params.get("preview") === "1",
  content: null,
  public: null,
  monitor: null,
  pid: "",
  tickets: [],
  knownIds: [],
  selection: new Set(),
  handlers: {},
  forms: {},
  timers: [],
  dirty: false,
};
export const local = ["localhost", "127.0.0.1", "[::1]"].includes(
  location.hostname,
);
export const statuses = {
  waiting: "待機中",
  called: "呼出し中",
  held: "保留中",
  inside: "入場中",
  completed: "退場済み",
  cancelled: "取消済み",
};
export const unit = (x) => (x === "people" ? "人" : "組");
export const time = (x) =>
  x
    ? new Intl.DateTimeFormat("ja-JP", {
        timeZone:
          S.public?.meta?.timezone || S.monitor?.meta?.timezone || "Asia/Tokyo",
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(x))
    : "—";
export function toast(message, error = false) {
  const dialog = $('#modal'), page = $('#toast'), scanner=$('#scanResult');
  const scannerVisible=S.page==='admin' && scanner && $('#scannerPanel').getBoundingClientRect().top<innerHeight && $('#scannerPanel').getBoundingClientRect().bottom>80;
  const target=dialog.open?$('.dialog-status',dialog):scannerVisible?scanner:page;
  clearTimeout(S.toastTimer);
  page.textContent='';
  const status=$('.dialog-status',dialog);if(status)status.textContent='';
  target.textContent=message;
  target.classList.toggle('error',error);
  if(target===scanner){target.classList.remove('ok','pending');}
  S.toastTimer=setTimeout(()=>{if(target.textContent===message){target.textContent=target===scanner?'整理券のQRを読み取ってください':'';target.classList.remove('error');}},7000);
}
export function err(e) {
  console.error(e);
  toast(e.message || "操作に失敗しました", true);
}
export const empty = (text) => `<div class="empty">${esc(text)}</div>`;
export const btn = (text, act, extra = "", cls = "") =>
  `<button type="button" class="${cls}" data-act="${act}" ${extra}>${esc(text)}</button>`;
export const input = (label, name, value = "", type = "text", extra = "") =>
  `<label class="field">${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
export const area = (label, name, value = "", extra = "") =>
  `<label class="field wide">${esc(label)}<textarea name="${name}" ${extra}>${esc(value)}</textarea></label>`;
export const check = (label, name, value) =>
  `<label class="check"><input type="checkbox" name="${name}" ${value ? "checked" : ""}>${esc(label)}</label>`;
export const formData = (form) => {
  const data = Object.fromEntries(new FormData(form));
  for (const e of $$("input[type=checkbox]", form)) data[e.name] = e.checked;
  return data;
};
export function modal(title, html, { kind = "default" } = {}) {
  S.pauseReader?.();
  const d = $("#modal");
  if (!d.open) {
    const previous = document.activeElement;
    d.addEventListener("close", () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    }, { once: true });
  }
  delete d.dataset.edited;
  d.dataset.kind = kind;
  d.setAttribute("aria-label", title);
  d.innerHTML = `<div class="dialog-head"><h2>${esc(title)}</h2>${btn("閉じる", "closeModal", "", "ghost")}</div><div class="dialog-status" role="status" aria-live="polite"></div><div class="dialog-body">${html}</div>`;
  $("#toast").textContent = "";
  if (!d.open) d.showModal();
  $(".dialog-body", d).scrollTop = 0;
  return d;
}
export function closeModal() {
  $("#modal").close();
}
export function confirmAction(title, body, fn) {
  modal(
    title,
    `<p>${esc(body)}</p><div class="actions">${btn("実行する", "confirmAction", "", "primary")}${btn("戻る", "closeModal")}</div>`,
  );
  S.handlers.confirmAction = async () => {
    closeModal();
    await fn();
  };
}
const appRevision = new URL(import.meta.url).searchParams.get("v") || "tiles-20261015";
export function appUrl(value) {
  const url = new URL(value, location.origin);
  url.searchParams.set("v", appRevision);
  return url.href;
}
export function link(page = "index", more = {}) {
  const u = new URL(
    page === "index"
      ? `/f/${S.public?.meta?.schoolId || S.monitor?.meta?.schoolId}/${S.public?.meta?.year || S.monitor?.meta?.year}`
      : `/${page}.html`,
    S.share?.origin || location.origin,
  );
  u.searchParams.set("f", S.festivalId);
  u.searchParams.set("v", appRevision);
  if (S.env !== "live") u.searchParams.set("env", S.env);
  for (const [k, v] of Object.entries(more))
    if (v !== undefined) u.searchParams.set(k, v);
  if (S.share?.accessKey) u.hash = "phone-key=" + S.share.accessKey;
  return u.href;
}
export function contextLabel() {
  const m = S.public?.meta || S.monitor?.meta;
  return m
    ? `${m.schoolName} / ${m.year} / ${m.name}`
    : "文化祭案内・受付サービス";
}
export function topbar(right = "") {
  if (['index','admin'].includes(S.page) && !right) return '';
  return '<div class="utility-dock" aria-label="画面の操作">'+menuButton()+right+'</div>';
}
export function effectiveNotice(e) {
  return e && !e.running
    ? `<div class="notice warn">${esc(e.reason)}${e.next ? ` · 次の切替 ${esc(time(e.next))}` : ""}</div>`
    : e && !e.reception
      ? '<div class="notice warn">新規受付を停止しています。発行済みの券は引き続きご利用いただけます。</div>'
      : "";
}
export async function qrCanvas(text, target, maxSize = 320) {
  const canvas = document.createElement("canvas");
  canvas.className = "qr";
  const modules = QRCode.create(text, { errorCorrectionLevel: "M" }).modules.size + 8;
  const available = Math.min(320, maxSize, target.clientWidth || 320, document.documentElement.clientWidth - 64);
  const scale = Math.max(1, Math.floor(available / modules));
  await QRCode.toCanvas(canvas, text, {
    scale: scale * 2,
    margin: 4,
    errorCorrectionLevel: "M",
  });
  canvas.style.width = modules * scale + "px";
  canvas.style.height = modules * scale + "px";
  canvas.style.imageRendering = "pixelated";
  target.replaceChildren(canvas);
}
export const ticketQr = (t) =>
  "FEST1:" +
  btoa(
    JSON.stringify({
      f: S.festivalId,
      e: S.env,
      p: t.projectId,
      t: t.id,
      s: t.qrSecret,
    }),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
export function download(name, obj) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
let callable;
export async function init() {
  let config;
  if (local)
    config = {
      apiKey: "demo-local-key",
      authDomain: "demo-nisui-local.firebaseapp.com",
      projectId: "demo-nisui-local",
      databaseURL: "https://demo-nisui-local.firebaseio.com",
      appId: "1:1234567890:web:local",
    };
  else {
    const r = await fetch("/__/firebase/init.json", { cache: "no-store" });
    if (!r.ok) throw Error("Firebase設定を取得できません");
    config = await r.json();
  }
  const name =
    S.page === "monitor" || S.preview
      ? "festival-monitor"
      : S.page === "admin"
        ? "festival-staff"
        : "festival-visitor";
  const app = initializeApp(config, name);
  S.auth = getAuth(app);
  const functions = getFunctions(app, "us-central1");
  if (local) {
    if (config.projectId !== "demo-nisui-local")
      throw Error("ローカル接続先が不正です");
    connectAuthEmulator(S.auth, "http://127.0.0.1:9099", {
      disableWarnings: true,
    });
    connectFunctionsEmulator(functions, "127.0.0.1", 5001);
    document.title = "[LOCAL] 文化祭案内・受付";
  }
  callable = httpsCallable(functions, "festivalApi", { timeout: 60000 });
  await S.auth.authStateReady();
  if (S.page !== "monitor" && !S.preview && !S.auth.currentUser)
    await signInAnonymously(S.auth);
  if (!S.festivalId && location.pathname.startsWith("/f/")) {
    const [, , school, year] = location.pathname.split("/");
    S.festivalId = (await api("resolve", { school, year })).festivalId;
  }
  if (S.festivalId) {
    S.knownIds = JSON.parse(
      localStorage.getItem(`tickets:${S.festivalId}:${S.env}`) || "[]",
    );
    if (params.has("invite") && S.env !== "live") {
      await api("joinTest", { invite: params.get("invite") });
      params.delete("invite");
      history.replaceState(null, "", location.pathname + "?" + params);
    }
  }
}
export async function clearVisitorSession() {
  const user = S.auth?.currentUser;
  if (S.page !== 'index' || S.preview || !user?.isAnonymous) return;
  const keys = Object.keys(localStorage).filter(key =>
    key.startsWith('tickets:') || (key.startsWith('pending:') && key.split(':').at(-2) === user.uid));
  await signOut(S.auth);
  for (const key of keys) localStorage.removeItem(key);
  location.reload();
}
export async function api(action, data = {}) {
  const response = await callable({
    festivalId: S.festivalId,
    env: S.env,
    ...data,
    action,
  });
  return response.data;
}
export async function mutate(action, data = {}) {
  const requestId = data.requestId || uid();
  const payload = { ...data, requestId };
  const key = `pending:${S.festivalId}:${S.env}:${S.auth.currentUser.uid}:${requestId}`;
  localStorage.setItem(
    key,
    JSON.stringify({ action, data: payload, at: Date.now() }),
  );
  try {
    const result = await api(action, payload);
    localStorage.removeItem(key);
    return result;
  } catch (e) {
    if (
      [
        "functions/unavailable",
        "functions/deadline-exceeded",
        "functions/internal",
        "functions/unknown",
      ].includes(e.code)
    ) {
      try {
        const receipt = await api("receipt", { requestId });
        if (receipt.found) {
          localStorage.removeItem(key);
          return receipt.result;
        }
      } catch {}
      throw Object.assign(
        new Error(
          "処理が完了したか確認できませんでした。メニューの「操作結果を確認」から確認してください。",
        ),
        { pending: true, requestId },
      );
    }
    localStorage.removeItem(key);
    throw e;
  }
}
export function pending() {
  const prefix = `pending:${S.festivalId}:${S.env}:${S.auth.currentUser.uid}:`;
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix))
    .map((key) => ({ key, ...JSON.parse(localStorage.getItem(key)) }));
}
export function remember(t) {
  S.knownIds = [t.id, ...S.knownIds.filter((id) => id !== t.id)].slice(0, 30);
  localStorage.setItem(
    `tickets:${S.festivalId}:${S.env}`,
    JSON.stringify(S.knownIds),
  );
}
let menuIsland = null;
export function bind() {
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b || b.disabled) return;
    const fn = S.handlers[b.dataset.act];
    if (!fn) return;
    if (menuIsland?.isOpen && b.closest('#appMenuDialog') && ['searchDesk','pending','logout','menuStaffLogout'].includes(b.dataset.act))
      await menuIsland.close({restoreFocus:false});
    b.disabled = true;
    try {
      await fn(b, e);
    } catch (ex) {
      err(ex);
    } finally {
      b.disabled = false;
    }
  });
  document.addEventListener("submit", async (e) => {
    const f = e.target.closest("form[data-form]");
    if (!f) return;
    e.preventDefault();
    const fn = S.forms[f.dataset.form];
    if (!fn) return;
    const b = $("button[type=submit]", f);
    if(f.dataset.sending || f.dataset.blocked==='true' || (f.dataset.form==='scanManual' && b?.disabled))return;
    if (b) b.disabled = true;
    try {
      f.dataset.sending='true';
      await fn(formData(f), f);
    } catch (ex) {
      err(ex);
    } finally {
      if (b) b.disabled = f.dataset.form==='scanManual' ? !f.elements.qr.value.trim() : f.dataset.blocked==='true';
      delete f.dataset.sending;
    }
  });
  initAppearance();
  if (['index','admin'].includes(S.page))
    menuIsland = createMenuIsland({page:S.page,context:()=>esc(contextLabel()),system:systemMenu,onOpen:()=>{S.pauseReader?.();S.closeVenuePane?.()}});
  S.handlers.appMenu = appMenu;
  const editor=$('#modal');
  function markEdit(e){
    if(S.page==='monitor' && e.target.closest('form') && !e.target.closest('[data-form=login]'))editor.dataset.edited='1';
  }
  editor.addEventListener('input',markEdit);
  editor.addEventListener('change',markEdit);
  editor.addEventListener('click',e=>{if(e.target.closest('.add-period,.remove-period'))markEdit({target:editor.querySelector('form')||editor})},true);
  const discard=()=>{
    if(!editor.dataset.edited){closeModal();return;}
    const guard=document.createElement('dialog');
    guard.className='discard-dialog';
    guard.setAttribute('aria-label','編集中の変更');
    guard.innerHTML='<form method="dialog"><h2>変更を破棄しますか？</h2><p>まだ反映していない入力が失われます。</p><div class="actions"><button value="stay" autofocus>編集を続ける</button><button class="danger" value="discard">破棄して閉じる</button></div></form>';
    guard.onclose=()=>{if(guard.returnValue==='discard'){delete editor.dataset.edited;closeModal();}guard.remove()};
    document.body.append(guard);guard.showModal();
  };
  editor.addEventListener('cancel',e=>{if(editor.dataset.edited){e.preventDefault();discard()}});
  S.handlers.closeModal = discard;
  S.handlers.menuStaffLogout = async () => {closeModal();await S.handlers.staffLogout?.();};
  S.handlers.pending = () => {
    const ps = pending();
    const labels = {issueDigital:"整理券の取得",issuePaper:"紙の整理券の発行",ownAction:"整理券の取消",ticketAction:"整理券の状態変更",scan:"入退場の受付",call:"呼び出し",acknowledgeCarry:"前の期間の整理券の確認"};
    const explanation = '<p class="muted">通信が途切れるなどして、完了したか確認できなかった操作です。結果を確認し、完了していなければ同じ操作を再試行できます。</p>';
    modal(
      "操作結果の確認",
      explanation + (ps.length
        ? ps.map((p, i) => {
            const projectId = p.data.projectId;
            const projectName = (S.content || S.draft)?.projects?.[projectId]?.name || projectId;
            return `<div class="card"><h3>${esc(labels[p.action] || "操作の確認")}</h3><p>${esc([projectName,p.data.ticketId,time(p.at)].filter(Boolean).join(" · "))}</p>${btn("結果を確認・再試行", "retryPending", `data-index="${i}"`)}</div>`;
          }).join("")
        : '<p>確認が必要な操作はありません。</p>'),
    );
    S.handlers.retryPending = async (b) => {
      const p = ps[Number(b.dataset.index)];
      const result = await mutate(p.action, p.data);
      await S.onRecovered?.(p, result);
      closeModal();
      toast("操作結果を確認しました");
      await S.refresh?.();
    };
  };
  S.handlers.logout = async () => {
    await signOut(S.auth);
    location.href = appUrl("/monitor.html");
  };
}
export async function loginScreen(after) {
  $("#app").innerHTML =
    `<div class="card login"><div class="eyebrow">FESTIVAL MANAGEMENT</div><h1>運営にログイン</h1><p class="muted">学校・文化祭の準備から、当日の運営まで。</p><form data-form="login"><div class="fields">${input("メールアドレス", "email", "", "email", 'required autocomplete="username"')}${input("パスワード", "password", "", "password", 'required minlength="6" autocomplete="current-password"')}</div><div class="actions"><button type="submit" class="primary">ログイン</button>${btn("新規登録", "register")}${!local ? btn("Googleでログイン", "googleLogin") : ""}</div></form><p class="muted text-small mt-md">${local ? "Ownerアカウントは testOwner@example.com です。運営者はOwnerに登録されたメールアドレスを使ってください。" : "文化祭を作成するには、Ownerによるメールアドレスの登録が必要です。"}</p></div>`;
  S.forms.login = async (d) => {
    await signInWithEmailAndPassword(S.auth, d.email, d.password);
    await after();
  };
  S.handlers.register = async () => {
    const d = formData($("form[data-form=login]"));
    const result = await createUserWithEmailAndPassword(
      S.auth,
      d.email,
      d.password,
    );
    if (!local) await sendEmailVerification(result.user);
    toast("アカウントを作成しました");
    await after();
  };
  S.handlers.googleLogin = async () => {
    await signInWithPopup(S.auth, new GoogleAuthProvider());
    await after();
  };
}
export function poll(fn, ms = 15000) {
  let last=Date.now();
  const banner=document.createElement('aside');
  banner.className='sync-warning';banner.hidden=true;banner.setAttribute('role','status');
  document.body.append(banner);
  let busy = false;
  const tick = async () => {
    if (document.hidden || busy || ($("#modal").open && !$("#modal [data-issue-state]")) || menuIsland?.isOpen) return;
    busy = true;
    try {
      if(await fn()===false)return;
      last=Date.now();banner.hidden=true;S.updateIssue?.();
      $("#connection")?.replaceChildren(document.createTextNode("接続済み"));
    } catch (e) {
      S.updateIssue?.(true);
      banner.hidden=false;
      banner.innerHTML='<strong>更新停止中</strong> 最後の取得 '+new Date(last).toLocaleTimeString('ja-JP')+
        ' <button type="button">再試行</button>'+(S.page==='display'?'':' <button type="button" data-act="pending">操作結果を確認</button>');
      banner.querySelector('button').onclick=tick;
      if ($("#connection"))$("#connection").textContent = "通信を再試行しています";
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(tick, ms);
  S.timers.push(timer);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) tick();
  });
  return timer;
}

export const APP_VERSION = "4.15.0";
export function icon(name) {
  const paths={refresh:'<path d="M20 5v5h-5M19.7 10a8 8 0 1 0-.9 6"/>',menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',enter:'<path d="M14 4h6v16h-6M3 12h13m-5-5 5 5-5 5"/>',exit:'<path d="M10 4H4v16h6m3-13 5 5-5 5m-6-5h13"/>',qr:'<path d="M3 8V3h5m8 0h5v5m0 8v5h-5M8 21H3v-5M7 7h3v3H7zm7 0h3v3h-3zM7 14h3v3H7zm7 0h3v3h-3z"/>',down:'<path d="m6 9 6 6 6-6"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>'};
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[name]||paths.menu)+'</svg>';
}
export function menuButton() {if(['index','admin'].includes(S.page))return '';return '<button type="button" data-act="appMenu" class="dock-menu" aria-label="メニュー">'+icon('menu')+'<span>メニュー</span></button>';}
function initAppearance() {
  const apply=()=>{
    document.documentElement.dataset.appearance=localStorage.getItem('appearance')||'system';
    const meta=$('meta[name="theme-color"]');
    if(meta)meta.content=getComputedStyle(document.documentElement).getPropertyValue('--background').trim()||'#ffffff';
  };
  apply();
  document.addEventListener('change',e=>{if(e.target.name==='appearance'){localStorage.setItem('appearance',e.target.value);apply();}});
  window.addEventListener('storage',e=>{if(e.key==='appearance')apply();});
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change',apply);
}
function systemMenu() {
  const effective=S.queue?.effective||S.monitor?.effective||S.public?.effective;
  const status=!navigator.onLine?'オフライン':effective?.running?(effective.reception?'受付中':'新規受付を停止中'):effective?.reason||'接続済み';
  return '<dl class="system-info"><div><dt>バージョン</dt><dd>'+APP_VERSION+'</dd></div><div><dt>環境</dt><dd>'+esc(S.env==='live'?'本番':'テスト')+(local?' · ローカル':'')+'</dd></div><div><dt>動作状況</dt><dd>'+esc(status)+'</dd></div><div><dt>通信</dt><dd>'+esc($('#connection')?.textContent|| (navigator.onLine?'オンライン':'オフライン'))+'</dd></div></dl>'+select('外観','appearance',[['system','端末の設定に合わせる'],['light','ライト'],['dark','ダーク']],localStorage.getItem('appearance')||'system')+'<div class="menu-actions">'+(S.pid?btn('整理券を検索','searchDesk')+'<p id="hidLabel">外付けリーダー：'+(S.hidEnabled?'受付中':'停止')+'</p>'+btn('外付けリーダー ON / OFF','toggleHid'):'')+'<div class="operation-recovery">'+btn('操作結果を確認','pending',S.auth?.currentUser?'':'disabled')+'<p class="muted">通信が途切れたときに、完了したか分からなかった発券や取消などを確認できます。</p></div>'+(S.auth?.currentUser&&!S.auth.currentUser.isAnonymous?btn('ログアウト',S.page==='admin'?'menuStaffLogout':'logout','','danger'):S.pid?btn('係員ログアウト','menuStaffLogout','','danger'):'')+'</div>';
}
function appMenu() {
  S.closeVenuePane?.();
  if(menuIsland)return menuIsland.open();
  modal('メニュー','<p class="menu-context">'+esc(contextLabel())+'</p>'+systemMenu());
}
