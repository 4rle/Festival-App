import {receptionLabel,resolveTicket} from './review.cjs';
import { bindTicketPull } from './ticket-pull.js';
import { mountVisitorToolbar } from './visitor-toolbar.js';
import { mountGenreRails } from './genre-rails.js';
import { syncColorTabs } from './color-tabs.js';
import { showVisitorTicketDetail } from './visitor-ticket-detail.js';
import { showTicketPresentation } from './ticket-presentation.js';
import { ticketArtwork, ticketDesignAttributes, ticketDesign } from './ticket-design.js';
import { disposeVenueMap, refreshVenueStatus } from './venue-map.js';
import {
  S,
  $,
  $$,
  esc,
  list,
  btn,

  input,
  select,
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
  remember,
  toast,
  poll,
  params,
  link,
  appUrl,

} from "./client.js";
import { renderMap, renderTimetable } from "./widgets.js";
export async function visitor() {
  if (!S.festivalId) {
    $("#app").innerHTML =
      topbar() +
      `<main class="wrap"><div class="hero"><div class="eyebrow">WELCOME TO YOUR FESTIVAL</div><h1>文化祭を、もっと楽しもう。</h1><p>学校から案内されたURL・QRコードからアクセスしてください。</p></div><div class="card"><h2>文化祭を準備する</h2><p>企画、マップ、タイムスケジュール、整理券をひとつに。</p><a class="btn primary" href="${esc(appUrl("/monitor.html"))}">管理画面へ</a></div></main>`;
    return;
  }
  S.handlers.visitorTab = async (b) => {
    S.tab = b.dataset.tab;
    window.scrollTo(0, 0);
    draw();
    if (S.tab === "tickets") await refreshTickets();
  };
  S.handlers.congestionGenre = (button) => {
    S.congestionGenre = button.dataset.genre;
    renderCongestion($("#visitorBody"), S.public.effective.running);
  };
  S.handlers.issue = async (b) => issueDialog(b.dataset.pid);
  S.handlers.ownTicket = async (b) => {
    if(b.dataset.op!=="cancel")throw Error("入退場は係員にQRを提示してください");
    const ticket = S.tickets.find((t) => t.id === b.dataset.id);
    confirmAction(
      `${statuses[ticket.status]}の整理券`,
      `取消を確定しますか？`,
      async () => {
        await mutate("ownAction", {
          projectId: ticket.projectId,
          ticketId: ticket.id,
          operation: "cancel",
        });
        await refresh();
        await refreshTickets();
        toast("整理券を更新しました");
      },
    );
  };
  S.handlers.ticketDetails = async (button) => {
    const ticket = S.tickets.find(t => t.id === button.dataset.id);
    if (!ticket) { toast("整理券を更新してから、もう一度お試しください", true); return; }
    await showVisitorTicketDetail(ticket);
  };
  S.handlers.ticketQr = async (b) => {
    await refreshTickets();
    const ticket=S.tickets.find(t=>t.id===b.dataset.id);
    if(!ticket||!["waiting","called","held","inside"].includes(ticket.status)){toast("この整理券のQR表示は終了しました");return;}
    await showTicketPresentation(ticket,refreshTickets);
  };
  S.handlers.toMap = (b) => {
    S.tab = "map";
    S.focusProject = b.dataset.pid;
    window.scrollTo(0, 0);
    draw();
  };
  bindTicketPull(refreshTickets);
  S.handlers.searchTicket = (prefill = "") => {
    const number = typeof prefill === "string" ? prefill : "";
    const ids=projects().map(p=>p.id);
    const initial=resolveTicket(number,ids,S.env!=='live');
    const dialog=modal("整理券の状態を確認",
      '<form data-form="searchTicket"><div class="fields">'+
      select('企画','projectId',[['','企画を選択'],...projects().map(p=>[p.id,p.name+'（'+p.id+'）'])],initial.id||'')+
      input('整理券番号','ticketId',initial.number,'text','required placeholder="A-0001"')+
      '</div><button type="submit" class="primary">検索</button><div id="searchResult" role="status"></div></form>');
    const form=dialog.querySelector('form'),out=form.querySelector('#searchResult');
    let request=0;
    const clear=()=>{request++;out.replaceChildren();};
    form.addEventListener('input',event=>{
      clear();
      if(event.target.name!=='ticketId')return;
      const found=resolveTicket(event.target.value,ids,S.env!=='live');
      if(found.id||found.ambiguous)form.querySelector('[name=projectId]').value=found.id||'';
    });form.addEventListener('change',clear);
    S.forms.searchTicket=async d=>{
      const seq=++request;
      const valid=()=>seq===request&&out.isConnected&&dialog.open;
      const resolved=resolveTicket(d.ticketId,ids,S.env!=='live',d.projectId);
      const pid=d.projectId||resolved.id;
      if(!pid||resolved.ambiguous){out.textContent='該当する企画を選んでください。';return;}
      if(resolved.id&&resolved.id!==pid){out.textContent='選択した企画と番号が一致しません。企画をご確認ください。';return;}
      const tid=/^\d+$/.test(resolved.number)?(S.env==='live'?'':'TEST-')+pid+'-'+resolved.number.padStart(4,'0'):resolved.number;
      out.textContent=tid+' を検索中…';
      try{
        const {ticket:t}=await api('search',{projectId:pid,ticketId:tid});
        if(valid())out.innerHTML='<div class="notice">'+esc(t.id)+' · '+esc(statuses[t.status])+'<br>前に'+t.ahead+unit(t.unit)+' / 目安'+t.waitMinutes+'分</div>';
      }catch(error){if(valid())out.textContent=tid+'　'+(error.message==='internal'?'通信を確認して再検索してください。':error.message);}
    };
  };
  mountVisitorToolbar({
    projects,
    openProject: id => S.handlers.toMap({dataset:{pid:id}}),
    openTicket: number => S.handlers.searchTicket(number),
    openEvent: event => {
      S.scheduleDate = event.date;
      S.tab = 'schedule';
      window.scrollTo(0,0);
      draw();
      const button = [...document.querySelectorAll('[data-agenda-event]')].find(b=>b.dataset.agendaEvent === String(event.id));
      button?.focus({preventScroll:true});
      button?.click();
    },
  });
  S.refresh = refresh;
  await refresh();
  if (S.preview) return;
  poll(refresh, 15000);
  if (params.get("project")) {
    issueDialog(params.get("project"));
  }
}
function navIcon(name) {
  const paths={grid:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',ticket:'<path d="M3 7h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4Z"/><path d="M15 7v3m0 4v2m0 1v2"/>',map:'<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3Z"/><path d="M9 3v15m6-12v15"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'};
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[name]+'</svg>';
}

function projects() {
  return Object.values(S.content?.projects || {})
    .filter((p) => p.visible)
    .sort((a, b) => a.order - b.order);
}
const waitLevels = [
  { level: "easy", limit: 15, label: "スムーズ" },
  { level: "medium", limit: 30, label: "混雑" },
  { level: "busy", limit: Infinity, label: "大変混雑" },
];
function waitForecast(waitMinutes, running) {
  const minutes = typeof waitMinutes === "string" && waitMinutes.trim()
    ? Number(waitMinutes)
    : waitMinutes;
  if (!running || !Number.isFinite(minutes) || minutes < 0) {
    return { level: "neutral", minutes: "—", label: running ? "待ち時間は未確定" : "受付準備中" };
  }
  const { level, label } = waitLevels.find(({ limit }) => minutes < limit);
  return { level, minutes, label: minutes === 0 ? "すぐに入れます" : label };
}
function waitLegend() {
  const ranges = waitLevels.map(({ level, limit, label }, index) => {
    const start = index === 0 ? 0 : waitLevels[index - 1].limit;
    const range = Number.isFinite(limit) ? `${start}〜${limit - 1}分` : `${start}分以上`;
    return `<li data-level="${level}"><span class="visually-hidden">${label} </span>${range}</li>`;
  });
  return `<ul class="wait-legend" aria-label="枠の色と待ち時間の目安">${ranges.join("")}</ul>`;
}
let disposeRails = () => {};
let previousLayout = "";
function congestionCard(p) {
  const mapped=list(S.content.map?.pins).some(pin=>pin.projectId===p.id&&list(S.content.map?.floors).some(f=>f.id===pin.floorId));
  const action=mapped?'地図で見る':'詳細を見る';
  const place = [p.room, p.floor].filter(Boolean).join(" · ");
  return `<li class="splide__slide"><article class="card project-card wait-card" data-project="${esc(p.id)}" data-level="neutral">
    ${p.imageUrl ? `<img src="${esc(p.imageUrl)}" alt="" class="project-image" loading="lazy" decoding="async">` : ""}
    <h3>${esc(p.name)}</h3>
    ${place ? `<div class="project-location">${esc(place)}</div>` : ""}
    ${p.queueEnabled ? '<span class="visually-hidden"></span><div class="big"><span class="wait-value"></span><small>分待ち</small></div>' : ""}
    <div class="actions">${btn(action, "toMap", `data-pid="${esc(p.id)}" aria-label="${esc(p.name)}の${action}"`)}</div>
  </article></li>`;
}
function renderCongestion(body, running) {
  const items = projects();
  const genreOf = p => p.category?.trim() || "その他";
  const genres = [...new Set(items.map(genreOf))];
  if (!genres.includes(S.congestionGenre)) S.congestionGenre = "";
  const selected = S.congestionGenre;
  const waits = new Map();
  const groups = new Map();
  const timed = [];
  for (const p of items) {
    const genre = genreOf(p);
    if (selected && genre !== selected) continue;
    const wait = p.queueEnabled ? waitForecast(S.public.status?.[p.id]?.waitMinutes, running) : null;
    if (wait) waits.set(p.id, wait);
    if (!selected && wait && wait.level !== "neutral") timed.push(p);
    else {
      if (!groups.has(genre)) groups.set(genre, []);
      groups.get(genre).push(p);
    }
  }
  const rows = [...groups].map(([genre, projects]) => ({ key: 'genre-' + genre, title: genre, projects }));
  if (timed.length) rows.unshift({ key: 'wait', title: '待ち時間のある企画', projects: timed });
  const filters = genres.length > 1 ? '<div class="congestion-filters" role="group" aria-label="ジャンルで絞り込む">' + ["", ...genres].map(genre =>
    btn(genre || "すべて", "congestionGenre", `data-genre="${esc(genre)}" aria-pressed="${genre === selected}"`)).join("") + '</div>' : "";
  const sections = rows.map(({key, title, projects}, i) => `<section class="congestion-genre" data-genre="${esc(key)}" aria-labelledby="congestion-genre-${i}">
    <div class="rail-heading"><h2 id="congestion-genre-${i}">${esc(title)}</h2>
    <div class="rail-controls" hidden>
      <button type="button" data-motion>一時停止</button>
      <button type="button" data-step="&lt;" aria-label="${esc(title)}の前の企画">‹</button>
      <button type="button" data-step="&gt;" aria-label="${esc(title)}の次の企画">›</button>
    </div></div>
    <div class="splide" aria-labelledby="congestion-genre-${i}"><div class="splide__track"><ul class="splide__list">${projects.map(congestionCard).join("")}</ul></div></div>
  </section>`).join("");
  const now = S.public.effective.serverNow || Date.now();
  const notices = list(S.content.messages).filter(m => (!m.start || Date.parse(m.start) <= now) && (!m.end || now < Date.parse(m.end)));
  const layout = notices.map(m => `<div class="notice ${m.type === "warning" ? "warn" : ""}">${esc(m.text)}</div>`).join("") +
    filters + (sections ? waitLegend() + sections : empty("表示できる企画がありません"));
  if (layout !== previousLayout) {
    const focus = document.activeElement?.closest(".congestion-filters button")?.dataset.genre;
    disposeRails();
    body.innerHTML = layout;
    disposeRails = mountGenreRails(body);
    previousLayout = layout;
    if (focus !== undefined) [...body.querySelectorAll(".congestion-filters button")].find(b => b.dataset.genre === selected)?.focus({preventScroll:true});
  }
  for (const card of body.querySelectorAll(".wait-card")) {
    const wait = waits.get(card.dataset.project);
    if (!wait) continue;
    const reason=running?receptionLabel(S.public,card.dataset.project):'';
    card.dataset.level=reason?'neutral':wait.level;
    card.querySelector('.big').classList.toggle('unavailable',!!reason);
    card.querySelector('.big small').hidden=!!reason;
    card.querySelector(".visually-hidden").textContent = reason||wait.label;
    card.querySelector(".wait-value").textContent = reason||wait.minutes;
  }
  const legend = body.querySelector(".wait-legend");
  if (legend) legend.hidden = !body.querySelector('.wait-card:not([data-level="neutral"])');
}
async function refresh() {
  const previousVersion = S.public?.version,
    previousRunning = S.public?.effective?.running;
  if (S.preview) {
    S.monitor = await api("monitor");
    S.content = S.monitor.draft.content;
    S.public = {
      meta: S.monitor.meta,
      effective: {
        running: false,
        reception: false,
        reason: "下書きプレビュー（受付はできません）",
      },
      settings: { projects: S.monitor.ops.projects },
      status: S.monitor.status,
    };
  } else {
    const r = await api("public", { version: S.public?.version });
    if (r.content !== undefined) S.content = r.content;
    S.public = r;
  }
  if (S.tab === "congestion" && previousLayout && S.content && $("#visitorBody")) {
    renderCongestion($("#visitorBody"), S.public.effective.running);
    return;
  }
  if (
    ["map", "schedule"].includes(S.tab) &&
    $("#visitorBody") &&
    S.content &&
    previousVersion === S.public.version &&
    previousRunning === S.public.effective.running
  ) {
    if(S.tab === 'map') refreshVenueStatus();
    return;
  }
  if (S.tab === "tickets" && $("#myTickets") && previousVersion === S.public.version && previousRunning === S.public.effective.running) {
    await refreshTickets();
    return;
  }
  draw();
  if (S.tab === "tickets") await refreshTickets();
}
function draw() {
  disposeRails();
  disposeRails = () => {};
  previousLayout = "";
  const previousNav = $(".bottom-tabs");
  const focusedTab = previousNav?.contains(document.activeElement) ? document.activeElement.closest("button[data-tab]")?.dataset.tab : null;
  disposeVenueMap();
  const e = S.public?.effective;
  $("#app").innerHTML =

    '<main class="wrap visitor-main">' + ('<h1 class="visually-hidden">'+esc({congestion:'混雑状況',tickets:'整理券',map:'校内マップ',schedule:'予定'}[S.tab] || '文化祭の案内')+'</h1>') + '<section id="visitorBody"></section></main><nav class="tabs bottom-tabs" aria-label="来場者メニュー">' + [
      ['congestion','混雑状況','grid'],['tickets','整理券','ticket'],['map','マップ','map'],['schedule','時間割','clock']
    ].map(([tab,label,name])=>'<button type="button" data-act="visitorTab" data-tab="'+tab+'" class="'+(S.tab===tab?'active':'')+'" aria-current="'+(S.tab===tab?'page':'false')+'">'+navIcon(name)+'<span>'+label+'</span></button>').join('')+'</nav>';
  if (previousNav) $(".bottom-tabs").replaceWith(previousNav);
  syncColorTabs($(".bottom-tabs"), S.tab);
  if (focusedTab) $(".bottom-tabs [data-tab=\""+focusedTab+"\"]")?.focus({preventScroll:true});
  const body = $("#visitorBody");
  if (!S.content) {
    body.innerHTML = empty("この文化祭は現在公開されていません");
    return;
  }
  if (S.tab === "congestion") {
    renderCongestion(body, e.running);
  }
  if (S.tab === "tickets") {
    body.innerHTML = `<div class="pull-status" id="ticketPullStatus" role="status" aria-live="polite"></div><div id="myTickets">${empty(e.running ? "読み込み中…" : "受付開始後に整理券を表示します")}</div>`;
  }
  if (S.tab === "map") {
    const focusProject = S.focusProject;
    S.focusProject = "";
    renderMap(body, S.content, { focusProject });
  }
  if (S.tab === "schedule")
    renderTimetable(body, S.content, { dates: list(S.public.meta.dates) });
}
let ticketRequest;
function refreshTickets() {
  if (!ticketRequest) ticketRequest = loadTickets().finally(()=>{ ticketRequest = undefined; });
  return ticketRequest;
}
async function loadTickets() {
  if (S.preview || !S.public.effective.running) return;
  const r = await api("myTickets", { knownIds: S.knownIds });
  S.tickets = r.tickets || [];
  const el = $("#myTickets");
  if (!el) return;
  el.innerHTML = S.tickets.length ? '<div class="grid">'+S.tickets.map(t => {
    const project = S.content.projects[t.projectId] || {};
    const called = t.status === "called", inside = t.status === "inside";
    const instruction = called ? "受付でQRを提示してください" : inside ? "退場時にQRを提示してください" :
      t.status === "waiting" ? `前に${t.ahead}${unit(t.unit)} · 目安${t.waitMinutes}分` : statuses[t.status];
    return `<article class="card ticket ${t.status} ${ticketDesign(project).artwork ? 'ticket-has-art' : ''}" ${ticketDesignAttributes(project)}>
      <button type="button" class="ticket-summary" data-act="ticketDetails" data-id="${esc(t.id)}" aria-label="${esc(project.name || t.projectId)} ${esc(t.id)} の詳細を見る">
        <span class="row between"><span class="badge">${esc(statuses[t.status])}</span><span>${t.unit === "people" ? "1人" : `1組（${t.people}人）`}</span></span>
        <span class="ticket-title">${esc(project.name || t.projectId)}</span>
        <span class="ticket-id">${esc(t.id)}</span>
        <span class="meta">${esc(instruction)}</span>
        ${t.status === "waiting" && t.predictedEntryAtMs ? `<span class="muted ticket-prediction">予想 ${time(t.predictedEntryAtMs)}（目安）</span>` : ""}
        <span class="ticket-open-hint">詳細と待ち行列を見る</span>
      </button>
      <div class="actions ticket-actions">${t.qrSecret && ["waiting","called","held","inside"].includes(t.status) ? btn(inside ? "退場用QRを表示" : called ? "入場用QRを表示" : "整理券QR", "ticketQr", `data-id="${esc(t.id)}"`, called || inside ? "primary" : "") : ""}${["waiting", "called", "held"].includes(t.status) ? btn("取消", "ownTicket", `data-id="${esc(t.id)}" data-op="cancel"`, "danger") : ""}</div>
      ${ticketArtwork(project)}
    </article>`;
  }).join('')+'</div>' : ('<div class="empty">まだ整理券はありません。<p>企画の受付にあるQRコードをスマホで読み取ってください。</p>'+(S.public?.settings?.allowSearch&&!S.preview?btn('紙の整理券を番号で調べる','searchTicket'):'')+'</div>');
}
function issueDialog(pid) {
  const p = S.content?.projects?.[pid],
    op = S.public?.settings?.projects?.[pid];
  if (!p || !op) return;
  if(!params.get("qr") || params.get("project")!==pid){toast("企画の受付にあるQRコードを読み取ってください",true);return;}
  modal(
    "整理券を取得",
    `<h3>${esc(p.name)}</h3><p>${op.unit === "people" ? "人数方式：1枚につき1人の整理券を発行します。" : "組数方式：一緒に入場する1組につき1枚を発行します。"}</p><p class="notice" data-issue-state role="status" hidden></p><form data-form="issue"><input type="hidden" name="projectId" value="${esc(pid)}">${op.unit === "groups" ? `<div class="fields">${input("組の人数", "people", 1, "number", `min="1" max="${op.maxPeople}" required`)}</div>` : '<input type="hidden" name="people" value="1">'}${!params.get("qr") ? '<div class="notice warn">企画の受付QRから開いてください。</div>' : ""}<button type="submit" class="primary" ${!S.public.effective.reception || S.preview ? "disabled" : ""}>受付を確定する</button></form>`,
  );
  const dialog=$('#modal'),form=$('[data-form=issue]',dialog),state=$('[data-issue-state]',dialog);
  const updateIssue=(offline=false)=>{
    if(!form.isConnected)return;
    const reason=offline?'通信を確認中です':S.preview?'プレビュー中です':!S.content?.projects?.[pid]?.visible?'現在受付できません':receptionLabel(S.public,pid);
    state.hidden=!reason;
    state.textContent=reason==='紙券のみ'?'紙券のみ · 受付で紙の整理券をお受け取りください。':reason;
    form.hidden=!!reason;
    form.dataset.blocked=String(!!reason);
    form.querySelector('button[type=submit]').disabled=!!reason||!!form.dataset.sending;
  };
  S.updateIssue=updateIssue;
  updateIssue();
  dialog.addEventListener('close',()=>{if(S.updateIssue===updateIssue)S.updateIssue=null},{once:true});
  S.forms.issue = async (d) => {
    if(form.dataset.blocked==='true')return;
    const r = await mutate("issueDigital", {
      ...d,
      people: Number(d.people),
      receptionSecret: params.get("qr") || "",
    });
    remember(r.ticket);
    params.delete("project");
    params.delete("qr");
    history.replaceState(null, "", location.pathname + "?" + params.toString());
    closeModal();
    S.tab = "tickets";
    await refresh();
    toast("整理券を発行しました");
  };
}
export async function display() {
  if (!S.festivalId) {
    $("#app").innerHTML = empty("Monitorから掲示画面のURLを開いてください");
    return;
  }
  const selected = (params.get("projects") || "").split(",").filter(Boolean);
  let previousBoard = "",boardPage=0,boardPages=1;
  const offsets=new Map();
  function paginate(advance=false){
    const cards=[...document.querySelectorAll('.tv-card')];
    boardPages=Math.max(1,Math.ceil(cards.length/10));
    boardPage%=boardPages;
    const pageLabel=$('#boardPage');
    if(pageLabel)pageLabel.textContent=boardPages>1?'企画 '+(boardPage+1)+' / '+boardPages:'';
    for(const [i,card] of cards.entries()){
      card.hidden=Math.floor(i/10)!==boardPage;
      if(card.hidden)continue;
      const box=card.querySelector('.tv-call-ids'),ids=[...box.querySelectorAll('strong')];
      if(!ids.length)continue;
      const key=card.getAttribute('aria-labelledby');
      const label=card.querySelector('.tv-call-page');
      ids.forEach(el=>el.hidden=false);
      box.scrollTop=0;
      // Measure complete lines at the current screen size, including wrapped IDs.
      const height=Math.max(1,box.clientHeight),pages=[];
      let rowTop=-Infinity,start=0;
      for(const el of ids){
        const rect=el.getBoundingClientRect();
        if(rect.top!==rowTop){
          rowTop=rect.top;
          if(!pages.length||rect.bottom>start+height+1){pages.push([]);start=rowTop;}
        }
        pages.at(-1).push(el);
      }
      const index=((offsets.get(key)||0)+(advance?1:0))%pages.length;
      offsets.set(key,index);
      label.textContent=pages.length>1?(index+1)+'/'+pages.length:'';
      ids.forEach(el=>el.hidden=!pages[index].includes(el));
    }
  }
  async function refreshDisplay() {
    const r = await api("public", { version: S.public?.version });
    if (r.content !== undefined) S.content = r.content;
    S.public = r;
    const running = r.effective.running;
    const entries = Object.values(S.content?.projects || {})
      .filter(
        (p) =>
          p.visible &&
          p.queueEnabled &&
          (!selected.length || selected.includes(p.id)),
      )
      .map((project) => {
        const status = r.status?.[project.id];
        return { project, status, reason:receptionLabel(r,project.id), wait: waitForecast(status?.waitMinutes, running) };
      })
      .filter(({ wait }) => wait.level !== "neutral")
      .sort((a, b) => a.project.order - b.project.order);
    const overview = entries.length > 4;
    const cards = entries.map(({ project: p, status, wait, reason }) => {
      const ticketUnit = unit(r.settings?.projects?.[p.id]?.unit);
      const calledIds = status.calledIds || [];
      const calls = calledIds.map((id) => {
        const parts = String(id).match(/^(.*-)([0-9]+)$/);
        const prefix = parts ? `<span class="tv-id-prefix">${esc(parts[1])}</span>` : "";
        return `<strong>${prefix}<span class="tv-id-number">${esc(parts ? parts[2] : id)}</span></strong>`;
      }).join("");
      return `<article class="tv-card wait-card" data-level="${reason?"neutral":wait.level}" aria-labelledby="tv-project-${esc(p.id)}">
          <div class="tv-project-heading">
            <h2 id="tv-project-${esc(p.id)}" title="${esc(p.name)}">${esc(p.name)}</h2>
            ${p.room ? `<p title="${esc(p.room)}">${esc(p.room)}</p>` : ""}
          </div>
          <div class="tv-wait-stat">
            ${overview || reason ? "" : '<span class="tv-wait-label">待ち時間</span>'}
            ${reason ? '<strong class="tv-closed">'+esc(reason)+'</strong>' : `<span class="visually-hidden">${wait.label}</span>
            <div class="big">${wait.minutes}<small> ${overview ? "分待ち" : "分"}</small></div>`}
          </div>
          <dl class="tv-counts">
            <div><dt>待機</dt><dd>${status.waiting || 0}<small>${ticketUnit}</small></dd></div>
            <div><dt>入場中</dt><dd>${status.inside || 0}<small>${ticketUnit}</small></dd></div>
          </dl>
          <div class="tv-calling" aria-label="呼出し中の整理券">
            <div class="tv-call-heading">
              <h3>呼出し中</h3><span class="tv-call-page"></span>
              ${calledIds.length ? `<span class="tv-call-total">${calledIds.length}${ticketUnit}</span>` : ""}
            </div>
            <div class="tv-call-ids"${overview && calledIds.length > 1 ? ' tabindex="0" role="group" aria-label="呼出し中の番号一覧"' : ""}>${calls || '<span class="tv-call-empty">呼び出しをお待ちください</span>'}</div>
          </div>
          ${status.nextWaitingId?'<small class="tv-next">次の案内：'+esc(status.nextWaitingId)+'</small>':''}
        </article>`;
    });
    const board = cards.length
      ? `${waitLegend()}<div class="tv-grid${overview ? " tv-grid--overview" : ""}" data-count="${cards.length}">${cards.join("")}</div>`
      : empty("表示できる待ち時間はありません");
    const markup = `<main class="tv">
      ${topbar(`<span id="boardPage"></span><span class="clock" id="clock"></span>${btn("全画面", "fullscreen", `aria-pressed="${Boolean(document.fullscreenElement)}"`, "small")}`)}
      ${effectiveNotice(r.effective)}
      ${board}
      <p id="connection" class="muted mt-sm">接続済み</p>
    </main>`;
    if (markup !== previousBoard) {
      $("#app").innerHTML = markup;
      previousBoard = markup;
      paginate();
    }
    clockTick();
  }
  function clockTick() {
    const c = $("#clock");
    if (c)
      c.textContent = new Intl.DateTimeFormat("ja", {
        timeZone: S.public?.meta.timezone || "Asia/Tokyo",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }).format(new Date());
  }
  S.handlers.fullscreen = () =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
  document.addEventListener("fullscreenchange", () => {
    $('[data-act=fullscreen]')?.setAttribute('aria-pressed', String(Boolean(document.fullscreenElement)));
  });
  await refreshDisplay();
  poll(refreshDisplay, 15000);
  setInterval(clockTick, 1000);
  // Each project keeps its own number page between board rotations and API polls.
  setInterval(()=>paginate(true),7000);
  setInterval(()=>{if(boardPages>1){boardPage++;paginate()}},21000);
  window.addEventListener('resize',()=>paginate());
  document.fonts.ready.then(()=>paginate());
}
