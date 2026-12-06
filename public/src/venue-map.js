import {firstDay,receptionLabel} from './review.cjs';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { CupertinoPane } from 'cupertino-pane';
import { materialSelect } from './material-select.js';
import { S, $, esc, list, icon, modal } from './client.js';

const pinIcons = {
  food: {
    label: '飲食',
    genre: /飲食|食事|模擬店|喫茶|カフェ|軽食|フード|屋台|café|\b(?:food|dining|restaurant|cafe)\b/i,
    path: 'M3 3h2v5h1V3h2v5h1V3h2v5a4 4 0 0 1-3 3.87V21H6v-9.13A4 4 0 0 1 3 8V3Zm16 0h2v18h-2v-7h-4V9a6 6 0 0 1 4-6Z',
  },
  music: {
    label: '音楽',
    genre: /音楽|演奏|合唱|軽音|ライブ|\b(?:music|concert)\b/i,
    path: 'M10 5v10.3a4.2 4.2 0 0 0-2-.5c-2.2 0-4 1.4-4 3.1S5.8 21 8 21s4-1.4 4-3.1V9l6-1.6v5.9a4.2 4.2 0 0 0-2-.5c-2.2 0-4 1.4-4 3.1S13.8 19 16 19s4-1.4 4-3.1V2.3L10 5Z',
  },
  stage: {
    label: 'ステージ',
    genre: /公演|舞台|ステージ|発表|演劇|ダンス|ショー|\b(?:stage|show|theater|theatre)\b/i,
    path: 'M3 4h18v3H3V4Zm1 4h6c0 4.7-1.8 7.2-4 8v4H4V8Zm10 0h6v12h-2v-4c-2.2-.8-4-3.3-4-8ZM7 18h10v2H7v-2Z',
  },
  game: {
    label: '体験・ゲーム',
    genre: /体験|ゲーム|アトラクション|ワークショップ|縁日|\b(?:game|games|activity|workshop)\b/i,
    path: 'M7.5 6h9c2.1 0 3.5 1.4 4.1 3.3l1.3 6c.6 2.7-2.4 4.4-4.3 2.7l-3-2.6H9.4l-3 2.6c-1.9 1.7-4.9 0-4.3-2.7l1.3-6C4 7.4 5.4 6 7.5 6ZM7 8.5v2H5v1.7h2v2h1.7v-2h2v-1.7h-2v-2H7Zm8.6 3.3a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm2.8 2.4a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z',
  },
  rest: {
    label: '休憩',
    genre: /休憩|休息|休み処|\b(?:rest|lounge)\b/i,
    path: 'M5 5h14v6H5V5Zm-2 8h18v3h-2v4h-2v-4H7v4H5v-4H3v-3Z',
  },
  exhibit: {
    label: '展示',
    genre: /展示|ギャラリー|博物|\b(?:exhibit|exhibition|gallery|museum)\b/i,
    path: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm0 2v12h16V6H4Zm2 10 3.5-4 2.3 2.5 3-3.5 3.2 5H6Zm9.5-6a1.25 1.25 0 1 0 0-2.5 1.25 1.25 0 0 0 0 2.5Z',
  },
  shop: {
    label: '販売',
    genre: /販売|売店|物販|ショップ|\b(?:shop|store|market)\b/i,
    path: 'M8 7V6a4 4 0 1 1 8 0v1h3l2 14H3L5 7h3Zm2 0h4V6a2 2 0 0 0-4 0v1Zm0 3H8v2h2v-2Zm6 0h-2v2h2v-2Z',
  },
  info: {
    label: '案内',
    genre: /案内|受付|インフォメーション|\b(?:info|information|reception)\b/i,
    path: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4a1.2 1.2 0 1 1 0 2.4A1.2 1.2 0 0 1 12 7Zm-1 4h2v6h-2v-6Z',
  },
};
const legacyPinIcons = { food: 'food', game: 'game', star: 'exhibit', rest: 'rest', info: 'info' };

function pinIconFor(pin, project) {
  for (const genre of [project?.category, pin.genre]) {
    const match = Object.values(pinIcons).find((icon) => icon.genre.test(genre || ''));
    if (match) return match;
  }
  return pinIcons[legacyPinIcons[pin.kind]] || pinIcons.info;
}

function pinStyle(color) {
  if (!/^#[0-9a-f]{6}$/i.test(color || '')) return '';
  const linear = color.slice(1).match(/../g).map((pair) => {
    const value = parseInt(pair, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const [red, green, blue] = linear;
  const luminance = red * 0.2126 + green * 0.7152 + blue * 0.0722;
  // Darken bright backgrounds enough for at least 4.5:1 contrast with white.
  const maxLuminance = 0.18;
  if (luminance > maxLuminance) {
    const hex = linear.map((channel) => {
      const shade = channel * maxLuminance / luminance;
      const value = shade <= 0.0031308 ? shade * 12.92 : 1.055 * shade ** (1 / 2.4) - 0.055;
      return Math.floor(value * 255).toString(16).padStart(2, '0');
    }).join('');
    color = `#${hex}`;
  }
  return ` style="--pin-color:${color}"`;
}
let activeMap = null;
let activePane = null;
let drawerNode = null;
let resizeObserver = null;
let returnFocus = null;
let updateVenueStatus = null;
export function refreshVenueStatus() { updateVenueStatus?.(); }

export function closeVenuePane() {
  const pane = activePane;
  activePane = null;
  pane?.destroy({animate:false});
  drawerNode?.remove();
  drawerNode = null;
  updateVenueStatus = null;
  if(returnFocus?.isConnected) returnFocus.focus({preventScroll:true});
}
export function disposeVenueMap() {
  closeVenuePane();
  resizeObserver?.disconnect();
  activeMap?.remove();
  activeMap = null;
}
function projectQueueDetails(project, pid) {
  if (!project?.queueEnabled) return '<p class="badge">会場案内</p>';
  const status = S.public?.status?.[pid];
  const running = S.public?.effective?.running;
  const unit = status?.unit === 'people' ? '人' : '組';
  const counts = running && status
    ? `待機 ${esc(status.waiting ?? 0)}${unit} · 入場中 ${esc(status.inside ?? 0)}${unit}` : '受付準備中';
  const calls = running && status?.calledIds?.length ? '<p>呼出し中 ' + esc(status.calledIds.join(' / ')) + '</p>' : '';
  const reason=receptionLabel(S.public,pid);
  const hint=reason==='紙券のみ'?'受付で紙の整理券をお受け取りください。':reason?'現在、スマホでの新規発券はできません。':'整理券は、この会場の受付にあるQRコードから取得できます。';
  return `<div class="venue-wait"><strong>${esc(reason||String(status?.waitMinutes??'—'))}</strong>${reason?'':'<span>分待ち</span>'}<span>${counts}</span></div>${calls}<p class="reception-qr-hint">${hint}</p>`;
}
export function renderVenueMap(target, content, {focusProject=''}={}) {
  disposeVenueMap();
  const floors=list(content.map?.floors), pins=list(content.map?.pins);
  const focused=focusProject&&content.projects?.[focusProject];
  const focusPin=focused?.visible&&pins.find(p=>p.projectId===focusProject&&floors.some(f=>f.id===p.floorId));
  const showUnplaced=()=>{
    if(!focused?.visible||focusPin)return;
    const place=[focused.room,focused.floor].filter(Boolean).join(' · ');
    modal(focused.name,`${place?`<p>${esc(place)}</p>`:''}<p class="muted">マップ上の位置は未登録です。</p>${projectQueueDetails(focused,focusProject)}${focused.imageUrl?`<div class="venue-gallery"><img src="${esc(focused.imageUrl)}" alt=""></div>`:''}${focused.description?`<p class="venue-description">${esc(focused.description)}</p>`:''}`);
  };
  if(!floors.length){target.innerHTML='<div class="empty">地図がまだ登録されていません</div>';showUnplaced();return;}
  let floorId=focusPin?.floorId||S.mapFloor||floors[0].id;
  if(!floors.some(f=>f.id===floorId))floorId=floors[0].id;
  target.innerHTML='<section class="venue-map-shell" aria-label="校内マップ"><div class="map-floating-controls"><div class="floor-split"><button type="button" id="mapFit"></button>'+materialSelect('表示する階','mapFloor',floors.map(f=>[f.id,f.name]),floorId)+'</div></div><div id="venueMap" class="venue-map" aria-label="ドラッグやピンチで移動・拡大できる校内マップ"></div></section>';
  const map=L.map($('#venueMap',target),{crs:L.CRS.Simple,zoomAnimation:false,minZoom:-5,maxZoom:2,zoomSnap:.25,zoomControl:false,attributionControl:true});
  activeMap=map;
  L.control.zoom({position:'bottomright',zoomInTitle:'地図を拡大',zoomOutTitle:'地図を縮小'}).addTo(map);
  let layer=null,markers=L.layerGroup().addTo(map),bounds,selectedId='',markerEntries=[];
  let labelFrame;
  function layoutLabels() {
    cancelAnimationFrame(labelFrame);
    labelFrame=requestAnimationFrame(()=>{
      if(activeMap!==map)return;
      const bounds=map.getContainer().getBoundingClientRect();
      const rects=markerEntries.map(({marker})=>marker.getElement()?.querySelector('.venue-pin-dot')?.getBoundingClientRect()).filter(Boolean);
      for(const {pin,marker} of [...markerEntries].sort((a,b)=>Number(b.pin.id===selectedId)-Number(a.pin.id===selectedId))) {
        const el=marker.getElement(),label=el?.querySelector('.venue-pin-label');if(!label)continue;
        el.classList.toggle('is-selected',pin.id===selectedId);
        label.hidden=false;
        const rect=label.getBoundingClientRect();
        const own=el.querySelector('.venue-pin-dot').getBoundingClientRect();
        const collides=rects.some(r=>!(r.left===own.left&&r.top===own.top)&&rect.left<r.right+4&&rect.right>r.left-4&&rect.top<r.bottom+4&&rect.bottom>r.top-4);
        if(collides||rect.left<bounds.left+4||rect.right>bounds.right-4||rect.top<bounds.top||rect.bottom>bounds.bottom||map.getZoom() < -3)label.hidden=true;
        else rects.push(rect);
      }
    });
  }
  map.on('zoomend moveend resize',layoutLabels);
  function showFloor(id,selected=null) {
    closeVenuePane();
    S.mapFloor=id;
    $('#mapFit',target).textContent=(floors.find(f=>f.id===id)?.name || id)+' 全体';
    const floor=floors.find(f=>f.id===id),height=Number(floor.height)||750,width=Number(floor.width)||1200;
    if(layer)map.removeLayer(layer);
    markers.clearLayers();
    markerEntries=[];
    bounds=L.latLngBounds([[0,0],[height,width]]);
    if(floor.imageUrl)layer=L.imageOverlay(floor.imageUrl,bounds,{alt:floor.name+'の校内マップ'}).addTo(map);
    map.setMaxBounds(bounds.pad(.45));
    map.fitBounds(bounds,{padding:[28,70],animate:false});
    const minimum=map.getBoundsZoom(bounds,false,[30,80]);map.setMinZoom(Math.min(minimum,-1));
    for(const pin of pins.filter(p=>p.floorId===id)) {
      const project=content.projects?.[pin.projectId];
      if(project && !project.visible)continue;
      const name=pin.name||project?.name||'会場';
      const glyph = pinIconFor(pin, project);
      const marker = L.marker([(1-pin.y)*height, pin.x*width], {
        title: name,
        keyboard: true,
        icon: L.divIcon({
          className: 'venue-marker',
          html: `<span class="venue-pin-dot"${pinStyle(pin.color)}><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="${glyph.path}"/></svg></span><span class="venue-pin-label">${esc(name)}</span>`,
          iconSize: [44, 44],
          iconAnchor: [22, 22],
        }),
      }).addTo(markers);
      const element = marker.getElement();
      element.setAttribute('aria-label', `${name}（${glyph.label}）`);
      element.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (!event.repeat) marker.fire('click');
      });
      markerEntries.push({pin,marker});
      marker.on('click',()=>openDetails(pin,project,marker));
    }
    const match=selected&&markerEntries.find(entry=>entry.pin===selected);
    if(match)openDetails(match.pin,content.projects?.[match.pin.projectId],match.marker);
    layoutLabels();
  }
  function openDetails(pin,project,marker) {
    closeVenuePane(); returnFocus=marker.getElement();selectedId=pin.id;layoutLabels();
    drawerNode=document.createElement('section');
    drawerNode.className='venue-pane';drawerNode.id='venueDetails';
    drawerNode.setAttribute('role','dialog');drawerNode.setAttribute('aria-modal','false');drawerNode.setAttribute('aria-labelledby','venueDetailsTitle');
    const images=(list(pin.images).length?list(pin.images):[project?.imageUrl]).filter(Boolean).slice(0,4);
    drawerNode.innerHTML='<div class="venue-detail-heading"><div><h2 id="venueDetailsTitle">'+esc(pin.name||project?.name||'会場')+'</h2><p class="venue-room">'+esc([floors.find(f=>f.id===S.mapFloor)?.name,project?.room,pin.genre||project?.category].filter(Boolean).join(' · '))+'</p></div><div class="pane-heading-actions"><button type="button" class="pane-expand" aria-expanded="false" aria-label="会場情報を広げる">'+icon('down')+'</button><button type="button" class="pane-close" aria-label="会場情報を閉じる">'+icon('close')+'</button></div></div><div class="venue-detail-content" overflow-y><div id="venueLiveStatus" aria-live="polite"></div>'+(images.length?'<div class="venue-gallery" aria-label="会場の写真">'+images.map((src,i)=>'<a href="'+esc(src)+'" target="_blank" rel="noopener"><img src="'+esc(src)+'" loading="lazy" alt="'+esc((pin.name||project?.name||'会場')+'の写真 '+(i+1))+'"></a>').join('')+'</div>':'')+(pin.organizer?'<p class="venue-organizer">主催 '+esc(pin.organizer)+'</p>':'')+'<p class="venue-description">'+esc(pin.description||project?.description||'会場の詳細はスタッフへお尋ねください。')+'</p></div>';
    document.body.append(drawerNode);
    const bottomOffset=$('.bottom-tabs')?.getBoundingClientRect().height||84;
    const height=window.innerHeight-bottomOffset, middleHeight=Math.min(390,height*.5), reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const detailNode=drawerNode;
    updateVenueStatus=()=>{
      const target=detailNode.querySelector('#venueLiveStatus');if(!target)return;
      target.innerHTML=projectQueueDetails(project,pin.projectId);
    };
    updateVenueStatus();
    const pane=new CupertinoPane(drawerNode,{parentElement:document.body,cssClass:'venue-pane-shell',initialBreak:'middle',bottomOffset,backdrop:false,buttonDestroy:false,showDraggable:true,dismissible:false,topperOverflow:true,scrollZeroDragBottom:true,preventClicks:true,touchMoveStopPropagation:false,touchAngle:45,animationDuration:reduced?0:240,breaks:{top:{enabled:true,height:height*.9},middle:{enabled:true,height:middleHeight},bottom:{enabled:true,height:Math.min(136,height*.3)}},events:{onTransitionEnd:()=>{if(activePane!==pane)return;const top=isAtTop();const button=$('.pane-expand',drawerNode);button?.setAttribute('aria-expanded',String(top));button?.setAttribute('aria-label',top?'会場情報を縮める':'会場情報を広げる');},onDidDismiss:()=>{if(activePane===pane){activePane=null;drawerNode?.remove();drawerNode=null;updateVenueStatus=null;if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});}}}});
    activePane=pane;
    const isAtTop=()=>Math.abs(pane.getPanelTransformY()-(window.innerHeight-bottomOffset-pane.getPaneHeight()))<3;
    const expandButton=$('.pane-expand',drawerNode);
    expandButton.onclick=async()=>{
      const expanded=!isAtTop();
      await pane.moveToBreak(expanded?'top':'middle');
      if(activePane!==pane)return;
      expandButton.setAttribute('aria-expanded',String(expanded));
      expandButton.setAttribute('aria-label',expanded?'会場情報を縮める':'会場情報を広げる');
    };
    $('.pane-close',drawerNode).onclick=closeVenuePane;
    drawerNode.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();closeVenuePane();}};
    const presentedNode=drawerNode;
    pane.present({animate:!reduced}).then(()=>{if(activePane===pane && presentedNode.isConnected) $('.pane-close',presentedNode)?.focus({preventScroll:true});});
    map.panTo(marker.getLatLng(),{animate:false});
    map.panBy([0,middleHeight/2],{animate:false});
  }
  $('[name=mapFloor]',target).onchange=e=>{showFloor(e.target.value);$('[name=mapFloor] button',target)?.focus({preventScroll:true});};
  $('#mapFit',target).onclick=()=>{closeVenuePane();map.fitBounds(bounds,{padding:[28,70],animate:!matchMedia('(prefers-reduced-motion: reduce)').matches});};
  showFloor(floorId,focusPin);
  showUnplaced();
  resizeObserver=new ResizeObserver(()=>{if(activeMap===map)map.invalidateSize({pan:false});});resizeObserver.observe($('#venueMap',target));
  S.closeVenuePane=closeVenuePane;
}

const agendaTimers=new WeakMap();
export function renderAgenda(target,content,{dates=[]}={}) {
  clearInterval(agendaTimers.get(target));
  const events=list(content.timetable),days=[...new Set([...dates,...events.map(e=>e.date)])].sort();
  if(!days.length){target.innerHTML='<div class="empty">予定がまだ登録されていません</div>';return;}
  const zoneName=S.public?.meta?.timezone||'Asia/Tokyo';
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:zoneName}).format(new Date());
  let day=firstDay(days,S.scheduleDate,today);
  function draw(){
    S.scheduleDate=day;
    const items=events.filter(e=>e.date===day).sort((a,b)=>a.start.localeCompare(b.start)||a.end.localeCompare(b.end));
    const zone=S.public?.meta?.timezone||'Asia/Tokyo',now=new Date();
    const dateStr=new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(now);
    const nowStr=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit'}).format(now);
    target.innerHTML='<section class="agenda"><div class="agenda-title">'+materialSelect('開催日','scheduleDate',days.map(d=>[d,d+'（'+'日月火水木金土'[new Date(d+'T12:00:00Z').getUTCDay()]+'）'+(d===dateStr?' 今日':'')]),day)+'</div>'+(items.length?'<ol class="agenda-list">'+items.map(e=>{const state=day===dateStr&&e.start<=nowStr&&nowStr<e.end?'now':day<dateStr||day===dateStr&&e.end<=nowStr?'past':'next';return '<li class="agenda-item is-'+state+'"><div class="agenda-time"><time datetime="'+esc(e.date+'T'+e.start)+'">'+esc(e.start)+'</time><span>'+esc(e.end)+'</span></div><button class="agenda-event" type="button" data-agenda-event="'+esc(e.id)+'"><div class="agenda-event-top"><span class="badge">'+esc(e.place||'会場調整中')+'</span>'+(e.category?'<span class="badge">'+esc(e.category)+'</span>':'')+(state==='now'?'<span class="agenda-live">開催中</span>':'')+'</div><h3>'+esc(e.name)+'</h3>'+(e.description?'<p>'+esc(e.description)+'</p>':'')+'<span class="event-more">詳しく見る <span aria-hidden="true">↗</span></span></button></li>';}).join('')+'</ol>':'<div class="empty">この日の予定はまだありません</div>')+'</section>';
    $('[name=scheduleDate]',target).onchange=e=>{day=e.target.value;draw();$('[name=scheduleDate] button',target)?.focus({preventScroll:true});};
    for(const button of target.querySelectorAll('[data-agenda-event]'))button.onclick=()=>{const e=items.find(e=>e.id===button.dataset.agendaEvent);modal(e.name,'<p class="badge">'+esc(e.date)+' '+esc(e.start)+'–'+esc(e.end)+'</p><p>'+esc(e.place)+'</p><p>'+esc(e.description)+'</p>');};
  }
  draw();
  agendaTimers.set(target,setInterval(()=>{if(!target.isConnected){clearInterval(agendaTimers.get(target));return;}if(!$('#modal').open && !target.contains(document.activeElement))draw();},30000));
}


