import { visitorGuide, guideSection } from './visitor-guide.js';

function staffGuide() {
  return '<article class="visitor-guide staff-guide" aria-label="受付の使い方">'+
    guideSection('entry','入場用','呼び出し・入場・紙の整理券',`
      <p>未入場の整理券が「入場待ち」に表示されます。行をタップすると選択でき、選択中の行は色が変わります。複数の整理券も選択できます。</p>
      <h3>呼び出しと入場</h3>
      <p>空き枠ができると、順番に自動で呼び出します。案内を調整するときは、対象の行を選択し、上部の「呼び出し」を押してください。順番を変える場合は、その行の「1つ後ろ」「最後尾」を使います。</p>
      <p>「呼出し中」の方が来たら、整理券QRを読み取るか、行を選択して上部の「入場」を押します。呼び出し前のQRでは入場できません。</p>
      <h3>紙の整理券を発行する</h3>
      <p>組の人数を確認し、「紙券を発行」を押します。大きく表示された番号を紙に書き写してお渡しください。「発行してすぐに入場させる」は、その場でご案内する場合に使います。</p>
      <h3>QRを読み取る</h3>
      <p>「入場QRを読む」でQRリーダーを開きます。「カメラを開始」を押し、整理券QRを映してください。読取り結果を確認してからご案内します。カメラを使い終えたら「停止」を押してください。</p>
      <p>取消や保留は、行を選択して上部の「取り消し」「その他」から操作します。通信などで結果が分からない場合は、メニューのシステム情報にある「操作結果を確認」を使ってください。</p>
    `)+
    guideSection('exit','退場用','退場処理・現在の収容状況',`
      <p>下部の「退場用」に切り替えると、入場中の整理券だけが表示されます。現在の収容状況も確認できます。</p>
      <h3>退場を確認する</h3>
      <p>「退場QRを読む」でQRリーダーを開き、退場する方の整理券QRを読み取ります。紙の整理券などは、該当する行を選択して上部の「退場」を押してください。</p>
      <p>退場が反映されると収容状況が更新され、空き枠に応じて次の方を自動で呼び出します。</p>
      <p>来場者が整理券QRを開いている場合は、受付の処理後に「退場完了」と表示されます。退場後は、その整理券のQR表示が終了します。</p>
      <h3>受付の設定を確認する</h3>
      <p>右上のメニューから、動作状況・通信状況や外付けリーダーの設定を確認できます。受付を離れるときはシステム情報内の「ログアウト」を使ってください。</p>
    `)+'</article>';
}

// The close control stays in the upper-right corner at every menu depth.
export function createMenuIsland({ page, context, system, onOpen = () => {} }) {
  const dialog = document.createElement('dialog');
  dialog.id = 'appMenuDialog';
  dialog.dataset.state = 'closed';
  dialog.setAttribute('aria-labelledby', 'appMenuTitle');
  const surface = document.createElement('div');
  surface.className = 'app-menu-surface';
  const back = document.createElement('button');
  back.type = 'button';
  back.id = 'menuBack';
  back.className = 'menu-back';
  back.hidden = true;
  back.setAttribute('aria-label', '前のメニューに戻る');
  back.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>';
  dialog.append(back, surface);
  const button = document.createElement('button');
  button.id = 'menuIsland';
  button.className = 'menu-island';
  button.type = 'button';
  button.setAttribute('aria-controls', dialog.id);
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', 'メニューを開く');
  button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path class="menu-line menu-line-top" d="M5 7h14"/><path class="menu-line menu-line-middle" d="M5 12h14"/><path class="menu-line menu-line-bottom" d="M5 17h14"/></svg>';
  document.body.append(dialog, button);
  let targetOpen = false, animation = null, viewAnimation = null, revision = 0;
  let route = 'root', stack = [], sections = [], scroll, main;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fitViewport = () => { dialog.style.width = window.innerWidth + 'px'; };
  window.addEventListener('resize', () => { if (dialog.open) fitViewport(); }, {passive:true});

  function readSections() {
    const template = document.createElement('template');
    template.innerHTML = page === 'admin' ? staffGuide() : visitorGuide({embedded:true});
    return [...template.content.querySelectorAll('.guide-section')].map(section => ({
      id: section.id.slice(6),
      title: section.querySelector('summary>span').firstChild.textContent.trim(),
      content: section.querySelector('.guide-section-body').innerHTML,
    }));
  }
  const item = (title, destination, arrow = false) => '<button type="button" class="menu-title-link" data-menu-route="'+escape(destination)+'"><span class="menu-item-title">'+escape(title)+'</span>'+(arrow?'<svg class="menu-item-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>':'')+'</button>';

  function show(destination, {restore = null, movingBack = false, focus = true, animate = true} = {}) {
    route = destination;
    viewAnimation?.cancel();
    const section = sections.find(section => destination === 'guide:' + section.id);
    const title = destination === 'root' ? 'メニュー' : destination === 'help' ? 'How to use' : destination === 'system' ? 'システム情報' : section?.title || 'How to use';
    const content = destination === 'root'
      ? '<nav class="menu-title-list menu-root-list" aria-label="メニューの項目">'+item('How to use','help',true)+item('システム情報','system',true)+'</nav>'+(page==='index'?'<a class="drawer-blog" href="/blog/" target="_blank" rel="noopener noreferrer"><strong>文化祭案内室のブログ ↗</strong><small>'+escape(location.host+'/blog/')+'</small></a>':'')
      : destination === 'help'
        ? '<nav class="menu-title-list" aria-label="使い方の項目">'+sections.map(section => item(section.title,'guide:'+section.id)).join('')+'</nav>'
        : destination === 'system'
          ? '<section class="menu-system-page"><p class="app-menu-context">'+context()+'</p>'+system()+'</section>'
          : '<article class="visitor-guide menu-guide-page">'+(section?.content || '')+'</article>';
    main.dataset.view = destination;
    main.innerHTML = '<h1 id="appMenuTitle" tabindex="-1"'+(destination === 'root'?' class="visually-hidden"':'')+'>'+escape(title)+'</h1>'+content;
    back.hidden = destination === 'root';
    scroll.scrollTop = restore?.scroll || 0;
    if (focus) {
      const previous = restore?.focus && [...main.querySelectorAll('[data-menu-route]')].find(element => element.dataset.menuRoute === restore.focus);
      (previous || main.querySelector('h1')).focus({preventScroll:true});
    }
    if (animate && !reduced()) viewAnimation = main.animate([
      {opacity:0, transform:'translateX('+(movingBack?'-20px':'20px')+')'},
      {opacity:1, transform:'translateX(0)'},
    ], {duration:200, easing:'cubic-bezier(.16,1,.3,1)'});
  }

  surface.addEventListener('click', event => {
    const link = event.target.closest('[data-menu-route]');
    if (!link || !surface.contains(link)) return;
    stack.push({route, scroll:scroll.scrollTop, focus:link.dataset.menuRoute});
    show(link.dataset.menuRoute);
  });
  dialog.addEventListener('click', event => { if(page==='index' && event.target===dialog)transition(false); });
  back.addEventListener('click', () => {
    const previous = stack.pop();
    if (previous) show(previous.route, {restore:previous, movingBack:true});
  });

  async function transition(open, {restoreFocus = true} = {}) {
    if (open === targetOpen && (open || !dialog.open)) return;
    const closedClip = page === 'index' ? 'inset(0px 100% 0px 0px)' : 'inset(100% 0px 0px 0px)';
    const current = dialog.open ? getComputedStyle(surface).clipPath : closedClip;
    targetOpen = open;
    dialog.dataset.state = open ? 'opening' : 'closing';
    const offset = dialog.open ? getComputedStyle(dialog).transform : 'translateX(-100%)';
    const request = ++revision;
    animation?.cancel();
    if (open && !dialog.open) {
      onOpen();
      fitViewport();
      stack = [];
      sections = readSections();
      surface.innerHTML = '<div class="app-menu-scroll"><main class="app-menu-content app-menu-view"></main></div>';
      scroll = surface.querySelector('.app-menu-scroll');
      main = surface.querySelector('main');
      show('root', {focus:false, animate:false});
      dialog.append(button);
      dialog.showModal();
      button.focus({preventScroll:true});
    }
    if (!open) viewAnimation?.cancel();
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? 'メニューを閉じる' : 'メニューを開く');
    const to = open ? 'inset(0px 0px 0px 0px)' : closedClip;
    surface.style.clipPath = to;
    const panel = page === 'index';
    if (panel) surface.style.clipPath = 'none';
    animation = (panel ? dialog : surface).animate(panel
      ? [{transform:offset}, {transform:open?'translateX(0)':'translateX(-100%)'}]
      : [{clipPath:current},{clipPath:to}], {
      duration:reduced()?0:open?360:220,
      easing:open?'cubic-bezier(.16,1,.3,1)':'cubic-bezier(.4,0,1,1)',
    });
    try { await animation.finished; } catch { return; }
    if (request !== revision) return;
    animation = null;
    dialog.dataset.state = targetOpen ? 'open' : 'closed';
    if (!targetOpen) {
      dialog.close();
      back.hidden = true;
      (document.querySelector('#visitorMenuSlot') || document.body).append(button);
      if (restoreFocus) button.focus({preventScroll:true});
    }
  }
  button.addEventListener('click', () => { transition(!targetOpen).catch(()=>{}); });
  dialog.addEventListener('cancel', event => { event.preventDefault(); transition(false).catch(()=>{}); });
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const focusable = [...dialog.querySelectorAll('button,summary,select,input,textarea,a[href],[tabindex]:not([tabindex="-1"])')]
      .filter(element => !element.disabled && element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden');
    const first = focusable[0], last = focusable.at(-1);
    if (!first) return;
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  return {open:()=>transition(true), close:options=>transition(false,options), get isOpen(){return dialog.open;}};
}
