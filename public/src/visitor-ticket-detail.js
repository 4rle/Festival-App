import { S, $, esc, btn, modal, api, statuses, unit, time } from './client.js';
import { visitorForecast } from './visitor-forecast.cjs';

const MINUTE = 60000;
let sequence = 0;
const clock = value => new Intl.DateTimeFormat('ja-JP', {
  timeZone: S.public?.meta?.timezone || 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false,
}).format(value);

export async function showVisitorTicketDetail(ticket) {
  const dialog = modal('整理券の詳細', '<section id="visitorTicketDetail" aria-label="整理券の詳細"><p role="status">整理券と待ち行列を読み込んでいます…</p></section>');
  const node = $('#visitorTicketDetail', dialog);
  const active = () => dialog.open && node.isConnected;
  $('.dialog-head button', dialog)?.focus({ preventScroll: true });
  let snapshot, forecast, page = 0;
  async function load() {
    const request = ++sequence;
    node.innerHTML = '<p role="status">整理券と待ち行列を読み込んでいます…</p>';
    try {
      const result = await api('ticketTimeline', { projectId: ticket.projectId, ticketId: ticket.id });
      if (!active() || request !== sequence) return;
      snapshot = result; forecast = visitorForecast(result); page = 0;
      draw();
    } catch (error) {
      if (!active() || request !== sequence) return;
      node.innerHTML = '<p class="notice warn" role="alert">'+esc(error.message || '整理券を確認できませんでした。もう一度お試しください。')+'</p>'+btn('もう一度読み込む', 'refreshVisitorTicket');
    }
  }
  function draw() {
    if (!snapshot.ticket || !snapshot.effective.running) {
      node.innerHTML = '<p class="notice">'+esc(snapshot.effective.reason || '現在、整理券を確認できません。受付の係員へお尋ねください。')+'</p>'+btn('最新の状況に更新', 'refreshVisitorTicket');
      return;
    }
    const own = snapshot.ticket, self = forecast.self;
    const retired = ['completed', 'cancelled'].includes(own.status);
    const pending = snapshot.carry || own.status === 'held';
    const before = forecast.rows.filter(row => !row.own);
    const endIndex = Math.max(0, before.length - page * 6), startIndex = Math.max(0, endIndex - 6);
    const visible = before.slice(startIndex, endIndex);
    const start = snapshot.generatedAt - 5 * MINUTE;
    const end = Math.max(snapshot.generatedAt + 15 * MINUTE, self.exitAt || 0,
      ...before.map(row => row.exitAt || 0)) + 2 * MINUTE;
    const span = end - start;
    const percent = value => Math.max(0, Math.min(100, (value - start) / span * 100));
    const segment = (from, to, name) => from === null || to === null || to <= start || from >= end || to <= from ? '' :
      '<span class="visitor-queue-bar '+name+'" style="left:'+percent(from)+'%;width:'+(percent(to)-percent(from))+'%"></span>';
    const track = row => '<span class="visitor-queue-track" aria-hidden="true">'+
      (row.entryAt === null ? '' : segment(snapshot.generatedAt, row.entryAt, 'is-wait') +
      segment(row.entryAt, Math.min(snapshot.generatedAt, row.exitAt), 'is-elapsed') +
      segment(Math.max(snapshot.generatedAt, row.entryAt), row.exitAt, 'is-forecast'))+
      '<span class="visitor-queue-now" style="left:'+percent(snapshot.generatedAt)+'%"></span></span>';
    const estimate = value => value === null ? '未定' : time(value)+'（目安）';
    const ownDetail = '<dl class="visitor-ticket-facts">'+
      '<div><dt>現在の状態</dt><dd>'+esc(statuses[own.status])+'</dd></div>'+
      (forecast.waitingAhead !== null ? '<div><dt>待機列で前に</dt><dd>'+forecast.waitingAhead+unit(own.unit)+'</dd></div>' : '')+
      '<div><dt>受付単位</dt><dd>'+(own.unit === 'people' ? '1人' : '1組（'+own.people+'人）')+'</dd></div>'+
      '<div><dt>発券時刻</dt><dd>'+esc(own.issuedAtMs ? time(own.issuedAtMs) : '—')+'</dd></div>'+
      (own.status === 'inside' || own.status === 'completed' ? '<div><dt>入場時刻</dt><dd>'+esc(own.enteredAtMs ? time(own.enteredAtMs) : '—')+'</dd></div>' :
        '<div><dt>予想入場時刻</dt><dd>'+esc(estimate(self.entryAt))+'</dd></div>')+
      (own.status === 'completed' ? '<div><dt>退場時刻</dt><dd>'+esc(own.completedAtMs ? time(own.completedAtMs) : '—')+'</dd></div>' :
        retired ? '' : '<div><dt>予想退場時刻</dt><dd>'+esc(estimate(self.exitAt))+(forecast.overdue ? ' · 予定を超過' : '')+'</dd></div>')+
      '</dl>';
    node.innerHTML = '<div class="visitor-detail-heading"><div><p class="badge">'+esc(statuses[own.status])+'</p><h3>'+esc(S.content?.projects?.[own.projectId]?.name || own.projectId)+'</h3><p class="visitor-detail-id">'+esc(own.id)+'</p></div>'+'<div class="visitor-detail-tools">'+btn('最新の状況に更新', 'refreshVisitorTicket', '', 'small')+(!retired&&!pending?btn('自分の行を見る', 'visitorOwnRow', '', 'small'): '')+'</div></div>'+
      '<p class="visitor-snapshot-time">'+esc(clock(snapshot.generatedAt))+'時点の状況 · 自動更新はしません</p>'+
      (own.status === 'called' ? '<p class="notice">呼出し中です。「整理券QR」を開いて、受付の係員に提示してください。</p>' : '')+
      (snapshot.carry ? '<p class="notice warn">前の受付期間の整理券を確認中です。予想時刻は受付の係員へお尋ねください。</p>' : own.status === 'held' ? '<p class="notice">保留中のため、入場の予想時刻は未定です。受付の係員へお尋ねください。</p>' : '')+
      (!retired && !pending ? '<section class="visitor-queue-chart" aria-label="自分までの待ち行列タイムチャート"><h4>あなたまでの待ち行列</h4><p class="visitor-chart-help">前の方は同じ色で表示しています。自分の整理券の行をタップすると、時刻の詳細を確認できます。</p><div class="visitor-chart-legend"><span><i class="legend-before"></i>前の方</span><span><i class="legend-own"></i>あなた</span><span>点線の区間は予測</span></div><div class="visitor-queue-axis"><span>整理券</span><span class="visitor-axis-track"><time>'+esc(clock(start))+'</time><time>'+esc(clock((start+end)/2))+'</time><time>'+esc(clock(end))+'</time></span></div><div class="visitor-before-rows">'+visible.map((row, index) => '<div class="visitor-queue-row is-other"><span class="visitor-row-label">前の方 '+(startIndex+index+1)+'</span>'+track(row)+'</div>').join('')+(before.length ? '' : '<p class="visitor-chart-empty">現在、先にご案内している方はいません。</p>')+'</div>'+
        '<details class="visitor-own-row"><summary class="visitor-queue-row"><span class="visitor-row-label"><strong>'+esc(own.id)+'</strong><span>あなた · 時刻の詳細</span></span>'+track(self)+'</summary><div class="visitor-own-facts">'+ownDetail+'</div></details>'+
        (before.length > 6 ? '<div class="visitor-queue-pages"><span>前の方 '+(startIndex+1)+'〜'+endIndex+' / '+before.length+unit(own.unit)+'</span><div>'+btn('さらに前の6件', 'visitorQueuePage', 'data-step="1" '+(startIndex === 0 ? 'disabled' : ''), 'small')+btn('自分に近い6件', 'visitorQueuePage', 'data-step="-1" '+(page === 0 ? 'disabled' : ''), 'small')+'</div></div>' : '')+
        '<p class="visitor-chart-note">入場中・呼出し中の方を含め、前の方は'+before.length+unit(own.unit)+'です。前の方は6件ずつ切り替えられます。縦線は取得した時刻、点線の区間は予測です。所要時間・定員・入場間隔から計算する目安のため、順番の調整や実際の滞在時間により変わります。</p></section>' : ownDetail)+
      (snapshot.config.manualWaitMinutesEnabled ? '<p class="visitor-chart-note">この予測は現在の待ち列から計算しています。案内画面の待ち時間と異なる場合があります。</p>' : '')+
      '<div class="visitor-detail-actions">'+(!retired ? btn(own.status === 'inside' ? '退場用QRを表示' : '整理券QRを表示', 'ticketQr', 'data-id="'+esc(own.id)+'"', 'primary') : '')+btn('整理券一覧に戻る', 'closeModal')+'</div>';
  }
  S.handlers.visitorOwnRow = () => {
    if (!active()) return;
    const own = $('.visitor-own-row', node);
    if (!own) return;
    own.open = true;
    own.scrollIntoView({ block: 'start' });
    $('summary', own).focus({ preventScroll: true });
  };
  S.handlers.refreshVisitorTicket = load;
  S.handlers.visitorQueuePage = button => {
    if (!active() || !snapshot || !forecast) return;
    const count = forecast.rows.length - 1;
    page = Math.max(0, Math.min(Math.max(0, Math.ceil(count/6)-1), page+Number(button.dataset.step)));
    draw();
    $('.visitor-queue-chart', node)?.scrollIntoView({block:'start'});
  };
  await load();
}
