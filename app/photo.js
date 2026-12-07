// 광교차량기지 실사 3D 첫 화면 — 항공사진(홍보 액자 사진, 날짜 지우고 유치용량 23편성으로 고침)을 땅에 입힌 3D 조감도 + 위험지점 핀
// 바탕: 사용자가 준 「신분당선_광교차량기지_실시간3D뷰어_v4.html」 (외부 주소·편집 기능은 빼고, three.js 는 app/vendor 것을 씀)
// 핀을 누르면 map.html?h=번호 (도면 지도 + 위험지점 상세) 로 감
import * as THREE from "three";
import { OrbitControls } from "./vendor/OrbitControls.js";

const SEV = { high: { t: "즉시개선", c: "#dc2626" }, mid: { t: "주의관리", c: "#f59e0b" }, low: { t: "환경개선", c: "#2563eb" } };
const $ = (id) => document.getElementById(id);

// ── 1) 사진 좌표 ──
// 항공사진 1280×960 px → 3D 640m × 480m (사진 기준 u,v: 0~1, u=동쪽, v=남쪽)
const WORLD_W = 640, WORLD_D = 480, PLAT_Y = 10.0;
const uvToWorld = (u, v) => ({ x: (u - 0.5) * WORLD_W, z: (v - 0.5) * WORLD_D });

// 도면 좌표(dm, x=동쪽 y=북쪽) → 사진 px.
// 사진이 비스듬히 찍힌 액자라 한 가지 식으로는 안 맞아서, 아래 기준점을 정확히 지나는 「얇은 판 휘기(TPS)」로 맞춤.
// 기준점: [도면 x, 도면 y, 사진 px, 사진 py] — 어긋나면 여기를 고치고 주소 끝에 ?debug=1 로 도면 건물선을 겹쳐 확인
const CTRL = [
  [-3358, 724, 118, 348], [-3358, 35, 118, 505], [-851, 35, 515, 518], // 주공장 모서리
  [-3315, -462, 132, 612], [-2974, -486, 175, 624], [-2648, -507, 217, 632], [-2190, -522, 278, 648], [-1635, -461, 371, 640], // 남쪽 부속동(재활용·자재·폐수·급전·전삭)
  [508, -416, 774, 637], [-240, 602, 645, 368], [465, 530, 775, 395], [766, 306, 829, 452], [-3658, 496, 88, 402], // 모터카고 · 종합관리동 · 주차장B · 자동검사고 · 주차장A
  [3945, -184, 1203, 545], // 부지 동쪽 끝
];
const tps = (() => {
  const n = CTRL.length, N = n + 3;
  const k = (dx, dy) => {
    const r2 = dx * dx + dy * dy;
    return r2 ? r2 * Math.log(r2) : 0;
  };
  const sx = 1 / 1000; // 계산을 안정되게 (dm → 100m 단위)
  const pts = CTRL.map((c) => [c[0] * sx, c[1] * sx]);
  const solve = (col) => {
    const A = [...Array(N)].map(() => new Array(N + 1).fill(0));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) A[i][j] = k(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
      A[i][n] = A[n][i] = 1;
      A[i][n + 1] = A[n + 1][i] = pts[i][0];
      A[i][n + 2] = A[n + 2][i] = pts[i][1];
      A[i][N] = CTRL[i][col];
    }
    for (let i = 0; i < N; i++) {
      let p = i;
      for (let r = i + 1; r < N; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]];
      for (let r = 0; r < N; r++)
        if (r !== i) {
          const f = A[r][i] / A[i][i];
          for (let c = i; c <= N; c++) A[r][c] -= f * A[i][c];
        }
    }
    return A.map((row, i) => row[N] / row[i]);
  };
  const wx = solve(2), wy = solve(3);
  return (x, y) => {
    x *= sx;
    y *= sx;
    let px = wx[n] + wx[n + 1] * x + wx[n + 2] * y, py = wy[n] + wy[n + 1] * x + wy[n + 2] * y;
    for (let i = 0; i < n; i++) {
      const g = k(x - pts[i][0], y - pts[i][1]);
      px += wx[i] * g;
      py += wy[i] * g;
    }
    return [px, py];
  };
})();
function dmToUv(x, y) {
  const [px, py] = tps(x, y);
  return { u: px / 1280, v: py / 960 };
}

// 사진 속 땅 높이 (북측 아파트 대지 · 계단식 옹벽 · 기지 평탄지 · 남측 고속도로)
function ground(u, v) {
  if (v <= 0.195) return 42.0;
  const northWallV = u < 0.42 ? 0.345 : 0.345 + Math.min(1, (u - 0.42) / 0.16) * 0.085;
  if (v < northWallV) {
    const t = (northWallV - v) / (northWallV - 0.195);
    const bench = Math.floor(t * 4) * 0.1 + t * 0.6;
    return PLAT_Y + Math.min(1.0, bench) * 32.0;
  }
  if (u > 0.935 && v < 0.72) return PLAT_Y + Math.min(1.0, (u - 0.935) / 0.065) * 20.0;
  if (v > 0.725) {
    if (v < 0.765) {
      const dt = (v - 0.725) / 0.04;
      return PLAT_Y * (1 - dt) + 2.0 * dt;
    }
    if (v > 0.945) return 2.0 + ((v - 0.945) / 0.055) * 4.5;
    return 2.0;
  }
  return PLAT_Y;
}

// ── 2) 장면 ──
const box = $("view");
const phone = () => innerWidth <= 820;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = !phone(); // 휴대폰은 그림자 끔 (가볍게)
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
box.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8bb8e8);
scene.fog = new THREE.FogExp2(0x8bb8e8, 0.00055);
const cam = new THREE.PerspectiveCamera(45, 1, 1, 3500);
const ctl = new OrbitControls(cam, renderer.domElement);
ctl.maxPolarAngle = Math.PI / 2 - 0.05;
ctl.minDistance = 25;
ctl.maxDistance = 1100;
ctl.screenSpacePanning = false;

// 빛 (three.js 0.155 부터 빛 세기 단위가 바뀌어 원본 값에 π 를 곱함)
scene.add(new THREE.AmbientLight(0xffffff, 0.72 * Math.PI));
const sun = new THREE.DirectionalLight(0xfffbeb, 0.88 * Math.PI);
sun.position.set(160, 340, 220);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { near: 20, far: 1100, left: -360, right: 360, top: 360, bottom: -360 });
scene.add(sun);

const tex = (t) => ((t.colorSpace = THREE.SRGBColorSpace), (t.anisotropy = 8), t);
const aerial = tex(new THREE.TextureLoader().load("data/aerial.jpg", () => ($("loading").hidden = true)));

// 건물 외벽 무늬 (그림으로 만듦)
function canvasTex(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"));
  return tex(new THREE.CanvasTexture(c));
}
const shedWall = canvasTex(1024, 512, (x) => {
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, "#cbd5e1");
  g.addColorStop(0.7, "#94a3b8");
  g.addColorStop(1, "#64748b");
  x.fillStyle = g;
  x.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 1024; i += 12) {
    x.fillStyle = i % 24 === 0 ? "rgba(255,255,255,0.14)" : "rgba(15,23,42,0.12)";
    x.fillRect(i, 0, 4, 512);
  }
  x.fillStyle = "#1e293b";
  x.fillRect(20, 36, 984, 52);
  x.fillStyle = "#38bdf8";
  for (let i = 28; i < 996; i += 36) x.fillRect(i, 42, 28, 40);
  x.fillStyle = "#b91c1c";
  x.fillRect(0, 102, 1024, 22);
  x.fillStyle = "#475569";
  x.fillRect(0, 460, 1024, 52);
  const bw = (1024 - 60) / 6;
  for (let i = 0; i < 6; i++) {
    const bx = 40 + i * bw;
    x.fillStyle = "#475569";
    x.fillRect(bx, 174, bw - 20, 338);
    x.strokeStyle = "#334155";
    for (let sy = 182; sy < 512; sy += 10) {
      x.beginPath();
      x.moveTo(bx, sy);
      x.lineTo(bx + bw - 20, sy);
      x.stroke();
    }
    x.fillStyle = "#facc15";
    x.fillRect(bx - 8, 220, 6, 292);
  }
});
const adminWall = canvasTex(512, 256, (x) => {
  x.fillStyle = "#94a3b8";
  x.fillRect(0, 0, 512, 256);
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 6; c++) {
      x.fillStyle = "#1e3a8a";
      x.fillRect(18 + c * 81, 34 + r * 72, 64, 44);
    }
});
const aptWall = canvasTex(256, 512, (x) => {
  x.fillStyle = "#e2e8f0";
  x.fillRect(0, 0, 256, 512);
  for (let f = 0; f < 16; f++)
    for (let b = 0; b < 4; b++) {
      x.fillStyle = "#334155";
      x.fillRect(14 + b * 59, 16 + f * 30, 44, 18);
    }
});

// 땅 (사진 + 높낮이)
const gGeo = new THREE.PlaneGeometry(WORLD_W, WORLD_D, 96, 72);
gGeo.rotateX(-Math.PI / 2);
const pos = gGeo.attributes.position;
for (let i = 0; i < pos.count; i++) pos.setY(i, ground(pos.getX(i) / WORLD_W + 0.5, pos.getZ(i) / WORLD_D + 0.5));
gGeo.computeVertexNormals();
const gMesh = new THREE.Mesh(gGeo, new THREE.MeshStandardMaterial({ map: aerial, roughness: 0.9, metalness: 0.04 }));
gMesh.receiveShadow = true;
scene.add(gMesh);

// 건물: 지붕은 사진 그대로, 옆면은 무늬 · ROOFS 는 핀 높이를 정할 때 씀
const ROOFS = [];
function building({ u0, v0, u1, v1, baseY = PLAT_Y, height = 16, side = null, color = 0xcbd5e1, rotY = 0 }) {
  const p0 = uvToWorld(u0, v0), p1 = uvToWorld(u1, v1);
  const geo = new THREE.BoxGeometry(Math.abs(p1.x - p0.x), height, Math.abs(p1.z - p0.z));
  const uv = geo.attributes.uv; // +Y 면(꼭짓점 8~11) 에 사진의 그 부분을 붙임
  uv.setXY(8, u0, 1 - v0);
  uv.setXY(9, u1, 1 - v0);
  uv.setXY(10, u0, 1 - v1);
  uv.setXY(11, u1, 1 - v1);
  const roof = new THREE.MeshStandardMaterial({ map: aerial, roughness: 0.65, metalness: 0.08 });
  const wall = side ? new THREE.MeshStandardMaterial({ map: side, roughness: 0.55 }) : new THREE.MeshStandardMaterial({ color, roughness: 0.62 });
  const m = new THREE.Mesh(geo, [wall, wall, roof, wall, wall, wall]);
  m.position.set((p0.x + p1.x) / 2, baseY + height / 2, (p0.z + p1.z) / 2);
  m.rotation.y = rotY;
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
  if (baseY === PLAT_Y) ROOFS.push({ u0, v0, u1, v1, top: baseY + height });
  return m;
}
building({ u0: 0.094, v0: 0.362, u1: 0.2, v1: 0.53, height: 17.5, side: shedWall }); // 중정비고
building({ u0: 0.2, v0: 0.436, u1: 0.402, v1: 0.536, height: 18.0, side: shedWall }); // 주검수고
building({ u0: 0.2, v0: 0.354, u1: 0.39, v1: 0.436, height: 14.5, color: 0xb8c4d0 }); // 옥상녹화 구역
building({ u0: 0.436, v0: 0.344, u1: 0.573, v1: 0.415, height: 16.5, side: adminWall }); // 종합관리동
building({ u0: 0.573, v0: 0.376, u1: 0.634, v1: 0.438, height: 11.5, color: 0x94a3b8 });
building({ u0: 0.092, v0: 0.562, u1: 0.228, v1: 0.602, height: 10.5, color: 0x93c5fd });
building({ u0: 0.812, v0: 0.552, u1: 0.918, v1: 0.606, height: 9.2, color: 0x64748b }); // 옥외세척고
building({ u0: 0.105, v0: 0.628, u1: 0.165, v1: 0.658, height: 7.0 });
building({ u0: 0.184, v0: 0.644, u1: 0.256, v1: 0.684, height: 7.5 });
building({ u0: 0.258, v0: 0.634, u1: 0.348, v1: 0.682, height: 9.0, color: 0x94a3b8 });
building({ u0: 0.556, v0: 0.63, u1: 0.65, v1: 0.682, height: 8.8, color: 0x94a3b8, rotY: 0.08 }); // 모터카고
building({ u0: 0.63, v0: 0.456, u1: 0.662, v1: 0.48, height: 6.2, color: 0xe2e8f0 });
// 북측 아파트
[[0.215, 0.14, 0.275, 0.185, 34], [0.285, 0.095, 0.345, 0.145, 42], [0.348, 0.115, 0.398, 0.165, 38], [0.402, 0.045, 0.448, 0.095, 48], [0.445, 0.095, 0.492, 0.145, 44], [0.498, 0.045, 0.545, 0.095, 50], [0.542, 0.095, 0.588, 0.145, 44], [0.608, 0.04, 0.655, 0.09, 48], [0.665, 0.065, 0.715, 0.115, 46], [0.72, 0.04, 0.768, 0.09, 48], [0.772, 0.075, 0.822, 0.128, 42]].forEach(([u0, v0, u1, v1, h]) =>
  building({ u0, v0, u1, v1, baseY: 42.0, height: h, side: aptWall })
);
// 서측 인입 고가교 · 남측 옹벽
const gray = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 });
const a = uvToWorld(0, 0.579), b = uvToWorld(0.092, 0.579);
const deck = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(b.x - a.x), 2.4, 16), gray(0x94a3b8));
deck.position.set((a.x + b.x) / 2, PLAT_Y - 1, a.z);
scene.add(deck);
const sw = new THREE.Mesh(new THREE.BoxGeometry(545, 8, 1.4), gray(0x64748b));
sw.position.set(uvToWorld(0.51, 0.725).x, 6, uvToWorld(0.51, 0.725).z);
scene.add(sw);

// 전차선 문형 가선주 · 전차선
const poleMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.65, roughness: 0.35 });
[0.43, 0.51, 0.59, 0.67, 0.75, 0.83, 0.9].forEach((cu) => {
  const t = uvToWorld(cu, cu < 0.55 ? 0.445 : 0.46), s = uvToWorld(cu, 0.668);
  for (const p of [t, s]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.7, 9.5, 0.7), poleMat);
    m.position.set(p.x, PLAT_Y + 4.75, p.z);
    scene.add(m);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, Math.abs(s.z - t.z)), poleMat);
  beam.position.set(t.x, PLAT_Y + 9.2, (t.z + s.z) / 2);
  scene.add(beam);
});
const wireMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
for (let i = 0; i < 20; i++) {
  const s = uvToWorld(0.42, 0.468 + i * 0.0102), e = uvToWorld(0.915, 0.468 + i * 0.0102);
  const w = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(e.x - s.x), 0.08, 0.08), wireMat);
  w.position.set((s.x + e.x) / 2, PLAT_Y + 6.4, s.z);
  scene.add(w);
}

// 전동차 (6량 1편성) · 고속도로 차량
function train(u, v) {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.45, roughness: 0.35 });
  const red = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.4 });
  for (let c = 0; c < 6; c++) {
    const car = new THREE.Mesh(new THREE.BoxGeometry(9.6, 2.7, 2.5), body);
    car.position.set((c - 2.5) * 10.05, 1.65, 0);
    car.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(9.64, 0.48, 2.56), red);
    stripe.position.set((c - 2.5) * 10.05, 1.5, 0);
    g.add(car, stripe);
  }
  const p = uvToWorld(u, v);
  g.position.set(p.x, PLAT_Y + 0.25, p.z);
  scene.add(g);
  return g;
}
const parked = [0.475, 0.495, 0.516, 0.536].map((v) => train(0.865, v));
// 유치선 열차 중 한 편성(위에서 둘째)이 유치선에서 서쪽으로 나갔다가 다시 들어옴 (왕복 한 번 약 50초)
const shunt = { g: parked[1], v: 0.495, home: 0.865, far: 0.5, wait: 8000, run: 17000 };
function moveShunt(now) {
  const { wait, run } = shunt, cycle = 2 * (wait + run), t = now % cycle;
  const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2); // 천천히 출발 · 천천히 멈춤
  let k; // 0 = 유치선(집) · 1 = 서쪽 끝
  if (t < wait) k = 0;
  else if (t < wait + run) k = ease((t - wait) / run);
  else if (t < 2 * wait + run) k = 1;
  else k = 1 - ease((t - 2 * wait - run) / run);
  const p = uvToWorld(shunt.home + (shunt.far - shunt.home) * k, shunt.v);
  shunt.g.position.x = p.x;
  shunt.g.position.z = p.z;
}
const moving = train(0.16, 0.58);
const cars = [];
for (let i = 0; i < 10; i++) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.5, 2.1), new THREE.MeshStandardMaterial({ color: i % 3 === 0 ? 0xdc2626 : i % 2 === 0 ? 0xf8fafc : 0x334155 }));
  scene.add(m);
  cars.push({ m, phase: i * 0.1, dir: i % 2 === 0 ? 1 : -1 });
}

// ── 3) 위험지점 핀 ──
const pinsBox = $("pins");
let P = [];
fetch("data/hazards.json")
  .then((r) => r.json())
  .then((list) => {
    P = list
      .filter((h) => h.place?.pin)
      .map((h) => {
        const { u, v } = dmToUv(h.place.pin[0], h.place.pin[1]);
        const roof = ROOFS.find((r) => u >= r.u0 && u <= r.u1 && v >= r.v0 && v <= r.v1);
        const w = uvToWorld(u, v);
        const sv = SEV[h.severity] || SEV.mid;
        const done = h.status === "done", rej = h.status === "rejected";
        const el = document.createElement("button");
        el.type = "button";
        el.className = "hz";
        el.title = h.risk;
        el.innerHTML = `<span class="dot" style="background:${rej ? "#e5e7eb" : done ? "#fff" : sv.c};color:${rej ? "#6b7280" : done ? sv.c : "#fff"}">${done ? "✓" : rej ? "–" : "!"}</span><span class="stem"></span><span class="foot"></span>`;
        el.addEventListener("click", () => (location.href = `map.html?h=${h.no}`)); // 도면 지도 + 상세
        pinsBox.appendChild(el);
        return { el, p: new THREE.Vector3(w.x, (roof ? roof.top : ground(u, v)) + 0.3, w.z) };
      });
    // 등급 안내를 누르면 그 등급(또는 조치 완료) 목록을 도면 화면에서 엶
    $("legend").innerHTML =
      Object.entries(SEV).map(([k, s]) => `<a href="map.html?list=1&sev=${k}"><i style="background:${s.c}"></i>${s.t}</a>`).join("") +
      `<a href="map.html?list=1&filter=done"><i style="background:#fff"></i>조치 완료</a>`;
  });
// ?debug=1 : 도면 건물 외곽선을 사진 위에 빨간 선으로 겹쳐 그림 (기준점 맞출 때 확인용)
if (new URLSearchParams(location.search).has("debug"))
  fetch("data/site.json")
    .then((r) => r.json())
    .then((site) => {
      const mat = new THREE.LineBasicMaterial({ color: 0xff0000 });
      for (const b of site.buildings) {
        const v = b.pts.concat([b.pts[0]]).map(([x, y]) => {
          const { u, v } = dmToUv(x, y), w = uvToWorld(u, v);
          return new THREE.Vector3(w.x, PLAT_Y + 25, w.z);
        });
        scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(v), mat));
      }
    });

const tv = new THREE.Vector3();
function placePins() {
  const w = box.clientWidth, h = box.clientHeight, taken = [];
  for (const it of P) {
    tv.copy(it.p).project(cam);
    let x = (tv.x * 0.5 + 0.5) * w, y = (-tv.y * 0.5 + 0.5) * h;
    if (tv.z > 1 || x < -40 || x > w + 40 || y < -80 || y > h + 40) {
      it.el.style.visibility = "hidden";
      continue;
    }
    // 가까운 핀끼리 겹치면 제자리 둘레로 조금씩 비킴 (오른쪽 · 왼쪽 · 위 · 아래 …)
    const x0 = x, y0 = y;
    const ring = [[0, 0], [28, 0], [-28, 0], [0, -32], [0, 32], [28, -32], [-28, -32], [28, 32], [-28, 32], [56, 0], [-56, 0]];
    for (let i = 1; taken.some((t) => Math.abs(t[0] - x) < 26 && Math.abs(t[1] - y) < 30) && i < ring.length; i++) {
      x = x0 + ring[i][0];
      y = y0 + ring[i][1];
    }
    taken.push([x, y]);
    const ew = it.el.offsetWidth, eh = it.el.offsetHeight;
    it.el.style.visibility = "visible";
    it.el.style.transform = `translate(${Math.round(x - ew / 2)}px, ${Math.round(y - eh)}px)`;
  }
}

// ── 4) 시점 ──
// 휴대폰 세로 화면은 서쪽에서 동쪽을 바라봐 동서로 긴 기지를 세로로 크게
const C = uvToWorld(0.53, 0.53);
function preset(k) {
  const tall = cam.aspect < 0.8;
  const t = new THREE.Vector3(C.x, PLAT_Y, C.z);
  let p;
  if (k === "top") p = tall ? new THREE.Vector3(C.x - 1, 620, C.z) : new THREE.Vector3(C.x, 520, C.z + 1);
  else if (k === "shop") (t.set(-150, 18, -10), (p = new THREE.Vector3(-30, 90, 150)));
  else if (k === "yard") (t.set(150, 12, 20), (p = new THREE.Vector3(270, 95, 150)));
  else {
    // 기지(동서 약 600m · 남북 약 220m)가 화면에 다 들어오는 거리 (화면 비율·시야각으로 계산)
    const vf = (cam.fov * Math.PI) / 360, hf = Math.atan(Math.tan(vf) * cam.aspect);
    const [across, along] = tall ? [120, 310] : [310, 120]; // 화면 가로 · 세로 방향 반쪽 길이(m)
    const d = Math.max(across / Math.tan(hf), along / Math.tan(vf)) * 1.05;
    const dir = tall ? new THREE.Vector3(-0.42, 0.91, 0) : new THREE.Vector3(-0.05, 0.8, 0.6);
    p = t.clone().add(dir.normalize().multiplyScalar(d));
  }
  return { t, p };
}
let anim = null;
function fly(k, dur = 700) {
  const { t, p } = preset(k);
  if (!dur) {
    ctl.target.copy(t);
    cam.position.copy(p);
    ctl.update();
    return;
  }
  anim = { ft: ctl.target.clone(), fp: cam.position.clone(), tt: t, tp: p, t0: performance.now(), dur };
}
document.querySelectorAll(".cam").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll(".cam").forEach((x) => x.classList.toggle("on", x === b));
    fly(b.dataset.cam);
  })
);

// ── 5) 크기 · 그리기 ──
function size() {
  const w = box.clientWidth, h = box.clientHeight;
  renderer.setSize(w, h);
  cam.aspect = w / h;
  cam.updateProjectionMatrix();
}
new ResizeObserver(size).observe(box);
size();
fly("all", 0);
let tu = 0.08;
function frame(now = performance.now()) {
  if (anim) {
    const k = Math.min(1, (now - anim.t0) / anim.dur), e = 1 - Math.pow(1 - k, 3);
    ctl.target.lerpVectors(anim.ft, anim.tt, e);
    cam.position.lerpVectors(anim.fp, anim.tp, e);
    if (k >= 1) anim = null;
  }
  ctl.update();
  // 입출고 전동차 · 고속도로 차량 움직임
  moveShunt(now);
  tu = tu > 0.62 ? 0.05 : tu + 0.00045;
  const tp = uvToWorld(tu, 0.58);
  moving.position.x = tp.x;
  moving.position.z = tp.z;
  for (const c of cars) {
    c.phase = (c.phase + 0.0016) % 1;
    const cu = c.dir > 0 ? c.phase : 1 - c.phase;
    const p = uvToWorld(cu, 0.905 - Math.pow((cu - 0.52) / 0.52, 2) * 0.145 + (c.dir > 0 ? -0.012 : 0.012));
    c.m.position.set(p.x, 2.8, p.z);
  }
  renderer.render(scene, cam);
  placePins();
}
renderer.setAnimationLoop(frame);
window.__photo = { cam, ctl, renderer, scene, pins: () => P, dmToUv, fly, frame, shunt }; // 화면 검사용
