"use strict";
// Build a temporary Hosting release while the API is unavailable.
// Never change the application's public directory or production Firebase configuration.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const source = path.join(root, "public");
if (!process.argv[2]) throw Error("出力先に新しいフォルダを指定してください");
const dest = path.resolve(process.argv[2]);
if (dest.startsWith(source + path.sep)) throw Error("public の外に出力してください");
fs.mkdirSync(dest);
const out = path.join(dest, "public");
fs.mkdirSync(out);
for (const name of ["app.js", "app.css", "style.css", "sheet-reader.js", "app.js.LEGAL.txt", "sheet-reader.js.LEGAL.txt", "fonts", "assets", "css", "blog"]) {
  fs.cpSync(path.join(source, name), path.join(out, name), {
    recursive: true, filter: p => !path.basename(p).startsWith(".") && !p.endsWith(".map")
  });
}
for (const name of fs.readdirSync(path.join(out, "blog"), {recursive: true})) {
  if (!name.endsWith("index.html")) continue;
  const file = path.join(out, "blog", name);
  const html = fs.readFileSync(file, "utf8")
    .replace('<button type="button" id="backToFestival">案内に戻る</button>', '<a href="/">公開状況</a>')
    .replace('<script src="/blog/assets/return.js" defer></script>', "");
  fs.writeFileSync(file, html);
}
const pages = {
  index: ["文化祭案内システム", "来場者向けの案内と整理券の発行は、まだ始まっていません。公開後に学校から案内されたリンクを開いてください。", "tickets", "整理券の使い方", "wait-screen.webp"],
  admin: ["受付係員の方へ", "受付システムの準備中です。現在はログイン、発券、入退場の記録はできません。", "reception", "受付の流れ", "desk-screen-current.png"],
  monitor: ["運営管理", "管理画面の準備中です。ログインと文化祭の設定は、公開後にご利用いただけます。", "setup", "文化祭の設定方法", "monitor-screen.webp"],
  display: ["会場掲示", "待ち時間の配信はまだ始まっていません。下の画像は画面の見本です。", "wait-times", "待ち時間の仕組み", "board-screen-current.png"]
};
for (const [key, [title, text, article, label, image]] of Object.entries(pages)) {
  if (![article + "/index.html", "assets/" + image].every(p => fs.existsSync(path.join(out, "blog", p)))) throw Error("記事または画像がありません");
  fs.writeFileSync(path.join(out, key + ".html"), `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>${title}｜公開準備中</title>
<style>
:root{color-scheme:light dark;--bg:#fbf9ff;--fg:#201d28;--accent:#655092;--tint:#ede6fb}
@media(prefers-color-scheme:dark){:root{--bg:#19171e;--fg:#f0edf5;--accent:#cdb8ff;--tint:#312b40}}
body{margin:0;background:var(--bg);color:var(--fg);font:1rem/1.85 system-ui,sans-serif}
main{width:min(90%,52rem);margin:clamp(38px,9vh,104px) auto}strong,a{color:var(--accent)}
h1{font-size:clamp(1.65rem,5vw,2.8rem);line-height:1.45;margin:.4em 0}
p{max-width:38em}nav{display:flex;align-items:center;gap:12px 24px;flex-wrap:wrap;margin:26px 0 38px}
a{padding:.6rem 0;text-underline-offset:.23em;font-weight:600}
a:first-child{background:var(--accent);color:var(--bg);border-radius:32px;padding:.65rem 1.4rem;text-decoration:none}
figure{margin:0}figcaption{font-size:.9rem;margin-bottom:10px}img{display:block;width:100%;max-height:52vh;object-fit:contain;border-radius:18px;background:var(--tint)}
</style></head><body><main><strong>公開準備中</strong><h1>${title}</h1><p>${text}</p>
<nav><a href="/blog/${article}/">${label}</a><a href="/blog/">案内記事の一覧</a></nav>
<figure><figcaption>画面の見本（テストデータ）</figcaption><img src="/blog/assets/${image}" alt="${title}の表示例"></figure>
</main></body></html>`);
}
const { hosting } = JSON.parse(fs.readFileSync(path.join(root, "firebase.json"), "utf8"));
hosting.site = "festival-a4dbf";
hosting.headers.push({source:"**",headers:[{key:"Cache-Control",value:"no-cache"}]});
fs.writeFileSync(path.join(dest, "firebase.json"), JSON.stringify({hosting}, null, 2));
