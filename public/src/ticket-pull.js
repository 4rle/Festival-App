import { S } from './client.js';

// Listen on the stable app root; ticket contents are replaced by the live poll.
export function bindTicketPull(refresh) {
  const root = document.getElementById('app');
  const threshold = 72;
  let start = null;
  let ready = false;
  let busy = false;
  let hideTimer;

  function cancel() {
    if (start?.status.isConnected) start.status.textContent = '';
    start = null;
    ready = false;
  }
  root.addEventListener('touchstart', event => {
    cancel();
    const status = document.getElementById('ticketPullStatus');
    if (!status || busy || S.preview || !S.public?.effective.running ||
        event.touches.length !== 1 || window.scrollY > 1 ||
        !event.target.closest('.visitor-main')) return;
    const touch = event.touches[0];
    start = { x:touch.clientX, y:touch.clientY, status };
  }, {passive:true});

  root.addEventListener('touchmove', event => {
    if (!start) return;
    const touch = event.touches[0];
    if (!start.status.isConnected || event.touches.length !== 1 || window.scrollY > 1) return cancel();
    const dy = touch.clientY - start.y, dx = Math.abs(touch.clientX - start.x);
    if (dy < 0 || dx > Math.max(8, dy)) return cancel();
    if (dy < 8) { ready = false; start.status.textContent = ''; return; }
    if (!event.cancelable) return cancel();
    event.preventDefault();
    clearTimeout(hideTimer);
    ready = dy >= threshold;
    const label = ready ? '離して更新' : '下に引いて更新';
    if (start.status.textContent !== label) start.status.textContent = label;
  }, {passive:false});

  root.addEventListener('touchcancel', cancel, {passive:true});
  root.addEventListener('touchend', async () => {
    if (!start?.status.isConnected || !ready || busy) return cancel();
    const {status} = start;
    start = null; ready = false; busy = true;
    status.textContent = '更新中…';
    try {
      await refresh();
      status.textContent = '更新しました';
    } catch {
      status.textContent = '更新できませんでした。もう一度下に引いてください';
    } finally {
      busy = false;
      hideTimer = setTimeout(()=>{ status.textContent = ''; }, 3000);
    }
  }, {passive:true});
}
