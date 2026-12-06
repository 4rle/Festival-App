import {S,$,esc,modal,qrCanvas,ticketQr,statuses} from './client.js';
import {api} from './client.js';
import {watchTicket} from './ticket-watch.cjs';
let activeWatch=null;
export function stopTicketPresentation(){activeWatch?.stop();activeWatch=null;}
export async function showTicketPresentation(ticket,onChange){
  stopTicketPresentation();
  const initialStatus=ticket.status;
  const title=status=>status==='inside'?'退場時にかざしてください':status==='called'?'受付にQRをかざしてください':status==='held'?'保留中です。係員にご確認ください':'呼び出しをお待ちください';
  const dialog=modal(title(initialStatus),
    '<section id="ticketPresentation" class="ticket-presentation"><div id="ticketQR" aria-label="受付用の整理券QR"></div><div class="ticket-qr-instructions"><h3>'+esc(ticket.id)+'</h3><p class="ticket-qr-state" id="ticketQrState">'+esc(statuses[ticket.status])+'</p><p id="ticketQrConnection" class="muted" role="status">係員の処理が完了すると、この画面にお知らせします。</p></div></section>', {kind:'qr'});
  const node=$('#ticketPresentation');
  const qrTarget=$('#ticketQR',node), text=ticketQr(ticket);
  let lastSize=0, drawing=false;
  async function resizeQR(){
    if(!dialog.open||!qrTarget.isConnected||drawing)return;
    const size=Math.floor(Math.min(qrTarget.clientWidth,qrTarget.clientHeight));
    if(size===lastSize||size<=0)return;
    drawing=true;
    try{await qrCanvas(text,qrTarget,size);lastSize=size;}
    finally{drawing=false;}
  }
  await resizeQR();
  const qrResize=new ResizeObserver(()=>{resizeQR().catch(()=>{});});
  qrResize.observe(qrTarget);
  const valid=()=>dialog.open&&node.isConnected;
  const connection=$('#ticketQrConnection',node);
  function finish(title,description,success=true){
    qrResize.disconnect();
    dialog.dataset.kind="confirmation";
    dialog.setAttribute('aria-label',title);
    $('.dialog-head h2',dialog).textContent=title;
    node.innerHTML='<div class="ticket-confirmation '+(success?'is-success':'')+'" role="status" aria-live="assertive">'+(success?'<svg viewBox="0 0 64 64" fill="none" aria-hidden="true"><circle cx="32" cy="32" r="28"/><path d="m19 32 9 9 18-20"/></svg>':'')+'<h3>'+esc(title)+'</h3><p class="confirmation-ticket">'+esc(ticket.id)+'</p><p>'+esc(description)+'</p></div>';
    Promise.resolve(onChange()).catch(()=>{});
    return false;
  }
  const visibility=()=>{if(!valid())watch.stop();else if(document.hidden)watch.pause();else watch.refresh();};
  const closed=()=>watch.stop();
  const watch=watchTicket({
    read:()=>api('ticketStatus',{projectId:ticket.projectId,ticketId:ticket.id}),
    isActive:valid,isVisible:()=>!document.hidden,
    onValue:result=>{
      if(!result.effective.running)return finish('受付停止中',result.effective.reason||'受付の係員にご確認ください。',false);
      const current=result.ticket;
      if(current?.id!==ticket.id)throw Error('整理券の確認をやり直しています');
      if(current.status==='completed')return finish('退場完了','ご利用ありがとうございました。この整理券のQR表示は終了しました。');
      if(current.status==='cancelled')return finish('取消済み','この整理券のQR表示は終了しました。',false);
      if(initialStatus!=='inside'&&current.status==='inside')return finish('入場完了','入場を確認しました。もう一度QRをかざす必要はありません。');
      dialog.querySelector('.dialog-head h2').textContent=title(current.status);
      dialog.setAttribute('aria-label',title(current.status));
      $('#ticketQrState',node).textContent=statuses[current.status]||current.status;
      connection.textContent=current.status==='called'?'このQRを受付にかざしてください。入場が完了するとお知らせします。':current.status==='inside'?'退場時に、このQRを係員にかざしてください。':'呼び出しをお待ちください。呼び出し前は入場できません。';
      connection.classList.remove('is-delayed');
    },
    onError:()=>{connection.textContent='通信を確認しています。受付の処理結果を確認でき次第お知らせします。';connection.classList.add('is-delayed');},
    onStop:()=>{
      qrResize.disconnect();
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',closed);
      dialog.removeEventListener('close',closed);
      if(activeWatch===watch)activeWatch=null;
    },
  });
  activeWatch=watch;
  document.addEventListener('visibilitychange',visibility);
  window.addEventListener('pagehide',closed);
  dialog.addEventListener('close',closed);
  watch.start();
}
