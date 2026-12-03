import { $, S, btn, esc, list, modal, confirmAction, clearVisitorSession } from './client.js';

const normalize = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase().trim();

export function mountVisitorToolbar({ projects, openProject, openEvent, openTicket }) {
  const header = document.createElement('header');
  header.className = 'visitor-toolbar';
  header.innerHTML = '<div class="visitor-tools"><div id="visitorMenuSlot"></div><div class="visitor-search"><input type="search" autocomplete="off" maxlength="100" enterkeyhint="search" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="visitorMatches" aria-label="整理券番号・企画・イベントを検索" placeholder="整理券番号・イベントを検索"><div id="visitorMatches" role="listbox" aria-label="検索候補" hidden></div><div class="visually-hidden" role="status"></div></div><button type="button" class="guest-avatar" aria-label="アカウントを確認" aria-haspopup="dialog"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="3.3"/><path d="M4.5 20c0-6.5 15-6.5 15 0"/></svg></button></div>';
  $('#app').before(header);
  $('#visitorMenuSlot').append($('#menuIsland'));
  const input = header.querySelector('input'), box = $('#visitorMatches');
  const status = header.querySelector('[role=status]');
  let matches = [], cursor = -1;
  function close() {
    box.hidden = true;
    cursor = -1;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
  }
  function suggest() {
    if (!S.content) return close();
    const query = normalize(input.value);
    const found = text => normalize(text).includes(query);
    const canSearch = Boolean(!S.preview && S.public?.settings?.allowSearch);
    const tickets = canSearch ? [...new Set([...S.knownIds,...S.tickets.map(t=>t.id)])].filter(found).slice(0,3).map(id => ({label:id,type:'整理券',run:()=>openTicket(id)})) : [];
    const lookup = canSearch && (!query || /^(?:[a-z0-9-]+-)?\d+$/i.test(query)) && !tickets.some(t=>normalize(t.label)===query)
      ? [{label:query ? input.value.trim() : '整理券番号で検索',type:'番号検索',run:()=>openTicket(query.toUpperCase())}] : [];
    const venues = projects().filter(p=>found([p.name,p.room,p.category].join(' '))).slice(0,4)
      .map(p=>({label:p.name,type:'企画',run:()=>openProject(p.id)}));
    const events = list(S.content.timetable).filter(e=>found([e.name,e.place,e.date].join(' '))).slice(0,4)
      .map(e=>({label:e.name,type:[e.date,e.start].filter(Boolean).join(' '),run:()=>openEvent(e)}));
    matches = [...tickets,...lookup,...venues,...events];
    cursor = -1;
    box.innerHTML = matches.length ? matches.map((m,i)=>'<div role="option" id="visit-result-'+i+'" data-match="'+i+'" aria-selected="false"><strong>'+esc(m.label)+'</strong><small>'+esc(m.type)+'</small></div>').join('') : '<div class="search-empty">候補が見つかりません</div>';
    status.textContent = matches.length+'件の候補';
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded','true');
    box.hidden=false;
  }
  function choose(index) {
    const match = matches[index];
    if (!match) return;
    close(); input.value='';input.blur();match.run();
  }
  input.addEventListener('focus',suggest);
  input.addEventListener('click',()=>{if(box.hidden)suggest();});
  input.addEventListener('input',suggest);
  input.addEventListener('keydown',e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'){close();return;}
    if(e.key==='Enter' && !box.hidden){e.preventDefault();choose(cursor<0?0:cursor);return;}
    if(!['ArrowDown','ArrowUp'].includes(e.key))return;
    e.preventDefault(); if(box.hidden)suggest(); if(!matches.length)return;
    cursor = e.key==='ArrowDown' ? (cursor+1)%matches.length : (cursor<=0?matches.length-1:cursor-1);
    for(const opt of box.querySelectorAll('[role=option]'))opt.setAttribute('aria-selected',String(+opt.dataset.match===cursor));
    const active=box.children[cursor];input.setAttribute('aria-activedescendant',active.id);active.scrollIntoView({block:'nearest'});
  });
  box.addEventListener('pointerdown',e=>e.preventDefault());
  box.addEventListener('click',e=>{const opt=e.target.closest('[data-match]');if(opt)choose(+opt.dataset.match);});
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('.visitor-search'))close();});
  input.addEventListener('blur',close);
  header.querySelector('.guest-avatar').onclick=()=>{
    close();
    const guest=S.auth?.currentUser?.isAnonymous && !S.preview;
    modal('アカウント', '<p class="account-identity">'+(guest?'ゲスト':esc(S.auth?.currentUser?.email || 'プレビュー'))+'</p>'+(guest?'<p>このブラウザーにゲスト情報と整理券の記録を保存しています。</p>'+btn('この端末のゲストデータを削除','clearVisitor','','danger'):''));
  };
  S.handlers.clearVisitor=()=>confirmAction('ゲストデータを削除しますか？','このブラウザーで取得したすべての文化祭の整理券が開けなくなります。発券済みの整理券は取り消されません。テスト中は招待リンクから入り直してください。',clearVisitorSession);
}

