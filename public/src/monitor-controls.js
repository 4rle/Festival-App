import {S,$,esc,api,uid,link} from './client.js';

// A separate dialog preserves the edit form and its image preview on cancellation.
export function approveChanges(title,summary,{live=false,settings=false,action='反映する'}={}) {
  const first=(live||S.env==='live') && (settings||live) && S.monitor?.meta?.publication==='draft';
  if(first){
    title='案内を初めて公開します';
    summary='反映すると、開催前でも案内を閲覧できます。公開後はURLを変更できません。準備だけの場合は戻ってテストモードを使ってください。 '+summary;
    action='公開して反映';
  }
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog');dialog.id='monitorConfirm';
    dialog.setAttribute('aria-labelledby','monitorConfirmTitle');
    dialog.innerHTML=`<form method="dialog"><h2 id="monitorConfirmTitle">${esc(title)}</h2><p>${esc(S.monitor?.meta?.name||"")}</p><p class="scope-notice">${live?'本番の来場者画面に反映します。':S.env==='live'?'本番の来場者画面に反映します。':'このテストの画面だけに反映します。本番の案内は変わりません。'}</p><p style="white-space:pre-line">${esc(summary)}</p>${first?'<p class="link-box">'+esc(link('index').split('?')[0])+'</p>':''}<p>本当に変更しますか？</p><div class="actions"><button value="cancel" autofocus>戻る</button><button value="apply" class="primary">${esc(action)}</button></div></form>`;
    document.body.append(dialog);
    dialog.addEventListener('close',()=>{const accepted=dialog.returnValue==='apply';dialog.remove();resolve(accepted);},{once:true});
    dialog.showModal();
  });
}
export async function applySettings({ops,meta,title='変更を反映',summary='表示内容と設定を更新します。整理券・待ち列・掲示済みのQRは維持されます。',resume=false,action}={}) {
  if(!await approveChanges(title,summary,{settings:true,action}))return false;
  await api('applyChanges',{content:S.draft,version:S.monitor.draft.version,controlVersion:S.monitor.version,requestId:uid(),confirmed:true,...(ops?{ops}:{}),...(meta?{meta}:{}),...(resume?{resume:true}:{})});
  return true;
}

const paths={
  save:'M20 7 10 17l-5-5',refresh:'M20 7v5h-5M4 17v-5h5M5 8a8 8 0 0 1 13-3l2 2M4 17l2 2a8 8 0 0 0 13-3',
  add:'M12 5v14M5 12h14',edit:'m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15z',
  remove:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7',
  qr:'M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h-2zM20 14v3M14 20h3M20 20h1v1',
  key:'M14 9a5 5 0 1 1-2-4M11 9l9-6 2 2-3 3 1 2-3 2-2-1',
  back:'M19 12H5m5-5-5 5 5 5',
  arrow:'M5 12h14m-5-5 5 5-5 5',copy:'M8 8h12v13H8zM16 8V3H3v13h5',
  home:'m3 10 9-7 9 7M5 9v12h14V9M9 21v-8h6v8',
  chart:'M4 3v18h17M8 16v-5M13 16V7M18 16v-8',
  settings:'M4 7h16M4 17h16M8 4v6M16 14v6',
  calendar:'M4 5h16v16H4zM8 3v4M16 3v4M4 10h16',
  map:'m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16M15 5v16',
  palette:'M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 0-4h-1a1 1 0 0 1 0-2h4a4 4 0 0 0 4-4 9 9 0 0 0-9-8zM7 10h.01M10 6h.01M15 7h.01M6 14h.01',
  test:'M9 3h6M10 3v6l-6 10a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2L14 9V3M8 14h8',
};
const nav={overview:'chart',timeline:'chart',basic:'settings',projects:'edit',ticketDesign:'palette',map:'map',schedule:'calendar',messages:'edit',periods:'calendar',permissions:'key',tests:'test',access:'qr',data:'copy',logs:'chart'};
function nameFor(b){const t=b.textContent,a=b.dataset.act||'';return nav[b.dataset.section]||(/戻る|閉じる/.test(t)?'back':/QR/.test(t)?'qr':/パスワード/.test(t)?'key':/削除|外す|失効/.test(t)?'remove':/再読|更新|再計算/.test(t)?'refresh':/追加|作成|開始|招待/.test(t)?'add':/編集/.test(t)?'edit':/コピー|書出|取込/.test(t)?'copy':/反映|保存|適用|確認/.test(t)?'save':/テスト/.test(t)?'test':a==='home'?'home':'arrow');}
export function decorateMonitorControls(root=document) {
  for(const input of root.querySelectorAll('.check input[type=checkbox]:not([role])')) input.setAttribute('role','switch');
  for(const b of root.querySelectorAll('button,a.btn')) {
    if(b.closest('#ticketDesignPreview,.queue-timeline')||b.matches('[data-preset-color],.queue-time-row')||b.querySelector('svg')||b.children.length||!b.textContent.trim())continue;
    const text=/^(変更を確認して反映|期間・受付設定を反映|権限を反映する)$/.test(b.textContent)?(S.env==='live'?'本番に反映':'テストに反映'):b.textContent;b.classList.add('monitor-command');
    b.innerHTML=`<svg class="command-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[nameFor(b)]}"/></svg><span>${esc(text)}</span>`;
  }
}
export function observeMonitorControls(){let scheduled=false;const observer=new MutationObserver(()=>{if(scheduled)return;scheduled=true;queueMicrotask(()=>{decorateMonitorControls();scheduled=false;});});observer.observe(document.body,{childList:true,subtree:true});decorateMonitorControls();}
