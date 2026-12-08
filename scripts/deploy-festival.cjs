'use strict';
// This release is intentionally separate from npm run deploy and the local demo.
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const readline = require('node:readline/promises');
const root = path.resolve(__dirname, '..');
process.chdir(root);
const project = 'festival-a4dbf';
const hosting = 'https://' + project + '.web.app';
const cli = require.resolve('firebase-tools/lib/bin/firebase.js');
const envPath = 'functions/.env.' + project;
const configPath = '.festival-release-' + process.pid + '.json';
function run(args) {
  const r = spawnSync(process.execPath,args,{cwd:root,stdio:'inherit'});
  if (r.error) throw r.error;
  if (r.status!==0) throw Error('処理を停止しました。直前のエラーを確認してください。');
}
function deploy(only) {
  run([cli,'deploy','--project',project,'--config',configPath,'--only',only]);
}
async function main() {
  const mode=process.argv.slice(2);
  if(mode.length!==1 || !['--check','--publish'].includes(mode[0])) throw Error('確認は --check、公開は --publish を指定してください。');
  const config=JSON.parse(fs.readFileSync('firebase.json','utf8'));
  delete config.emulators;
  config.hosting.site=project;
  if(!config.hosting.ignore.includes('blog/**')) throw Error('紹介サイトをHostingから除外してください');
  config.functions[0].ignore.push('.env','.env.*','.secret.local','**/*.log');
  run(['scripts/build.cjs']);
  run(['--test','functions/test/*.test.js']);
  run(['--check','functions/index.js']);
  for(const file of ['public/app.js','public/monitor.html','public/admin.html','public/display.html','public/index.html','database.rules.json']) fs.accessSync(file);
  console.log('公開先 '+project+' / '+hosting);
  if(mode[0]==='--check') {console.log('ローカル確認が完了しました。公開はしていません。');return;}
  if(process.env.FIREBASE_DATABASE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FUNCTIONS_EMULATOR) throw Error('エミュレーター用環境変数のない新しいターミナルで実行してください。');
  const prompt=readline.createInterface({input:process.stdin,output:process.stdout});
  let owner;
  try {
    if(fs.existsSync(envPath)){
      owner=fs.readFileSync(envPath,'utf8').match(/^SERVICE_OWNER_EMAIL=([^\r\n]+)$/m)?.[1]?.trim();
    }else{
      owner=(await prompt.question('本番のオーナーとしてログインするメールアドレスを入力してください\n> ')).trim().toLowerCase();
    }
    if(!owner || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(owner) || /@example\.(com|org|net)$/i.test(owner)) throw Error('実際に受信できるオーナーのメールアドレスが必要です。'+envPath+' も確認してください。');
    console.log('オーナー '+owner+'\n本番のデータベースルール、受付API、定期処理2件、4画面を公開します。利用量に応じた請求が発生することがあります。');
    console.log('開発用データは移しません。課金プランはこのスクリプトでは変更しません。');
    const answer=await prompt.question('公開する場合は festival と入力して Enter を押してください\n> ');
    if(answer.trim()!=='festival'){console.log('公開を中止しました。');return;}
  }finally{prompt.close();}
  if(!fs.existsSync(envPath)) fs.writeFileSync(envPath,'SERVICE_OWNER_EMAIL='+owner+'\n',{flag:'wx'});
  fs.writeFileSync(configPath,JSON.stringify(config,null,2),{flag:'wx'});
  try {
    deploy('database,functions:festivalApi,functions:refreshActiveFestivals,functions:cleanupFestivalReceipts');
    deploy('hosting');
  } finally {fs.unlinkSync(configPath);}
  const cfg=await fetch(hosting+'/__/firebase/init.json',{cache:'no-store'});
  if(!cfg.ok || (await cfg.json()).projectId!==project) throw Error('公開処理後の接続先確認に失敗しました。時間をおいて管理画面を確認してください。');
  for (const page of ['monitor','admin','display','index.html']) {
    const r=await fetch(hosting+'/'+page,{cache:'no-store'});
    if(!r.ok || !(await r.text()).includes('data-page="'+page.split('.')[0]+'"')) throw Error('公開後の画面確認に失敗しました '+page);
  }
  console.log('公開先と4画面の配信を確認しました。管理画面でログインとテスト発券を確認してください。\n'+hosting+'/monitor');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
