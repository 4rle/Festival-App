> 過去の設計・検証資料です。現在の操作は [運営管理ガイド](運営管理ガイド.md)、起動方法は [README](../README.md) を参照してください。

# GASからの下書き取込み

Monitorの「取込み・書出し」から、文化祭所有者がGAS取込みキーを発行します。キーはその文化祭だけに有効です。再発行すると旧キーは失効します。

POST先は `importFromGas` 関数のURLです。エミュレーターの場合は次の形式です。

```text
http://127.0.0.1:5001/demo-nisui-local/us-central1/importFromGas
```

Googleのサーバー上のGASから、PCの127.0.0.1へ接続することはできません。ローカルではJSON取込みまたはPCからのHTTP送信で確認します。本番GASとの疎通は本番切替時に別途行います。

ヘッダー： `X-Festival-Key: 発行したキー`

JSON本文：

```json
{
  "festivalId": "文化祭ID",
  "version": 2,
  "content": {
    "projects": {
      "A": {"name":"企画A","visible":true,"queueEnabled":true,"room":"101教室"}
    },
    "map": {"floors":[],"pins":[]},
    "timetable": [],
    "messages": []
  }
}
```

`version` はMonitorの下書き版です。違う場合は409として拒否します。取込みは案内の下書きを置換し、公開、券、採番、メンバー、係員権限は変更しません。案内データは5MiB以内です。

GASのスクリプトプロパティにキーと対象文化祭IDを保存してください。クライアント配信するHTML・JSにキーを書き込まないでください。

```javascript
function importFestivalDraft() {
  const props = PropertiesService.getScriptProperties();
  const response = UrlFetchApp.fetch(props.getProperty('FESTIVAL_IMPORT_URL'), {
    method: 'post',
    contentType: 'application/json',
    headers: {'X-Festival-Key': props.getProperty('FESTIVAL_IMPORT_KEY')},
    payload: JSON.stringify({
      festivalId: props.getProperty('FESTIVAL_ID'),
      version: Number(props.getProperty('FESTIVAL_DRAFT_VERSION')),
      content: buildFestivalContent() // シートから作成する案内JSON
    }),
    muteHttpExceptions: true
  });
  const result = JSON.parse(response.getContentText());
  if (response.getResponseCode() !== 200) throw new Error(result.error);
  props.setProperty('FESTIVAL_DRAFT_VERSION', String(result.version));
}
```

`buildFestivalContent` は学校ごとのシート構造に応じて用意します。従来GASの秘密値は、この新しいキーの代わりにはなりません。
