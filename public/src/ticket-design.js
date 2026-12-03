import {fileDrop,showFileName} from './file-drop.js';
import {S,$,esc,select,toast} from './client.js';
export function ticketDesign(project={}) {
  const raw=project.ticketDesign||{};
  return {color:/^#[0-9a-f]{6}$/i.test(raw.color||'')?raw.color:'#6750a4',template:['plain','wash','confetti'].includes(raw.template)?raw.template:'plain',artwork:raw.artwork||''};
}
export function ticketArtwork(project) {
  const design=ticketDesign(project);
  return design.artwork?'<img class="ticket-artwork" src="'+esc(design.artwork)+'" alt="" loading="lazy">':'';
}
export function ticketDesignAttributes(project) {
  const d=ticketDesign(project);
  return 'data-template="'+d.template+'" style="--ticket-accent:'+d.color+'"';
}
async function readArtwork(file) {
  if(!['image/png','image/webp'].includes(file.type))throw Error('透過PNGまたはWebP画像を選んでください');
  if(file.size>15*1024*1024)throw Error('画像は15MB以内にしてください');
  const image=await createImageBitmap(file),scale=Math.min(1,800/Math.max(image.width,image.height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
  canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);image.close();
  const url=canvas.toDataURL('image/png');
  if(url.length>1400000)throw Error('画像を小さくして選び直してください（保存上限約1MB）');
  return url;
}
export function renderTicketDesignEditor(target,onDirty) {
  const entries=Object.entries(S.draft.projects||{});
  if(!entries.length){target.innerHTML='<div class="empty">先に企画を登録してください</div>';return;}
  let pid=entries.some(([id])=>id===S.designProject)?S.designProject:entries[0][0];
  target.innerHTML='<section class="card ticket-design-editor"><h2>企画ごとの整理券デザイン</h2><p>テンプレートと色を選び、右下のアクセント画像を設定できます。</p>'+select('企画','designProject',entries.map(([id,p])=>[id,p.name]),pid)+'<div class="design-workbench"><form id="ticketDesignForm"><div class="fields">'+select('テンプレート','ticketTemplate',[['plain','シンプル'],['wash','やわらかい色面'],['confetti','ドット']],'plain')+'<label class="field">アクセントカラー<input type="color" name="ticketColor" value="#6750a4"></label></div><div class="ticket-color-presets" aria-label="色の候補">'+['#6750a4','#7446a7','#b73561','#b75c18','#515da7','#4a5a6b'].map(color=>'<button type="button" data-preset-color="'+color+'" style="--swatch:'+color+'" aria-label="色 '+color+'を使う"></button>').join('')+'</div>'+fileDrop('右下のアクセント画像','ticketArtwork','image/png,image/webp','PNG・WebP（15 MBまで）')+'<p class="muted">透過を保ったまま保存します。画像の背景を自動で除去する機能ではありません。</p><p id="artworkProgress" role="status"></p><div class="actions"><button type="button" id="removeArtwork">画像を外す</button><button class="primary" type="submit">変更を確認して反映</button></div></form><div><p class="muted">プレビュー（サンプル）</p><div id="ticketDesignPreview"></div></div></div></section>';
  const artworkInput=target.querySelector('[name=ticketArtwork]');
  let design,artBusy=false;
  function preview(){
    for(const button of target.querySelectorAll('[data-preset-color]')){
      button.setAttribute('aria-pressed',String(button.dataset.presetColor===design.color.toLowerCase()));
    }
    const p={...S.draft.projects[pid],ticketDesign:design};
    $('#ticketDesignPreview').innerHTML='<article class="card ticket ticket-design-preview '+(design.artwork?'ticket-has-art':'')+'" '+ticketDesignAttributes(p)+'><div class="row between"><span class="badge">呼出し中</span><span>1組（2人）</span></div><h3>'+esc(p.name)+'</h3><div class="ticket-id">SAMPLE-0001</div><div class="meta">前に0組 · 目安0分</div><div class="actions ticket-actions"><span class="btn primary">整理券QR</span></div>'+ticketArtwork(p)+'</article>';
  }
  function load(){S.designProject=pid;design={...ticketDesign(S.draft.projects[pid])};$('[name=ticketTemplate]').value=design.template;$('[name=ticketColor]').value=design.color;artworkInput.value='';showFileName(artworkInput);$('#artworkProgress').textContent='';preview();}
  $('[name=designProject]').onchange=e=>{pid=e.target.value;load();};
  $('[name=ticketTemplate]').onchange=e=>{design.template=e.target.value;preview();};
  $('[name=ticketColor]').oninput=e=>{design.color=e.target.value;preview();};
  for(const button of target.querySelectorAll('[data-preset-color]'))button.onclick=()=>{$('[name=ticketColor]').value=button.dataset.presetColor;design.color=button.dataset.presetColor;preview();};
  $('[name=ticketArtwork]').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    artworkInput.disabled=true;$('#removeArtwork').disabled=true;artBusy=true;$('#artworkProgress').textContent='画像を読み込んでいます…';$('#ticketDesignForm button[type=submit]').disabled=true;$('[name=designProject]').disabled=true;
    try{design.artwork=await readArtwork(file);preview();$('#artworkProgress').textContent='画像を読み込みました。変更を確認して反映してください。';}catch(error){$('#artworkProgress').textContent=error.message;toast(error.message,true);}
    finally{artworkInput.disabled=false;$('#removeArtwork').disabled=false;artBusy=false;$('#ticketDesignForm button[type=submit]').disabled=false;$('[name=designProject]').disabled=false;}
  };
  $('#removeArtwork').onclick=()=>{design.artwork='';artworkInput.value='';showFileName(artworkInput);preview();};
  $('#ticketDesignForm').onsubmit=async e=>{e.preventDefault();if(artBusy)return;const form=e.target;form.querySelector('[type=submit]').disabled=true;S.draft.projects[pid].ticketDesign={...design};S.dirty=true;try{await onDirty();}catch(error){toast(error.message,true);}finally{if(form.isConnected)form.querySelector('[type=submit]').disabled=false;}};
  load();
}
