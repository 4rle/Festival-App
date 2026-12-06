# 文化祭案内システムの公開手順

公開先は **festival（festival-a4dbf）** です。2026年12月4日にWebアプリの登録、匿名・メールとパスワード・Googleの認証設定、Realtime Databaseのルール反映を完了しました。端末内の練習用データやテスト用のパスワードは公開されません。

## Hostingだけを先に公開する場合

課金設定前は、案内記事と画面見本を公開できます。各入口は「公開準備中」と表示され、ログイン、発券、待ち時間の取得は行いません。通常のローカル画面はそのまま使えます。

`npm.cmd run build` の後、`node scripts/prepare-hosting.cjs ../festival-preview` を実行します。出力先には新しいフォルダを指定してください。生成したフォルダの中から `firebase deploy --only hosting --project festival-a4dbf --config firebase.json` で配信します。すでに稼働している受付サイトにこの準備画面を上書きしないでください。

正式に開始するときは下記の通常公開手順を使います。Functions と通常版の Hosting が反映されると、同じ URL でアプリを開けます。準備画面を個別に削除する必要はありません。

## 1. 費用を確認する

[Firebase コンソール](https://console.firebase.google.com/project/festival-a4dbf/overview) でプロジェクト名を確認します。Cloud Functionsの公開にはBlazeが必要です。課金を開始するかどうかは保護者または学校の担当者と決め、契約と支払いの設定はその方にお願いしてください。決まるまではローカルで練習できます。

Blazeを利用する場合は、プランのアップグレード画面で請求先を設定します。予算通知も設定してください。通知だけでは請求は止まりません。受付APIのほか、毎分の状態更新と1日1回の整理処理があるため、開催日以外の利用量も確認してください。

## 2. 公開する

VS Code の「ターミナル」から「新しいターミナル」を開き、PowerShell に次の2行を貼り付けます。

```powershell
cd "$HOME\programing\festival-service"
node scripts/deploy-festival.cjs --publish
```

1. ビルドとテストの完了を待ちます。公開せずにローカル確認だけ行う場合は `--publish` を `--check` に変えます。
2. 初回は本番オーナーのメールアドレスを入力します。メールを受け取れる、自分が管理するアカウントを指定します。パスワードの入力は不要です。
3. 表示されたメールと公開先を確認します。正しければ `festival` と入力してEnterを押します。それ以外の入力では中止します。
4. 初回はGoogle Cloud側でAPIや定期処理の準備に時間がかかります。コンテナイメージの保管日数を聞かれた場合は、表示された既定値を確認して選びます。エラーが出たら最後のエラー文を控えてください。途中まで公開済みの場合があります。

専用コマンドは接続先を固定して、DBルール、受付API、定期処理2件を先に反映し、成功後にHostingを公開します。ローカルのタイマーと旧GAS連携は公開対象外です。通常の開発環境は引き続きエミュレーターを使用します。オーナーの設定は `functions/.env.festival-a4dbf` に保存され、次回から再利用されます。

## 3. 公開後に確認する

1. [運営管理画面](https://festival-a4dbf.web.app/monitor) を開きます。Googleでログインするか、メールで新規登録して確認メールを開き、再ログインします。指定したオーナーのアドレスを使います。
2. 学校と文化祭を作成し、企画を登録します。必要なら案内用のデータを取り込みます。ローカルの整理券や印刷済みの練習用QRは本番に引き継がれません。
3. テストモードで、スマホ発券、呼び出し、受付での入退場、会場掲示を確認します。
4. 本番の動作期間と新規受付時間を確認します。来場者には管理画面で発行した本番用URLとQRを配布します。

ログイン期限切れの場合は、同じフォルダで `.\node_modules\.bin\firebase.cmd login --reauth` を実行します。課金設定直後の反映待ちや初回API準備中のエラーなら、数分後に同じ公開コマンドで再試行します。別プロジェクトへの切り替えやデータの削除は不要です。

[Cloud Functions の公開条件](https://firebase.google.com/docs/functions/get-started?hl=ja) ／ [費用と予算の管理](https://firebase.google.com/docs/projects/billing/avoid-surprise-bills?hl=ja)
