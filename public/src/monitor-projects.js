import {S,$,$$,esc,btn,input,select,modal,closeModal,empty,unit} from './client.js';
import {rows,planBatch,switches,numbers} from './project-batch.mjs';

const initial=()=>({search:'',category:'',tag:'',state:'',sort:'order',reverse:false});
let scope='',filter=initial();
const options=values=>[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ja',{numeric:true}));
const sortOptions=[['order','表示順'],['id','企画ID'],['name','企画名'],['category','分類'],['tag','管理タグ'],['floor','階・棟'],['room','会場'],['state','受付方式']];
const states=[['','すべて'],['on','新規受付オン'],['off','新規受付オフ'],['groups','組数方式'],['people','人数方式'],['none','整理券なし'],['unset','条件未設定'],['hidden','案内に非表示']];
export function projectList(body,tools) {
  const key=JSON.stringify([S.festivalId,S.env]);
  if(scope!==key) {scope=key;filter=initial();}
  const projects=S.draft.projects || {},ops=S.monitor.ops;
  const categories=options(Object.values(projects).map(p=>p.category));
  const labels=options(Object.keys(projects).flatMap(id=>ops.projectTags?.[id] || []));
  if(!categories.includes(filter.category)) filter.category='';
  if(!labels.includes(filter.tag)) filter.tag='';
  const selected=new Set();
  let shown=[];
  body.innerHTML=`<div class="pm-head"><strong>全${Object.keys(projects).length}企画</strong><div class="actions">${btn('Excel・CSVを取り込む','openWorkbookImport')}${btn('企画を追加','projectEdit','','primary')}</div></div>
  <section class="pm-tools" aria-label="企画を探す">
    <div class="pm-fields">${input('検索','search',filter.search,'search','placeholder="企画名・ID・会場・タグ"')}
    ${select('管理タグ','tag',[['','すべて'],...labels],filter.tag)}
    ${select('受付・表示','state',states,filter.state)}
    ${select('並べ替え','sort',sortOptions,filter.sort)}
    <button type="button" class="pm-direction" aria-label="昇順と降順を切り替える"><span></span></button></div>
    <div class="pm-chips" role="group" aria-label="分類で絞り込む">${['',...categories].map(c=>`<button type="button" data-category="${esc(c)}" aria-pressed="${c===filter.category}"><span>${esc(c || 'すべて')}</span></button>`).join('')}
    <button type="button" class="ghost pm-reset"><span>条件をリセット</span></button></div>
  </section>
  <div class="pm-bar"><label class="pm-all"><input type="checkbox">表示中をすべて選択</label><span role="status" class="pm-count"></span>
    <button type="button" class="ghost pm-clear"><span>選択解除</span></button><button type="button" class="primary pm-bulk">一括編集</button></div>
  <div class="pm-grid"></div>`;
  const grid=$('.pm-grid',body),all=$('.pm-all input',body),bulk=$('.pm-bulk',body),clear=$('.pm-clear',body);
  function sync() {
    all.checked=shown.length>0 && selected.size===shown.length;
    all.indeterminate=selected.size>0 && selected.size<shown.length;
    all.disabled=!shown.length;
    bulk.disabled=clear.disabled=!selected.size;
    $('.pm-bar',body).classList.toggle('has-selection',selected.size>0);
    $('.pm-count',body).textContent=shown.length+'件表示　'+selected.size+'件選択';
    for(const card of $$('[data-project-card]',grid)){
      const checked=selected.has(card.dataset.projectCard);
      $('.pm-pick input',card).checked=checked;
      card.classList.toggle('is-picked',checked);
    }
  }
  function refresh() {
    shown=rows(projects,ops,filter);
    const visible=new Set(shown.map(r=>r.id));
    for(const id of selected) if(!visible.has(id)) selected.delete(id);
    $('.pm-direction span',body).textContent=filter.reverse?'↓ 降順':'↑ 昇順';
    for(const b of $$('[data-category]',body)) b.setAttribute('aria-pressed',String(b.dataset.category===filter.category));
    grid.innerHTML=shown.map(({id,p,op,labels})=>{
      const info=!p.queueEnabled?'整理券なし':!op?'受付条件が未設定':(op.unit==='people'?'人数方式':'組数方式')+' · 定員 '+op.capacity+unit(op.unit);
      return `<article class="card pm-card" data-project-card="${esc(id)}">
        <label class="pm-pick"><input type="checkbox" aria-label="${esc(id+' '+p.name+' を選択')}"><span>${esc(id)}${p.category?'　'+esc(p.category):''}</span><small>表示順 ${esc(p.order || 0)}</small></label>
        <h2>${esc(p.name)}</h2>${p.floor||p.room?'<p>'+esc([p.floor,p.room].filter(Boolean).join(' · '))+'</p>':''}
        <div class="pm-meta"><span>${esc(info)}</span>${p.queueEnabled && op?'<span>新規受付'+(op.receptionEnabled?'オン':'オフ')+'</span>':''}${!p.visible?'<span>非表示</span>':''}${S.monitor.status[id]?.unitLocked?'<span>発券済み・単位固定</span>':''}</div>
        ${labels.length?'<div class="pm-tags">'+labels.map(t=>'<button type="button" data-tag="'+esc(t)+'" aria-label="'+esc(t+' で絞り込む')+'"><span>#'+esc(t)+'</span></button>').join('')+'</div>':''}
        <div class="actions">${btn('編集する','projectEdit','data-pid="'+esc(id)+'"')}${btn('削除','projectDelete','data-pid="'+esc(id)+'"','danger small')}</div></article>`;
    }).join('') || empty(Object.keys(projects).length?'条件に合う企画はありません。':'企画を追加してください。');
    sync();
  }
  const toolsEl=$('.pm-tools',body);
  toolsEl.oninput=e=>{if(e.target.name==='search'){filter.search=e.target.value;refresh();}};
  toolsEl.onchange=e=>{if(['tag','state','sort'].includes(e.target.name)){filter[e.target.name]=e.target.value;refresh();}};
  toolsEl.onclick=e=>{
    const chip=e.target.closest('[data-category]');
    if(chip) {filter.category=chip.dataset.category;refresh();}
    if(e.target.closest('.pm-direction')) {filter.reverse=!filter.reverse;refresh();}
    if(e.target.closest('.pm-reset')) {
      filter=initial();
      for(const n of ['search','tag','state','sort']) $('[name='+n+']',toolsEl).value=filter[n];
      refresh();
    }
  };
  grid.onclick=e=>{
    const tag=e.target.closest('[data-tag]');
    if(tag){filter.tag=tag.dataset.tag;$('[name=tag]',toolsEl).value=filter.tag;refresh();return;}
    const card=e.target.closest('[data-project-card]');
    if(card && !e.target.closest('button,label,input,a') && !window.getSelection()?.toString()) $('.pm-pick input',card).click();
  };
  grid.onchange=e=>{
    if(!e.target.matches('.pm-pick input'))return;
    const id=e.target.closest('[data-project-card]').dataset.projectCard;
    if(e.target.checked) selected.add(id); else selected.delete(id);
    sync();
  };
  all.onchange=()=>{selected.clear();if(all.checked) shown.forEach(r=>selected.add(r.id));sync();};
  clear.onclick=()=>{selected.clear();sync();};
  bulk.onclick=()=>editBatch(shown.filter(r=>selected.has(r.id)).map(r=>r.id),tools);
  refresh();
}
function editBatch(ids,{applyEdit,renderPeriods,periodRows,toLocal}) {
  const targets=ids.map(id=>id+' · '+S.draft.projects[id].name);
  const keep=['','変更しない'];
  const toggle=k=>select(switches[k],k,[keep,['on','オン'],['off','オフ']]);
  const dialog=modal(ids.length+'件の企画を一括編集',`<form data-form="projectBatch">
    <p>変更したい項目だけ指定してください。空欄の項目はそのまま残ります。</p>
    <details class="pm-targets"><summary>対象の企画を確認（${ids.length}件）</summary><ul>${targets.map(t=>'<li>'+esc(t)+'</li>').join('')}</ul></details>
    <h3>案内と管理タグ</h3><div class="fields">
    ${input('タグを追加（カンマ区切り）','addTags')}${input('タグを解除（カンマ区切り）','removeTags')}
    ${input('分類','category','','text','maxlength="60"')}${input('階・棟','floor','','text','maxlength="60"')}${input('会場','room','','text','maxlength="100"')}
    ${input('表示順の開始番号','firstOrder','','number','placeholder="一覧順に連番を付ける"')}
    ${toggle('visible')}${toggle('queueEnabled')}</div>
    <h3>受付条件</h3><div class="fields">${toggle('receptionEnabled')}${toggle('acceptDigital')}${toggle('acceptPaper')}
    ${select('受付単位','unit',[keep,['groups','組数方式'],['people','人数方式']])}
    ${Object.entries(numbers).map(([k,[title,min,max,step]])=>input(title,k,'','number',`min="${min}" max="${max}" step="${step}"`)).join('')}
    ${toggle('manualWaitMinutesEnabled')}</div>
    <h3>新規受付時間</h3>${select('受付期間','periodMode',[keep,['replace','同じ期間に置き換える'],['inherit','全体設定に戻す']])}
    <fieldset class="pm-periods" hidden disabled></fieldset>
    <div class="pm-submit"><button type="submit" class="primary">変更を確認して反映</button></div></form>`);
  const periods=$('.pm-periods',dialog);
  renderPeriods(periods,[],false);
  $('[name=periodMode]',dialog).onchange=e=>{
    periods.hidden=periods.disabled=e.target.value!=='replace';
    if(!periods.hidden && !$('.period-row',periods)) $('.add-period',periods).click();
  };
  S.forms.projectBatch=async d=>{
    const times=d.periodMode==='replace'?periodRows(periods).map(p=>({...p,label:toLocal(p.start).replace('T',' ')+' ～ '+toLocal(p.end).replace('T',' ')})):[];
    const {ops,updated,notes}=planBatch(ids,S.draft.projects,S.monitor.ops,S.monitor.status,d,times);
    const summary='変更内容\n'+notes.map(n=>'・'+n).join('\n')+'\n\n対象の企画\n'+targets.join('\n');
    if(await applyEdit(()=>Object.assign(S.draft.projects,updated),{ops,title:ids.length+'件の企画を一括変更',summary}))closeModal();
  };
}
