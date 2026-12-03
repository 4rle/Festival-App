import {esc} from './client.js';

export function fileDrop(label, name, accept, hint) {
  return `<label class="field file-field"><span>${esc(label)}</span>
    <span class="file-drop">
      <input type="file" name="${esc(name)}" accept="${esc(accept)}" aria-label="${esc(label)}" aria-describedby="${name}-hint">
      <span class="drop-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4m-4 4 4-4 4 4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg></span>
      <strong class="drop-title"><span class="drop-idle">ファイルを選択</span><span class="drop-ready">ここにドロップ</span></strong>
      <span class="drop-hint" id="${name}-hint">ドラッグ＆ドロップ · ${esc(hint)}</span>
      <span class="drop-result" role="status"></span>
    </span></label>`;
}

export function showFileName(input) {
  input.closest('.file-drop').querySelector('.drop-result').textContent = input.files[0]?.name || '';
}

export function bindFileDrops() {
  let active;
  function highlight(zone, state) {
    if (active && active !== zone) delete active.dataset.drag;
    if (zone) zone.dataset.drag = state;
    active = zone;
  }
  function target(event) {
    const modal = event.target.closest?.('dialog:modal') || document.querySelector('dialog:modal');
    const direct = event.target.closest?.('.file-drop');
    if (direct && (!modal || modal.contains(direct)) && !direct.querySelector('input').disabled) return direct;
    let match, distance = 49;
    for (const input of (modal || document).querySelectorAll('.file-drop input:not(:disabled)')) {
      const zone = input.parentElement, rect = zone.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const dx = Math.max(rect.left-event.clientX, 0, event.clientX-rect.right);
      const dy = Math.max(rect.top-event.clientY, 0, event.clientY-rect.bottom);
      const gap = Math.hypot(dx, dy);
      if (gap < distance) { match = zone; distance = gap; }
    }
    return match;
  }
  function track(event) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    const zone = target(event);
    const inside = zone?.contains(event.target);
    highlight(zone, inside ? 'over' : 'near');
    event.dataTransfer.dropEffect = inside ? 'copy' : 'none';
  }
  document.addEventListener('dragenter', track);
  document.addEventListener('dragover', track);
  document.addEventListener('dragleave', event => { if (!event.relatedTarget) highlight(); });
  document.addEventListener('dragend', () => highlight());
  window.addEventListener('blur', () => highlight());
  document.addEventListener('change', event => {
    if (event.target.matches('.file-drop input')) showFileName(event.target);
  }, true);
  document.addEventListener('drop', event => {
    highlight();
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    const zone = target(event);
    if (!zone?.contains(event.target)) return;
    const input = zone.querySelector('input');
    const files = event.dataTransfer.files, file = files[0];
    const result = zone.querySelector('.drop-result');
    if (files.length !== 1) { result.textContent = 'ファイルを1つずつ選んでください。'; return; }
    if (!input.accept.split(',').some(type => type[0] === '.' ? file.name.toLowerCase().endsWith(type) : file.type === type)) {
      result.textContent = 'この形式は読み込めません。上記の形式を選んでください。';
      return;
    }
    input.files = files;
    input.dispatchEvent(new Event('input', {bubbles:true}));
    input.dispatchEvent(new Event('change', {bubbles:true}));
  });
}
