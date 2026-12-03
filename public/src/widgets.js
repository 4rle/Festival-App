import { renderVenueMap, renderAgenda } from './venue-map.js';
import {
  S,
  $,
  $$,
  esc,
  list,
  btn,
  select,
  empty,
  uid,
  toast,
  modal,
  closeModal,
  input,
  area,
  formData,
} from "./client.js";
export function renderMap(
  target,
  content,
  { edit = false, onChange = () => {}, focusProject = "" } = {},
) {
  if(!edit) return renderVenueMap(target,content,{focusProject});
  const map = content.map || { floors: [], pins: [] };
  map.floors = list(map.floors);
  map.pins = list(map.pins);
  const floors = map.floors;
  if (!floors.length) {
    target.innerHTML = empty("地図がまだ登録されていません");
    return;
  }
  let floorId =
    (focusProject && map.pins.find((p) => p.projectId === focusProject)?.floorId) ||
    S.mapFloor ||
    floors[0].id;
  if (!floors.some((f) => f.id === floorId)) floorId = floors[0].id;
  let zoom = 1,
    selected = "";
  function draw() {
    S.mapFloor = floorId;
    const floor = floors.find((f) => f.id === floorId);
    target.innerHTML = `<div class="row between my-sm"><div class="row">${select(
      "表示する階",
      "mapFloor",
      floors.map((f) => [f.id, f.name]),
      floorId,
    )}${btn("−", "mapOut", "", "small")}${btn("＋", "mapIn", "", "small")}</div><small>${edit ? "地図上をクリックして追加 · ピンをドラッグして移動" : "スクロール・拡大して会場を探せます"}</small></div><div class="map-viewport"><div class="map-stage" style="width:${zoom * 100}%;aspect-ratio:${floor.width}/${floor.height};">${floor.imageUrl ? `<img src="${esc(floor.imageUrl)}" alt="${esc(floor.name)}の地図">` : ""}${map.pins
      .filter((p) => p.floorId === floorId)
      .map(
        (p) =>
          `<button class="pin ${p.id === selected ? "selected" : ""}" type="button" data-pin="${esc(p.id)}" style="left:${p.x * 100}%;top:${p.y * 100}%">${esc(p.name || content.projects?.[p.projectId]?.name || "ピン")}</button>`,
      )
      .join("")}</div></div>`;
    $("[name=mapFloor]", target).onchange = (e) => {
      floorId = e.target.value;
      draw();
    };
    $("[data-act=mapIn]", target).onclick = () => {
      zoom = Math.min(4, zoom + 0.25);
      draw();
    };
    $("[data-act=mapOut]", target).onclick = () => {
      zoom = Math.max(0.5, zoom - 0.25);
      draw();
    };
    const stage = $(".map-stage", target);
    let dragged = false;
    const coords = (e) => {
      const r = stage.getBoundingClientRect();
      return {
        x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
        y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
      };
    };
    stage.onclick = (e) => {
      if (dragged) {
        dragged = false;
        return;
      }
      const pin = e.target.closest("[data-pin]");
      if (pin) {
        const p = map.pins.find((x) => x.id === pin.dataset.pin);
        edit ? editPin(p) : details(p);
        return;
      }
      if (edit) {
        const p = {
          id: "pin-" + uid().slice(0, 8),
          floorId,
          projectId: "",
          name: "案内",
          ...coords(e),
        };
        map.pins.push(p);
        onChange();
        editPin(p);
      }
    };
    if (edit)
      for (const node of $$("[data-pin]", stage)) {
        node.onpointerdown = (e) => {
          const p = map.pins.find((x) => x.id === node.dataset.pin),
            start = { x: e.clientX, y: e.clientY };
          node.setPointerCapture(e.pointerId);
          node.onpointermove = (ev) => {
            if (
              Math.abs(ev.clientX - start.x) + Math.abs(ev.clientY - start.y) >
              5
            ) {
              dragged = true;
              Object.assign(p, coords(ev));
              node.style.left = p.x * 100 + "%";
              node.style.top = p.y * 100 + "%";
            }
          };
          node.onpointerup = () => {
            node.onpointermove = null;
            if (dragged) {
              onChange();
              setTimeout(() => (dragged = false), 20);
            }
          };
        };
      }
  }
  function details(p) {
    const project = content.projects?.[p.projectId];
    const status = (S.monitor?.status || S.public?.status || {})[p.projectId];
    const effective = S.monitor?.effective || S.public?.effective;
    const congestion =
      project?.queueEnabled && status && effective?.running
        ? `<p>現在の待ち時間：${esc(status.waitMinutes ?? 0)}分 · 待機 ${esc(status.waiting ?? 0)}${status.unit === "people" ? "人" : "組"}</p>`
        : "";
    modal(
      p.name || project?.name || "会場案内",
      `<p>${esc(project?.description || "")}</p><p>${esc(project?.room || "")}</p>${congestion}${project?.imageUrl ? `<img class="project-image" src="${esc(project.imageUrl)}" alt="">` : ""}`,
    );
  }
  function editPin(p) {
    selected = p.id;
    modal(
      "ピンを編集",
      `<form id="pinForm"><div class="fields">${input("表示名", "name", p.name)}${select("関連する企画", "projectId", [["", "関連付けなし"], ...Object.entries(content.projects || {}).map(([id, v]) => [id, v.name])], p.projectId)}</div><div class="actions"><button type="submit" class="primary">反映する</button><button type="button" id="deletePin" class="danger">削除</button></div></form>`,
    );
    $("#pinForm").onsubmit = async (e) => {
      e.preventDefault();
      Object.assign(p, formData(e.target));
      if(await onChange()===false)return;
      closeModal();
      if(target.isConnected && target.childElementCount)draw();
    };
    $("#deletePin").onclick = async () => {
      map.pins = map.pins.filter((x) => x.id !== p.id);
      if(await onChange()===false)return;
      closeModal();
      if(target.isConnected && target.childElementCount)draw();
    };
  }
  draw();
}
const minutes = (t) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const clock = (m) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const timetableTimers = new WeakMap();
export function renderTimetable(
  target,
  content,
  { edit = false, onChange = () => {}, dates = [] } = {},
) {
  if(!edit) return renderAgenda(target,content,{dates});
  clearInterval(timetableTimers.get(target));
  content.timetable = list(content.timetable);
  const events = content.timetable;
  const days = [...new Set([...dates, ...events.map((e) => e.date)])].sort();
  if (!days.length) {
    target.innerHTML = empty("日程がまだ登録されていません");
    return;
  }
  let day = days.includes(S.scheduleDate) ? S.scheduleDate : days[0];
  function draw() {
    S.scheduleDate = day;
    const items = events
      .filter((e) => e.date === day)
      .sort((a, b) => minutes(a.start) - minutes(b.start));
    const start = Math.min(8 * 60, ...items.map((e) => minutes(e.start))),
      end = Math.max(18 * 60, ...items.map((e) => minutes(e.end)));
    const lanes = [];
    const positions = items.map((e) => {
      let lane = lanes.findIndex((x) => x <= minutes(e.start));
      if (lane < 0) lane = lanes.length;
      lanes[lane] = minutes(e.end);
      return { e, lane };
    });
    const columns = Math.max(1, lanes.length);
    target.innerHTML = `<div class="row between my-sm">${select(
      "開催日",
      "scheduleDate",
      days.map((d) => [d, d]),
      day,
    )}<small>${edit ? "予定をクリックして編集 · 上下にドラッグして15分単位で移動" : ""}</small></div><div class="timeline-scroll"><div class="timeline" style="height:${(end - start) * 2 + 30}px">${Array.from({ length: Math.floor((end - start) / 30) + 1 }, (_, i) => `<span class="time-label" style="top:${i * 60 + 10}px">${clock(start + i * 30)}</span>`).join("")}${positions.map(({ e, lane }) => `<div class="event" tabindex="0" role="button" data-event="${esc(e.id)}" style="top:${(minutes(e.start) - start) * 2 + 10}px;height:${Math.max(42, (minutes(e.end) - minutes(e.start)) * 2)}px;left:calc(65px + (100% - 70px) * ${lane / columns});width:calc((100% - 70px) / ${columns} - 8px)"><strong>${esc(e.name)}</strong>${esc(e.start)}–${esc(e.end)} · ${esc(e.place)}</div>`).join("")}<div class="now-line" hidden></div></div></div>`;
    $("[name=scheduleDate]", target).onchange = (e) => {
      day = e.target.value;
      draw();
    };
    clearInterval(timetableTimers.get(target));
    const line = $(".now-line", target);
    function updateNowLine() {
      if (!line.isConnected) {
        clearInterval(timetableTimers.get(target));
        return;
      }
      line.hidden = true;
      const now = new Date();
      const timeZone =
        S.monitor?.meta.timezone || S.public?.meta.timezone || "Asia/Tokyo";
      const dateStr = new Intl.DateTimeFormat("sv-SE", { timeZone }).format(
        now,
      );
      if (day !== dateStr) return;
      const m = minutes(
        new Intl.DateTimeFormat("en-GB", {
          timeZone,
          hour: "2-digit",
          minute: "2-digit",
        }).format(now),
      );
      if (m >= start && m <= end) {
        line.hidden = false;
        line.style.top = (m - start) * 2 + 10 + "px";
      }
    }
    updateNowLine();
    timetableTimers.set(target, setInterval(updateNowLine, 30000));
    for (const node of $$("[data-event]", target)) {
      const event = events.find((e) => e.id === node.dataset.event);
      let moved = false;
      node.onclick = () => {
        if (moved) {
          moved = false;
          return;
        }
        edit
          ? editEvent(event)
          : modal(
              event.name,
              `<p>${esc(event.date)} ${esc(event.start)}–${esc(event.end)} · ${esc(event.place)}</p><p>${esc(event.description)}</p>`,
            );
      };
      node.onkeydown = (e) => {
        if (e.key === "Enter") node.click();
      };
      if (edit)
        node.onpointerdown = (e) => {
          const y = e.clientY,
            oldTop = parseFloat(node.style.top);
          let shift = 0;
          node.setPointerCapture(e.pointerId);
          node.onpointermove = (ev) => {
            shift = Math.round((ev.clientY - y) / 30) * 15;
            moved = Math.abs(ev.clientY - y) > 7;
            node.style.transform = `translateY(${shift * 2}px)`;
          };
          node.onpointerup = () => {
            node.onpointermove = null;
            if (moved) {
              const begin = minutes(event.start) + shift,
                finish = minutes(event.end) + shift;
              if (begin >= 0 && finish < 1440) {
                event.start = clock(begin);
                event.end = clock(finish);
                onChange();
              }
              draw();
            }
          };
        };
    }
  }
  function editEvent(event) {
    modal("予定を編集", eventForm(event));
    $("#eventForm").onsubmit = async (e) => {
      e.preventDefault();
      const d = formData(e.target);
      if (d.end <= d.start) {
        toast("終了時刻は開始より後にしてください", true);
        return;
      }
      Object.assign(event, d);
      if(await onChange()===false)return;
      closeModal();
      if(target.isConnected && target.childElementCount)draw();
    };
    $("#deleteEvent").onclick = async () => {
      const i = events.indexOf(event);
      if(i>=0)events.splice(i, 1);
      if(await onChange()===false)return;
      closeModal();
      if(target.isConnected && target.childElementCount)draw();
    };
  }
  draw();
}
export function eventForm(e = {}) {
  return `<form id="eventForm"><div class="fields">${input("名称", "name", e.name || "", "text", "required")}${input("開催日", "date", e.date || new Date().toISOString().slice(0, 10), "date", "required")}${input("開始", "start", e.start || "09:00", "time", "required")}${input("終了", "end", e.end || "09:30", "time", "required")}${input("会場", "place", e.place || "")}${area("内容", "description", e.description || "")}</div><div class="actions"><button type="submit" class="primary">反映する</button>${e.id ? '<button type="button" id="deleteEvent" class="danger">削除</button>' : ""}</div></form>`;
}
export async function resizeImage(file,{map=false}={}) {
  const svg=map&&(file?.type==='image/svg+xml'||/\.svg$/i.test(file?.name||''));
  if(!file||(!svg&&!['image/jpeg','image/png','image/webp'].includes(file.type)))throw Error(map?'PNG・JPEG・WebP・SVG画像を選んでください':'PNG・JPEG・WebP画像を選んでください');
  if(file.size>15*1024*1024)throw Error('元画像は15MB以内にしてください');
  let bitmap,objectUrl,sourceWidth,sourceHeight;
  if(svg){
    const xml=await file.text(),doc=new DOMParser().parseFromString(xml,'image/svg+xml');
    if(doc.querySelector('parsererror')||doc.documentElement.localName!=='svg')throw Error('SVG画像を読み込めません');
    if(doc.querySelector('script,foreignObject')||[...doc.querySelectorAll('*')].some(node=>[...node.attributes].some(a=>/^on/i.test(a.name)||(/(?:^|:)href$/i.test(a.name)&&a.value&&!a.value.startsWith('#')&&!a.value.startsWith('data:image/'))))||/@import|url\(\s*['"]?(?:https?:|\/\/)/i.test(xml))throw Error('SVGは外部ファイルやスクリプトを含まない画像にしてください');
    const viewBox=doc.documentElement.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
    if(viewBox?.length===4){sourceWidth=viewBox[2];sourceHeight=viewBox[3];}
    objectUrl=URL.createObjectURL(new Blob([xml],{type:'image/svg+xml'}));
    try{bitmap=await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('SVG画像を読み込めません'));image.src=objectUrl;});}catch(error){URL.revokeObjectURL(objectUrl);throw error;}
  }else bitmap=await createImageBitmap(file);
  try {
    sourceWidth=sourceWidth||bitmap.naturalWidth||bitmap.width;sourceHeight=sourceHeight||bitmap.naturalHeight||bitmap.height;
    if(!Number.isFinite(sourceWidth)||!Number.isFinite(sourceHeight)||sourceWidth<1||sourceHeight<1||(map&&(sourceWidth>12000||sourceHeight>12000)))throw Error('地図画像の幅・高さは1〜12000pxにしてください');
    const ratio=Math.min(1,2000/Math.max(sourceWidth,sourceHeight)),canvas=document.createElement('canvas');canvas.width=Math.round(sourceWidth*ratio);canvas.height=Math.round(sourceHeight*ratio);
    const ctx=canvas.getContext('2d');if(map){ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);}ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    let imageUrl=canvas.toDataURL(map?'image/png':'image/jpeg',.8);if(imageUrl.length>1400000)imageUrl=canvas.toDataURL('image/jpeg',.8);if(imageUrl.length>1400000)imageUrl=canvas.toDataURL('image/jpeg',.55);if(imageUrl.length>1400000)throw Error('画像を小さくして再度選んでください');
    return {imageUrl,width:canvas.width,height:canvas.height,sourceWidth:Math.round(sourceWidth),sourceHeight:Math.round(sourceHeight)};
  }finally{bitmap.close?.();if(objectUrl)URL.revokeObjectURL(objectUrl);}
}
