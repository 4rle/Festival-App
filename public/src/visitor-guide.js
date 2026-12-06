export function guideSection(id, title, caption, content, open = false) {
  return `<details class="guide-section" id="guide-${id}"${open ? " open" : ""}>
    <summary><span>${title}<span class="guide-caption">${caption}</span></span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
    <div class="guide-section-body">${content}</div>
  </details>`;
}

export function visitorGuide({embedded=false}={}) {
  return `<article class="visitor-guide" aria-label="来場者向けの使い方">
    ${embedded ? '' : '<button type="button" data-act="appMenu" class="guide-back">メニューに戻る</button>'}
    ${embedded ? '' : '<p class="guide-intro">読みたい項目をタップしてください。画面下の4つのタブから使えます。</p>'}

    ${guideSection("congestion", "混雑状況", "次に行く企画を探す", `
      <p>待ち時間のある企画は最初の横帯に並びます。ほかの企画はジャンルごとに左右にスワイプして探せます。「一時停止」で帯を止め、「地図で見る」で場所や受付状況を確認できます。</p>
      <h3>紙の整理券も、番号から順番を確認できます</h3>
      <p>上部の検索欄で「整理券番号で検索」を選び、企画と整理券番号（例：A-0001）を入力すると、現在の状態・前に何組／何人いるか・待ち時間の目安が表示されます。お子さんが持っている紙の整理券も、保護者のスマホから確認できます。</p>
      <p class="guide-note">待ち時間は目安です。実際の案内時間は前後する場合があります。番号検索の候補が表示されていない場合は、受付の係員へお尋ねください。</p>
    `)}
    ${guideSection("tickets", "整理券", "取得した整理券を確認する", `
    <dl class="guide-qr-types"><div><dt>受付に掲示されたQR</dt><dd>新しい整理券を取得します。</dd></div><div><dt>自分の整理券QR</dt><dd>係員に提示して入退場します。</dd></div></dl>
      <p>新しい整理券は、<strong>企画の受付に掲示されたQRコード</strong>をスマホのカメラで読み取って取得します。取得した券は「マイ整理券」に表示されます。</p>
      <p>マイ整理券をタップすると、詳細と自分までの待ち行列が表示されます。「自分の行を見る」やグラフの自分の整理券をタップすると、予想入場時刻などを確認できます。前の方の表示は6件ずつ切り替えられます。前の方の整理券番号や詳細は表示しません。</p>
      <p>状況は詳細を開いたときに読み込みます。新しい状況を見るには「最新の状況に更新」を押してください。予想時刻は目安です。</p>
      <h3>入場までの流れ</h3>
      <ol>
        <li>受付のQRコードを読み取り、必要な人数を入力して受付を確定します。</li>
        <li>マイ整理券で順番を確認します。「待機中」の間は呼出しをお待ちください。</li>
        <li>「呼出し中」になったら受付へ向かい、「入場用QRを表示」を押して係員に提示します。</li>
        <li>QR画面を開いたままにすると、受付処理後に「入場完了」と表示されます。繰り返しかざす必要はありません。</li>
      </ol>
      <p>退場時は「退場用QRを表示」を押し、<strong>退場用QR</strong>を係員に提示してください。入退場は係員が処理します。</p>
      <p>利用をやめる場合は、入場前に「取消」を押してください。</p>
    `)}
    ${guideSection("map", "マップ", "会場の場所と情報を見る", `
      <p>地図を指で動かしたり、2本指で拡大・縮小したりできます。「表示する階」で階を切り替えられます。</p>
      <p>ピンをタップすると、下から会場の情報が開きます。情報のパネル全体を上にスワイプすると詳しく表示され、下にスワイプすると小さくなります。展開中は、長い説明をスクロールして読めます。</p>
      <p>上下の矢印ボタンでもパネルの大きさを切り替えられます。階名の横の「全体」で地図全体に戻れます。</p>
    `)}
    ${guideSection("schedule", "時間割", "イベントの予定を見る", `
      <p>開催日を選ぶと、その日のイベントを開始時刻順に確認できます。イベントをタップすると、開催時間・場所・詳しい説明が表示されます。</p>
      <p>現在開催しているイベントには「開催中」と表示されます。</p>
    `)}
    ${guideSection("help", "困ったときは", "整理券・通信・画面の設定", `
      <dl class="guide-troubleshooting">
        <div><dt>整理券が見つからない</dt><dd>取得したときと同じスマホ・ブラウザーで開き、整理券一覧の先頭で下に引き、「離して更新」と表示されたら指を離してください。</dd></div>
        <div><dt>操作結果が分からない</dt><dd>左上メニューの「システム情報」にある「操作結果を確認」を開いてください。通信が途切れたときの発券や取消の結果を確認できます。</dd></div>
        <div><dt>入退場や呼出しについて</dt><dd>企画の受付にいる係員へお尋ねください。</dd></div>
        <div><dt>画面の明るさを変えたい</dt><dd>メニュー → システム情報 →「外観」でライト・ダークを選べます。</dd></div>
      </dl>
    `)}
    ${embedded ? '' : '<button type="button" data-act="appMenu" class="guide-back">メニューに戻る</button>'}
  </article>`;
}
