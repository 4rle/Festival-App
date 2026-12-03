// File import is a pure transformation. It never imports credentials or fetches images.
const {importPins}=require('./map-import.cjs');
const text=v=>String(v??'').normalize('NFKC').trim();
const label=v=>String(v??'').trim();
const clone=v=>JSON.parse(JSON.stringify(v));
const list=v=>Array.isArray(v)?v:Object.values(v||{});
const aliases={
  'ピンid':'id','企画id':'id','管理id':'id','企画':'id','企画名':'name','名称':'name','表示名':'name','title':'name',
  '担当者':'organizer','主催者':'organizer','詳細文章':'description','説明':'description','説明文':'description',
  'y座標':'lat','縦座標':'lat','x座標':'lng','横座標':'lng','階層':'floor','階':'floor',
  'ピンの種類':'kind','ピンの色':'color','ジャンル':'category','分類':'category','会場':'place','場所':'place',
  '開始時刻':'start','開始':'start','終了時刻':'end','終了':'end','日にち':'day','日付':'day','開催日':'day','date':'day',
  '1組あたりの所要時間':'duration','所要時間':'duration','所要時間(分)':'duration','同時処理数':'capacity','定員':'capacity','最小間隔':'interval',
  '受付単位':'unit','部屋':'room','画像url':'imageurl',
};
const key=v=>{const k=text(v).toLowerCase().replace(/[\s_-]/g,'');return aliases[k]||k;};
const floorKey=v=>text(v).toLowerCase().replace(/[\s階f]/g,'');
const safeId=(v,label)=>{const id=text(v);if(!/^[a-z0-9_-]{1,64}$/i.test(id)||['__proto__','constructor','prototype'].includes(id))throw Error(label+'は半角英数字・ハイフン・アンダーバーで指定してください');return id;};
const categories={game:'体験',food:'飲食',star:'展示・案内',rest:'休憩',info:'案内'};
function table(sheet) {
  if(!sheet)return [];
  const rows=sheet.rows.map((row,i)=>({row,line:i+1})).filter(x=>x.row.some(v=>text(v)));
  if(!rows.length)return [];
  const headers=rows.shift().row.map(key),named=headers.filter(Boolean);
  if(new Set(named).size!==named.length)throw Error(sheet.name+'：列名が重複しています');
  if(rows.length>1000)throw Error(sheet.name+'：一度に取り込める件数は1000件までです');
  return rows.map(({row,line})=>({line,data:Object.fromEntries(headers.filter(Boolean).map(k=>[k,row[headers.indexOf(k)]]))}));
}
function detectSheets(sheets) {
  const found={};
  for(const s of sheets) {
    const header=s.rows.find(row=>row.some(v=>text(v)))?.map(key)||[];
    let kind;
    if(header.includes('name')&&header.includes('floor')&&(header.includes('lat')||header.includes('x')))kind='map';
    else if(header.includes('start')&&header.includes('end')&&header.includes('name'))kind='schedule';
    else if(header.includes('duration')&&header.includes('capacity')&&header.includes('id'))kind='basic';
    else if(header.includes('id')&&header.includes('name'))kind='projects';
    if(kind){if(found[kind])throw Error(`${kind==='map'?'マップ':kind==='schedule'?'予定':'企画'}のシートが複数あります。必要なシートを1つずつ含むファイルにしてください`);found[kind]=s;}
  }
  return found;
}
function dateValue(v) {
  const s=text(v),m=s.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})$/);
  if(!m)return '';
  const d=`${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
  const parsed=new Date(d+'T00:00:00Z');return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===d?d:'';
}
function dayKey(v) {return text(v).replace(/^第/,'').replace(/日目$/,'').replace(/\.0+$/,'');}
function clock(v) {
  let s=text(v),h,m;
  if(typeof v==='number' || /^0\.\d+$/.test(s)) {const n=Number(v);if(n<0||n>=1)throw Error('時刻が0:00〜23:59の範囲外です');const minutes=Math.round(n*1440);h=Math.floor(minutes/60);m=minutes%60;}
  else {const t=s.match(/^(\d{1,2})[:：](\d{1,2})(?::\d{2}(?:\.\d+)?)?$/);if(!t)throw Error('時刻は8:30のように指定してください');h=Number(t[1]);m=Number(t[2]);}
  if(h>23||m>59)throw Error('時刻が0:00〜23:59の範囲外です');return String(h).padStart(2,'0')+':'+String(m).padStart(2,'0');
}
function describeWorkbook(sheets) {
  const found=detectSheets(sheets),days=[],floors=[];
  for(const {data:r}of table(found.schedule))if(text(r.name)&&!dateValue(r.day)&&!days.includes(dayKey(r.day)))days.push(dayKey(r.day));
  for(const {data:r}of table(found.map))if(text(r.id)&&!floors.includes(text(r.floor)))floors.push(text(r.floor));
  return {found,days:days.sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})),floors:floors.sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))};
}
function numeric(v,label,min,max,integer=false) {const s=text(v).replace(/,/g,'');const n=Number(s);if(!s||!Number.isFinite(n)||n<min||n>max||(integer&&!Number.isInteger(n)))throw Error(`${label}は${min}〜${max}${integer?'の整数':''}で指定してください`);return n;}
function image(v) {const s=text(v);if(s&&!/^https?:\/\//i.test(s)&&!/^\/assets\//.test(s))throw Error('画像URLはhttp/httpsまたは/assets/で指定してください');return s;}
function previewWorkbook(sheets,currentContent,currentOps,options={}) {
  const {found,days}=describeWorkbook(sheets),content=clone(currentContent),ops=clone(currentOps),errors=[],warnings=[];
  content.projects??={};content.map??={floors:[],pins:[]};content.map.floors=list(content.map.floors);content.map.pins=list(content.map.pins);content.timetable=list(content.timetable);ops.projects??={};
  const selected={projects:options.projects??!!(found.map||found.projects),map:options.map??!!found.map,schedule:options.schedule??!!found.schedule,ops:options.ops??!!found.basic};
  const counts={projects:0,queueProjects:0,pins:0,events:0,newFloors:0},seen={projects:new Set(),pins:new Set(),events:new Set(),basic:new Set()},records=[];
  const examples={projects:[],map:[],schedule:[],ops:[]};
  function rows(sheet,fn){for(const {data,line}of table(sheet))try{fn(data,line);}catch(e){errors.push(`${sheet.name} ${line}行目：${e.message}`);}}
  const basic={};
  if(selected.ops)rows(found.basic,r=>{
    if(!text(r.id))return;const id=safeId(r.id,'企画ID');if(seen.basic.has(id))throw Error('企画IDが重複しています');seen.basic.add(id);
    basic[id]={durationMinutes:numeric(r.duration,'所要時間',.1,600),capacity:numeric(r.capacity,'同時処理数',1,1000,true),minEntryIntervalMinutes:numeric(r.interval??0,'最小間隔',0,600)};
  });
  rows(found.map,(r,line)=>{if(!text(r.id))throw Error('ピンIDを入力してください');records.push({r,line,sheet:found.map});});
  if(selected.projects) {
    const projectRows=found.projects?table(found.projects).map(x=>({...x,sheet:found.projects})):records.map(x=>({data:x.r,line:x.line,sheet:x.sheet}));
    for(const {data:r,line,sheet}of projectRows)try{
      const id=safeId(r.id,'企画ID'),kind=text(r.kind).toLowerCase();if(kind==='rest')continue;
      if(seen.projects.has(id))throw Error('企画IDが重複しています');seen.projects.add(id);
      const name=label(r.name);if(!name)throw Error('企画名を入力してください');
      const old=content.projects[id]||{};
      content.projects[id]={...old,id,name,description:r.description===undefined?old.description||'':label(r.description),category:label(r.category)||categories[kind]||old.category||'',room:label(r.room||r.place||r.organizer)||old.room||'',floor:text(r.floor)?(/^\d+$/.test(text(r.floor))?text(r.floor)+'F':label(r.floor)):old.floor||'',imageUrl:image(r.imageurl||r.img1||r['画像url1'])||old.imageUrl||'',visible:old.visible!==false,queueEnabled:!!basic[id]||old.queueEnabled===true,order:old.order??counts.projects+1};
      counts.projects++;
      if(examples.projects.length<3)examples.projects.push(name);
    }catch(e){errors.push(`${sheet.name} ${line}行目：${e.message}`);}
  }
  if(selected.ops)for(const [id,settings]of Object.entries(basic)) {
    if(!content.projects[id]){errors.push(`${found.basic.name}：企画 ${id} の名前がありません。「企画情報」も取り込むか、先に企画を登録してください`);continue;}
    const old=ops.projects[id];
    ops.projects[id]={unit:'groups',maxPeople:10,receptionEnabled:false,acceptDigital:true,acceptPaper:true,qrRequired:true,manualWaitMinutesEnabled:false,manualWaitMinutes:0,receptionPeriods:[],...old,...settings};
    content.projects[id].queueEnabled=true;counts.queueProjects++;
    if(examples.ops.length<3)examples.ops.push(`${content.projects[id].name}：所要 ${settings.durationMinutes}分・定員 ${settings.capacity}${ops.projects[id].unit==='people'?'人':'組'}`);
  }
  if(selected.map) {
    const width=numeric(options.width??6352,'座標用の画像幅',1,12000,true),height=numeric(options.height??4492,'座標用の画像高さ',1,12000,true),imported=[];
    const mapping={...(options.floors||{})};
    for(const {r,line,sheet}of records)try{
      const id=safeId(r.id,'ピンID');if(seen.pins.has(id))throw Error('ピンIDが重複しています');seen.pins.add(id);
      const floorValue=text(r.floor);if(!floorValue)throw Error('階層を指定してください');
      const mapped=mapping[floorValue];let candidates=mapped&&mapped!=='new'?content.map.floors.filter(f=>f.id===mapped):mapped==='new'?[]:content.map.floors.filter(f=>floorKey(f.name)===floorKey(floorValue));
      if(candidates.length>1)throw Error('対応するフロアが複数あります。取り込み設定でフロアを選んでください');
      if(mapped&&mapped!=='new'&&!candidates.length)throw Error('選択したフロアが見つかりません');
      let floor=candidates[0];
      if(!floor) {const safe=floorKey(floorValue);if(!/^[a-z0-9_-]{1,40}$/i.test(safe))throw Error('対応するフロアを取り込み設定で選択してください');let fid='import-floor-'+safe;while(content.map.floors.some(f=>f.id===fid))fid+='-new';floor={id:fid,name:/^\d+$/.test(safe)?safe+'F':floorValue,width,height,imageUrl:''};content.map.floors.push(floor);mapping[floorValue]=fid;counts.newFloors++;}
      const mode=(!options.coordinateMode||options.coordinateMode==='auto')?(r.lat!==undefined?'legacy':'normalized'):options.coordinateMode;
      const row=['id','projectId','title','floorId',mode==='legacy'?'lat':'y',mode==='legacy'?'lng':'x','organizer','description','genre','pinColor','img1','img2','img3','img4'];
      const values=[id,text(r.projectid)||(content.projects[id]?id:''),text(r.name),floor.id,r.lat??r.y,r.lng??r.x,text(r.organizer),text(r.description),text(r.category)||categories[text(r.kind).toLowerCase()]||'',text(r.color)||'#1667b8',r.img1||r['画像url1']||'',r.img2||r['画像url2']||'',r.img3||r['画像url3']||'',r.img4||r['画像url4']||''];
      const result=importPins([row,values],{...content,map:{...content.map,floors:content.map.floors.map(f=>({...f,width,height}))}},mode);
      if(result.errors.length)throw Error(result.errors[0].replace(/^2行目: /,''));
      imported.push({...result.pins[0],name:label(r.name)||result.pins[0].name,organizer:label(r.organizer),description:label(r.description),genre:label(r.category)||result.pins[0].genre,kind:['game','food','star','rest'].includes(text(r.kind).toLowerCase())?text(r.kind).toLowerCase():'info'});
    }catch(e){errors.push(`${sheet.name} ${line}行目：${e.message}`);}
    content.map.pins=options.replaceMap===false?[...content.map.pins.filter(p=>!seen.pins.has(p.id)),...imported]:imported;
    counts.pins=imported.length;
    if(counts.newFloors){const offset=content.map.floors.length-counts.newFloors;content.map.floors=[...content.map.floors.slice(0,offset),...content.map.floors.slice(offset).sort((a,b)=>a.name.localeCompare(b.name,'ja',{numeric:true}))];}
    examples.map=imported.slice(0,3).map(p=>`${content.map.floors.find(f=>f.id===p.floorId)?.name}：${p.name}`);
    const missing=content.map.floors.filter(f=>!f.imageUrl);if(missing.length)warnings.push('地図画像が未登録：'+missing.map(f=>f.name).join('、')+'。取込後、マップ編集で画像を登録してください。');
  }
  if(selected.schedule) {
    const imported=[],dayDates=options.days||{},usedDays=[];
    for(const day of days)if(!dateValue(dayDates[day]))errors.push(`${day||'未指定'}日目の実際の日付を入力してください`);
    if(new Set(days.map(d=>dateValue(dayDates[d])).filter(Boolean)).size<days.length && days.every(d=>dateValue(dayDates[d])))errors.push('別の日には、それぞれ異なる日付を指定してください');
    rows(found.schedule,(r,line)=>{
      const name=label(r.name);if(!name)throw Error('企画名を入力してください');
      const id='excel-event-'+safeId(r.id||'row-'+line,'管理ID');if(seen.events.has(id))throw Error('管理IDが重複しています');seen.events.add(id);
      const date=dateValue(r.day)||dateValue(dayDates[dayKey(r.day)]);if(!date)return;
      const start=clock(r.start),end=clock(r.end);if(end<=start)throw Error('終了時刻は開始時刻より後にしてください');
      imported.push({id,date,start,end,name,place:label(r.place),description:label(r.description),category:label(r.category)});if(!usedDays.includes(date))usedDays.push(date);
    });
    content.timetable=options.replaceSchedule===false?[...content.timetable.filter(e=>!seen.events.has(e.id)),...imported]:imported;counts.events=imported.length;
    examples.schedule=imported.slice(0,3).map(e=>`${e.date} ${e.start}：${e.name}`);
    if(!errors.length && usedDays.length && options.meta)options={...options,meta:{...options.meta,dates:[...new Set(content.timetable.map(e=>e.date))].sort()}};
  }
  if(!Object.values(selected).some(Boolean))errors.push('取り込む内容を1つ以上選んでください');
  if(selected.ops && counts.queueProjects)warnings.push('新規の整理券企画は組数方式・受付OFFで追加します。既存企画の受付方式・受付ON/OFFとQRは維持します。');
  return {content,ops,meta:selected.schedule?options.meta:undefined,selected,counts,examples,errors,warnings};
}
module.exports={detectSheets,describeWorkbook,previewWorkbook,clock,dateValue};
