// 위험지점 찾기 상시 제안 (suggest.html)
// 사진은 휴대폰에서 가로·세로 1600px 이하 JPEG 로 줄여 보냄 → safemap-api(Cloudflare Worker)가 받음
import { CONFIG } from "./config.js";

const API = (CONFIG.suggestApi || "").replace(/\/$/, "");
const MAX = 4;
const $ = (id) => document.getElementById(id);
const photos = []; // { blob, url }
const DRAFT = "safemap-suggest-draft";

// ── 건물 · 층 목록 (data/buildings.json) ──
let BLD = [];
fetch("data/buildings.json").then((r) => r.json()).then((list) => {
  BLD = list;
  const sel = $("b");
  for (const b of list) sel.add(new Option(b.name, b.no));
  sel.add(new Option("옥외 (선로·유치선·도로 등)", "0"));
  loadDraft();
}).catch(() => {});

$("b").addEventListener("change", () => {
  const f = $("f");
  f.length = 0;
  const b = BLD.find((x) => String(x.no) === $("b").value);
  if (!b || !b.floors || !b.floors.length) { f.add(new Option("—", "")); f.disabled = true; return; }
  f.add(new Option("고르세요", ""));
  for (const fl of b.floors) f.add(new Option(fl.label || fl.code, fl.code));
  f.disabled = false;
});

// ── 사진 ──
for (const id of ["cam", "album"]) {
  $(id).addEventListener("change", async (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    for (const file of files) {
      if (photos.length >= MAX) { showErr(`사진은 ${MAX}장까지 올릴 수 있어요`); break; }
      try {
        const blob = await shrink(file);
        photos.push({ blob, url: URL.createObjectURL(blob) });
      } catch { showErr("사진을 읽지 못했어요. 다른 사진으로 해 주세요"); }
    }
    drawThumbs();
  });
}

function drawThumbs() {
  const box = $("thumbs");
  box.innerHTML = "";
  photos.forEach((p, i) => {
    const d = document.createElement("div");
    d.className = "thumb";
    d.innerHTML = `<img alt="사진 ${i + 1}"><button type="button" aria-label="사진 빼기">✕</button>`;
    d.querySelector("img").src = p.url;
    d.querySelector("button").onclick = () => { URL.revokeObjectURL(p.url); photos.splice(i, 1); drawThumbs(); };
    box.append(d);
  });
}

// 가로·세로 1600px 이하 JPEG 로 줄이기 (휴대폰 사진의 회전 정보는 브라우저가 맞춰 줌)
async function shrink(file, max = 1600) {
  const img = await new Promise((ok, no) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = no;
    im.src = URL.createObjectURL(file);
  });
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no()), "image/jpeg", 0.82));
}

// ── 쓰던 글 잠시 보관 (화면이 다시 열려도 날아가지 않게) ──
const FIELDS = ["b", "f", "place", "risk", "proposal", "team"];
function saveDraft() {
  const d = {};
  for (const k of FIELDS) d[k] = $(k).value;
  try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch {}
}
function loadDraft() {
  let d;
  try { d = JSON.parse(localStorage.getItem(DRAFT) || "null"); } catch {}
  if (!d) return;
  $("b").value = d.b || "";
  $("b").dispatchEvent(new Event("change"));
  for (const k of FIELDS.slice(1)) if (d[k]) $(k).value = d[k];
}
$("form").addEventListener("input", saveDraft);
$("form").addEventListener("change", saveDraft);

// ── 보내기 ──
function showErr(msg) {
  const e = $("err");
  e.textContent = msg;
  e.hidden = !msg;
  if (msg) e.scrollIntoView({ block: "center", behavior: "smooth" });
}

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showErr("");
  const risk = $("risk").value.trim();
  if (!$("b").value && !$("place").value.trim()) return showErr("위치를 골라 주시거나 자세한 위치를 적어 주세요");
  if (!risk) { $("risk").focus(); return showErr("무엇이 위험한지 적어 주세요"); }
  if (!API) return showErr("아직 제안 받는 곳이 설정되지 않았어요 (중대재해팀에 알려 주세요)");

  const fd = new FormData();
  const b = $("b").value;
  const bName = b === "0" ? "옥외" : (BLD.find((x) => String(x.no) === b) || {}).name || "";
  const fLabel = $("f").value ? $("f").selectedOptions[0].textContent : "";
  fd.set("b", b && b !== "0" ? b : "");
  fd.set("f", $("f").value);
  fd.set("place", [bName, fLabel, $("place").value.trim()].filter(Boolean).join(" · "));
  fd.set("risk", risk);
  fd.set("proposal", $("proposal").value.trim());
  fd.set("team", $("team").value);
  fd.set("website", $("website").value);
  photos.forEach((p, i) => fd.append("photo", p.blob, `photo-${i + 1}.jpg`));

  const btn = $("send");
  btn.disabled = true;
  btn.textContent = "보내는 중…";
  try {
    const r = await fetch(API + "/api/suggest", { method: "POST", body: fd });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error || "보내지 못했어요");
    try { localStorage.removeItem(DRAFT); } catch {}
    $("done-id").textContent = j.id;
    $("form").hidden = true;
    $("done").hidden = false;
    scrollTo(0, 0);
  } catch (err) {
    showErr((err && err.message && err.message !== "Failed to fetch" ? err.message : "인터넷 연결을 확인하고 다시 눌러 주세요") + "");
  } finally {
    btn.disabled = false;
    btn.textContent = "제안 보내기";
  }
});

$("again").addEventListener("click", () => {
  $("form").reset();
  $("f").length = 0; $("f").add(new Option("—", "")); $("f").disabled = true;
  photos.splice(0).forEach((p) => URL.revokeObjectURL(p.url));
  drawThumbs();
  $("done").hidden = true;
  $("form").hidden = false;
  scrollTo(0, 0);
});
