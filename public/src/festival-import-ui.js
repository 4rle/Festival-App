import {fileDrop} from './file-drop.js';
import {S,$,esc,list,btn,input,select,check,modal,closeModal,toast} from './client.js';
import {parseCSV} from './map-import.cjs';
import {describeWorkbook,previewWorkbook} from './festival-import.cjs';
const reader=()=>import('/sheet-reader.js'+(new URL(import.meta.url).search||'?v=4.14.0'));
export function workbookImportPanel(scope='all') {
  const label=scope==='map'?'マップ・企画をExcelから取り込む':'Excel・CSVから取り込む';
  return `<section class="card workbook-import-entry"><div><h2>${label}</h2><p>「マップピン一覧」「タイムスケジュール用」「基本情報」をまとめて読み込めます。地図画像はこの画面で別途登録します。</p></div>${btn('ファイルを選んで取り込む','openWorkbookImport',`data-scope="${scope}"`,'primary')}</section>`;
}
export function openWorkbookImport(onApply) {
  modal('Excel・CSVの取り込み',`<section class="workbook-import">${fileDrop('ファイル', 'festivalWorkbook', '.xlsx,.xls,.csv', 'CSV・Excel（5 MBまで）')}<p class="muted">端末内で読み取り、内容と反映先を確認してから反映します。受付QR・係員パスワードと登録済みの地図画像は引き継ぎます。</p><p id="workbookReadStatus" role="status" aria-live="polite"></p><div id="workbookImportOptions"></div><div id="workbookImportPreview"></div><div class="actions workbook-import-footer">${btn('取り込み内容を確認','previewWorkbook','','')}${btn('変更を確認して反映','applyWorkbook','disabled','primary')}</div></section>`,{kind:'workbook-import'});
  let sheets=null,result=null,busy=false,readGeneration=0;
  const status=$('#workbookReadStatus'),optionRoot=$('#workbookImportOptions'),previewRoot=$('#workbookImportPreview'),applyButton=$('[data-act=applyWorkbook]');
  function options() {
    const values={projects:!!$('[name=importProjects]')?.checked,map:!!$('[name=importMap]')?.checked,schedule:!!$('[name=importSchedule]')?.checked,ops:!!$('[name=importOps]')?.checked,width:$('[name=importWidth]')?.value||6352,height:$('[name=importHeight]')?.value||4492,coordinateMode:$('[name=importCoordinates]')?.value||'auto',replaceMap:$('[name=replaceMap]')?.checked!==false,replaceSchedule:$('[name=replaceSchedule]')?.checked!==false,days:{},floors:{},meta:{name:S.monitor.meta.name,dates:list(S.monitor.meta.dates)}};
    for(const e of optionRoot.querySelectorAll('[data-import-day]'))values.days[e.dataset.importDay]=e.value;
    for(const e of optionRoot.querySelectorAll('material-select[name^=importFloor-]'))values.floors[e.name.slice('importFloor-'.length)]=e.value;
    return values;
  }
  function renderPreview(focus=false) {
    result=null;applyButton.disabled=true;if(!sheets)return;
    try {
      result=previewWorkbook(sheets,S.draft,S.monitor.ops,options());
      const c=result.counts;
      const labels={map:'マップピン',schedule:'予定',ops:'受付条件',projects:'企画情報'};
      const examples=Object.entries(result.examples).filter(([,rows])=>rows.length).map(([k,rows])=>'<dt>'+labels[k]+'</dt><dd>'+rows.map(esc).join('<br>')+'</dd>').join('');
      previewRoot.innerHTML=`<div id="workbookErrors" ${result.errors.length?'role="alert" tabindex="-1"':''}>${result.errors.length?'<h3>取り込み前に確認してください</h3><ul>'+result.errors.slice(0,30).map(e=>'<li>'+esc(e)+'</li>').join('')+'</ul>':''}</div><div class="workbook-import-counts" aria-label="取り込み件数"><div><strong>${c.projects}</strong><span>企画</span></div><div><strong>${c.pins}</strong><span>マップピン</span></div><div><strong>${c.events}</strong><span>予定</span></div><div><strong>${c.queueProjects}</strong><span>受付条件</span></div></div>${result.warnings.length?'<ul class="workbook-import-notes">'+result.warnings.map(w=>'<li>'+esc(w)+'</li>').join('')+'</ul>':''}<p class="muted">企画は同じIDを更新し、新しいIDを追加します。${result.selected.schedule?'開催日は、取り込む予定の日付に合わせます。':''}</p>${examples?'<details class="import-coordinate-settings"><summary>取り込む内容の例</summary><dl class="workbook-import-examples">'+examples+'</dl></details>':''}`;
      applyButton.disabled=!!result.errors.length;
      if(focus&&result.errors.length)$('#workbookErrors').focus();
    }catch(error){previewRoot.innerHTML='<div id="workbookErrors" role="alert" tabindex="-1"><h3>取り込めません</h3><p>'+esc(error.message)+'</p></div>';if(focus)$('#workbookErrors').focus();}
  }
  $('[name=festivalWorkbook]').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;const generation=++readGeneration;busy=true;result=null;sheets=null;applyButton.disabled=true;optionRoot.innerHTML='';previewRoot.innerHTML='';status.setAttribute('role','status');status.textContent='ファイルを読み込んでいます…';
    try {
      if(file.size>5*1024*1024)throw Error('ファイルは5MB以内にしてください');
      const data=await file.arrayBuffer();
      let parsed;
      if(/\.csv$/i.test(file.name)){let value;try{value=new TextDecoder('utf-8',{fatal:true}).decode(data);}catch{value=new TextDecoder('shift_jis').decode(data);}parsed=[{name:file.name,rows:parseCSV(value)}];}
      else if(/\.xlsx?$/i.test(file.name))parsed=(await reader()).readSheets(data);else throw Error('XLSX・XLS・CSVファイルを選んでください');
      if(generation!==readGeneration || !status.isConnected)return;sheets=parsed;
      const info=describeWorkbook(sheets),found=info.found;
      if(!Object.keys(found).length)throw Error('対応する列が見つかりません。「マップピン一覧」「タイムスケジュール用」「基本情報」の見出しを確認してください');
      status.textContent=file.name+' を読み込みました';
      optionRoot.innerHTML='<fieldset><legend>取り込む内容</legend>'+(found.map||found.projects?check('企画情報（名前・説明・写真・会場）','importProjects',true):'')+(found.map?check('マップピン','importMap',true):'')+(found.schedule?check('タイムスケジュール','importSchedule',true):'')+(found.basic?check('受付条件（所要時間・同時処理数・最小間隔）','importOps',true):'')+'</fieldset>'+(found.map?'<details class="import-coordinate-settings"><summary>座標とフロアの対応</summary><p>以前のマップは幅6352・高さ4492、左下原点です。地図画像の縮小後のサイズに変える必要はありません。</p><div class="fields">'+input('座標用の画像幅','importWidth',6352,'number','min="1" max="12000"')+input('座標用の画像高さ','importHeight',4492,'number','min="1" max="12000"')+select('座標方式','importCoordinates',[['auto','自動判定（このExcelは左下原点）'],['legacy','Y・X：左下原点の画像座標'],['pixels','x・y：左上原点の画像座標'],['normalized','x・y：0〜1の相対座標']],'auto')+info.floors.map(f=>{const matches=list(S.draft.map?.floors).filter(x=>String(x.name).normalize('NFKC').toLowerCase().replace(/[\s階f]/g,'')===f.toLowerCase().replace(/[\s階f]/g,''));return select('Excelの'+f+'階',[ 'importFloor',f].join('-'),[['new','新しいフロアを作る'],...list(S.draft.map?.floors).map(x=>[x.id,x.name])],matches.length===1?matches[0].id:'new');}).join('')+'</div></details>'+check('既存のピン一覧を取り込む内容に置き換える','replaceMap',true):'')+(found.schedule?'<fieldset><legend>予定の日付</legend><p>「日にち」の1・2は、実際の開催日に対応させます。</p><div class="fields">'+info.days.map((d,i)=>input((d||'未指定')+'日目の日付','importDay-'+d,list(S.monitor.meta.dates)[i]||'','date','data-import-day="'+esc(d)+'"')).join('')+'</div>'+check('既存の予定一覧を取り込む内容に置き換える','replaceSchedule',true)+'</fieldset>':'');
      optionRoot.onchange=()=>renderPreview();renderPreview();
    }catch(error){if(generation===readGeneration){status.textContent=error.message;status.setAttribute('role','alert');}}finally{if(generation===readGeneration)busy=false;}
  };
  S.handlers.previewWorkbook=()=>renderPreview(true);
  S.handlers.applyWorkbook=async()=>{
    if(busy||!result||result.errors.length)return;busy=true;
    try{const applied=await onApply(result);if(applied)closeModal();}catch(error){toast(error.message,true);}finally{busy=false;}
  };
}
