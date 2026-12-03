# CSS編集ガイド — v4.2

全画面で、薄いグレーの背景と白いカード、黒い見出し、オレンジの主要操作を使います。ピンクは注意や呼出しの区別に使用します。参考配色：[Happy Hues palette 9](https://www.happyhues.co/palettes/9)。

## 編集するファイル

| 変更したいもの | ファイル |
|---|---|
| 全画面の色・角丸・基本幅・フォント | `public/css/theme.css` |
| 文字、ボタン、基本要素、キーボードフォーカス | `public/css/base.css` |
| ヘッダー、ページ幅、余白、共通レイアウト | `public/css/layout.css` |
| カード、フォーム、表、タブ、ダイアログ | `public/css/components.css` |
| 来場者の企画一覧、マイ整理券、下部タブ | `public/css/visitor.css` |
| Adminの発券番号・整理券操作・QR画面 | `public/css/admin.css` |
| Monitorのメニュー・待ち時間グラフ・タイムチャート | `public/css/monitor.css` |
| テレビ掲示用Display | `public/css/display.css` |
| 地図・ピン・タイムスケジュール | `public/css/widgets.css` |
| スマートフォン・小さい画面・印刷 | `public/css/responsive.css` |
| CSSの読み込み順 | `public/style.css` |

`public/style.css` は上記を順番に読み込む入口です。通常は目的に合うCSSファイルを編集してください。小さい画面だけで変更が反映されない場合は、最後に読み込む `responsive.css` の上書きも確認します。

## 色を変更する

`theme.css` の `:root` に色がまとまっています。

```css
:root {
  --background: #eff0f3; /* ページ背景 */
  --surface: #fffffe;    /* カードの白 */
  --headline: #0d0d0d;  /* 見出し */
  --paragraph: #2a2a2a; /* 本文 */
  --button: #ff8e3c;    /* 主要ボタン */
  --button-text: #0d0d0d;
  --highlight: #ff8e3c; /* 選択状態・グラフなど */
  --tertiary: #d9376e;  /* 注意・呼出しなど */
}
```

上は編集箇所を示した抜粋です。ファイル全体をこの内容に置き換える必要はありません。アクセント色を一括で変更するなら `--button` と `--highlight` の両方を変更します。薄いオレンジ・ピンクの背景は、これらと白をCSSで混ぜて作ります。

`--radius` は角丸、`--content-width` は通常ページの最大幅、`--page-gutter` は基本の左右余白です。

## HTML・CSS・JavaScriptの分担

各ページの入口は `public/index.html`、`admin.html`、`monitor.html`、`display.html` です。HTMLから外部CSSを読み込み、ページ内の固定スタイル指定をCSSのクラスへ移しています。

整理券の一覧や企画カードなど、データに応じて増減するHTMLは、引き続き `public/src/visitor.js`、`admin.js`、`monitor.js` などで生成します。文章や項目の変更は、対象のJavaScriptも編集してください。すべての画面内容を静的HTMLへ移した構成ではありません。

地図ピンの座標、タイムチャートの位置・長さなど、データやドラッグ操作から計算する値だけはJavaScriptが設定します。色・文字サイズ・余白などの固定デザインはCSS側で変更できます。

`public/app.js` はJavaScriptの生成物、`public/app.css` はローカル配信用フォントの生成物です。手修正はしません。

## 保存して確認する

1. READMEの手順でEmulatorを起動し、HostingのURLを開きます。
2. CSSを編集して保存します。
3. ブラウザを再読み込みします。反映されない場合は `Ctrl + Shift + R`（Macは `Command + Shift + R`）を試します。

CSS・HTMLだけなら `npm run build` は不要です。`public/src/` のJavaScriptを変更した場合は `npm run build` の後に再読み込みします。

Adminの発券番号を変えたときは、番号が長い場合とスマートフォン幅も確認してください。Monitorのタイムチャートは、ページ全体ではなくチャートの内側を横スクロールする設計です。

## 実画面の見本

`docs/screenshots/v4.2/` に、練習データで撮影した15枚のPNGがあります。来場者の4タブ、ログイン、Admin、Monitor、Displayとスマートフォン表示を確認できます。
