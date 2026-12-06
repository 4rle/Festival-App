function receptionLabel(data,id){
  const op=data?.settings?.projects?.[id];
  if(!data?.effective?.running)return '受付準備中';
  if(data.status?.[id]?.carry)return '受付調整中';
  if(!op?.digitalOpen)return op?.paperOpen?'紙券のみ':'新規受付停止';
  return '';
}
function resolveTicket(value,ids,test,selected=''){
  const raw=value.normalize('NFKC').trim(), prefix=test?'TEST-':'';
  const match=/^(.*)-(\d+)$/.exec(raw);
  if(!match)return {id:selected,number:raw};
  const choices=ids.filter(id=>(prefix+id).toLowerCase()===match[1].toLowerCase());
  const id=choices.find(id=>prefix+id===match[1])|| (choices.length===1?choices[0]:choices.find(id=>id===selected));
  return {id,ambiguous:!id&&choices.length>1,number:id?prefix+id+'-'+match[2]:raw};
}
function firstDay(days,selected,today){
  return days.includes(selected)?selected:days.find(d=>d>=today)||days.at(-1);
}
module.exports={receptionLabel,resolveTicket,firstDay};
