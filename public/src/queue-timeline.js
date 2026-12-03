import {
  S,
  $,
  $$,
  esc,
  btn,
  select,
  empty,
  statuses,
  unit,
  time,
  modal,
  api,
} from "./client.js";
let sequence = 0;
const MINUTE = 60000;
const options = () =>
  Object.keys(S.monitor.ops.projects || {}).map((pid) => [
    pid,
    `${pid} · ${S.draft.projects[pid]?.name || pid}`,
  ]);
const clock = (ms) =>
  new Intl.DateTimeFormat("ja-JP", {
    timeZone: S.monitor.meta.timezone || "Asia/Tokyo",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(ms));

export function renderQueueTimeline(target) {
  sequence++;
  S.timelineData = null;
  const projects = options();
  if (!projects.length) {
    target.innerHTML = empty("受付を行う企画を登録すると表示されます");
    return;
  }
  if (!projects.some(([pid]) => pid === S.timelineProject))
    S.timelineProject = projects[0][0];
  S.timelineOffset ||= 0;
  S.timelineRange ||= "60";
  target.innerHTML = `<div class="card queue-chart-controls"><div class="row between"><div class="row">${select("企画", "timelineProject", projects, S.timelineProject)}${select(
    "これからの表示範囲",
    "timelineRange",
    [
      ["30", "30分"],
      ["60", "60分"],
      ["120", "120分"],
      ["auto", "表示中の券に合わせる"],
    ],
    S.timelineRange,
  )}</div>${btn("最新の状況に更新", "refreshTimeline", "", "small")}</div><p class="muted">整理券ごとの待機・入場状況と、これからの入場予測です。表示中は15秒ごとに更新します。</p><div class="queue-chart-legend"><span><i class="wait"></i>待機</span><span><i class="inside"></i>入場済みの時間</span><span><i class="forecast"></i>今後の予測</span><span><i class="called"></i>呼出し中の予測</span><span><i class="now"></i>現在時刻</span></div></div><p id="timelineConnection" class="muted" role="status">読み込み中…</p><div id="queueTimeline">${empty("待ち行列を読み込んでいます…")}</div>`;
  S.handlers.refreshTimeline = () => refreshQueueTimeline();
  S.handlers.timelinePage = (b) => {
    S.timelineOffset = Math.max(0, S.timelineOffset + Number(b.dataset.step));
    return refreshQueueTimeline();
  };
  $("[name=timelineProject]", target).onchange = (e) => {
    S.timelineProject = e.target.value;
    S.timelineOffset = 0;
    $("#queueTimeline").innerHTML = empty("読み込み中…");
    refreshQueueTimeline();
  };
  $("[name=timelineRange]", target).onchange = (e) => {
    S.timelineRange = e.target.value;
    if (S.timelineData) drawChart(S.timelineData);
  };
  refreshQueueTimeline();
}
export async function refreshQueueTimeline() {
  if (S.section !== "timeline" || !$("#queueTimeline")) return;
  const request = ++sequence;
  const pid = S.timelineProject;
  try {
    const data = await api("queueTimeline", {
      projectId: pid,
      offset: S.timelineOffset || 0,
    });
    if (
      request !== sequence ||
      S.section !== "timeline" ||
      S.timelineProject !== pid
    )
      return;
    S.timelineData = data;
    S.timelineOffset = data.offset || 0;
    drawChart(data);
    $("#timelineConnection").className = "muted";
    $("#timelineConnection").textContent =
      `最終更新 ${time(data.generatedAt)} ／ ${S.monitor.meta.timezone}`;
  } catch (error) {
    if (request !== sequence || S.section !== "timeline") return;
    $("#timelineConnection").className = "notice warn";
    $("#timelineConnection").textContent =
      `更新できませんでした。表示が残っている場合は前回取得時の情報です。${error.message}`;
  }
}
function drawChart(data) {
  const target = $("#queueTimeline");
  if (
    !target ||
    S.section !== "timeline" ||
    data.projectId !== S.timelineProject
  )
    return;
  if (!data.effective.running) {
    target.innerHTML = empty(
      data.effective.reason + "。期間外は待ち行列を取得しません。",
    );
    return;
  }
  const rows = data.rows || [],
    now = data.generatedAt;
  const future =
    S.timelineRange === "auto"
      ? Math.max(
          30,
          ...rows.map(
            (r) =>
              Math.ceil(((r.predictedExitAtMs || now) - now) / MINUTE / 10) *
              10,
          ),
        )
      : Number(S.timelineRange);
  const start = Math.floor((now - 10 * MINUTE) / (5 * MINUTE)) * 5 * MINUTE;
  const end = now + future * MINUTE,
    span = end - start;
  const percent = (t) => Math.max(0, Math.min(100, ((t - start) / span) * 100));
  const step =
    future <= 60 ? 10 : future <= 120 ? 20 : Math.ceil(future / 8 / 10) * 10;
  const ticks = [];
  for (
    let t = Math.ceil(start / (step * MINUTE)) * step * MINUTE;
    t <= end;
    t += step * MINUTE
  )
    ticks.push(t);
  const segment = (a, b, cls, label) =>
    a == null || b == null || b <= start || a >= end || b <= a
      ? ""
      : `<span class="queue-segment ${cls}" style="left:${percent(a)}%;width:${percent(b) - percent(a)}%" title="${esc(label)}"></span>`;
  const contentRows = rows.filter((r) => r.status !== "held");
  const held = rows.filter((r) => r.status === "held");
  const details = (row) => {
    const upcoming =
      row.predictedEntryAtMs == null
        ? "未定"
        : `${time(row.predictedEntryAtMs)}${row.status === "called" ? "（今すぐ入場する想定）" : ""}`;
    modal(
      `${row.id} · ${statuses[row.status]}`,
      `<dl class="queue-detail"><dt>受付単位</dt><dd>${data.unit === "people" ? "1人" : `1組（${row.people}人）`}</dd><dt>発券</dt><dd>${esc(time(row.issuedAtMs))}</dd><dt>${row.enteredAtMs ? "実際の入場" : "予想入場"}</dt><dd>${esc(upcoming)}</dd><dt>予想退場</dt><dd>${row.predictedExitAtMs ? esc(time(row.predictedExitAtMs)) : "未定"}${row.overdue ? "（予定を超過・未退場）" : ""}</dd></dl><p class="muted">予測は所要時間・定員・入場間隔と現在の待ち列から計算します。時刻が来ても自動で退場処理はしません。</p>`,
    );
  };
  const chartRows = contentRows
    .map((row) => {
      let bars = "";
      if (!data.carry) {
        bars += segment(
          row.issuedAtMs,
          row.enteredAtMs || now,
          "wait",
          "これまでの待機",
        );
        if (row.status === "inside") {
          bars += segment(row.enteredAtMs, now, "inside", "入場済みの時間");
          bars += segment(
            now,
            row.predictedExitAtMs,
            "forecast",
            "今後の滞在予測",
          );
        } else {
          bars += segment(
            now,
            row.predictedEntryAtMs,
            "wait forecast-wait",
            "今後の待機予測",
          );
          bars += segment(
            row.predictedEntryAtMs,
            row.predictedExitAtMs,
            row.status === "called" ? "called" : "forecast",
            "入場・退場の予測",
          );
        }
      }
      const note = data.carry
        ? "前の期間の残券・確認待ち"
        : row.overdue
          ? "退場予定を超過・未退場"
          : row.predictedEntryAtMs > end
            ? `表示範囲より先：${clock(row.predictedEntryAtMs)} 入場予測`
            : "";
      return `<button type="button" class="queue-time-row" data-chart-ticket="${esc(row.id)}" aria-label="${esc(row.id)} ${esc(statuses[row.status])} 詳細"><span class="queue-row-label"><strong>${esc(row.id)}</strong><small>${esc(statuses[row.status])} · ${data.unit === "people" ? "1人" : `1組（${row.people}人）`}</small></span><span class="queue-row-track">${ticks.map((t) => `<span class="queue-gridline" style="left:${percent(t)}%"></span>`).join("")}${bars}<span class="queue-nowline" style="left:${percent(now)}%"></span>${note ? `<span class="queue-row-note ${row.overdue ? "overdue" : ""}">${esc(note)}</span>` : ""}</span></button>`;
    })
    .join("");
  target.innerHTML = `<article class="card queue-chart-card"><div class="row between"><div><div class="eyebrow">QUEUE TIMELINE · ${esc(data.projectId)}</div><h2>${esc(S.draft.projects[data.projectId]?.name || data.projectId)}</h2></div><div class="badge">${data.unit === "people" ? "人数方式" : "組数方式"} · 定員 ${data.capacity}${unit(data.unit)} · 所要 ${data.durationMinutes}分</div></div><div class="queue-chart-summary"><span>入場中 <b>${data.counts.inside}${unit(data.unit)}</b></span><span>呼出し <b>${data.counts.called}${unit(data.unit)}</b></span><span>待機 <b>${data.counts.waiting}${unit(data.unit)}</b></span><span>保留 <b>${data.counts.held}${unit(data.unit)}</b></span></div>${data.carry ? '<div class="notice warn">前の期間の残券があります。「概要・待ち時間」で確認するまで予測を表示しません。</div>' : ""}${data.overCapacityBy ? `<div class="notice warn">収容・予約枠が定員を${data.overCapacityBy}${unit(data.unit)}超えています。入場中の券は退場操作まで保持されます。</div>` : ""}${data.manualWait ? '<p class="notice">公開待ち時間の手動上書きは、この券別タイムチャートには適用していません。</p>' : ""}${contentRows.length ? `<div class="queue-time-scroll"><div class="queue-time-table"><div class="queue-time-axis"><span class="queue-axis-title">整理券／状態</span><div class="queue-axis-track">${ticks.map((t) => `<span class="queue-tick" style="left:${percent(t)}%">${clock(t)}</span>`).join("")}<span class="queue-now-label" style="left:${percent(now)}%">現在</span></div></div>${chartRows}</div></div><p class="muted queue-chart-caption">横軸：時刻（${esc(S.monitor.meta.timezone)}）／ 各行を押すと時刻の詳細を表示。斜線の区間は予測です。</p>` : empty(data.totalRows ? "このページの券は保留中です" : "現在、有効な整理券はありません")}${held.length ? `<div class="queue-held"><h3>保留中 · 入場予測は未定</h3><div class="row">${held.map((r) => `<button type="button" data-chart-ticket="${esc(r.id)}">${esc(r.id)} <small>${data.unit === "people" ? "1人" : `${r.people}人の組`}</small></button>`).join("")}</div></div>` : ""}<div class="row between queue-pagination"><small>${data.totalRows ? `${data.offset + 1}–${data.offset + rows.length} / ${data.totalRows}枚` : "0枚"} · 有効券を100枚ずつ表示</small><div class="row">${btn("前へ", "timelinePage", `data-step="-100" ${data.offset === 0 ? "disabled" : ""}`, "small")}${btn("次へ", "timelinePage", `data-step="100" ${data.offset + rows.length >= data.totalRows ? "disabled" : ""}`, "small")}</div></div></article>`;
  $$("[data-chart-ticket]", target).forEach((button) => {
    button.onclick = () =>
      details(rows.find((r) => r.id === button.dataset.chartTicket));
  });
}
