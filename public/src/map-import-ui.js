import {fileDrop} from './file-drop.js';
import {S,$,esc,list,btn,select,modal,closeModal,toast} from './client.js';
import {headers,parseCSV,importPins} from './map-import.cjs';
const readerUrl='/sheet-reader.js'+(new URL(import.meta.url).search||'?v=4.4.0');
const reader=()=>import(readerUrl);
function downloadText(name,text) {
  const url=URL.createObjectURL(new Blob(['\uFEFF'+text],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function mapImportPanel() {
  return '<section class="card map-import-panel"><h2>CSV・Excelからピンを取り込む</h2><p>ファイルはこの端末内で読み取ります。スプレッドシートへのログインや連携は不要です。</p><div class="fields">' + fileDrop('ピンのファイル', 'mapPinFile', '.csv,.xlsx,.xls', 'CSV・Excel（5 MBまで）') + ''+select('座標方式','mapCoordinates',[['auto','自動：lat/lngは旧マップ座標、x/yは0〜1'],['legacy','lat / lng（左下が原点・画像ピクセル）'],['normalized','x / y（左上が原点・0〜1）'],['pixels','x / y（左上が原点・画像ピクセル）']],'auto')+select('既存ピンの扱い','mapImportMode',[['merge','同じIDを更新し、新しいIDを追加'],['replace','すべてのピンを置き換える']],'merge')+'</div><p class="muted">先にフロアと画像を登録してください。floorは階の名前、floorIdはフロアIDに一致させます。旧マップのlat/lngは、画像幅6352・高さ4492など元画像の寸法を使います。</p><div class="actions">'+btn('内容を確認','previewMapPins','','primary')+btn('CSVひな形','mapCsvTemplate')+btn('Excelひな形','mapExcelTemplate')+'</div><p class="muted">対応列：id, projectId, title, floor（またはfloorId）, lat, lng（またはx, y）, organizer, description, genre, pinColor, img1〜img4</p></section>';
}
export function bindMapImport(onChange) {
  const example=()=>{
    const floor=list(S.draft.map?.floors)[0];
    if(!floor)throw Error('先にフロアと地図画像を登録してください');
    const [pid,project]=Object.entries(S.draft.projects||{})[0]||['',{}];
    return ['pin-sample',pid,project.name||'会場案内',floor.name,Number(floor.height)/2,Number(floor.width)/2,'主催者名','会場の説明',project.category||'案内','#1667b8','','','',''];
  };
  S.handlers.mapCsvTemplate=()=>downloadText('map-pins-template.csv',[headers,example()].map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n');
  S.handlers.mapExcelTemplate=async()=>{const sample=example();(await reader()).downloadTemplate(headers,sample);};
  S.handlers.previewMapPins=async()=>{
    const file=$('[name=mapPinFile]').files[0];
    if(!file)throw Error('CSVまたはExcelファイルを選んでください');
    if(file.size>5*1024*1024)throw Error('ファイルは5MB以内にしてください');
    const data=await file.arrayBuffer();
    let sheets;
    if(/\.csv$/i.test(file.name)) {
      let text;
      try{text=new TextDecoder('utf-8',{fatal:true}).decode(data);}catch{text=new TextDecoder('shift_jis').decode(data);}
      sheets=[{name:'CSV',rows:parseCSV(text)}];
    } else if(/\.xlsx?$/i.test(file.name)) sheets=(await reader()).readSheets(data);
    else throw Error('CSV・XLSX・XLS形式を選んでください');
    if(!sheets.length)throw Error('シートがありません');
    const mode=$('[name=mapCoordinates]').value,replace=$('[name=mapImportMode]').value==='replace';
    modal('ピンの取り込み内容',select('シート','pinImportSheet',sheets.map((s,i)=>[String(i),s.name]),'0')+'<div id="pinImportPreview"></div>');
    let parsed;
    function preview(index) {
      try {parsed=importPins(sheets[index].rows,S.draft,mode);}catch(e){parsed={pins:[],errors:[e.message]};}
      const current=list(S.draft.map.pins),updates=parsed.pins.filter(p=>current.some(c=>c.id===p.id)).length;
      $('#pinImportPreview').innerHTML='<p>'+parsed.pins.length+'件 · 追加 '+(parsed.pins.length-updates)+'件 / 更新 '+updates+'件'+(replace?'（既存ピンを全置換）':'')+'</p>'+(parsed.errors.length?'<div class="notice warn"><p>修正してから取り込み直してください。</p><ul>'+parsed.errors.slice(0,30).map(e=>'<li>'+esc(e)+'</li>').join('')+'</ul></div>':'')+'<div class="import-preview-list">'+parsed.pins.slice(0,12).map(p=>'<div><strong>'+esc(p.name)+'</strong><span>'+esc(S.draft.map.floors.find(f=>f.id===p.floorId)?.name)+' · '+esc(p.id)+(p.projectId?' · 企画 '+esc(p.projectId):' · 案内ピン')+'</span></div>').join('')+'</div>'+btn('変更を確認して反映','applyMapPins',parsed.errors.length||!parsed.pins.length?'disabled':'','primary');
    }
    $('[name=pinImportSheet]').onchange=e=>preview(Number(e.target.value));
    S.handlers.applyMapPins=async()=>{
      if(!parsed||parsed.errors.length||!parsed.pins.length)return;
      S.draft.map.pins=replace?parsed.pins:[...list(S.draft.map.pins).filter(p=>!parsed.pins.some(n=>n.id===p.id)),...parsed.pins];
      if(await onChange()===false)return;closeModal();
    };
    preview(0);
  };
}
