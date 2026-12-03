const collator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' });
const fold = s => String(s ?? '').normalize('NFKC').toLowerCase();
export const defaults = () => ({
  unit:'groups', capacity:1, durationMinutes:10, minEntryIntervalMinutes:0, maxPeople:10,
  receptionEnabled:true, acceptDigital:true, acceptPaper:true, qrRequired:true,
  receptionPeriods:[], manualWaitMinutesEnabled:false, manualWaitMinutes:0,
});
export function tags(value) {
  const items = [...new Set(String(value || '').split(/[,，、\n]/).map(s=>s.trim()).filter(Boolean))];
  if (items.length>20 || items.some(s=>s.length>30)) throw Error('管理タグは各30文字以内、1企画20個までです。');
  return items;
}
export function setTags(ops,id,items) {
  if (items.length) (ops.projectTags ??= {})[id]=items;
  else if (ops.projectTags) delete ops.projectTags[id];
}
export function rows(projects,ops,filter) {
  const terms=fold(filter.search).trim().split(/\s+/);
  return Object.entries(projects || {}).map(([id,p])=>{
    const op=ops.projects[id], labels=ops.projectTags?.[id] || [];
    return {id,p,op,labels,category:p.category || '',name:p.name,floor:p.floor || '',room:p.room || '',
      order:Number(p.order || 0),tag:[...labels].sort(collator.compare).join('、'),
      state:!p.queueEnabled?'none':!op?'missing':!op.receptionEnabled?'off':op.unit};
  }).filter(r=>{
    if(filter.category && r.category!==filter.category) return false;
    if(filter.tag && !r.labels.includes(filter.tag)) return false;
    if(filter.state && !(filter.state==='hidden' ? !r.p.visible : filter.state==='unset' ? !r.op :
        filter.state==='on' ? ['groups','people'].includes(r.state) :
        ['people','groups'].includes(filter.state) ? r.op?.unit===filter.state && r.p.queueEnabled : r.state===filter.state)) return false;
    const haystack=fold([r.id,r.name,r.category,r.floor,r.room,r.tag].join(' '));
    return terms.every(t=>haystack.includes(t));
  }).sort((a,b)=>{
    const k=filter.sort || 'order';
    const diff=k==='order'?a.order-b.order:collator.compare(a[k],b[k]);
    return (filter.reverse?-1:1)*(diff || collator.compare(a.id,b.id));
  });
}
export const switches={visible:'案内に表示',queueEnabled:'整理券を使う',receptionEnabled:'新規受付',acceptDigital:'デジタル整理券',acceptPaper:'紙整理券',manualWaitMinutesEnabled:'待ち時間の手動指定'};
export const numbers={
  capacity:['定員',1,1000,1],durationMinutes:['所要時間（分）',0.1,600,0.1],
  minEntryIntervalMinutes:['最小入場間隔（分）',0,600,0.1],maxPeople:['1組の人数上限',1,100,1],
  manualWaitMinutes:['手動の待ち時間（分）',0,1440,1],
};
// Construct a patch without touching the current draft. The server validates the entire batch again.
export function planBatch(ids,projects,source,status,d,periods) {
  if(!ids.length) throw Error('企画を選択してください。');
  const ops=structuredClone(source), updated={}, guide={}, settings={}, notes=[];
  for(const [key,title] of Object.entries(switches)) {
    if(!['on','off'].includes(d[key])) continue;
    (['visible','queueEnabled'].includes(key)?guide:settings)[key]=d[key]==='on';
    notes.push(title+'を'+(d[key]==='on'?'オン':'オフ'));
  }
  for(const [key,title] of [['category','分類'],['floor','階・棟'],['room','会場']]) {
    if(!d[key]?.trim()) continue;
    guide[key]=d[key].trim();notes.push(title+'「'+guide[key]+'」');
  }
  if(d.unit) {settings.unit=d.unit;notes.push(d.unit==='groups'?'組数方式':'人数方式');}
  for(const [key,[title,min,max,step]] of Object.entries(numbers)) {
    if(d[key]==null || d[key]==='') continue;
    const v=Number(d[key]);
    if(!Number.isFinite(v)||v<min||v>max||Math.abs(v/step-Math.round(v/step))>1e-7) throw Error(title+'を確認してください。');
    settings[key]=v;notes.push(title+' '+v);
  }
  if(d.periodMode==='replace') {
    if(!periods?.length) throw Error('受付期間を追加してください。');
    notes.push('受付期間を置換 '+periods.map(p=>p.label).join('、'));
    settings.receptionPeriods=periods.map(({start,end})=>({start,end}));
  } else if(d.periodMode==='inherit') {settings.receptionPeriods=[];notes.push('受付期間を全体設定に戻す');}
  const add=tags(d.addTags),remove=tags(d.removeTags);
  if(add.some(t=>remove.includes(t))) throw Error('同じタグを追加と解除の両方には指定できません。');
  if(add.length) notes.push('タグを追加「'+add.join('、')+'」');
  if(remove.length) notes.push('タグを解除「'+remove.join('、')+'」');
  const number=d.firstOrder!=null && d.firstOrder!=='';
  if(number) {
    if(!Number.isSafeInteger(Number(d.firstOrder))) throw Error('表示順には整数を入力してください。');
    notes.push('一覧の順で表示順を '+d.firstOrder+' から連番に変更（ほかの企画の番号は維持）');
  }
  if(!notes.length) throw Error('変更したい項目を指定してください。');
  let created=0;
  ids.forEach((id,i)=>{
    const p=projects[id];
    if(!p) throw Error('一覧を再読み込みしてください。');
    updated[id]={...p,...guide,...(number?{order:Number(d.firstOrder)+i}:{})};
    if(add.length||remove.length) setTags(ops,id,tags([...(ops.projectTags?.[id]||[]).filter(t=>!remove.includes(t)),...add].join(',')));
    if(Object.keys(settings).length || (guide.queueEnabled && !ops.projects[id])) {
      const current=ops.projects[id];
      if(settings.unit && status?.[id]?.unitLocked && current?.unit!==settings.unit) throw Error(id+' は発券済みです。受付単位を変更できません。');
      if(!current) created++;
      ops.projects[id]={...(current || {...defaults(),receptionEnabled:false}),...settings};
    }
  });
  if(created) notes.push('受付条件を新規作成 '+created+'件。未指定項目の初期値は組数方式、定員1組、所要10分、間隔0分、上限10人、紙・デジタル可、新規受付オフ、待ち時間は自動、期間は全体設定です。');
  return {updated,ops,notes};
}
