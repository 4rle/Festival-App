"use strict";
const { signIn, api } = require("./local-api.cjs");
const fs = require("node:fs");
async function seed() {
  const auth = await signIn(process.env.DEMO_OWNER_EMAIL || "testOwner@example.com", process.env.DEMO_OWNER_PASSWORD || "FestivalDemo2026!");
  const call = (a, d) => api(auth.idToken, a, d);
  const listing = await call("list");
  let school = listing.schools.find((s) => s.id === "demo-school");
  if (!school)
    school = await call("createSchool", {
      name: "練習用学校",
      slug: "demo-school",
    });
  const year = String(new Date().getFullYear());
  let festival = listing.festivals.find(
    (f) => f.schoolId === "demo-school" && f.year === year,
  );
  let f = festival?.id;
  let codes = {};
  if (!f) {
    f = (
      await call("createFestival", {
        schoolId: "demo-school",
        year,
        name: "文化祭 受付・案内デモ",
        dates: [new Date().toISOString().slice(0, 10)],
        timezone: "Asia/Tokyo",
      })
    ).id;
    let m = await call("monitor", { festivalId: f });
    const date = new Date().toISOString().slice(0, 10);
    const content = {
      projects: {
        A: {
          name: "お化け屋敷",
          category: "体験",
          room: "101教室",
          floor: "1F",
          description: "1組ずつ入場する練習企画。組数方式です。",
          order: 1,
          visible: true,
          queueEnabled: true,
        },
        B: {
          name: "ゲーム広場",
          category: "ゲーム",
          room: "102教室",
          floor: "1F",
          description: "1枚につき1人を受け付ける練習企画。人数方式です。",
          order: 2,
          visible: true,
          queueEnabled: true,
        },
        C: {
          name: "作品展示",
          category: "展示",
          room: "103教室",
          floor: "1F",
          description: "整理券なしで自由に見学できます。",
          order: 3,
          visible: true,
          queueEnabled: false,
        },
      },
      map: {
        floors: [
          {
            id: "main-1f",
            name: "本館 1F",
            imageUrl: "/assets/demo-map.svg",
            width: 1200,
            height: 750,
          },
        ],
        pins: [
          {
            id: "pin-a",
            floorId: "main-1f",
            projectId: "A",
            name: "お化け屋敷",
            x: 0.2,
            y: 0.31,
          },
          {
            id: "pin-b",
            floorId: "main-1f",
            projectId: "B",
            name: "ゲーム広場",
            x: 0.5,
            y: 0.31,
          },
          {
            id: "pin-c",
            floorId: "main-1f",
            projectId: "C",
            name: "作品展示",
            x: 0.8,
            y: 0.31,
          },
        ],
      },
      timetable: [
        {
          id: "opening",
          date,
          start: "09:00",
          end: "09:30",
          name: "オープニング",
          place: "体育館",
          description: "文化祭の開会式です。",
        },
        {
          id: "band",
          date,
          start: "10:00",
          end: "11:00",
          name: "バンドライブ",
          place: "体育館",
          description: "ステージ企画です。",
        },
        {
          id: "dance",
          date,
          start: "10:30",
          end: "11:30",
          name: "ダンス発表",
          place: "中庭",
          description: "重なる予定の表示も確認できます。",
        },
      ],
      messages: [
        {
          id: "welcome",
          text: "練習用の文化祭です。整理券の発行と入退場を試せます。",
          type: "info",
          order: 0,
        },
      ],
    };
    const dr = await call("saveDraft", {
      festivalId: f,
      version: m.draft.version,
      content,
    });
    const ops = {
      ...m.ops,
      receptionEnabled: true,
      periods: [
        {
          start: new Date(Date.now() - 3600000).toISOString(),
          end: new Date(Date.now() + 8 * 3600000).toISOString(),
        },
      ],
      projects: {
        A: { unit: "groups", capacity: 1, durationMinutes: 10, maxPeople: 10 },
        B: { unit: "people", capacity: 3, durationMinutes: 5, maxPeople: 1 },
      },
    };
    await call("saveOps", {
      festivalId: f,
      version: m.version,
      ops,
      reason: "ローカル練習の初期設定",
    });
    m = await call("monitor", { festivalId: f });
    await call("publish", {
      festivalId: f,
      version: m.version,
      draftVersion: dr.version,
    });
    for (const pid of ["A", "B"])
      codes[pid] = (
        await call("createCode", { festivalId: f, projectId: pid })
      ).code;
    fs.mkdirSync("emulator-data", { recursive: true });
    fs.writeFileSync(
      "emulator-data/demo-info.json",
      JSON.stringify({ festivalId: f, codes }, null, 2),
    );
  } else {
    try {
      const saved = JSON.parse(
        fs.readFileSync("emulator-data/demo-info.json", "utf8"),
      );
      if (saved.festivalId === f) codes = saved.codes;
    } catch {}
  }
  console.log("練習環境を用意しました（既存の練習データは上書きしません）。");
  console.log("Monitor: http://127.0.0.1:5000/monitor.html?f=" + f);
  console.log("来場者: http://127.0.0.1:5000/f/demo-school/" + year);
  console.log("Admin: http://127.0.0.1:5000/admin.html?f=" + f);
  console.log("Display: http://127.0.0.1:5000/display.html?f=" + f);
  console.log("Owner: testOwner@example.com / FestivalDemo2026!");
  console.log("係員パスワード:", codes);
  console.log(
    "開始時の本番動作期間は約8時間です。翌日はMonitorで期間を更新してください。",
  );
  return { f, codes, auth };
}
if (require.main === module)
  seed().catch((e) => {
    console.error(
      "練習データを作れませんでした。npm run dev の起動完了を確認してください。",
      e.message,
    );
    process.exitCode = 1;
  });
module.exports = { seed };
