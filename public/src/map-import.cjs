// File-only import. Coordinates are stored as fractions of the source image.
const headers = ['id','projectId','title','floor','lat','lng','organizer','description','genre','pinColor','img1','img2','img3','img4'];
const aliases = { '担当者':'organizer','y座標':'lat','x座標':'lng','詳細文章':'description','画像url1':'img1','画像url2':'img2','画像url3':'img3','画像url4':'img4','階層':'floor','ピンの種類':'kind','ピンの色':'pincolor','ジャンル':'genre','ピンid':'id','企画id':'projectid','表示名':'title','企画名':'title','名前':'title','階':'floor','階id':'floorid','縦座標':'lat','横座標':'lng','主催者':'organizer','説明':'description','分類':'genre','色':'pincolor' };
const normalize = value => String(value ?? '').normalize('NFKC').trim();
const key = value => { const name = normalize(value).toLowerCase().replace(/[ _-]/g,''); return aliases[name] || name; };
function parseCSV(text) {
  text = String(text).replace(/^\uFEFF/,'');
  const rows=[]; let row=[], cell='', quoted=false, afterQuote=false;
  for (let i=0;i<text.length;i++) {
    const ch=text[i];
    if (quoted) {
      if(ch==='"' && text[i+1]==='"'){cell+='"';i++;}
      else if(ch==='"'){quoted=false;afterQuote=true;}
      else cell+=ch;
    } else if (ch==='"') {
      if(cell || afterQuote) throw Error('CSVの引用符を確認してください');
      quoted=true;
    } else if(ch===',') {row.push(cell);cell='';afterQuote=false;}
    else if(ch==='\n'||ch==='\r') {
      if(ch==='\r'&&text[i+1]==='\n')i++;
      row.push(cell);rows.push(row);row=[];cell='';afterQuote=false;
    } else {
      if(afterQuote && !/\s/.test(ch))throw Error('CSVの引用符の後に不要な文字があります');
      if(!afterQuote)cell+=ch;
    }
  }
  if(quoted)throw Error('CSVの引用符が閉じていません');
  if(cell||row.length){row.push(cell);rows.push(row);}
  return rows;
}
function importPins(rows, content, coordinateMode='auto') {
  const nonempty=rows.map((row,index)=>({row,index})).filter(({row})=>row.some(v=>normalize(v)));
  if(nonempty.length<2)throw Error('見出し行と、1件以上のピンを入力してください');
  if(nonempty.length>1001)throw Error('一度に取り込めるピンは1000件までです');
  const names=nonempty[0].row.map(key);
  if(new Set(names.filter(Boolean)).size!==names.filter(Boolean).length)throw Error('列名が重複しています');
  if(!names.includes('id'))throw Error('id（ピンID）列が必要です');
  const floors=Array.isArray(content.map?.floors)?content.map.floors:Object.values(content.map?.floors||{});
  if(!floors.length)throw Error('先にフロアと地図画像を登録してください');
  const floorKey=v=>normalize(v).toLowerCase().replace(/[\s階f]/g,'');
  const numeric=(v,label)=>{
    const value=normalize(v).replace(/,/g,'');
    if(!value || !Number.isFinite(Number(value)))throw Error(label+'が数値ではありません');
    return Number(value);
  };
  const image=value=>{
    const url=normalize(value);
    if(url&&!/^https?:\/\//.test(url)&&!/^\/assets\//.test(url))throw Error('画像URLはHTTPS URLなどで指定してください');
    return url;
  };
  const pins=[],errors=[],seen=new Set();
  for(const {row,index} of nonempty.slice(1)) {
    try {
      const r=Object.fromEntries(names.map((name,i)=>[name,normalize(row[i])]));
      if(!/^[A-Za-z0-9_-]{1,64}$/.test(r.id)||['__proto__','constructor','prototype'].includes(r.id))throw Error('ピンIDは半角英数字・ハイフン・アンダーバーで指定してください');
      if(seen.has(r.id))throw Error('ピンIDがファイル内で重複しています');
      seen.add(r.id);
      const floorValue=r.floorid||r.floor;
      let candidates=floors.filter(f=>f.id===floorValue);
      if(!candidates.length)candidates=floors.filter(f=>floorKey(f.name)===floorKey(floorValue));
      if(!candidates.length && /^\d+$/.test(floorKey(floorValue)))candidates=floors.filter(f=>new RegExp('(?:^|\\D)'+floorKey(floorValue)+'$').test(floorKey(f.name)));
      if(!candidates.length && !floorValue && floors.length===1)candidates=floors;
      if(candidates.length!==1)throw Error('階が見つからないか複数あります。floorIdにフロアIDを指定してください');
      const floor=candidates[0];
      let x,y;
      const mode=coordinateMode==='auto'?(r.lat!==undefined&&r.lng!==undefined?'legacy':'normalized'):coordinateMode;
      if(mode==='legacy') {
        x=numeric(r.lng,'lng')/floor.width;
        y=1-numeric(r.lat,'lat')/floor.height;
      } else {
        x=numeric(r.x,'x'); y=numeric(r.y,'y');
        if(mode==='pixels'){x/=floor.width;y/=floor.height;}
      }
      if(x<0||x>1||y<0||y>1)throw Error('座標が画像の外側です。画像幅・高さと座標方式を確認してください');
      const projectId=r.projectid||(content.projects?.[r.id]?r.id:'');
      if(projectId&&!Object.hasOwn(content.projects||{},projectId))throw Error('関連する企画IDが存在しません');
      const color=r.pincolor||r.color||'#1667b8';
      if(!/^#[0-9a-f]{6}$/i.test(color))throw Error('色は #1667b8 のような6桁で指定してください');
      pins.push({id:r.id,floorId:floor.id,projectId,name:r.title||r.name||content.projects?.[projectId]?.name||r.id,x,y,organizer:r.organizer||'',description:r.description||'',genre:r.genre||'',color,images:[r.img1,r.img2,r.img3,r.img4].filter(Boolean).map(image)});
    } catch(e) { errors.push(`${index+1}行目: ${e.message}`); }
  }
  return {pins,errors};
}
module.exports={headers,parseCSV,importPins};
