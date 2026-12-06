import "@fontsource/noto-sans-jp/400.css";
import "@fontsource/noto-sans-jp/700.css";
import { S, $, esc, init, bind, err, appUrl } from "./client.js";
import { visitor, display } from "./visitor.js";
import { adminPage } from "./admin.js";
import { monitorPage } from "./monitor.js";
document.body.dataset.page = S.page;
bind();
try {
  await init();
  if (S.page === "monitor") await monitorPage();
  else if (S.page === "admin") await adminPage();
  else if (S.page === "display") await display();
  else await visitor();
} catch (e) {
  if(S.page==='index'){
    const missing=/見つかりません|存在しません|URL|文化祭がありません/.test(e.message);
    document.querySelector('.visitor-search')?.closest('header')?.remove();
    $("#app").innerHTML='<main class="wrap"><div class="card"><h1>案内を開けませんでした</h1><p>'+
      (missing?'学校から案内された最新のQRコードかリンクを開き直してください。':'通信を確認して、もう一度お試しください。開けない場合は受付で案内先をご確認ください。')+
      '</p><button type="button">再読み込み</button></div></main>';
    $("#app button").onclick=()=>location.reload();
  }else{
  err(e);
  $("#app").innerHTML =
    `<main class="wrap"><div class="card"><h1>画面を開けませんでした</h1><p>${esc(e.message)}</p><p>エミュレーターが起動しているか、URLの文化祭・環境が正しいか確認してください。</p><a class="btn" href="${esc(appUrl("/monitor.html"))}">管理画面</a><button onclick="location.reload()">再読込み</button></div></main>`;
}

}
