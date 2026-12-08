# 文化祭案内システム

来場者がスマホで混雑状況を確認し、受付のQRコードから整理券を受け取れるWebアプリです。紙の整理券とデジタル整理券を同じ待ち列で扱えます。複数の学校や年度の文化祭を、それぞれ独立して管理できます。

[画面と使い方を運営ブログで読む](https://github.com/4rle/homepage-/blob/main/BLOG.md)

## バージョン 4.15.0

受付の誤読防止、企画別の発券可否、紙券検索、通信停止の案内、管理画面の変更確認、掲示番号の自動切り替えを更新しました。

[運営管理画面](https://festival-a4dbf.web.app/monitor)から開始します。Firebaseは文化祭アプリ専用です。紹介サイトと利用申込は別リポジトリで管理します。

## 4つの画面

| 画面 | できること | 主なコード |
| --- | --- | --- |
| 来場者 | 待ち時間、整理券、会場マップ、時間割、紙券の番号検索 | [visitor.js](public/src/visitor.js) |
| 受付係員 | 紙券の発行、呼び出し、QR読み取り、入退場の記録 | [admin.js](public/src/admin.js) |
| 運営管理 | 企画の一括編集、管理タグ、受付時間、券面、地図、Excel・CSVの取込み | [monitor.js](public/src/monitor.js) |
| 会場掲示 | 複数の企画の待ち時間と呼び出し状況を大きく表示 | [display.html](public/display.html) · [表示処理](public/src/visitor.js) |

## 仕組み

受付で入退場を記録すると、空き枠に応じて次の組が呼ばれます。待ち時間は定員、所要時間、入場間隔、現在の待ち列から見積もります。予測時刻は実際の進み方で変わります。

```mermaid
flowchart LR
  V[来場者] --> H[Firebase Hosting]
  A[受付係員] --> H
  M[運営管理] --> H
  D[会場掲示] --> H
  H -->|認証| Auth[Firebase Authentication]
  H -->|照会・更新| F[Cloud Functions]
  F <--> R[(Realtime Database)]
  T[定期処理] --> F
```

- [APIと権限処理](functions/index.js) · [待ち列の計算](functions/lib/queue.js) · [予測チャート](functions/lib/timeline.js)
- [企画の一括編集](public/src/monitor-projects.js) · [変更内容の組み立て](public/src/project-batch.mjs) · [まとめて反映する処理](functions/lib/management.js)
- [画面のスタイル](public/css) · [テスト](functions/test) · [データベースルール](database.rules.json)
- [運営管理ガイド](docs/運営管理ガイド.md) · [仕様書と開発手順](AGENTS.md) · [紹介サイトのソース](https://github.com/4rle/homepage-)

## PCで試す

Node.js 24、npm、JDK 21以上を用意します。取り込んだコードから画面をビルドします。ローカルの練習にはFirebaseの課金設定は不要です。

```sh
git clone https://github.com/4rle/Festival-App.git
cd Festival-App
npm ci
npm ci --prefix functions
npm run build
npm test
npm run dev
```

起動したターミナルは開いたままにします。初回はエミュレーターのダウンロードに時間がかかります。起動完了後、もう一つターミナルを開き、同じフォルダで次を実行します。

```sh
npm run demo
```

表示された運営管理用URLと練習用アカウントでログインし、「テストモードを開始」を押します。発券から退場まで試せます。終了時は起動したターミナルで Ctrl+C を押し、保存が終わるまで待ちます。WindowsのPowerShellで npm が実行できない場合は npm.cmd を使えます。

## 開発と公開

フロントエンドの変更は `public/src/` と `public/css/` で行い、変更後に `npm run build` を実行します。生成したバンドル、依存パッケージ、実際の文化祭データ、端末固有の設定はリポジトリに含めていません。

既定の接続先は練習用の `demo-nisui-local` です。[公開手順](docs/Firebase公開手順.md) と専用スクリプトは原作者のFirebaseプロジェクト向けです。別の学校で独自にホストする場合は、自分のプロジェクトと認証方式、オーナー、課金設定を準備し、公開先を変更してください。練習用の認証情報を本番で使わないでください。

## ライセンス

Copyright © 2026 4rle

このプロジェクトの独自コードは [MIT License](LICENSE) で公開しています。改変、再配布、商用利用が可能です。配布時は著作権表示とライセンス全文を残してください。

外部ライブラリとフォントには各提供元のライセンスが適用されます。[第三者ライセンス一覧](docs/licenses/README.md) を参照してください。各学校が登録する写真、地図、企画資料、利用者データはこのライセンスの対象外です。
