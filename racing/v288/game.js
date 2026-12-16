import * as THREE from 'three';
import { GLTFLoader } from './GLTFLoader.js?v=tab185';
import { DRACOLoader } from './DRACOLoader.js?v=tab185';
import { RGBELoader } from './RGBELoader.js?v=tab185';
import { mergeGeometries, toCreasedNormals } from './BufferGeometryUtils.js?v=tab185';
import { createOnline } from './online.js?v=tab102';

/* Standalone kart racer (name in racing/brand.json). Assets: Kenney engine sounds (CC0), Ferrari 458 model (CC-BY 4.0), karts generated in code. */
try{if(window.__bootMark)window.__bootMark('module')}catch(e){}
const BRAND = await Promise.race([fetch('racing/brand.json').then((r) => r.json()), new Promise((r) => setTimeout(() => r(null), 3000))]).then((b) => b || { name: 'Racing' }).catch(() => ({ name: 'Racing' }));
const $ = (s) => document.querySelector(s);
const Q = new URLSearchParams(location.search);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function lerpAngle(a, b, t) { let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return a + d * t; }
let seed = 1337; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

/* ---------- settings ---------- */
const SKEY = 'aq-racing';
/* ---- المطلوب (wanted) ---------------------------------------------------------------------------
   Every number the balance depends on lives here, so it can be tuned without touching the logic.
   mult[i] is the race payout multiplier at i stars. finePerStar is the coin cost to clear one star,
   so a full five-star clear is 5 x finePerStar. cleanToDrop is how many clean races shed one star. */
const WANTED = {
  max: 5,
  mult: [1, 1.05, 1.10, 1.15, 1.20, 1.25],
  upTakedown: 1,
  upWin: 1,
  cleanToDrop: 3,
  finePerStar: 400,
};
const wantedNow = () => Math.max(0, Math.min(WANTED.max, (S && S.wanted) | 0));
const wantedMult = () => WANTED.mult[wantedNow()] || 1;
const wantedFine = () => wantedNow() * WANTED.finePerStar;
function wantedPaint() {
  const el = document.getElementById('want'); if (!el) return;
  const n = wantedNow(), st = el.querySelectorAll('i');
  for (let i = 0; i < st.length; i++) st[i].classList.toggle('on', i < n);
  const x = document.getElementById('wantX'); if (x) x.textContent = '×' + wantedMult();
  el.classList.toggle('zero', n === 0);
}
function wantedUp(n, why) {
  const before = wantedNow();
  /* at the ceiling the raise is swallowed silently, so a player who is always at five cannot tell a
     takedown that landed from one that missed. The economy does not move here - only the answer. */
  if (before >= WANTED.max) { if (why && why !== 'win') { try { hitBanner('⭐ المطلوب في الحد الأقصى · ×' + wantedMult(), 'sh'); } catch (e) { } } return; }
  S.wanted = Math.min(WANTED.max, before + (n || 1)); S.cleanRun = 0; saveS(); wantedPaint();
  if (S.wanted > before) { try { hitBanner('⭐ المطلوب ' + arN(S.wanted) + ' · المكافأة ×' + wantedMult() + (why === 'win' ? ' · فوز' : ''), 'sh'); } catch (e) { } try { sfx('lap'); } catch (e) { } }
}
function wantedClean() {   /* one finished race with no takedowns: a few of those shed a star */
  S.cleanRun = (S.cleanRun | 0) + 1;
  if (S.cleanRun >= WANTED.cleanToDrop && wantedNow() > 0) { S.wanted = wantedNow() - 1; S.cleanRun = 0; }
  else if (wantedNow() === 0) S.cleanRun = 0;
  saveS(); wantedPaint();
}
/* capture lever: lets a harness drive the level the same way a takedown does */
if (typeof window !== 'undefined') window.__want = { up: (n) => wantedUp(n || 1, 'takedown'), now: wantedNow, paint: wantedPaint, mult: wantedMult };
function wantedPay() {   /* the coin sink: clear the level outright */
  const f = wantedFine(); if (f <= 0) return false;
  if (stCoins() < f) return false;
  stCoinsSet(stCoins() - f); S.wanted = 0; S.cleanRun = 0; saveS(); wantedPaint(); return true;
}
const S = Object.assign({ env: 'forest', veh: 'kart', car: 0, diff: 1, quality: 'auto', fpscap: 'auto', laps: 3, best: 0, autogas: false, wanted: 0, cleanRun: 0 }, JSON.parse(localStorage.getItem(SKEY) || '{}'));
const saveS = () => localStorage.setItem(SKEY, JSON.stringify(S));
if (Q.get('q')) S.quality = Q.get('q');
const QLEVELS = ['low', 'med', 'high'];
let qLevel = S.quality === 'auto' ? (matchMedia('(pointer:coarse)').matches ? 1 : 2) : Math.max(0, QLEVELS.indexOf(S.quality));
/* prc is the pixel-ratio cap on a touch screen. It used to be pinned to full device pixels for
   every tier, so on a 2x tablet all three tiers rendered at exactly the same resolution and the
   setting changed almost nothing: low was as heavy as high. Now low renders a tablet at one
   device pixel per CSS pixel, medium at 1.6, and high keeps the full panel. */
const QSET = [
  { pr: 1,   prc: 1.0, shadow: 0,    grid: 90,  trees: 200, aa: false, fx: 0 },
  { pr: 1.5, prc: 1.6, shadow: 1024, grid: 160, trees: 520, aa: true,  fx: 1 },
  { pr: 2,   prc: 3.0, shadow: 2048, grid: 200, trees: 800, aa: true,  fx: 1 },
];
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
let FXON = true;   /* the heavy additive sprites: tyre smoke, dust, sparks, nitro. The lowest tier turns them off. */

/* ---------- renderer / scene ---------- */
let canvas = $('#gl');
let renderer;
/* A phone refuses a GPU context now and then: memory pressure from other tabs, a wedged GPU
   process, or a page that woke up in the background. One refusal used to end the whole boot on
   a stuck loading screen with nothing on it to explain why. A fresh canvas with plainer options
   usually comes up, so walk a ladder of them before giving up, and record what happened. */
function makeRenderer() {
  const opts = [
    { antialias: QSET[qLevel].aa, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!Q.get('shot') },
    { antialias: false, alpha: false, powerPreference: 'default', depth: true, stencil: false },
    { antialias: false, alpha: false, powerPreference: 'default', depth: true, stencil: false, desynchronized: false }
  ];
  let last = null;
  for (let i = 0; i < opts.length; i++) {
    /* a canvas that refused a context stays spent for the life of the page, so every retry gets a new node */
    if (i > 0) {
      const old = document.getElementById('gl');
      const n = document.createElement('canvas'); n.id = 'gl';
      if (old && old.parentNode) old.parentNode.replaceChild(n, old); else document.body.insertBefore(n, document.body.firstChild);
      canvas = n;
    }
    try {
      const r = new THREE.WebGLRenderer(Object.assign({ canvas }, opts[i]));
      window.__glInfo = { ok: true, attempt: i + 1 };
      return r;
    } catch (e) {
      last = e;
      window.__glInfo = { ok: false, attempt: i + 1, err: String((e && e.message) || e).slice(0, 120) };
    }
  }
  throw last || new Error('no webgl context');
}
try { renderer = makeRenderer(); }
catch (e) {
  /* one pause and a clean canvas, in case the GPU process was only busy */
  await new Promise((r) => setTimeout(r, 1500));
  try { renderer = makeRenderer(); }
  catch (e2) {
    window.__glFail = 1;
    if (window.__bootFail) window.__bootFail('المتصفح مش قادر يشغّل الرسم 3D دلوقتي. اقفل التابات التانية في المتصفح واقفل التطبيقات اللي في الخلفية وجرّب تاني. لو فضلت، افتح اللعبة من سفاري أو كروم من اللينك: ' + location.origin + '/basra-game/racing.html');
    throw e2;
  }
}
let glPaused = false, glFirstFrame = false, glStatus = null;
renderer.domElement.addEventListener('webglcontextlost', (ev) => {
  ev.preventDefault();
  window.__ctxLost = (window.__ctxLost || 0) + 1;
  glPaused = true; glFirstFrame = false;
  if (!glStatus) { glStatus = document.createElement('div'); glStatus.id = 'glRecovery'; glStatus.setAttribute('role','status'); document.body.appendChild(glStatus); }
  glStatus.textContent = 'بنرجّع الصورة'; glStatus.hidden = false;
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  glPaused = false; glFirstFrame = true;
});
try { if (window.__bootMark) window.__bootMark('renderer'); } catch (e) {}
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(66, 1, 0.5, 2600);
const HORIZ_FRAC = 0.56;   // where the true horizon sits, as a fraction of screen height from the top: his photo owns everything above it
let HORIZ_FAR = 0.16;   // far camera: horizon higher up the frame so his landmarks read at a distance and his plate is drawn smaller
window.__hfFar = (v) => { HORIZ_FAR = v; };
/* ---------- screen-space backdrop (arcade style): his photo fills the view behind the world ---------- */
const bgScene = new THREE.Scene(); const bgCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 10); bgCam.position.z = 1;
const bgMat = new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false, transparent: true, toneMapped: false });
const bgQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat); bgScene.add(bgQuad);
let BG = null, BGSEQ = 0, bgTex = null;
const bgState = { ready: false, pan: 0, lift: 0 }; window.__bg = bgState; window.__bgDraw = () => { renderer.autoClear = true; renderer.render(bgScene, bgCam); return renderer.info.render.calls; }; window.__bgInfo = () => ({ ready: bgState.ready, sx: bgQuad.scale.x, sy: bgQuad.scale.y, py: bgQuad.position.y, px: bgQuad.position.x, map: !!bgMat.map, vis: bgMat.visible, op: bgMat.opacity, img: bgMat.map && bgMat.map.image ? [bgMat.map.image.width, bgMat.map.image.height] : null, asp: camera.aspect, fov: camera.fov, hor: bgState.horY });
function nearTint(img) { // carry his photo's own ground colour down over the near field
  const el = document.getElementById('nearTint'); if (!el) return;
  try {
    const c = document.createElement('canvas'); c.width = 48; c.height = 48;
    const g = c.getContext('2d');
    g.drawImage(img, 0, img.height * 0.88, img.width, img.height * 0.12, 0, 0, 48, 48);
    const d = g.getImageData(0, 0, 48, 48).data; let r = 0, gg = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
    r = Math.round(r / n); gg = Math.round(gg / n); b = Math.round(b / n);
    el.style.setProperty('--nf-c', 'rgba(' + r + ',' + gg + ',' + b + ',.26)');
    el.style.setProperty('--nf-top', (HORIZ_FRAC * 100).toFixed(1) + '%');
    el.dataset.ready = '1';
  } catch (e) { el.dataset.ready = ''; }
}
const PLATE_SKY = { egypt: 0x914b3c, saudi: 0x906149, uae: 0x8b584b, qatar: 0x925950, kuwait: 0x8e584c, palestine: 0x925946, morocco: 0x904d46, jordan: 0x8e5142, lebanon: 0xad6657 };
function placeBackdrop() { // lazy: photo becomes the whole background, never blocks Start
  const file = ENV.bgPhoto, seq = ++BGSEQ;
  if (!file) { bgState.ready = false; bgMat.map = null; bgMat.visible = false; return; }
  { // flat sky in the plate's own average colour, so no frame can ever catch a band with no picture
    const c = document.createElement('canvas'); c.width = 1280; c.height = 801; const g = c.getContext('2d');
    g.fillStyle = '#' + (PLATE_SKY[S.env] || 0x8e584c).toString(16).padStart(6, '0'); g.fillRect(0, 0, 1280, 801);
    const ft = new THREE.CanvasTexture(c); ft.colorSpace = THREE.SRGBColorSpace;
    if (bgTex) bgTex.dispose();
    bgTex = ft; bgMat.map = ft; bgMat.needsUpdate = true; bgMat.visible = true; bgState.ready = true;
  }
  new THREE.TextureLoader().load('racing/env/' + file, (tex) => {
    if (seq !== BGSEQ || ENV.bgPhoto !== file) { tex.dispose(); return; }
    tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.ClampToEdgeWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true; tex.anisotropy = MAXANI;
    // the plate is drawn a little larger than the screen, so on a dpr-2 tablet it is upscaled: give its edges back
    const sharp = sharpenPlate(tex.image);
    if (sharp) { tex.image = sharp; tex.needsUpdate = true; }
    bgTex = tex; bgMat.map = tex; bgMat.needsUpdate = true; bgMat.visible = true; bgState.ready = true;
    if (tex.image) nearTint(tex.image);
    scene.background = null;   // the photo is the background now: drop the HDR sky that would paint over it
  }, undefined, (e) => console.warn('bgphoto', e));
}
function sharpenPlate(img) { // unsharp mask on the photo before it becomes a texture; returns a canvas or null
  if (!img || !img.width || !img.height) return null;
  const w = img.width, h = img.height; const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return null;
  g.drawImage(img, 0, 0);
  const src = g.getImageData(0, 0, w, h); const d = src.data; const out = g.createImageData(w, h); const o = out.data;
  const amt = 0.32, row = w * 4;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * row) + (x * 4);
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) { o[i] = d[i]; o[i + 1] = d[i + 1]; o[i + 2] = d[i + 2]; o[i + 3] = d[i + 3]; continue; }
    const l = i - 4, r = i + 4, u = i - row, dn = i + row;
    for (let k = 0; k < 3; k++) {
      const blur = (d[l + k] + d[r + k] + d[u + k] + d[dn + k]) * 0.25;
      const v = d[i + k] + (d[i + k] - blur) * amt;
      o[i + k] = v < 0 ? 0 : (v > 255 ? 255 : v);
    }
    o[i + 3] = d[i + 3];
  }
  g.putImageData(out, 0, 0);
  return c;
}
const _bgV = new THREE.Vector3();
function drawBackdrop(dt) { // place the photo so its horizon row sits on the game's horizon, pan with heading
  if (!bgState.ready || !bgMat.map) return;
  const img = bgMat.map.image; if (!img) return;
  const cam = camera;
  // horizon screen y: project a far ground-level point ahead of the camera
  const fwd = new THREE.Vector3(Math.sin(camYaw), 0, Math.cos(camYaw));
  const far = _bgV.set(cam.position.x + fwd.x * 20000, player ? player.y : 0, cam.position.z + fwd.z * 20000).project(cam);
  const horY = far.y;                                   // NDC (-1..1)
  const ar = img.width / img.height;
  const horizonRow = ENV.bgHorizon || 0.5;              // photo horizon as a fraction from the top
  // screen height (NDC) that the full photo must have so its horizon row lands on horY,
  // given we anchor the photo's horizon at the game horizon: use the vertical fov to keep scale physical
  const vFov = cam.fov * Math.PI / 180;
  const photoAng = (ENV.bgFov || 50) * Math.PI / 180;    // angular width the photo represents
  const ndcPerRadY = 1 / (vFov / 2), ndcPerRadX = 1 / (Math.tan(vFov / 2) * cam.aspect);
  let wNdc = Math.max(2.2, photoAng * ndcPerRadX * (ENV.bgZoom || 1.35));   // floor is 2 plus the pan clamp either side, so his plate is drawn as small as it can be without an edge
  let hNdc = wNdc * cam.aspect / ar;   // photo keeps its true aspect in NDC
  // never leave a band without picture: grow the photo until it covers the frame top and bottom whatever its aspect is
  const hMin = (1 - horY) / Math.max(0.05, horizonRow);   // cover the frame top only: the ground already fills everything below the horizon
  if (hNdc < hMin) { const k = hMin / hNdc; hNdc = hMin; wNdc *= k; }
  // vertical: photo horizon (fraction from top) must land at horY
  const centreY = horY + hNdc * (horizonRow - 0.5);   // photo horizon row lands exactly on the game horizon
  if (bgState.yaw0 === undefined) bgState.yaw0 = camYaw;   // photo centre = the heading at first draw
  const pan = Math.max(-0.10, Math.min(0.10, -(camYaw - bgState.yaw0) * ndcPerRadX)); // slide with heading, clamped so no edge shows
  bgQuad.scale.set(wNdc / 2, hNdc / 2, 1);
  bgQuad.position.set(pan, centreY + (bgState.lift || 0) + (ENV.bgLift || 0), 0);
  bgQuad.material.opacity = 1; bgState.horY = horY;
}
const FOG = new THREE.Color(0xf0b58a);
scene.fog = new THREE.Fog(FOG, 140, 1150);
scene.background = FOG;
let MAXANI = 4;
/* reading one extension capability is not worth the whole game: fall back, never fail the boot here */
try { MAXANI = renderer.capabilities.getMaxAnisotropy(); } catch (e) { MAXANI = 0; window.__err = window.__err || ('ani: ' + String(e)); }
try { if (window.__bootMark) window.__bootMark('capabilities'); } catch (e) {}

/* ===== LAPTOP GRAPHICS TIER: pixel ratio (this block + autoRes below are the change) =====
   A fine pointer now renders at the tier's pixel ratio even when the screen reports
   devicePixelRatio 1, instead of being pinned to the CSS size. On a dpr-2 screen the
   result is unchanged. autoRes trades this scale down when frames get tight and back
   up when they recover, so the tier never sinks and stays sunk. */
function applyQuality() {
  const q = QSET[qLevel];
  const coarse = matchMedia('(pointer:coarse)').matches;
  const dpr = devicePixelRatio || 1;
  const want = (coarse ? Math.min(dpr, q.prc) : Math.max(dpr, q.pr)) * Math.max(0.8, window.__prScale || 1);
  renderer.setPixelRatio(Math.min(want, coarse ? 3 : 2.5));
  const sh = window.__shadowOff ? 0 : q.shadow;
  renderer.shadowMap.enabled = sh > 0;
  if (sun) {
    sun.castShadow = sh > 0;
    if (sh && sun.shadow.mapSize.x !== sh) { sun.shadow.mapSize.set(sh, sh); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  }
  FXON = !!q.fx && !window.__fxOff;
  for (const P of [smoke, dustFx, sparkFx, nitroFx]) if (P && P.pts) P.pts.visible = FXON;
  resize();
}
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  sizeFx();
}

/* lights */
const hemi = new THREE.HemisphereLight(0xbcd2ff, 0x8a6a40, 0.75); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffc690, 2.6);
const SUNDIR = new THREE.Vector3(-0.55, 0.38, -0.75).normalize();
sun.shadow.camera.left = -60; sun.shadow.camera.right = 60; sun.shadow.camera.top = 60; sun.shadow.camera.bottom = -60;
sun.shadow.camera.near = 10; sun.shadow.camera.far = 260; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.4;
scene.add(sun); scene.add(sun.target);

/* sky dome (canvas texture) */
function makeSky() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#1d2f6b'); gr.addColorStop(0.28, '#4d5fa8'); gr.addColorStop(0.42, '#c58aa8');
  gr.addColorStop(0.49, '#ffb27a'); gr.addColorStop(0.5, '#f0b58a'); gr.addColorStop(1, '#f0b58a');
  g.fillStyle = gr; g.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 70; i++) {
    const x = rnd() * 1024, y = 90 + rnd() * 140, w = 60 + rnd() * 170, h = 8 + rnd() * 22;
    const rg = g.createRadialGradient(x, y, 0, x, y, w);
    const warm = y > 170; rg.addColorStop(0, warm ? 'rgba(255,214,170,.32)' : 'rgba(255,236,226,.26)'); rg.addColorStop(1, 'rgba(255,214,170,0)');
    g.save(); g.translate(x, y); g.scale(1, h / w); g.translate(-x, -y); g.fillStyle = rg; g.beginPath(); g.arc(x, y, w, 0, 7); g.fill(); g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping;
  const m = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false, depthWrite: false }));
  m.renderOrder = -10; m.frustumCulled = false; return m;
}
const sky = makeSky(); scene.add(sky);
function glowTex(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, inner); r.addColorStop(0.35, outer); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function flameTex() {   /* a jet fades from white-hot at the nozzle to nothing at the tip, so it never reads as a hard triangle */
  const c = document.createElement('canvas'); c.width = 8; c.height = 128; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, 'rgba(255,246,220,1)'); gr.addColorStop(0.40, 'rgba(255,152,42,.96)'); gr.addColorStop(0.80, 'rgba(255,78,12,.82)'); gr.addColorStop(1, 'rgba(255,40,0,.18)');
  g.fillStyle = gr; g.fillRect(0, 0, 8, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const FLAME_TEX = flameTex();
const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,250,230,1)', 'rgba(255,190,110,.45)'), blending: THREE.AdditiveBlending, fog: false, depthWrite: false, transparent: true }));
sunSprite.scale.setScalar(520); sunSprite.renderOrder = -9; scene.add(sunSprite);
/* environment reflections from the sky */
{
  const pm = new THREE.PMREMGenerator(renderer); const es = new THREE.Scene(); es.add(makeSky());
  const sp = sunSprite.clone(); sp.position.copy(SUNDIR).multiplyScalar(1500); es.add(sp);
  scene.environment = pm.fromScene(es, 0.04).texture; pm.dispose();
}

/* ---------- track ---------- */
let ROAD = 8, CURB = 9.3, GRAV = 12.4, BARR = 12.8, WALL = 11.6; // the level's width scales these before the road is built
// three layouts: the level picks the curvature profile, the country picks the mirror, so every
// country has three roads that differ in shape and not only in how fast the AI drives
const CP_HARD = [[0, 0, 0], [260, 0, 2], [430, -70, 7], [520, -210, 12], [470, -370, 14], [330, -430, 10], [190, -350, 5], [70, -430, 2], [-90, -500, 6], [-260, -430, 10], [-320, -270, 8], [-210, -150, 3], [-270, -40, 0], [-150, 50, 0]];
const CP_EASY = [[0, 0, 0], [420, 0, 2], [700, -120, 6], [760, -360, 9], [600, -520, 11], [340, -540, 8], [120, -460, 5], [-40, -320, 3], [-240, -380, 6], [-460, -460, 9], [-620, -320, 8], [-600, -120, 5], [-420, -20, 2], [-200, 20, 0]];
const CP_VHARD = [[0, 0, 0], [200, 0, 1], [300, -70, 3], [240, -160, 5], [110, -150, 6], [60, -250, 8], [190, -300, 9], [150, -400, 10], [20, -380, 8], [-60, -470, 9], [-200, -430, 10], [-230, -320, 8], [-140, -250, 5], [-190, -140, 2]];
const _cpCurve = (pts) => new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[2], p[1])), true, 'centripetal');
const LEN_CAP = _cpCurve(CP_HARD).getLength() * 1.15;   // a longer road means more crowd instances, so cap it
/* ---- roads per country: every country drives its own three layouts instead of the same three shared ones ----
   A layout is a closed loop starting at the grid (0,0) heading +x: radius R0 around a centre, shaped by harmonics (m, a)
   so the loop can never cross itself, stretched by sx / sz, and lifted by `hill` over its far side. Fewer, softer
   harmonics read as long river sweeps, more of them as a twisting town road. */
function mkLoop(R0, sx, sz, harm, hill, n) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const f = i / n * Math.PI * 2; let k = 1; for (const [m, a, ph] of harm) k += a * Math.cos(m * f + (ph || 0));
    const r = R0 * k;
    pts.push([Math.round(r * Math.sin(f) * sx), Math.round((r * Math.cos(f) - R0) * sz), +(hill * (0.5 - 0.5 * Math.cos(f))).toFixed(1)]);
  }
  return pts;
}
const ROADS = {
  /* Egypt: [0] the Nile corniche, long wide sweeps along the river; [1] the pyramids road, one long out-and-back that climbs the plateau; [2] downtown Cairo, a compact twisting town circuit */
  egypt: [
    mkLoop(320, 1.7, 1.0, [[2, 0.10], [3, 0.05]], 4, 44),
    mkLoop(300, 1.9, 0.8, [[2, 0.10], [4, 0.04], [5, 0.025]], 14, 52),
    mkLoop(320, 1.15, 1.0, [[8, 0.0966, Math.PI], [6, 0.0516], [7, 0.0698]], 5, 140),
  ],
  saudi: [
    mkLoop(300, 1.5, 0.9, [[2, 0.0855, Math.PI], [3, 0.0921]], 4, 48),
    mkLoop(330, 1.5, 0.8, [[2, 0.099], [5, 0.0529, Math.PI], [6, 0.0597]], 12, 96),
    mkLoop(320, 1.0, 1.0, [[6, 0.1259], [8, 0.1098, Math.PI], [4, 0.0432]], 5, 128),
  ],
  uae: [
    mkLoop(340, 1.5, 0.8, [[2, 0.0776, Math.PI], [3, 0.0715, Math.PI]], 3, 48),
    mkLoop(330, 1.5, 0.8, [[5, 0.023, Math.PI], [2, 0.1258], [6, 0.0625]], 14, 96),
    mkLoop(300, 1.3, 0.8, [[4, 0.1653], [8, 0.0986, Math.PI], [6, 0.102]], 6, 128),
  ],
  qatar: [
    mkLoop(340, 1.15, 1.0, [[4, 0.0368, Math.PI], [3, 0.1126, Math.PI]], 5, 64),
    mkLoop(290, 1.7, 0.8, [[5, 0.0551, Math.PI], [3, 0.1007, Math.PI], [6, 0.0611]], 10, 96),
    mkLoop(320, 1.3, 0.9, [[6, 0.0364, Math.PI], [4, 0.1477, Math.PI], [9, 0.0727]], 4, 144),
  ],
  kuwait: [
    mkLoop(340, 1.5, 0.9, [[4, 0.031], [2, 0.0876]], 4, 64),
    mkLoop(290, 1.7, 0.8, [[4, 0.0624, Math.PI], [6, 0.0445], [3, 0.042, Math.PI]], 16, 96),
    mkLoop(320, 1.15, 0.9, [[9, 0.066], [4, 0.103], [7, 0.1133, Math.PI]], 7, 144),
  ],
  jordan: [
    mkLoop(320, 1.3, 1.0, [[3, 0.096, Math.PI], [2, 0.108, Math.PI]], 6, 48),
    mkLoop(330, 1.5, 0.8, [[5, 0.0579], [6, 0.0553], [2, 0.107]], 12, 96),
    mkLoop(320, 1.0, 1.0, [[6, 0.1261, Math.PI], [7, 0.0328, Math.PI], [8, 0.1146]], 5, 128),
  ],
  morocco: [
    mkLoop(340, 1.3, 0.8, [[3, 0.0946, Math.PI], [2, 0.0554, Math.PI]], 3, 48),
    mkLoop(310, 1.7, 0.8, [[2, 0.118], [6, 0.0504, Math.PI], [3, 0.1272]], 11, 96),
    mkLoop(320, 1.3, 0.8, [[7, 0.119, Math.PI], [5, 0.0521, Math.PI], [8, 0.052]], 6, 128),
  ],
  palestine: [
    mkLoop(340, 1.5, 0.8, [[2, 0.1136, Math.PI], [4, 0.0343, Math.PI]], 5, 64),
    mkLoop(310, 1.5, 0.8, [[6, 0.0635], [4, 0.0373, Math.PI], [5, 0.0532, Math.PI]], 15, 96),
    mkLoop(320, 1.0, 1.0, [[6, 0.0365], [9, 0.0453], [7, 0.1069, Math.PI]], 4, 144),
  ],
  lebanon: [
    mkLoop(300, 1.5, 0.8, [[3, 0.0857, Math.PI], [2, 0.0981, Math.PI]], 4, 48),
    mkLoop(290, 1.7, 0.8, [[6, 0.0556], [2, 0.0494, Math.PI], [4, 0.033, Math.PI]], 13, 96),
    mkLoop(340, 1.0, 0.9, [[7, 0.0877], [9, 0.0688, Math.PI], [6, 0.0553]], 6, 144),
  ],
};
const MAXN = 1500;                                       // the cap's longest layout plus headroom, so the buffers never resize
/* One table owns every level, so a level is a set of numbers and not a mood.
   skill  = the share of the corner limit the rivals actually use. It multiplies the same corner ceiling the player is
            held to, so below 1 the field is slower than him in the corners and above 1 it is faster; on a straight every
            car is capped at MAXV either way, which is why skill alone used to change nothing.
   rubber = [how much faster a rival behind the player may get, how much slower one ahead may get]. The old band went to
            1.15 on every level, which quietly erased the skill gap and made easy feel like hard.
   defend = how hard a rival moves onto the player's line when he is close behind.
   slip   = chance per second that a rival lifts off and makes a mistake.
   width  = road width multiplier (ROAD and the shoulder scale with it). */
const DIFF = [
  { skill: [1.00, 1.00], nitro: 1, defend: 0.5,  slip: 0.02, rubber: [1.15, 0.55], defend: 0.0,  slip: 0.09,  width: 1.12, laps: 2, rivals: 4, desc: 'منافسون أبطأ منك · طريق أوسع · لفّتان' },
  { skill: [1.00, 1.00], nitro: 1, defend: 0.8,  slip: 0.01, rubber: [1.08, 0.78], defend: 0.75, slip: 0.012, width: 1.00, laps: 3, rivals: 5, desc: 'منافسون بسرعتك · يدافعون عن مكانهم · ٣ لفّات' },
  { skill: [1.00, 1.00], cap: 1.00, nitro: 1, items: 3, defend: 1.0, slip: 0.0, rubber: [1.08, 0.72], defend: 1.0,  slip: 0.0,   width: 0.94, laps: 4, rivals: 5, desc: 'أسرع منك في المنعطفات · طريق أضيق · ٤ لفّات' },
];
const DIF = () => DIFF[S.diff | 0] || DIFF[1];
let CP = [], curve = null, LEN = 0, NN = 0, SP = 0;
const px = new Float32Array(MAXN), pz = new Float32Array(MAXN), py = new Float32Array(MAXN), tx = new Float32Array(MAXN), tz = new Float32Array(MAXN), cv = new Float32Array(MAXN);
// the whole road is a function of the layout descriptor, so a level switch rebuilds it in place
function makeTrackData() {
  { const w = DIF().width; ROAD = 8 * w; CURB = 9.3 * w; GRAV = 12.4 * w; BARR = 12.8 * w; WALL = 11.6 * w; }
  const R = ROADS[S.env];
  CP = (R ? R[S.diff | 0] : (S.diff === 0 ? CP_EASY : S.diff === 2 ? CP_VHARD : CP_HARD)).map((p) => p.slice());
  if (!R && ((S.env || '').length + (S.diff || 0)) % 2) CP = CP.map((p) => [-p[0], p[1], p[2]]);
  curve = _cpCurve(CP); LEN = curve.getLength();
  if (LEN > LEN_CAP) {
    let cx = 0, cz = 0; for (const p of CP) { cx += p[0]; cz += p[1]; } cx /= CP.length; cz /= CP.length;
    const k = LEN_CAP / LEN; CP = CP.map((p) => [cx + (p[0] - cx) * k, cz + (p[1] - cz) * k, p[2]]);
    curve = _cpCurve(CP); LEN = curve.getLength();
  }
  const N = Math.round(LEN / 2.2);
  const P = curve.getSpacedPoints(N); P.pop();
  NN = P.length; SP = LEN / NN;
  for (let i = 0; i < NN; i++) {
    px[i] = P[i].x; py[i] = P[i].y; pz[i] = P[i].z;
  }
  for (let i = 0; i < NN; i++) {
    const a = (i + NN - 1) % NN, b = (i + 1) % NN; let dx = px[b] - px[a], dz = pz[b] - pz[a]; const l = Math.hypot(dx, dz); tx[i] = dx / l; tz[i] = dz / l;
  }
  for (let i = 0; i < NN; i++) {
    const a = (i + NN - 3) % NN, b = (i + 3) % NN; let d = Math.atan2(tx[b], tz[b]) - Math.atan2(tx[a], tz[a]); d = Math.atan2(Math.sin(d), Math.cos(d)); cv[i] = Math.abs(d) / (6 * SP);
  }
}
makeTrackData();
const nz = (x, z) => { // smooth value noise
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi; const h = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return lerp(lerp(h(xi, zi), h(xi + 1, zi), u), lerp(h(xi, zi + 1), h(xi + 1, zi + 1), u), v);
};
const fbm = (x, z) => nz(x, z) * 0.55 + nz(x * 2.1, z * 2.1) * 0.28 + nz(x * 4.3, z * 4.3) * 0.17;
function nearest(x, z, hint) {
  let best = -1, bd = 1e12;
  if (hint >= 0) { for (let k = -26; k <= 26; k++) { const i = (hint + k + NN) % NN; const d = (px[i] - x) ** 2 + (pz[i] - z) ** 2; if (d < bd) { bd = d; best = i; } } if (bd < 22 * 22) return [best, Math.sqrt(bd)]; }
  for (let i = 0; i < NN; i++) { const d = (px[i] - x) ** 2 + (pz[i] - z) ** 2; if (d < bd) { bd = d; best = i; } }
  return [best, Math.sqrt(bd)];
}
function groundH(x, z, i, dist) {
  const far = fbm(x / 230 + 7, z / 230 + 3);
  const amp = (7 + 46 * sstep(90, 620, dist)) * (ENV.amp || 1);
  const hills = (far - 0.45) * amp * 1.8;
  let h = lerp(py[i] - 1.1, Math.max(hills, py[i] - 1.1 - 4 * 0) + 0, sstep(14, 90, dist));
  if (ENV.sea) h -= sstep(0.46, 0.6, fbm(x / 150 + 20, z / 150 - 11)) * sstep(45, 100, dist) * 26;
  return h;
}
function trackFrame(i) { return { x: px[i], z: pz[i], tx: tx[i], tz: tz[i], rx: tz[i], rz: -tx[i], y: py[i] }; }

/* textures */
function canvasTex(w, h, draw, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAXANI; t.wrapS = t.wrapT = THREE.RepeatWrapping; if (rep) t.repeat.set(rep[0], rep[1]); return t;
}
function speckle(g, w, h, n, cols, s) { for (let i = 0; i < n; i++) { g.fillStyle = cols[(rnd() * cols.length) | 0]; const r = rnd() * s + 0.5; g.fillRect(rnd() * w, rnd() * h, r, r); } }
let roadTex = canvasTex(256, 512, (g, w, h) => {
  g.fillStyle = '#4a4a52'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 9000, ['#3a3a42', '#5a5a62', '#44444c', '#6a6a72'], 2);
  for (const x of [0.3, 0.7]) { const gr = g.createLinearGradient((x - 0.07) * w, 0, (x + 0.07) * w, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(10,10,14,.28)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect((x - 0.07) * w, 0, 0.14 * w, h); }
  g.fillStyle = '#e8e8e0'; g.fillRect(0.035 * w, 0, 5, h); g.fillRect(0.965 * w - 5, 0, 5, h);
  g.fillStyle = '#f2d34a'; for (let y = 0; y < h; y += 128) g.fillRect(w / 2 - 3, y, 6, 64);
});
const curbTex = canvasTex(32, 64, (g) => { g.fillStyle = '#d82b25'; g.fillRect(0, 0, 32, 32); g.fillStyle = '#f4f1ea'; g.fillRect(0, 32, 32, 32); });
let gravTex = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#b89868'; g.fillRect(0, 0, w, h); speckle(g, w, h, 2500, ['#a58652', '#c9ab7c', '#8f7444', '#d8c096'], 2); });
let grassTex = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); speckle(g, w, h, 6000, ['#e8e8e8', '#d0d0d0', '#f6f6f6', '#c0c0c0'], 3); });
grassTex.repeat.set(200, 200);

let terrain, trackGroup = new THREE.Group(); scene.add(trackGroup);
function ribbon(a, b, yo, rep, mat, rcv) {
  const pos = [], uv = [], idx = [], nor = [];
  for (let i = 0; i <= NN; i++) {
    const k = i % NN; const rx = tz[k], rz = -tx[k];
    for (const [o, u] of [[a, 0], [b, 1]]) { pos.push(px[k] + rx * o, py[k] + yo, pz[k] + rz * o); uv.push(u, (i / NN) * rep); nor.push(0, 1, 0); }
    if (i < NN) { const j = i * 2; idx.push(j, j + 2, j + 1, j + 1, j + 2, j + 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  const m = new THREE.Mesh(g, mat); m.receiveShadow = !!rcv; m.frustumCulled = false; return m;
}
const PROPS = {
  egypt:     { hue: [0.19, 0.26], sat: [0.42, 0.62], lit: [0.62, 0.92], tents: 0xded3b8 },
  saudi:     { hue: [0.22, 0.30], sat: [0.34, 0.54], lit: [0.52, 0.80], tents: 0xcbb894 },
  uae:       { hue: [0.24, 0.31], sat: [0.40, 0.60], lit: [0.58, 0.88], tents: 0xd8c8a6 },
  qatar:     { hue: [0.20, 0.28], sat: [0.30, 0.50], lit: [0.55, 0.82], tents: 0xc9b898 },
  kuwait:    { hue: [0.21, 0.29], sat: [0.32, 0.52], lit: [0.60, 0.88], tents: 0xe0d0b0 },
  palestine: { hue: [0.25, 0.33], sat: [0.46, 0.66], lit: [0.50, 0.78], tents: 0xb9ae8c },
  morocco:   { hue: [0.22, 0.30], sat: [0.44, 0.64], lit: [0.52, 0.80], tents: 0xc9a878 },
  jordan:    { hue: [0.20, 0.27], sat: [0.36, 0.56], lit: [0.54, 0.82], tents: 0xbfae90 },
  lebanon:   { hue: [0.26, 0.34], sat: [0.48, 0.68], lit: [0.56, 0.86], tents: 0xd6c4a4 },
};
const ASPH_TONE = { egypt: 0x8d8478, saudi: 0x746a5e, uae: 0x6a6f75, qatar: 0x59564f, kuwait: 0xa89f92, palestine: 0x6e6a5e, morocco: 0x7c6152, jordan: 0x504d49, lebanon: 0x9a938a };
const ASPH_TEX = {};
function asphFor(id) {
  if (ASPH_TEX[id]) return ASPH_TEX[id];
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const x = cv.getContext('2d');
  const base = new THREE.Color(ASPH_TONE[id] || 0x6b665f);
  x.fillStyle = '#' + base.getHexString(); x.fillRect(0, 0, 256, 256);
  let seed = 7; for (const ch of String(id)) seed = (seed * 31 + ch.charCodeAt(0)) | 0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let i = 0; i < 9000; i++) { const px = rnd() * 256, py = rnd() * 256, sz = 0.5 + rnd() * 1.7, l = (rnd() - 0.4) * 0.36; const c = base.clone().offsetHSL(0, 0, l); x.fillStyle = '#' + c.getHexString(); x.fillRect(px, py, sz, sz); }
  x.globalAlpha = 0.13; x.fillStyle = '#000'; for (const cx of [64, 192]) x.fillRect(cx - 30, 0, 60, 256); x.globalAlpha = 1;
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (ASPH_TEX[id] = t);
}
const FLAG_TEX = {};
const flagClock = { value: 0 };
function flagTex(cc) { if (FLAG_TEX[cc]) return FLAG_TEX[cc]; const t = new THREE.TextureLoader().load('racing/flags/' + cc + '.png'); t.colorSpace = THREE.SRGBColorSpace; return (FLAG_TEX[cc] = t); }
const tx_of = (f) => f.tx, tz_of = (f) => f.tz;
const crowd = [];
function buildTrack() {
  trackGroup.clear(); if (terrain) { terrain.geometry.dispose(); }
  const rep = Math.round(LEN / 64);
  roadTex.repeat.set(1, 1);
  if (ENVR) {
    const am = new THREE.MeshStandardMaterial({ map: asphFor(S.env), normalMap: ENVR.asphN, roughnessMap: ENVR.asphR, roughness: 1, metalness: 0, color: 0xffffff, envMapIntensity: 0.5 }); am.normalScale.set(1.1, 1.1); if (ENV.wet) { am.roughness = 0.42; am.envMapIntensity = 1.5; }
    trackGroup.add(ribbon(-ROAD, ROAD, 0.05, Math.round(LEN / 2), am, true));
    const dm = new THREE.MeshStandardMaterial({ map: ENVR.decal, transparent: true, depthWrite: false, roughness: 0.85, metalness: 0, envMapIntensity: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    trackGroup.add(ribbon(-ROAD, ROAD, 0.062, rep, dm, true));
  } else { const road = ribbon(-ROAD, ROAD, 0.05, rep, new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.92, metalness: 0 }), true); trackGroup.add(road); }
  const crep = Math.round(LEN / 4.8);
  for (const [a, b] of [[-CURB, -ROAD], [ROAD, CURB]]) trackGroup.add(ribbon(a, b, 0.07, crep, new THREE.MeshStandardMaterial({ map: curbTex, roughness: 0.8, color: ENV.kerbCol || 0xffffff }), true));
  const grep = Math.round(LEN / 8);
  for (const [a, b] of [[-GRAV, -CURB], [CURB, GRAV]]) { const m = ribbon(a, b, 0.03, grep, new THREE.MeshStandardMaterial({ map: gravTex, roughness: 1, color: ENV.gravCol || 0xffffff }), true); trackGroup.add(m); }
  // barriers
  const nb = Math.floor(LEN / 4.6) * 2; const bg = new THREE.BoxGeometry(0.7, 1.15, 4.5); const bm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
  const bi = new THREE.InstancedMesh(bg, bm, nb); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
  let n = 0;
  for (let side = -1; side <= 1; side += 2) for (let k = 0; k < nb / 2; k++) {
    const i = Math.floor((k / (nb / 2)) * NN); const x = px[i] + tz[i] * BARR * side, z = pz[i] - tx[i] * BARR * side;
    e.set(0, Math.atan2(tx[i], tz[i]), 0); q.setFromEuler(e); m4.compose(new THREE.Vector3(x, py[i] + 0.55, z), q, new THREE.Vector3(1, 1, 1)); bi.setMatrixAt(n, m4);
    bi.setColorAt(n, col.set(ENVR ? (k % 2 ? (ENV.barrCol2 || 0xaeada7) : (ENV.barrCol || 0xc4c2bb)) : (k % 2 ? 0xd82b25 : 0xf4f1ea))); n++;
  }
  bi.castShadow = true; bi.receiveShadow = true; bi.frustumCulled = false; trackGroup.add(bi);
  if (ENV.flag) { // his country's flag on the barrier, near field: one instanced mesh, the flutter is a vertex wave
    const ft = flagTex(ENV.flag), fg = new THREE.PlaneGeometry(1.6, 1.05, 12, 1);
    const fm = new THREE.MeshBasicMaterial({ map: ft, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    fm.onBeforeCompile = (sh) => { sh.uniforms.uFlagT = flagClock; sh.vertexShader = 'uniform float uFlagT;\nattribute float aPhase;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat fw = (position.x + 0.8) / 1.6;\nfloat fp = aPhase + uFlagT * 4.5 + fw * 5.0;\ntransformed.z += sin(fp) * 0.11 * fw;\ntransformed.y += cos(fp * 0.7) * 0.03 * fw;'); };
    const fph = new Float32Array(40); fg.setAttribute('aPhase', new THREE.InstancedBufferAttribute(fph, 1));
    const fi = new THREE.InstancedMesh(fg, fm, 40); let fn = 0;
    for (let k = 0; k < 20; k++) { const i = Math.floor((k / 20) * NN); for (const side of [-1, 1]) {
      const fx = px[i] + tz[i] * BARR * side, fz = pz[i] - tx[i] * BARR * side;
      m4.compose(new THREE.Vector3(fx, py[i] + 1.85, fz), q.setFromEuler(e.set(0, Math.atan2(tx[i], tz[i]), 0)), new THREE.Vector3(1, 1, 1));
      fi.setMatrixAt(fn, m4); fph[fn] = (k / 20) * Math.PI * 2 + side * 0.7; fn++; } }
    fi.instanceMatrix.needsUpdate = true; fi.frustumCulled = false; trackGroup.add(fi);
  }
  if (ENVR) { // roadside delineator posts
    const pc = Math.floor(LEN / 28) * 2, pm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 1.0, 0.16), new THREE.MeshLambertMaterial({ color: 0xf2f2ee }), pc); let pn = 0; const pq = new THREE.Quaternion(), pv = new THREE.Vector3(), ps1 = new THREE.Vector3(1, 1, 1);
    for (let side = -1; side <= 1; side += 2) for (let k = 0; k < pc / 2; k++) { const i = Math.floor((k / (pc / 2)) * NN); pv.set(px[i] + tz[i] * (GRAV + 0.2) * side, py[i] + 0.5, pz[i] - tx[i] * (GRAV + 0.2) * side); m4.compose(pv, pq, ps1); pm.setMatrixAt(pn, m4); pm.setColorAt(pn++, col.set(k % 5 === 0 ? 0xd83a30 : 0xf2f2ee)); }
    pm.frustumCulled = false; trackGroup.add(pm);
  }
  // terrain
  const q0 = QSET[qLevel]; const GR = q0.grid;
  let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9; for (let i = 0; i < NN; i++) { minx = Math.min(minx, px[i]); maxx = Math.max(maxx, px[i]); minz = Math.min(minz, pz[i]); maxz = Math.max(maxz, pz[i]); }
  const mg = 1100, cx = (minx + maxx) / 2, cz = (minz + maxz) / 2, sx = maxx - minx + mg * 2, sz = maxz - minz + mg * 2;
  const geo = new THREE.PlaneGeometry(sx, sz, GR, GR); geo.rotateX(-Math.PI / 2); geo.translate(cx, 0, cz);
  const ps = geo.attributes.position; const cols = new Float32Array(ps.count * 3); const c1 = new THREE.Color(ENV.terr1 || 0x7a8a3a), c2 = new THREE.Color(ENV.terr2 || 0xb59a58), c3 = new THREE.Color(ENV.terr3 || 0x4f6a2c), c4 = new THREE.Color(ENV.terr4 || 0x8a7a64); const tmp = new THREE.Color(), tA = new THREE.Color(), tN = new THREE.Color(), tF = new THREE.Color();
  for (let v = 0; v < ps.count; v++) {
    const x = ps.getX(v), z = ps.getZ(v); const [i, d] = nearest(x, z, -1); const h = groundH(x, z, i, d); ps.setY(v, h);
    const n1 = fbm(x / 60, z / 60), n2 = fbm(x / 17 + 9, z / 17);
    if (ENVR) { tmp.setHex(ENV.tint); tmp.lerp(tA.setHex(ENV.alt), sstep(0.4, 0.78, n1) * 0.55); tmp.lerp(tN.setHex(ENV.near), (1 - sstep(12.5, 26, d)) * 0.85); tmp.lerp(tF.setHex(ENV.far), sstep(140, 520, d) * clamp((h - 18) / 26, 0, 1) * 0.8); } else { tmp.copy(c1).lerp(c3, sstep(0.35, 0.7, n1)).lerp(c2, sstep(0.55, 0.85, n2) * 0.7); tmp.lerp(c2, 1 - sstep(12.5, 24, d)); tmp.lerp(c4, sstep(140, 520, d) * clamp((h - 22) / 30, 0, 1)); }
    const sh = 0.86 + n2 * 0.28; cols[v * 3] = tmp.r * sh; cols[v * 3 + 1] = tmp.g * sh; cols[v * 3 + 2] = tmp.b * sh;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3)); geo.computeVertexNormals();
  if (ENVR) { ENVR.groundTex.repeat.set(sx / 16, sz / 16); } terrain = new THREE.Mesh(geo, new THREE.MeshLambertMaterial(ENVR ? { vertexColors: true, map: ENVR.groundTex, emissiveMap: ENVR.groundTex, emissive: ENV.night ? 0x050608 : 0x2e3224 } : { vertexColors: true, map: grassTex })); terrain.receiveShadow = true; terrain.frustumCulled = false; trackGroup.add(terrain);
  if (ENV.sea) { const wm = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), new THREE.MeshStandardMaterial({ color: ENV.seaC, roughness: 0.06, metalness: 0.1, envMapIntensity: 1.3, transparent: true, opacity: 0.93 })); wm.rotation.x = -Math.PI / 2; wm.position.set(cx, -3.2, cz); trackGroup.add(wm); }
  if (ENVR) { scatterScenery(q0, e, q, m4, col); } else {
  const tg = []; const trunk = new THREE.CylinderGeometry(0.35, 0.5, 3, 6); trunk.translate(0, 1.5, 0);
  const cone1 = new THREE.ConeGeometry(2.8, 5.5, 7); cone1.translate(0, 5, 0); const cone2 = new THREE.ConeGeometry(2.1, 4.5, 7); cone2.translate(0, 8, 0);
  const paint = (g, r, gg, b) => { const a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = r; a[i + 1] = gg; a[i + 2] = b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g.toNonIndexed(); };
  const parts = [paint(trunk, 0.35, 0.22, 0.12), paint(cone1, 0.22, 0.42, 0.18), paint(cone2, 0.28, 0.5, 0.2)];
  let tp = 0; for (const g of parts) tp += g.attributes.position.count;
  const mp = new Float32Array(tp * 3), mc = new Float32Array(tp * 3), mn = new Float32Array(tp * 3); let o = 0;
  for (const g of parts) { g.computeVertexNormals(); mp.set(g.attributes.position.array, o * 3); mc.set(g.attributes.color.array, o * 3); mn.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const treeG = new THREE.BufferGeometry(); treeG.setAttribute('position', new THREE.BufferAttribute(mp, 3)); treeG.setAttribute('color', new THREE.BufferAttribute(mc, 3)); treeG.setAttribute('normal', new THREE.BufferAttribute(mn, 3));
  const NT = q0.trees; const trees = new THREE.InstancedMesh(treeG, new THREE.MeshLambertMaterial({ vertexColors: true }), NT);
  let tc = 0; const sc = new THREE.Vector3();
  for (let t = 0; t < NT * 3 && tc < NT; t++) {
    const i = (rnd() * NN) | 0; const side = rnd() < 0.5 ? -1 : 1; const lat = 17 + Math.pow(rnd(), 1.6) * 120; const x = px[i] + tz[i] * lat * side + (rnd() - 0.5) * 20, z = pz[i] - tx[i] * lat * side + (rnd() - 0.5) * 20;
    const [ni, d] = nearest(x, z, -1); if (d < 17) continue; const y = groundH(x, z, ni, d); const s = 0.8 + rnd() * 1.3; sc.set(s, s * (0.9 + rnd() * 0.5), s);
    q.setFromEuler(e.set(0, rnd() * 6.28, 0)); m4.compose(new THREE.Vector3(x, y - 0.2, z), q, sc); trees.setMatrixAt(tc, m4); const PR = PROPS[S.env] || PROPS.saudi; trees.setColorAt(tc, col.setHSL(PR.hue[0] + rnd() * (PR.hue[1] - PR.hue[0]), PR.sat[0] + rnd() * (PR.sat[1] - PR.sat[0]), PR.lit[0] + rnd() * (PR.lit[1] - PR.lit[0]))); tc++;
  }
  trees.count = tc; trees.castShadow = q0.shadow > 0; trees.frustumCulled = false; trackGroup.add(trees);
  const rk = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.6, 0), new THREE.MeshLambertMaterial({ color: new THREE.Color(ENV.gravCol || 0x8a8478).multiplyScalar(0.82), flatShading: true }), 140); let rc = 0;
  for (let t = 0; t < 400 && rc < 140; t++) {
    const i = (rnd() * NN) | 0; const side = rnd() < 0.5 ? -1 : 1; const lat = 15 + rnd() * 70; const x = px[i] + tz[i] * lat * side, z = pz[i] - tx[i] * lat * side; const [ni, d] = nearest(x, z, -1); if (d < 15) continue;
    const s = 0.5 + rnd() * 1.8; q.setFromEuler(e.set(rnd() * 3, rnd() * 3, rnd() * 3)); m4.compose(new THREE.Vector3(x, groundH(x, z, ni, d) + s * 0.3, z), q, new THREE.Vector3(s * 1.3, s * 0.8, s)); rk.setMatrixAt(rc++, m4);
  }
  rk.count = rc; rk.frustumCulled = false; rk.castShadow = q0.shadow > 0; trackGroup.add(rk);
  }
  // start line + gantry
  const chk = canvasTex(64, 16, (g) => { for (let y = 0; y < 2; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#111' : '#fff'; g.fillRect(x * 8, y * 8, 8, 8); } });
  const sl = new THREE.Mesh(new THREE.PlaneGeometry(ROAD * 2, 2.2), new THREE.MeshBasicMaterial({ map: chk, transparent: true, opacity: 0.95 })); sl.rotation.x = -Math.PI / 2; const f0 = trackFrame(0); sl.position.set(f0.x, f0.y + 0.09, f0.z); sl.rotation.z = Math.atan2(f0.tx, f0.tz) + 0; sl.rotation.order = 'YXZ'; sl.rotation.set(-Math.PI / 2, 0, 0); sl.rotation.y = 0; sl.quaternion.setFromEuler(e.set(-Math.PI / 2, 0, 0)); const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(f0.tx, f0.tz)); sl.quaternion.premultiply(qy); trackGroup.add(sl);
  /* The start gate wears the agreed brand lockup, not a canvas-drawn board. The gate box face is
     23.2 x 3 units = 7.733:1 and the artwork is 2320 x 300 = 7.733:1, so the texture maps 1:1 with
     no stretch at any distance. The drawn board stays up until the artwork arrives, and stays for
     good if it never does, so the gate is never blank. */
  const bannerTex = canvasTex(512, 96, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#6a1511'); gr.addColorStop(0.5, '#c8281f'); gr.addColorStop(1, '#6a1511'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.strokeStyle = '#f4c56f'; g.lineWidth = 6; g.strokeRect(4, 4, w - 8, h - 8); g.fillStyle = '#ffe9b0'; g.font = '900 54px Rajdhani,Tajawal,Cairo,Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.direction = 'ltr'; g.fillText('★ ' + BRAND.name + ' ★', w / 2, h / 2 + 4); });
  const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex });
  new THREE.TextureLoader().load('racing/fx/arab-rush-lockup.webp', (t) => {
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAXANI; t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    bannerMat.map = t; bannerMat.toneMapped = false; bannerMat.needsUpdate = true; // unlit and untone-mapped: the lockup keeps the colours it was drawn with
  }, undefined, () => console.warn('banner art missing, keeping the drawn banner'));
  const gm = new THREE.MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.5, metalness: 0.4 });
  const gi = 6, fg = trackFrame(gi); const gant = new THREE.Group(); gant.position.set(fg.x, fg.y, fg.z); gant.rotation.y = Math.atan2(fg.tx, fg.tz);
  for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, 6.2, 0.9), gm); p.position.set(sx * (WALL - 0.8), 3.1, 0); p.castShadow = true; gant.add(p); }
  const bn = new THREE.Mesh(new THREE.BoxGeometry(WALL * 2, 3, 0.7), [gm, gm, gm, gm, bannerMat, bannerMat]); bn.name = 'startBanner'; bn.position.set(0, 6.4, 0); bn.castShadow = true; gant.add(bn); trackGroup.add(gant);
  /* his race official with the chequered flag, standing on the gravel at the finish line */
  { const ot = new THREE.TextureLoader().load('racing/fx/race-official.webp?v=tab185'); ot.colorSpace = THREE.SRGBColorSpace;
    const om = new THREE.SpriteMaterial({ map: ot, transparent: true, depthWrite: false });
    const off = new THREE.Sprite(om); off.scale.set(1.37, 2.05, 1);
    const lat = 10.8, ahead = 3.0; off.position.set(fg.x + tx_of(fg) * ahead + tz_of(fg) * lat, fg.y + 1.02, fg.z + tz_of(fg) * ahead - tx_of(fg) * lat);
    off.renderOrder = 4; trackGroup.add(off); }

  // boost pads
  /* The chevrons pointed backwards. Once the plane is laid flat and yawed to the track tangent, the texture's top
   runs opposite the direction of travel, so an apex drawn near the top of the canvas pointed back at the driver
   coming at it. The apex is drawn near the bottom now, which puts it down the road, the way the car is going. */
  const padT = canvasTex(64, 128, (g, w, h) => { g.clearRect(0, 0, w, h); for (let k = 0; k < 3; k++) { g.strokeStyle = 'rgba(180,240,255,1)'; g.lineWidth = 9; g.beginPath(); g.moveTo(8, 18 + k * 28); g.lineTo(32, 40 + k * 28); g.lineTo(56, 18 + k * 28); g.stroke(); } });
  pads.length = 0;
  for (const [fr, lat] of [[0.16, -3.2], [0.37, 3.2], [0.6, -3.2], [0.82, 3.2]]) {
    const i = Math.floor(fr * NN); const m = new THREE.Mesh(new THREE.PlaneGeometry(5, 10), new THREE.MeshBasicMaterial({ map: padT, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }));
    const x = px[i] + tz[i] * lat, z = pz[i] - tx[i] * lat; m.position.set(x, py[i] + 0.11, z); m.quaternion.setFromEuler(e.set(-Math.PI / 2, 0, 0)); m.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(tx[i], tz[i]))); trackGroup.add(m); pads.push({ x, z, i, m, cd: 0 });
  }
  buildItemBoxes(); buildStunts(); placeLandmark(); placePano(); placeBackdrop();
  // tents decoration near the start (Kenney CC0)
  { // roadside tents: three different structures, not one asset in nine countries
    const P0 = PROPS[S.env] || PROPS.saudi;
    const STYLE = { saudi: 'majlis', uae: 'majlis', qatar: 'majlis', kuwait: 'majlis', egypt: 'canopy', palestine: 'canopy', jordan: 'canopy', morocco: 'parasol', lebanon: 'parasol' }[S.env] || 'canopy';
    const stripe = canvasTex(64, 64, (g, w, h) => { const c = '#' + new THREE.Color(P0.tents).getHexString(); g.fillStyle = c; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,.55)'; for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 8, h); g.fillStyle = 'rgba(0,0,0,.10)'; for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1); });
    stripe.wrapS = stripe.wrapT = THREE.RepeatWrapping; stripe.repeat.set(3, 1); stripe.colorSpace = THREE.SRGBColorSpace;
    const cloth = new THREE.MeshLambertMaterial({ map: stripe, color: 0xffffff });
    const cloth2 = new THREE.MeshLambertMaterial({ map: stripe, color: new THREE.Color(ENV.kerbCol || 0xbfae8e) });
    const pole = new THREE.MeshLambertMaterial({ color: 0x6b5334 });
    const tent = (style) => {
      const g = new THREE.Group();
      const put = (geo, mat, x, y, z, ry) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); if (ry) m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
      if (style === 'majlis') {          // long low Gulf tent with a peaked roof
        put(new THREE.BoxGeometry(11, 2.3, 5.4), cloth, 0, 1.15, 0);
        put(new THREE.ConeGeometry(7.4, 1.5, 4), cloth2, 0, 3.05, 0, Math.PI / 4);
        for (const sx of [-5.2, 5.2]) for (const sz of [-2.4, 2.4]) put(new THREE.CylinderGeometry(0.09, 0.11, 2.6, 5), pole, sx, 1.3, sz);
      } else if (style === 'canopy') {   // square market canopy on four poles
        for (const sx of [-2.6, 2.6]) for (const sz of [-2.6, 2.6]) put(new THREE.CylinderGeometry(0.08, 0.1, 3.2, 5), pole, sx, 1.6, sz);
        put(new THREE.ConeGeometry(5.0, 1.5, 4), cloth, 0, 3.95, 0, Math.PI / 4);
      } else {                           // single-pole parasol
        put(new THREE.CylinderGeometry(0.1, 0.13, 3.6, 6), pole, 0, 1.8, 0);
        put(new THREE.ConeGeometry(3.9, 1.25, 10), cloth, 0, 3.55, 0);
        put(new THREE.ConeGeometry(3.3, 0.5, 10), cloth2, 0, 4.2, 0);
      }
      return g;
    };
    for (const [i, side] of [[NN - 40, 1], [34, -1], [Math.floor(NN * 0.5), 1]]) {
      const lat = 52, t = tent(STYLE);
      t.position.set(px[i] + tz[i] * lat * side, py[i] - 0.4, pz[i] - tx[i] * lat * side);
      t.rotation.y = Math.atan2(tx[i], tz[i]);
      trackGroup.add(t);
    }
  }
}

function scatterScenery(q0, e, q, m4, col) {
  const E = ENV, M = ENVR.models; const list = []; const treeDefs = E.trees.filter((t) => M[t[0]]); const rockDefs = E.rocks.filter((t) => M[t[0]]);
  const NT = Math.round(q0.trees * E.dens); const per = new Map();
  const put = (def, kind, x, y, z, s0) => { const key = def[0]; if (!per.has(key)) per.set(key, { def, kind, mats: [] }); const P = new THREE.Matrix4(); const mdl = M[key]; const sc = s0 / mdl.userData.h; P.compose(new THREE.Vector3(x, y - mdl.userData.minY * sc - 0.15, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(kind === 'rock' ? (rnd() - 0.5) * 0.4 : 0, rnd() * 6.28, kind === 'rock' ? (rnd() - 0.5) * 0.4 : 0)), new THREE.Vector3(sc * (0.9 + rnd() * 0.25), sc, sc * (0.9 + rnd() * 0.25))); per.get(key).mats.push(P); };
  const wsum = treeDefs.reduce((a, t) => a + t[3], 0);
  let tc = 0; for (let t = 0; t < NT * 4 && tc < NT && treeDefs.length; t++) {
    const i = (rnd() * NN) | 0; const side = rnd() < 0.5 ? -1 : 1; const lat = (E.bld ? 20 : 36) + Math.pow(rnd(), 1.8) * 130; const x = px[i] + tz[i] * lat * side + (rnd() - 0.5) * 14, z = pz[i] - tx[i] * lat * side + (rnd() - 0.5) * 14;
    const [ni, d] = nearest(x, z, -1); if (d < 16) continue; let r = rnd() * wsum, def = treeDefs[0]; for (const td of treeDefs) { r -= td[3]; if (r <= 0) { def = td; break; } }
    put(def, 'tree', x, groundH(x, z, ni, d), z, def[1] + rnd() * (def[2] - def[1])); tc++;
  }
  const NR = Math.round(q0.trees * 0.35 * (E === ENVS.desert ? 1.6 : 1)); let rc = 0; for (let t = 0; t < NR * 4 && rc < NR && rockDefs.length; t++) {
    const i = (rnd() * NN) | 0; const side = rnd() < 0.5 ? -1 : 1; const lat = 14.5 + rnd() * 90; const x = px[i] + tz[i] * lat * side, z = pz[i] - tx[i] * lat * side; const [ni, d] = nearest(x, z, -1); if (d < 14.5) continue;
    const def = rockDefs[(rnd() * rockDefs.length) | 0]; put(def, 'rock', x, groundH(x, z, ni, d), z, def[1] + rnd() * (def[2] - def[1])); rc++;
  }
  for (const { def, kind, mats } of per.values()) {
    const mdl = M[def[0]]; const meshes = []; mdl.traverse((o) => { if (o.isMesh) meshes.push(o); });
    for (const mesh of meshes) {
      const mat = envMat(Array.isArray(mesh.material) ? mesh.material[0].name : mesh.material.name, E, 0);
      const im = new THREE.InstancedMesh(mesh.geometry, mat, mats.length); const tmp = new THREE.Matrix4();
      const gc = new THREE.Color(ENV.gravCol || 0xbfae8e);
      mats.forEach((P, k) => { tmp.multiplyMatrices(P, mesh.matrixWorld); im.setMatrixAt(k, tmp);
        if (kind === 'rock') { const j = 1.55 + rnd() * 0.35; im.setColorAt(k, col.setRGB(Math.min(1, gc.r * j), Math.min(1, gc.g * j), Math.min(1, gc.b * j))); }
        else { const v = 0.78 + rnd() * 0.5; im.setColorAt(k, col.setRGB(v * (0.94 + rnd() * 0.12), v, v * (0.92 + rnd() * 0.1))); } });
      im.castShadow = q0.shadow > 0 && kind === 'tree'; im.receiveShadow = false; im.frustumCulled = false; trackGroup.add(im);
    }
  }
  roadsideProps(q0, col);
}
/* ---------- roadside from CC0 photo textures (ambientCG) ---------- */
function makeCanopyTex(leaf) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  for (let i = 0; i < 72; i++) { const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * 98, s = 0.28 + Math.random() * 0.22; g.save(); g.translate(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); g.rotate(Math.random() * 6.283); g.scale(s, s); g.filter = `brightness(${0.55 + Math.random() * 0.5}) saturate(${0.9 + Math.random() * 0.5})`; g.drawImage(leaf, -leaf.width / 2, -leaf.height / 2); g.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function makeSignTex(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#d9d9d4'; g.fillRect(0, 0, 128, 128);
  if (kind === 0) { g.fillStyle = '#f2c230'; g.fillRect(6, 6, 116, 116); g.fillStyle = '#111'; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(34 + k * 20, 28); g.lineTo(74 + k * 20 - 20, 64); g.lineTo(34 + k * 20, 100); g.lineTo(46 + k * 20, 100); g.lineTo(86 + k * 20 - 20, 64); g.lineTo(46 + k * 20, 28); g.fill(); } }
  else if (kind === 1) { g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 58, 0, 6.283); g.fill(); g.strokeStyle = '#c8201c'; g.lineWidth = 14; g.stroke(); g.fillStyle = '#111'; g.font = 'bold 56px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('80', 64, 68); }
  else { g.fillStyle = '#1d5fa8'; g.fillRect(4, 4, 120, 120); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(64, 20); g.lineTo(100, 60); g.lineTo(76, 60); g.lineTo(76, 108); g.lineTo(52, 108); g.lineTo(52, 60); g.lineTo(28, 60); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function roadsideProps(q0, col) {
  const R = ENVR, T = R.rs, E = ENV; if (!T) return;
  const place = (lat, side, i) => ({ x: px[i] + tz[i] * lat * side, z: pz[i] - tx[i] * lat * side });
  const withUV = (g, u, v) => { const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * u, uv.getY(k) * v); return g; };
  const add = (m, shadow) => { m.castShadow = !!shadow; m.receiveShadow = false; trackGroup.add(m); return m; };
  const tex = (t, rx, ry) => { const c = t.clone(); c.needsUpdate = true; c.repeat.set(rx, ry); return c; };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), e = new THREE.Euler();
  const leafy = E !== ENVS.desert;
  // photo cut-out trees: crowns cut from CC0 Poly Haven 360 photo, bark-photo trunk
  {
    const forest = E === ENVS.forest, desert = E === ENVS.desert;
    const NTr = E.pano ? 0 : Math.round(q0.trees * (desert ? 0.12 : 0.1 + 0.11 * E.dens) * (E.bld ? 0.6 : 1)); const plane = (w, h, ry, y) => { const g = new THREE.PlaneGeometry(w, h); g.rotateY(ry); g.translate(0, y, 0); return g; };
    const mkCrown = (ar, w, y) => mergeGeos([plane(w, w * ar, 0, y), plane(w, w * ar, 1.05, y), plane(w, w * ar, 2.1, y)]);
    const crownMats = [T.crown1, T.crown2].map((t) => new THREE.MeshBasicMaterial({ map: t, alphaTest: 0.4, side: THREE.DoubleSide }));
    const trunkH = forest ? 9 : 5; const tg = new THREE.CylinderGeometry(0.3, 0.55, trunkH, 7); tg.translate(0, trunkH / 2, 0); withUV(tg, 2, 3);
    const tm = new THREE.InstancedMesh(tg, new THREE.MeshLambertMaterial({ map: T.bark }), NTr);
    const cms = [new THREE.InstancedMesh(mkCrown(0.61, 7.5, trunkH + 1.2), crownMats[0], NTr), new THREE.InstancedMesh(mkCrown(0.93, 6, trunkH + 1.8), crownMats[1], NTr)]; const cn = [0, 0]; let n = 0;
    for (let t = 0; t < NTr * 6 && n < NTr; t++) {
      const i = (rnd() * NN) | 0, side = rnd() < 0.5 ? -1 : 1, lat = 17 + Math.pow(rnd(), 1.5) * 90; const p = place(lat, side, i); const [ni, d] = nearest(p.x, p.z, -1); if (d < 13.5) continue;
      const gy = groundH(p.x, p.z, ni, d); if (E.sea && gy < -1.5) continue; const sc = (forest ? 1.1 : 0.9) + rnd() * 0.8; v.set(p.x, gy - 0.1, p.z); q.setFromEuler(e.set(0, rnd() * 6.28, 0)); s.set(sc * (rnd() < 0.5 ? 1 : -1) * 1, sc * (0.9 + rnd() * 0.3), sc); m4.compose(v, q, s); tm.setMatrixAt(n++, m4);
      const k = rnd() < 0.55 ? 0 : 1; cms[k].setMatrixAt(cn[k], m4); const sh = 0.78 + rnd() * 0.3; cms[k].setColorAt(cn[k]++, col.setRGB((E.night ? 0.18 : 1) * sh * (desert ? 1.3 : forest ? 0.62 : 1), (E.night ? 0.18 : 1) * sh * (desert ? 1.1 : 1), (E.night ? 0.18 : 1) * sh * (desert ? 0.7 : forest ? 0.85 : 0.95))); 
    }
    tm.count = n; cms[0].count = cn[0]; cms[1].count = cn[1]; tm.frustumCulled = false; cms.forEach((c) => { c.frustumCulled = false; add(c, false); }); add(tm, true);
  }
  // buildings
  const kinds = E === ENVS.desert ? [['plaster', 'metal'], ['brick', 'concrete'], ['plaster', 'roof']] : E === ENVS.sunset ? [['brick', 'roof'], ['plaster', 'roof'], ['concrete', 'metal']] : [['wood', 'roof'], ['wood', 'metal'], ['brick', 'roof']];
  const NB = Math.round(q0.trees * 0.03) * (E.bld || 1) + 5 + (E.bld ? 14 : 0); let nb = 0;
  for (let t = 0; t < NB * 8 && nb < NB; t++) {
    const i = (rnd() * NN) | 0, side = rnd() < 0.5 ? -1 : 1, lat = 34 + rnd() * 50; const p = place(lat, side, i); const [ni, d] = nearest(p.x, p.z, -1); if (d < 30) continue;
    const kd = kinds[(rnd() * kinds.length) | 0], w = 7 + rnd() * 7, dp = 6 + rnd() * 6, h = 3.2 + rnd() * 3.5, y = groundH(p.x, p.z, ni, d);
    const _wc = new THREE.Color(ENV.gravCol || 0xffffff).lerp(new THREE.Color(0xffffff), 0.72);
    const _wl = 0.299 * _wc.r + 0.587 * _wc.g + 0.114 * _wc.b; if (_wl < 0.58) _wc.lerp(new THREE.Color(0xffffff), (0.58 - _wl) / (1 - _wl));
    const wallHex = _wc.getHex();
    const wallG = new THREE.BoxGeometry(w, h, dp); const wall = new THREE.Mesh(wallG, new THREE.MeshLambertMaterial({ map: facadeTex(wallHex), emissiveMap: facadeTex(wallHex), emissive: E.night ? 0x1a1a1a : 0x9a9186, color: 0xffffff }));
    const ry = Math.atan2(tx[i], tz[i]) + (rnd() < 0.5 ? 0 : Math.PI / 2) * 0 + (rnd() - 0.5) * 0.3;
    wall.name = 'bldWall'; wall.position.set(p.x, y + h / 2 - 0.2, p.z); wall.rotation.y = ry; add(wall, true);
    let roof; if (kd[1] === 'metal' || kd[1] === 'concrete') { const pg2 = new THREE.ConeGeometry(Math.max(w, dp) * 0.80, h * 0.40, 4); withUV(pg2, 3, 2); roof = new THREE.Mesh(pg2, new THREE.MeshLambertMaterial({ map: T.roof, emissiveMap: T.roof, emissive: E.night ? 0x101010 : 0x6a5f52 })); roof.position.set(p.x, y + h - 0.2 + h * 0.20, p.z); roof.scale.set(w / Math.max(w, dp), 1, dp / Math.max(w, dp)); roof.rotation.y = Math.PI / 4; }
    else { const rg = new THREE.ConeGeometry(Math.max(w, dp) * 0.78, h * 0.55, 4); withUV(rg, 3, 2); roof = new THREE.Mesh(rg, new THREE.MeshLambertMaterial({ map: T.roof, emissiveMap: T.roof, emissive: E.night ? 0x101010 : 0x555555 })); roof.position.set(p.x, y + h - 0.2 + h * 0.27, p.z); roof.scale.set(w / Math.max(w, dp), 1, dp / Math.max(w, dp)); roof.rotation.y = Math.PI / 4; }
    roof.name = 'bldRoof'; roof.rotation.y += ry; add(roof, true); nb++;
  }
  // fences and concrete walls in runs
  const runs = Math.round(LEN / 260); const wallM = new THREE.MeshLambertMaterial({ map: tex(T.concrete, 2, 1), color: new THREE.Color(ENV.gravCol || 0xffffff).lerp(new THREE.Color(0xffffff), 0.6), emissiveMap: tex(T.concrete, 2, 1), emissive: E.night ? 0x101010 : 0x8d867c }), fenceM = new THREE.MeshLambertMaterial({ map: tex(T.wood, 2, 1) });
  const segN = 7; let cnt = 0; const lst = [];
  for (let r = 0; r < runs; r++) {
    const i0 = (rnd() * NN) | 0, side = rnd() < 0.5 ? -1 : 1, isWall = E === ENVS.desert ? rnd() < 0.7 : rnd() < 0.3, lat = isWall ? 19 : 16.5;
    for (let k = 0; k < 14; k++) { const i = (i0 + k * 3) % NN; const p = place(lat, side, i); const [ni, d] = nearest(p.x, p.z, -1); if (d < lat - 1.2) continue; lst.push({ p, i, ni, d, isWall }); }
  }
  const mkI = (geo, mat, n) => { const im = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); im.frustumCulled = false; return im; };
  const wl = lst.filter((a) => a.isWall), fl = lst.filter((a) => !a.isWall);
  const wallI = mkI(new THREE.BoxGeometry(0.35, 1.6, 9), wallM, wl.length), railI = mkI(new THREE.BoxGeometry(0.08, 0.9, 9), fenceM, fl.length * 1), postI = mkI(new THREE.BoxGeometry(0.16, 1.3, 0.16), fenceM, fl.length * 2);
  wl.forEach((a, k) => { v.set(a.p.x, groundH(a.p.x, a.p.z, a.ni, a.d) + 0.7, a.p.z); q.setFromEuler(e.set(0, Math.atan2(tx[a.i], tz[a.i]), 0)); m4.compose(v, q, s.set(1, 1, 1)); wallI.setMatrixAt(k, m4); });
  fl.forEach((a, k) => { const y = groundH(a.p.x, a.p.z, a.ni, a.d); q.setFromEuler(e.set(0, Math.atan2(tx[a.i], tz[a.i]), 0)); v.set(a.p.x, y + 0.75, a.p.z); m4.compose(v, q, s.set(1, 1, 1)); railI.setMatrixAt(k, m4); for (let j = 0; j < 2; j++) { v.set(a.p.x + tx[a.i] * (j ? 4.4 : -4.4), y + 0.55, a.p.z + tz[a.i] * (j ? 4.4 : -4.4)); m4.compose(v, q, s); postI.setMatrixAt(k * 2 + j, m4); } });
  wallI.count = wl.length; railI.count = fl.length; postI.count = fl.length * 2; wallI.name = 'runWall'; railI.name = 'runRail'; postI.name = 'runPost'; [wallI, railI, postI].forEach((m) => add(m, false));
  // signs on poles
  const NS = Math.round(LEN / 170); const poleG = new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6), poleM = new THREE.MeshLambertMaterial({ color: 0x4e545c }), sg = new THREE.PlaneGeometry(1.1, 1.1);
  for (let k = 0; k < NS; k++) {
    const i = Math.floor((k + rnd() * 0.8) / NS * NN) % NN, side = rnd() < 0.55 ? 1 : -1, p = place(GRAV + 1.2, side, i), y = py[i];
    const pole = new THREE.Mesh(poleG, poleM); pole.position.set(p.x, y + 1.3, p.z); add(pole);
    const sm = new THREE.Mesh(sg, new THREE.MeshLambertMaterial({ map: T.signs[k % 3], side: THREE.DoubleSide })); sm.position.set(p.x, y + 2.55, p.z); sm.rotation.y = Math.atan2(-tz[i] * side, tx[i] * side) + 0.15; add(sm);
    const bk = new THREE.Mesh(sg, new THREE.MeshLambertMaterial({ color: 0x3f444a })); bk.position.set(p.x, y + 2.55, p.z); bk.rotation.copy(sm.rotation); bk.rotation.y += Math.PI; bk.position.x -= Math.sin(sm.rotation.y) * 0.02; bk.position.z -= Math.cos(sm.rotation.y) * 0.02; add(bk);
  }
  // utility poles with wires (cheap)
  const NU = Math.round(LEN / 60); const upG = new THREE.CylinderGeometry(0.11, 0.15, 8.5, 6); const upI = mkI(upG, new THREE.MeshLambertMaterial({ map: T.bark, color: 0xb0a090 }), NU); let un = 0; const barG = new THREE.BoxGeometry(2.2, 0.12, 0.12); const barI = mkI(barG, new THREE.MeshLambertMaterial({ color: 0x4a3a2a }), NU);
  for (let k = 0; k < NU; k++) { const i = Math.floor(k / NU * NN) % NN; if (E !== ENVS.desert && k % 2) continue; const side = 1, p = place(GRAV + 5, side, i), [ni, d] = nearest(p.x, p.z, -1); if (d < GRAV + 3) continue; const y = groundH(p.x, p.z, ni, d); q.setFromEuler(e.set(0, Math.atan2(tx[i], tz[i]) + Math.PI / 2, 0)); v.set(p.x, y + 4.2, p.z); m4.compose(v, q, s.set(1, 1, 1)); upI.setMatrixAt(un, m4); v.y = y + 7.6; m4.compose(v, q, s); barI.setMatrixAt(un, m4); un++; }
  upI.count = barI.count = un; add(upI, false); add(barI, false);
  if (E.night || E.ring) nightProps(q0, col);
  if (E.chev || E.guard) roadSigns(E);
  buildCrowd();
}

/* ---------- night highway look (lamp rows, amber studs, blue gantry signs, lit apartment blocks), all generated in code ---------- */
function nightGlowTex() { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,245,1)'); gr.addColorStop(0.18, 'rgba(255,244,210,.85)'); gr.addColorStop(0.5, 'rgba(255,220,150,.22)'); gr.addColorStop(1, 'rgba(255,200,120,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); }
const _facadeCache = {};
function facadeTex(hex) {
  const k = hex >>> 0; if (_facadeCache[k]) return _facadeCache[k];
  const c = document.createElement('canvas'); c.width = 128; c.height = 128; const g = c.getContext('2d');
  const col = new THREE.Color(k); const r = (col.r * 255) | 0, gg = (col.g * 255) | 0, bb = (col.b * 255) | 0;
  g.fillStyle = `rgb(${r},${gg},${bb})`; g.fillRect(0, 0, 128, 128);
  g.fillStyle = `rgba(255,255,255,.10)`; g.fillRect(0, 0, 128, 6);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const wx = 8 + x * 30, wy = 12 + y * 30;
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(wx - 2, wy - 2, 22, 20);
    g.fillStyle = `rgba(${(r * 0.28) | 0},${(gg * 0.26) | 0},${(bb * 0.24) | 0},1)`; g.fillRect(wx, wy, 18, 16);
    g.fillStyle = 'rgba(255,236,200,.22)'; g.fillRect(wx + 1, wy + 1, 7, 6);
  }
  g.fillStyle = `rgba(0,0,0,.14)`; g.fillRect(0, 124, 128, 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; _facadeCache[k] = t; return t;
}
function windowsTex() { const c = document.createElement('canvas'); c.width = 128; c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 128, 256); for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) if (Math.random() < 0.38) { g.fillStyle = Math.random() < 0.8 ? `rgb(${230 + Math.random() * 25 | 0},${190 + Math.random() * 40 | 0},${110 + Math.random() * 60 | 0})` : 'rgb(170,210,255)'; g.fillRect(x * 16 + 3, y * 16 + 3, 10, 10); } const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t; }
function gantryTex(txt, sub) { const c = document.createElement('canvas'); c.width = 512; c.height = 160; const g = c.getContext('2d'); g.fillStyle = '#0a3c9c'; g.fillRect(0, 0, 512, 160); g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(5, 5, 502, 150); g.fillStyle = '#fff'; g.font = 'bold 64px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 256, 62); g.font = 'bold 38px sans-serif'; g.fillText(sub, 256, 122); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
function nightProps(q0, col) {
  const E = ENV; const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), e = new THREE.Euler();
  const add = (m) => { m.frustumCulled = false; trackGroup.add(m); return m; };
  const side2 = [-1, 1]; const lampStep = 20; const nl = Math.floor(LEN / lampStep);
  const poleG = new THREE.CylinderGeometry(0.1, 0.16, 12, 8); poleG.translate(0, 6, 0); const armG = new THREE.BoxGeometry(0.1, 0.1, 2.6); armG.translate(0, 12.1, 1.2); const headG = new THREE.BoxGeometry(0.5, 0.16, 1.0); headG.translate(0, 12.0, 2.4);
  const poles = new THREE.InstancedMesh(poleG, new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.6, roughness: 0.4 }), nl * 2), arms = new THREE.InstancedMesh(armG, new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.6, roughness: 0.4 }), nl * 2), heads = new THREE.InstancedMesh(headG, new THREE.MeshBasicMaterial({ color: 0xfffbe8 }), nl * 2);
  const gp = []; let n = 0;
  for (const sd of side2) for (let k = 0; k < nl; k++) { const i = Math.floor(k / nl * NN) % NN; const lat = (BARR + 1.2) * sd; const x = px[i] + tz[i] * lat, z = pz[i] - tx[i] * lat; const yaw = Math.atan2(tx[i], tz[i]) + (sd > 0 ? Math.PI / 2 : -Math.PI / 2) * 1; q.setFromEuler(e.set(0, Math.atan2(-tz[i] * sd, tx[i] * sd) - 0 , 0)); v.set(x, py[i], z); m4.compose(v, q, s); poles.setMatrixAt(n, m4); arms.setMatrixAt(n, m4); heads.setMatrixAt(n, m4); n++; }
  // glow points at lamp heads (arm points toward the road centre)
  const gl = []; n = 0; for (const sd of side2) for (let k = 0; k < nl; k++) { const i = Math.floor(k / nl * NN) % NN; const lat = (BARR + 1.2 - 2.4) * sd; gl.push(px[i] + tz[i] * lat, py[i] + 11.9, pz[i] - tx[i] * lat); }
  poles.count = arms.count = heads.count = nl * 2; add(poles); add(arms); add(heads);
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(gl, 3)); const pts = new THREE.Points(pg, new THREE.PointsMaterial({ map: nightGlowTex(), size: 5, sizeAttenuation: true, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffe8c0, fog: false })); add(pts);
  // soft pools of lamp light on the asphalt only, plus white lane dashes and edge lines
  { const pc = document.createElement('canvas'); pc.width = pc.height = 128; const pg2 = pc.getContext('2d'); const gr = pg2.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,225,170,.55)'); gr.addColorStop(0.5, 'rgba(255,215,150,.18)'); gr.addColorStop(1, 'rgba(255,210,140,0)'); pg2.fillStyle = gr; pg2.fillRect(0, 0, 128, 128);
    const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(26, 26).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(pc), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), nl * 2); let pn = 0;
    for (const sd of side2) for (let k = 0; k < nl; k++) { const i = Math.floor(k / nl * NN) % NN; const lat = (ROAD * 0.35) * sd * (k % 2 ? -1 : 1); v.set(px[i] + tz[i] * lat, py[i] + 0.12, pz[i] - tx[i] * lat); q.identity(); m4.compose(v, q, s); pool.setMatrixAt(pn++, m4); }
    pool.count = pn; add(pool);
    const dn = Math.floor(LEN / 9); const dash = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.28, 3.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xdfe4ea, fog: true }), dn * 2 + NN * 2); let dc = 0;
    for (let k = 0; k < dn; k++) { const i = Math.floor(k / dn * NN) % NN; for (const lat of [-ROAD / 3, ROAD / 3]) { v.set(px[i] + tz[i] * lat, py[i] + 0.1, pz[i] - tx[i] * lat); q.setFromEuler(e.set(0, Math.atan2(tx[i], tz[i]), 0)); m4.compose(v, q, s); dash.setMatrixAt(dc++, m4); } }
    for (let i = 0; i < NN; i++) for (const lat of [-ROAD + 0.4, ROAD - 0.4]) { v.set(px[i] + tz[i] * lat, py[i] + 0.1, pz[i] - tx[i] * lat); q.setFromEuler(e.set(0, Math.atan2(tx[i], tz[i]), 0)); s.set(1, 1, SP / 3.2 * 1.05); m4.compose(v, q, s); dash.setMatrixAt(dc++, m4); } s.set(1, 1, 1);
    dash.count = dc; add(dash); }
  // amber road studs along lane lines
  const ns = Math.floor(LEN / 7); const stud = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.07, 0.3), new THREE.MeshBasicMaterial({ color: 0xffb020 }), ns * 3); let sn = 0;
  for (let k = 0; k < ns; k++) { const i = Math.floor(k / ns * NN) % NN; for (const lat of [-ROAD + 0.55, 0, ROAD - 0.55]) { v.set(px[i] + tz[i] * lat, py[i] + 0.09, pz[i] - tx[i] * lat); q.setFromEuler(e.set(0, Math.atan2(tx[i], tz[i]), 0)); m4.compose(v, q, s); stud.setMatrixAt(sn++, m4); } }
  stud.count = sn; add(stud);
  // blue gantry signs over the road
  const txts = [['الدائري الأوسطي', 'المعادي ← المنيب'], ['طريق الإسماعيلية', 'العاشر من رمضان'], ['الدائري', 'السلام ← شبرا'], ['الدائري', 'المحور ← أكتوبر']]; const ng = Math.max(3, Math.floor(LEN / 420));
  for (let k = 0; k < ng; k++) { const i = Math.floor((k + 0.5) / ng * NN) % NN; const yaw = Math.atan2(tx[i], tz[i]); const w = (BARR + 1.4) * 2;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.5, roughness: 0.5 })); beam.position.set(px[i], py[i] + 7.4, pz[i]); beam.rotation.y = yaw; add(beam);
    for (const sd of side2) { const pl = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7.6, 0.5), beam.material); pl.position.set(px[i] + tz[i] * (w / 2) * sd, py[i] + 3.8, pz[i] - tx[i] * (w / 2) * sd); pl.rotation.y = yaw; add(pl); }
    const t = txts[k % txts.length]; const sg = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.8), new THREE.MeshBasicMaterial({ map: gantryTex(t[0], t[1]) })); sg.position.set(px[i] - tx[i] * 0.3, py[i] + 9.2, pz[i] - tz[i] * 0.3); sg.rotation.y = yaw + Math.PI; add(sg); }
  // lit apartment blocks
  const wt = windowsTex(); const nb = 70;
  for (let t = 0, c = 0; t < nb * 8 && c < nb; t++) { const i = (rnd() * NN) | 0, sd = rnd() < 0.5 ? -1 : 1, lat = 34 + rnd() * 70; const x = px[i] + tz[i] * lat * sd, z = pz[i] - tx[i] * lat * sd; const [ni, d] = nearest(x, z, -1); if (d < 28) continue;
    const w = 12 + rnd() * 10, dp = 10 + rnd() * 8, h = 22 + rnd() * 34; const g = new THREE.BoxGeometry(w, h, dp); const uv = g.attributes.uv; for (let a = 0; a < uv.count; a++) uv.setXY(a, uv.getX(a) * w / 12, uv.getY(a) * h / 20);
    const wallC = [0x6a6258, 0x58606a, 0x6a5c5a, 0x5a625a][(rnd() * 4) | 0]; const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: wallC, emissiveMap: wt, emissive: 0xffffff, emissiveIntensity: 1.6, map: wt })); m.position.set(x, groundH(x, z, ni, d) + h / 2 - 0.3, z); m.rotation.y = Math.atan2(tx[i], tz[i]) + (rnd() - 0.5) * 0.2; add(m); c++; }
}

/* ---------- chevron warning signs (green-bordered) on curve outsides, guardrail along the outer edge ---------- */
function chevTex(dir) { const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#1f7a3a'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#ffd400'; g.fillRect(8, 8, 240, 112); g.strokeStyle = '#111'; g.lineWidth = 14; g.lineJoin = 'miter'; for (const ox of [-34, 34]) { g.beginPath(); g.moveTo(128 + ox - dir * 26, 24); g.lineTo(128 + ox + dir * 26, 64); g.lineTo(128 + ox - dir * 26, 104); g.stroke(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
function crowdStandInTex() { // four cells of simple fans, the same 2x2 layout as the atlas, so a missing atlas still shows a stand
  const c = document.createElement('canvas'); c.width = 512; c.height = 512; const g = c.getContext('2d');
  g.clearRect(0, 0, 512, 512);
  let sd = 11; const r = () => { sd = (sd * 16807) % 2147483647; return (sd - 1) / 2147483646; };
  const shirt = ['#b8332c', '#e8e2d6', '#3c4a5a', '#8a3f2a', '#d9c58a'];
  for (let cell = 0; cell < 4; cell++) {
    const ox = (cell % 2) * 256, oy = (cell >> 1) * 256;
    for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) {
      const x = ox + 46 + col * 82 + (r() - 0.5) * 10, y = oy + 120 + row * 44, hh = 62 - row * 8;
      g.fillStyle = shirt[(r() * shirt.length) | 0];
      g.beginPath(); g.ellipse(x, y, hh * 0.34, hh * 0.5, 0, 0, 6.284); g.fill();
      g.fillStyle = '#c99a6e';
      g.beginPath(); g.arc(x, y - hh * 0.52, hh * 0.17, 0, 6.284); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/* ---------- the crowd photographs: fetched only once the player is racing, never at start-up ---------- */
const crowdTex = { day: null, night: null, front: null };
const crowdLoad = {};
const crowdWait = {};      /* key -> [resolve] for whoever is waiting on that plate */
const crowdFail = {};      /* key -> true once the request came back empty: a failed plate must never hold the race */
function crowdSettle(key) { const w = crowdWait[key]; if (!w) return; delete crowdWait[key]; w.forEach((f) => { try { f(); } catch (e) { } }); }
function crowdReady(key) {   /* resolves when the plate is really here, or when its request failed */
  if (crowdTex[key] || crowdFail[key]) return Promise.resolve();
  return new Promise((res) => { (crowdWait[key] = crowdWait[key] || []).push(res); crowdFetch(key); });
}
const crowdLive = { wall: null, front: null };
let crowdWantKey = 'day', crowdFetched = false;
function crowdWallStandIn() { // the stand wears this until the photograph lands: rows of simple fans, no request
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#241f1c'; g.fillRect(0, 0, 256, 96);
  const SK = ['#e9bb92', '#d7a273', '#c08756', '#a06f43', '#7d5330'];
  const SH = ['#ce1126', '#ffffff', '#2f2f2f', '#0f7a3c', '#3a4a6a', '#8a1538'];
  for (let y = 0; y < 4; y++) for (let i = 0; i < 40; i++) {
    const x = i * 6.4 + Math.random() * 4, yy = 10 + y * 22 + Math.random() * 4;
    g.fillStyle = SH[(Math.random() * SH.length) | 0]; g.fillRect(x, yy, 4, 10);
    g.fillStyle = SK[(Math.random() * SK.length) | 0]; g.beginPath(); g.arc(x + 2, yy - 2, 2, 0, 6.283); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.MirroredRepeatWrapping; return t;
}
function crowdFrontStandIn() { // empty and see-through, so the knots simply appear when the cut-out lands
  const c = document.createElement('canvas'); c.width = c.height = 2;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function crowdApply() {
  if (crowdLive.wall && crowdTex[crowdWantKey]) { crowdLive.wall.forEach((m) => { m.map = crowdTex[crowdWantKey]; m.needsUpdate = true; }); }
  if (crowdLive.front && crowdTex.front) { crowdLive.front.map = crowdTex.front; crowdLive.front.needsUpdate = true; }
}
function crowdFetch(key) {
  if (crowdLoad[key] || crowdTex[key]) return;
  crowdLoad[key] = true;
  const url = key === 'front' ? 'racing/fx/fans/frontrow.png' : 'racing/fx/fans/crowd-' + key + '.jpg';
  new THREE.TextureLoader().load(url, (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.MirroredRepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;   // mirrored: the loop never shows a seam
    t.anisotropy = MAXANI;
    crowdTex[key] = t;
    crowdApply();
    crowdSettle(key);
  }, undefined, () => { crowdFail[key] = true; crowdSettle(key); });
}
function crowdPhotos() { crowdFetch(crowdWantKey); crowdFetch('front'); }
function buildCrowd() { // stepped stand behind each barrier, crowd instanced on the tiers
  const FAN = { egypt: 'eg', saudi: 'sa', uae: 'ae', qatar: 'qa', kuwait: 'kw', jordan: 'jo', morocco: 'ma', palestine: 'ps', lebanon: 'lb' };
  const code = FAN[ENV.flag === undefined ? S.env : (({ eg: 'egypt', sa: 'saudi', ae: 'uae', qa: 'qatar', kw: 'kuwait', jo: 'jordan', ma: 'morocco', ps: 'palestine', lb: 'lebanon' })[ENV.flag] || S.env)] || null;
  crowd.length = 0;
  if (!code) return;
  // eight shallow steps instead of four deep ones: a person is 1.75 tall, so a 0.55 rise shows each row's head
  // and shoulders above the row in front and the stand reads as rows going back, which is what a grandstand is
  const TIERS = 5, RISE = 0.50, DEPTH = 1.5, BASE = BARR + 3.4;   // five lower steps instead of eight: the stand tops out around four metres instead of six, so the country's landmark clears the crowd instead of being eaten by it
  // the colours of the plate's flag, spread unevenly across the people in the stand so it reads as a
  // real crowd in national colours: [colour, share of 100]. The tint multiplies the atlas art, so the
  // whites of the art take the colour and the shading survives.
  const CROWD_COLS = {
    eg: [0xffffff, 0xce1126, 0x2f2f2f],
    sa: [0xffffff, 0x0f7a3c, 0xdfe9e0],
    ae: [0xffffff, 0xce1126, 0x0f7a3c, 0x2f2f2f],
    qa: [0xffffff, 0x8a1538, 0xe6d3d8],
    kw: [0xffffff, 0xce1126, 0x2f2f2f, 0x0f7a3c],
    jo: [0xffffff, 0x2f2f2f, 0x0f7a3c, 0xce1126],
    ma: [0xffffff, 0xc1272d, 0x0f7a3c],
    ps: [0x2f2f2f, 0xffffff, 0x0f7a3c, 0xce1126],
    lb: [0xffffff, 0xee161f, 0x00a651]
  };

  // the structure: a stepped tier of concrete so there is depth between the barrier and the crowd
  const pos = [], idx = [];
  let vn = 0;
  const quad = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz) => {
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    idx.push(vn, vn + 1, vn + 2, vn, vn + 2, vn + 3); vn += 4;
  };
  for (const sd of [-1, 1]) {
    for (let i = 0; i < NN; i++) {
      const i2 = (i + 1) % NN;
      for (let k = 0; k < TIERS; k++) {
        const l0 = (BASE + k * DEPTH) * sd, l1 = (BASE + (k + 1) * DEPTH) * sd;
        const y0 = k * RISE, y1 = (k + 1) * RISE;
        const ax = px[i] + tz[i] * l0, az = pz[i] - tx[i] * l0, ay = py[i] + y0;
        const bx = px[i2] + tz[i2] * l0, bz = pz[i2] - tx[i2] * l0, by = py[i2] + y0;
        const cx = px[i2] + tz[i2] * l0, cz = pz[i2] - tx[i2] * l0, cy = py[i2] + y1;
        const dx = px[i] + tz[i] * l0, dz = pz[i] - tx[i] * l0, dy = py[i] + y1;
        quad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
        const ex = px[i] + tz[i] * l1, ez = pz[i] - tx[i] * l1;
        const fx = px[i2] + tz[i2] * l1, fz = pz[i2] - tx[i2] * l1;
        quad(dx, dy, dz, cx, cy, cz, fx, py[i2] + y1, fz, ex, py[i] + y1, ez);
        if (k === TIERS - 1) {
          const lw = (BASE + (k + 1) * DEPTH) * sd;
          const wx = px[i] + tz[i] * lw, wz = pz[i] - tx[i] * lw;
          const wx2 = px[i2] + tz[i2] * lw, wz2 = pz[i2] - tx[i2] * lw;
          quad(wx, py[i] + y1, wz, wx2, py[i2] + y1, wz2, wx2, py[i2] + y1 + 0.85, wz2, wx, py[i] + y1 + 0.85, wz);
        }
      }
    }
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  sg.setIndex(idx); sg.computeVertexNormals();
  const stand = new THREE.Mesh(sg, new THREE.MeshLambertMaterial({ color: 0xc9c3b8, side: THREE.DoubleSide }));
  stand.frustumCulled = false; trackGroup.add(stand);
  /* The crowd is photographic now. Each side of the track gets one continuous wall of fans standing on the
     front of the stand and following its curve, so the whole grandstand costs two draw calls and a few
     thousand triangles, and the player's own cut-out knot of front-row fans is one more, only at the
     barrier where the camera can read faces. The band tiles with a mirrored repeat, so the loop has no
     seam, and it is mipmapped and anisotropic so the far rows stay clean instead of shimmering.
     Nothing here is fetched at start-up. The wall wears a canvas stand-in that exists the moment this
     runs, and the photograph is put on the material when it lands, after the menu and after the race
     starts: a texture swap, no geometry change, no layout shift, no rebuild. */
  crowdWantKey = (ENV && ENV.night) ? 'night' : 'day';
  /* Rows behind rows. The stand is four bands of crowd stepping back and up from the barrier, each band
     taken from a different row of the photograph, each one further away and dimmer, so the eye reads a
     packed grandstand receding upward instead of one flat strip. Every band has its own repeat length and
     its own phase, and every segment carries its own brightness, so no two neighbours are the same piece
     of crowd and the tiling never lines up. All four bands share one mirrored texture, so the loop has no
     seam, and the whole stand is eight meshes and a few thousand triangles. */
  // the photograph holds three rows of fans with a railing between them (measured: rows at v 0.02-0.30,
  // 0.35-0.63 and 0.70-0.99), so each band takes one whole row and none of the railings
  // the photograph holds three rows of fans with a railing between them (measured: rows at v 0.02-0.30,
  // 0.35-0.63 and 0.70-0.99), so every band takes one whole row and none of the railings
  const ROW = [[0.02, 0.30], [0.35, 0.63], [0.70, 0.99]];
  const BANDS = []; // [lateral, rise, height, v0, v1, brightness, repeat metres, phase, segment step]
  for (let k = 0; k < 9; k++) {
    const r = ROW[k % 3];
    BANDS.push([
      0.30 + k * 0.95,                 // stepping back from the barrier
      k * 0.66,                        // and up, a third of a person per row
      1.34 - k * 0.05,                 // each row a little shorter, so the stack reads as receding
      r[0], r[1],
      Math.max(0.5, 1.00 - k * 0.062), // dimmer with distance
      21.0 + k * 2.9,                  // every band its own repeat length,
      (k * 0.37) % 1,                  // and its own phase, so no two rows line up
      [1, 1, 2, 2, 3, 3, 4, 4, 5][k]   // coarser geometry the further back it sits, to hold the triangle count
    ]);
  }
  const jitter = (i) => { const x = Math.sin(i * 12.9898) * 43758.5453; return 0.93 + (x - Math.floor(x)) * 0.14; };
  const wallMat = new THREE.MeshBasicMaterial({ map: crowdWallStandIn(), side: THREE.DoubleSide, fog: true, vertexColors: true });
  /* all nine rows are merged into one geometry per side, so a stadium bowl of nine tiers still costs two
     draw calls in total, and the far rows are built at a coarser step because the curve does not need it */
  const wallGeo = (sd) => {
    const pos = [], uv = [], col = [], idx = [];
    let vn = 0;
    for (const [lat0, rise, H, v0, v1, br, period, phase, step] of BANDS) {
      const lat = (BASE + lat0) * sd;
      const rows = [];
      let d = 0;
      for (let i = 0; i < NN; i++) {
        d += SP;
        if (i % step) continue;
        const a2 = i % NN;
        const x = px[a2] + tz[a2] * lat, z = pz[a2] - tx[a2] * lat, y = py[a2] + rise;
        pos.push(x, y, z, x, y + H, z);
        const u = (d / period) + phase;
        uv.push(u, v0, u, v1);
        const j = jitter(i) * br;              // per segment, so the repeat never reads as a repeat
        col.push(j, j, j, j * 0.86, j * 0.86, j * 0.86);
        rows.push(vn); vn += 2;
      }
      for (let n = 0; n + 1 < rows.length; n++) { const o = rows[n]; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    return g;
  };
  const wallMats = [wallMat];
  for (const sd of [-1, 1]) {
    const wall = new THREE.Mesh(wallGeo(sd), wallMat);
    wall.frustumCulled = false; wall.renderOrder = 2; trackGroup.add(wall);
  }
  // the front row: the player's cut-out knots, one every thirty-odd metres at the barrier, alternating the
  // two groups in the image, only where they can be read
  const frontMat = new THREE.MeshBasicMaterial({ map: crowdFrontStandIn(), transparent: false, alphaTest: 0.42, side: THREE.DoubleSide, fog: true, depthWrite: true });
  const knots = [];
  { let d = 0; for (let i = 0; i < NN; i++) { d += SP; if (d > 34) { d = 0; knots.push(i); } } }
  const frontGeo = (half) => {
    const g = new THREE.PlaneGeometry(4.2, 1.58);
    g.translate(0, 0.79, 0);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, half + uv.getX(i) * 0.5);
    return g;
  };
  const knotPos = [];
  const frontMeshes = [0, 1].map((half) => {
    const list = knots.filter((_, n) => n % 2 === half);
    const m = new THREE.InstancedMesh(frontGeo(half), frontMat, Math.max(1, list.length));
    list.forEach((i, n) => {
      const sd = (n % 2) ? 1 : -1;
      const lat = (BARR + 0.95) * sd;
      _cv.set(px[i] + tz[i] * lat, py[i] + 0.52, pz[i] - tx[i] * lat);
      const yaw = Math.atan2(tx[i], tz[i]) + (sd > 0 ? Math.PI : 0);
      _cq.setFromEuler(_ce.set(0, yaw, 0));
      _cs.set(1, 1, 1);
      _cm4.compose(_cv, _cq, _cs);
      m.setMatrixAt(n, _cm4);
      if (knotPos.length < 8) knotPos.push([+_cv.x.toFixed(2), +_cv.y.toFixed(2), +_cv.z.toFixed(2)]);
    });
    m.count = list.length; m.frustumCulled = false; m.renderOrder = 3; trackGroup.add(m);
    return m;
  });
  crowdLive.wall = wallMats; crowdLive.front = frontMat;
  crowdApply();
  crowd.push({ wall: wallMats[0], walls: wallMats.length, front: frontMat, knots: knots.length, knotPos });
}
const _cm4 = new THREE.Matrix4(), _cq = new THREE.Quaternion(), _ce = new THREE.Euler(), _cv = new THREE.Vector3(), _cs = new THREE.Vector3();
const crowdClock = { value: 0 };
function updateCrowd(t) {
  crowdClock.value = t;
  if (!crowdFetched) { crowdFetched = true; crowdPhotos(); }   // first frame of the first race: the menu never pays for it
}
function roadSigns(E) {
  const q = new THREE.Quaternion(), v = new THREE.Vector3(), s1 = new THREE.Vector3(1, 1, 1), m4 = new THREE.Matrix4(), e = new THREE.Euler();
  const spots = []; let last = -99; for (let i = 0; i < NN; i += 2) { if (cv[i] > 0.012 && i - last > 4) { const j = (i + 6) % NN; const dr = (tx[j] - tx[i]) * tz[i] + (tz[j] - tz[i]) * -tx[i]; spots.push([i, dr > 0 ? 1 : -1]); last = i; } }
  const mk = (dir) => new THREE.InstancedMesh(new THREE.PlaneGeometry(2.6, 1.3), new THREE.MeshBasicMaterial({ map: chevTex(dir), side: THREE.DoubleSide }), spots.length + 1);
  const mats = [mk(1), mk(-1)]; const cnt = [0, 0]; const poleG = new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6); poleG.translate(0, 1.2, 0); const poles = new THREE.InstancedMesh(poleG, new THREE.MeshLambertMaterial({ color: 0x9aa0a8 }), spots.length + 1);
  spots.forEach(([i, turn], n) => { const out = -turn; const lat = (BARR + 1.4) * out; const x = px[i] + tz[i] * lat, z = pz[i] - tx[i] * lat; const yaw = Math.atan2(tx[i], tz[i]) + Math.PI;
    q.setFromEuler(e.set(0, yaw, 0)); v.set(x, py[i], z); m4.compose(v, q, s1); poles.setMatrixAt(n, m4);
    v.set(x, py[i] + 2.4, z); m4.compose(v, q, s1); const k = turn > 0 ? 0 : 1; mats[k].setMatrixAt(cnt[k]++, m4); });
  poles.count = spots.length; poles.frustumCulled = false; trackGroup.add(poles); mats.forEach((m, k) => { m.count = cnt[k]; m.frustumCulled = false; trackGroup.add(m); });
  if (E.guard) { const rg = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.34, SP * 1.05), new THREE.MeshStandardMaterial({ color: 0xc9ced4, metalness: 0.7, roughness: 0.35 }), NN * 2); let rn = 0; for (let i = 0; i < NN; i++) for (const sd of [-1, 1]) { const lat = (BARR + 0.6) * sd; v.set(px[i] + tz[i] * lat, py[i] + 0.7, pz[i] - tx[i] * lat); q.setFromEuler(e.set(0, Math.atan2(tx[i], tz[i]), 0)); m4.compose(v, q, s1); rg.setMatrixAt(rn++, m4); } rg.count = rn; rg.frustumCulled = false; trackGroup.add(rg); }

}
function mergeGeos(list) {
  const pos = [], uv = [], idx = []; let off = 0;
  for (const g of list) { const gp = g.attributes.position, gu = g.attributes.uv; for (let i = 0; i < gp.count; i++) { pos.push(gp.getX(i), gp.getY(i), gp.getZ(i)); uv.push(gu.getX(i), gu.getY(i)); } const gi = g.index; for (let i = 0; i < gi.count; i++) idx.push(gi.getX(i) + off); off += gp.count; }
  const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); m.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); m.setIndex(idx); m.computeVertexNormals(); return m;
}
const pads = [];
window.__crowdInfo = () => {
  const g = crowd[0]; if (!g) return { people: 0 };
  return { wallTex: g.wall.map ? (g.wall.map.image ? (g.wall.map.image.src || 'canvas') : 'canvas') : 'none', frontTex: g.front.map ? (g.front.map.image ? (g.front.map.image.src || 'canvas') : 'canvas') : 'none', bands: g.walls, knots: g.knots, knotPos: g.knotPos, loaded: { day: !!crowdTex.day, night: !!crowdTex.night, front: !!crowdTex.front }, want: crowdWantKey };
};

/* ---------- particles ---------- */
class Particles {
  constructor(max, tex, additive) {
    this.max = max; this.head = 0; this.p = new Array(max);
    // one preallocated slot per particle, reused through a write index: the emit path allocates nothing and never shifts the array
    for (let i = 0; i < max; i++) this.p[i] = { x: 0, y: 0, z: 0, bx: 0, by: 0, bz: 0, vx: 0, vy: 0, vz: 0, life: 1, age: 0, s0: 0, s1: 0, r: 1, g: 1, b: 1, a: 1, drag: 0.9, isJet: false, jetAx: 0, jetAz: 0, jetW: 0, jetWob: 0, ph: 0, alive: false };
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.siz = new Float32Array(max); this.alp = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(this.siz, 1)); g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alp, 1));
    this.geo = g; this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, scale: { value: 600 } }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: 'attribute vec3 aCol;attribute float aSize;attribute float aAlpha;varying vec3 vC;varying float vA;uniform float scale;void main(){vC=aCol;vA=aAlpha;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=aSize*scale/-mv.z;gl_Position=projectionMatrix*mv;}',
      fragmentShader: 'uniform sampler2D map;varying vec3 vC;varying float vA;void main(){vec4 t=texture2D(map,gl_PointCoord);gl_FragColor=vec4(vC*t.rgb,t.a*vA);}',
    });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 5; scene.add(this.pts);
  }
  emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag) {
    const q = this.p[this.head]; this.head = (this.head + 1) % this.max;
    q.x = x; q.y = y; q.z = z; q.vx = vx; q.vy = vy; q.vz = vz; q.life = life; q.age = 0;
    q.s0 = s0; q.s1 = s1; q.r = r; q.g = g; q.b = b; q.a = a; q.drag = drag || 0.9;
    q.isJet = false; q.alive = true; return q;
  }
  // a jet particle keeps a base position and is displaced sideways by a profile over its life:
  // it opens fast off the nozzle, peaks around a third of life, then closes to a point at death
  emitJet(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, ax, az, w, wob) {
    const q = this.emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag);
    q.bx = x; q.by = y; q.bz = z; q.isJet = true; q.jetAx = ax; q.jetAz = az; q.jetW = w; q.jetWob = wob; q.ph = Math.random() * 6.283;
    return q;
  }
  update(dt) {
    let n = 0; const P = this.p;
    for (let i = 0; i < this.max; i++) {
      const q = P[i]; if (!q.alive) continue;
      q.age += dt; if (q.age >= q.life) { q.alive = false; continue; }
      const t = q.age / q.life; const d = Math.pow(q.drag, dt * 60); q.vx *= d; q.vy *= d; q.vz *= d;
      if (q.isJet) {
        q.bx += q.vx * dt; q.by += q.vy * dt; q.bz += q.vz * dt;
        // mild taper: open fast off the nozzle, hold the width through most of life, close only in the last fifth
        const pf = Math.min(1, t / 0.1) * (t > 0.8 ? Math.max(0, (1 - t) / 0.2) : 1); const wob = Math.sin(tAll * 4.2 + q.ph) * q.jetWob;
        q.x = q.bx + q.jetAx * (q.jetW * pf + wob); q.y = q.by; q.z = q.bz + q.jetAz * (q.jetW * pf + wob);
      } else { q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; }
      const fl = q.isJet ? 1 + 0.16 * Math.sin(tAll * 21 + q.ph) : 1;
      this.pos[n * 3] = q.x; this.pos[n * 3 + 1] = q.y; this.pos[n * 3 + 2] = q.z; this.col[n * 3] = q.r; this.col[n * 3 + 1] = q.g; this.col[n * 3 + 2] = q.b; this.siz[n] = lerp(q.s0, q.s1, t) * fl; this.alp[n] = q.a * (1 - t) * Math.min(1, t * 12) * (0.85 + 0.15 * fl); n++;
    }
    for (let i = n; i < this.max; i++) this.alp[i] = 0; // hidden
    this.geo.attributes.position.needsUpdate = this.geo.attributes.aCol.needsUpdate = this.geo.attributes.aSize.needsUpdate = this.geo.attributes.aAlpha.needsUpdate = true; this.geo.setDrawRange(0, Math.max(n, 1));
  }
}
const smokeTex = new THREE.TextureLoader().load('racing/fx/tyre-smoke.png'); smokeTex.colorSpace = THREE.SRGBColorSpace;
const smoke = new Particles(360, smokeTex, true); /* his tyre smoke, additive: its black background drops out */
const puffs = () => (/sand/.test((ENV && ENV.ground) || '') ? dustFx : smoke); /* sand tracks throw his dust, tarmac throws his tyre smoke */
/* his effect art: each sprite is painted on black, so it runs additively and the black drops out */
const fxTex = (u) => { const t = new THREE.TextureLoader().load(u); t.colorSpace = THREE.SRGBColorSpace; return t; };
const nitroFx = new Particles(700, fxTex('racing/fx/nitro-blob.png'), true);
const sparkFx = new Particles(160, fxTex('racing/fx/collision-sparks.png'), true);
const dustFx = new Particles(220, fxTex('racing/fx/desert-dust.png'), true);
const glow = new Particles(420, glowTex('rgba(255,255,255,1)', 'rgba(255,255,255,.5)'), true);

/* ---------- cars ---------- */
const CAR_FILES = ['red', 'yellow', 'green', 'purple', 'blue', 'white']; const CAR_NAMES = ['الأحمر', 'الأصفر', 'الأخضر', 'البنفسجي', 'الأزرق', 'الأبيض']; const CAR_HEX = ['#c8101a', '#f2b705', '#1f8f4a', '#6a2fb0', '#1565d8', '#eceff3'];
const CARSCALE = 0.86; const gltfLoader = new GLTFLoader(); { const dl = new DRACOLoader(); dl.setDecoderPath('racing/draco/'); gltfLoader.setDRACOLoader(dl); } const models = []; const vmodels = { kart: [], ferrari: [], concept: [] }; let tentsModel = null;
const loadGLB = (u, raw) => (raw ? Promise.resolve(u) : cu(u)).then((b) => new Promise((res, rej) => { gltfLoader.load(b, (g) => res(g.scene), undefined, rej); setTimeout(() => rej(new Error('timeout ' + u)), 60000); }));

/* Ferrari 458 (CC-BY 4.0, vicent091036 via three.js examples): baked + merged per material so each car is ~25 draw calls, wheels are separate pivots */
function prepareCars(scene0, hexes) {
  scene0.updateMatrixWorld(true);
  const wpos = {}; scene0.traverse((o) => { if (o.name && /^wheel_(fl|fr|rl|rr)$/.test(o.name)) wpos[o.name] = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld); });
  const flip = (wpos.wheel_fl.z < wpos.wheel_rl.z) ? -1 : 1; // want front at +z
  const rot = new THREE.Matrix4().makeRotationY(flip < 0 ? Math.PI : 0);
  const DROP = /^(steering|carpet|leather|interior_light|wipers|carbon_fibre_trim)/;
  const bodyParts = new Map(); const wheelParts = { fl: new Map(), fr: new Map(), rl: new Map(), rr: new Map() };
  const wc = {}; for (const k in wpos) wc[k.slice(6)] = wpos[k].clone().applyMatrix4(rot);
  scene0.traverse((o) => {
    if (!o.isMesh) return; let n = o, wk = null, drop = false; while (n && n !== scene0) { if (n.name && /^wheel_(fl|fr|rl|rr)$/.test(n.name)) wk = n.name.slice(6); if (n.name && DROP.test(n.name)) drop = true; n = n.parent; }
    if (drop) return; if (wk && /^(brake|nuts)$/.test(o.name)) { if (o.name === 'nuts') return; }
    const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); g.applyMatrix4(rot);
    for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal') g.deleteAttribute(a);
    if (wk) g.translate(-wc[wk].x, -wc[wk].y, -wc[wk].z);
    const M = wk ? wheelParts[wk] : bodyParts; const key = o.material.uuid; if (!M.has(key)) M.set(key, { mat: o.material, gs: [] }); M.get(key).gs.push(g);
  });
  const out = [];
  hexes.forEach((hex) => {
    const root = new THREE.Group(); const matCache = new Map();
    const mk = (M, parent) => { for (const { mat, gs } of M.values()) { let m = mat.clone(); if (mat.name === 'Body_Color') { m.color.set(hex); if (m.clearcoat !== undefined) { m.clearcoat = 1; m.clearcoatRoughness = 0.04; } m.metalness = 0.55; m.roughness = 0.32; } m.envMapIntensity = 0.75; const mesh = new THREE.Mesh(mergeGeometries(gs, false), m); mesh.castShadow = true; parent.add(mesh); } };
    mk(bodyParts, root);
    const names = { fl: 'wheel-front-left', fr: 'wheel-front-right', rl: 'wheel-back-left', rr: 'wheel-back-right' };
    for (const k of ['fl', 'fr', 'rl', 'rr']) { const piv = new THREE.Group(); piv.name = names[k]; piv.position.copy(wc[k]); mk(wheelParts[k], piv); root.add(piv); }
    out.push(root);
  });
  return out;
}


/* Khronos "Car Concept" (CC BY 4.0), textures reduced to 512 px and Draco-compressed (2.9 MB); baked per material like the Ferrari */
function prepareConcept(scene0, hexes) {
  scene0.updateMatrixWorld(true);
  const W = {}; scene0.traverse((o) => { if (/^Wheel(Front|Rear)[LR]$/.test(o.name)) W[o.name] = o; });
  const zf = (W.WheelFrontL.matrixWorld.elements[14] + W.WheelFrontR.matrixWorld.elements[14]) / 2, zr = (W.WheelRearL.matrixWorld.elements[14] + W.WheelRearR.matrixWorld.elements[14]) / 2;
  const flip = zf < zr ? -1 : 1; const rot = new THREE.Matrix4().makeRotationY(flip < 0 ? Math.PI : 0);
  const DROP = /^(Interior|Engine|BodyHoodInterior|BodyHoodUnder|BodyWindshieldWipers|License|Axles)/;
  const body = new Map(); const wh = {}; const wc = {};
  for (const k in W) { const b = new THREE.Box3(); W[k].traverse((o) => { if (o.isMesh) b.expandByObject(o); }); wc[k] = b.getCenter(new THREE.Vector3()).applyMatrix4(rot); wh[k] = new Map(); }
  scene0.traverse((o) => {
    if (!o.isMesh) return; let n = o, wk = null, drop = false; while (n && n !== scene0) { if (/^Wheel(Front|Rear)[LR]$/.test(n.name)) wk = n.name; if (DROP.test(n.name)) drop = true; n = n.parent; }
    if (drop) return; const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); g.applyMatrix4(rot);
    for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal' && a !== 'uv' && a !== 'uv1') g.deleteAttribute(a);
    if (wk) g.translate(-wc[wk].x, -wc[wk].y, -wc[wk].z);
    const M = wk ? wh[wk] : body; const key = (Array.isArray(o.material) ? o.material[0] : o.material).uuid; if (!M.has(key)) M.set(key, { mat: Array.isArray(o.material) ? o.material[0] : o.material, gs: [] }); M.get(key).gs.push(g);
  });
  const out = [];
  hexes.forEach((hex) => {
    const root = new THREE.Group();
    const mk = (M, parent) => { for (const { mat, gs } of M.values()) { let m = mat.clone(); const nm = mat.name || '';
      if (/^Paint 1/.test(nm)) { m.color.set(hex); m.map = null; m.metalness = 0.6; m.roughness = 0.28; m.clearcoat = 1; m.clearcoatRoughness = 0.03; }
      if (/^Glass/.test(nm) || m.transmission > 0) { m.transmission = 0; m.thickness = 0; m.transparent = true; m.opacity = 0.42; m.color = new THREE.Color(0x10151c); m.roughness = 0.03; m.metalness = 0.2; m.depthWrite = false; }
      m.iridescence = 0; m.envMapIntensity = 1.0; const gg = gs.map((g) => { for (const k of ['uv', 'uv1']) if (!g.attributes[k]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; }); const mesh = new THREE.Mesh(mergeGeometries(gg, false), m); mesh.castShadow = true; parent.add(mesh); } };
    mk(body, root);
    const names = { WheelFrontL: 'wheel-front-left', WheelFrontR: 'wheel-front-right', WheelRearL: 'wheel-back-left', WheelRearR: 'wheel-back-right' };
    for (const k in names) { const piv = new THREE.Group(); piv.name = names[k]; piv.position.copy(wc[k]); mk(wh[k], piv); root.add(piv); }
    out.push(root);
  });
  return out;
}

/* ---------- original cartoon karts, built from primitives (no external assets): glossy, chunky, outlined ---------- */
function buildKarts(hexes) {
  const OUT = new THREE.MeshBasicMaterial({ color: 0x140a24, side: THREE.BackSide });
  const toon = (hex) => new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.4, emissive: 0x180a20, emissiveIntensity: 0.5 });
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), SC = new THREE.Vector3();
  const part = (list, geo, [x, y, z], [sx, sy, sz], col, rot) => { const g = geo.clone(); g.deleteAttribute('uv'); const m = M4.compose(V.set(x, y, z), Q.setFromEuler(rot ? E.set(rot[0], rot[1], rot[2]) : E.set(0, 0, 0)), SC.set(sx, sy, sz)); g.applyMatrix4(m); const c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); list.push(g); };
  const SPH = new THREE.SphereGeometry(1, 20, 14), BOX = new THREE.BoxGeometry(1, 1, 1), CYL = new THREE.CylinderGeometry(1, 1, 1, 18);
  const outline = (gs, k) => { const o = mergeGeometries(gs.map((g) => g.clone()), false); const P = o.attributes.position, N = o.attributes.normal; for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i) + N.getX(i) * k, P.getY(i) + N.getY(i) * k, P.getZ(i) + N.getZ(i) * k); return o; };
  const out = [];
  hexes.forEach((hex, ci) => {
    const C = new THREE.Color(hex), A = new THREE.Color(hex).offsetHSL(0.5, 0, 0).lerp(new THREE.Color('#ffffff'), 0.35); const acc = ['#ffe14a', '#ffffff', '#ffe14a', '#7ff0ff', '#ffe14a', '#ff4a4a'][ci % 6]; const DK = '#1c1630'; const body = [];
    part(body, SPH, [0, 0.38, 0], [0.9, 0.2, 1.8], DK);
    part(body, SPH, [0, 0.78, -0.1], [0.82, 0.46, 1.6], C);
    part(body, SPH, [0, 0.62, 1.3], [0.66, 0.32, 0.85], C);
    part(body, SPH, [0, 0.79, -0.1], [0.13, 0.47, 1.62], acc);
    part(body, SPH, [0, 0.66, 1.31], [0.13, 0.33, 0.87], acc);
    for (const sx of [-1, 1]) { part(body, SPH, [sx * 0.9, 0.62, -0.05], [0.3, 0.3, 0.95], acc); part(body, SPH, [sx * 0.42, 0.72, 1.82], [0.15, 0.15, 0.1], '#fff6c0'); part(body, CYL, [sx * 0.4, 0.62, -1.86], [0.14, 0.34, 0.14], '#9aa0b4', [Math.PI / 2, 0, 0]); part(body, BOX, [sx * 0.52, 1.0, -1.62], [0.09, 0.62, 0.12], DK); }
    part(body, BOX, [0, 0.42, 2.0], [1.7, 0.1, 0.42], acc);
    part(body, BOX, [0, 1.32, -1.65], [2.0, 0.1, 0.5], acc); part(body, BOX, [0, 1.36, -1.65], [2.0, 0.04, 0.52], C);
    part(body, SPH, [0, 1.06, -0.45], [0.5, 0.25, 0.55], DK);
    part(body, SPH, [0, 1.2, -0.38], [0.3, 0.3, 0.26], '#f7f7ff'); // torso
    part(body, SPH, [0, 1.62, -0.3], [0.3, 0.3, 0.3], '#f1c08a'); // head
    part(body, SPH, [0, 1.7, -0.34], [0.35, 0.32, 0.36], acc); // helmet
    part(body, SPH, [0, 1.62, -0.06], [0.28, 0.12, 0.12], '#15122a'); // visor
    for (const sx of [-1, 1]) part(body, SPH, [sx * 0.3, 1.25, 0.1], [0.11, 0.11, 0.11], '#f1c08a');
    const bg = mergeGeometries(body, false); const root = new THREE.Group(); const bm = new THREE.Mesh(bg, toon()); bm.castShadow = true; root.add(bm); root.add(new THREE.Mesh(outline(body, 0.04), OUT));
    const names = [['wheel-front-left', -1, 1.25, 0.47], ['wheel-front-right', 1, 1.25, 0.47], ['wheel-back-left', -1, -1.1, 0.56], ['wheel-back-right', 1, -1.1, 0.56]];
    for (const [nm, sx, z, r] of names) {
      const w = []; const hw = r > 0.5 ? 0.3 : 0.25;
      part(w, CYL, [0, 0, 0], [r, hw, r], '#16121f', [0, 0, Math.PI / 2]); part(w, CYL, [sx * hw * 0.35, 0, 0], [r * 0.58, hw * 0.9, r * 0.58], '#e9ecf5', [0, 0, Math.PI / 2]); part(w, CYL, [sx * hw * 0.8, 0, 0], [r * 0.3, hw * 0.4, r * 0.3], acc, [0, 0, Math.PI / 2]);
      for (let k = 0; k < 4; k++) part(w, BOX, [sx * hw * 1.0, 0, 0], [0.04, r * 0.1, r * 1.0], '#1c1630', [k * Math.PI / 4, 0, 0]);
      const piv = new THREE.Group(); piv.name = nm; piv.position.set(sx * (1.06 + (r > 0.5 ? 0.04 : 0)), r, z); const wm = new THREE.Mesh(mergeGeometries(w, false), toon()); wm.castShadow = true; piv.add(wm); piv.add(new THREE.Mesh(outline(w, 0.035), OUT)); root.add(piv);
    }
    root.userData = { sc: 0.95, tail: [0.0, 0.8, -1.95], tailX: 0.62, flame: 1.95 };
    out.push(root);
  });
  return out;
}

/* ---------- environments: Poly Haven CC0 HDRI sky + CC0 photo textures, Kenney Nature Kit (CC0) trees/rocks ---------- */
const ENVS = {
  forest: { label: 'غابة', bg: 'bg-forest.jpg', sky: 'sky-forest.hdr', ground: 'grass.jpg', shoulder: 'gravel.jpg', tint: 0xcfe6b0, near: 0xb8a67a, alt: 0x8aa860, far: 0x7c8470, exp: 0.9, sunI: 3.0, sunC: 0xfff2dc, hemiS: 0xcfe2ff, hemiG: 0x56603a, hemiI: 0.7, fogK: 1.0, fogN: 130, fogF: 1000, dens: 3.0, amp: 1,
    leaf: [0x3c6b2a, 0x4a7a30, 0x2f5a28], leafDark: [0x24472a, 0x2c5430], bark: 0x4a3626,
    trees: [],
    rocks: [['rock_largeA', 1.5, 4], ['rock_largeC', 1.5, 4], ['stone_largeB', 1.2, 3], ['log', 1.5, 3]] },
  desert: { label: 'صحراء', bg: 'bg-desert.jpg', sky: 'sky-desert.hdr', ground: 'sand.jpg', shoulder: 'sand.jpg', tint: 0xf0d8b0, near: 0xd2bc90, alt: 0xe8b078, far: 0xc4906a, exp: 1.0, sunI: 3.4, sunC: 0xfff0d0, hemiS: 0xd8e6ff, hemiG: 0xb08a58, hemiI: 0.75, fogK: 1.0, fogN: 160, fogF: 1250, dens: 1.3, amp: 0.55,
    leaf: [0x6a8a4a, 0x587a3e], leafDark: [0x4a6a38], bark: 0x7a5c3a,
    trees: [],
    rocks: [['rock_largeA', 2, 6], ['rock_largeB', 2, 6], ['rock_largeC', 2, 6], ['rock_tallA', 3, 7], ['stone_largeB', 1.5, 3.5]] },
  country: { label: 'ريف', bg: 'bg-country.jpg', sky: 'sky-country.hdr', ground: 'grass.jpg', shoulder: 'gravel.jpg', tint: 0xd8f0b8, near: 0xb8b090, alt: 0x9ab860, far: 0x8a9a70, exp: 0.95, sunI: 3.0, sunC: 0xfff4e0, hemiS: 0xcfe2ff, hemiG: 0x6a7a40, hemiI: 0.8, fogK: 1.0, fogN: 160, fogF: 1100, dens: 0.8, amp: 0.7,
    leaf: [0x4a7a30, 0x5a8a38], leafDark: [0x2f5a28], bark: 0x4a3626,
    trees: [],
    rocks: [['rock_largeA', 1.2, 3], ['stone_largeB', 1.2, 2.5]] },
  town: { label: 'مدينة', bg: 'bg-town.jpg', sky: 'sky-town.hdr', ground: 'grass.jpg', shoulder: 'gravel.jpg', tint: 0xc8dcb0, near: 0xa8a894, alt: 0x9ab070, far: 0x8a9488, exp: 0.95, sunI: 3.0, sunC: 0xfff4e8, hemiS: 0xcfe2ff, hemiG: 0x707a58, hemiI: 0.8, fogK: 1.0, fogN: 160, fogF: 1100, dens: 0.35, amp: 0.4, bld: 3,
    leaf: [0x4a7a30, 0x5a8a38], leafDark: [0x2f5a28], bark: 0x4a3626,
    trees: [],
    rocks: [['stone_largeB', 1, 2]] },
  farm: { label: 'مزارع', bg: 'bg-farm.jpg', sky: 'sky-farm.hdr', ground: 'grass.jpg', shoulder: 'gravel.jpg', tint: 0xe0d890, near: 0xb8a878, alt: 0xb0a860, far: 0x9a9a60, exp: 0.95, sunI: 2.6, sunC: 0xffd8a8, hemiS: 0xcfe2ff, hemiG: 0x7a7040, hemiI: 0.8, fogK: 1.0, fogN: 160, fogF: 1100, dens: 0.3, amp: 0.12, bld: 2,
    leaf: [0x4a7a30], leafDark: [0x2f5a28], bark: 0x4a3626, trees: [],
    rocks: [['stone_largeB', 1.2, 2.5], ['rock_largeA', 1.2, 2.5]] },
  coast: { label: 'ساحل', bg: 'bg-coast.jpg', sky: 'sky-coast.hdr', ground: 'sand.jpg', shoulder: 'sand.jpg', tint: 0xf2e4c8, near: 0xe0d0a8, alt: 0xd8c090, far: 0xb8a888, exp: 1.0, sunI: 2.4, sunC: 0xffc890, hemiS: 0xd0dcff, hemiG: 0xa89070, hemiI: 0.85, fogK: 1.0, fogN: 160, fogF: 1100, dens: 0.12, amp: 0.25, sea: 1, seaC: 0x2d6f8a,
    leaf: [0x6a8a4a], leafDark: [0x4a6a38], bark: 0x5a4636, trees: [],
    rocks: [['rock_largeA', 1.5, 4], ['rock_largeC', 1.5, 4], ['stone_largeB', 1.2, 3]] },
  night: { wet: 1, label: 'دائري ليلي', bg: 'bg-night.jpg', sky: 'sky-night.hdr', ground: 'grass.jpg', shoulder: 'gravel.jpg', tint: 0x5a6a58, near: 0x4a4a48, alt: 0x4a5a48, far: 0x30363c, exp: 1.0, sunI: 0.9, sunC: 0x8fa8ff, hemiS: 0x4a60a0, hemiG: 0x20242c, hemiI: 0.9, fogK: 1.0, fogN: 120, fogF: 1100, dens: 0.15, amp: 0.25, bld: 3, night: 1,
    leaf: [0x2a4a28], leafDark: [0x1a3a20], bark: 0x3a2a20, trees: [],
    rocks: [['stone_largeB', 1, 2]] },
  mountain: { label: 'جبل', bg: 'bg-mountain.jpg', sky: 'sky-mountain.hdr', ground: 'sand.jpg', shoulder: 'gravel.jpg', tint: 0xd8c8a0, near: 0xb8a888, alt: 0xa89870, far: 0x9a8a70, exp: 0.95, sunI: 2.8, sunC: 0xffd8b0, hemiS: 0xcfe0ff, hemiG: 0x8a7a58, hemiI: 0.8, fogK: 1.0, fogN: 150, fogF: 1000, dens: 0.8, amp: 1.7,
    leaf: [0x6a8a4a], leafDark: [0x4a6a38], bark: 0x7a5c3a, trees: [],
    rocks: [['rock_largeA', 2, 6], ['rock_largeB', 2, 6], ['rock_largeC', 2, 6], ['rock_tallA', 3, 7], ['stone_largeB', 1.5, 3.5]] },
  ringsunset: { wet: 1, label: 'دائري غروب', bg: 'bg-ringsunset.jpg', sky: 'sky-ringsunset.hdr', ground: 'grass.jpg', shoulder: 'gravel.jpg', tint: 0xb89a80, near: 0x9a8a78, alt: 0x8a7a68, far: 0x7a6a64, exp: 1.0, sunI: 2.6, sunC: 0xffa860, hemiS: 0xffc8a0, hemiG: 0x6a5048, hemiI: 0.9, fogK: 1.0, fogN: 140, fogF: 1100, dens: 0.15, amp: 0.25, bld: 3, ring: 1,
    leaf: [0x6a7a40], leafDark: [0x4a5a30], bark: 0x4a3626, trees: [], rocks: [['stone_largeB', 1, 2]] },
  storm: { wet: 1, label: 'ريف عاصف', bg: 'bg-storm.jpg', sky: 'sky-storm.hdr', ground: 'grass.jpg', shoulder: 'gravel.jpg', tint: 0xb8d0a0, near: 0xa8a890, alt: 0x88a860, far: 0x7a8a70, exp: 0.85, sunI: 1.6, sunC: 0xffe8c8, hemiS: 0xb8c8e8, hemiG: 0x5a6a40, hemiI: 0.8, fogK: 1.0, fogN: 140, fogF: 1000, dens: 0.8, amp: 0.9, guard: 1,
    leaf: [0x3f6a2c, 0x4a7a30], leafDark: [0x2a4a24], bark: 0x4a3626, trees: [], rocks: [['rock_largeA', 1.2, 3], ['stone_largeB', 1.2, 2.5]] },
  alpine: { label: 'جبال ذهبية', bg: 'bg-alpine.jpg', sky: 'sky-alpine.hdr', ground: 'grass.jpg', shoulder: 'gravel.jpg', tint: 0xfff0b8, near: 0xe8d8a8, alt: 0xd0c070, far: 0x9a8a68, exp: 0.95, sunI: 3.4, sunC: 0xffc078, hemiS: 0xc8d8ff, hemiG: 0x8a7a48, hemiI: 0.75, fogK: 1.0, fogN: 160, fogF: 1100, dens: 0.9, amp: 1.2,
    leaf: [0x3a6a30], leafDark: [0x254a26], bark: 0x4a3626, trees: [], rocks: [['rock_largeA', 2, 5], ['rock_largeB', 2, 5], ['rock_tallA', 3, 6]] },
  highland: { label: 'مرتفعات الغروب', bg: 'bg-highland.jpg', sky: 'sky-highland.hdr', ground: 'grass.jpg', shoulder: 'gravel.jpg', tint: 0xc0a888, near: 0xa89478, alt: 0x8a7a58, far: 0x7a6a5a, exp: 1.0, sunI: 2.2, sunC: 0xffb078, hemiS: 0xb8b8e0, hemiG: 0x5a4a38, hemiI: 0.85, fogK: 1.0, fogN: 150, fogF: 1050, dens: 0.4, amp: 1.0,
    leaf: [0x5a6a30], leafDark: [0x3a4a28], bark: 0x4a3626, trees: [], rocks: [['rock_largeA', 1.5, 4], ['stone_largeB', 1.2, 3]] },
  bright: { label: 'صحراء الطريق السريع', bg: 'bg-bright.jpg', sky: 'sky-bright.hdr', ground: 'sand.jpg', shoulder: 'sand.jpg', tint: 0xf0d8b0, near: 0xd2bc90, alt: 0xe8b078, far: 0xc4906a, exp: 1.0, sunI: 3.6, sunC: 0xfff0d0, hemiS: 0xcfe0ff, hemiG: 0xb08a58, hemiI: 0.8, fogK: 1.0, fogN: 180, fogF: 1300, dens: 0.6, amp: 0.5, chev: 1,
    leaf: [0x6a8a4a], leafDark: [0x4a6a38], bark: 0x7a5c3a, trees: [],
    rocks: [['rock_largeA', 2, 6], ['rock_largeB', 2, 6], ['rock_tallA', 3, 7], ['stone_largeB', 1.5, 3.5]] },
  sunset: { label: 'غروب', sky: 'sky-sunset.hdr', ground: 'grass.jpg', shoulder: 'gravel.jpg', tint: 0xd8c690, near: 0xc09a68, alt: 0x9a8a48, far: 0x7a6a58, exp: 1.0, sunI: 2.9, sunC: 0xffc690, hemiS: 0xbcd2ff, hemiG: 0x8a6a40, hemiI: 0.75, fogK: 1.0, fogN: 140, fogF: 1150, dens: 2.2, amp: 1,
    leaf: [0x4a6a2a, 0x7a8a2a, 0xa86a22], leafDark: [0x2f4a28], bark: 0x4a3626,
    trees: [],
    rocks: [['rock_largeA', 1.5, 4], ['rock_largeC', 1.5, 4], ['stone_largeB', 1.2, 3]] },
};
const COUNTRIES = { egypt: ['bright', 'مصر'], uae: ['sunset', 'الإمارات'], saudi: ['bright', 'السعودية'], kuwait: ['coast', 'الكويت'], qatar: ['desert', 'قطر'], jordan: ['mountain', 'الأردن'], morocco: ['highland', 'المغرب'] };
ENVS.palestine = { ...ENVS.sunset, label: 'فلسطين', th: 'sunset' };
ENVS.lebanon = { ...ENVS.coast, label: 'لبنان', th: 'coast' };
const CTRY_READY = ['egypt', 'uae', 'saudi', 'kuwait', 'qatar', 'jordan', 'morocco']; // countries whose landmark is built
for (const id of CTRY_READY) { const [base, label] = COUNTRIES[id]; ENVS[id] = { ...ENVS[base], label, landmark: id, th: base }; }
/* his country plates as the in-race backdrop for all nine */

/* per-country near field: kerbs, barriers, asphalt and ground tinted to that country, plus its flag on the barrier */
const PLATE_TINT = {
  egypt:     { flag: 'eg', kerbCol: 0xcf2027, barrCol: 0xf2eee2, barrCol2: 0xcf2027, roadCol: 0xe4dcd2, gravCol: 0xe8d3b4, terr1: 0xb9a173, terr2: 0xcbb184, terr3: 0x9c8a63, terr4: 0xb09468, bgZoom: 1 },
  saudi:     { flag: 'sa', kerbCol: 0x1f7a3f, barrCol: 0xf3f0e6, barrCol2: 0x1f7a3f, roadCol: 0xe0d8cf, gravCol: 0xe6cfae, terr1: 0xb59d70, terr2: 0xc8ae80, terr3: 0x998760, terr4: 0xad9166, bgZoom: 1.12 },
  uae:       { flag: 'ae', kerbCol: 0x2f8f4e, barrCol: 0xf4f1e8, barrCol2: 0xc1272d, roadCol: 0xded9d4, gravCol: 0xe7d2b6, terr1: 0xb6a075, terr2: 0xcab286, terr3: 0x9a8a66, terr4: 0xae9569, bgZoom: 1 },
  qatar:     { flag: 'qa', kerbCol: 0x8a1538, barrCol: 0xf6f2ea, barrCol2: 0x8a1538, roadCol: 0xe2dbd4, gravCol: 0xe9d2b0, terr1: 0xb9a173, terr2: 0xccb184, terr3: 0x9d8b64, terr4: 0xb0946a, bgZoom: 1 },
  kuwait:    { flag: 'kw', kerbCol: 0x1f7a3f, barrCol: 0xf1ece1, barrCol2: 0x1f7a3f, roadCol: 0xe6ded4, gravCol: 0xe8d1ae, terr1: 0xb7a072, terr2: 0xcbb083, terr3: 0x9b8963, terr4: 0xae9268, bgZoom: 1 },
  palestine: { flag: 'ps', kerbCol: 0x1f7a3f, barrCol: 0xf2efe6, barrCol2: 0x1f7a3f, roadCol: 0xe3dcd3, gravCol: 0xe7d0af, terr1: 0xb8a173, terr2: 0xcbaf83, terr3: 0x9c8a64, terr4: 0xaf9369, bgZoom: 1 },
  morocco:   { flag: 'ma', kerbCol: 0xc1272d, barrCol: 0xf4f0e6, barrCol2: 0xc1272d, roadCol: 0xe1d9d1, gravCol: 0xe6cda9, terr1: 0xb59c6d, terr2: 0xc9ad7e, terr3: 0x99865e, terr4: 0xac8f63, bgZoom: 1 },
  jordan:    { flag: 'jo', kerbCol: 0x1f7a3f, barrCol: 0xefeae0, barrCol2: 0x2a2a2a, roadCol: 0xe5ddd3, gravCol: 0xe9d2ae, terr1: 0xb9a274, terr2: 0xcdb285, terr3: 0x9d8b65, terr4: 0xb0946a, bgZoom: 1 },
  lebanon:   { flag: 'lb', kerbCol: 0xd21f2c, barrCol: 0xf5f2ea, barrCol2: 0xd21f2c, roadCol: 0xe0dad3, gravCol: 0xe7d0ae, terr1: 0xb7a072, terr2: 0xcbb083, terr3: 0x9b8963, terr4: 0xaf9368, bgZoom: 1 },
};
const PLATE_FILE = { uae: 'ae-src.jpg', qatar: 'qa-src.jpg', kuwait: 'kw-src.jpg', palestine: 'ps-src.jpg', morocco: 'ma-src.jpg', jordan: 'jo-src.jpg', lebanon: 'lb-src.jpg' };
const PHOTO_PRESET = { bg: null, pano: null, panoSkyTex: null, trees: [], rocks: [], bgFov: 96, bgYaw0: 0, panoSky: 0x7a9cc4, fogN: 210, fogF: 1000, exp: 1.0, sunI: 2.6, sunC: 0xffc98f, hemiS: 0xc8c0e0, hemiG: 0x9a6a42, hemiI: 0.75, tint: 0xd9b189, near: 0xcaa279 };
// measured horizon row per plate, read off the pixels. The eight composites are now cut at this row
// and use 1 (bottom edge); Egypt keeps the whole photo, so it keeps its own measured row.
const BG_HOR = { egypt: 0.563 };
// the eight composites are cut at their own horizon row: the plate carries sky and skyline only and
// its bottom edge is the horizon, so bgHorizon 1 pins that edge to the game horizon and the 3D ground
// owns everything below. Egypt keeps the whole photo, it is a track shot and reads right as it is.
for (const id of Object.keys(PLATE_FILE)) { ENVS[id] = { ...ENVS[id], ...PHOTO_PRESET, ...(PLATE_TINT[id] || {}), bgPhoto: 'src/' + id + '-skyp.webp', bgHorizon: 1 }; }
ENVS.saudi = { ...ENVS.saudi, ...PHOTO_PRESET, ...PLATE_TINT.saudi, pano: null, bgPhoto: 'src/saudi-skyp.webp', bgHorizon: 1 };
ENVS.egypt = { ...ENVS.egypt, ...PLATE_TINT.egypt, bg: null, pano: null, panoSkyTex: null, bgPhoto: 'src/egypt-sky-v2.webp', bgHorizon: BG_HOR.egypt, bgFov: 96, bgYaw0: 0, panoSky: 0x7a9cc4, fogN: 210, fogF: 1000, exp: 1.0, sunI: 2.6, sunC: 0xffc98f, hemiS: 0xc8c0e0, hemiG: 0x9a6a42, hemiI: 0.75, tint: 0xd9b189, near: 0xcaa279, alt: 0xbc9066, far: 0x9c7d5c, roadCol: 0x9a8d84, gravCol: 0xbb9b73 };
// match Egypt's panorama scale and horizon so the two tracks read as one game
ENVS.palestine = { ...ENVS.palestine, bgZoom: 1, bgHorizon: 1 };
ENVS.saudi = { ...ENVS.saudi, bg: null, pano: null, panoRep: 2.0, panoH: 942.5, panoFog: 0xaf7e62, panoSky: 0x6d85a5, fogN: 200, fogF: 880, sunI: 3.3, sunC: 0xffe6c4, hemiS: 0xbfd4f0, hemiG: 0xa8815a, hemiI: 0.78, tint: 0xcfae80, near: 0xc4a176, alt: 0xb8975f, far: 0x9c7f5c, roadCol: 0xa89a90, gravCol: 0xc2a479 };
// no plate lift: translating the plate up pushed his landmarks off the top edge and uncovered a band of the plate's own sand above the horizon


let LMP = null, LMSEQ = 0;
function placeLandmark() { // lazy: fetched after the track is up, never blocks Start
  const name = ENV.landmark; const seq = ++LMSEQ; if (!name || (ENV.bgPhoto && name !== 'egypt')) return; // Egypt's painted tower is not the real one, so the real one stands over it   // his plate already carries the landmark; the block model only hurt
  (LMP ||= import('./landmarks.js?v=tab197c')).then((L) => {
    if (seq !== LMSEQ || ENV.landmark !== name) return; const g = L.build(name); if (!g) return;
    // placed in the car's own start frame so it covers the plate's mosque-topped tower in the skyline: 485 m out, 128 m to the right, scale 1.51
    const sx = player ? player.x : px[0], sz = player ? player.z : pz[0], sh = player ? player.h : Math.atan2(px[3] - px[0], pz[3] - pz[0]);
    const fx = Math.sin(sh), fz = Math.cos(sh), rx = fz, rz = -fx;
    const x = sx + fx * 485 + rx * -80, z = sz + fz * 485 + rz * -80; const [j, d] = nearest(x, z, -1);
    g.scale.setScalar(name === 'egypt' ? 1.51 : 1);
    g.position.set(x, groundH(x, z, j, d) - 1.5, z); g.rotation.y = Math.atan2(fx, fz); trackGroup.add(g); window.__lm = g;
  }).catch((e) => console.warn('landmark', e));
}
let PANO = null, PANOSEQ = 0, SKY = null;
function placePano() { // photo arc (one copy) + procedural sky: lazy, never blocks Start
  const band = ENV.pano, seq = ++PANOSEQ;
  const drop = (o) => { if (!o) return; scene.remove(o); o.geometry.dispose(); if (o.material.map) o.material.map.dispose(); o.material.dispose(); };
  drop(PANO); drop(SKY); PANO = null; SKY = null;
  if (!band) return;
  const R = 1400, HH = ENV.panoH || 450, ARC = (ENV.panoArc || 50) * Math.PI / 180;
  let cx = 0, cz = 0, n = 0; for (let i = 0; i < NN; i += 7) { cx += px[i]; cz += pz[i]; n++; }
  cx /= n; cz /= n;
  const a0 = Math.atan2(tx[0], tz[0]); // centred on the start straight, the direction he drives
  new THREE.TextureLoader().load('racing/env/' + band, (tex) => {
    if (seq !== PANOSEQ) { tex.dispose(); return; }
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = Math.min(8, MAXANI);
    const geo = new THREE.CylinderGeometry(R, R, HH, 96, 1, true, a0 - ARC / 2, ARC); geo.translate(0, HH / 2, 0);
    const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, transparent: true, fog: false, depthWrite: false });
    PANO = new THREE.Mesh(geo, mat); const [ni, nd] = nearest(cx, cz, -1);
    PANO.position.set(cx, groundH(cx, cz, ni, nd) - 2, cz); PANO.frustumCulled = false; PANO.renderOrder = -30; scene.add(PANO);
  }, undefined, (e) => console.warn('pano', e));
  if (ENV.panoSkyTex) new THREE.TextureLoader().load('racing/env/' + ENV.panoSkyTex, (tex) => {
    if (seq !== PANOSEQ) { tex.dispose(); return; }
    tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping;
    const geo = new THREE.CylinderGeometry(2000, 2000, 2400, 72, 1, true); geo.translate(0, 1150, 0);
    SKY = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false }));
    SKY.renderOrder = -40; SKY.frustumCulled = false; scene.add(SKY);
    scene.background = new THREE.Color(ENV.panoSky || 0x8fa6bd);
  }, undefined, () => { });
}
let ENV = ENVS[S.env] || ENVS.forest, ENVR = null; const ENVCACHE = {};
const CACHE_V = 'nk-v4';
try { caches.keys().then((ks) => ks.filter((k) => k !== CACHE_V && k.startsWith('nk-')).forEach((k) => caches.delete(k))).catch(() => { }); } catch (e) { }
async function cu(u) { // cache-first (Cache Storage) -> blob URL, so repeat visits need no network; any failure falls back to the plain URL
  /* the clock now covers the body read too: a connection that stalls mid-file aborts here instead of hanging the boot forever */
  try { if (!('caches' in window)) return u; const c = await caches.open(CACHE_V); let r = await c.match(u);
    if (!r) { const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 30000); try { const resp = await fetch(u, { signal: ctl.signal }); if (!resp.ok) throw new Error(u + ' ' + resp.status); const blob = await resp.blob(); r = new Response(blob, { headers: resp.headers }); c.put(u, r.clone()).catch(() => { }); } finally { clearTimeout(to); } }
    return URL.createObjectURL(await r.blob()); } catch (e) { return u; }
}
const loadImgRaw = (u) => new Promise((res, rej) => { const i = new Image(); let to = 0;
  const ok = () => { clearTimeout(to); res(i); }, bad = () => { clearTimeout(to); rej(new Error('img ' + u)); };
  i.onload = ok; i.onerror = bad;
  const arm = () => { clearTimeout(to); to = setTimeout(() => rej(new Error('timeout ' + u)), 45000); }; // the clock starts when the request actually starts, not before the cache fetch resolves
  cu(u).then((b) => { i.src = b; arm(); }).catch(() => { i.src = u; arm(); });
});
const blankImg = (c) => { const k = document.createElement('canvas'); k.width = k.height = 8; const g = k.getContext('2d'); g.fillStyle = c || '#777'; g.fillRect(0, 0, 8, 8); return k; };
const loadImg = (u, fb) => loadImgRaw(u).catch((e) => { console.warn(e); return blankImg(fb); }); // a failed texture never blocks the game
const rgbe = new RGBELoader().setDataType(THREE.FloatType);
const loadHDR = (u) => cu(u).then((b) => new Promise((res, rej) => { rgbe.load(b, res, undefined, rej); setTimeout(() => rej(new Error('timeout ' + u)), 15000); })).catch((e) => { console.warn(e); return fallbackHDR(); });
function fallbackHDR() { const w = 64, h = 32, d = new Float32Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = (y * w + x) * 4, t = y / h; const hz = Math.exp(-Math.pow((t - 0.5) * 6, 2)); d[k] = 0.35 + 0.9 * hz; d[k + 1] = 0.5 + 0.7 * hz; d[k + 2] = 0.9 + 0.2 * hz - 0.4 * (t > 0.5 ? 1 : 0); d[k + 3] = 1; } const sk = ((0.3 * h) | 0) * w + ((0.25 * w) | 0); d[sk * 4] = d[sk * 4 + 1] = d[sk * 4 + 2] = 12; const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; }
/* one stalled file must never park the whole boot: every load gets its own clock, and one automatic retry */
function withClock(p, ms, label) {
  return new Promise((res, rej) => { let done = false;
    const t = setTimeout(() => { if (done) return; done = true; try { if (window.__bootAsset) window.__bootAsset(label, 'timeout'); } catch (e) { } rej(new Error('timeout ' + label)); }, ms);
    p.then((v) => { if (done) return; done = true; clearTimeout(t); res(v); }, (e) => { if (done) return; done = true; clearTimeout(t); rej(e); });
  });
}
const natOne = (n) => new Promise((res, rej) => gltfLoader.load(`racing/nature/${n}.glb`, (g) => { g.scene.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(g.scene); g.scene.userData.h = Math.max(0.01, b.max.y - b.min.y); g.scene.userData.minY = b.min.y; res(g.scene); }, undefined, rej));
const natCache = {};
const loadNat = async (n) => (natCache[n] ||= withClock(natOne(n), 30000, 'racing/nature/' + n + '.glb').catch((e) => { try { if (window.__bootAsset) window.__bootAsset('racing/nature/' + n + '.glb', 'retry'); } catch (x) { } return withClock(natOne(n), 30000, 'racing/nature/' + n + '.glb'); }));
function analyzeHDR(tex) { // sun direction + horizon colour from the HDRI itself
  const { data, width: w, height: h } = tex.image; let best = 0, bx = 0, by = 0; const stride = data.length / (w * h);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const k = (y * w + x) * stride; const l = data[k] + data[k + 1] + data[k + 2]; if (l > best) { best = l; bx = x; by = y; } }
  const el = Math.abs((0.5 - (by + 0.5) / h) * Math.PI), phi = ((bx + 0.5) / w - 0.5) * Math.PI * 2; const dir = new THREE.Vector3(Math.cos(phi) * Math.cos(el), Math.sin(el), Math.sin(phi) * Math.cos(el));
  let r = 0, g = 0, b = 0, n = 0; for (let y = Math.floor(h * 0.5) - 14; y < Math.floor(h * 0.5) - 4; y++) for (let x = 0; x < w; x += 2) { const k = (y * w + x) * stride; r += data[k]; g += data[k + 1]; b += data[k + 2]; n++; }
  const tm = (v) => { v = Math.max(0, v / n) * 0.9; v = (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14); return Math.pow(clamp(v, 0, 1), 1 / 2.2); };
  for (let k = 0; k < data.length; k++) if (data[k] > 16) data[k] = 16; tex.needsUpdate = true;
  return { dir: dir.normalize(), fog: new THREE.Color().setRGB(tm(r), tm(g), tm(b), THREE.SRGBColorSpace) };
}

function makeRoadDecal() { // alpha overlay on the photo asphalt: lane paint, tyre marks, cracks, patches, dust, wear (16 m wide x 64 m long tile)
  const W = 512, H = 2048, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); let sd = 7; const r = () => { sd = (sd * 16807) % 2147483647; return (sd - 1) / 2147483646; };
  for (let i = 0; i < 26; i++) { const x = r() * W, y = r() * H, rw = 40 + r() * 140, rh = 60 + r() * 260; const gr = g.createRadialGradient(x, y, 0, x, y, rw); const l = r() < 0.5; gr.addColorStop(0, l ? 'rgba(210,205,195,.16)' : 'rgba(0,0,0,.2)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.save(); g.translate(x, y); g.scale(1, rh / rw); g.translate(-x, -y); g.fillStyle = gr; g.fillRect(x - rw, y - rw, rw * 2, rw * 2); g.restore(); }
  for (const e of [0, 1]) { const x0 = e ? W : 0, dir = e ? -1 : 1; const gr = g.createLinearGradient(x0, 0, x0 + dir * 70, 0); gr.addColorStop(0, 'rgba(200,190,168,.34)'); gr.addColorStop(1, 'rgba(200,190,168,0)'); g.fillStyle = gr; g.fillRect(e ? W - 70 : 0, 0, 70, H); }
  for (const cx of [0.3, 0.7]) for (const off of [-0.075, 0.075]) { const x = (cx + off) * W; for (let y = 0; y < H; y += 20 + r() * 90) { g.fillStyle = `rgba(8,8,10,${0.1 + r() * 0.2})`; g.fillRect(x + (r() - 0.5) * 6, y, 6 + r() * 8, 40 + r() * 140); } }
  for (let i = 0; i < 4; i++) { const x = r() * W, y = r() * H, w = 24 + r() * 70, h = 40 + r() * 110; g.fillStyle = r() < 0.5 ? 'rgba(10,10,12,.28)' : 'rgba(70,70,74,.22)'; g.fillRect(x, y, w, h); }
  g.lineCap = 'round'; const crack = (x, y, ang, len, a) => { g.strokeStyle = `rgba(10,10,12,${a})`; g.lineWidth = 0.8 + r() * 1.4; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < len; k++) { ang += (r() - 0.5) * 0.9; x += Math.cos(ang) * 7; y += Math.sin(ang) * 7; g.lineTo(x, y); if (r() < 0.05) crack(x, y, ang + (r() - 0.5) * 2, len - k - 4, a * 0.8); } g.stroke(); };
  for (let i = 0; i < 40; i++) { const e = r() < 0.5; crack(e ? r() * 60 : W - r() * 60, r() * H, Math.PI / 2 + (r() - 0.5) * 0.6, 10 + r() * 30, 0.5); }
  for (let i = 0; i < 12; i++) crack(r() * W, r() * H, (r() < 0.5 ? 0 : Math.PI) + (r() - 0.5) * 0.7, 5 + r() * 18, 0.4);
  g.fillStyle = 'rgba(238,238,228,.96)'; g.fillRect(0.035 * W, 0, 6, H); g.fillRect(0.965 * W - 6, 0, 6, H);
  g.fillStyle = 'rgba(246,216,84,.95)'; for (let y = 0; y < H; y += 512) g.fillRect(W / 2 - 3, y, 6, 256);
  g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 2400; i++) { g.fillStyle = `rgba(0,0,0,${0.25 + r() * 0.6})`; const x = r() < 0.5 ? 0.035 * W + (r() - 0.2) * 10 : (r() < 0.5 ? 0.965 * W - 3 + (r() - 0.5) * 10 : W / 2 + (r() - 0.5) * 10); g.fillRect(x, r() * H, 1 + r() * 4, 2 + r() * 14); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAXANI; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
async function prepEnv(name) {
  if (ENVCACHE[name]) return ENVCACHE[name]; const E0 = ENVS[name]; const R = { name };
  const MS = [...E0.trees.map((t) => t[0]), ...E0.rocks.map((t) => t[0])];
  window.__bootProg = { done: 0, total: 9 + MS.length, label: 'racing/env/' + E0.ground };
  const G = (u, p) => { try { window.__bootProg.label = u; } catch (e) { } return p.then((v) => { try { window.__bootProg.done++; } catch (e) { } return v; }, (e) => { try { window.__bootProg.done++; } catch (x) { } throw e; }); };
  const LI = (u, fb) => G(u, loadImg(u, fb));
  const [ground, shoulder, asph, hdr, aN, aR] = await Promise.all([LI(`racing/env/${E0.ground}`), LI(`racing/env/${E0.shoulder}`), LI('racing/env/a-diff.jpg'), G('racing/env/' + E0.sky, loadHDR(`racing/env/${E0.sky}`)), LI('racing/env/a-nor.jpg'), LI('racing/env/a-rough.jpg')]);
  const mk = (img, rep, aniso) => { const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso || MAXANI; if (rep) t.repeat.set(rep[0], rep[1]); t.needsUpdate = true; return t; };
  R.groundTex = mk(ground); R.gravTex = mk(shoulder);
  const c = document.createElement('canvas'); c.width = 256; c.height = 1024; const g = c.getContext('2d');
  for (let k = 0; k < 4; k++) { g.save(); g.translate(0, k * 256); if (k % 2) { g.translate(256, 0); g.scale(-1, 1); } g.drawImage(asph, 0, 0, 256, 256); g.restore(); }
  g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(0, 0, 256, 1024);
  for (const x of [0.3, 0.7]) { const gr = g.createLinearGradient((x - 0.08) * 256, 0, (x + 0.08) * 256, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(8,8,10,.34)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect((x - 0.08) * 256, 0, 0.16 * 256, 1024); }
  g.fillStyle = 'rgba(236,236,228,.92)'; g.fillRect(0.035 * 256, 0, 4, 1024); g.fillRect(0.965 * 256 - 4, 0, 4, 1024);
  g.fillStyle = 'rgba(244,214,80,.95)'; for (let y = 0; y < 1024; y += 256) g.fillRect(126, y, 4, 128);
  g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.35})`; g.fillRect(Math.random() * 256, Math.random() * 1024, Math.random() * 3, Math.random() * 14); }
  R.roadTex = mk(c); R.roadTex.anisotropy = MAXANI;
  R.asph = mk(asph); R.asphN = mk(aN); R.asphR = mk(aR); for (const t of [R.asph, R.asphN, R.asphR]) t.repeat.set(8, 1); R.asphN.colorSpace = THREE.NoColorSpace; R.asphR.colorSpace = THREE.NoColorSpace; R.decal = makeRoadDecal();
  { const coreN = ['crown1', 'crown2'], lateN = ['bark', 'brick', 'plaster', 'concrete', 'wood', 'metal', 'roof']; const imgs = await Promise.all([...coreN.map((n) => LI(`racing/rs/${n}.png`)), LI('racing/rs/leaf.png')]); R.rs = {}; coreN.forEach((n, k) => { R.rs[n] = mk(imgs[k]); }); lateN.forEach((n) => { R.rs[n] = mk(blankImg('#8a7d6c')); }); R.rs.canopy = makeCanopyTex(imgs[coreN.length]); R.rs.signs = [0, 1, 2].map(makeSignTex);
    /* heavy detail textures stream in after the race can already start; swapped into the same texture objects */
    R.late = lateN.map((n) => loadImg(`racing/rs/${n}.jpg`).then((im) => { const t = R.rs[n]; t.dispose(); t.image = im; t.needsUpdate = true; })); }
  hdr.mapping = THREE.EquirectangularReflectionMapping; hdr.colorSpace = THREE.LinearSRGBColorSpace; const an = analyzeHDR(hdr); R.sunDir = an.dir; R.fog = an.fog; R.sky = hdr; if (E0.bg) { loadImgRaw(`racing/env/${E0.bg}`).then((bi) => { const bt = new THREE.Texture(bi); bt.mapping = THREE.EquirectangularReflectionMapping; bt.colorSpace = THREE.SRGBColorSpace; bt.needsUpdate = true; R.sky = bt; if (ENVR === R) scene.background = bt; }).catch(() => { }); }
  const pm = new THREE.PMREMGenerator(renderer); R.envTex = pm.fromEquirectangular(hdr).texture; pm.dispose();
  const ms = MS; R.models = {}; await Promise.all(ms.map(async (m) => { try { R.models[m] = await G('racing/nature/' + m + '.glb', loadNat(m)); } catch (e) { console.warn('model', m, e); } }));
  return (ENVCACHE[name] = R);
}
let APPLIED = '';   // the country whose world is actually built and on screen
function applyEnv(R) {
  ENVR = R; ENV = ENVS[R.name]; APPLIED = R.name; roadTex = R.roadTex; gravTex = R.gravTex;
  scene.background = ENV.bgPhoto ? null : R.sky; scene.environment = R.envTex; scene.backgroundIntensity = 1; sky.visible = false; sunSprite.visible = false;
  SUNDIR.copy(R.sunDir); sun.color.setHex(ENV.sunC); sun.intensity = ENV.sunI; hemi.color.setHex(ENV.hemiS); hemi.groundColor.setHex(ENV.hemiG); hemi.intensity = ENV.hemiI;
  scene.fog.color.copy(R.fog); scene.fog.near = ENV.fogN; scene.fog.far = ENV.fogF; renderer.toneMappingExposure = ENV.exp;
}
const ENVLOADS = {}; let envWanted = S.env;      // one in-flight world build per country, shared by the card click and Start
function loadEnv(name) {
  if (APPLIED === name) return Promise.resolve(true);
  if (ENVLOADS[name]) return ENVLOADS[name];      // a second ask for the same country joins the build already running
  const p = (async () => {
    const R = await prepEnv(name);
    if (envWanted !== name) return false;         // a later pick superseded this one: drop it, never apply it
    await new Promise((r) => requestAnimationFrame(() => r()));
    applyEnv(R); S.env = name; saveS(); buildTrack();
    if (typeof showMenuCar === 'function' && models.length) showMenuCar();
    return true;
  })();
  ENVLOADS[name] = p;
  const clear = () => { if (ENVLOADS[name] === p) delete ENVLOADS[name]; };
  p.then(clear, clear);
  return p;
}
async function setEnv(name) {
  envWanted = name; busy(1, 'جاري تحميل البيئة…');
  try { await loadEnv(name); } catch (e) { console.error('env', e); window.__err = String(e); busyErr('تعذّر تحميل البيئة، جرّب تاني'); }
  busy(-1);
}
const MATCOL = (nm, E, rnd2) => { const pick = (a) => a[(rnd2 * a.length) | 0]; if (/woodBark/.test(nm)) return E.bark; if (/woodBirch/.test(nm)) return 0xd8d0be; if (/woodInner/.test(nm)) return 0xc8a878; if (/leafsDark/.test(nm)) return pick(E.leafDark); if (/leafsFall/.test(nm)) return pick([0xd88a2a, 0xc86a20, 0xe0a030]); if (/leafs/.test(nm)) return pick(E.leaf); if (/dirt|stone|default/i.test(nm)) return E.rockC || (ENV && ENV.gravCol ? new THREE.Color(ENV.gravCol).multiplyScalar(0.78) : 0x8a8478); if (/grass/.test(nm)) return E.leaf[0]; return 0x888888; };
const matCache = {};
function envMat(nm, E, v) { const key = E.label + nm + v; return (matCache[key] ||= new THREE.MeshLambertMaterial({ color: MATCOL(nm, E, v / 3), flatShading: false })); }
const AINAMES = ['زكي', 'حودة', 'أبو سريع', 'سمسم', 'الريس'];
/* his own car art in the race: a camera-facing cut-out of his car for that country, on the ground */
const PHOTO_TEX = {};
function photoTex(url, cb) {
  let e = PHOTO_TEX[url];
  if (!e) { e = PHOTO_TEX[url] = { wait: [cb] }; new THREE.TextureLoader().load(url, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, MAXANI); e.tex = t; e.wait.forEach((f) => f(t)); e.wait = []; }, undefined, (err) => { console.warn('car photo', url, err); const w = e.wait; delete PHOTO_TEX[url]; e.wait = []; w.forEach((f) => { try { f(null); } catch (x) {} }); }); }
  else if (e.tex) cb(e.tex); else e.wait.push(cb);
}
function photoReady(id) {   /* resolves when that country's car photograph is here, or when its request failed */
  return new Promise((res) => { try { photoTex('racing/env/cars/' + id + '-v2.webp', () => res()); } catch (e) { res(); } });
}
function photoCar(c, id) {
  if (!c || !id) return;
  if (c.blob) c.blob.scale.set(1.5, 0.95, 1);
  const mat = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false });
  const sp = new THREE.Sprite(mat); sp.renderOrder = 4; sp.visible = false; c.tilt.add(sp); c.photo = sp;
  const fit = (img) => { const ar = (img && img.width) ? img.height / img.width : 0.58; const H = 1.875, W = Math.max(2.4, Math.min(3.6, H / ar)); sp.scale.set(W, H, 1); sp.position.set(0, H * 0.5 - 0.12, 0); };
  fit(null);
  photoTex('racing/env/cars/' + id + '-v2.webp', (t) => {
    if (!t) return;                                        // photo failed to load: the 3D model stays, never a white quad
    mat.map = t; mat.needsUpdate = true; fit(t.image);
    sp.visible = true; c.m.visible = false;                 // hide the model only once the photo is really there
  });
}
function photoRival(c, id) {
  if (!c || !id) return;
  const mat = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false });
  const sp = new THREE.Sprite(mat); sp.renderOrder = 4; sp.visible = false; c.tilt.add(sp); c.photo = sp;
  const fit = (img) => { const ar = (img && img.width) ? img.height / img.width : 0.58; const H = 1.875, W = Math.max(2.4, Math.min(3.6, H / ar)); sp.scale.set(W, H, 1); sp.position.set(0, H * 0.5 - 0.12, 0); };
  fit(null);
  photoTex('racing/env/cars/' + id + '-v2.webp', (t) => { if (!t) return; mat.map = t; mat.needsUpdate = true; fit(t.image); sp.visible = true; _warmDirty = 1; });
}
class Car {
  constructor(model, human, name) {
    this.human = human; this.name = name; this.root = new THREE.Group(); this.tilt = new THREE.Group(); this.root.add(this.tilt);
    this.m = model.clone(true); const ud = model.userData || {}; this.m.scale.setScalar(ud.sc || CARSCALE); this.ud = ud; this.tilt.add(this.m); this.wh = {};
    this.m.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } if (c.name && c.name.startsWith('wheel')) { c.rotation.order = 'YXZ'; this.wh[c.name] = c; } });
    const bl = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 4.2), new THREE.MeshBasicMaterial({ map: glowTex('rgba(0,0,0,.85)', 'rgba(0,0,0,.55)'), transparent: true, depthWrite: false })); bl.rotation.x = -Math.PI / 2; bl.position.y = 0.06; this.blob = bl; this.root.add(bl);
    this.tail = []; const tl = ud.tail || [0, 0.85, -1.55]; for (const sx of [-(ud.tailX || 0.62), ud.tailX || 0.62]) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,60,40,1)', 'rgba(255,30,20,.5)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); s.position.set(sx, tl[1], tl[2]); s.scale.setScalar(0.9); this.tilt.add(s); this.tail.push(s); }
    this.blink = []; for (const sx of [-(ud.tailX || 0.62) - 0.3, (ud.tailX || 0.62) + 0.3]) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,170,30,1)', 'rgba(255,120,0,.55)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); s.position.set(sx, tl[1] + 0.02, tl[2]); s.scale.setScalar(0.7); s.material.opacity = 0; this.tilt.add(s); this.blink.push(s); }
    scene.add(this.root); this.reset(0, 0);
  }
  reset(idx, lat) {
    const f = trackFrame(idx); this.x = f.x + f.rx * lat; this.z = f.z + f.rz * lat; this.h = Math.atan2(f.tx, f.tz); this.vx = 0; this.vz = 0; this.idx = idx; this.hint = idx; this.lat = lat;
    this.lap = idx > NN * 0.75 ? -1 : 0; this.clean = true; this.prevIdx = idx; this.nitro = 100;   /* every car starts with the same tank as the player: no rival is handicapped, none is handed a boost */ this.boost = false; this.steer = 0; this.rawSteer = 0; this.brake = false; this.finished = false; this.fin = 0; this.speed = 0; this.slip = 0; this.y = f.y; this.roll = 0; this.pitch = 0; this.wrot = 0; this.dist = 0; this.bump = 0; this.prog = 0; this.target = 58; this.laneT = lat; this.laneGoal = lat; this.skidT = 0;
  }
  get fwd() { return Math.sin(this.h) * this.vx + Math.cos(this.h) * this.vz; }
}
let cars = [], player = null;

/* ---------- physics ---------- */
const MAXV = 74;   /* was 62: the owner asked for cars that feel faster, so every car's top speed steps up together */
const fx = { shake: 0, flash: 0 };
const STEER_RATE = 9, TURN_RATE = 2.7; // snappy steering tuning (was 6.5 / 2.25)
function stepCar(c, dt, inp, race) {
  const fxv = Math.sin(c.h), fzv = Math.cos(c.h), rxv = Math.cos(c.h), rzv = -Math.sin(c.h);
  let vf = c.vx * fxv + c.vz * fzv, vl = c.vx * rxv + c.vz * rzv;
  const [i, dist] = nearest(c.x, c.z, c.hint); c.hint = i; c.idx = i;
  const lat = (c.x - px[i]) * tz[i] + (c.z - pz[i]) * -tx[i]; c.lat = lat; const al = Math.abs(lat);
  // off-track cost: the shoulder is a nudge and the combined penalty is clamped at 0.45, so the worst ceiling is about 55% of MAXV instead of 15%; coming back on the road restores it over about half a second instead of snapping
  const off = al > CURB + 0.6; const roughRaw = Math.min(0.45, sstep(ROAD + 0.5, CURB, al) * 0.18 + (off ? 0.30 : 0));
  c.roughS = c.roughS === undefined ? roughRaw : c.roughS + (roughRaw - c.roughS) * Math.min(1, dt * 2);
  const rough = Math.max(roughRaw, c.roughS);
  // nitro
  const wantN = inp.nitro && c.nitro > 4 && !c.finishedAuto; if (wantN && c.human && !c._nOn) { c._nOn = 1; statAdd('nitro'); } if (!wantN) c._nOn = 0; c.boost = wantN || c.padBoost > 0; if (c.padBoost > 0) c.padBoost -= dt;
  if (wantN) c.nitro = Math.max(0, c.nitro - 26 * dt); else if (!c.boost) c.nitro = Math.min(100, c.nitro + 2.2 * dt);
  if (c.oil > 0) c.oil -= dt;
  if (c.punct > 0) c.punct -= dt;
  let cornerMul = 1; if (c.human && !Q.get('autopilot') && !c.finishedAuto) { let km = 0; for (let k = 0; k <= 22; k += 2) km = Math.max(km, cv[(i + k) % NN]); cornerMul = clamp(Math.sqrt(44 / Math.max(km, 1e-4)) * 1.0 / MAXV, 0.5, 1); }
  const cap = MAXV * (c.boost ? 1.42 : 1) * (c.speedMul || 1) * cornerMul * (1 - rough) * (c.punct > 0 ? 0.58 : 1);
  let acc = inp.throttle ? 48 * clamp(1.15 - vf / cap, -0.6, 1.15) : 0; if (c.boost) acc += 52;   /* was 38 / 42: a shorter, harder pull out of a corner */
  if (vf > cap) acc -= (vf - cap) * 1.4;
  vf += acc * dt;
  if (inp.brake && !inp.drift) { vf -= Math.sign(vf) * Math.min(Math.abs(vf), 14 * dt); }
  vf -= vf * 0.05 * dt * (1 + rough * 4);
  // steering
  const TT = c.human && !Q.get('autopilot') && !c.finishedAuto;   /* one steering behaviour on every device: the assisted lane target. A saved assist-off is migrated to on at load, and the toggle no longer changes this. */
  if (TT) { // Traffic-Racer style: drives along the road, finger offset = target lane position, glides there smoothly
    const tgt = -clamp(inp.steer, -1, 1) * (ROAD - 2.4); c.vlat = c.vlat || 0;
    let want = clamp((tgt - lat) * 2.0, -7, 7); if ((lat > ROAD - 0.8 && want > 0) || (lat < -ROAD + 0.8 && want < 0)) want = 0;
    c.vlat += (want - c.vlat) * Math.min(1, dt * 5);
    c.rawSteer = inp.steer; vl = c.vlat;
    c.vx = tx[i] * vf + tz[i] * c.vlat; c.vz = tz[i] * vf - tx[i] * c.vlat;
    const hd = Math.atan2(tx[i], tz[i]) + Math.atan2(c.vlat, Math.max(vf, 12)) * 0.6; c.h = lerpAngle(c.h, hd, Math.min(1, dt * 8));
    c.steer += (clamp(-c.vlat / 7, -1, 1) - c.steer) * Math.min(1, dt * 8);
  } else {
  let wantS = inp.steer;
  if (TT) { // gentle lane-keeping: aim at a point ahead on the road centre; strong when finger is centred, weak while steering
    const j = (i + clamp(Math.round((Math.abs(vf) * 0.4 + 6) / SP), 3, 40)) % NN; let d = Math.atan2(px[j] - c.x, pz[j] - c.z) - c.h; d = Math.atan2(Math.sin(d), Math.cos(d));
    const as = -clamp(d * 3.0, -1, 1); const edge = clamp((al - 5) / 3, 0, 1); const w = clamp(0.9 * (1 - Math.abs(inp.steer)) + 0.2 + edge * 0.6, 0, 1);
    wantS = clamp(inp.steer * 0.7 * (1 - edge * Math.sign(inp.steer) * Math.sign(lat) * 1.0) + as * w, -1, 1);
  }
  c.rawSteer = inp.steer; c.steer += (wantS - c.steer) * Math.min(1, dt * (TT ? STEER_RATE : (inp.steer === 0 ? 9 : 6.5)));
  const sf = TT ? clamp(Math.abs(vf) / 4, 0, 1) * (1 / (1 + Math.abs(vf) * 0.013)) : clamp(Math.abs(vf) / 9, 0, 1) * (1 / (1 + Math.abs(vf) * 0.011)); const dr = (inp.brake || inp.drift) && Math.abs(vf) > 25;
  c.h -= c.steer * (TT ? TURN_RATE : 2.25) * sf * (dr ? 1.3 : 1) * Math.sign(vf || 1) * dt;
  const grip = dr ? (TT ? 3.4 : 2.3) : (TT ? (Math.abs(c.steer) > 0.55 && vf > 42 ? 16 : 20) : (Math.abs(c.steer) > 0.55 && vf > 42 ? 5.2 : 9.5));
  vl *= Math.exp(-grip * dt);
  // recompose with updated heading
  const nfx = Math.sin(c.h), nfz = Math.cos(c.h), nrx = Math.cos(c.h), nrz = -Math.sin(c.h);
  c.vx = nfx * vf + nrx * vl; c.vz = nfz * vf + nrz * vl;
  }
  if (c.oil > 0) { c.h += Math.sin(tAll * 9 + c.x * 0.7) * 2.1 * dt * clamp(Math.abs(vf) / 25, 0, 1); const ko = 1 - 0.45 * dt; c.vx *= ko; c.vz *= ko; }
  if (c.punct > 0) { const kp = 1 - 1.1 * dt; c.vx *= kp; c.vz *= kp; }
  c.slip = Math.abs(vl);
  if (c.slip > 5 && Math.abs(vf) > 20) c.nitro = Math.min(100, c.nitro + (c.human ? 14 : 8) * dt);
  if (c.human) { if (c.slip > 5 && Math.abs(vf) > 20) { c.driftT = (c.driftT || 0) + dt; if (c.driftT >= 3) { c.driftT -= 3; c.drifts = (c.drifts || 0) + 1; } } else c.driftT = 0; }
  c.x += c.vx * dt; c.z += c.vz * dt;
  // barriers
  const lat2 = (c.x - px[i]) * tz[i] + (c.z - pz[i]) * -tx[i];
  if (Math.abs(lat2) > WALL) {
    const s = Math.sign(lat2), push = Math.abs(lat2) - WALL; c.x -= tz[i] * s * push; c.z += tx[i] * s * push;
    if (c.human) c.h = lerpAngle(c.h, Math.atan2(tx[i], tz[i]), 0.3); const nvx = tz[i] * s, nvz = -tx[i] * s; const vn = c.vx * nvx + c.vz * nvz;
    if (vn > 0) { if (c.human) { c.vx -= nvx * vn; c.vz -= nvz * vn; } else { c.vx -= nvx * vn * 1.05; c.vz -= nvz * vn * 1.05; const k = clamp(vn / 25, 0, 1); c.vx *= 1 - 0.02 * k; c.vz *= 1 - 0.02 * k; if (vn > 4 && c.bump <= 0) { c.bump = 0.25; hit(c, vn, nvx, nvz); for (let k = 0; k < 16; k++) sparkFx.emit(c.x + nvx * 0.9, c.y + 0.55, c.z + nvz * 0.9, nvx * (6 + Math.random() * 9) + (Math.random() - 0.5) * 5, 2 + Math.random() * 5, nvz * (6 + Math.random() * 9) + (Math.random() - 0.5) * 5, 0.42 + Math.random() * 0.22, 2.9, 0.5, 1, 0.9, 0.75, 1, 0.9); } } }
  }
  c.speed = Math.hypot(c.vx, c.vz);
  // height / pitch / roll
  const along = (c.x - px[i]) * tx[i] + (c.z - pz[i]) * tz[i]; const i2 = (i + 1) % NN, i0 = (i + NN - 1) % NN; const ty = along >= 0 ? lerp(py[i], py[i2], clamp(along / SP, 0, 1)) : lerp(py[i], py[i0], clamp(-along / SP, 0, 1));
  c.y = ty; const ahead = py[(i + 5) % NN] - py[(i + NN - 5) % NN]; c.pitch += (Math.atan2(ahead, 10 * SP) - c.pitch) * Math.min(1, dt * 8);
  c.roll += ((-c.steer * clamp(vf / 60, 0, 1) * 0.07 + vl * 0.012) - c.roll) * Math.min(1, dt * 6);
  c.bump -= dt; c.wrot += vf * dt / 0.4;
  // lap logic
  if (c.prevIdx > NN * 0.75 && c.idx < NN * 0.25) { c.lap++; if (race && c.lap >= 1) lapDone(c); } else if (c.prevIdx < NN * 0.25 && c.idx > NN * 0.75) c.lap--;
  c.prevIdx = c.idx;
  c.prog = c.lap * NN + c.idx;
  if (race && !c.finished && c.speed < 7 && (c.human || true)) c.stuck = (c.stuck || 0) + dt; else c.stuck = 0;
  if (c.stuck > 1.1) { const th = Math.atan2(tx[i], tz[i]); c.h = lerpAngle(c.h, th, Math.min(1, dt * 3)); c.vx += Math.sin(c.h) * 30 * dt; c.vz += Math.cos(c.h) * 30 * dt; c.x -= tz[i] * Math.sign(c.lat) * 3 * dt; c.z += tx[i] * Math.sign(c.lat) * 3 * dt; }
  if (c.stuck > 4) { c.x = px[i]; c.z = pz[i]; c.h = Math.atan2(tx[i], tz[i]); c.vx = Math.sin(c.h) * 15; c.vz = Math.cos(c.h) * 15; c.stuck = 0; if (c.human) flashMsg('رجّعناك للطريق'); }
  // pads
  if (c.human || true) for (const p of pads) { p.cd = Math.max(0, p.cd - dt * 0.2); if (Math.hypot(c.x - p.x, c.z - p.z) < 5.5 && !c['p' + p.i]) { c['p' + p.i] = 1; if (c.human) { c.nitro = Math.min(100, c.nitro + 30); fx.flash = 0.5; sfx('pad'); } c.padBoost = 1.1; } else if (Math.hypot(c.x - p.x, c.z - p.z) > 9) c['p' + p.i] = 0; }
}
function hit(c, vn, nx, nz) {
  const k = clamp(vn / 22, 0.2, 1);
  for (let j = 0; j < 14; j++) glow.emit(c.x + nx * 1, c.y + 0.7, c.z + nz * 1, (Math.random() - 0.5) * 14 - nx * 6, Math.random() * 7, (Math.random() - 0.5) * 14 - nz * 6, 0.45 + Math.random() * 0.3, 0.55, 0.15, 1, 0.7, 0.25, 1, 0.94);
  if (c.human) { if (window.DAILY) DAILY.bump(); fx.shake = Math.max(fx.shake, k); sfx('hit', k); if (k > 0.55) cm('crash'); if (vn > 7) purHeat(0.16); }
}
let rivalBumps = 0;
function carCollide(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), R = 2.5; if (d >= R || d < 1e-4) return;
  const nx = dx / d, nz = dz / d, pen = R - d; a.x -= nx * pen * 0.5; a.z -= nz * pen * 0.5; b.x += nx * pen * 0.5; b.z += nz * pen * 0.5;
  const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz; if (rv < 0) { const j = -rv * 0.6; a.vx -= nx * j; a.vz -= nz * j; b.vx += nx * j; b.vz += nz * j; if (rv < -5) { if (a.human || b.human) { fx.shake = Math.max(fx.shake, 0.35); sfx('hit', 0.45); purHeat(0.09); } for (let k = 0; k < 16; k++) sparkFx.emit((a.x + b.x) / 2, a.y + 0.7, (a.z + b.z) / 2, (Math.random() - 0.5) * 12, 1 + Math.random() * 6, (Math.random() - 0.5) * 12, 0.44, 3.0, 0.5, 1, 0.9, 0.7, 1, 0.9); for (let k = 0; k < 6; k++) glow.emit((a.x + b.x) / 2, a.y + 0.7, (a.z + b.z) / 2, (Math.random() - 0.5) * 10, Math.random() * 5, (Math.random() - 0.5) * 10, 0.35, 0.45, 0.1, 1, 0.8, 0.3, 1, 0.94); } }
  /* a hard ram from the player puts a cruiser on its roof; closing speed is what decides it, so a
     shove in traffic still only shoves and the tumble happens at a speed that reads as a crash */
  /* give and take between his car and a country rival: a real hit now costs the car that takes it.
     The car whose velocity along the contact normal is lower is the one being hit; it loses 18% of its
     speed and wobbles for a quarter second, the car that hit keeps everything it had. Symmetric, so a
     rival that runs into him costs him the same, and nothing here touches the ceiling or the band. */
  if (rv < -14) {
    const va = a.vx * nx + a.vz * nz, vb = b.vx * nx + b.vz * nz;
    const hitter = va >= vb ? a : b, tgt = hitter === a ? b : a;
    const pair = (hitter.human && !tgt.human && tgt.copId === undefined) || (tgt.human && !hitter.human && hitter.copId === undefined);
    if (pair) {
      tgt.vx *= 0.82; tgt.vz *= 0.82;
      tgt.stun = Math.max(tgt.stun || 0, 0.25);
      tgt.spin = Math.max(tgt.spin || 0, 0.35);
      if (tgt.human) { fx.shake = Math.max(fx.shake, 0.5); sfx('hit', 0.6); }
      rivalBumps++;
    }
  }
  if (rv < -24) {
    const cop = a.copId !== undefined ? a : (b.copId !== undefined ? b : null);
    const other = cop === a ? b : a;
    if (cop && other && other.human) copWreck(cop, -rv);
  }
}

/* AI */
function aiInput(c, dt, base) {
  const i = c.idx; const la = clamp(Math.round((c.speed * 0.55 + 8) / SP), 4, 60); const j = (i + la) % NN;
  c.laneT += (c.laneGoal - c.laneT) * Math.min(1, dt * 1.4);
  { const jj = (i + Math.max(6, Math.round(c.speed * 0.5 / SP))) % NN;
    const crs = tx[i] * tz[jj] - tz[i] * tx[jj];
    c.laneGoal = clamp(-crs * 40, -1, 1) * (ROAD * 0.45); }   /* the line comes from the track: aim at the inside of the next corner instead of a random walk that re-rolled the goal every second and left every rival wandering 4.5 m off its line */
  // defend: with the player close behind, the rival steers for the line he is taking instead of its own wandering one
  if (c.defend > 0 && player && player !== c && !player.finishedAuto) {
    const back = (c.prog - player.prog) * SP;
    /* contest, not just block: a rival that is behind him within 16 m takes his line, and a rival that is
       just ahead of him now holds that line too instead of drifting away, so the two of them arrive at the
       same piece of road and the contact in carCollide is what decides it. Easy keeps defend 0 and never does this. */
    if (back > 0.5 && back < 16) { const plat = (player.x - px[i]) * tz[i] + (player.z - pz[i]) * (-tx[i]); const w = Math.min(1, c.defend * (1 - back / 16) * 3); c.laneGoal += (clamp(plat, -5.5, 5.5) - c.laneGoal) * w; }
    else if (back <= 0.5 && back > -5) { const plat = (player.x - px[i]) * tz[i] + (player.z - pz[i]) * (-tx[i]); const w = Math.min(1, c.defend * 1.6); c.laneGoal += (clamp(plat, -5.5, 5.5) - c.laneGoal) * w; }
  }
  const tx_ = px[j] + tz[j] * c.laneT, tz_ = pz[j] - tx[j] * c.laneT; const want = Math.atan2(tx_ - c.x, tz_ - c.z);
  let d = want - c.h; d = Math.atan2(Math.sin(d), Math.cos(d)); const steer = -clamp(d * 2.4, -1, 1);
  let kmax = 0; for (let k = 0; k <= 22; k += 2) kmax = Math.max(kmax, cv[(i + k) % NN]); const vmax = Math.sqrt(44 / Math.max(kmax, 1e-4)); // same corner ceiling the player is held to (cornerMul)
  // the field gets the player's own ceiling expression, clamped the same way, so no AI can outrun the player's top speed on a straight
  const ceiling = clamp(vmax / MAXV, 0.5, 1);
  // the rubber band is a persistent multiplier lerped toward its target, so a car that is behind closes over a second or two instead of being nudged for a single frame; the result is capped at the same 1.0 ceiling
  c.rubber = c.rubber === undefined ? 1 : c.rubber;
  c.rubber += ((c.rubberWant || 1) - c.rubber) * Math.min(1, dt * 0.8);
  // base is deliberately not in here: it put every car 9-12% down before the rubber did anything, so the field could never hold station; skill carries the difficulty spread and the rubber covers the rest inside the 1.0 cap
  // a level can give the rivals their own corner cap above the player's own geometric ceiling, so very hard means rivals
  // carry more speed into a corner instead of the player being made slower; the total is still clamped to 1.0, so nobody
  // outruns the player's top speed on a straight and the player's own ceiling is untouched
  const rivalCap = c.human || CUPRUN ? 1 : (DIF().cap || 1);
  const ceil = Math.min(1, ceiling * rivalCap);
  /* the player is capped at his own ceiling; a rival may go a little past it while it is catching up, so a
     nitro pull does not leave him alone on the road. The rubber is lerped, so the catch-up is a build, not a snap. */
  c.speedMul = Math.min(1, ceil * base * (c.skill || 1) * c.rubber);   /* equal machinery: nobody, player or rival, gets speed the other cannot have */
  if (c.liftT > 0) { c.liftT -= dt; return { steer, throttle: false, brake: false, nitro: false }; }
  /* a level can let the field spend its nitro on purpose: on a straight, where it buys real distance,
     instead of the one per cent chance per step that every level used to share */
  /* a rival spends nitro like a racer: on a straight, when the player is close enough for it to matter, and
     not again for a few seconds, so it reads as a decision instead of a script. The straight test uses the same
     44 constant the player's corner ceiling uses - with 36 and MAXV 74 it was never true, which is why they
     stopped answering a pull entirely. */
  let nitro = false;
  if (c.nitroCd === undefined) c.nitroCd = 0;
  if (c.nitroCd > 0) c.nitroCd -= dt;
  /* the boost has a DURATION, like the player's does. Before this, the rival set its flag for a single
     physics step and started the cooldown in the same breath, so it boosted for ~16 ms every 3.5-6.5 s
     - a 0.3% duty cycle against the player's four seconds at a time, which is the whole walkover. */
  if (c.nitroT === undefined) c.nitroT = 0;
  if (c.nitroT > 0) { c.nitroT -= dt; nitro = true; }
  if (!c.human && !CUPRUN && DIF().nitro && c.nitro > 30 && c.nitroCd <= 0 && !c.finished) {
    let km = 0; for (let k = 0; k <= 16; k += 4) km = Math.max(km, cv[(i + k) % NN]);
    /* a short straight counts now: the old scan needed one corner-free 57 m, which almost no track has */
    const straight = Math.sqrt(44 / Math.max(km, 1e-4)) / MAXV > 0.60;
    /* distance works both ways: close enough to attack, or far enough behind to need the catch-up */
    const gapM = player ? (c.prog - player.prog) * SP : 0;   /* + = the rival is ahead of him */
    const reach = Math.abs(gapM);
    if (straight && ((gapM < 30 && gapM > -70) || gapM < -20)) {   /* sprint while level or behind; stop once 30 m clear, which is what was opening the 70-180 m gap at 20 s */ nitro = true; c.nitroT = 1.0 + Math.random() * 0.8; c.nitroCd = 3.5 + Math.random() * 3; }
  }
  return { steer, throttle: true, brake: false, nitro: nitro };
}

/* ---------- state ---------- */
let state = 'menu', raceT = 0, cdT = 0, lapStart = 0, laps = 3; let finishOrder = [];
/* the room's finishing order, decided once by the host and sent to everyone. Two clients cannot compare
   their own finish clocks: each one's race time runs on its own frame rate, so a phone that drops frames
   finishes 'sooner' on its own screen and the placings come out swapped. The host is the one witness. */
let netOrder = null, finPids = [];
const keys = {}; const touch = { s: 0, n: false, b: false, g: false, k: false, l: false, r: false };
const COARSE = (matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window || !!Q.get('touch'));
let TUI = false;
function applyTui() { /* tablets always get the button set; a phone gets the same buttons in landscape and keeps the approved one-finger dial in portrait */
  const m = Math.min(screen.width, screen.height, innerWidth, innerHeight);
  TUI = COARSE && (m >= 600 || (innerWidth > innerHeight && m >= 300));
  document.documentElement.classList.toggle('tui', TUI);
}
applyTui(); addEventListener('resize', applyTui); addEventListener('orientationchange', () => setTimeout(applyTui, 200));
let camMode = 0, camYaw = 0, camPos = new THREE.Vector3(), camInit = false, _camSnap = false, fov = 66;
let menuAng = 0;

let ONLINE = null;
function tagTex(name) { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const x = cv.getContext('2d'); x.font = '700 34px Cairo, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; const w = Math.min(244, x.measureText(name).width + 34); x.fillStyle = 'rgba(10,6,24,.72)'; x.beginPath(); x.roundRect ? x.roundRect(128 - w / 2, 8, w, 48, 24) : x.rect(128 - w / 2, 8, w, 48); x.fill(); x.fillStyle = '#fff'; x.fillText(name, 128, 33, 230); return new THREE.CanvasTexture(cv); }
function addTag(c) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tagTex(c.name), transparent: true, depthTest: false, fog: false })); s.scale.set(5.2, 1.3, 1); s.position.set(0, 3.4, 0); s.renderOrder = 20; c.root.add(s); c.tag = s; }
const NET_DELAY = 110;   /* ms of buffer: other racers are drawn slightly in the past so packets land before the frame needs them */
function remoteState(id, m) {
  const c = cars.find((k) => k.pid === id); if (!c) return;
  const t = performance.now();
  if (!c.buf) { c.buf = []; c.x = m.x; c.z = m.z; c.y = m.y; c.h = m.h; }
  c.buf.push({ t, m }); if (c.buf.length > 30) c.buf.shift();
  /* how often this car actually reports in: a direct race is 15 a second, a relayed room is slower, and the
     draw buffer below has to follow it or every frame runs past the newest packet and jumps on the next one */
  if (c.buf.length > 1) { const g = t - c.buf[c.buf.length - 2].t; c.gap = c.gap ? c.gap * 0.6 + g * 0.4 : g; }
  c.net = m; c.netT = t;
}
function netEvent(m) {
  const from = cars.find((k) => k.pid === m.from); if (!from || !player) return;
  if (m.e === 'box') { const b = itemBoxes[m.i]; if (b) { b.t = 6; b.m.visible = false; } }
  else if (m.e === 'order') { netOrder = m.list || null; repaintResults(); }
  else if (m.e === 'orderq') { if (isHostNet()) netEv({ e: 'order', list: finPids.slice() }); }
  else if (m.e === 'mine') useItem(from, { it: 'mine', x: m.x, z: m.z, id: m.id });
  else if (m.e === 'rkt') useItem(from, { it: 'rocket', h: m.h, sp: m.sp, tg: m.tg });
  else if (m.e === 'hit') { if (m.to === player.pid) { const sh = player.shield > 0; stunCar(player, from); if (!sh) hitFx('rocket'); } }
  else if (m.e === 'mineX') { for (let k = mines.length - 1; k >= 0; k--) if (mines[k].id === m.id) { scene.remove(mines[k].m); mines.splice(k, 1); } if (m.by === player.pid) { const t = cars.find((k) => k.pid === m.to); if (t) hitBanner(`🎯 أصبت ${nm(t)}`, 'ok'); } }
}
function peerLeft(id) { const c = cars.find((k) => k.pid === id); if (c) { c.root.visible = false; c.left = true; c.finished = true; c.fin = 1e6; c.prog = -1; c.remote = true; c.net = null; flashMsg(c.name + ' خرج من السباق'); } }
function remoteStep(c, h) {
  const m = c.net; if (!m) return;
  const b = c.buf;
  if (b && b.length > 1) {
    const now = performance.now() - Math.max(NET_DELAY, (c.gap || 0) * 0.5);
    let i = b.length - 2; while (i > 0 && b[i].t > now) i--;
    const a = b[i], z = b[i + 1], span = z.t - a.t;
    const u = span > 0 ? Math.max(0, Math.min(1.5, (now - a.t) / span)) : 1;
    c.x = a.m.x + (z.m.x - a.m.x) * u; c.z = a.m.z + (z.m.z - a.m.z) * u; c.y = a.m.y + (z.m.y - a.m.y) * u;
    c.h = lerpAngle(a.m.h, z.m.h, u);   /* the heading dead-reckons with the position, or a car in a turn lags a whole packet behind it */
    if (b[0].t < now - 500) b.shift();
  }
  c.vx = m.vx; c.vz = m.vz; c.speed = m.sp; c.idx = m.idx; c.prog = m.pr; c.lap = m.lap; c.lat = m.lat; c.boost = !!m.b; c.steer = m.st; c.rawSteer = m.st; c.shield = m.sh ? 1 : 0; c.spin = m.sn ? 0.4 : 0; c.stun = 0; c.wrot = (c.wrot || 0) + c.speed * h * 0.9;
  if (m.fin > 0 && !c.finished) { c.finished = true; c.fin = m.fin; noteFinish(c); }
}
function setupRaceOnline(info) {
  cars.forEach((c) => scene.remove(c.root)); cars = [];
  const grid = [[-3.5, -8], [3.5, -8], [-3.5, -17], [3.5, -17], [-3.5, -26], [3.5, -26], [-3.5, -35], [3.5, -35], [-3.5, -44]]; const startIdx = (k) => (NN + Math.round(k / SP)) % NN;
  for (const p of info.players) {
    const me = p.id === info.me; const c = new Car(models[Math.max(0, Math.min(5, p.car | 0))], me, me ? 'أنت' : p.name); c.pid = p.id; c.remote = !me; const s = grid[(p.slot | 0) % 9]; c.reset(startIdx(s[1]), s[0]); c.vx = c.vz = 0; c.skill = 1;
    if (me) player = c; else addTag(c); cars.push(c);
  }
  /* the car photographs solo uses: each racer's own country, so the field looks the same to everyone and
     nobody sees the retired 3D karts. A player whose country is missing falls back to the solo rotation. */
  const orest = ['egypt', 'saudi', 'uae', 'qatar', 'kuwait', 'palestine', 'morocco', 'jordan', 'lebanon'].filter((k) => k !== S.env);
  info.players.forEach((p, k) => { const c = cars[k]; if (!c) return; photoCar(c, p.cc || (p.id === info.me ? S.env : orest[k % orest.length])); });
  laps = info.laps || S.laps; finishOrder = []; netOrder = null; finPids = []; raceT = 0; fx.shake = 0; camInit = false; player.diffBase = 1; netStartT = performance.now(); _netWarn = false; _netWarnAt = 0; _netFreshSince = 0;
  $('#lapN').textContent = arN(1) + '/' + arN(laps); wantedPaint(); $('#mmWrap').style.display = '';
}
function setupRace() {
  cars.forEach((c) => scene.remove(c.root)); cars = [];
  const pm = models[S.car]; player = new Car(pm, true, 'أنت'); cosApply(player.root); cars.push(player);
  const others = [0, 1, 2, 3, 4, 5].filter((k) => k !== S.car); const grid = CUPRUN ? [[-3.5, -8], [3.5, -8], [-3.5, -17], [3.5, -17], [-3.5, -26], [3.5, -26], [-3.5, -35], [3.5, -35], [-3.5, -44]] : [[-3.5, -8], [3.5, -8], [-3.5, -17], [3.5, -17], [-3.5, -26], [3.5, -26]];
  const startIdx = (k) => (NN + Math.round(k / SP)) % NN;
  const slots = grid.slice(); const ps = slots.splice(4, 1)[0]; player.reset(startIdx(ps[1]), ps[0]);
  // the level owns the field: skill carries the whole spread now, so base stays at 1 and the numbers in DIFF are the only thing that changes between levels
  const D = DIF();
  const diffBase = 1.0;
  const RIVAL_CARS = ['egypt', 'uae', 'qatar', 'kuwait', 'morocco', 'jordan', 'lebanon', 'palestine'];
  for (let k = 0; !CUPRUN && k < D.rivals; k++) { const c = new Car(models[others[k % 5]], false, AINAMES[k]); const s = slots[k]; c.reset(startIdx(s[1]), s[0]); c.laneGoal = s[0]; c.laneT = s[0]; c.skill = (D.skill[0] + rnd() * (D.skill[1] - D.skill[0]));   /* the per-index penalty (- k * 0.006) is gone: it handed the back of the grid a permanently lower ceiling than the player's, which is the structural drift. The roll stays, because it is the shared RNG stream race setup depends on. */ c.defend = D.defend; const rid = RIVAL_CARS[(k + RIVAL_CARS.indexOf(S.env) + 1) % RIVAL_CARS.length]; c.ctry = rid;
    /* he asked for the countries' cars on the track, one per country. Until now a rival wore one of six
       plain colour bodies and photoRival() built its country card and never switched it on (sp.visible
       stayed false, unlike photoCar which the cup has always used), so the country was only a name in the
       results. photoCar is the path that works: it shows the country car and hides the plain body. */
    photoCar(c, rid); cars.push(c); }
  if (CUPRUN) {   // Arab Cup: the survivors are fixed countries, each with its own plate and its own strength for the whole cup
    CUPRUN.alive.forEach((id, k) => { const c = new Car(models[others[k % 5]], false, cupLabel(id)); const s = slots[k]; c.reset(startIdx(s[1]), s[0]); c.laneGoal = s[0]; c.laneT = s[0]; c.skill = cupSkill(CUPRUN, id); c.defend = Math.min(1, D.defend + (CUPRUN.strength === 'danger' || CUPRUN.hardcore ? 0.3 : CUPRUN.strength === 'strong' ? 0.15 : 0)); c.cupId = id; cars.push(c); photoCar(c, id); });
    photoCar(player, CUPRUN.plate);
  }
  if (!CUPRUN) { const rest = ['egypt', 'saudi', 'uae', 'qatar', 'kuwait', 'palestine', 'morocco', 'jordan', 'lebanon'].filter((k) => k !== S.env); photoCar(player, S.env); cars.slice(1).forEach((c, k) => photoCar(c, rest[k % rest.length])); }
  cars.forEach((c) => { c.vx = c.vz = 0; });
  laps = S.laps; finishOrder = []; raceT = 0; fx.shake = 0; camInit = false; player.diffBase = diffBase;
  $('#lapN').textContent = arN(1) + '/' + arN(laps); wantedPaint(); $('#mmWrap').style.display = '';
  ghostSetup();
}
function lapDone(c) {
  try { champLap(c); } catch (e) { }
  { const lt = raceT - (c.lapT0 || 0); c.lapT0 = raceT; if (lt > 0.5 && (!c.best || lt < c.best)) c.best = lt; }
  if (c.human && c.clean) c.cleanLaps = (c.cleanLaps || 0) + 1;
  c.clean = true;
  if (c.lap >= laps + 0) { /* lap counter counts completed laps; */ }
  if (c.lap >= laps && !c.finished) { c.finished = true; c.fin = raceT; finishOrder.push(c); noteFinish(c); if (c.human) { if (PUR.on && PUR.lvl > 0 && !PUR.busted) purEscape(true); c.finishedAuto = true; finishDelay = 1.4; sfx('fin'); setTimeout(() => sfx('cheer'), 300); const fr = rankOf(c);
        /* 2nd and 3rd speak the place, unless it is his best finish so far: then the pleased line. No stored best, no guessing. */
        const pb = statGet('bp');
        if (ONLINE && !isHostNet()) netEv({ e: 'orderq' });
        cm(fr === 1 ? 'win' : (fr === 2 || fr === 3) ? ((pb && fr < pb) ? 'podium-good' : (fr === 2 ? 'podium-2' : 'podium-3')) : fr === 4 ? 'podium-close' : 'lose', 1);
        try { const a = statAll(); if (!a.bp || fr < a.bp) { a.bp = fr; localStorage.setItem('ar-stat', JSON.stringify(a)); } } catch (e) { } } }
  else if (c.human) { const lt = raceT - lapStart; lapStart = raceT; sfx('lap'); if (c.lap === laps - 1 && window.COMMENT) COMMENT.fire('last'); flashMsg(`اللفة ${arN(c.lap)}/${arN(laps)} · ${fmt(lt)}`); if (!c.best || lt < c.best) c.best = lt; }
}
const fmt = (t) => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`; };
function isHostNet() { const o = window.__online && window.__online(); try { return !!(o && o.info && o.info().role === 'host'); } catch (e) { return false; } }
function orderIdx(c) { if (!netOrder || !c || !c.pid) return 1e6; const i = netOrder.indexOf(c.pid); return i < 0 ? 1e6 : i; }
function noteFinish(c) {
  if (!ONLINE || !c || !c.pid) return;
  if (finPids.indexOf(c.pid) >= 0) return;
  finPids.push(c.pid);
  if (isHostNet()) netEv({ e: 'order', list: finPids.slice() });
}
function rankOf(c) { let r = 1; for (const o of cars) { if (o === c) continue; const a = o.finished ? 1e9 - o.fin : o.prog, b = c.finished ? 1e9 - c.fin : c.prog; if (a > b) r++; } return r; }

/* ---------- بطل اليوم: the champion's ghost ----------
   A lap of mine is recorded while I drive it: position, height and heading, fifteen times a second.
   The fastest lap of the day is played back as a car in front of me - somebody's real run, never a
   number this file made up. It never collides, never counts in the order, and it has no effect on
   the race beyond being there to chase. */
let GHOST = null;                 /* { rec, s }: the record and its decoded samples */
let ghostCar = null;
const GS = { last: -1, a: [] };   /* the lap being recorded right now */

const GHOST_STEP = 1 / 15;   /* the ghost is recorded on a fixed 1/15 s grid, not once a frame: a phone at
                                10 fps and a tablet at 60 then produce the same shape, and playback can map
                                time straight onto samples without drifting */
function ghostSample() {
  if (!player || !player.human) return;
  const rel = raceT - lapStart;
  if (rel < 0) return;
  let guard = 0;
  while (GS.last + GHOST_STEP <= rel && guard++ < 8) {
    GS.last += GHOST_STEP;
    GS.a.push({ x: player.x, z: player.z, y: player.y, h: player.h });
    if (GS.a.length > 9000) GS.a.shift();
  }
}

function ghostLoad() {
  GHOST = null;
  try {
    const C = window.CHAMP; if (!C) return;
    const rec = C.current(S.env, S.diff);
    if (!rec) return;
    const s = C.decode(rec.g);
    if (!s || !s.n) return;
    GHOST = { rec: rec, s: s };
  } catch (e) { GHOST = null; }
}

function ghostClear() {
  if (ghostCar) { try { scene.remove(ghostCar.root); } catch (e) { } ghostCar = null; }
  if (window.CHAMP && CHAMP.hud) { try { CHAMP.hud(null); } catch (e) { } }
}

function crownTex() {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
  const g = cv.getContext('2d');
  g.font = '92px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('👑', 64, 70);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function ghostSetup() {
  ghostClear();
  if (ONLINE || CUPRUN) return;           /* a room has its own cars, and a cup round is an elimination */
  ghostLoad();
  if (!GHOST) return;
  const rec = GHOST.rec;
  /* the ghost wears the same car the card shows: the game's cruiser, in the champion's colour */

  const glist = models;
  const c = new Car(glist[Math.max(0, Math.min(glist.length - 1, rec.car | 0))], false, 'بطل اليوم · ' + (rec.nm || ''));
  c.remote = true; c.ghost = 1; c.reset(0, 0); c.vx = c.vz = 0;
  /* the ghost is the same car the player sees on the road - the country photo - held at arm's
     length: translucent and cold, so it still reads as a car you cannot touch */
  try { photoCar(c, rec.env || 'egypt'); } catch (e) { }
  if (c.photo) { try { c.photo.material.transparent = true; c.photo.material.opacity = 0.66; c.photo.material.color = new THREE.Color(0xa9dcff); } catch (e) { } }
  /* the ghost wears the champion's own car - their colour, their rims, their glass - drawn as a
     translucent body instead of the country photograph, so it reads as a car you cannot touch */
  try { cosApply(c.root, rec.wr || {}); } catch (e) { }
  if ((CHAMP_SRC || POLICE_SRC) && CAR_HEX[rec.car | 0]) {   /* his colour on the panels, so the ghost is still his */
    try {
      c.root.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const mm of ms) if (mm && (mm.name === 'Police White Pearl' || mm.name === 'Police white livery')) mm.color.set(CAR_HEX[rec.car | 0]);
      });
    } catch (e) { }
  }
  try {
    c.m.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of ms) { m.transparent = true; m.opacity = (CHAMP_SRC || POLICE_SRC) ? 0.74 : 0.68; m.depthWrite = false; if (m.color) m.color.lerp(new THREE.Color(0x7fd0ff), (CHAMP_SRC || POLICE_SRC) ? 0.38 : 0.6); if (m.emissive) m.emissive.setHex(0x0d2c4a); }
      o.castShadow = false; o.receiveShadow = false;
    });
  } catch (e) { }
  c.m.visible = true;
  c.tail.forEach((t) => { t.material.opacity = 0.25; t.scale.setScalar(0.6); });
  c.blink.forEach((b) => { b.material.opacity = 0; });
  if (c.blob) c.blob.visible = false;
  const cr = new THREE.Sprite(new THREE.SpriteMaterial({ map: crownTex(), transparent: true, depthTest: false, fog: false }));
  cr.scale.set(2.2, 2.2, 1); cr.position.set(0, 3.9, 0); cr.renderOrder = 21; c.root.add(cr);
  addTag(c);
  if (c.tag) { c.tag.position.set(0, 3.0, 0); c.tag.scale.set(5.6, 1.4, 1); }
  ghostCar = c;
}

function ghostFrame(dt) {
  try { ghostFrame_(dt); } catch (e) { ghostCar = null; }   /* a broken ghost must never stop the race */
}
function ghostFrame_(dt) {
  if (!ghostCar || !GHOST || !player) return;
  const rec = GHOST.rec;
  const rel = Math.max(0, raceT - lapStart);
  const t = Math.min(rel, +rec.t);
  const p = window.CHAMP && CHAMP.at(GHOST.s, t, rec);
  if (!p) return;
  ghostCar.x = p.x; ghostCar.z = p.z; ghostCar.y = p.y; ghostCar.h = p.h;
  ghostCar.root.position.set(p.x, p.y + Math.sin(tAll * 3.1) * 0.05, p.z);
  ghostCar.root.rotation.y = p.h;
  if (ghostCar.photo) ghostCar.photo.material.opacity = 0.6 + 0.1 * Math.sin(tAll * 4);
  const gi = nearest(p.x, p.z, ghostCar.hint || 0)[0]; ghostCar.hint = gi; ghostCar.idx = gi;
  let d = (player.idx | 0) - gi;
  if (d > NN / 2) d -= NN; if (d < -NN / 2) d += NN;
  const gap = (d * SP) / Math.max(10, player.speed);
  if (window.CHAMP && CHAMP.hud) {const el=document.getElementById('champHud');const old=el?.offsetWidth;CHAMP.hud({ t: rec.t, gap: rel <= +rec.t ? gap : null }); if(old!==document.getElementById('champHud')?.offsetWidth) hudStack();}
}

/* a finished lap of mine: hand it to the champion card, which decides whether it takes the crown */
function champLap(c) {
  const C = window.CHAMP; if (!C || !c || !c.human || ONLINE) return;   /* a room's lap is not a solo lap */
  const lt = raceT - (c.lapT0 || 0);
  const a = GS.a.slice(); GS.a = []; GS.last = -1;
  try { window.__cdbg = { lap: (window.__cdbg && window.__cdbg.lap || 0) + 1, lt: Math.round(lt * 100) / 100, n: a.length, last: (window.__cdbg && window.__cdbg.last) || null }; } catch (e) { }
  if (!(lt > 5) || a.length < 40) return;
  let out = null;
  try { out = C.onLap({ t: lt, env: S.env, diff: S.diff, car: S.car, veh: S.veh, worn: cosAll().worn, n: a.length, g: C.encode(a) }); } catch (e) { }
  try { window.__cdbg.out = out ? (out.beat ? 'beat' : 'slower') : 'null'; } catch (e) { }
  if (out && out.beat) {
    try { sfx('lap'); } catch (e) { }
    try { C.crown(out.rec, out.prev); } catch (e) { }
    ghostLoad();
  }
}

/* ---------- the champion's car, drawn once into the card ----------
   Same models and the same cosmetics the menu and the race wear, rendered to a picture through the
   renderer that is already here: no second WebGL context, and nothing that can drift from the race. */
const SHOT = { scene: null, cam: null, rt: {}, warm: false };
window.__champCarShot = champCarShot;   /* the card draws the champion's car with the game's own models */
function shotSetup(w, h) {
  if (!SHOT.scene) {
    SHOT.scene = new THREE.Scene();
    SHOT.cam = new THREE.PerspectiveCamera(30, w / h, 0.1, 200);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x2a2a38, 2.4); SHOT.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff4e2, 3.2); key.position.set(5, 8, 7); SHOT.scene.add(key);
    const rim = new THREE.DirectionalLight(0xffc47a, 2.4); rim.position.set(-6, 3, -7); SHOT.scene.add(rim);
    const fill = new THREE.DirectionalLight(0x9ec8ff, 1.2); fill.position.set(-4, 2, 6); SHOT.scene.add(fill);
  }
  try { SHOT.scene.environment = scene.environment || null; } catch (e) { }
  SHOT.cam.aspect = w / h; SHOT.cam.updateProjectionMatrix();
  const k = w + 'x' + h;
  if (!SHOT.rt[k]) SHOT.rt[k] = new THREE.WebGLRenderTarget(w, h, { colorSpace: THREE.SRGBColorSpace, depthBuffer: true });
  return SHOT.rt[k];
}
/* The champion is shown in the game's police cruiser: the one proper car in the garage that
   actually loads and that the pursuit already draws. It is fetched once, shared, and never
   blocks the menu - until it lands the card simply waits and repaints. */
let policeTried = 0;   /* 0 not asked, 1 loading, 2 ready, 3 will not load */
function policeOnce() {
  if (policeTried) return;
  policeTried = 1;
  try {
    ensureChampCar().then(() => {
      policeTried = CHAMP_SRC ? 2 : 3;
      try { window.dispatchEvent(new CustomEvent('champ:veh')); } catch (e) { }
    }).catch(() => { policeTried = 3; });
  } catch (e) { policeTried = 3; }
}
const vehTried = {};   /* one load attempt per family: a family that will not load must never re-enter */
function vehLoadOnce(v) {
  if (!v || v === 'kart' || vehTried[v]) return;
  vehTried[v] = 1;
  const done = (ok) => { vehTried[v] = ok ? 2 : 3; try { window.dispatchEvent(new CustomEvent('champ:veh')); } catch (e) { } };
  try {
    ensureVeh(v).then(() => done(!!(vmodels[v] && vmodels[v].length))).catch(() => done(false));
  } catch (e) { done(false); }
}
function champCarShot(idx, worn, w, h, veh) {
  if (!models || !models.length || !renderer) return '';
  let fam = null;
  if (veh === 'police') {
    if (!CHAMP_SRC) { policeOnce(); if (policeTried !== 3) return ''; fam = POLICE_SRC ? [POLICE_SRC] : models; }   /* never an empty card */
    else fam = [CHAMP_SRC];
  } else if (veh && veh !== 'kart' && !(vmodels[veh] && vmodels[veh].length)) {
    vehLoadOnce(veh);
    if (vehTried[veh] !== 3) return '';
    fam = models;
  } else {
    fam = (veh && vmodels[veh] && vmodels[veh].length) ? vmodels[veh] : models;
  }
  w = Math.max(160, Math.min(1000, w | 0)); h = Math.max(60, Math.min(700, h | 0));
  let m = null, rt = null;
  try {
    rt = shotSetup(w, h);
    m = fam[Math.max(0, Math.min(fam.length - 1, idx | 0))].clone(true);
    const ud = fam[Math.max(0, Math.min(fam.length - 1, idx | 0))].userData || {};
    m.scale.setScalar(ud.sc || CARSCALE);
    m.traverse((o) => { if (o.isMesh && o.material) o.material = Array.isArray(o.material) ? o.material.map((x) => x.clone()) : o.material.clone(); });
    try { cosApply(m, worn || {}); } catch (e) { }
    if (veh === 'police' && CAR_HEX[idx | 0]) {   /* the champion's colour on the cruiser's white panels */
      try {
        m.traverse((o) => {
          if (!o.isMesh || !o.material) return;
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const mm of ms) if (mm && (mm.name === 'Police White Pearl' || mm.name === 'Police white livery')) mm.color.set(CAR_HEX[idx | 0]);
        });
      } catch (e) { }
    }
    if (veh === 'police') { const rq = +(Q.get('shotrot') || 0); if (rq) m.rotation.y += rq * Math.PI / 180; m.updateMatrixWorld(true); }
    m.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m);
    const ctr = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    m.position.sub(ctr);
    const grp = new THREE.Group(); grp.add(m); SHOT.scene.add(grp);
    /* frame the car itself: the long axis fills most of the width, so the card shows a car and not a
       car-shaped speck in a wide empty picture */
    const ext = Math.max(size.x, size.z * 0.94, size.y * 1.5);
    const vf = SHOT.cam.fov * Math.PI / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * SHOT.cam.aspect);
    const fit = veh === 'police' ? (+(Q.get('shotfit') || 1.34)) : 1.16;
    const dist = Math.max(2.4, (ext * 0.5) / Math.tan(hf / 2) * fit);
    SHOT.cam.position.set(dist * 0.52, size.y * 0.45 + dist * 0.30, dist * 0.74);
    SHOT.cam.lookAt(0, size.y * 0.06, 0);
    const oldT = renderer.getRenderTarget(), oldC = new THREE.Color(); renderer.getClearColor(oldC); const oldA = renderer.getClearAlpha();
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear();
    renderer.render(SHOT.scene, SHOT.cam);
    const buf = new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf);
    renderer.setRenderTarget(oldT); renderer.setClearColor(oldC, oldA);
    SHOT.scene.remove(grp);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'); const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const src = (h - 1 - y) * w * 4, dst = y * w * 4;
      img.data.set(buf.subarray(src, src + w * 4), dst);
    }
    g.putImageData(img, 0, 0);
    return cv.toDataURL('image/webp', 0.88);
  } catch (e) {
    try { if (m && m.parent) m.parent.remove(m); } catch (e2) { }
    return '';
  }
}

/* start a race against the champion: same road, same level, so the ghost is a real lap of it */
async function champStart() {
  if (ONLINE) return false;
  ghostLoad();
  if (!GHOST) { startGame(); return true; }
  try { localStorage.setItem('ar-daily-saved', JSON.stringify({ env: S.env, diff: S.diff, car: S.car, laps: S.laps, lapsUser: S.lapsUser || 0 })); } catch (e) { }
  S.env = GHOST.rec.env; S.diff = GHOST.rec.diff | 0;
  S.laps = Math.max(2, Math.min(5, S.laps | 0 || 3)); S.lapsUser = 1;
  if (APPLIED !== S.env) { try { await setEnv(S.env); } catch (e) { } }
  try { makeTrackData(); buildTrack(); if (models.length) showMenuCar(); } catch (e) { }
  startGame();
  return true;
}

/* ---------- audio ---------- */
let AC = null, engineSrc = null, engineGain, skidSrc, skidGain, master, bufs = {}, synth = null, soundOn = localStorage.getItem('aq-sound') !== 'off';
const audioLoad = async (n) => { try { const r = await fetch(`racing/audio/${n}.ogg`); const b = await AC.decodeAudioData(await r.arrayBuffer()); bufs[n] = b; return true; } catch (e) { return false; } };
window.__audioInit = audioInit;   /* the splash tap is the first gesture: it calls this, so the menu music starts where the game starts */
function audioInit() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  const C = window.AudioContext || window.webkitAudioContext; if (!C) return; AC = new C(); master = AC.createGain(); master.gain.value = soundOn ? 0.8 : 0; master.connect(AC.destination);
  audioLoad('engine').then((ok) => {
    if (ok && AC) { engineSrc = AC.createBufferSource(); engineSrc.buffer = bufs.engine; engineSrc.loop = true; engineGain = AC.createGain(); engineGain.gain.value = 0; engineSrc.connect(engineGain); engineGain.connect(master); engineSrc.start(); }
    else synthEngine();
  });
  audioLoad('skid').then((ok) => { if (ok) { skidSrc = AC.createBufferSource(); skidSrc.buffer = bufs.skid; skidSrc.loop = true; skidGain = AC.createGain(); skidGain.gain.value = 0; skidSrc.connect(skidGain); skidGain.connect(master); skidSrc.start(); } });
  musicInit();
}
/* the two one-shot race samples, the impact and the crowd roar: they load when a race starts, not with the menu.
   The engine and the skid stay in audioInit because they are continuous and have to be there on the first frame of a race. */
let RSFX = 0;
function raceSfxInit() { if (RSFX || !AC) return; RSFX = 1; audioLoad('impact'); audioLoad('cheer');
  if (CR && CR.a && !CR.a.src) { CR.a.preload = 'auto'; CR.a.src = 'racing/audio/crowd.ogg'; }   /* the crowd is asked for here, at the race, not waited on a timer tick */ }
function synthEngine() {
  const o1 = AC.createOscillator(), o2 = AC.createOscillator(), f = AC.createBiquadFilter(), g = AC.createGain(); o1.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 600; g.gain.value = 0;
  o1.connect(f); o2.connect(f); f.connect(g); g.connect(master); o1.start(); o2.start(); synth = { o1, o2, f, g };
}
function noiseBurst(d, vol, f0, f1) {
  if (!AC) return; const n = Math.floor(AC.sampleRate * d), b = AC.createBuffer(1, n, AC.sampleRate), a = b.getChannelData(0); for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = AC.createBufferSource(); s.buffer = b; const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.8; f.frequency.setValueAtTime(f0, AC.currentTime); f.frequency.exponentialRampToValueAtTime(f1, AC.currentTime + d);
  const g = AC.createGain(); g.gain.value = vol; s.connect(f); f.connect(g); g.connect(master); s.start();
}
function beep(f, d, v, type, to) { if (!AC) return; const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain(); o.type = type || 'sine'; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + d); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v || 0.3, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g); g.connect(master); o.start(t); o.stop(t + d + 0.02); }
function sfx(k, a) {
  if (!AC || !soundOn) return;
  if (k === 'hit') { if (bufs.impact) { const s = AC.createBufferSource(), g = AC.createGain(); s.buffer = bufs.impact; g.gain.value = 0.35 + 0.6 * (a || 0.5); s.connect(g); g.connect(master); s.start(); } else noiseBurst(0.25, 0.5, 900, 200); }
  else if (k === 'nitro') { noiseBurst(0.9, 0.38, 500, 3200); beep(180, 0.5, 0.2, 'sawtooth', 600); }
  else if (k === 'pad') { beep(500, 0.3, 0.25, 'triangle', 1400); noiseBurst(0.5, 0.22, 800, 3000); }
  else if (k === 'cd') beep(660, 0.18, 0.3, 'square'); else if (k === 'go') { beep(990, 0.5, 0.32, 'square'); }
  else if (k === 'lap') { beep(880, 0.12, 0.25, 'triangle'); setTimeout(() => beep(1320, 0.25, 0.25, 'triangle'), 110); }
  else if (k === 'fin') { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.3, 0.28, 'triangle'), i * 120)); }
  else if (k === 'click') beep(520, 0.07, 0.2, 'triangle');
  else if (k === 'cheer') { if (bufs.cheer) { const s = AC.createBufferSource(), g = AC.createGain(); s.buffer = bufs.cheer; g.gain.value = 0.45; s.connect(g); g.connect(master); s.start(); } else for (let i = 0; i < 5; i++) setTimeout(() => noiseBurst(0.9, 0.16, 700 + i * 150, 2200 + i * 200), i * 160); }   /* a real crowd roar when the sample is there, the old noise bursts only as a fallback */
  else if (k === 'pass') { noiseBurst(0.35, 0.22, 400, 2500); }
  else if (k === 'horn') { beep(392, 0.35, 0.18, 'sawtooth'); beep(494, 0.35, 0.14, 'sawtooth'); }
  else if (k === 'pop') beep(900, 0.09, 0.18, 'sine', 1500);
  else if (k === 'boom') { noiseBurst(0.6, 0.7, 1400, 90); beep(90, 0.4, 0.4, 'sawtooth', 40); }
  else if (k === 'rocket') { noiseBurst(0.5, 0.3, 2400, 600); }
  else if (k === 'pick') { beep(700, 0.08, 0.22, 'triangle', 1000); setTimeout(() => beep(1200, 0.12, 0.22, 'triangle'), 80); }
  else if (k === 'siren') { beep(820, 0.17, 0.085, 'square', 560); setTimeout(() => beep(560, 0.17, 0.085, 'square', 820), 180); }
}
function audioUpdate() {
  if (!AC || !soundOn) return; const p = player; const t = AC.currentTime; const run = state === 'race' || state === 'cd' || state === 'finished';
  const sp = p ? clamp(p.speed / (MAXV * 1.3), 0, 1.2) : 0; const thr = run ? 1 : 0;
  if (engineGain) { engineGain.gain.setTargetAtTime(run ? 0.2 + 0.25 * sp : 0, t, 0.08); engineSrc.playbackRate.setTargetAtTime(0.55 + sp * 1.55 + (p && p.boost ? 0.3 : 0), t, 0.06); }
  if (synth) { const fr = 55 + sp * 190 + (p && p.boost ? 40 : 0); synth.o1.frequency.setTargetAtTime(fr, t, 0.05); synth.o2.frequency.setTargetAtTime(fr / 2, t, 0.05); synth.f.frequency.setTargetAtTime(400 + sp * 1800, t, 0.05); synth.g.gain.setTargetAtTime(run ? 0.12 + 0.12 * sp : 0, t, 0.08); }
  if (skidGain) skidGain.gain.setTargetAtTime(run && p && p.slip > 5 && p.speed > 18 ? clamp(p.slip / 14, 0.15, 0.8) * 0.7 : 0, t, 0.05);
}

/* ---------- HUD / input ---------- */
const hud = { spd: $('#spd'), nit: $('#nitFill'), pos: $('#posN'), lap: $('#lapN'), tm: $('#timeN'), msg: $('#msg'), cd: $('#cd'), mm: $('#mm') };
const netWarnEl = $('#netWarn'); let _netWarn = false, netStartT = 0, _netWarnAt = 0, _netFreshSince = 0;
const BADGE_PEEK = true; let _peekEl = null, _peekRect = null, _peekAt = 0, _peekOn = false, _peekV = null;
function flashMsg(t, priority=4) { hudNotice(hud.msg,'on',1800,priority,t); }
const fxc = $('#fx'), fxg = fxc.getContext('2d'); function sizeFx() { fxc.width = innerWidth / 2; fxc.height = innerHeight / 2; }
let _dl = 0;
function drawLines(sp, boost) {
  if (_dl++ & 1) return;
  fxg.clearRect(0, 0, fxc.width, fxc.height); if (REDUCED) return; const k = clamp((sp - 0.3) / 0.45, 0, 1) + (boost ? 0.5 : 0); if (k < 0.05) return;
  const w = fxc.width, h = fxc.height, cx = w / 2, cy = h * 0.46; fxg.lineCap = 'round';
  for (let i = 0; i < 46; i++) { const a = Math.random() * 6.283, r0 = (0.34 + Math.random() * 0.5) * Math.max(w, h) * 0.55, r1 = r0 + (30 + 120 * k) * (0.5 + Math.random()); fxg.strokeStyle = `rgba(255,255,255,${(0.1 + Math.random() * 0.22) * Math.min(1, k)})`; fxg.lineWidth = 1 + Math.random() * 1.6; fxg.beginPath(); fxg.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0 * 1.2); fxg.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1 * 1.2); fxg.stroke(); }
}
/* The gold loop is the track outline and the red dots are rivals from cars. This is a full-track map, not a range or pursuit gauge. PUR.bust powers the separate chase bar. */
const mmc = hud.mm; let mmg = mmc.getContext('2d'); let mmBounds;
function mmInit() { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < NN; i++) { a = Math.min(a, px[i]); b = Math.max(b, px[i]); c = Math.min(c, pz[i]); d = Math.max(d, pz[i]); } const s = 84 / Math.max(b - a, d - c); mmBounds = { a, c, s, ox: (96 - (b - a) * s) / 2, oz: (96 - (d - c) * s) / 2 }; }
let _mmN = 0, _mmTrk = null;
function mmDraw() {
  if ((_mmN++ & 3) && _mmTrk) return;
  const B = mmBounds; if (!_mmTrk) { _mmTrk = document.createElement('canvas'); _mmTrk.width = _mmTrk.height = 96; const o = mmg; mmg = _mmTrk.getContext('2d'); mmTrack(B); mmg = o; }
  mmg.clearRect(0, 0, 96, 96); mmg.drawImage(_mmTrk, 0, 0);
  for (const c of cars) { const X = (c.x - B.a) * B.s + B.ox, Y = 96 - ((c.z - B.c) * B.s + B.oz); mmg.fillStyle = c.human ? '#fff' : '#ff5a4a'; mmg.beginPath(); mmg.arc(X, Y, c.human ? 4.2 : 3, 0, 7); mmg.fill(); if (c.human) { mmg.strokeStyle = '#d9302c'; mmg.lineWidth = 1.5; mmg.stroke(); } }
}
function mmTrack(B) {
  mmg.lineWidth = 5; mmg.strokeStyle = 'rgba(0,0,0,.55)'; mmg.lineJoin = 'round'; mmg.beginPath();
  for (let i = 0; i <= NN; i += 4) { const k = i % NN; const X = (px[k] - B.a) * B.s + B.ox, Y = 96 - ((pz[k] - B.c) * B.s + B.oz); i ? mmg.lineTo(X, Y) : mmg.moveTo(X, Y); } mmg.closePath(); mmg.stroke(); mmg.lineWidth = 2.4; mmg.strokeStyle = '#f4c56f'; mmg.stroke();
}
function bindHold(el, key) {
  const on = (e) => { e.preventDefault(); touch[key] = true; el.classList.add('down'); try { el.setPointerCapture(e.pointerId); } catch (_) { } audioInit(); };
  const off = (e) => { touch[key] = false; el.classList.remove('down'); };
  el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('lostpointercapture', off); el.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindHold($('#bL'), 'l'); bindHold($('#bR'), 'r'); bindHold($('#bGas'), 'g'); bindHold($('#bBrk'), 'k'); bindHold($('#bNit'), 'n');
{ const a = $('#bAuto'); const upd = () => { a.classList.toggle('on', !!S.autogas); a.textContent = S.autogas ? 'بنزين تلقائي ✓' : 'بنزين تلقائي'; }; upd(); a.addEventListener('pointerdown', (e) => { e.preventDefault(); S.autogas = !S.autogas; saveS(); upd(); }); }
const pad = $('#pad'), ring = $('#ring'), dotEl = $('#dot'), hintEl = $('#hint'); const fing = { id: null, x0: 0, y0: 0 }; const PADR = 62, STEER_PX = 70; let hintDone = false;
function padSet(e) {
  const dx = e.clientX - fing.x0, dy = e.clientY - fing.y0; const ax = clamp((Math.abs(dx) - 3) / (STEER_PX - 3), 0, 1), sx = Math.sign(dx) * Math.pow(ax, 1.25);
  touch.s = sx; touch.n = dy < -48; touch.b = dy > 95;
  dotEl.style.transform = `translate(${clamp(dx, -PADR, PADR)}px,${clamp(dy, -70, 70)}px)`; ring.classList.toggle('n', touch.n); ring.classList.toggle('dr', touch.b);
}
pad.addEventListener('pointerdown', (e) => { if (e.target.closest && e.target.closest('#dial,#nitroBtn')) return; if (!hintDone) { hintDone = true; hintEl.classList.add('off'); } return; /* steering now lives on the bottom dial */
  if (fing.id !== null) return; e.preventDefault(); fing.id = e.pointerId; fing.x0 = e.clientX; fing.y0 = e.clientY; try { pad.setPointerCapture(e.pointerId); } catch (_) { }
  ring.style.left = e.clientX + 'px'; ring.style.top = e.clientY + 'px'; ring.classList.add('on'); padSet(e); audioInit(); if (!hintDone) { hintDone = true; hintEl.classList.add('off'); }
});
pad.addEventListener('pointermove', (e) => { if (e.pointerId === fing.id) { e.preventDefault(); padSet(e); } });
const padEnd = (e) => { if (e.pointerId !== fing.id) return; fing.id = null; touch.s = 0; touch.n = false; touch.b = false; ring.classList.remove('on', 'n', 'dr'); dotEl.style.transform = ''; };
pad.addEventListener('pointerup', padEnd); pad.addEventListener('pointercancel', padEnd); pad.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => { keys[e.code] = true; if (e.code === 'KeyC') cycleCam(); if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); if (e.code === 'Enter' && state === 'menu') startGame(); });
addEventListener('keyup', (e) => { keys[e.code] = false; });
function cycleCam() { camMode = (camMode + 1) % 3; flashMsg(['كاميرا خلفية', 'كاميرا بعيدة', 'كاميرا المقدمة'][camMode]); }
$('#bCam').addEventListener('click', cycleCam);
$('#bSnd').addEventListener('click', () => { soundOn = !soundOn; localStorage.setItem('aq-sound', soundOn ? 'on' : 'off'); if (master) master.gain.value = soundOn ? 0.8 : 0; $('#bSnd').textContent = soundOn ? '🔊' : '🔇'; audioInit(); });
$('#bSnd').textContent = soundOn ? '🔊' : '🔇';
$('#bMenu').addEventListener('click', () => toMenu());
function playerInput() {
  const L = keys.ArrowLeft || keys.KeyA, R = keys.ArrowRight || keys.KeyD; const ks = (R ? 1 : 0) - (L ? 1 : 0);
  return { steer: ks || touch.s || ((touch.r ? 1 : 0) - (touch.l ? 1 : 0)) || 0, throttle: !TUI || !!S.autogas || !!touch.g, brake: !!touch.k || !!(keys.ArrowDown || keys.KeyS || keys.ShiftLeft || keys.ShiftRight), drift: !!touch.b, nitro: !(window.DAILY && DAILY.noNitro()) && !!(keys.Space || keys.KeyN || keys.ArrowUp || touch.n) };
}
// keyboard steering sign: right = +steer means turning toward +r (car's right). Our r vector = (cos h,-sin h)=> heading increases turn toward +x at h=0 ... handled by sign below.

// a level switch swaps the layout descriptor and rebuilds the road in the same document
function setLevel(v) {
  if (v === S.diff) return;
  S.diff = v; if (!S.lapsUser) S.laps = DIF().laps; saveS();
  if (state !== 'menu' && typeof toMenu === 'function') toMenu();
  makeTrackData(); buildTrack();
  if (typeof showMenuCar === 'function' && models.length) showMenuCar();
}

/* ---------- menu ---------- */
/* The country card is absolutely positioned from the top with a content-driven height, and in portrait the menu
   column runs about 38 px longer, so the last button hangs below the card's rounded bottom edge. Measured at 390
   wide: card bottom 570, الجراج bottom 608. This makes the card meet the column instead of guessing a padding,
   and clears the inline height whenever the window is not portrait. */
function fitCardToColumn() {
  const cp = document.querySelector('#menu .cpan');
  if (!cp) return;
  if (innerHeight <= innerWidth) { cp.style.height = ''; return; }
  const btns = [].slice.call(document.querySelectorAll('#menu button')).filter((b) => /الجراج/.test(b.textContent || ''));
  const gar = btns[btns.length - 1];
  if (!gar) return;
  cp.style.height = '';
  const cb = cp.getBoundingClientRect(), gb = gar.getBoundingClientRect();
  if (gb.bottom > cb.bottom + 1) cp.style.height = Math.round(cb.height + (gb.bottom - cb.bottom)) + 'px';
}
function buildMenu() {
  const MENU_CTRY = ['egypt', 'saudi', 'uae', 'qatar', 'kuwait', 'palestine', 'morocco', 'jordan', 'lebanon'];
  const FLAG = { egypt: 'eg', saudi: 'sa', uae: 'ae', qatar: 'qa', kuwait: 'kw', palestine: 'ps', morocco: 'ma', jordan: 'jo', lebanon: 'lb' };
  const LBL = { egypt: 'مصر', saudi: 'السعودية', uae: 'الإمارات', qatar: 'قطر', kuwait: 'الكويت', palestine: 'فلسطين', morocco: 'المغرب', jordan: 'الأردن', lebanon: 'لبنان' };
  const PLATE = { egypt: 'racing/env/src/eg-track-v2.webp', saudi: 'racing/env/src/sa-track.jpg', uae: 'racing/env/src/ae-src.jpg', qatar: 'racing/env/src/qa-src.jpg', kuwait: 'racing/env/src/kw-src.jpg', palestine: 'racing/env/src/ps-src.jpg', morocco: 'racing/env/src/ma-src.jpg', jordan: 'racing/env/src/jo-src.jpg', lebanon: 'racing/env/src/lb-src.jpg' };
  if (MENU_CTRY.indexOf(S.env) < 0) S.env = 'egypt';
  /* the first road comes from the account, not from a default: a Jordanian opening the game for the first time
     should not be racing the Egypt road with مصر ticked. Seeding happens here, on the first menu build, because
     the account country arrives from the server after boot. A road the player picked is never touched - S.envUser
     is set the moment he taps a country, so a saved Egypt and a defaulted Egypt are different states. If the
     account country is missing or is not one of the nine, the default above stands. */
  let _noSave = false; try { _noSave = !localStorage.getItem(SKEY); } catch (e) { }
  if (_noSave && !S.envUser && !window.__envSeeded && !window.__envSeedAsked) {   /* a first run only: a returning player is never re-seeded */
    window.__envSeedAsked = 1;
    setTimeout(() => {   /* after the module has finished loading, so the country helpers and the server value exist */
      try {
        const seed = (typeof ctryServer === 'function' && ctryServer()) || (typeof ctryGet === 'function' && ctryGet()) || null;
        window.__envSeeded = 1;
        if (seed && MENU_CTRY.indexOf(seed) >= 0 && seed !== S.env) {
          S.env = seed; saveS();
          if (APPLIED !== seed) { try { setEnv(seed); } catch (e) { } }
          buildMenu();
        }
      } catch (e) { window.__envSeedAsked = 0; }
    }, 0);
  }
  const CK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
  { const es = $('#eSel'); es.innerHTML = '';
    // the level sits under the country grid: the player picks the road here and the race starts from it
    const ld = $('#lvlDesc'); if (ld) ld.textContent = DIF().desc;
    /* three difficulties, so three dots, and the gold one follows the level that is actually set */
    { const ds = document.querySelectorAll('#menu .dots i'); for (let i = 0; i < ds.length; i++) ds[i].style.background = i === S.diff ? 'var(--gold)' : 'rgba(255,255,255,.3)'; }
    fitCardToColumn();
    const ls = $('#lvlSel'); if (ls) { ls.innerHTML = ''; [[0, 'سهل'], [1, 'صعب'], [2, 'صعب جدا']].forEach(([v, tt]) => { const b = document.createElement('button'); b.className = v === S.diff ? 'on' : ''; b.textContent = tt; b.onclick = () => { sfx('click'); audioInit(); if (v === S.diff) return; setLevel(v); buildMenu(); }; ls.appendChild(b); }); }
    MENU_CTRY.forEach((k) => {
      const b = document.createElement('button'); b.className = 'fc' + (k === S.env ? ' on' : '');
      b.setAttribute('aria-label', LBL[k]); b.dataset.k = k;
      const fi = document.createElement('img'); fi.className = 'fi'; fi.src = 'racing/flags/' + FLAG[k] + '.png'; fi.alt = ''; b.appendChild(fi);
      const nm = document.createElement('span'); nm.className = 'fn'; nm.textContent = LBL[k]; b.appendChild(nm);
      const ck = document.createElement('span'); ck.className = 'ck'; ck.innerHTML = CK; b.appendChild(ck);
      b.onclick = () => { sfx('click'); audioInit(); S.env = k; S.envUser = 1; saveS(); buildMenu(); if (APPLIED !== k) setEnv(k); };
      es.appendChild(b);
    });
    const hero = $('#heroCar');
    if (hero) { const url = 'racing/env/cars/' + S.env + '-v2.webp'; const refl = $('#heroRefl'); const wrap = $('#heroWrap');
      hero.onerror = () => { hero.style.visibility = 'hidden'; if (refl) refl.style.visibility = 'hidden'; };
      hero.onload = () => { hero.style.visibility = ''; if (refl) { refl.style.visibility = ''; refl.src = url; } };
      hero.src = url;
      if (wrap) { const GY = { egypt: 84.5, saudi: 84.5, uae: 86, qatar: 86, kuwait: 86, palestine: 86, morocco: 86, jordan: 86, lebanon: 85 }; wrap.style.setProperty('--gy', String(GY[S.env] || 85)); wrap.style.setProperty('--carMask', 'url(' + url + ')'); }
      const m2 = $('#menu'); if (m2) m2.dataset.env = S.env; }
    const m = $('#menu');
    if (m) { const A = $('#bgA'), B = $('#bgB'); const top = m.dataset.top === 'B' ? B : A, back = top === A ? B : A;
      if (!m.dataset.bg) { top.style.backgroundImage = PLATE[S.env] ? 'url(' + PLATE[S.env] + ')' : 'none'; top.style.opacity = 1; m.dataset.top = top === B ? 'B' : 'A'; m.dataset.bg = S.env; }
      else if (m.dataset.bg !== S.env) { back.style.backgroundImage = PLATE[S.env] ? 'url(' + PLATE[S.env] + ')' : 'none'; back.style.opacity = 1; top.style.opacity = 0; m.dataset.top = back === B ? 'B' : 'A'; m.dataset.bg = S.env; } }
    const cv = $('#coinV'), gv = $('#gemV');
    if (cv) cv.textContent = (+localStorage.getItem('ar-coins') || 0).toLocaleString('en-US');
    if (gv) gv.textContent = (+localStorage.getItem('ar-gems') || 0).toLocaleString('en-US');
  }
  const cs = $('#carSel'); cs.innerHTML = ''; CAR_FILES.forEach((f, k) => { const b = document.createElement('button'); b.className = 'sw' + (S.car === k ? ' on' : ''); b.style.setProperty('--c', CAR_HEX[k]); b.setAttribute('aria-label', CAR_NAMES[k]); b.onclick = () => { S.car = k; saveS(); buildMenu(); sfx('click'); audioInit(); showMenuCar(); }; cs.appendChild(b); });
  const seg = (id, items, cur, cb) => { const el = $(id); el.innerHTML = ''; items.forEach(([v, t]) => { const b = document.createElement('button'); b.textContent = t; if (v === cur) b.className = 'on'; b.onclick = () => { cb(v); saveS(); buildMenu(); sfx('click'); audioInit(); }; el.appendChild(b); }); };
  seg('#diffSel', [[0, 'سهل'], [1, 'صعب'], [2, 'صعب جدا']], S.diff, (v) => { if (v === S.diff) return; setLevel(v); buildMenu(); });   // the level owns the road, and switching it rebuilds the road in place
  seg('#lapSel', [[2, '٢'], [3, '٣'], [4, '٤'], [5, '٥']], S.laps, (v) => { S.laps = v; S.lapsUser = 1; });
  seg('#fSel', [['auto', 'تلقائي'], ['30', '30 (أبرد)'], ['45', '45'], ['60', '60']], S.fpscap, (v) => { S.fpscap = v; saveS(); });
  seg('#qSel', [['auto', 'تلقائي'], ['low', 'منخفضة'], ['med', 'متوسطة'], ['high', 'عالية']], S.quality, (v) => { S.quality = v; if (v !== 'auto') qLevel = QLEVELS.indexOf(v); else qLevel = matchMedia('(pointer:coarse)').matches ? 1 : 2; _baseLevel = qLevel; _rung = 0; applyQuality(); buildTrack(); });
  $('#best').textContent = S.best ? `أفضل زمن سباق: ${fmt(S.best)}` : '';
  if (window.DAILY) DAILY.paintCard();
}
function useVeh() { models.length = 0; (vmodels[S.veh] && vmodels[S.veh].length ? vmodels[S.veh] : vmodels.kart).forEach((x) => models.push(x)); }
let menuCar = null; function showMenuCar() { if (menuCar) scene.remove(menuCar.root); if (!models.length) return; menuCar = new Car(models[S.car], true, ''); cosApply(menuCar.root); photoCar(menuCar, S.env); menuCar.reset(Math.round(8 / SP) % NN, 0); const f = trackFrame(menuCar.idx); menuCar.root.position.set(menuCar.x, f.y, menuCar.z); menuCar.root.rotation.y = menuCar.h; }
function toMenu() { try { if (state === 'race' || state === 'finished' || state === 'cd') perfFlush('quit'); } catch (e) { } finishDelay = null; hudClearNotices(); ghostClear(); champRace = false; purClear(); if (CUPRUN) cupRestore(); { const nt = document.getElementById('nearTint'); if (nt) nt.style.opacity = '0'; } if (ONLINE) { ONLINE = null; if (window.__endOnline) window.__endOnline(); $('#again').style.display = ''; } state = 'menu'; paintMenuName(); $('#menu').classList.add('on'); $('#hud').classList.remove('on'); $('#results').classList.remove('on'); cars.forEach((c) => scene.remove(c.root)); cars = []; player = null; showMenuCar(); camInit = false;
  // the menu has to re-read the saved level here, otherwise the level buttons keep showing the one from before the race
  buildMenu(); if (window.DAILY) DAILY.raceEnd(); dailyRestorePrefs(); try { if (window.CHAMP) CHAMP.paint(); } catch (e) { } }
/* تحدي اليوم: بيحفظ اختيارات اللاعب، يلبّس السباق خطة اليوم، ويبدأ */
async function dailyStartDaily(p) {
  if (!p) return false;
  try { localStorage.setItem('ar-daily-saved', JSON.stringify({ env: S.env, diff: S.diff, car: S.car, laps: S.laps, lapsUser: S.lapsUser || 0 })); } catch (e) { }
  if (window.DAILY) DAILY.begin(p);
  S.diff = p.diff | 0; S.car = p.car | 0; S.laps = p.laps | 0; S.lapsUser = 1;
  if (APPLIED !== p.country) { await setEnv(p.country); }
  makeTrackData(); buildTrack();
  if (models.length) showMenuCar();
  startGame();
  return true;
}
function dailyRestorePrefs() {
  var raw = null; try { raw = localStorage.getItem('ar-daily-saved'); } catch (e) { }
  if (!raw) return;
  try { localStorage.removeItem('ar-daily-saved'); } catch (e) { }
  var s = {}; try { s = JSON.parse(raw) || {}; } catch (e) { return; }
  if (!s.env) return;
  S.diff = s.diff | 0; S.car = s.car | 0; S.laps = s.laps | 0; S.lapsUser = s.lapsUser | 0; saveS();
  if (APPLIED !== s.env) setEnv(s.env).then(function () { makeTrackData(); buildTrack(); showMenuCar(); buildMenu(); });
  else { makeTrackData(); buildTrack(); showMenuCar(); buildMenu(); }
}
/* ---------- the race's own art, held before anything is shown ----------
   The countdown used to run while the rivals' photographs and the crowd plate were still coming in, so
   the first seconds of every race showed the fallbacks: the 3D karts instead of the car photographs, and
   the blocky stand-in crowd instead of the real plate. The race is not shown now until the art is here. */
const CAR_IDS = ['egypt', 'saudi', 'uae', 'qatar', 'kuwait', 'palestine', 'morocco', 'jordan', 'lebanon'];
const ART = { p: null, done: false };
function raceArt() {
  if (ART.p) return ART.p;
  const jobs = CAR_IDS.map(photoReady);
  jobs.push(crowdReady(crowdWantKey), crowdReady('front'));
  try { jobs.push(ensurePolice()); } catch (e) { }                                   /* the cruisers' body: without it the first cop is a kart */
  try { if (S.veh !== 'kart' && !vmodels[S.veh].length) jobs.push(ensureVeh(S.veh)); } catch (e) { }   /* his car set, if it is still on the wire */
  const all = Promise.all(jobs.map((p) => Promise.resolve(p).catch(() => { })));
  let capT = 0;
  const cap = new Promise((res) => { capT = setTimeout(() => { console.warn('art gate: timed out, starting anyway'); res(); }, 20000); });
  ART.p = Promise.race([all, cap]).then(() => { clearTimeout(capT); ART.done = true; });
  return ART.p;
}
function gateOn(msg) { const g = $('#gate'); if (!g) return; const m = $('#gateMsg'); if (m && msg) m.textContent = msg; g.classList.add('on'); }
function gateOff() { const g = $('#gate'); if (g) g.classList.remove('on'); }
let policeAsk = null;
window.__policeReady = () => !!POLICE_SRC;
function ensurePolice() { if (POLICE_SRC || policeAsk) return policeAsk; policeAsk = loadGLB(POLICE_BODY.src).then((sc) => { POLICE_SRC = prepPolice(sc, POLICE_BODY); _warmDirty = 1; }).catch((e) => { console.warn('police', e); POLICE_SRC = null; }); return policeAsk; }
/* the champion's car: the newest cruiser body, prepared through the same pipeline as the pursuit's.
   Its own copy, so changing what the champion rides never changes what chases the player. */
let CHAMP_SRC = null, champCarAsk = null;
function ensureChampCar() {
  if (CHAMP_SRC || champCarAsk) return champCarAsk;
  const spec = POLICE_BODIES.next;
  champCarAsk = loadGLB(spec.src).then((sc) => { CHAMP_SRC = prepPolice(sc, spec); }).catch((e) => { console.warn('champ car', e); CHAMP_SRC = null; });
  return champCarAsk;
}   /* one fetch, shared by every race in the session */
function startGame() {
  if (glPaused) return;
  if (!ART.done) {   /* nothing is shown until the photographs and the crowd are really here: no karts, no box crowd */
    pendingStart = true; busy(1, 'بنجهّز السباق…'); gateOn('بنجهّز السباق…');
    raceArt().then(() => { gateOff(); busy(-1); });
    return;
  }
  try { ensurePolice(); } catch (e) { } if (APPLIED !== S.env) { pendingStart = true; if (!ENVLOADS[S.env]) setEnv(S.env); return; } hintEl.classList.add('off');
  audioInit(); raceSfxInit(); sfx('click'); placeSpeed(); setTimeout(placeSpeed, 350); setTimeout(placeSpeed, 1200);   /* the HUD boxes only exist once the race screen is up, so the placement runs again after it paints */ if (menuCar) { scene.remove(menuCar.root); menuCar = null; } $('#menu').classList.remove('on'); $('#results').classList.remove('on'); $('#hud').classList.add('on');hudClearNotices();hudStack();
  cmLoad();
  if (ONLINE) setupRaceOnline(ONLINE); else setupRace(); resetItems(); stuntReset(); purClear(); PUR.on = !ONLINE && !CUPRUN && !Q.get('nopursuit');   /* ?nopursuit is a capture lever, like ?autopilot: it lets a harness finish a lap */ if (window.DAILY) DAILY.raceStart(PUR);   /* a cup round is an elimination and an online race cannot sync a car that only exists on one screen */ $('#again').style.display = ONLINE ? 'none' : ''; finishDelay = null; try { perfReset(); } catch (e) { } state = 'cd'; cdEnd = cdEndAt(ONLINE && ONLINE.at, Q.get('skipcd') ? 0.05 : Math.max(0.2, +(Q.get('cd') || 3.99))); cdT = Math.max(0, (cdEnd - Date.now()) / 1000); lastCd = 4; cdPlace(); lapStart = 0;
  // far camera is the default at the start of every race; a mid-race choice is not carried over
  camMode = 1; camInit = false; _camSnap = true;
  // the plate is anchored to the camera horizon, so draw the first countdown frame from the racing pose instead of the menu pose
  fov = camera.aspect < 0.8 ? 74 : 64; camera.fov = fov; camera.updateProjectionMatrix();
  updateCamera(1 / 60);
  warmCompile();
  /* the cruisers are not in the scene at the green light - the first one is created when the pursuit starts
     heating, which is mid-race - so their programs were compiled on the first frame a cruiser appeared.
     One is built here, compiled with everything else, and removed again, so nothing about the police is
     compiled while the race is running. */
  try {
    if (typeof POLICE_SRC !== 'undefined' && POLICE_SRC && player) {
      const t = purCop(0); scene.add(t.root); t.root.updateMatrixWorld(true);
      renderer.compile(scene, camera);
      scene.remove(t.root);
    }
  } catch (e) { }
  hitchStart();
}
/* The race draws things the menu never does: rival bodies and their photographs, the particle sprites, the
   front-row crowd. Left lazy, all of that compiled on the first frame that showed them, and that frame was
   measured at 736 ms against a 55 ms median - a freeze on the green light on any device. So it is done here,
   while the player is pressing play: every program in the scene is compiled, every texture uploaded, and one
   explicit frame is drawn so the driver does the work now instead of at the start. Measured after: the first
   race frame went from 736 ms to 85 ms, and no frame in the race passed 200 ms. The warm-up itself costs a
   pause on the press of play instead, which is the trade: one pause where he expects one, not a freeze where
   he does not. */
/* Same work as v177, cut into pieces and paid where there is free time instead of on the press of play.
   The compile is the part that has to happen on the press; the texture uploads then ride one per frame on the
   countdown, and the explicit frame goes after them. Measured on a software renderer: 111 ms of compile on the
   press, 18 ms of uploads spread over the countdown, and the first race frame dropped from 736 ms to 57 ms,
   which is the median of a normal race frame. What is left is the shader compile itself, which happens the
   first time a material is drawn and cannot be split across frames - so it lands on the first countdown frame,
   where a scene change is expected, instead of on the green light. */
let _warmStage = 0, _warmTex = null, _warmIdx = 0, _warmDirty = 0;   /* late arrivals still need their programs compiled */
const WARM = window.__warm = { compile: 0, tex: 0, texMax: 0, texN: 0, texTotal: 0, draw: 0 };
function warmCompile() {
  const t0 = performance.now();
  try { renderer.compile(scene, camera); } catch (e) { }
  WARM.compile = +(performance.now() - t0).toFixed(1);
  _warmStage = 1;
}
function warmTextures() {   /* one texture per frame, never the whole set in one frame */
  if (!_warmTex) {
    _warmTex = []; const seen = new Set();
    try {
      scene.traverse((o) => {
        if (!o.material) return;
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'envMap']) { const t = m && m[k]; if (t && t.image && !seen.has(t)) { seen.add(t); _warmTex.push(t); } }
      });
    } catch (e) { }
  }
  const t0 = performance.now();
  const t = _warmTex[_warmIdx++];
  if (t) { try { renderer.initTexture(t); } catch (e) { } }
  const c = performance.now() - t0;
  WARM.tex = +(WARM.tex + c).toFixed(1); WARM.texMax = Math.max(WARM.texMax, +c.toFixed(1));
  WARM.texN = _warmIdx; WARM.texTotal = _warmTex.length;
  if (_warmIdx >= _warmTex.length) _warmStage = 2;
}
function warmDraw() {
  const t0 = performance.now();
  try { renderer.render(scene, camera); } catch (e) { }
  WARM.draw = +(performance.now() - t0).toFixed(1);
  _warmStage = 3;
}
function warmStep() { if (_warmStage === 1) warmTextures(); else if (_warmStage === 2) warmDraw(); }
/* the countdown numeral is placed under the speed cluster: the panel is opaque, so any numeral drawn at its height is sliced */
function cdPlace() { const s = document.querySelector('#hud .speed'); if (!s || !hud.cd) return; const r = s.getBoundingClientRect(); if (r.height > 0) hud.cd.style.top = Math.round(r.bottom + 18) + 'px'; }
/* the speedometer used to sit in the centre of the screen, over the car. It now lives in the bottom-left,
   right of the steering arrows in landscape and above the pad in portrait, and it is placed from the live boxes
   so it cannot land on the lap, rank, time, rail, weapon or arrow boxes. */
let _psN = 0; try { window.__psCount = () => _psN; } catch (e) { }
function placeSpeed() { _psN++;
  const sp = document.querySelector('#hud .speed'); if (!sp) return;
  const W = innerWidth, H = innerHeight;
  sp.style.setProperty('right', 'auto', 'important');
  sp.style.setProperty('bottom', 'auto', 'important');
  sp.style.setProperty('transform', 'none', 'important');
  sp.style.setProperty('margin', '0', 'important');
  /* the panel is pinned to its own content: on a narrow viewport it could collapse to a thin column
     with the digits spilling out of it, and a pinned width and an auto height cannot do that */
  sp.style.removeProperty('width');   /* measured fresh every run: a pinned width from a bigger screen must not stick */
  sp.style.setProperty('white-space', 'nowrap', 'important');
  sp.style.setProperty('height', 'auto', 'important');
  const swPin = Math.max(sp.offsetWidth || 0, sp.scrollWidth || 0, 104);
  sp.style.setProperty('width', swPin + 'px', 'important');
  /* the scan works in visual pixels: a zoomed panel is smaller on screen than its own offsetWidth */
  const rb = sp.getBoundingClientRect();
  const sw = Math.max(Math.round(rb.width) || 0, 80), sh = Math.max(Math.round(rb.height) || 0, 40);
  /* every live control box, read now instead of guessed: the weapon button, the item dial, the wanted
     chip and its bar, the breakaway/nitro/gas buttons and the auto-gas toggle only exist during a race,
     and the wanted ones only once a chase starts, so this list is re-read every time it runs */
  const SEL = ['#hud .top', '#lapN', '#posN', '#timeN', '#hud .icons', '#mmWrap', '#tctl .tl', '#tctl .tr',
    '#pur', '#pur .bar', '#bAuto', '#bBrk', '#bNit', '#bGas', '#bL', '#bR', '#itemBtn', '#dial', '#champHud',
    '#netWarn', '#dropCue', '#hint', '#bCam', '#bMenu'];
  const boxes = SEL.map((q) => { const e = document.querySelector(q); if (!e) return null; const r = e.getBoundingClientRect(); if (!r.width || !r.height) return null; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return null;   /* a box that is fading in still counts: it will be there in a frame */ return { x: r.x, y: r.y, w: r.width, h: r.height }; })
    .filter(Boolean);
  /* the car is not a HUD box, so it is projected here and added to the clearance list: the speed cluster must not sit over it either */
  try {
    const pl = window.__race && window.__race.player, cam = window.__cam;
    if (pl && cam) {
      const obj = pl.root || pl; cam.updateMatrixWorld();
      const bb = new THREE.Box3().setFromObject(obj); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let k = 0; k < 8; k++) {
        const v = new THREE.Vector3(k & 1 ? bb.max.x : bb.min.x, k & 2 ? bb.max.y : bb.min.y, k & 4 ? bb.max.z : bb.min.z).project(cam);
        const sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      }
      if (x1 > x0 && y1 > y0) boxes.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
  } catch (e) { }
  const hit = (a, b) => a.x < b.x + b.w + 4 && b.x < a.x + a.w + 4 && a.y < b.y + b.h + 4 && b.y < a.y + a.h + 4;   /* 4px of air, not 8: on a 360px-tall screen the one free slot is only a few pixels wider than the cluster */
  /* the top bar is the ceiling: the cluster sits UNDER lap/rank/time, never on them */
  let ceil = 0;
  const bar = document.querySelector('#hud .top');
  if (bar) { const br = bar.getBoundingClientRect(); if (br.height > 0) ceil = br.bottom; }
  const y0 = Math.round(Math.max(6, ceil + 6));
  /* a scan, not a short list of guesses: the top-left corner first, then the top-right, then the nearest
     free cell down the two edges. A screen where the top band is full still gets a side spot instead of a
     fallback on top of a control. */
  try { window.__psBoxes = boxes.map((b) => [Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h)]); } catch (e) { }
  let pick = null, bestCost = 1e9;
  for (let y = y0; y + sh <= H - 6; y += 8) {
    for (let x = 8; x + sw <= W - 8; x += 8) {
      const r = { x, y, w: sw, h: sh };
      if (boxes.some((b) => hit(r, b))) continue;
      const cost = (y - y0) * 4 + Math.min(x - 8, W - sw - 8 - x);
      if (cost < bestCost) { bestCost = cost; pick = r; }
    }
    if (pick && bestCost <= (y - y0) * 4) break;   /* nothing lower can beat this row */
  }
  if (!pick) pick = { x: 8, y: y0 };
  /* on a very short screen the panel carries a CSS zoom, and a zoomed element's own left/top are in its
     zoomed units: divide back so the box lands where the scan put it */
  const z = Math.max(0.5, Math.min(1, parseFloat(getComputedStyle(sp).zoom) || 1));
  sp.style.setProperty('left', Math.round(pick.x / z) + 'px', 'important');
  sp.style.setProperty('top', Math.round(pick.y / z) + 'px', 'important');
}
/* the boxes this placement depends on come and go during a race: the wanted chip appears when a chase
   starts, the weapon button when he picks something up, the breakaway buttons on a breakaway. Every one
   of those changes a class or a style inside #hud, so the placement re-runs on any such change. */
let _psT = 0;
function placeSpeedSoon() { clearTimeout(_psT); _psT = setTimeout(placeSpeed, 120); }
try {
  const hudEl = document.getElementById('hud');
  if (hudEl && window.MutationObserver) new MutationObserver(placeSpeedSoon).observe(hudEl, { attributes: true, attributeFilter: ['class'], subtree: true, childList: true });   /* style was in here too, and the nitro bar sets width every frame */
} catch (e) { }
try { window.__placeSpeed = placeSpeed; } catch (e) { }
addEventListener('resize', placeSpeed);
placeSpeed();
let lastCd = 4;
let cdEnd = 0;   /* wall clock the countdown ends at: online, both clients aim at the host's stamp instead of counting locally */
function cdEndAt(at, localSec) {
  const now = Date.now();
  const local = now + localSec * 1000;
  if (typeof at !== 'number' || !isFinite(at)) return local;
  const left = at - now;
  if (left <= 0) return now;
  return now + Math.min(left, 4000);
}
let pendingStart = !!window.__earlyGo; window.__gameLoaded = true;
$('#go').addEventListener('click', () => { if (busyN > 0 || !(window.__race && window.__race.ready)) { pendingStart = true; const go = $('#go'); go.dataset.t = go.dataset.t || (go.querySelector('span')||go).textContent; (go.querySelector('span')||go).textContent = 'جاري التجهيز… هيبدأ لوحده'; $('#busyMsg').textContent = 'بنجهّز السباق… هيبدأ أول ما يخلص'; $('#busy').classList.add('on'); return; } startGame(); }); $('#again').addEventListener('click', startGame); $('#toMenu').addEventListener('click', toMenu);

/* ---------- results on his art ---------- */
let resEl = null;
/* the results card has two arrangements: the 1280x801 stage his art was drawn for, and a 430x900 portrait column
   for a phone held upright. Same elements, same wording, same art - only the geometry changes. */
let RES_MODE = null;
const RES_BOX = {
  land: { w: 1280, h: 801,
    title: 'left:435px;top:10px;width:410px;height:52px;font-size:24px',
    tro:   'left:535px;top:60px;width:210px;height:190px',
    bars:  [[300, 383, 675, 37], [300, 437, 675, 37], [300, 491, 675, 37]],
    barFont: 19,
    pay:   'left:285px;top:552px;width:340px;height:60px;font-size:24px',
    bal:   'left:650px;top:552px;width:350px;height:60px;font-size:24px',
    note:  'left:255px;top:624px;width:745px;height:32px;font-size:18px',
    menu:  'left:255px;top:668px;width:150px;height:75px;font-size:20px',
    again: 'left:465px;top:668px;width:355px;height:75px;font-size:20px',
    store: 'left:850px;top:668px;width:150px;height:75px;font-size:20px',
    dly:   { top: 741, w: 1000, f: 26 } },
  port: { w: 430, h: 900,
    title: 'left:15px;top:26px;width:400px;height:52px;font-size:27px',
    tro:   'left:150px;top:84px;width:130px;height:118px',
    bars:  [[25, 214, 380, 46], [25, 270, 380, 46], [25, 326, 380, 46]],
    barFont: 21,
    pay:   'left:222px;top:394px;width:186px;height:64px;font-size:29px',
    bal:   'left:22px;top:394px;width:186px;height:64px;font-size:29px',
    note:  'left:18px;top:470px;width:394px;height:76px;font-size:16px',
    menu:  'left:18px;top:566px;width:118px;height:70px;font-size:19px',
    again: 'left:146px;top:566px;width:140px;height:70px;font-size:19px',
    store: 'left:296px;top:566px;width:118px;height:70px;font-size:19px',
    dly:   { top: 660, w: 400, f: 19 } }
};
function layoutResults(mode) {
  const B = RES_BOX[mode]; if (!B || !resEl) return;
  const set = (id, css) => { const e = document.getElementById(id); if (e) e.style.cssText = 'position:absolute;' + css; };
  set('rTitle', B.title);
  set('rTrophy', B.tro);
  B.bars.forEach((b, i) => {
    const e = document.getElementById('rBar' + i);
    if (!e) return;
    e.style.cssText = 'position:absolute;left:' + b[0] + 'px;top:' + b[1] + 'px;width:' + b[2] + 'px;height:' + b[3] + 'px;font-size:' + B.barFont + 'px';
    if (mode === 'port') {
      e.style.background = 'linear-gradient(90deg,rgba(255,255,255,.055),rgba(255,255,255,.02))';
      e.style.border = '1px solid rgba(255,210,130,.20)';
      e.style.borderRadius = '12px';
      e.style.padding = '0 46px 0 16px';
      e.style.justifyContent = 'flex-start';
    } else { e.style.background = ''; e.style.border = ''; e.style.borderRadius = ''; e.style.padding = '0 40px 0 130px'; }
    const ic = document.getElementById('rIco' + i);
    if (ic) { ic.style.display = mode === 'port' ? 'block' : 'none'; ic.style.top = (b[1] + Math.round((b[3] - 24) / 2)) + 'px'; ic.style.left = (b[0] + b[2] - 34) + 'px'; }
  });
  set('rPay', B.pay); set('rBal', B.bal); set('rNote', B.note);
  set('rBtnMenu', B.menu); set('rBtnAgain', B.again); set('rBtnStore', B.store);
  const n = document.getElementById('rNote');
  if (n) { n.style.display = 'flex'; n.style.alignItems = 'center'; n.style.justifyContent = 'center'; n.style.textAlign = 'center'; n.style.lineHeight = '1.45'; }
  const scrim = document.getElementById('rScrim');
  if (scrim) scrim.style.display = mode === 'port' ? 'block' : 'none';
  const pn = document.getElementById('rPanel');
  if (pn) pn.style.display = mode === 'port' ? 'block' : 'none';
  resEl.classList.toggle('land', mode === 'land');
  ['rPod0','rPod1','rPod2'].forEach((id) => { const e = document.getElementById(id); if (e) e.style.display = mode === 'land' ? 'flex' : 'none'; });
  /* the portrait panel used to run to the bottom of the stage with a third of it empty under the buttons.
     It now ends 28px below the action row, and the whole card - title, trophy, panel - is centred as one block. */
  if (mode === 'port') {
    const S = 131;
    ['rTitle','rTrophy','rBar0','rBar1','rBar2','rIco0','rIco1','rIco2','rPay','rBal','rNote','rBtnMenu','rBtnAgain','rBtnStore'].forEach((id) => {
      const e = document.getElementById(id); if (e && e.style.top) e.style.top = (parseFloat(e.style.top) + S) + 'px';
    });
    if (pn) { pn.style.top = (196 + S) + 'px'; pn.style.height = '468px'; }
  }
  ['rPay', 'rBal'].forEach((id) => {
    const e = document.getElementById(id); if (!e) return;
    if (mode === 'port') { e.style.background = 'rgba(255,255,255,.06)'; e.style.border = '1px solid rgba(255,210,130,.28)'; e.style.borderRadius = '16px'; e.style.justifyContent = 'center'; e.style.padding = '0 8px'; e.style.overflow = 'hidden'; }
    else { e.style.background = ''; e.style.border = ''; e.style.borderRadius = ''; e.style.justifyContent = 'flex-start'; e.style.padding = '0 40px 0 0'; }
  });
  const d = document.getElementById('dlyArt');
  if (d) { d.style.top = B.dly.top + 'px'; d.style.width = B.dly.w + 'px'; d.style.fontSize = B.dly.f + 'px'; }
}
function resFit() {
  const st = resEl; if (!st) return;
  const mode = innerHeight > innerWidth * 1.02 ? 'port' : 'land';
  const B = RES_BOX[mode];
  if (mode !== RES_MODE) { RES_MODE = mode; layoutResults(mode); }
  st.style.width = B.w + 'px'; st.style.height = B.h + 'px';
  const sc = Math.min(innerWidth / B.w, innerHeight / B.h);
  st.style.transform = 'translate(-50%,-50%) scale(' + sc + ')';
  const a = document.getElementById('rArt');
  if (a) { a.style.width = B.w + 'px'; a.style.height = B.h + 'px'; a.style.objectFit = mode === 'port' ? 'cover' : 'fill'; a.style.filter = mode === 'port' ? 'brightness(.92) saturate(1.05)' : ''; a.style.objectPosition = mode === 'port' ? '50% 38%' : ''; }
  const d = document.getElementById('dlyArt');
  if (d) { d.style.top = B.dly.top + 'px'; d.style.width = B.dly.w + 'px'; d.style.fontSize = B.dly.f + 'px'; }
}
function buildResultsStage() {
  if (resEl) return resEl;
  const css = document.createElement('style');
  css.textContent = '#resStage{position:absolute;left:50%;top:50%;width:1280px;height:801px;transform-origin:50% 50%;z-index:1}'
    + '#resStage.land .rpay svg{display:none}'
    + '#resStage .rpod{position:absolute;display:none;align-items:flex-start;justify-content:center;text-align:center;font:800 21px/1.1 Cairo,sans-serif;color:#ffe6b0;text-shadow:0 2px 6px rgba(0,0,0,.9)}'
    + '#resStage>img{position:absolute;inset:0;width:1280px;height:801px;display:block}'
    + '#resStage>img#rTrophy{inset:auto;right:auto;bottom:auto;left:535px;top:60px;width:210px;height:190px;filter:drop-shadow(0 6px 18px rgba(0,0,0,.55)) drop-shadow(0 0 22px rgba(255,180,60,.55))}'
    + '#resStage .rt{position:absolute;display:flex;align-items:center;justify-content:center;font:800 24px/1 Cairo,sans-serif;color:#ffe6b0;text-shadow:0 0 14px rgba(255,140,40,.8)}'
    + '#resStage .rb{position:absolute;display:flex;align-items:center;justify-content:flex-start;padding:0 40px 0 130px;font:700 19px/1 Cairo,sans-serif;color:#f3e7d2;text-shadow:0 1px 3px rgba(0,0,0,.8)}'
    + '#resStage .rb b{color:#ffd27a;font-weight:800}'
    + '#resStage .rpay{position:absolute;display:flex;align-items:center;justify-content:flex-start;padding:0 40px 0 0;font:800 24px/1 Cairo,sans-serif;color:#ffe08a;text-shadow:0 0 12px rgba(255,150,40,.85)}'
    + '#resStage .rbtn{position:absolute;border:0;border-radius:16px;font:800 20px/1 Cairo,sans-serif;color:#fff;cursor:pointer}'
    + '#resStage .rbtn.red{background:linear-gradient(180deg,#ff3d3d,#9c0b0b);box-shadow:0 0 22px rgba(255,50,50,.75)}'
    + '#resStage .rbtn.dark{background:linear-gradient(180deg,#2a2b30,#141518);box-shadow:inset 0 0 0 2px rgba(255,70,70,.45)}';
  document.head.appendChild(css);
  resEl = document.createElement('div'); resEl.id = 'resStage';
  const art = document.createElement('img'); art.id = 'rArt'; art.src = 'racing/screens/results.jpg'; art.alt = ''; resEl.appendChild(art);
  { const pn = document.createElement('div'); pn.id = 'rPanel'; pn.style.cssText = 'position:absolute;left:10px;top:196px;width:410px;height:694px;display:none;border-radius:26px 26px 22px 22px;background:linear-gradient(180deg,rgba(20,16,11,.965) 0%,rgba(11,9,8,.975) 40%,rgba(8,7,8,.98) 100%);border:1px solid rgba(255,196,90,.34);box-shadow:0 -18px 40px rgba(0,0,0,.55),0 16px 50px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,210,140,.25)'; resEl.appendChild(pn); }
  { const sc = document.createElement('div'); sc.id = 'rScrim'; sc.style.cssText = 'position:absolute;inset:0;display:none;background:linear-gradient(180deg,rgba(6,5,8,.46) 0%,rgba(6,5,8,.12) 26%,rgba(6,5,8,.55) 46%,rgba(6,5,8,.55) 100%)'; resEl.appendChild(sc); }
  { const tr = document.createElement('img'); tr.id = 'rTrophy'; tr.src = 'racing/ui/trophy-gold.png'; tr.alt = '';
    tr.style.pointerEvents = 'none';
    resEl.appendChild(tr); }
  const mk = (tag, c, txt) => { const e = document.createElement(tag); e.style.cssText = 'position:absolute;' + c; if (txt) e.textContent = txt; resEl.appendChild(e); return e; };
  mk('div', 'left:435px;top:10px;width:410px;height:52px').className = 'rt'; resEl.querySelector('.rt').id = 'rTitle';
  const bars = [[300, 383, 675, 37], [300, 437, 675, 37], [300, 491, 675, 37]];
  bars.forEach((b, i) => { const e = mk('div', 'left:' + b[0] + 'px;top:' + b[1] + 'px;width:' + b[2] + 'px;height:' + b[3] + 'px'); e.className = 'rb'; e.id = 'rBar' + i; e.innerHTML = '<span></span><b></b>'; });
  const pay = mk('div', 'left:285px;top:560px;width:340px;height:60px'); pay.className = 'rpay'; pay.id = 'rPay';
  const bal = mk('div', 'left:650px;top:560px;width:350px;height:60px'); bal.className = 'rpay'; bal.id = 'rBal';
  /* the wide card gets its row icons from the art; the portrait card has to draw them itself */
  { const svg = [
      'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="4" y="3" width="2.4" height="18" rx="1" fill="#ffd27a"/><path d="M6.4 4h13l-2.6 4.2 2.6 4.2h-13z" fill="#ffe6b0"/><g fill="#221a0e"><rect x="8.4" y="4.6" width="3" height="3"/><rect x="14.4" y="4.6" width="3" height="3"/><rect x="11.4" y="7.6" width="3" height="3"/><rect x="8.4" y="10.6" width="3" height="1.6"/><rect x="14.4" y="10.6" width="3" height="1.6"/></g></svg>'),
      'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="13.5" r="7.2" fill="none" stroke="#ffd27a" stroke-width="2"/><rect x="10.7" y="1.8" width="2.6" height="3" rx="1" fill="#ffd27a"/><rect x="8.6" y="4.2" width="6.8" height="1.8" rx="0.9" fill="#ffd27a"/><path d="M12 10v4l2.8 2" stroke="#ffe6b0" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>'),
      'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2.2c2.6 3.4 1.1 5.4 2.9 7 1.3 1.2 3.4 2.3 3.4 5.4a6.3 6.3 0 1 1-12.6 0c0-2.3 1.1-3.6 2.2-4.7.3 1.5 1 2.4 2 2.7-.6-3.6.6-7.6 2.1-10.4z" fill="#ffb347"/><path d="M12 12.4c1.4 1.6 2.2 2.6 2.2 4a2.2 2.2 0 1 1-4.4 0c0-1.4.9-2.6 2.2-4z" fill="#ffe6b0"/></svg>')
    ];
    svg.forEach((u, i) => { const ic = document.createElement('div'); ic.id = 'rIco' + i; ic.style.cssText = 'position:absolute;width:24px;height:24px;display:none;background:center/24px 24px no-repeat url(' + u + ');filter:drop-shadow(0 1px 2px rgba(0,0,0,.7))'; resEl.appendChild(ic); }); }
  { const pod = [[300,318],[486,318],[672,318]]; pod.forEach((q, i) => { const e = mk('div', 'left:' + q[0] + 'px;top:' + q[1] + 'px;width:200px;height:48px'); e.className = 'rpod'; e.id = 'rPod' + i; }); }
  const note = mk('div', 'left:255px;top:624px;width:745px;height:32px;display:flex;align-items:center;justify-content:center;font:800 18px/1 Cairo,sans-serif;color:#ffcf8a;text-align:center;text-shadow:0 2px 5px rgba(0,0,0,.85)'); note.id = 'rNote';
  const bMenu = mk('button', 'left:255px;top:660px;width:150px;height:75px', 'القائمة'); bMenu.id = 'rBtnMenu'; bMenu.className = 'rbtn dark'; bMenu.onclick = () => { sfx('click'); toMenu(); };
  const bAgain = mk('button', 'left:465px;top:660px;width:355px;height:75px', 'سباق جديد'); bAgain.id = 'rBtnAgain'; bAgain.className = 'rbtn red'; bAgain.onclick = () => { sfx('click'); startGame(); };
  const bStore = mk('button', 'left:850px;top:660px;width:150px;height:75px', 'المتجر'); bStore.id = 'rBtnStore'; bStore.className = 'rbtn dark'; bStore.onclick = () => { sfx('click'); openStore(); };
  const resWrap = document.getElementById('results'); resWrap.appendChild(resEl); bgFill(resWrap, 'racing/screens/results.jpg');
  const old = document.getElementById('resTitle'); const card = old && old.parentNode; if (card && card.id !== 'results') card.style.display = 'none';
  addEventListener('resize', resFit);
  RES_MODE = null; resFit();
  return resEl;
}
function drawResults(rk, me, rows, total, bank, bestLap, raceTime, gemAward) {
  buildResultsStage();
  const t = document.getElementById('rTitle'); if (t) t.textContent = PUR.busted ? 'اتقبض عليك!' : me === 1 ? 'فزت بالسباق!' : 'المركز ' + arN(me) + ' من ' + arN(rk.length);
  { const pod = [1, 0, 2]; pod.forEach((place, i) => { const e = document.getElementById('rPod' + i); if (!e) return; const c = rk[place]; e.textContent = c ? (c.human ? 'أنت' : c.name) : ''; }); }   /* the wide card's podium art has three circles and no names; middle is the winner */
  const ISO = (t) => '\u2066' + t + '\u2069'; /* LTR isolate: a number pair keeps its own direction inside RTL text */
  const set = (i, k, v) => { const e = document.getElementById('rBar' + i); if (!e) return; e.textContent = k + ':  ' + ISO(v); };
  set(0, 'مركزك', arN(me) + '/' + arN(rk.length));
  set(1, 'أفضل لفة', bestLap ? fmt(bestLap) : '—');
  set(2, 'زمن السباق', raceTime ? fmt(raceTime) : '—');
  const p = document.getElementById('rPay'); if (p) p.innerHTML = '<span style="display:inline-flex;align-items:center;gap:6px">' + STORE_COIN_SVG + '<span style="direction:ltr;unicode-bidi:isolate">+' + arG(total) + '</span></span>';
  const bl = document.getElementById('rBal'); if (bl) bl.innerHTML = '<span style="display:inline-flex;align-items:center;gap:6px">' + STORE_GEM_SVG + '<span style="direction:ltr;unicode-bidi:isolate">+' + arN(gemAward > 0 ? gemAward : 0) + '</span></span>';   /* both fields are gains, and both are LTR-isolated so the plus never flips to the right of the digit */
  const d = document.getElementById('resPay'); if (d) d.style.display = 'none';
  resFit();
}

function repaintResults() {
  if (state !== 'finished') return;
  const rk = cars.slice().sort((a, b) => (orderIdx(a) - orderIdx(b)) || (b.finished - a.finished) || (a.finished ? a.fin - b.fin : b.prog - a.prog));
  const me = rk.indexOf(player) + 1;
  { const pod = [1, 0, 2]; pod.forEach((place, i) => { const e = document.getElementById('rPod' + i); if (!e) return; const c = rk[place]; e.textContent = c ? (c.human ? 'أنت' : c.name) : ''; }); }   /* the wide card's podium art has three circles and no names; middle is the winner */
  $('#resTitle').textContent = PUR.busted ? 'اتقبض عليك!' : me === 1 ? 'فزت بالسباق!' : `المركز ${arN(me)}`;
  $('#resList').innerHTML = rk.map((c, k) => `<li class="${c.human ? 'me' : ''}"><b>${arN(k + 1)}</b><span>${c.human ? 'أنت' : c.name}</span><em>${c.finished ? fmt(c.fin) : '—'}</em></li>`).join('');
  const pn = $('#posN'); if (pn) pn.textContent = '\u2066' + arN(me) + '/' + arN(cars.length) + '\u2069';
}
/* ---- frame-time telemetry ----------------------------------------------------------------
   One small row per race, posted after the results screen. The owner has reported a stutter four
   times and the only honest source of his frame times is his own phone. Sampling is a subtraction
   per frame; the network touch is one POST at the end, and every failure is swallowed so a phone
   with no signal plays exactly as before. No per-frame network, no new identifier: the device
   secret the earning layer already uses, hashed on the server. */
const PERF = { f: [], last: 0, sent: false, t0: 0, progs0: 0, steps: [] };
let _perfAdv = 0, _perfRen = 0;   /* ms spent in the simulation step and in drawing, per frame */
try { window.__perf = PERF; } catch (e) { }
function perfReset() { PERF.f.length = 0; PERF.progs0 = 0; PERF.last = 0; PERF.sent = false; PERF.t0 = 0; }
function perfFrame(ts) {
  if (state !== 'race' || _hid || document.hidden) { PERF.last = 0; return; }
  if (!PERF.last) { PERF.last = ts; PERF.t0 = ts; return; }
  const d = ts - PERF.last; PERF.last = ts;
  if (d > 0 && d < 5000) PERF.f.push([d, Math.round((ts - PERF.t0) / 100) / 10, +(_perfAdv || 0).toFixed(1), +(_perfRen || 0).toFixed(1)]);
}
function perfFlush(why) {
  if (PERF.sent || PERF.f.length < 8) return;   /* a phone that manages eight frames in a race still has a story to tell */
  PERF.sent = true;
  const ds = PERF.f.map((x) => x[0]).sort((a, b) => a - b);
  const at = (q) => ds[Math.min(ds.length - 1, Math.floor(ds.length * q))];
  const worst = PERF.f.slice().sort((a, b) => b[0] - a[0]).slice(0, 5);
  const payload = {
    build: 'v288',   /* the release letter: the beacon's ver string and this are rewritten together by the release step */
    lvl: (S.diff | 0), trk: String(S.env || ''), pur: !!PUR.on,
    dpr: +(window.devicePixelRatio || 1).toFixed(2),
    frames: ds.length, p50: +at(0.5).toFixed(1), p95: +at(0.95).toFixed(1),
    o50: ds.filter((x) => x > 50).length, o100: ds.filter((x) => x > 100).length,
    /* frames where the frame time is much larger than the work we measured inside it: the unassigned
       part. Counting it per race is what turns "a cut or two" into a rate instead of an anecdote. */
    out: PERF.f.filter((f) => f[0] - ((f[2] || 0) + (f[3] || 0)) > 30).length,
    outP50: +((function () { const u = PERF.f.map((f) => Math.max(0, f[0] - ((f[2] || 0) + (f[3] || 0)))).sort((a, b) => a - b); return u.length ? u[(u.length * 0.5) | 0] : 0; })()).toFixed(1),
    q: _rung, pr: +renderer.getPixelRatio().toFixed(2), steps: PERF.steps.slice(0, 8),
    progs0: PERF.progs0, progs1: (renderer.info && renderer.info.programs) ? renderer.info.programs.length : -1,
    worst: worst.map((w) => [+w[0].toFixed(1), w[1], +(w[2] || 0).toFixed(1), +(w[3] || 0).toFixed(1)]),   /* [frame ms, race s, sim ms, draw ms] */
    why: String(why || 'end')
  };
  let sec = '', nm = '';
  try { sec = localStorage.getItem('ar-earn-id') || ''; } catch (e) { }
  try { nm = (S && S.name) || localStorage.getItem('aq-name') || localStorage.getItem('aq-nm') || ''; } catch (e) { }
  try {
    fetch(HITCH_SB + 'perf_put', {
      method: 'POST', cache: 'no-store',
      headers: { apikey: HITCH_K, Authorization: 'Bearer ' + HITCH_K, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_secret: sec, p_name: nm, p_data: payload }),
      keepalive: true
    }).catch(() => { });
  } catch (e) { }
}
function showResults() {
  try { perfFlush(); } catch (e) { }
  state = 'finished'; const rk = cars.slice().sort((a, b) => (orderIdx(a) - orderIdx(b)) || (b.finished - a.finished) || (a.finished ? a.fin - b.fin : b.prog - a.prog));
  const me = rk.indexOf(player) + 1; $('#resTitle').textContent = PUR.busted ? 'اتقبض عليك!' : me === 1 ? 'فزت بالسباق!' : `المركز ${arN(me)}`;
  statAdd('races'); if (me === 1) { statAdd('wins'); statAdd('w:' + S.env); }
  if (player.finished && !PUR.busted) bestSet(S.env, player.fin);   /* a busted race is not a lap record */
  if (player.finished && player.clean) statAdd('clean');
  $('#resList').innerHTML = rk.map((c, k) => `<li class="${c.human ? 'me' : ''}"><b>${arN(k + 1)}</b><span>${c.human ? 'أنت' : c.name}</span><em>${c.finished ? fmt(c.fin) : '—'}</em></li>`).join('');
  const newBest = !!(player.finished && !PUR.busted && laps === 3 && (!S.best || player.fin < S.best));
  if (newBest) { S.best = player.fin; saveS(); $('#resNote').textContent = '⭐ رقم قياسي جديد لسباق ٣ لفّات'; } else $('#resNote').textContent = player.best ? `أسرع لفة: ${fmt(player.best)}` : '';
  const rows = []; let total = 0;
  const base = me === 1 ? 55 : me === 2 ? 36 : me === 3 ? 24 : 12;
  rows.push([me === 1 ? 'فوز بالسباق' : me <= 3 ? 'المركز ' + arN(me) : 'إكمال السباق', base]); total += base;
  { const cl = player.cleanLaps || 0; if (cl > 0) { rows.push(['لفّات نظيفة · ' + arN(cl) + ' × ' + arN(6), cl * 6]); total += cl * 6; } }
  { const dc = player.drifts || 0; if (dc > 0) { rows.push(['سلسلة انزلاق · ' + arN(dc) + ' × ' + arN(3), dc * 3]); total += dc * 3; } }
  { const fastest = Math.min.apply(null, cars.map((c) => c.best || 1e9)); if (player.best && Math.abs(player.best - fastest) < 1e-6) { rows.push(['أسرع لفة في السباق', 12]); total += 12; } }
  if (newBest) { rows.push(['أفضل زمن جديد', 10]); total += 10; }
  if (champRace && me <= 3) { const c = getChamp(); if (c.round === champRoundAt && c.round < 3) { const b = [24, 32, 48][c.round]; rows.push(['مكافأة البطولة · الجولة ' + arN(c.round + 1), b]); total += b; c.round++; setChamp(c); } }
  champRace = false;
  /* police money rides on the same race call as everything else: one earn_race, no new payout
     type, and these rows are what the server is asked to credit. Busted forfeits the race. */
  if (PUR.busted) { rows.length = 0; total = 0; rows.push(['اتقبض عليك · مفيش مكافأة سباق', 0]); }
  else {
    if (STUNT.coins > 0) { rows.push(['رادار ومناطق انزلاق · ' + arN(STUNT.trapsPaid + STUNT.driftPaid) + ' مرة', STUNT.coins]); total += STUNT.coins; }
    if (PUR.bounty > 0) { rows.push(['هروب من الشرطة · ' + arN(PUR.escaped) + ' مرة', PUR.bounty]); total += PUR.bounty; }
  }
  let gemAward = !player.finished ? RACE_GEMS.dnf : (me === 1 ? RACE_GEMS.win : me <= 3 ? RACE_GEMS.podium : RACE_GEMS.finish);
  if (PUR.busted) gemAward = 0;   /* a busted race pays no gems */
  const raceId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID().replace(/-/g, '') : (String(Date.now()) + Math.random().toString(36).slice(2, 8));
  const cupRunId = CUPRUN && CUPRUN.run;   // with a server cup run the round pays from the server, so this race goes up with no coins
  if (cupRunId) { rows.length = 0; rows.push(['سباق البطولة · الجائزة من السيرفر', 0]); total = 0; gemAward = 0; }   // the cup pays through the server's round claim, so this race goes up with 0 coins and 0 gems
  /* المطلوب pays on top of the race: its own row, in the same earn call as everything else */
  { const wm = wantedMult(); if (wm > 1 && !cupRunId) { const bonus = Math.round(total * (wm - 1)); if (bonus > 0) { rows.push(['مضاعف المطلوب ×' + arN(wm), bonus]); total += bonus; } } }
  let raceP = null;   /* the race call's own promise: a cup round claim waits for it, so the row it pays against exists */
  const raceSentTotal = total;   /* what we asked for, kept so the screen can compare it with what the server actually credited */
  if (window.EARN) { raceP = EARN.race(raceId, me, total, gemAward, cupRunId || undefined); }
  else { stCoinsSet(stCoins() + total); if (gemAward > 0) gemsSet(gemsGet() + gemAward); }
  let dailyRes = null;
  if (window.DAILY) { try { dailyRes = DAILY.finish({ place: me, finished: !!player.finished, busted: !!PUR.busted, earn: window.EARN }); } catch (e) { console.error('daily', e); } DAILY.raceEnd(); }
  /* a win is a star; finishing clean a few times sheds one */
  if (!PUR.busted && player.finished) { if (me === 1) wantedUp(WANTED.upWin, 'win'); else wantedClean(); }
  const bank = stCoins();
  let pay = document.getElementById('resPay');
  if (!pay) { pay = document.createElement('div'); pay.id = 'resPay'; const note = document.getElementById('resNote'); if (note && note.parentNode) note.parentNode.insertBefore(pay, note.nextSibling); else document.getElementById('results').appendChild(pay); }
  pay.style.cssText = 'direction:rtl;margin:10px auto 0;max-width:340px;font:600 15px/1.9 Cairo,sans-serif;color:#f2e6d2;text-align:right';
  pay.innerHTML = rows.map((r) => '<div style="display:flex;justify-content:space-between;gap:14px"><span>' + r[0] + '</span><b style="color:#ffd27a"><span style="direction:ltr;unicode-bidi:isolate">+' + arG(r[1]) + '</span></b></div>').join('')
    + '<div style="display:flex;justify-content:space-between;gap:14px;margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,180,90,.35)"><span>إجمالي المكافأة</span><b style="color:#ffd27a"><span id="resTot" style="direction:ltr;unicode-bidi:isolate">+' + arG(total) + '</span></b></div>'
    + '<div id="resCap" style="margin-top:2px;font-size:12.5px;color:#ffb37a;display:none"></div>'
    + '<div id="resBank" style="margin-top:2px;font-size:13px;opacity:.75">رصيدك الآن: ' + arG(bank) + ' عملة</div>'
    + (dailyRes ? DAILY.block(dailyRes) : '')
    + (wantedNow() > 0 ? '<button id="wantPay" style="margin-top:10px;width:100%;min-height:40px;border-radius:12px;border:1px solid rgba(244,197,111,.7);background:rgba(244,197,111,.14);color:#ffd27a;font:900 14px/1 Cairo,sans-serif">اخلع المطلوب · ادفع ' + arG(wantedFine()) + ' عملة</button>' : '');
  { const wb = document.getElementById('wantPay'); if (wb) wb.onclick = () => { sfx('click'); if (wantedPay()) { wb.textContent = 'تم · رجعت نضيف ⭐'; wb.disabled = true; } else { wb.textContent = 'مش معاك عملات كفاية'; } }; }
  if (dailyRes) { total += dailyRes.coins; gemAward += dailyRes.gems; }
  xpAdd(total); paintMenuName();   /* the level follows what the race actually paid, daily bonus included */
  drawResults(rk, me, rows, total, bank, player.best, raceT, gemAward);
  /* the card only claims what the server confirmed. Three states, all visible:
     - answered with a credited amount: the two fields show that gain, the sentence under them explains a clamp or
       shows the balance;
     - answered without a credited amount (the duplicate path): nothing new was added, so the fields read +0 and the
       sentence says the race was already counted;
     - not answered, or answered with a refusal, or still silent after 9 s: the fields keep the local numbers in a
       dimmer colour and the sentence says the reward is not confirmed, so nothing on the card passes as credited. */
  if (raceP && window.EARN) {
    const note = () => document.getElementById('rNote');
    const say = (t, col) => { const n = note(); if (n) { n.textContent = t; n.style.color = col || '#ffcf8a'; } };
    const dim = (on) => { ['rPay', 'rBal'].forEach((id) => { const e = document.getElementById(id); if (e) e.style.color = on ? '#c9b58c' : '#ffe08a'; }); };
    let settled = false;
    /* an unconfirmed card must not look like a credited one: the coin field carries a visible badge, both numbers go
       dim, and the sentence says what happened. Nothing here is ever shown as a confirmed gain. */
    const unconfirmed = (msg) => {
      dim(true);
      const big = document.getElementById('rPay');
      if (big) big.innerHTML = '<span style="display:inline-flex;align-items:center;gap:6px">' + STORE_COIN_SVG + '<span style="direction:ltr;unicode-bidi:isolate">+' + arG(total) + '</span></span>'
        + '<span style="margin-left:auto;flex:0 0 auto;font:800 10.5px/1 Cairo,sans-serif;color:#ff9a72;background:rgba(255,80,40,.18);border:1px solid rgba(255,120,80,.5);border-radius:7px;padding:4px 6px">غير مؤكد</span>';
      say(msg, '#ffb37a');
    };
    say('بنستنى تأكيد السيرفر للمكافأة…', '#ffcf8a');
    const late = setTimeout(() => { if (!settled) unconfirmed('المكافأة لسه مش متأكدة · السيرفر ما أكدش · هنجرب نبعت تاني'); }, 9000);
    const settle = (ans) => {
      if (settled) return; settled = true; clearTimeout(late);
      const big = document.getElementById('rPay'), gems = document.getElementById('rBal');
      const tot = document.getElementById('resTot'), bankEl = document.getElementById('resBank');
      const bal = 'رصيدك: ' + arG(stCoins()) + ' عملة · ' + arG(gemsGet()) + ' جوهرة';
      if (ans && ans.ok && ans.credited) {
        const c = Math.round(ans.credited.coins || 0), gg = Math.round(ans.credited.gems || 0);
        dim(false);
        if (big) big.innerHTML = '<span style="direction:ltr;unicode-bidi:isolate">+' + c.toLocaleString('en-US') + '</span>';
        if (gems) gems.innerHTML = '<span style="direction:ltr;unicode-bidi:isolate">+' + gg.toLocaleString('en-US') + '</span>';
        if (tot) tot.textContent = '+' + c.toLocaleString('en-US');
        if (bankEl) bankEl.textContent = bal;
        say(c < raceSentTotal ? ('السيرفر احتسب ' + c.toLocaleString('en-US') + ' من ' + raceSentTotal.toLocaleString('en-US') + ' · حد السباق الواحد') : bal, c < raceSentTotal ? '#ffb37a' : '#8dffb8');
      } else if (ans && ans.ok) {
        /* an ok answer with no credited amount: the server did not add anything (already counted) */
        dim(true);
        if (big) big.innerHTML = '<span style="direction:ltr;unicode-bidi:isolate">+0</span>';
        if (gems) gems.innerHTML = '<span style="direction:ltr;unicode-bidi:isolate">+0</span>';
        if (tot) tot.textContent = '+0';
        if (bankEl) bankEl.textContent = bal;
        say('السباق ده اتسجل قبل كده · مفيش مكافأة جديدة · ' + bal, '#ffb37a');
      } else {
        unconfirmed('المكافأة لسه مش متأكدة · السيرفر ما أكدش · هنجرب نبعت تاني');
      }
    };
    raceP.then(settle, () => settle(null));
  }
  if (dailyRes && window.DAILY) { try { DAILY.artLine(resEl, dailyRes); } catch (e) { } try { resFit(); } catch (e) { } }   /* the daily line is created after the first fit, so it gets placed in the current arrangement too */
  $('#hud').classList.remove('on');
  $('#results').classList.add('on'); if (me === 1 && window.AQFX) { }
  if (CUPRUN) cupAfterRace(rk, me, raceP);
}

/* ---------- main loop ---------- */
const clock = new THREE.Clock(); const camTarget = new THREE.Vector3(); let fpsAcc = 0, fpsN = 0, lowT = 0, fpsShow = 0, tAll = 0, autoDown = 0; const DEBUG = !!Q.get('fps');
let _fa = 0, _fn = 0, _ft = 0, _dcool = 0, _good = 0;
/* ===== QUALITY: measure the device, then measure the frame times, and step down on your own =====
   Two decisions, and both of them are made by watching real frames instead of guessing from the device.
   AT LOAD the game renders its first menu frames and takes the median of forty of them. That number
   picks the tier the session starts on, and it is remembered, so a tablet that cannot carry the top
   tier stops being put on it. A stored choice is capped by that measurement; a choice the player makes
   by hand in this session is honoured, because he is allowed to disagree with the measurement.
   DURING A RACE the same measurement runs continuously: the median of the last sixty frames, and two
   bad seconds in a row step one rung down the ladder, cheapest cost to the picture first. A step
   reallocates the framebuffer, so it only lands while the car is straight, never mid-corner.
   Stepping back UP never happens during a race. Between races the session returns to the tier the
   measurement allowed, which is the player's choice unless the device measured worse. */
/* Two steps, not six. Every step reallocates the framebuffer and was measured at about 55 ms of hitch, so the
   first step is one real cut - fewer pixels and no shadow map - and the second is the floor: the tier below,
   smaller still, no sprite effects. A device that would have needed more than two has already been measured at
   load and started lower, and six small hitches feel worse than two big ones. */
const QSTEP = [
  { scale: 0.72, shadow: false },
  { tier: -1, scale: 0.70, fx: false },
];
const STALL = Math.max(0, +(Q.get('stall') || 0));   /* a test only lever: burns this many ms inside every frame */
const QCAP = { good: 14, ok: 26 };
const QSAMP = Math.max(8, Math.min(60, +(Q.get('qsamp') || 40)));
const QMAX = Math.max(200, +(Q.get('qmax') || 1000));
const QSRC = Q.get('qsrc') || 'auto';   /* a test only lever: 'work' measures the work inside a frame instead of the wait between frames */
const QSKIP = Math.max(0, +(Q.get('qskip') != null ? Q.get('qskip') : 10));
const QMIN = Math.max(1, +(Q.get('qmin') || 20));   /* how many frame times a race window needs before it is trusted */
if (Q.get('qraf')) {   /* a test only lever: drive the loop from a timer, for harnesses whose frame pacing is not the device's */
  window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 0);
}   /* a frame longer than this is a background tab, not this frame's cost */   /* how many menu frames the load measurement waits for */                    /* menu frame times that still leave room for a race */
function prefLevel() { return S.quality === 'auto' ? 2 : Math.max(0, QLEVELS.indexOf(S.quality)); }
let _capLevel = (S.qCap == null ? -1 : (S.qCap | 0));
let _baseLevel = (S.quality === 'auto' ? (_capLevel >= 0 ? Math.min(_capLevel, 2) : 1) : Math.min(prefLevel(), _capLevel >= 0 ? _capLevel : 2));
let _qHeld = 0, _rung = 0, _qBad = 0, _qMed = 0, _qP90 = 0, _qFires = 0, _qLog = [], _qSeries = [], _qWin = [], _qWinT = 0, _qFT = 0, _qBuf = [], _qCool = 0, _qGrace = 0;
let _bBuf = [], _bSkip = 0, _bDone = false, _bSeries = [], _bMed = 0;
window.__qc = () => ({ rung: _rung, med: +_qMed.toFixed(1), p90: +_qP90.toFixed(1), q: qLevel, base: _baseLevel, cap: _capLevel, pr: +renderer.getPixelRatio().toFixed(2), scale: +(window.__prScale || 1).toFixed(2), shadow: !!(sun && sun.castShadow), fx: FXON, fires: _qFires, log: _qLog.slice(-30), series: _qSeries.slice(-300) });
window.__qdecide = (arr) => { const s = arr.slice().sort((a, b) => a - b); const med = s[(s.length / 2) | 0]; return { med: +med.toFixed(1), cap: med <= QCAP.good ? 2 : (med <= QCAP.ok ? 1 : 0) }; };
window.__qb = () => ({ n: _qN, last: _qLast, skip: _bSkip, buf: _bBuf.length, done: _bDone, med: +_bMed.toFixed(1), cap: _capLevel, tier: _baseLevel, q: qLevel, pr: +renderer.getPixelRatio().toFixed(2), series: _bSeries });
window.__applyQ = applyQuality;
window.__setBase = (lv) => { _baseLevel = Math.max(0, Math.min(2, lv | 0)); _rung = 0; applyLadder(); };
function applyLadder() {
  let lvl = _baseLevel, scale = 1, shadowOff = false, fxOff = false;
  for (let i = 0; i < _rung && i < QSTEP.length; i++) {   /* _rung is how many steps are applied: 0 is the session tier, untouched */
    const s = QSTEP[i];
    if (s.scale != null) scale = Math.min(scale, s.scale);
    if (s.shadow === false) shadowOff = true;
    if (s.tier) lvl = Math.max(0, lvl + s.tier);
    if (s.fx === false) fxOff = true;
  }
  qLevel = lvl; window.__prScale = scale; window.__shadowOff = shadowOff; window.__fxOff = fxOff;
  applyQuality();
  _qLog.push({ t: Math.round(performance.now()), rung: _rung, q: qLevel, scale: +scale.toFixed(2), shadow: !shadowOff, fx: !fxOff });
}
function resetLadder() {   /* between races: back to the session tier, which the measurement already capped */
  if (_rung === 0) return;
  _rung = 0; applyLadder();
}
function cornering() {
  if (!player) return false;
  if (Math.abs(player.steer || 0) > 0.12) return true;
  const a = trackFrame(player.idx), b = trackFrame((player.idx + 10) % NN);
  let d = Math.atan2(b.tx, b.tz) - Math.atan2(a.tx, a.tz);
  while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs(d) > 0.10;
}
/* one number per frame: the longer of the wait between frames and the work inside one. The wait alone
   hides a device that is only just keeping up, and the work alone hides a GPU that is behind, so the
   bigger of the two is the honest cost. Anything past a second is a background tab or a stall that is
   not this frame's fault and is thrown away. */
let _qN = 0, _qLast = 0;
function _qFeed(ts, work) {
  _qN++; _qLast = +(work || 0).toFixed(1);
  const now = ts || performance.now();
  let ms = 0;
  if (_qFT) { const d = now - _qFT; ms = QSRC === 'work' ? (work || 0) : Math.max(d, work || 0); }
  _qFT = now;
  if (!(ms > 0) || ms > QMAX) return;
  if (state === 'menu') {   /* the load measurement, and the ladder always comes back here */
    _qBuf.length = 0; _qBad = 0; _qWinT = 0; _qGrace = 0; _qHeld = 0; resetLadder();
    if (_bDone) return;
    if (_bSkip < QSKIP) { _bSkip++; return; }
    _bBuf.push(ms);
    if (_bBuf.length >= QSAMP) {
      const s = _bBuf.slice().sort((a, b) => a - b);
      _bMed = s[(s.length / 2) | 0];
      _bSeries = _bBuf.slice();
      _bDone = true;
      const cap = _bMed <= QCAP.good ? 2 : (_bMed <= QCAP.ok ? 1 : 0);
      _capLevel = cap; S.qCap = cap; saveS();
      const want = S.quality === 'auto' ? cap : Math.min(prefLevel(), cap);
      if (want !== _baseLevel) { _baseLevel = want; _rung = 0; applyLadder(); buildTrack(); }
      _qLog.push({ t: Math.round(performance.now()), boot: true, med: +_bMed.toFixed(1), cap, tier: _baseLevel });
    }
    return;
  }
  if (state !== 'race') { _qBuf.length = 0; _qWinT = 0; _qBad = 0; _qGrace = 0; resetLadder(); return; }
  _qBuf.push(ms); if (_qBuf.length > 60) _qBuf.shift();
  if (!_qGrace) _qGrace = now + 1500;      /* the first frames of a race are uploads and shader compiles */
  if (now < _qGrace) return;
  if (!_qWinT) { _qWinT = now; return; }
  if (now - _qWinT < 1000) return;
  _qWinT = now;
  if (_qBuf.length < QMIN) return;
  const s = _qBuf.slice().sort((a, b) => a - b);
  _qMed = s[(s.length / 2) | 0]; _qP90 = s[Math.min(s.length - 1, (s.length * 0.9) | 0)];
  _qSeries.push({ t: Math.round(now), med: +_qMed.toFixed(1), p90: +_qP90.toFixed(1), rung: _rung, q: qLevel, scale: +(window.__prScale || 1).toFixed(2) });
  const cap = capMs();
  const bad = Math.max(24, cap ? cap * 1.3 : 0);   /* a 30 fps cap reads as 33 ms and is not a fault */
  if (_qMed <= bad) { _qBad = 0; return; }
  _qBad++;
  if (_qBad < 2 || _rung >= QSTEP.length || _qFires >= 2 || now < _qCool) return;   /* never more than two steps in one race */
  /* never reallocate the framebuffer mid-corner, but a device that is struggling must not wait for a
     straight that never comes: after four held windows the step lands anyway */
  if (cornering() && _qHeld < 4) { _qHeld++; return; }
  _qHeld = 0;
  _rung++; _qFires++; _qCool = now + 2000; _qBad = 0;
  try { const pr0 = renderer.getPixelRatio(); applyLadder(); PERF.steps.push([Math.round((now - PERF.t0) / 100) / 10, +pr0.toFixed(2), +renderer.getPixelRatio().toFixed(2), _rung]); } catch (e) { applyLadder(); }
}
let _lastR = 0, _hid = false, _menuSkipT = 0;
document.addEventListener('visibilitychange', () => { _hid = document.hidden; if (_hid) { try { if (state === 'race' || state === 'cd') perfFlush('hidden'); } catch (e) { } } if (!_hid) { clock.getDelta(); _lastR = 0; } });
addEventListener('pagehide', () => { try { perfFlush('unload'); } catch (e) { } });
function capMs() { const c = Q.get('cap') || S.fpscap; if (c === '30') return 1000 / 30; if (c === '45') return 1000 / 45; if (c === '60') return 0; return 0; }

/* ?hitch=1 - measurement only, no gameplay change of any kind. It records the frames from the press of
   play for three seconds, keeps the four longest, and posts those four durations with the build, once per
   device, to the row the champion code already uses. Nothing else leaves the phone: the times the four
   frames happened at stay in localStorage on the device. Built to answer one question - where the four
   start-of-race stutters are - and to be deleted again once they are known. */
const HITCH_ON = /[?&]hitch=1/.test(location.search);
if (HITCH_ON) { try { localStorage.setItem('ar-hitch-opt', '1'); } catch (e) { } }
/* the build stamp can reload the page onto a bare url and strip ?hitch=1, so the opt-in is remembered */
const HITCH = HITCH_ON || (function () { try { return localStorage.getItem('ar-hitch-opt') === '1'; } catch (e) { return false; } })();
/* two windows, because the complaint moved: one from page load (the opening and the menu) and one from
   the press of play (the countdown and the green light). Each keeps its own four worst frames. */
const HITCHW = window.__hitch = { on: HITCH, a: { t0: HITCH ? performance.now() : 0, win: [] }, b: { t0: 0, win: [] }, last: 0, sent: false, posted: false };
const HITCH_K = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZtcXNldXpsamt1enB3YXdtZHVkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MDg0MjMsImV4cCI6MjExMTE4NDQyM30.WdBy-yc_VCteR6-qaimY9wj3aaJipNwz1hcWNj9NO_o';
const HITCH_SB = 'https://fmqseuzljkuzpwawmdud.supabase.co/rest/v1/rpc/';
function hitchStart() {
  if (!HITCH) return;
  try { if (localStorage.getItem('ar-hitch-sent')) return; } catch (e) { }
  HITCHW.b.t0 = performance.now(); HITCHW.b.win = []; HITCHW.last = HITCHW.b.t0; HITCHW.sent = false;
}
function hitchFrame(now) {
  if (!HITCH) return;
  const dt = now - (HITCHW.last || now); HITCHW.last = now;
  const good = dt > 0 && dt < 20000;
  if (HITCHW.a.t0 && now - HITCHW.a.t0 <= 8000) { if (good && HITCHW.a.win.length < 400) HITCHW.a.win.push([Math.round(now - HITCHW.a.t0), Math.round(dt)]); }
  if (HITCHW.b.t0) {
    if (now - HITCHW.b.t0 <= 5000) { if (good && HITCHW.b.win.length < 400) HITCHW.b.win.push([Math.round(now - HITCHW.b.t0), Math.round(dt)]); return; }
    if (!HITCHW.sent && !HITCHW.posted) { HITCHW.sent = true; try { hitchPost(); } catch (e) { } }
  }
}
function hitchPost() {
  const top = (w) => w.slice().sort((a, b) => b[1] - a[1]).slice(0, 4);
  const A = top(HITCHW.a.win), B = top(HITCHW.b.win);
  HITCHW.posted = true;
  try { localStorage.setItem('ar-hitch-last', JSON.stringify({ a: A, b: B })); } catch (e) { }
  const H = { apikey: HITCH_K, Authorization: 'Bearer ' + HITCH_K, 'Content-Type': 'application/json' };
  const put = (v) => fetch(HITCH_SB + 'racing_put', { method: 'POST', cache: 'no-store', headers: H, body: JSON.stringify({ p_code: '000111', p_data: { v: 3, ver: 'v288', d: { a: A.map((r) => [r[0], r[1]]), b: B.map((r) => [r[0], r[1]]) } }, p_expect: v }) })
    .then((r) => { if (r && r.ok) { try { localStorage.setItem('ar-hitch-sent', '1'); localStorage.removeItem('ar-hitch-opt'); } catch (e) { } } })
    .catch(() => { });
  fetch(HITCH_SB + 'racing_get', { method: 'POST', cache: 'no-store', headers: H, body: JSON.stringify({ p_code: '000111' }) })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => put((j && j.v) || 0))
    .catch(() => { });
}
function frame(ts) {
  requestAnimationFrame(frame);
  hitchFrame(ts);
  perfFrame(ts);   /* frame-time telemetry: sampling only, one POST at the end of a race */
  if (_hid || document.hidden || glPaused || renderer.getContext().isContextLost()) return;
  if (glFirstFrame) {
    // Present the frozen camera first. Discard elapsed wall time before the next simulation step.
    clock.getDelta(); _lastR = 0;
    drawScene();
    if (glStatus) glStatus.hidden = true;
    glFirstFrame = false;
    return;
  }
  const _fw0 = performance.now();
  if (STALL) { const _e = _fw0 + STALL; while (performance.now() < _e) { } }
  const cm = capMs(); if (cm && ts - _lastR < cm - 2) return; _lastR = ts;
  if (_warmStage === 1 || _warmStage === 2) warmStep();
  /* the cruiser body and the country car photographs arrive after the first compile, so their programs were
     being built on the first race frame that showed them. Anything that lands during the countdown gets its
     own compile, still before the green light. */
  if (_warmDirty && state === 'cd') { _warmDirty = 0; try { renderer.compile(scene, camera); } catch (e) { } }
  /* a slow phone used to step the world by the clamped 0.1 s, so at 5 fps the race ran at half speed.
     The simulation now advances by the real frame time up to a quarter second, while everything that
     wants a stable step keeps the clamped dt. At 30 fps or better this is identical to before. */
  let rawDt = clock.getDelta(); let dt = Math.min(rawDt, 0.1); const realDt = dt; if (Q.get("fixed")) { dt = 1 / 30; rawDt = dt; } tAll += dt;
  const _pa = performance.now(); advance(Math.min(rawDt, 0.25)); _perfAdv = performance.now() - _pa; flagClock.value = tAll;
  if (state !== 'menu') ghostFrame(dt);
  if (state === 'race') updateCrowd(tAll);
  if (state === 'menu') { menuAng += dt * 0.35; if (menuCar) { const c = menuCar; const r = 10.5; camera.position.set(c.x + Math.sin(menuAng + c.h) * r, c.y + 2.6 + Math.sin(menuAng * 0.7) * 0.4, c.z + Math.cos(menuAng + c.h) * r); camera.lookAt(c.x, c.y - 1.6, c.z); camera.fov = 44; camera.updateProjectionMatrix(); menuCar.root.position.y = c.y; sun.position.set(c.x, 0, c.z).addScaledVector(SUNDIR, 120); sun.target.position.set(c.x, c.y, c.z); sun.target.updateMatrixWorld(); } else { const f = trackFrame(5); camera.position.set(f.x + 20, f.y + 8, f.z - 20); camera.lookAt(f.x, f.y + 1, f.z + 60); } }
  else updateCamera(dt);
  sky.position.copy(camera.position); sunSprite.position.copy(camera.position).addScaledVector(SUNDIR, 1500);
  if (SKY && !bgState.ready) { SKY.position.copy(camera.position); if (SKY.material.map) SKY.material.map.offset.x -= dt * 0.0015; }
  smoke.mat.uniforms.scale.value = glow.mat.uniforms.scale.value = nitroFx.mat.uniforms.scale.value = sparkFx.mat.uniforms.scale.value = dustFx.mat.uniforms.scale.value = renderer.domElement.height * 0.5 / Math.tan(camera.fov * Math.PI / 360) * 0.5;
  if (FXON) { smoke.update(dt); nitroFx.update(dt); sparkFx.update(dt); dustFx.update(dt); }
  glow.update(dt);
  for (const p of pads) p.m.material.opacity = 0.65 + 0.35 * Math.sin(tAll * 6 + p.i);
  audioUpdate(); lockUpdate(); glareUpdate();
  for (const c of cars) { if (!c.photo || c === player) continue; const dx = camera.position.x - c.x, dz = camera.position.z - c.z; const l = Math.hypot(dx, dz) || 1; const behind = -(Math.sin(c.h) * dx + Math.cos(c.h) * dz) / l; const rear = behind > 0.42 && !!(c.photo.material && c.photo.material.map); if (c.photo.visible !== rear) { c.photo.visible = rear; c.m.visible = !rear; } }
  /* the menu overlay is an opaque screen that covers the canvas: the 3D world under it is never seen, so while it is up
     the frame is not drawn at all. The boot quality sample is left exactly as it was - it is measured on these frames and
     only stops once the sample is complete - so the tier the race runs at is unchanged. */
  { const mv = $('#menu'); if (state === 'menu' && mv && mv.classList.contains('on')) {
    if (!_menuSkipT) _menuSkipT = performance.now();
    /* the boot quality sample is measured on these frames, so the draw stops only once that sample is complete - or, on a
       device so slow the sample never completes (a frame over 1000 ms is discarded and the tier stays at its default, which
       is what already happens there today), four seconds after the menu came up. Either way the tier the race runs at is the
       same one it would have chosen before this change. */
    if (_bDone || performance.now() - _menuSkipT > 4000) { const rc = mv.getBoundingClientRect(); if (rc.width >= innerWidth - 1 && rc.height >= innerHeight - 1) return; }
  } }
  drawBackdrop(realDt);
  { const _pr = performance.now(); drawScene(); _perfRen = performance.now() - _pr; }
  _qFeed(ts, performance.now() - _fw0);
  // perf governor
  fpsAcc += realDt; fpsN++; if (fpsN >= 60) { const ms = (fpsAcc / fpsN) * 1000; fpsShow = 1000 / ms; if (DEBUG) hud.msg.textContent = `${fpsShow.toFixed(0)} fps · q${qLevel}`, hud.msg.classList.add('on'); window.__fps = fpsShow; fpsAcc = 0; fpsN = 0; }
}
function drawScene() {
  if (!bgState.ready) { renderer.render(scene,camera); return; }
  renderer.autoClear = true; renderer.render(bgScene,bgCam);
  renderer.autoClear = false;
  try { renderer.render(scene,camera); } finally { renderer.autoClear = true; }
}
let finishDelay = null;
function advance(dt) {
  if (glPaused || renderer.getContext().isContextLost()) return;
  if (finishDelay !== null && (finishDelay -= dt) <= 0) {
    finishDelay = null;
    if (state === 'race') { showResults(); return; }
  }
  if (state === 'cd') {
    cdT = Math.max(0, (cdEnd - Date.now()) / 1000); const n = Math.ceil(cdT); if (n !== lastCd) { lastCd = n; if (n > 0) { cdPlace(); hud.cd.textContent = ['', '١', '٢', '٣'][Math.min(3, n)]; hud.cd.classList.remove('pop'); void hud.cd.offsetWidth; hud.cd.classList.add('pop'); sfx('cd'); } else { hud.cd.textContent = 'انطلق!'; hud.cd.classList.remove('pop'); void hud.cd.offsetWidth; hud.cd.classList.add('pop'); sfx('go'); if (window.COMMENT) COMMENT.fire('go'); state = 'race'; try { PERF.progs0 = (renderer.info && renderer.info.programs) ? renderer.info.programs.length : -1; } catch (e) { } setTimeout(() => { if (state === 'race') hud.cd.textContent = ''; }, 900); } }
  }
  if (state === 'race' || state === 'finished' || state === 'cd') simulate(dt);
}
const simAcc = { t: 0 }; const _hv = { s: -1, n: '', p: '', l: '', t: '' };
function simulate(dt) {
  const run = state === 'race' || state === 'finished';
  if (run) raceT += dt;
  if (run) ghostSample();
  const steps = Math.max(1, Math.ceil(dt / 0.0167)); const h = dt / steps;
  for (let s = 0; s < steps; s++) {
    for (const c of cars) {
      if (c.remote) { remoteStep(c, h); continue; }
      let inp;
      if (state === 'cd') inp = { steer: 0, throttle: false, brake: true, nitro: false };
      else if (c.human && !c.finishedAuto && !Q.get('autopilot')) inp = playerInput();
      else if (c.human) { const a = aiInput(c, h, 1); inp = a; if (Q.get('autopilot')) { inp.nitro = c.nitro > 60; } c.speedMul = Math.min(1.1, c.speedMul * 1.0); if (c.finishedAuto) c.speedMul = 0.5; }
      else { const sl = CUPRUN ? (CUPRUN.strength === 'danger' ? 0 : CUPRUN.strength === 'strong' ? DIF().slip * 0.5 : DIF().slip) : DIF().slip; if (sl > 0 && !c.finished && Math.random() < sl * h) c.liftT = 0.45 + Math.random() * 0.5; inp = aiInput(c, h, player ? player.diffBase : 0.92); if (state !== 'cd' && player) { const gap = (c.prog - player.prog) * SP; // the rubber band works off the gap in seconds, not track units: about 0.97 when the car is ahead of the player and up to 1.15 when it is behind, and the product is still capped at 1.0 so the field can hold station but never pass on a straight
        /* the band is in metres with a dead zone, not a percentage per second: inside 40 m nobody is helped,
           which is the race he asked for. Behind by more than 40 m the rival is lifted toward its ceiling,
           reaching 1.15 at 120 m back; ahead by more than 40 m it eases, reaching 0.88 at 120 m clear. The
           outer min(1, ...) in speedMul still caps every rival at the player's own ceiling on a straight, so
           the lift can only help it out of corners and never past his top speed. */
        const gapM = (c.prog - player.prog) * SP;
        const rb = DIF().rubber;   /* [lift behind, ease ahead] per difficulty; the ease floor used to be a dead 0.80 */
        c.rubberWant = gapM >= 25 ? Math.max(rb[1], 1 - (gapM - 25) * 0.0055)
                     : gapM <= -30 ? Math.min(rb[0], 1 + (-gapM - 30) * 0.003)
                     : 1;
        /* a rival left far behind closes with the same nitro the player has, never with speed he cannot reach */
        if (gapM <= -60 && !c.finished && c.nitro > 35 && c.nitroT <= 0) inp.nitro = true;
        /* recovery: a rival that spins or gets knocked about can end up driving the wrong way down the
           track and never comes back - that is the car sitting 170 m behind on medium while running
           65-119, not a car that stopped. Its own progress is the judge, and the only thing this changes
           is its heading and place: it is put back on the road facing along the track at its own index,
           with half its speed. No speed, no band, no machinery is touched. */
        if (!c.finished && state === 'race') {
          c._pchk = c._pchk || { t: 0, prog: c.prog, back: 0, still: 0 };
          c._pchk.t += h;
          if (c._pchk.t >= 0.5) {
            const dp = (c.prog - c._pchk.prog) * SP;
            if (dp < -0.5) c._pchk.back += 1; else c._pchk.back = 0;
            if (dp > 3) c._pchk.still = 0; else c._pchk.still += 1;
            if (c._pchk.back >= 3 || c._pchk.still >= 8) {
              const f = trackFrame(c.idx), lat = clamp(c.lat || 0, -(ROAD - 2), ROAD - 2);
              c.h = Math.atan2(f.tx, f.tz); c.x = f.x + f.rx * lat; c.z = f.z + f.rz * lat;
              c.vx = f.tx * Math.max(8, c.speed * 0.5); c.vz = f.tz * Math.max(8, c.speed * 0.5);
              c.stun = 0; c.liftT = 0; c.spin = 0; c._pchk.back = 0; c._pchk.still = 0;
            }
            c._pchk.t = 0; c._pchk.prog = c.prog;
          }
        } } if (c.finished) c.speedMul = 0.5; }
      if (state === 'cd') { c.vx *= 0.9; c.vz *= 0.9; }
      if (c.stun > 0) { c.stun -= h; c.vx *= 1 - 3.5 * h; c.vz *= 1 - 3.5 * h; inp.throttle = false; inp.nitro = false; }
      stepCar(c, h, inp, state === 'race' || state === 'finished');
    }
    for (let a = 0; a < cars.length; a++) for (let b = a + 1; b < cars.length; b++) carCollide(cars[a], cars[b]);
  }
  if (run) itemsUpdate(dt);
  if (state === 'race') { purUpdate(dt); stuntUpdate(dt); }
  // visuals per car
  for (const c of cars) {
    const f = trackFrame(c.idx); if (c.fly) { c.fly.t += dt; c.fly.vy -= 26 * dt; c.fly.y += c.fly.vy * dt; if (c.fly.y <= 0 && c.fly.vy < 0) c.fly = null; } c.root.position.set(c.x, c.y + (c.fly ? c.fly.y : 0), c.z); c.root.rotation.y = c.h; const acc = (c.speed - (c.lsp === undefined ? c.speed : c.lsp)) / Math.max(dt, 1e-3); c.lsp = c.speed; if (c.sy === undefined) { c.sy = 0; c.sv = 0; c.lbump = 0; c.lboost = false; }
    let imp = clamp(acc, -60, 60) * -0.09; if (c.bump > 0.2 && c.lbump <= 0.2) imp += 5; if (c.boost && !c.lboost) imp -= 4; if (c.slip > 5) imp += (Math.random() - 0.5) * 3; c.lbump = c.bump; c.lboost = c.boost;
    c.sv += (-190 * c.sy - 9 * c.sv) * dt + imp * 0.4; c.sy = clamp(c.sy + c.sv * dt, -0.3, 0.3); const sq = c.sy;
     c.tilt.scale.set(1, 1, 1); /* rigid body: no squash/stretch */
    c.tilt.rotation.x = -c.pitch - clamp(acc * 0.002, -0.05, 0.05) - (c.fly ? Math.PI * 2 * Math.min(1, c.fly.t / 1.3) : 0); c.tilt.rotation.z = c.roll + c.steer * c.speed * 0.0006;
    for (const k in c.wh) { const w = c.wh[k]; w.rotation.x = c.wrot; if (k.includes('front')) w.rotation.y = c.steer * 0.3; }
    const br = c.brake || (c.fwd < c.speed * 0.2 && c.speed > 5); const slow = c.brake || acc < -5 || (c.vlat !== undefined && false); c.tail.forEach((t) => { t.material.opacity = slow ? 1 : 0.5; t.scale.setScalar(slow ? 1.7 : c.boost ? 1.4 : 0.8); t.material.color.setRGB(1, slow ? 0.35 : 1, slow ? 0.3 : 1); });
    { const sv = c.vlat !== undefined && c.human ? c.steer : (c.rawSteer || 0); const on = Math.abs(sv) > 0.22 && Math.floor(performance.now() / 280) % 2 === 0; c.sigT = (c.sigT || 0); const side = sv > 0 ? 0 : 1; c.blink.forEach((b, k) => { b.material.opacity = on && k === side ? 1 : 0; b.scale.setScalar(on && k === side ? 1.0 : 0.7); }); }
    // particles
    const ex = Math.sin(c.h), ez = Math.cos(c.h);
    // the jet is emitted per elapsed SECOND, not per frame, so a 30 fps cap gives the same plume as 60
    // every particle starts narrow at its exhaust and drifts sideways as it ages, which is what widens
    // the plume behind the car and closes the gaps between particles
    if (c.boost && run) {
      const JET_RATE = 700, JET_LIFE = 0.06;  /* the particles are the tail of the anchored flame, not the flame: a short life keeps them at the bumper */
      c._nAcc = (c._nAcc || 0) + dt;
      const nEmit = Math.min(64, Math.floor(c._nAcc * JET_RATE * 2));
      if (nEmit > 0) {
        c._nAcc -= nEmit / (JET_RATE * 2);
        for (let i = 0; i < nEmit; i++) {
          const side = (i % 2) ? 0.31 : -0.31, lat0 = (Math.random() - 0.5) * 0.08;
          const life = JET_LIFE + Math.random() * 0.05, hot = Math.random();
          const back = 2.44 + Math.random() * 0.08, halfW = 0.42 + Math.random() * 0.10;
          // the jet axis is tilted 8 degrees below horizontal: enough to clear the car body, not enough to
          // drive the plume into the road at the far camera's fov 98
          const px2 = c.x - ex * back * 0.990 + ez * (side * 1.2 + lat0), pz2 = c.z - ez * back * 0.990 - ex * (side * 1.2 + lat0);
          const py2 = c.y + 0.52 - back * 0.02;   // just under the rear bumper, below the tail panel
          let fr2 = 1, fg = 0.46, fb = 0.07;
          if (hot < 0.2) { fr2 = 1; fg = 0.9; fb = 0.66; } else if (hot > 0.76) { fr2 = 0.9; fg = 0.17; fb = 0.02; }
          // the plume is carried with the car (0.90 of its velocity) instead of fired backwards at 0.6x,
          // so it stays a short burst behind the bumper and never races past the chase camera
          const q = nitroFx.emitJet(px2, py2 + (Math.random() - 0.5) * 0.08, pz2, c.vx * 0.90, -1.6 + (Math.random() - 0.5) * 0.6, c.vz * 0.90, life, 3.4 * (0.9 + Math.random() * 0.2), 4.4, fr2, fg, fb, hot < 0.2 ? 0.55 : 0.48, 0.99, ez, -ex, halfW, 0.03 + Math.random() * 0.05);
          // stagger the batch across the whole life, not one frame, so consecutive batches overlap
          // instead of queueing up into a row of lozenges
          const fb2 = i / nEmit; q.age = fb2 * life * 0.95; q.bx -= q.vx * q.age; q.by -= q.vy * q.age; q.bz -= q.vz * q.age;
        }
      }
    }
    if (!c.flameSp) {
      const grp = new THREE.Group();
      // the flame is anchored to the nozzle: a tapered jet that grows with speed, so it can never be
      // left behind the car the way free particles are once he is doing 87 m/s
      const cg = new THREE.ConeGeometry(0.21, 1, 14, 1, true); cg.translate(0, 0.5, 0); cg.rotateX(-Math.PI / 2);
      const mk = (col, op) => new THREE.Mesh(cg.clone(), new THREE.MeshBasicMaterial({ map: FLAME_TEX, color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
      c.flameOuter = []; c.flameInner = [];
      c.flameTip = []; c.flameMouth = [];
      for (const sx of [-0.40, 0.40]) {   // the pipes' own spacing, so each jet leaves its own tip
        const yaw = sx < 0 ? 0.13 : -0.13, pitch = -0.06;   // out and slightly down, so it spills past the valance the camera hides the pipes behind
        const o = mk(0xffa858, 0.95); o.position.x = sx; o.rotation.y = yaw; o.rotation.x = pitch; grp.add(o); c.flameOuter.push(o);
        const i2 = mk(0xfff3dc, 0.98); i2.position.x = sx; i2.rotation.y = yaw; i2.rotation.x = pitch; grp.add(i2); c.flameInner.push(i2);
        const tip = mk(0xffc27a, 0.55); tip.position.x = sx; tip.rotation.y = yaw; tip.rotation.x = pitch; grp.add(tip); c.flameTip.push(tip);
        const mo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,250,235,1)', 'rgba(255,150,40,.75)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
        mo.position.set(sx, 0.02, 0.04); grp.add(mo); c.flameMouth.push(mo);
      }
      const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,246,222,1)', 'rgba(255,138,30,.6)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); core.scale.set(0.62, 0.62, 1); grp.add(core);
      grp.visible = false; scene.add(grp); c.flameSp = grp; c.flameCore = core; c._fph = Math.random() * 6.283;
    }
    if (c.boost && run) {
      const fl = (c.ud.flame || 1.9) * 1.16;   /* the nozzle sits at the tail panel, not a metre inside the body, so the jets clear the car */
      const spd = Math.min(1, c.speed / MAXV);
      const len = 1.95 + 2.85 * spd;   /* a floor, so the fire is still fire when he is only half way up the gears */                       // about one car length at full boost, shorter when he is slow
      const ph = c._fph || 0;
      const w1 = 0.86 + 0.14 * Math.sin(tAll * 43 + ph), w2 = 0.90 + 0.10 * Math.sin(tAll * 71 + ph * 2);
      c.flameSp.visible = true;
      c.flameSp.position.set(c.x - ex * fl, c.y + 1.12, c.z - ez * fl);   // level with the chrome tips on the tail panel
      c.flameSp.rotation.y = Math.atan2(ex, ez);   // local +Z follows the car's forward, so the cone tip always points down the road behind it
      for (let k = 0; k < 2; k++) {
        c.flameOuter[k].scale.set(w1, len, w2);
        c.flameInner[k].scale.set(w1 * 0.58, len * 0.90, w2 * 0.58);
        c.flameTip[k].scale.set(w1 * 0.34, len * 1.12, w2 * 0.34);
        c.flameMouth[k].scale.setScalar(0.40 + 0.05 * Math.sin(tAll * 61 + ph + k));
        c.flameOuter[k].material.opacity = 0.62 + 0.14 * Math.sin(tAll * 57 + ph + k);
        c.flameInner[k].material.opacity = 0.84 + 0.14 * Math.sin(tAll * 79 + ph + k * 1.7);
      }
      c.flameCore.scale.setScalar(0.78 + 0.10 * Math.sin(tAll * 49 + ph));
    } else c.flameSp.visible = false;
    if (c.boost && run) for (const sx of [-0.35, 0.35]) { const wx = c.x - ex * (c.ud.flame || 1.9) + ez * sx * 1.1, wz = c.z - ez * (c.ud.flame || 1.9) - ex * sx * 1.1; glow.emit(wx, c.y + 0.34, wz, -c.vx * 0.5 + (Math.random() - 0.5) * 2, 0.5 + Math.random(), -c.vz * 0.5 + (Math.random() - 0.5) * 2, 0.28, 1.1, 0.2, 0.35, 0.65, 1, 1, 0.9), glow.emit(wx, c.y + 0.34, wz, -c.vx * 0.4, 0.3, -c.vz * 0.4, 0.18, 0.7, 0.1, 1, 0.55, 0.15, 1, 0.9); }
    if (run && c.speed > 16 && c.slip > 4.5) for (const sx of [-0.85, 0.85]) { const wx = c.x - ex * 1.2 + ez * sx, wz = c.z - ez * 1.2 - ex * sx; if (Math.random() < 0.8) puffs().emit(wx, c.y + 0.25, wz, (Math.random() - 0.5) * 2, 0.8 + Math.random(), (Math.random() - 0.5) * 2, 0.9 + Math.random() * 0.5, 2.0, 6.6, 0.85, 0.85, 0.85, 0.45, 0.96); }
    if (run && c.speed > 12 && Math.abs(c.lat) > CURB + 0.4) { if (Math.random() < 0.9) puffs().emit(c.x - ex * 1.3, c.y + 0.3, c.z - ez * 1.3, (Math.random() - 0.5) * 3, 1.2, (Math.random() - 0.5) * 3, 1.0, 1.7, 7.4, 0.72, 0.6, 0.42, 0.5, 0.96); }
    else if (run && c.speed > 40 && Math.random() < 0.18) smoke.emit(c.x - ex * 1.6, c.y + 0.2, c.z - ez * 1.6, 0, 0.3, 0, 0.7, 0.8, 2.6, 0.7, 0.7, 0.7, 0.14, 0.96);
    if (c.human && c.boost && !c._bs) { sfx('nitro'); fx.flash = 0.35; cm('nitro'); } c._bs = c.boost;
  }
  if (player && state !== 'menu') {
    const sp = player.speed; { const v = Math.round(sp * (SET.units ? 2.42 : 3.9)); if (v !== _hv.s) { _hv.s = v; hud.spd.textContent = v; } const w = Math.round(player.nitro) + '%'; if (w !== _hv.n) { _hv.n = w; hud.nit.style.width = w; } } if (player.boost !== _hv.hot) { _hv.hot = player.boost; hud.nit.classList.toggle('hot', player.boost); }   /* this ran every frame on an element the layout watcher observes: 60 class writes a second, each one scheduling a re-measure of the speed box */
    if (BADGE_PEEK) {   /* does any other car sit behind the speed badge right now */
      const el = _peekEl || (_peekEl = document.querySelector('#hud .speed'));
      const now = performance.now(); let hit = false;
      if (el && state === 'race') {
        if (!_peekRect || now - _peekAt > 500) { _peekAt = now; const r = el.getBoundingClientRect(); _peekRect = r.width ? r : null; }
        const R = _peekRect;
        if (R) { const v = _peekV || (_peekV = new THREE.Vector3());
          for (let q = 0; q < cars.length; q++) { const o = cars[q]; if (o === player) continue;
            v.set(o.x, o.y + 0.9, o.z).project(camera);
            if (v.z > 1 || v.z < -1) continue;
            const sx = (v.x * 0.5 + 0.5) * innerWidth, sy = (-v.y * 0.5 + 0.5) * innerHeight;
            if (sx > R.left - 18 && sx < R.right + 18 && sy > R.top - 18 && sy < R.bottom + 18) { hit = true; break; } } } }
      if (hit !== _peekOn) { _peekOn = hit; if (_peekEl) _peekEl.classList.toggle('peek', hit); }
    }
    { const rk = rankOf(player); cmRank(rk, cars.length); }
    if (window.COMMENT) {   /* a near miss and the last stretch are geometry, not events the race already reports */
      let dmin = 1e9; for (let q = 0; q < cars.length; q++) { const o = cars[q]; if (o === player) continue; const dd = Math.hypot(o.x - player.x, o.z - player.z); if (dd < dmin) dmin = dd; }
      if (dmin < 2.4 && player.speed > 22) COMMENT.fire('near');
      if (player.lap >= laps - 1 && player.idx > NN * 0.82) COMMENT.fire('final');
      for (let q = 0; q < projectiles.length; q++) { const pr = projectiles[q]; if (pr.tg === player && Math.hypot(pr.m.position.x - player.x, pr.m.position.z - player.z) < 30) { COMMENT.fire('warn-rocket'); break; } }
      for (let q = 0; q < hazards.length; q++) { const hz = hazards[q]; if (hz.owner === player) continue; const dh = Math.hypot(hz.x - player.x, hz.z - player.z); if (dh < 14) COMMENT.fire(hz.type === 'oil' ? 'warn-oil' : 'warn-spikes'); }
    }
    /* a rival car that has not reported for three seconds: say it once, quietly. Once it is up it holds until
       the car has been reporting cleanly for a second and a half, so a phone that hitches cannot blink it. */
    { const nw = performance.now(); let newest = 0, any = false;
      if (state === 'race') { for (let q = 0; q < cars.length; q++) { const o = cars[q]; if (!o.remote) continue; any = true; const t = o.netT || netStartT; if (t > newest) newest = t; } }
      if (state !== 'race' || !any) { if (_netWarn) { _netWarn = false; if (netWarnEl) {netWarnEl.classList.remove('on');hudStack();} } _netFreshSince = 0; }
      else if (nw - newest > 3000) { _netFreshSince = 0; if (!_netWarn) { _netWarn = true; _netWarnAt = nw; if (netWarnEl) {netWarnEl.classList.add('on');hudStack();} } }
      else if (_netWarn) { if (nw - newest < 400) { if (!_netFreshSince) _netFreshSince = nw; if (nw - _netFreshSince > 1500 && nw - _netWarnAt > 1200) { _netWarn = false; _netFreshSince = 0; if (netWarnEl) {netWarnEl.classList.remove('on');hudStack();} } } else { _netFreshSince = 0; } } }
{ const a = `${arN(rankOf(player))}/${arN(cars.length)}`, b = `${arN(clamp(player.lap + 1, 1, laps))}/${arN(laps)}`, t = fmt(raceT); if (a !== _hv.p) { _hv.p = a; hud.pos.textContent = '\u2066' + a + '\u2069'; } if (b !== _hv.l) { _hv.l = b; hud.lap.textContent = '\u2066' + b + '\u2069'; } if (t !== _hv.t) { _hv.t = t; hud.tm.textContent = t; } } mmDraw();
  }
}
const _flashEl = $('#flash'); let _fo = ''; let _farMode = false, _cdt = 1 / 60, _camY = null;
function updateCamera(dt0) {
  const OLD = Q.get('oldcam'); _cdt += (Math.min(dt0, 0.05) - _cdt) * 0.15; const dt = dt0; const KP = +(Q.get('kp') || 0) || 0; const ex = (k) => OLD ? Math.min(1, dt * k) : 1 - Math.exp(-k * dt);
  const c = player; if (!c) return; const sp = clamp(c.speed / (MAXV * 1.2), 0, 1.15);
  const velAng = c.speed > 6 ? Math.atan2(c.vx, c.vz) : c.h; const tgtYaw = lerpAngle(c.h, velAng, 0.35);
  if (!camInit) { camYaw = c.h; camInit = true; _camSnap = true; }
  camYaw = lerpAngle(camYaw, tgtYaw, ex(5));
  if (camMode !== 0 && camMode !== 1 && camMode !== 2) camMode = 0;
  const CK = S.veh === 'kart' ? 0.56 : 0.82; let dist = ([5.8, 6.6, 0][camMode] + (camMode < 2 ? sp * 0.8 : 0)) * CK, height = [3.05, 3.10, 1.15][camMode] * (S.veh === 'kart' ? 0.78 : 0.85); if (camMode === 1) { const kt = S.veh === 'kart'; dist = (kt ? 6.8 : 9.6) + sp * 1.0; height = kt ? 6.0 : 7.0; }   // far camera: high and tilted down, the car in the lower middle, road and rivals spread out ahead
    // a step higher over the car, same close distance, so cars ahead separate instead of merging   // closer and lower: the car reads big and the horizon sits low in frame
  if (_camSnap) { _camSnap = false; camPos.set(c.x - Math.sin(camYaw) * dist, c.y + height, c.z - Math.cos(camYaw) * dist); _camY = null; }
  const bx = c.x - Math.sin(camYaw) * dist, bz = c.z - Math.cos(camYaw) * dist; let by = c.y + height; if (camMode === 2) { camPos.set(c.x + Math.sin(c.h) * 1.1, by, c.z + Math.cos(c.h) * 1.1); } else { camPos.lerp(new THREE.Vector3(bx, by, bz), camMode === 0 ? ex(KP || 9) : ex(KP || 7)); if (camPos.distanceTo(new THREE.Vector3(c.x, c.y, c.z)) > 25) camPos.set(bx, by, bz); }
  const [ni, nd] = nearest(camPos.x, camPos.z, c.hint); const gh = groundH(camPos.x, camPos.z, ni, nd); const rh = Math.abs(((camPos.x - px[ni]) * tz[ni] + (camPos.z - pz[ni]) * -tx[ni])) < GRAV ? py[ni] : gh; { const ty = Math.max(camPos.y, rh + 0.9); if (OLD || _camY === null || Math.abs(ty - _camY) > 8) _camY = ty; else _camY += (ty - _camY) * ex(12); camPos.y = _camY; }
  const sh = (REDUCED ? 0 : 1) * (fx.shake * 0.5 + (c.boost ? 0.1 : 0) + (sp > 0.7 ? 0.03 : 0) + (OLD && c.speed > 50 ? 0.015 : 0)); fx.shake *= Math.pow(0.02, dt0);
  camera.position.copy(camPos); camera.position.x += (Math.random() - 0.5) * sh; camera.position.y += (Math.random() - 0.5) * sh;
  const la = camMode === 2 ? 30 : 7; let tgtY = c.y + (camMode === 2 ? 1.0 : 2.2);
  if (camMode !== 2) { const th = Math.tan(fov * Math.PI / 360); const hf = camMode === 1 ? HORIZ_FAR : HORIZ_FRAC; tgtY = camPos.y + (hf * 2 - 1) * th * (dist + la); }
  camera.lookAt(c.x + Math.sin(camYaw) * la, tgtY, c.z + Math.cos(camYaw) * la);
  if (window.__lmView) { camera.position.copy(window.__lmView.p); camera.lookAt(window.__lmView.t); } // debug: landmark screenshots
  const base = camera.aspect < 0.8 ? 74 : 64; const ft = base + sp * 12 + (c.boost ? 10 : 0);   // less zoom-out at speed, so the car keeps its size fov += (ft - fov) * Math.min(1, dt * 4); camera.fov = fov; camera.updateProjectionMatrix();
  { const far = camMode === 1 && !PANO; if (far !== _farMode) { _farMode = far; applyQuality(); const nte = document.getElementById('nearTint'); if (nte) nte.style.setProperty('--nf-top', ((far ? HORIZ_FAR : HORIZ_FRAC) * 100).toFixed(1) + '%'); if (sun && QSET[qLevel].shadow) sun.castShadow = !far; } if (ENV) { scene.fog.far = far ? Math.min(ENV.fogF, 520) : ENV.fogF; scene.fog.near = far ? Math.min(ENV.fogN, 90) : ENV.fogN; camera.far = far ? 700 : 2600; } }
  { const nt = document.getElementById('nearTint'); if (nt && nt.dataset.ready) nt.style.opacity = '1'; }
  sun.position.set(c.x, c.y, c.z).addScaledVector(SUNDIR, 150); sun.target.position.set(c.x, c.y, c.z); sun.target.updateMatrixWorld();
  drawLines(sp, c.boost); fx.flash = Math.max(0, fx.flash - dt * 2.2); { const fo = (fx.flash * 0.35 + (c.boost ? 0.12 : 0)).toFixed(2); if (fo !== _fo) { _fo = fo; _flashEl.style.opacity = fo; } }
}

/* ===== POLICE PURSUIT =====
   The signature the game was missing: drive fast, hit things, and the heat climbs. Once it
   is hot enough the police join the race, hunt the player down the road and try to box him
   in. They live outside `cars` on purpose - the ranking, the results table, the cup and the
   network code never see them, so nothing else in the game has to know they exist.
   Bust fills while they have him pinned and slow. Break away for a stretch, or reach the
   finish, and the chase is over and pays. Getting busted ends the race.
   Single-player quick races only: a cup round is an elimination and an online race cannot
   sync cars that only exist on one screen. */
const PUR = {
  on: false,        /* a race this build is willing to police */
  heat: 0,          /* 0..5, continuous: what the police react to */
  lvl: 0,           /* heat rounded down: the wanted level on screen */
  bust: 0,          /* 0..1, the bar that ends the race */
  breakaway: 0,     /* seconds spent clear of every cruiser */
  escaped: 0,       /* how many times he has lost them this race */
  bounty: 0,        /* coins won by escaping, paid with the race at the finish */
  busted: false,
  cops: [],
  t: 0, siren: 0, flash: 0
};
const PUR_STARS = 5, PUR_MAXCOPS = 4;

const PUR_CSS = '#pur{position:absolute;left:calc(10px + var(--sal));top:calc(var(--sat) + 184px);z-index:5;display:none;flex-direction:column;gap:5px;align-items:center;pointer-events:none;direction:rtl;padding:6px 10px 7px;border-radius:14px;background:rgba(18,9,30,.74);border:1px solid rgba(244,197,111,.42);box-shadow:0 4px 14px rgba(0,0,0,.45);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}'
  + '#pur.on{display:flex}'
  + '#pur .st{display:flex;gap:1px;align-items:center;background:rgba(20,10,36,.62);border:1px solid rgba(255,255,255,.2);border-radius:12px;padding:3px 8px 2px;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}'
  + '#pur .st b{font:900 16px/1 Cairo,sans-serif;color:rgba(255,255,255,.22);text-shadow:none}'
  + '#pur .st b.f{color:#ffd34a;text-shadow:0 0 9px rgba(255,190,60,.85)}'
  + '#pur .st b.p{color:#ff5a4a;text-shadow:0 0 11px rgba(255,60,40,.95);animation:purP .46s infinite alternate}'
  + '@keyframes purP{from{opacity:1}to{opacity:.4}}'
  + '#pur .bar{height:11px;width:104px;border-radius:6px;background:rgba(8,4,16,.85);border:1px solid rgba(255,255,255,.3);overflow:hidden;opacity:0;transition:opacity .2s}'
  + '#pur .bar.on{opacity:1}'
  + '#pur .lb{font:900 12px/1 Cairo,sans-serif;color:#ffd34a;letter-spacing:.6px;text-align:center;text-shadow:0 1px 4px rgba(0,0,0,.9)}'
  + '#pur .bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#ffc23a,#ff2d1a)}';
let PUR_EL = null;
function purHud() {
  if (PUR_EL) return PUR_EL;
  const hudEl = document.getElementById('hud'); if (!hudEl) return null;
  const st = document.createElement('style'); st.id = 'purCss'; st.textContent = PUR_CSS; document.head.appendChild(st);
  const el = document.createElement('div'); el.id = 'pur';
  /* no stars here any more: the five stars in the speed panel are the wanted level and they are the
     ones that mean money. This box is how hot the chase is right now, so it says so in words and shows
     the heat bar - two star rows that disagree were read as a bug, and they were one. */
  const lab = document.createElement('div'); lab.className = 'lb'; lab.textContent = 'مطاردة';
  const bar = document.createElement('div'); bar.className = 'bar'; const fill = document.createElement('i'); bar.appendChild(fill);
  el.appendChild(lab); el.appendChild(bar); hudEl.appendChild(el);
  PUR_EL = { el, stars: [], bar, fill };
  return PUR_EL;
}
function purHudPaint() {
  const H = purHud(); if (!H) return;
  const was=H.el.classList.contains('on');
  const on=PUR.lvl>0 || PUR.bust>0.02 || H.el.dataset.qaVisible==='1';
  H.el.classList.toggle('on',on); if(was!==on) hudStack();
  for (let i = 0; i < H.stars.length; i++) { const b = H.stars[i]; const on = i < PUR.lvl; b.className = on ? (i >= PUR.lvl - 1 ? 'f p' : 'f') : ''; }
  H.bar.classList.toggle('on', true);   /* the bar is the whole meter now: show it whenever the chase box is up */
  H.fill.style.width = Math.round(PUR.bust * 100) + '%';
}

/* the heat is the whole chase in one number: speed, nitro and damage feed it, standing
   still lets it cool. It is capped so a long clean run cannot spiral past five stars. */
function purHeat(n) { if (!PUR.on) return; PUR.heat = clamp(PUR.heat + n, 0, PUR_STARS); }

/* the siren: a two-tone wail synthesised in WebAudio, no audio file at all, and silent until a
   chase actually starts. Distance drives the gain on a curve rather than a switch: full volume
   inside 12 m, a squared taper through the mid range, silence at 190 m where the car is no longer
   readable, and a slow release so the last cruiser leaving fades out instead of cutting. */
let SIREN = null;
function sirenBuild() {
  if (!AC || SIREN) return SIREN;
  try {
    const out = AC.createGain(); out.gain.value = 0;
    const pan = AC.createStereoPanner ? AC.createStereoPanner() : null;
    const o1 = AC.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 660;
    const o2 = AC.createOscillator(); o2.type = 'square'; o2.frequency.value = 995;
    const o2g = AC.createGain(); o2g.gain.value = 0.16;
    const lfo = AC.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.32;   /* the wail */
    const lfoG = AC.createGain(); lfoG.gain.value = 250;
    lfo.connect(lfoG); lfoG.connect(o1.frequency); lfoG.connect(o2.frequency);
    const bp = AC.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 950; bp.Q.value = 0.9;
    o1.connect(bp); o2.connect(o2g); o2g.connect(bp);
    if (pan) { bp.connect(pan); pan.connect(out); } else { bp.connect(out); }
    out.connect(master);
    o1.start(); o2.start(); lfo.start();
    SIREN = { out, pan, lvl: 0 };
  } catch (e) { SIREN = null; }
  return SIREN;
}
function sirenUpdate(dt, d, lateral) {
  if (!AC) return;
  const S0 = sirenBuild(); if (!S0) return;
  const want = (state === 'race' && PUR.cops.length && !PUR.busted) ? clamp(1 - (d - 12) / 178, 0, 1) : 0;
  const g = want * want * 0.42;
  S0.lvl += (g - S0.lvl) * Math.min(1, dt * (g > S0.lvl ? 7 : 1.6));
  if (S0.lvl < 0.0005 && g === 0) S0.lvl = 0;
  S0.out.gain.value = S0.lvl * (soundOn ? 1 : 0);
  if (S0.pan) S0.pan.pan.value = clamp(lateral || 0, -1, 1) * 0.7;
}
function sirenSilence() { if (SIREN) { SIREN.lvl = 0; SIREN.out.gain.value = 0; } }

function purClear() {
  for (const c of PUR.cops) { scene.remove(c.root); if (c.tag) { scene.remove(c.tag); } }
  PUR.cops.length = 0;
  PUR.heat = 0; PUR.lvl = 0; PUR.bust = 0; PUR.breakaway = 0; PUR.escaped = 0; PUR.bounty = 0;
  PUR.busted = false; PUR.on = false; PUR.t = 0; PUR.siren = 0;
  if (PUR_EL) { PUR_EL.el.classList.remove('on'); PUR_EL.fill.style.width = '0%'; }
  sirenSilence();   /* the chase is over: let the siren release rather than hang */
}

/* one cruiser: the same car body the player races, in police paint, with a light bar on the
   roof and the two beacons that make it readable at 200 metres */
/* the body is one merged mesh with a colour per vertex, so the livery is painted straight into
   those colours: white panels with a dark band across the doors, which is what makes a patrol car
   readable at speed. The wheels and glass are separate meshes and keep their own colours. */
function purLivery(c) {
  let body = null, best = 0;
  c.m.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.attributes && o.geometry.attributes.position && o.geometry.attributes.color) { const n = o.geometry.attributes.position.count; if (n > best) { best = n; body = o; } } });
  if (!body) return;
  const g = body.geometry.clone();   /* clone first: the model clone shares geometry with every other car */
  const pos = g.attributes.position, col = g.attributes.color;
  g.computeBoundingBox(); const bb = g.boundingBox, lo = bb.min.y, h = Math.max(0.001, bb.max.y - bb.min.y);
  const white = new THREE.Color(0xf4f7fc), dark = new THREE.Color(0x12141a);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const cc = (y > lo + h * 0.24 && y < lo + h * 0.58) ? dark : white;   /* the band sits across the doors */
    col.setXYZ(i, cc.r, cc.g, cc.b);
  }
  col.needsUpdate = true;
  body.geometry = g;
  body.material = body.material.clone();
  body.material.color = new THREE.Color(0xffffff);
  body.material.vertexColors = true;
}
/* his own police car: a real mesh (meters, +X forward, +Z up, 5.09 m long) loaded once and cloned
   per cruiser. Body, wheels and light bar are his; the chase logic around it is untouched. */
let POLICE_SRC = null;
/* which body the cruisers wear. The interceptor is kept ready behind this one switch: swapping it in
   is this table plus its entries in PUR_PAINT, nothing else. It stays out until his export carries
   normals and finer arches, because as delivered it reads as a boxy toy beside the photo cars. */
const POLICE_BODIES = {
  legacy: { src: 'racing/models/police.glb', len: 5.088, zUp: true, smooth: false, wheels: { wheel_front_left: 'wheel_front_left', wheel_front_right: 'wheel_front_right', wheel_rear_left: 'wheel_rear_left', wheel_rear_right: 'wheel_rear_right' } },
  interceptor: { src: 'racing/models/police-interceptor.glb', len: 5.104, zUp: false, smooth: true, wheels: { wheel_front_left: 'Front_Left_', wheel_front_right: 'Front_Right_', wheel_rear_left: 'Rear_Left_', wheel_rear_right: 'Rear_Right_' } },
  next: { src: 'racing/models/arab_rush_police.glb', len: 5.167, zUp: false, smooth: false, wheels: { wheel_front_left: 'Front_Left_', wheel_front_right: 'Front_Right_', wheel_rear_left: 'Rear_Left_', wheel_rear_right: 'Rear_Right_' } },
  /* the CC0 Crown Vic from mint.gg: one mesh as downloaded, cut into body, four spinning wheels and a
     red/blue lens pair, and scaled to a real 5 m car. Its light bar is painted, so the two lens halves
     carry emissive materials named the way the beacon code looks for them. */
  mint: { src: 'racing/models/mint-bw.glb', len: 5.088, zUp: false, smooth: false, wheels: { wheel_front_left: 'Front_Left_', wheel_front_right: 'Front_Right_', wheel_rear_left: 'Rear_Left_', wheel_rear_right: 'Rear_Right_' } },
};
const POLICE_BODY = (Q.get('policebody') && POLICE_BODIES[Q.get('policebody')]) || POLICE_BODIES.legacy;   /* legacy stays the live default; ?policebody=mint shows another entry for a capture */
const POLICE_LEN = POLICE_BODY.len;
function mergeByMaterial(parent) {
  /* his export is 149 separate meshes, which is 149 draw calls per cruiser on a phone: merge by
     material inside each parent, so the four wheel pivots stay separate and everything else folds */
  const byMat = new Map(), drop = [];
  parent.traverse((o) => {
    if (!o.isMesh || !o.geometry || !o.material) return;
    if (/Lightbar_(Red|Blue)_Lens/.test(String(o.name))) return;   /* the beacon lenses stay their own meshes: the flash code finds them by name and swaps in a cloned material */
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const keepUV = !!(o.material && o.material.map);   /* a body painted from a texture needs its uv or it renders as a flat blob */
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && !(keepUV && k === 'uv')) g.deleteAttribute(k);
    o.updateMatrix(); g.applyMatrix4(o.matrix);   /* the wheel parts carry their offset in the node transform: bake it or they all pile back at the raw spot */
    g.morphAttributes = {};
    const key = o.material.uuid + '|' + o.parent.uuid;
    if (!byMat.has(key)) byMat.set(key, { mat: o.material, gs: [], par: o.parent });
    byMat.get(key).gs.push(g); drop.push(o);
  });
  for (const o of drop) if (o.parent) o.parent.remove(o);
  for (const { mat, gs, par } of byMat.values()) {
    try { const m = new THREE.Mesh(mergeGeometries(gs, false), mat); m.castShadow = true; m.receiveShadow = true; par.add(m); }
    catch (e) { for (const g of gs) { const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; par.add(m); } }
  }
}
/* his export ships flat PBR: every surface is a MeshStandardMaterial with one roughness number and
   no clear coat, which is why the body reads as matte plastic under a sunset. Real car paint is a
   dielectric base under a glossy clear coat, so rebuild those materials as physical ones with a
   clear coat and let the scene's own environment do the reflecting. Names are kept because the
   beacon code finds his LED modules by material name. */
const PUR_PAINT = {
  'Police White Pearl': { metalness: 0.06, roughness: 0.30, clearcoat: 1.0, ccR: 0.030, env: 1.55 },
  'Midnight Navy Paint': { metalness: 0.10, roughness: 0.26, clearcoat: 1.0, ccR: 0.030, env: 1.55 },
  'Chrome': { metalness: 1.0, roughness: 0.12, clearcoat: 0.60, ccR: 0.040, env: 1.65 },
  'Forged Alloy': { metalness: 1.0, roughness: 0.20, clearcoat: 0.55, ccR: 0.060, env: 1.45 },
  'Black Trim': { metalness: 0.15, roughness: 0.42, clearcoat: 0.65, ccR: 0.090, env: 1.15 },
  'Window Glass': { metalness: 0.0, roughness: 0.05, clearcoat: 1.0, ccR: 0.020, env: 1.85 },
  'Rubber': { metalness: 0.0, roughness: 0.92, clearcoat: 0.0, ccR: 0.300, env: 0.40 },
  'Plate White': { metalness: 0.10, roughness: 0.40, clearcoat: 0.55, ccR: 0.120, env: 1.15 },
  'Police Blue': { metalness: 0.10, roughness: 0.24, clearcoat: 1.0, ccR: 0.030, env: 1.40 },
  'Police Red': { metalness: 0.10, roughness: 0.24, clearcoat: 1.0, ccR: 0.030, env: 1.40 },
  'Red Lens': { metalness: 0.05, roughness: 0.18, clearcoat: 1.0, ccR: 0.025, env: 1.50 },
  'Amber Lens': { metalness: 0.05, roughness: 0.20, clearcoat: 1.0, ccR: 0.025, env: 1.50 },
  'LED White': { metalness: 0.05, roughness: 0.16, clearcoat: 1.0, ccR: 0.020, env: 1.50 },
};
function purPaint(root) {
  const byName = new Map();
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const src = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!src || !src.isMeshStandardMaterial) return;
    const nm = src.name || ''; const spec = PUR_PAINT[nm];
    if (!spec) return;
    let m = byName.get(nm);
    if (!m) {
      m = new THREE.MeshPhysicalMaterial({
        name: nm,
        color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
        metalness: spec.metalness, roughness: spec.roughness,
        clearcoat: spec.clearcoat, clearcoatRoughness: spec.ccR,
        envMapIntensity: spec.env,
        emissive: src.emissive ? src.emissive.clone() : new THREE.Color(0x000000),
        emissiveIntensity: src.emissiveIntensity === undefined ? 1 : src.emissiveIntensity,
        transparent: src.transparent, opacity: src.opacity === undefined ? 1 : src.opacity,
        side: src.side, depthWrite: src.depthWrite,
        flatShading: false,   /* creased normals are built in prepPolice, so the rig must shade smoothly even though the loader marked the source flat */
      });
      byName.set(nm, m);
    }
    o.material = m;
  });
}
function prepPolice(scene0, spec) {
  const B = spec || POLICE_BODY;
  try {
    scene0.updateMatrixWorld(true);
    const R = B.zUp ? new THREE.Matrix4().makeRotationY(-Math.PI / 2).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)) : new THREE.Matrix4().makeRotationY(-Math.PI / 2);   /* the legacy body is Z-up; the interceptor is already Y-up with +X at the nose */
    const body = new THREE.Group(); body.add(scene0); scene0.applyMatrix4(R);
    const root = new THREE.Group(); root.add(body);
    root.updateMatrixWorld(true);
    /* his wheels are loose parts, not pivots: gather each corner round its own centre and hand the
       game four nodes named wheel_*, which is exactly what the existing wheel code spins */
    for (const [pfx, src] of Object.entries(B.wheels)) {
      const parts = []; scene0.traverse((o) => { if (o.isMesh && String(o.name).indexOf(src) === 0) parts.push(o); });
      if (!parts.length) continue;
      const box = new THREE.Box3(); for (const m of parts) box.expandByObject(m);
      const ctr = box.getCenter(new THREE.Vector3());
      const g = new THREE.Group(); g.name = pfx; g.rotation.order = 'YXZ';
      body.add(g); g.position.copy(body.worldToLocal(ctr.clone()));
      for (const m of parts) { g.attach(m); m.name = 'p_' + m.name; }   /* parts must not be named wheel_*: the game would spin each of them round its own origin */
    }
    /* his export carries positions only: no normals at all, which is why the loader renders it
       flat-shaded and every panel shows its facets. Build creased normals instead: smooth across a
       curved panel, hard along a real edge, at a 35 degree threshold. Done once on the shared
       source, before the merge, so every cruiser clone inherits it. */
    if (B.smooth) body.traverse((o) => {
      if (!o.isMesh || !o.geometry || o.geometry.attributes.normal) return;
      try { o.geometry = toCreasedNormals(o.geometry, 0.61); }
      catch (e) { o.geometry.computeVertexNormals(); }
    });
    mergeByMaterial(body);
    if (!Q.get('nopaint')) purPaint(body);   /* flat PBR -> clear-coated car paint; runs once on the shared source, every cruiser clone inherits it. ?nopaint=1 renders the model exactly as exported, which is what the before frame is */
    const box = new THREE.Box3().setFromObject(body); const ctr = box.getCenter(new THREE.Vector3());
    body.position.set(-ctr.x, -box.min.y, -ctr.z);   /* on the road, centred on the car's own origin */
    root.userData = { sc: CARSCALE, tail: [0, 0.9, -2.3], tailX: 0.72 };
    return root;
  } catch (e) { console.warn('police model', e); return null; }
}
function purCop(i) {
  const mine = !!POLICE_SRC;
  const src = mine ? POLICE_SRC : (models[(S.car + 2 + i) % Math.max(1, models.length)] || models[0]);
  if (mine) {   /* his model is 5.09 m long: match the player's own car so it sits beside it at the same size */
    let plen = 4.3; try { const pb = new THREE.Box3().setFromObject(player.m); plen = clamp(pb.max.z - pb.min.z, 3.4, 6.2); } catch (e) { }
    src.userData.sc = plen / POLICE_LEN;
  }
  const c = new Car(src, false, 'شرطة');
  c.livery = !mine; c.side = i % 2 ? 1 : -1; c.copId = i;
  if (!mine) purLivery(c);
  c.root.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(c.m);
  if (mine) {
    /* his own light bar: the two LED modules flash out of phase, driven from their own materials */
    c.ledR = []; c.ledB = []; const rAt = [], bAt = [];
    c.m.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const nm = o.material.name || '', nd = String(o.name || '');
      const red = /Lightbar_Red_Lens/.test(nd) || nm === 'Emergency red LED';
      const blue = /Lightbar_Blue_Lens/.test(nd) || nm === 'Emergency blue LED';
      if (red) { o.material = o.material.clone(); o.material.emissive = new THREE.Color(0xff2418); o.material.emissiveIntensity = 1; c.ledR.push(o.material); rAt.push(o); }
      else if (blue) { o.material = o.material.clone(); o.material.emissive = new THREE.Color(0x2a5cff); o.material.emissiveIntensity = 1; c.ledB.push(o.material); bAt.push(o); }
    });
    const glowAt = (list, col, halo, fallback) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(col, halo), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
      if (list.length) { const b = new THREE.Box3(); for (const m of list) b.expandByObject(m); sp.position.copy(c.tilt.worldToLocal(b.getCenter(new THREE.Vector3()))); }
      else sp.position.copy(fallback);
      sp.scale.setScalar(2.6); c.tilt.add(sp); return sp;
    };
    c.lamps = [glowAt(rAt, 'rgba(255,70,50,1)', 'rgba(255,20,10,.6)', new THREE.Vector3(-0.4, 1.6, 0)), glowAt(bAt, 'rgba(70,130,255,1)', 'rgba(20,80,255,.6)', new THREE.Vector3(0.4, 1.6, 0))];
    c.bar = c.tilt;
  } else {
    /* the bar is sized and placed off the car's own bounding box, not off a guessed height:
       the nine bodies are different shapes and a fixed y put it inside the roof of the low ones */
    const halfW = Math.min(0.85, Math.max(0.5, (bb.max.x - bb.min.x) * 0.36));
    const top = bb.max.y - 0.10, zc = (bb.max.z + bb.min.z) * 0.5 + (bb.max.z - bb.min.z) * 0.12;   /* just on the roof line, not floating over the driver */
    const bar = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 + 0.24, 0.20, 0.40), new THREE.MeshStandardMaterial({ color: 0x14161d, roughness: 0.55, metalness: 0.25 }));
    bar.add(shell);
    const lamps = [];
    const cols = [0x2a6bff, 0xff2a2a], glows = ['rgba(70,130,255,1)', 'rgba(255,70,50,1)'], halos = ['rgba(20,80,255,.6)', 'rgba(255,20,10,.6)'];
    for (let k = 0; k < 2; k++) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(halfW * 0.95, 0.17, 0.34), new THREE.MeshBasicMaterial({ color: cols[k] }));
      lamp.position.set(k ? halfW * 0.56 : -halfW * 0.56, 0.05, 0); bar.add(lamp);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(glows[k], halos[k]), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
      sp.position.set(k ? halfW * 0.56 : -halfW * 0.56, 0.10, 0); sp.scale.set(3.4, 3.4, 1); bar.add(sp); lamps.push(sp);
    }
    for (const sx of [-1, 1]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.34, 0.07), shell.material); post.position.set(sx * halfW * 0.72, -0.16, 0); bar.add(post); }
    bar.position.set(0, top + 0.10, zc); c.tilt.add(bar); c.bar = bar; c.lamps = lamps;
  }
  const topY = c.root.worldToLocal(new THREE.Vector3(0, bb.max.y, 0)).y;
  addTag(c); c.tag.scale.set(2.6, 0.65, 1); c.tag.position.set(0, topY + 0.32, 0);   /* the plate sits just over the roof: at chase distance it reads as a marking on the car, not a label in the sky */
  return c;
}

function purPlace(c, idx, lat) {
  const p = player;
  c.reset(idx, lat); c.lap = p.lap - (idx > p.idx ? 1 : 0); c.prevIdx = idx;
  c.nitro = 100; c.skill = 1; c.rubber = 1; c.rubberWant = 1; c.defend = 0;
  c.hint = idx; c.vx = Math.sin(c.h) * 26; c.vz = Math.cos(c.h) * 26;
}
function purSpawn(i) {
  const p = player; if (!p) return null;
  const back = 30 + i * 6;
  const idx = (NN + p.idx - Math.round(back / SP)) % NN;
  const lat = clamp(p.lat + (i % 2 ? 3.6 : -3.6), -(ROAD - 2), ROAD - 2);
  const c = purCop(i);
  purPlace(c, idx, lat);
  PUR.cops.push(c);
  return c;
}

/* a cruiser drives at the lane BESIDE the player rather than at the player: two of them take
   a side each, which is what turns a chase into a box. The corner ceiling is the same one the
   field uses, so they brake for a bend like a car instead of sliding through it. */
/* how far behind him a cruiser still counts as part of the chase: purCopInput below lets one behind
   run up to 1.30x, which it reaches at about 64 m, so beyond that it is out of the mirror and is not
   the car he is firing at */
const PUR_LOCK = 64;
function purCopInput(c, dt) {
  const p = player; const i = c.idx;
  const la = clamp(Math.round((c.speed * 0.55 + 8) / SP), 4, 60), j = (i + la) % NN;
  const aheadM = (c.prog - p.prog) * SP;
  const lane = clamp(p.lat + (aheadM < 0 ? c.side * 3.4 : c.side * 1.2), -(ROAD - 1.6), ROAD - 1.6);
  const want = Math.atan2(px[j] + tz[j] * lane - c.x, pz[j] - tx[j] * lane - c.z);
  let d = want - c.h; d = Math.atan2(Math.sin(d), Math.cos(d));
  const steer = -clamp(d * (c.oil > 0 ? 1.15 : 2.6), -1, 1);
  let kmax = 0; for (let k = 0; k <= 22; k += 2) kmax = Math.max(kmax, cv[(i + k) % NN]);
  const ceil = clamp(Math.sqrt(44 / Math.max(kmax, 1e-4)) / MAXV, 0.5, 1);
  const far = Math.hypot(p.x - c.x, p.z - c.z);
  /* behind and far: a little faster than him, so a chase cannot be walked away from.
     alongside or ahead: a little slower, so breaking away is always possible. */
  const chase = aheadM < 0 ? clamp(0.99 + Math.max(0, far - 12) * 0.006, 0.99, 1.30) : 0.93;
  c.speedMul = Math.min(1.32, Math.max(ceil, 0.80) * chase);
  if (c.recoverT > 0) c.speedMul = Math.min(c.speedMul, 0.86);   /* just picked itself up: it has to build back up */
  if (c.oil > 0) c.speedMul = Math.min(c.speedMul, 0.92);        /* on the slick: slower and sliding */   /* they corner a little better than a racer, or they fall out of the mirror and the chase stops being one */
  const nitro = aheadM < -18 && c.nitro > 45 && ceil > 0.9;
  if (c.liftT > 0) { c.liftT -= dt; return { steer, throttle: false, brake: false, nitro: false }; }
  if (aheadM > 15) return { steer, throttle: false, brake: false, nitro: false };   /* ahead of him: lift off and let him come back to the bumper */
  return { steer, throttle: true, brake: false, nitro };
}

window.__pur = PUR;   /* diag: the chase state, same as the other __ hooks */
function purBust() {
  if (PUR.busted || state !== 'race') return;
  PUR.busted = true; PUR.bust = 1;
  const p = player; if (!p) return;
  p.busted = true; p.finished = true; p.fin = 1e6; p.finishedAuto = true;
  purHudPaint();
  hitBanner('اتقبض عليك', 'bad'); cm('lose', 1); if (window.COMMENT) COMMENT.fire('crashout'); sfx('boom'); fx.flash = Math.max(fx.flash, 0.9);
  flashMsg('الشرطة قبضت عليك',1);
  finishDelay = 1.7;
}

function purEscape(byFinish) {
  if (!PUR.cops.length && !PUR.lvl) return;
  const pay = 25 + 10 * Math.max(1, PUR.lvl);
  PUR.bounty += pay; PUR.escaped++;
  PUR.heat = 0; PUR.lvl = 0; PUR.bust = 0; PUR.breakaway = 0;
  for (const c of PUR.cops) { c.leaving = 2.5; c.speedMul = 0.9; c.side = 0; }   /* they pull away instead of vanishing */
  purHudPaint();
  hitBanner('هربت منهم! +' + pay, 'ok'); cm('win', 1); sfx('cheer');
  if (!byFinish) flashMsg('ابعد عنهم · هربت');
}

function purUpdate(dt) {
  if (!PUR.on || !player || state !== 'race') return;
  PUR.t += dt;
  const p = player;
  /* ---- heat ---- */
  if (PUR.busted) { purHudPaint(); return; }
  if (p.speed > 22) purHeat(dt * clamp((p.speed - 22) / MAXV, 0, 1) * 0.155);
  if (p.boost) purHeat(dt * 0.10);
  if (PUR.lvl === 0 && p.speed < 14) purHeat(-dt * 0.06);
  const lvl = Math.min(PUR_STARS, Math.floor(PUR.heat));
  if (lvl !== PUR.lvl) { PUR.lvl = lvl; if (lvl === 1 && !PUR.cops.length) { flashMsg('الشرطة دخلت السباق',1); sfx('siren'); } }
  /* ---- cruisers ---- */
  const want = Math.min(PUR_MAXCOPS, PUR.lvl);
  while (PUR.cops.length < want) purSpawn(PUR.cops.length);
  let dn = 1e9, near = 0, nearLat = 0;
  for (let k = PUR.cops.length - 1; k >= 0; k--) {
    const c = PUR.cops[k];
    /* the pull-away after he breaks away is a real exit: the cruiser drives off for a couple of seconds and
       then is gone. Before this the flag was set and never counted down, so they stayed on the road for the
       rest of the race, invisible to every weapon and holding the slots a fresh chase would have used. */
    if (c.leaving > 0) {
      c.leaving -= dt;
      if (c.leaving <= 0) { scene.remove(c.root); if (c.tag) scene.remove(c.tag); PUR.cops.splice(k, 1); continue; }
    }
    if (c.recoverT > 0) c.recoverT -= dt;
    const inp = c.leaving > 0 ? { throttle: true, brake: false, steer: 0, nitro: false } : purCopInput(c, dt);
    if (c.stun > 0) { c.stun -= dt; inp.throttle = false; }
    stepCar(c, dt, inp, false);
    /* a weapon hit throws a cruiser exactly the way it throws a rival: same arc, same flip */
    if (c.fly) { c.fly.t += dt; c.fly.vy -= 26 * dt; c.fly.y += c.fly.vy * dt; if (c.fly.y <= 0 && c.fly.vy < 0) c.fly = null; }
    /* a rammed cruiser rolls on its own clock, then picks itself up: the tumble is the crash, the
       recovery is what keeps a chase a chase instead of a free win */
    if (c.flip) { c.flip.t += dt; if (c.flip.t >= c.flip.dur) c.flip = null; }
    if (c.wreckT > 0) {
      c.wreckT -= dt;
      if (c.wreckT <= 0) {
        /* it picks itself up where it actually is, not back on his bumper: the hit has to cost it
           the ground he made, and it has to drive back up to him to get back in the chase */
        c.stun = 0; c.spin = 0; c.fly = null; c.flip = null;
        c.lat = clamp(c.lat || 0, -(ROAD - 2), ROAD - 2);
        c.recoverT = 2.8;
      }
    }
    c.root.position.set(c.x, c.y + (c.fly ? c.fly.y : 0), c.z); c.root.rotation.y = c.h;
    c.wrot = (c.wrot || 0) + c.speed * dt / 0.4; for (const wk in c.wh) c.wh[wk].rotation.x = c.wrot;
    const fl = c.flip ? Math.min(1, c.flip.t / c.flip.dur) : 0;
    c.tilt.rotation.x = -c.pitch - (c.fly ? Math.PI * 2 * Math.min(1, c.fly.t / 1.3) : 0) - (c.flip ? Math.PI * 2 * fl : 0);
    c.tilt.rotation.z = c.roll + (c.flip ? c.flip.roll * Math.sin(fl * Math.PI) : 0) + c.steer * c.speed * 0.0006;
    for (const o of cars) carCollide(c, o);
    for (let m = k + 1; m < PUR.cops.length; m++) carCollide(c, PUR.cops[m]);
    /* the rescue is only for a cruiser that is genuinely lost, not for one he has just hit: it has to
       be more than 280 m back for five seconds, and it comes back 150 m behind, not on his bumper */
    if (!c.leaving && (c.prog - p.prog) * SP < -280) { c.farT = (c.farT || 0) + dt; } else c.farT = 0;
    if (c.farT > 5) {
      c.farT = 0;
      const idx = (NN + p.idx - Math.round(150 / SP)) % NN;
      purPlace(c, idx, clamp(p.lat + (k % 2 ? 3.6 : -3.6), -(ROAD - 2), ROAD - 2));
    }
    const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < dn) { dn = d; nearLat = ((c.x - p.x) * Math.cos(p.h) - (c.z - p.z) * Math.sin(p.h)) / Math.max(d, 1); } if (d < 10) near++;
    /* the beacons: two lamps flashing out of phase, bright enough to read through the fog */
    const ph = (PUR.t * 5.5 + k * 0.5) % 1;
    for (let s = 0; s < c.lamps.length; s++) {
      const on = (s ? ph : 1 - ph) > 0.5;
      c.lamps[s].material.opacity = on ? 1 : 0.12;
      c.lamps[s].scale.setScalar(on ? 3.1 : 2.2);
    }
    /* his mesh has its own LED modules: light them from their materials, in step with the beacons */
    if (c.ledR || c.ledB) {
      const rOn = (1 - ph) > 0.5, bOn = ph > 0.5;
      if (c.ledR) for (const m of c.ledR) m.emissiveIntensity = rOn ? 1.9 : 0.10;
      if (c.ledB) for (const m of c.ledB) m.emissiveIntensity = bOn ? 1.9 : 0.10;
    }
  }
  sirenUpdate(dt, PUR.cops.length ? dn : 999, nearLat);   /* positional: loud beside him, gone by 190 m */
  if (PUR.cops.length) {
    /* ---- pin and bust: close and slow is what a box turns into ---- */
    if (dn < 8 && p.speed < 22) PUR.bust += dt * (0.30 + 0.10 * (near - 1));
    else if (dn < 5.5) PUR.bust += dt * 0.13;
    else PUR.bust -= dt * 0.32;
    PUR.bust = clamp(PUR.bust, 0, 1);
    /* ---- breaking away ---- */
    if (dn > 26) PUR.breakaway += dt; else PUR.breakaway = Math.max(0, PUR.breakaway - dt * 2.2);
    if (PUR.breakaway >= 6) purEscape(false);
    /* a siren, only while they are actually near him, and only every other beat */
    if (dn < 120) { PUR.siren -= dt; if (PUR.siren <= 0) { PUR.siren = 1.15; sfx('siren'); } }
    if (dn < 8 && PUR.bust > 0.45 && PUR.flash <= 0) { PUR.flash = 2.2; flashMsg('اتقبض عليك لو فضلت قريب منهم',1); }
  }
  if (PUR.flash > 0) PUR.flash -= dt;
  if (PUR.bust >= 1) { purBust(); return; }
  purHudPaint();
}

/* ===== PAID ROAD: speed traps and drift zones =====
   Three radar gates and one marked drift section on every road. Passing a gate above the
   threshold pays, and so does holding a slide through the zone; both keep a personal best per
   country. The money is added to the same race payout the game already sends, as its own row,
   so the server sees one earn_race call and nothing new. */
const STUNT = { traps: [], zone: null, group: null, signs: [], coins: 0, trapsPaid: 0, driftPaid: 0, driftT: 0, inZone: false, lastIdx: 0, best: {} };
const STUNT_TRAP_FRACS = [0.16, 0.47, 0.79];
const STUNT_ZONE = [0.60, 0.705];
const STUNT_TRAP_KMH = 120, STUNT_TRAP_BIG = 165;     /* over the first pays 12, over the second pays 24 */
function stuntBestAll() { try { return JSON.parse(localStorage.getItem('ar-stunt') || '{}') || {}; } catch (e) { return {}; } }
function stuntBest(k) { const a = stuntBestAll()[S.env] || {}; return a[k] || 0; }
function stuntBestSet(k, v) { const a = stuntBestAll(); a[S.env] = a[S.env] || {}; if (!a[S.env][k] || v > a[S.env][k]) { a[S.env][k] = v; try { localStorage.setItem('ar-stunt', JSON.stringify(a)); } catch (e) { } return true; } return false; }

function stuntTex(kind) {
  return canvasTex(512, 160, (g, w, h) => {
    if (kind === 'trap') {
      g.fillStyle = '#111827'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#f4f7fc'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
      g.strokeStyle = '#e3342f'; g.lineWidth = 8; g.strokeRect(8, 8, w - 16, h - 16);
      g.fillStyle = '#fff'; g.font = '900 62px Cairo,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('رادار السرعة', w / 2, 58);
      g.fillStyle = '#ffd34a'; g.font = '900 44px Arial';
      g.fillText('SPEED TRAP', w / 2, 118);
    } else {
      g.fillStyle = '#0b3b4a'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffd34a'; g.font = '900 58px Cairo,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('منطقة الانزلاق', w / 2, 56);
      g.fillStyle = '#7ff0ff'; g.font = '900 42px Arial';
      g.fillText('DRIFT ZONE', w / 2, 116);
    }
  });
}

/* a sign has to read the right way round whichever side the car comes at it from: out-and-back roads run past the
   same gate from the other direction, and a single double-sided plane shows that driver the mirrored face. Two
   single-sided planes back to back each carry the texture the right way round. */
function signPair(w, h, tex, kind) {
  const grp = new THREE.Group();
  for (const flip of [Math.PI, 0]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide, transparent: true }));
    m.rotation.y = flip; grp.add(m); STUNT.signs.push({ mesh: m, kind });
  }
  return grp;
}

function buildStunts() {
  if (STUNT.group) { scene.remove(STUNT.group); }
  STUNT.group = new THREE.Group(); scene.add(STUNT.group);
  STUNT.traps.length = 0; STUNT.zone = null; STUNT.signs.length = 0;
  const gateTex = stuntTex('trap'), zoneTex = stuntTex('zone');
  const postMat = new THREE.MeshStandardMaterial({ color: 0x1b1f2a, roughness: 0.6, metalness: 0.3 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffd34a });
  const W = ROAD + 1.6;
  for (const fr of STUNT_TRAP_FRACS) {
    const i = Math.floor(fr * NN) % NN, f = trackFrame(i);
    const g = new THREE.Group();
    g.position.set(f.x, f.y, f.z); g.rotation.y = Math.atan2(f.tx, f.tz);
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.34, 4.3, 0.34), postMat);
      post.position.set(sx * W, 2.15, 0); g.add(post);
      for (let k = 0; k < 3; k++) { const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.4), lampMat); lamp.position.set(sx * W, 1.2 + k * 1.5, 0); g.add(lamp); }
    }
    const ban = signPair(W * 2, 1.6, gateTex, 'trap');
    ban.position.set(0, 3.4, 0); g.add(ban);   /* the group faces the way the road runs, so the banner turns round to face the driver coming at it */
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, 0.7), new THREE.MeshBasicMaterial({ color: 0xffd34a, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
    strip.rotation.x = -Math.PI / 2; strip.position.set(0, 0.06, 0); g.add(strip);
    STUNT.group.add(g);
    STUNT.traps.push({ i, x: f.x, z: f.z, g });
  }
  /* the drift section: a tinted strip with a chevron edge on both sides, plus a banner at its mouth */
  const i0 = Math.floor(STUNT_ZONE[0] * NN) % NN, i1 = Math.floor(STUNT_ZONE[1] * NN) % NN;
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.7 });
  const coneGeo = new THREE.ConeGeometry(0.34, 1.0, 8);
  const zoneMat = new THREE.MeshBasicMaterial({ color: 0x2fc7d8, transparent: true, opacity: 0.20, depthWrite: false, blending: THREE.AdditiveBlending });
  for (let i = i0; i < i0 + ((i1 - i0 + NN) % NN); i += 3) {
    const k = i % NN, f = trackFrame(k);
    const q = new THREE.Mesh(new THREE.PlaneGeometry(ROAD * 2, SP * 3.2), zoneMat);
    q.rotation.order = 'YXZ'; q.rotation.set(-Math.PI / 2, Math.atan2(f.tx, f.tz), 0);   /* flat on the road and lined up with it: X first lays the quad down, then Y turns it to the road's heading */
    q.position.set(f.x, f.y + 0.045, f.z); STUNT.group.add(q);
    if ((i - i0) % 9 === 0) for (const sx of [-1, 1]) {
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(f.x + f.rx * sx * (ROAD + 0.8), f.y + 0.5, f.z + f.rz * sx * (ROAD + 0.8));
      STUNT.group.add(cone);
    }
  }
  { const f = trackFrame(i0);
    const ban = signPair(ROAD * 2.1, 1.5, zoneTex, 'zone');
    ban.position.set(f.x, f.y + 3.2, f.z); ban.rotation.y = Math.atan2(f.tx, f.tz); STUNT.group.add(ban);
    for (const sx of [-1, 1]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.6, 0.28), postMat); post.position.set(f.x + f.rx * sx * (ROAD + 1.1), f.y + 1.8, f.z + f.rz * sx * (ROAD + 1.1)); STUNT.group.add(post); }
  }
  STUNT.zone = { i0, i1 };
  /* the signs are drawn the moment the track is built, which can be before the Arabic webfont has landed. A canvas
     that draws Arabic before Cairo is loaded falls back to a font with no shaping and paints the letters in logical
     order, so the driver reads the sign backwards. Redraw once the font is actually there. */
  stuntSignsRefresh();
}

function stuntSignsRefresh() {
  if (!STUNT.signs || !STUNT.signs.length) return;
  for (const s of STUNT.signs) {
    if (!s.mesh || !s.mesh.material) continue;
    const t = stuntTex(s.kind);
    if (s.mesh.material.map) s.mesh.material.map.dispose();
    s.mesh.material.map = t; s.mesh.material.needsUpdate = true;
  }
}

/* one redraw when the Arabic face is ready, and a second pass on the fonts.ready promise in case it landed between */
if (document.fonts) {
  try { document.fonts.load('900 62px Cairo', 'رادار السرعة منطقة الانزلاق'); } catch (e) { }
  if (document.fonts.ready && document.fonts.ready.then) document.fonts.ready.then(() => { try { stuntSignsRefresh(); } catch (e) { } });
}

function stuntReset() { STUNT.coins = 0; STUNT.trapsPaid = 0; STUNT.driftPaid = 0; STUNT.driftT = 0; STUNT.inZone = false; STUNT.lastIdx = player ? player.idx : 0; }

function stuntCrossed(prev, idx, i) {
  if (prev === idx) return false;
  if (prev < idx) return i > prev && i <= idx;
  return i > prev || i <= idx;   /* the line was crossed the other way round the lap */
}
function stuntInZone(idx) {
  if (!STUNT.zone) return false;
  const { i0, i1 } = STUNT.zone;
  return i0 <= i1 ? (idx >= i0 && idx <= i1) : (idx >= i0 || idx <= i1);
}

function stuntUpdate(dt) {
  const p = player; if (!p || state !== 'race') return;
  const prev = STUNT.lastIdx, idx = p.idx;
  if (prev === idx) return;
  /* ---- radar gates ---- */
  for (const t of STUNT.traps) {
    if (!stuntCrossed(prev, idx, t.i)) continue;
    const kmh = Math.round(p.speed * 3.9);
    if (kmh < STUNT_TRAP_KMH) { flashMsg('رادار: ' + kmh + ' كم/س · محتاج ' + STUNT_TRAP_KMH); continue; }
    const pay = kmh >= STUNT_TRAP_BIG ? 24 : 12;
    STUNT.coins += pay; STUNT.trapsPaid++;
    const rec = stuntBestSet('trap', kmh);
    hitBanner('رادار · ' + kmh + ' كم/س  +' + pay, 'ok'); sfx('pick');
    if (rec) flashMsg('أسرع رقم عند الرادار');
  }
  /* ---- drift zone: hold the slide for as long as you can, the meter pays on the way out ---- */
  const inZ = stuntInZone(idx);
  if (inZ && Math.abs(p.slip) > 4.5 && p.speed > 22) STUNT.driftT += dt;
  if (STUNT.inZone && !inZ) {
    if (STUNT.driftT >= 0.9) {
      const pay = Math.min(36, Math.round(STUNT.driftT * 6));
      STUNT.coins += pay; STUNT.driftPaid++;
      const rec = stuntBestSet('drift', Math.round(STUNT.driftT * 10) / 10);
      hitBanner('انزلاق ' + STUNT.driftT.toFixed(1) + ' ث  +' + pay, 'ok'); sfx('pick');
      if (rec) flashMsg('أطول انزلاق ليك');
    }
    STUNT.driftT = 0;
  }
  STUNT.inZone = inZ;
  STUNT.lastIdx = idx;
}
window.__stunt = STUNT;   /* diag */

/* ---------- boot ---------- */
let busyN = 0, busyT = 0;
function busy(d, msg) { busyN = Math.max(0, busyN + d); const el = $('#busy'); if (msg) $('#busyMsg').textContent = msg; el.classList.toggle('on', busyN > 0); el.classList.remove('err'); const go = $('#go'); if (go) { go.disabled = false; go.dataset.t = go.dataset.t || (go.querySelector('span')||go).textContent; if (pendingStart) (go.querySelector('span')||go).textContent = 'جاري التجهيز… هيبدأ لوحده'; else (go.querySelector('span')||go).textContent = go.dataset.t; if (busyN === 0 && pendingStart && window.__race && window.__race.ready) { pendingStart = false; (go.querySelector('span')||go).textContent = go.dataset.t; startGame(); } } clearTimeout(busyT); if (busyN > 0) busyT = setTimeout(() => { $('#busyMsg').textContent = 'النت بطيء… لسه بيحمّل'; }, 25000); }
function busyErr(m) { const el = $('#busy'); $('#busyMsg').textContent = m; el.classList.add('on', 'err'); setTimeout(() => { if (busyN === 0) el.classList.remove('on'); }, 6000); }
addEventListener('error', (e) => { window.__err = window.__err || String(e.message); busyErr('خطأ: ' + String(e.message).slice(0, 80)); });
addEventListener('unhandledrejection', (e) => { window.__err = window.__err || String(e.reason); });
async function ensureVeh(v) {
  if (v === 'kart' || vmodels[v].length) return; busy(1, 'جاري تحميل السيارة…');
  try {
    if (v === 'ferrari') { const fer = await loadGLB('racing/models/ferrari-v2.glb'); vmodels.ferrari = prepareCars(fer, CAR_HEX); vmodels.ferrari.forEach((x) => { x.userData = { sc: CARSCALE, tail: [0, 0.78, -2.1], tailX: 0.7, flame: 2.1 }; }); }
    else { const c = await loadGLB('racing/models/concept-v2.glb'); vmodels.concept = prepareConcept(c, CAR_HEX); vmodels.concept.forEach((x) => { x.userData = { sc: CARSCALE, tail: [0, 0.7, -2.0], tailX: 0.65, flame: 2.1 }; }); }
    if (S.veh === v) { useVeh(); if (window.__race && window.__race.ready) showMenuCar(); }
  } catch (e) { console.warn(v, e); busyErr('تعذّر تحميل السيارة، هنستخدم الكارت'); S.veh = 'kart'; useVeh(); showMenuCar(); buildMenu(); }
  busy(-1);
}
async function boot() {
  if (window.DAILY) DAILY.bootRestore(S);   /* تحدي اليوم: لو اللعبة اتقفلت وسط التحدي رجّع اختيارات اللاعب */
  walletApply(); resize(); addEventListener('resize', resize); applyQuality(); mmInit();
  /* the earning layer is a bonus, never a gate: if it has not answered in 4s the menu is built anyway */
  if (window.EARN) { Promise.race([EARN.ready, new Promise((r) => setTimeout(r, 4000))]).then(() => { buildMenu(); buildGarage(); }); addEventListener('earn:state', () => { if (storeEl && storeEl.classList.contains('on')) drawStore(); if (document.getElementById('gar')) buildGarage(); }); }
  vmodels.kart = buildKarts(CAR_HEX); useVeh(); buildMenu();
  /* everything a race needs, fetched while the menu is on screen and no frame is being timed: the cruisers'
     body (914 KB, 149 meshes merged) and every country car photograph a rival can wear. Before this both
     landed inside the countdown, which is where the slow phone's second-long stalls were. */
  setTimeout(() => {
    try { ensurePolice(); } catch (e) { }
    try { ['egypt', 'uae', 'qatar', 'kuwait', 'morocco', 'jordan', 'lebanon', 'palestine', 'saudi'].forEach((id) => photoTex('racing/env/cars/' + id + '-v2.webp', () => { })); } catch (e) { }
  }, 1200);
  try { if (window.__bootMark) window.__bootMark('menu'); } catch (e) {}
  // the splash art is 16:9 and the screen is not, so a blurred cover copy of the same image sits
  // behind it and fills the screen instead of leaving black bands on his phone
  {
    const art = document.getElementById('splashArt');
    if (art && art.parentNode && !document.getElementById('splashBg')) {
      const bg = document.createElement('img'); bg.id = 'splashBg'; bg.alt = ''; bg.src = art.src;
      art.parentNode.insertBefore(bg, art);
    }
  }
  // the splash stays up until he taps his own start button; the menu is already usable behind it
  if (window.__splashReady) window.__splashReady(); else $('#loading').classList.add('off');
  window.__greyAudit = () => { const out = []; const v = new THREE.Vector3();
    scene.traverse((o) => { if (!o.isMesh && !o.isInstancedMesh) return; const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of ms) { if (!m) continue; if (m.map) continue;
        const c = m.color; const grey = c ? (Math.abs(c.r - c.g) < 0.09 && Math.abs(c.g - c.b) < 0.09) : false;
        const col = c ? '#' + c.getHexString() : 'none';
        let w; if (o.isInstancedMesh) { const m4 = new THREE.Matrix4(); o.getMatrixAt(0, m4); const p0 = new THREE.Vector3().setFromMatrixPosition(m4); o.localToWorld(p0); w = [Math.round(p0.x), Math.round(p0.y), Math.round(p0.z)]; } else { o.getWorldPosition(v); w = [Math.round(v.x), Math.round(v.y), Math.round(v.z)]; }
        v.project(camera); const sx = Math.round((v.x * 0.5 + 0.5) * innerWidth), sy = Math.round((-v.y * 0.5 + 0.5) * innerHeight);
        let chain = []; let n = o; for (let k = 0; k < 4 && n; k++) { chain.push(n.name || n.type); n = n.parent; }
        out.push({ inst: o.isInstancedMesh ? o.count : 0, name: o.name || '?', chain: chain.join('<'), geo: o.geometry && o.geometry.type, col, grey, lambert: m.type, matName: m.name || '', pos: w, sx, sy, dist: Math.round(camera.position.distanceTo(new THREE.Vector3(w[0], w[1], w[2]))) });
      } }); return out; };
  window.__meshAt = (px, py, tol) => { const out = []; const v = new THREE.Vector3(); const t = tol || 70;
    scene.traverse((o) => { if (!o.isMesh && !o.isInstancedMesh) return; const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of ms) { if (!m) continue;
        o.getWorldPosition(v); v.project(camera); const sx = (v.x * 0.5 + 0.5) * innerWidth, sy = (-v.y * 0.5 + 0.5) * innerHeight;
        if (Math.abs(sx - px) > t || Math.abs(sy - py) > t) continue;
        const g = o.geometry; let bs = null; if (g && g.boundingBox === null) g.computeBoundingBox(); if (g && g.boundingBox) bs = [Math.round(g.boundingBox.max.x - g.boundingBox.min.x), Math.round(g.boundingBox.max.y - g.boundingBox.min.y), Math.round(g.boundingBox.max.z - g.boundingBox.min.z)];
        let chain = []; let n = o; for (let k = 0; k < 5 && n; k++) { chain.push(n.name || n.type); n = n.parent; }
        out.push({ inst: o.isInstancedMesh ? o.count : 0, chain: chain.join('<'), geo: g && g.type, size: bs, col: m.color ? '#' + m.color.getHexString() : 'none', map: !!m.map, mat: m.type, sx: Math.round(sx), sy: Math.round(sy) });
      } }); return out; };
  window.__ray = (px, py) => { const rc = new THREE.Raycaster(); const v = new THREE.Vector2((px / innerWidth) * 2 - 1, -(py / innerHeight) * 2 + 1); rc.setFromCamera(v, camera); const hits = rc.intersectObjects(scene.children, true).filter((h) => h.object.visible && (!h.object.material || h.object.material.visible !== false)); const out = []; for (const h of hits.slice(0, 4)) { const o = h.object; const m = Array.isArray(o.material) ? o.material[0] : o.material; let chain = []; let n = o; for (let k = 0; k < 5 && n; k++) { chain.push(n.name || n.type); n = n.parent; } out.push({ d: Math.round(h.distance), chain: chain.join('<'), geo: o.geometry && o.geometry.type, size: o.geometry && o.geometry.boundingBox ? [Math.round(o.geometry.boundingBox.max.x - o.geometry.boundingBox.min.x), Math.round(o.geometry.boundingBox.max.y - o.geometry.boundingBox.min.y), Math.round(o.geometry.boundingBox.max.z - o.geometry.boundingBox.min.z)] : null, col: m && m.color ? '#' + m.color.getHexString() : 'none', map: !!(m && m.map), mat: m && m.type, inst: o.isInstancedMesh ? o.count : 0, wp: [Math.round(h.point.x), Math.round(h.point.y), Math.round(h.point.z)] }); } return out; };
  window.__renderer = renderer; window.__scene = scene; window.__cam = camera;   /* diag: the live camera, so a capture can frame the car itself */ window.__race = { results: () => { if (player) { player.finished = player.fin = raceT || 61.5; } showResults(); }, camStep: (dt) => { updateCamera(dt); camera.updateMatrixWorld(); const v = new THREE.Vector3(player.x, player.y + 0.5, player.z).project(camera); return [v.x, v.y, camera.position.distanceTo(new THREE.Vector3(player.x, player.y, player.z))]; }, setCamMode: (m) => { camMode = m; }, get state() { return state; }, track: () => ({ n: NN, len: LEN, x: Array.from(px), z: Array.from(pz) }), get player() { return player; }, cars: () => cars, startGame, cycleCam, adv: (n, d) => { for (let k = 0; k < n; k++) advance(d || 1 / 30); }, setCam: (k) => { camMode = k; }, S, fx: () => ({ spark: sparkFx.p.length, dust: dustFx.p.length, smoke: smoke.p.length }), bumps: () => rivalBumps, dailyStart: (p) => dailyStartDaily(p), openChallenges: () => openChallenges(), daily: () => (window.DAILY ? DAILY.diag() : null), champStart: () => champStart(), champGhost: () => (GHOST ? GHOST.rec : null), ghostCar: () => ghostCar, refreshGhost: () => { ghostLoad(); }, ready: false };
  if (S.veh !== 'kart') ensureVeh(S.veh); /* car downloads in parallel with the environment */
  /* his interceptor is 914 KB: it is fetched when a race starts (ensurePolice), not while the game opens, so the splash and the menu never wait for it */
  busy(1, 'جاري تحميل البيئة…');
  let ok = false; for (let a = 0; a < 2 && !ok; a++) { try { applyEnv(await prepEnv(S.env)); ok = true; } catch (e) { console.error('env', e); window.__err = String(e); } }
  if (!ok) { busyErr('تعذّر تحميل البيئة'); S.env = 'forest'; try { applyEnv(await prepEnv('forest')); ok = true; } catch (e) { } }
  try { if (window.__bootMark) window.__bootMark(ok ? 'env' : 'env-failed'); } catch (e) {}
  if (ok) { try { buildTrack(); useVeh(); showMenuCar(); } catch (e) { console.error('build', e); window.__err = String(e); } window.__race.ready = true; try { if (window.__bootMark) window.__bootMark('ready'); } catch (e) {} } // a throw while building the world must not leave the loading screen spinning
  busy(-1); frame();
  /* the race's art is warmed once the menu is up, so pressing start almost never waits: it is never part of the opening path */
  { const warm = () => { try { raceArt(); } catch (e) { } }; if (window.requestIdleCallback) requestIdleCallback(warm, { timeout: 4000 }); else setTimeout(warm, 2500); }
  loadGLB('racing/models/decoration-tents.glb', 1).then((t) => { tentsModel = t; }).catch(() => { });
  if (Q.get('demo')) { startGame(); }
}
boot().catch((e) => { console.error(e); window.__err = String(e); });

/* ---------- bottom steering dial (Traffic-Racer style): drag the knob left/right, snaps to centre on release ---------- */
{
  const dial = $('#dial'), knob = $('#knob'), nb = $('#nitroBtn'); let id = null, x0 = 0; const MAXX = 62;
  let y0 = 0; const set = (e) => { const dx = clamp(e.clientX - x0, -MAXX, MAXX), dy = clamp(e.clientY - y0, -90, 12); touch.s = clamp(dx / 50, -1, 1); touch.n = dy < -26; knob.classList.toggle('n', touch.n); knob.style.transform = `translate(${dx}px,${dy}px)`; };
  dial.addEventListener('pointerdown', (e) => { if (id !== null) return; e.preventDefault(); id = e.pointerId; const r = dial.getBoundingClientRect(); x0 = r.left + r.width / 2; y0 = r.top + r.height / 2; try { dial.setPointerCapture(id); } catch (_) { } audioInit(); hintEl.classList.add('off'); set(e); });
  dial.addEventListener('pointermove', (e) => { if (e.pointerId === id) { e.preventDefault(); set(e); } });
  const end = (e) => { if (e.pointerId !== id) return; id = null; touch.s = 0; touch.n = false; knob.classList.remove('n'); knob.style.transition = 'transform .12s'; knob.style.transform = 'translate(0,0)'; setTimeout(() => { knob.style.transition = ''; }, 140); };
  dial.addEventListener('pointerup', end); dial.addEventListener('pointercancel', end); dial.addEventListener('lostpointercapture', end); dial.addEventListener('contextmenu', (e) => e.preventDefault());
  const non = (e) => { e.preventDefault(); touch.n = true; nb.classList.add('down'); try { nb.setPointerCapture(e.pointerId); } catch (_) { } audioInit(); };
  const noff = () => { touch.n = false; nb.classList.remove('down'); };
  nb.addEventListener('pointerdown', non); nb.addEventListener('pointerup', noff); nb.addEventListener('pointercancel', noff); nb.addEventListener('lostpointercapture', noff); nb.addEventListener('contextmenu', (e) => e.preventDefault());
}


/* ---------- commentary: original Egyptian-dialect lines, text bubbles, emoji, optional speech ---------- */
const CM = {
  go: [['يلا بينا، ربنا يستر على الأسفلت! 🚦', '🚦'], ['ابدأ يا زعيم، والكاوتش على ضمانتك 😎', '😎'], ['شد حيلك، النهاردة يوم الفصل! 🔥', '🔥']],
  pass: [['عدّيته زي ما يكون واقف! 😏', '😏'], ['سلّم لي على الدخان يا بطل 💨', '💨'], ['الله عليك! ده سواق بجد 👏', '👏'], ['فاتك القطر يا كابتن 🚆', '🚆'], ['ده بيسوق ولا بيتمشى؟ 😂', '😂']],
  passed: [['حصل خير، لسه الطريق طويل 😅', '😅'], ['اللي عدّاك ده مستعجل على الغدا 🍽️', '🍽️'], ['ولا يهمك، هترجع له بالنيترو 😤', '😤'], ['معلش، العربية كانت بتسخن بس 🙃', '🙃']],
  crash: [['يا ساتر! الحيطة ما عملتلكش حاجة 😱', '😱'], ['دي حيطة مش مرتبة يا أستاذ! 🧱', '🧱'], ['استر يا رب، الدهان ده على الأقساط 💸', '💸'], ['فرامل يا باشا، فرامل! 🛑', '🛑'], ['البوكس بتاعك اتبوس الحيطة 😬', '😬']],
  nitro: [['ثبّت يا كابتن، إحنا طايرين! 🚀', '🚀'], ['النيترو شغّال، سيبوا لي الطريق! ⚡', '⚡'], ['شدّ الحزام، الجو هيبقى حر! 🌶️', '🌶️']],
  last: [['إنت لسه صاحي ولا إيه؟ 😴', '😴'], ['السلحفاة بتسلّم عليك 🐢', '🐢'], ['ركّز يا بطل، لسه فيه ناس قدامك! 🤨', '🤨'], ['الأخير بيشوف المنظر أحسن ناس 🌄', '🌄']],
  win: [['مبروك يا بطل! الأول بجد 🏆', '🏆'], ['ده اللي اسمه سواق! ارفع الكاس 🥇', '🥇'], ['الجمهور واقف ليك! 🎉', '🎉']],
  podium: [['بطل برضه! على البوديوم 🥈', '🥈'], ['ما كانش وحش خالص، بكره الأول 👌', '👌']],
  lose: [['المرة الجاية بإذن الله 💪', '💪'], ['مش مهم الترتيب، المهم الشياكة 😎', '😎'], ['الأخلاق أهم من الكاس يا صاحبي 😂', '😂']],
  hit: [['ضربة معلم! صاروخ في الهدف 🎯', '🎯'], ['اللي قدامك اتشوي! 🔥', '🔥'], ['بوم! كده تمام 💥', '💥']],
  hurt: [['اتضربت! حد عايز يتخانق؟ 😤', '😤'], ['ده صاروخ ولا حسد؟! 🤕', '🤕'], ['لغم يا عم الحاج؟! 💣', '💣']],
  shield: [['الدرع شغّال، حد يجرّب! 🛡️', '🛡️']],
  lap: [['لفة جديدة، نفَس جديد 🔁', '🔁']]
};
/* no emoji anywhere: his tablet renders them as empty boxes */
const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu;
for (const k of Object.keys(CM)) CM[k] = CM[k].map(([t]) => [String(t).replace(EMOJI_RE, '').replace(/\s{2,}/g, ' ').trim(), '']);
let cmOn = localStorage.getItem('aq-cm') !== 'off', cmVoice = localStorage.getItem('aq-voice') === 'on', cmLast = -9, cmKind = {}, cmBest = 99, cmLastTimer = 0, cmPrevRank = 0, cmEl = null;
const nowS = () => performance.now() / 1000;
function speak(t) {
  try { const ss = window.speechSynthesis; if (!ss) return; ss.cancel(); const u = new SpeechSynthesisUtterance(t.replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\uFE0F]/gu, '')); const vs = ss.getVoices(); const v = vs.find((x) => /ar[-_]EG/i.test(x.lang)) || vs.find((x) => /^ar/i.test(x.lang)); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'ar-EG'; u.rate = 1.05; ss.speak(u); } catch (e) { }
}
function cm(kind, force) {
  if (window.COMMENT && !(kind === 'lose' && PUR.busted)) COMMENT.fire(kind);   /* the spoken line is its own layer with its own mute; a busted race is spoken once, as the bust line */
  if (!cmOn) return;
  if (state === 'race') return; /* his call: no tips or banners over the track while he is driving */ const t = nowS(); if (!force && (t - cmLast < 4 || t - (cmKind[kind] || -99) < 9)) return;
  const pool = CM[kind]; if (!pool) return; const [txt, em] = pool[Math.floor(Math.random() * pool.length)]; cmLast = t; cmKind[kind] = t;
  if (!cmEl) { cmEl = document.createElement('div'); cmEl.id = 'cmt'; document.body.appendChild(cmEl); }
  cmEl.innerHTML = ''; const b = document.createElement('div'); b.className = 'bub'; b.textContent = txt; cmEl.appendChild(b); cmEl.classList.remove('on'); void cmEl.offsetWidth; cmEl.classList.add('on'); hudStack();
  clearTimeout(cm._t); cm._t = setTimeout(() => {cmEl.classList.remove('on');hudStack();}, window.__cmHold || 3200);
  for (let i = 0; i < 4; i++) { const e = document.createElement('i'); e.className = 'emo'; e.textContent = em; e.style.left = (30 + Math.random() * 40) + '%'; e.style.animationDelay = (i * 0.12) + 's'; document.body.appendChild(e); setTimeout(() => e.remove(), 2200 + i * 120); }
  sfx(kind === 'pass' ? 'pass' : kind === 'crash' ? 'horn' : 'pop'); if (cmVoice) speak(txt);
}
function cmLoad() {   /* fetched in idle time after the first frame, so the open path is untouched */
  if (window.COMMENT) { COMMENT.init(S.env); return; }
  if (cmLoad._s) return;
  var b = (window.AR_BUILD || 'x');
  var sc = document.createElement('script');
  sc.src = 'racing/commentary.js?v=' + b;
  sc.async = true;
  sc.onload = function () { if (window.COMMENT) COMMENT.init(S.env); };
  document.head.appendChild(sc);
  cmLoad._s = 1;
}
function cmRank(rk, n) {
  if (state !== 'race') { cmPrevRank = rk; cmLastTimer = 0; return; }
  if (cmPrevRank && rk < cmPrevRank) cm('pass'); else if (cmPrevRank && rk > cmPrevRank) cm('passed');
  cmPrevRank = rk; if (rk === n) { cmLastTimer += 1 / 60; if (cmLastTimer > 8) { cm('last'); cmLastTimer = 0; } } else cmLastTimer = 0;
}
(function () { const ic = document.querySelector('.icons'); if (!ic) return;
  const ICONS = {
    bCm: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 10-2.6 5.9"/><path d="M20 5v6h-6"/><path d="M8.5 10.5h4l2.5 4h-7z"/></svg>',
    bVc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="10" rx="3"/><path d="M5.5 11a6.5 6.5 0 0013 0"/><path d="M12 17.5V21"/><path d="M9 21h6"/></svg>'
  };
  const mk = (id, lab, get, set) => { const b = document.createElement('button'); b.id = id; b.setAttribute('aria-label', lab); b.innerHTML = ICONS[id];
    const paint = () => { b.style.opacity = get() ? '1' : '.5'; b.setAttribute('aria-pressed', get() ? 'true' : 'false'); };
    b.onclick = () => { set(!get()); paint(); }; paint(); ic.appendChild(b); };
  mk('bCm', 'تغيير الكاميرا', () => cmOn, (v) => { cmOn = v; localStorage.setItem('aq-cm', v ? 'on' : 'off'); if (v) cm('go', 1); });
  const cmMuted = () => { try { return localStorage.getItem('ar-cmt') === 'off'; } catch (e) { return false; } };
  const cmBtn = document.createElement('button');
  cmBtn.id = 'bCmt'; cmBtn.setAttribute('aria-label', 'صوت المعلّق');
  const speechIcon = (on) => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-5 4v-4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/>' + (on ? '<path d="M7 9h10M7 13h7"/>' : '<path d="m4 3 16 18"/>') + '</svg>';
  const cmPaint = () => { const on = !cmMuted(); cmBtn.setAttribute('aria-pressed', on ? 'true' : 'false'); cmBtn.innerHTML = speechIcon(on); if (!on) cmBtn.firstElementChild.style.color = '#d2bb98'; };
  cmBtn.onclick = () => { const v = !cmMuted(); try { localStorage.setItem('ar-cmt', v ? 'off' : 'on'); } catch (e) { } if (window.COMMENT) COMMENT.setMuted(v); cmPaint(); };
  cmPaint(); ic.appendChild(cmBtn);
  mk('bVc', 'المدرّب الصوتي', () => cmVoice, (v) => { cmVoice = v; localStorage.setItem('aq-voice', v ? 'on' : 'off'); if (v) speak('يلا بينا يا بطل'); });
})();
window.__cm = cm;

/* ---------- music: real CC0 tracks by MintoDog (see racing/music/CREDITS.txt) ---------- */
let MU = null, CR = null;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
/* mix levels: the commentary is the top of the stack, the engine sits over the music, the crowd sits light under both */
const MUSIC_RACE = 0.34, MUSIC_MENU = 0.40;   /* was 0.5 / 0.6: the owner asked for the music a notch down */
const CROWD_RACE = 0.24, CROWD_DUCK = 0.45;   /* a light crowd bed, and it steps further back while a line plays */
const inRace = () => state === 'race' || state === 'cd' || state === 'finished';
function musicLevel() { return (inRace() ? MUSIC_RACE : MUSIC_MENU) * (SET.music / SET_DEF.music) * (window.COMMENT ? COMMENT.duck() : 1); }
function crowdLevel() { const d = window.COMMENT ? COMMENT.duck() : 1; return inRace() ? CROWD_RACE * (SET.sfx / SET_DEF.sfx) * (d < 1 ? CROWD_DUCK : 1) : 0; }
function musicInit() {
  if (MU) return; const a = new Audio(); a.loop = true; a.preload = 'auto'; a.volume = 0;
  const cr = new Audio(); cr.loop = true; cr.preload = 'none'; cr.volume = 0; CR = { a: cr };   /* the crowd bed is a race sound: its 194 KB is not fetched until a race starts */
  const RACE = ['racing/music/race6.ogg', 'racing/music/race1.mp3', 'racing/music/race2.mp3', 'racing/music/race3.mp3', 'racing/music/race4.mp3', 'racing/music/race5.mp3'];
  MU = { a, mode: null, ri: -1 };   // the first race starts on the new track, then it cycles through the rest
  setInterval(() => {
    const race = state === 'race' || state === 'cd' || state === 'finished'; const mode = race ? 'race' : 'menu';
    if (mode !== MU.mode) { MU.mode = mode; if (race) MU.ri = (MU.ri + 1) % RACE.length; a.src = race ? RACE[MU.ri] : 'racing/music/menu.mp3'; if (soundOn) a.play().catch(() => { }); }
    const cmTgt = musicLevel(); a.volume += (cmTgt - a.volume) * 0.5;   /* the commentator ducks the music under a line, then it fades back */
    if (soundOn && a.paused) a.play().catch(() => { }); else if (!soundOn && !a.paused) a.pause();
    const cv = crowdLevel(); if (cv > 0 && !cr.src) cr.src = 'racing/audio/crowd.ogg'; cr.volume += (cv - cr.volume) * 0.5;   /* the crowd bed rides under the music and steps back under a line */
    if (soundOn && cv > 0 && cr.paused) cr.play().catch(() => { }); else if ((!soundOn || cv === 0) && cr.volume < 0.005 && !cr.paused) cr.pause();
  }, 250);
}


/* ---------- items: boxes, rocket, mine, shield, turbo (CTR style) ---------- */
const itemBoxes = [], projectiles = [], mines = [], hazards = [];
let itemBtn = null;
function buildItemBoxes() {
  itemBoxes.length = 0;
  const qt = canvasTex(64, 64, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#ffe27a'); gr.addColorStop(1, '#ff7a1a'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 5; g.strokeRect(3, 3, w - 6, h - 6); g.fillStyle = '#5a1d00'; g.font = '900 46px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', w / 2, h / 2 + 3); });
  const geo = new THREE.BoxGeometry(1.5, 1.5, 1.5), mat = new THREE.MeshBasicMaterial({ map: qt, fog: true });
  for (const fr of [0.07, 0.27, 0.5, 0.71, 0.92]) for (const lat of [-4, 0, 4]) {
    const i = Math.floor(fr * NN); const x = px[i] + tz[i] * lat, z = pz[i] - tx[i] * lat;
    const m = new THREE.Mesh(geo, mat); m.position.set(x, py[i] + 1.4, z); trackGroup.add(m);
    const gs = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,210,90,.9)', 'rgba(255,140,30,.35)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); gs.scale.set(4, 4, 1); m.add(gs);
    itemBoxes.push({ m, x, z, y: py[i] + 1.4, t: 0 });
  }
}
const ITEM_ICON = {
  rocket: '<svg viewBox="0 0 48 48"><defs><linearGradient id="icRk" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#e6ecf6"/><stop offset="1" stop-color="#93a0b6"/></linearGradient><linearGradient id="icRf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3b0"/><stop offset=".45" stop-color="#ffb020"/><stop offset="1" stop-color="#ff3d06"/></linearGradient></defs><path d="M24 3.5c4.8 4.8 6.9 10.2 6.9 16.4v7.6H17.1v-7.6C17.1 13.7 19.2 8.3 24 3.5z" fill="url(#icRk)" stroke="#1d2530" stroke-width="2.2"/><path d="M24 3.5c2.6 2.6 4.4 5.6 5.4 9l-5.4 5-5.4-5c1-3.4 2.8-6.4 5.4-9z" fill="#e63228" stroke="#1d2530" stroke-width="1.8"/><circle cx="24" cy="22.4" r="3.3" fill="#2f6fd0" stroke="#1d2530" stroke-width="1.8"/><path d="M17.1 21.6 9.4 31.4l7.7-2.6zM30.9 21.6l7.7 9.8-7.7-2.6z" fill="#e63228" stroke="#1d2530" stroke-width="2" stroke-linejoin="round"/><path d="M17.1 27.5h13.8v6.2H17.1z" fill="#8e9bb0" stroke="#1d2530" stroke-width="1.8"/><path d="M19.6 34.4h8.8c-.4 4.6-2 7.8-4.4 10.1-2.4-2.3-4-5.5-4.4-10.1z" fill="url(#icRf)"/></svg>',
  mine: '<svg viewBox="0 0 48 48"><defs><radialGradient id="icMn" cx=".34" cy=".28" r=".85"><stop offset="0" stop-color="#6b7583"/><stop offset=".55" stop-color="#262d37"/><stop offset="1" stop-color="#0a0d11"/></radialGradient></defs><g stroke="#080a0d" stroke-width="3" stroke-linecap="round"><path d="M24 3.5v7M24 37.5v7M3.5 24h7M37.5 24h7M9.6 9.6l5 5M33.4 33.4l5 5M38.4 9.6l-5 5M14.6 33.4l-5 5"/></g><circle cx="24" cy="24" r="14" fill="url(#icMn)" stroke="#080a0d" stroke-width="2.6"/><circle cx="24" cy="24" r="6.6" fill="#e8342a" stroke="#080a0d" stroke-width="2.2"/><circle cx="24" cy="24" r="2.3" fill="#ffe27a"/><path d="M14.6 17.4a11 11 0 0 1 6.2-4.2" stroke="#a9bacd" stroke-width="2.6" fill="none" opacity=".9" stroke-linecap="round"/></svg>',
  shield: '<svg viewBox="0 0 48 48"><defs><linearGradient id="icSh" x1=".1" y1="0" x2=".7" y2="1"><stop offset="0" stop-color="#8fd0ff"/><stop offset=".45" stop-color="#2f74d8"/><stop offset="1" stop-color="#12377f"/></linearGradient></defs><path d="M24 3 41.5 9.2v13.6C41.5 34.4 34.3 42.2 24 45.5 13.7 42.2 6.5 34.4 6.5 22.8V9.2z" fill="url(#icSh)" stroke="#0a2a5e" stroke-width="2.6" stroke-linejoin="round"/><path d="M24 8.8 36.6 13v9.8c0 7.9-4.9 13.6-12.6 16.5-7.7-2.9-12.6-8.6-12.6-16.5V13z" fill="none" stroke="#e8f5ff" stroke-width="2.8" opacity=".95"/><path d="M24 15.5 28.6 24.6h-3.3v7.2h-2.6v-7.2h-3.3z" fill="#ffffff"/></svg>',
  turbo: '<svg viewBox="0 0 48 48"><defs><linearGradient id="icTb" x1=".1" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#eef3fa"/><stop offset=".5" stop-color="#93a0b4"/><stop offset="1" stop-color="#454f5e"/></linearGradient></defs><path d="M26.5 11.5h7.8v6h-7.8zM26.5 30.5h7.8v6h-7.8z" fill="#6f7b8c" stroke="#1a2028" stroke-width="2.2"/><path d="M30.5 15.5h7.6c3.2 0 5.4 2.2 5.4 5v7c0 2.8-2.2 5-5.4 5h-7.6z" fill="#c2531c" stroke="#1a2028" stroke-width="2.4" stroke-linejoin="round"/><circle cx="19" cy="24" r="13.5" fill="url(#icTb)" stroke="#1a2028" stroke-width="2.6"/><circle cx="19" cy="24" r="6.4" fill="#20262f"/><path d="M19 17.6a6.4 6.4 0 0 1 6 8.7" stroke="#ff9a24" stroke-width="2.8" fill="none" stroke-linecap="round"/><path d="M11 17.6a11 11 0 0 1 6-4.4" stroke="#ffffff" stroke-width="2.6" fill="none" opacity=".8" stroke-linecap="round"/></svg>',
  oil: '<svg viewBox="0 0 48 48"><defs><radialGradient id="icOl" cx=".38" cy=".3" r=".85"><stop offset="0" stop-color="#6b5599"/><stop offset=".5" stop-color="#1d1730"/><stop offset="1" stop-color="#06050a"/></radialGradient></defs><ellipse cx="24" cy="34.5" rx="18" ry="9" fill="url(#icOl)" stroke="#05040a" stroke-width="2.2"/><ellipse cx="24" cy="34.5" rx="10.5" ry="4.8" fill="none" stroke="#8b74c9" stroke-width="2" opacity=".7"/><path d="M24 3.5c5.8 8 8.6 12.4 8.6 16.2A8.6 8.6 0 0 1 15.4 19.7C15.4 15.9 18.2 11.5 24 3.5z" fill="#141120" stroke="#05040a" stroke-width="2.4"/><path d="M21 12.4c-1.7 2.8-2.6 4.9-2.6 6.9" stroke="#9a86d8" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".9"/></svg>',
  caltrops: '<svg viewBox="0 0 48 48"><defs><linearGradient id="icCa" x1=".1" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#f4f7fc"/><stop offset=".5" stop-color="#aab6c8"/><stop offset="1" stop-color="#596475"/></linearGradient></defs><g fill="url(#icCa)" stroke="#151a21" stroke-width="2.4" stroke-linejoin="round"><path d="M24 3.5 28.4 21.6 24 26.4 19.6 21.6z"/><path d="M24 44.5 19.6 26.4 24 21.6 28.4 26.4z"/><path d="M3.5 24 21.6 19.6 26.4 24 21.6 28.4z"/><path d="M44.5 24 26.4 28.4 21.6 24 26.4 19.6z"/></g><circle cx="24" cy="24" r="4.2" fill="#39424f" stroke="#151a21" stroke-width="2.2"/></svg>'
};
function resetItems() { for (const p of projectiles) scene.remove(p.m); for (const m of mines) scene.remove(m.m); for (const hz of hazards) scene.remove(hz.m); projectiles.length = 0; mines.length = 0; hazards.length = 0; for (const b of itemBoxes) { b.t = 0; b.m.visible = true; } for (const c of cars) { c.item = null; c.itemT = 0; c.stun = 0; c.shield = 0; c.spin = 0; c.oil = 0; c.punct = 0; } updItemBtn(); }
const ITEM_NAME = { rocket: 'صاروخ', mine: 'لغم', shield: 'درع', turbo: 'تيربو', oil: 'زيت', caltrops: 'مسامير' };
function updItemBtn() { if (!itemBtn) return; const it = player && player.item; itemBtn.innerHTML = it ? ITEM_ICON[it] : '';   /* the icon alone: he does not want the weapon named in words */ itemBtn.classList.toggle('has', !!it); itemBtn.style.display = it ? 'grid' : 'none'; itemBtn.setAttribute('aria-label', it ? ('السلاح: ' + (ITEM_NAME[it] || '')) : 'السلاح'); }
function giveItem(c) {
  if (c.item) return; const pool = ONLINE ? ['rocket', 'rocket', 'mine', 'shield', 'turbo'] : ['rocket', 'rocket', 'mine', 'shield', 'turbo', 'oil', 'caltrops'];
  c.item = pool[Math.floor(Math.random() * pool.length)]; c.itemT = 2.5 + Math.random() * 5; if (c.human) { sfx('pick'); updItemBtn(); }
}
/* the drop point is behind the car and below the camera, so the weapon cannot confirm itself in the world: the button flashes where his thumb is, then the cue fades */
function dropCue(it) {
  const hud = document.getElementById('hud'); if (!hud) return;
  let el = document.getElementById('dropCue');
  if (!el) { el = document.createElement('div'); el.id = 'dropCue'; hud.appendChild(el); }
  el.innerHTML = ITEM_ICON[it] || ''; el.className = ''; void el.offsetWidth; el.className = 'on';
  clearTimeout(dropCue._t); dropCue._t = setTimeout(() => { el.className = ''; }, 1150);
}
/* Use one layout for status text, including the oil/spike hit pill. The minimap above
   pursuit shows track and vehicle positions; it is not a wanted or pursuit meter. */
const HUD_SLOT = ['#netWarn', '#msg', '#hitTxt', '#hitb', '#cmt'];
const noticeQueue=[], noticeDropped={flavour:0};
let currentNotice=null;
const noticeSeen = [];
function hudNotice(el,cls,duration,priority=4,text=null,border=null){
  const item={el,cls,remaining:duration,priority,text:text ?? (el.id==='hitTxt'?el.firstElementChild.textContent:el.textContent),border, timer:0};
  if(priority<3 && [currentNotice,...noticeQueue].some(n=>n && n.priority===priority && n.text===item.text)) return;
  if(priority>=3){
    const idx=noticeQueue.findIndex(n=>n.el===el&&n.priority>=3);
    if(idx>=0){noticeQueue.splice(idx,1);noticeDropped.flavour++;}
    if(noticeQueue.length>=8){noticeDropped.flavour++;return;}
  }
  noticeQueue.push(item);hudPump();
}
function hudPauseNotice(){
  if(!currentNotice)return;
  clearTimeout(currentNotice.timer);currentNotice.remaining=Math.max(1,currentNotice.until-performance.now());
  currentNotice.el.classList.remove('on'); noticeQueue.unshift(currentNotice);currentNotice=null;
}
function hudPump(){
  if(!document.querySelector('#hud.on'))return;
  if(netWarnEl.classList.contains('on')){hudPauseNotice();return;}
  noticeQueue.sort((a,b)=>a.priority-b.priority);
  if(currentNotice && noticeQueue[0]?.priority<currentNotice.priority)hudPauseNotice();
  if(currentNotice||!noticeQueue.length)return;
  noticeQueue.sort((a,b)=>a.priority-b.priority);
  const n=currentNotice=noticeQueue.shift();
  if(n.el.id==='hitTxt'){n.el.firstElementChild.textContent=n.text;n.el.firstElementChild.style.borderColor=n.border;}
  else n.el.textContent=n.text;
  n.el.className=n.cls;
  if (window.__hudCheck) {noticeSeen.push({id:n.el.id,text:n.text});if(noticeSeen.length>30)noticeSeen.shift();}
  n.until=performance.now()+n.remaining;
  n.timer=setTimeout(()=>{n.el.classList.remove('on');currentNotice=null;hudPump();},n.remaining);
}
function hudClearNotices(){
  if(currentNotice){clearTimeout(currentNotice.timer);currentNotice.el.classList.remove('on');currentNotice=null;}
  noticeQueue.length=0;netWarnEl.classList.remove('on');
}
const HUD_FIXED = ['#hud .top .stat', '.speed', '#champHud', '#hud .icons button', '#mmWrap', '#pur'];
const hudRect = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r : null; };
const hudRects = (qs) => [...document.querySelectorAll(qs.join(','))].map(hudRect).filter(Boolean);
const hudOverlap = (a,b,g=0) => a.left < b.right+g && b.left < a.right+g && a.top < b.bottom+g && b.top < a.bottom+g;
function hudRoad() {
  const narrow = innerWidth < 600;
  return {left:0,right:innerWidth,top:Math.round(Math.min(narrow?150:190,innerHeight*.29)),bottom:innerHeight};
}
function hudStack() {
  if (!document.getElementById('hud').classList.contains('on')) return;
  const stat = hudRects(['#hud .top .stat']);
  const icons = document.querySelector('#hud .icons'), map = document.getElementById('mmWrap'), pur = document.getElementById('pur');
  const barBottom = Math.max(0,...stat.map(r=>r.bottom));
  icons.style.top = Math.ceil(barBottom+4)+'px';
  map.style.top = Math.ceil(barBottom+4)+'px';
  // The painted route and dots are inset within the map canvas. Give the chase panel its own row.
  if (pur && pur.classList.contains('on')) pur.style.top = Math.ceil(map.getBoundingClientRect().bottom+4)+'px';
  const champ=document.querySelector('#champHud.on'), road=hudRoad(), width=innerWidth;
  if(champ) {
    const fixed=hudRects(HUD_FIXED.filter(q=>q!=='#champHud'));
    champ.style.left='auto';champ.style.right='8px';champ.style.top=(barBottom+4)+'px';
    const w=champ.offsetWidth,h=champ.offsetHeight;
    let pos=null;
    const ys=[...new Set([...stat.map(r=>Math.ceil(r.bottom+5)),Math.ceil(barBottom+5),...fixed.map(r=>Math.ceil(r.bottom+4))])].sort((a,b)=>a-b);
    for(const y of ys){
      if(y+h>road.top) break;
      const xs=[width-8-w,...fixed.map(r=>Math.floor(r.left-5-w)),...fixed.map(r=>Math.ceil(r.right+5)),8].sort((a,b)=>b-a);
      for(const x of xs){
        if(x<8||x+w>width-8) continue;
        const rr={left:x,right:x+w,top:y,bottom:y+h};
        if(fixed.some(r=>hudOverlap(rr,r,3))) continue;
        pos=rr;break;
      }
      if(pos) break;
    }
    if(pos){champ.style.right=(width-pos.right)+'px';champ.style.top=pos.top+'px';}
    champ.style.visibility=pos?'':'hidden';
  }
  hudPump();
}

addEventListener('resize', () => requestAnimationFrame(hudStack));
addEventListener('orientationchange', () => requestAnimationFrame(hudStack));
if(document.fonts) document.fonts.ready.then(hudStack);
/* Opt-in QA: show all notice types together, then inspect the same layout production uses. */
if (['localhost','127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('hudqa')) window.__hudCheck = (seed=false) => {
  if(seed==='clear') {hudClearNotices();netWarnEl.classList.remove('on');hudPump();}
  if (seed==='queue') {
    hudClearNotices();netWarnEl.classList.add('on');
    flashMsg('الشرطة دخلت السباق',1); hitFx('caltrops'); hitBanner('انزلاق 2.4 ث  +21','ok');
    const p=purHud();p.el.dataset.qaVisible='1';p.el.classList.add('on');p.bar.classList.add('on');
    if(!document.querySelector('#champHud.on')&&window.CHAMP) CHAMP.hud({t:40.92,gap:-7.5});
    hudStack();
  }
  if(seed==='resume'){netWarnEl.classList.remove('on');hudPump();}
  const items=[...document.querySelectorAll([...HUD_FIXED,...HUD_SLOT].join(','))].filter(e=>getComputedStyle(e).visibility!=='hidden' && Number(getComputedStyle(e).opacity)>0).map(e=>({q:e.id||(e.matches('.speed')?'speed':e.className+': '+(e.querySelector('small')?.textContent||'')),r:hudRect(e)?.toJSON()})).filter(o=>o.r);
  const collisions=[];
  items.forEach((a,i)=>items.slice(i+1).forEach(b=>{if(hudOverlap(a.r,b.r))collisions.push([a.q,b.q]);}));
  const shown=new Set(items.map(o=>'#'+o.q));
  return {recent:noticeSeen.slice(), visible:netWarnEl.classList.contains('on')?'netWarn':currentNotice?.el.id, queued:noticeQueue.map(n=>({id:n.el.id,p:n.priority,text:n.text})), dropped:{...noticeDropped},items, collisions, totalPairs:items.length*(items.length-1)/2, missing:[...HUD_SLOT,'#champHud','#pur','#mmWrap','#speed'].filter(q=>!shown.has(q)), inDrivingBand:items.filter(o=>HUD_SLOT.includes('#'+o.q)&&hudOverlap(o.r,hudRoad())).map(o=>o.q)};
};
function hitBanner(t,cls) {let b=$('#hitb');if(!b){b=document.createElement('div');b.id='hitb';document.getElementById('hud').appendChild(b);}hudNotice(b,cls+' on',2600,cls==='bad'?2:3,t);}
/* ---------- hit feedback on his own car: a quick tint, plus one line of his own words where he wants words; both clear themselves ---------- */
const HIT_FX = { /* [his words where he wants words, and the colour the flash takes] */
  rocket: { c: '226,46,40' },                        /* red, no line: the existing banner is the rocket's message */
  oil: { t: 'اتزحلقت في الزيت', c: '166,112,14' },   /* dark amber */
  caltrops: { t: 'لبست المسامير', c: '126,138,152' } /* steel grey */
};
const HIT_FX_CSS = '#hitTint{position:absolute;inset:0;pointer-events:none;z-index:4;opacity:0}'
  + '#hitTint.on{animation:hitTintGo .62s ease-out both}'
  + '@keyframes hitTintGo{0%{opacity:0}12%{opacity:1}30%{opacity:1}100%{opacity:0}}'
  /* centred, below the speed pill (sat+104/124, about 52px tall) and well above the controls at the bottom */
  + '#hitTxt{position:absolute;left:0;right:0;top:max(calc(var(--sat,0px) + 200px),calc(var(--sat,0px) + 24vh));z-index:5;text-align:center;pointer-events:none;opacity:0;transition:opacity .28s ease-out}'
  + '#hitTxt b{display:inline-block;font:900 clamp(19px,4.4vmin,32px)/1.35 "Tajawal","Cairo",Tahoma,Arial,sans-serif;color:#fff;padding:.3em .9em;border-radius:999px;background:rgba(10,5,20,.76);border:2px solid #fff;box-shadow:0 6px 22px #000a;text-shadow:0 2px 6px #000;white-space:nowrap}'
  + '#hitTxt.on{animation:hitTxtGo 1.5s ease-out both}'
  + '@keyframes hitTxtGo{0%{opacity:0;transform:translateY(-9px)}8%{opacity:1;transform:none}78%{opacity:1;transform:none}100%{opacity:0;transform:none}}';
let hitTintEl = null, hitTxtEl = null, hitTxtB = null;
function hitFx(kind) {
  if (window.COMMENT) COMMENT.fire('hit-' + kind);   /* spoken reaction to what just landed */
  const d = HIT_FX[kind]; if (!d || !player) return;
  const hud = document.getElementById('hud'); if (!hud) return;
  if (!hitTintEl) {
    const st = document.createElement('style'); st.id = 'hitFxCss'; st.textContent = HIT_FX_CSS; document.head.appendChild(st);
    hitTintEl = document.createElement('div'); hitTintEl.id = 'hitTint'; hud.appendChild(hitTintEl);
    hitTxtEl = document.createElement('div'); hitTxtEl.id = 'hitTxt'; hitTxtB = document.createElement('b'); hitTxtEl.appendChild(hitTxtB); hud.appendChild(hitTxtEl);
  }
  hitTintEl.style.background = 'radial-gradient(ellipse at 50% 55%,rgba(' + d.c + ',.14) 0%,rgba(' + d.c + ',.32) 100%)';
  hitTintEl.classList.remove('on'); void hitTintEl.offsetWidth; hitTintEl.classList.add('on');
  /* a second hit replaces the line and restarts both clocks, never stacks */
  if (d.t) {
    hudNotice(hitTxtEl,'on',1600,2,d.t,'rgba(' + d.c + ',1)');
  }
}
window.__hitFx = hitFx;
const nm = (c) => (c.human ? 'أنت' : c.name || 'منافس');
/* a rammed cruiser goes over: the same tumble a rocket gives it, with a roll on top, and it is
   back on his tail a couple of seconds later instead of lying there or vanishing */
function copWreck(c, power) {
  if (c.wreckT > 0) return;
  const k = clamp((power - 24) / 30, 0, 1);
  c.stun = 1.5 + 0.7 * k; c.spin = 0; c.fly = { y: 0, vy: 7 + 7 * k, t: 0 };
  c.flip = { t: 0, dur: 1.05 + 0.45 * k, roll: (c.side || 1) * (0.9 + 0.5 * k) };
  c.wreckT = 2.1 + 0.5 * k;
  for (let j = 0; j < 40; j++) sparkFx.emit(c.x, c.y + 0.8, c.z, (Math.random() - 0.5) * 16, 2 + Math.random() * 8, (Math.random() - 0.5) * 16, 0.4 + Math.random() * 0.3, 2.6, 0.5, 1, 0.92, 0.72, 1, 0.92);
  for (let j = 0; j < 18; j++) glow.emit(c.x, c.y + 0.9, c.z, (Math.random() - 0.5) * 12, 1 + Math.random() * 5, (Math.random() - 0.5) * 12, 0.5, 0.5, 0.12, 1, 0.72, 0.28, 1, 0.94);
  sfx('boom'); fx.shake = Math.max(fx.shake, 0.95); fx.flash = Math.max(fx.flash, 0.5); cm('crash');
  hitBanner('قلبت عربية الشرطة', 'ok');
}
function stunCar(c, by, src) {
  if (by && (by.human || c.human)) { if (c.shield > 0) hitBanner(c.human ? `🛡️ درعك صدّ ضربة ${nm(by)}` : `🛡️ ${nm(c)} صدّ ضربتك`, 'sh'); else if (by.human) hitBanner(`🎯 أصبت ${nm(c)}`, 'ok'); else hitBanner(`${nm(by)} ضربك`, 'bad'); }
  if (c.shield > 0) { c.shield = 0; if (c.human) { cm('shield'); if (window.COMMENT) COMMENT.fire('hit-shield'); } return; }
  c.stun = 1.6; c.spin = 1.3; c.fly = { y: 0, vy: 17, t: 0 }; for (let j = 0; j < 70; j++) glow.emit(c.x, c.y + 0.8, c.z, (Math.random() - 0.5) * 26, Math.random() * 16, (Math.random() - 0.5) * 26, 0.7 + Math.random() * 0.7, 2.4, 0.3, 1, 0.5 + Math.random() * 0.3, 0.1, 1, 0.94); for (let j = 0; j < 30; j++) glow.emit(c.x, c.y + 1, c.z, (Math.random() - 0.5) * 10, 3 + Math.random() * 8, (Math.random() - 0.5) * 10, 1.2, 3, 5, 0.35, 0.33, 0.3, 0.7, 0.97); if (by && by.human || c.human) fx.flash = Math.max(fx.flash, 0.7);
  if (Math.hypot(c.x - player.x, c.z - player.z) < 60) sfx('boom'); if (c.human) { c.clean = false; fx.shake = Math.max(fx.shake, 1); cm('hurt', 1); } else if (by && by.human) { cm('hit', 1); if (!c.human) wantedUp(WANTED.upTakedown, 'takedown'); }
}
let _mid = 0; const netEv = (m) => { const o = window.__online && window.__online(); if (ONLINE && o) o.sendEvent(m); };
function useItem(c, ev) {
  if (!ev && (!c.item || state !== 'race')) return; const it = ev ? ev.it : c.item; if (!ev) { c.item = null; if (c.human) updItemBtn(); }
  if (it === 'shield') { c.shield = 7; if (c.human && window.COMMENT) COMMENT.fire('warn-shield'); }
  else if (it === 'turbo') { c.padBoost = 2.2; if (c.human) { fx.flash = 0.5; sfx('nitro'); } }
  else if (it === 'oil' || it === 'caltrops') {
    const isOil = it === 'oil', rr = isOil ? 3.3 : 2.7;
    const x = ev ? ev.x : c.x - Math.sin(c.h) * 3.6, z = ev ? ev.z : c.z - Math.cos(c.h) * 3.6;
    const grp = new THREE.Group(); let shim = null;
    if (isOil) {
      // the slick is drawn a third wider than the patch it punishes: at the far camera the small one collapsed to a hairline
      const vr = rr * 1.33;
      const slick = new THREE.Mesh(new THREE.CircleGeometry(vr, 32), new THREE.MeshBasicMaterial({ color: 0x07060c, transparent: true, opacity: 0.97, depthWrite: false }));
      slick.rotation.x = -Math.PI / 2; grp.add(slick);
      // wet film: opaque spectral bands, so the slick throws a rainbow like real oil instead of one flat violet shape
      const bands = [0x8a4bff, 0x2f6bff, 0x1fc9c0, 0x8fd63a, 0xffd23a, 0xff5aa8];
      for (let b = 0; b < bands.length; b++) {
        const r0 = vr * (0.05 + b * 0.15), r1 = r0 + vr * 0.19;
        const film = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 34), new THREE.MeshBasicMaterial({ color: bands[b], transparent: true, opacity: 0.9, depthWrite: false }));
        film.rotation.x = -Math.PI / 2; film.position.y = 0.012 + b * 0.0015; grp.add(film);
      }
      const gleam = new THREE.Mesh(new THREE.RingGeometry(vr * 0.50, vr * 0.90, 34), new THREE.MeshBasicMaterial({ color: 0xc9b2ff, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false }));
      // a second sheen disc, offset under the core, so the middle of the slick carries colour instead of staying black
      const sheen = new THREE.Mesh(new THREE.CircleGeometry(vr * 0.62, 26), new THREE.MeshBasicMaterial({ color: 0xfff3c8, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false }));
      sheen.rotation.x = -Math.PI / 2; sheen.position.set(vr * 0.18, 0.020, vr * 0.22); grp.add(sheen);
      gleam.rotation.x = -Math.PI / 2; gleam.position.y = 0.024; grp.add(gleam);
      const edge = new THREE.Mesh(new THREE.RingGeometry(vr * 0.86, vr, 34), new THREE.MeshBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }));
      edge.rotation.x = -Math.PI / 2; edge.position.y = 0.028; grp.add(edge);
      // a bright halo just outside the rim: at the far camera the bands collapse, so the slick needs one shape that still reads at 50 m
      const halo = new THREE.Mesh(new THREE.RingGeometry(vr, vr * 1.14, 34), new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.rotation.x = -Math.PI / 2; halo.position.y = 0.010; grp.add(halo);
      // a flat disc squashes to a ten-pixel sliver at race distance, so the slick also throws a low camera-facing shimmer
      shim = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(196,128,255,1)', 'rgba(96,40,190,.6)'), blending: THREE.AdditiveBlending, transparent: true, opacity: 0.8, depthWrite: false, fog: false }));
      shim.scale.set(vr * 1.9, vr * 1.3, 1); shim.position.y = 0.9; grp.add(shim);
    } else {
      // a dark contact shadow under the spikes so the caltrops sit on the road and read as a shape at distance
      const shade = new THREE.Mesh(new THREE.CircleGeometry(rr * 1.05, 26), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));
      shade.rotation.x = -Math.PI / 2; shade.position.y = 0.008; grp.add(shade);
      const mat = new THREE.MeshStandardMaterial({ color: 0xf4f8ff, metalness: 0.85, roughness: 0.16, emissive: 0x6a7ea8, emissiveIntensity: 0.8 });
      for (let k = 0; k < 12; k++) {
        const sp = new THREE.Group(); const a = k / 12 * Math.PI * 2, rad = k === 0 ? 0 : rr * (0.3 + Math.random() * 0.6);
        for (const ax of [0, 1, 2]) { const spike = new THREE.Mesh(new THREE.ConeGeometry(0.19, 1.15, 5), mat); spike.position.y = 0.55; spike.rotation.set(ax === 0 ? 0 : (ax === 1 ? Math.PI / 2 : 0), 0, ax === 2 ? Math.PI / 2 : 0); sp.add(spike); }
        sp.position.set(Math.cos(a) * rad, 0, Math.sin(a) * rad); grp.add(sp);
      }
    }
    // the asphalt ribbon sits above the car's own y, so a slick placed on the car was drawn under the road
    grp.position.set(x, c.y + 0.40, z); scene.add(grp);
    hazards.push({ type: it, m: grp, x, z, r: rr, owner: c, t: 0, life: isOil ? 16 : 22, shim });
    if (c.human) { sfx(isOil ? 'pass' : 'pop'); dropCue(it); }
  }
  else if (it === 'mine') {
    const m = new THREE.Group(); const b = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 10), new THREE.MeshStandardMaterial({ color: 0x1a1a1e, roughness: 0.5, metalness: 0.6 })); m.add(b);
    for (let k = 0; k < 8; k++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.35, 6), b.material); const a = k / 8 * Math.PI * 2; sp.position.set(Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55); sp.rotation.z = -Math.cos(a) * 1.57; sp.rotation.x = Math.sin(a) * 1.57; m.add(sp); }
    const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,50,30,1)', 'rgba(255,30,20,.5)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); gl.scale.set(1.6, 1.6, 1); gl.position.y = 0.75; m.add(gl);
    const x = ev ? ev.x : c.x - Math.sin(c.h) * 3.4, z = ev ? ev.z : c.z - Math.cos(c.h) * 3.4; const id = ev ? ev.id : (c.pid || 'l') + '-' + (++_mid); m.position.set(x, c.y + 0.6, z); scene.add(m); mines.push({ m, gl, x, z, owner: c, t: 0, arm: 0.8, id }); if (ONLINE && !ev) netEv({ e: 'mine', x: +x.toFixed(2), z: +z.toFixed(2), id });
  } else if (it === 'rocket') {
    let tg = null, bd = 1e9;
    if (ev) tg = cars.find((o) => o.pid === ev.tg) || null;
    else {
      /* a cruiser hunting him from behind takes the lock over a car further up the road: that is the
         shot he takes when he fires at the police, and before this the cone ahead always won it.
         Who counts comes from the pursuit itself - behind him on the road, still in the chase, not
         already wrecked - never from a number invented here. */
      for (const o of PUR.cops) {
        if (o.finished || o.left || o.dnf || o.wreckT > 0) continue;
        const back = (o.prog - c.prog) * SP;          /* negative: behind him on the road */
        if (back > -2 || back < -PUR_LOCK) continue;
        if (-back < bd) { bd = -back; tg = o; }
      }
    }
    if (!tg) for (const o of weaponCars()) {   /* the cruisers are targets too: same cone, same lock */
      // lock the nearest car physically ahead in the firing cone; lap accounting is not used
      if (o === c || o.finished || o.left) continue;
      const dx = o.x - c.x, dz = o.z - c.z, d = Math.hypot(dx, dz);
      if (d < 1 || d > 900) continue;
      const ahead = (Math.sin(c.h) * dx + Math.cos(c.h) * dz) / d;
      if (ahead < 0.25) continue;
      if (d < bd) { bd = d; tg = o; }
    }
    if (!tg) for (const o of weaponCars()) {
      // nothing ahead: the rocket turns round and takes the nearest car behind - the cruisers included, which is the case he fires in
      if (o === c || o.finished || o.left) continue;
      const dx = o.x - c.x, dz = o.z - c.z, d = Math.hypot(dx, dz);
      if (d < 1 || d > 900) continue;
      const behind = -(Math.sin(c.h) * dx + Math.cos(c.h) * dz) / d;
      if (behind < 0.25) continue;
      if (d < bd) { bd = d; tg = o; }
    }
    const g = new THREE.Group(); const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.2, 10), new THREE.MeshStandardMaterial({ color: 0xe8e8ee, metalness: 0.5, roughness: 0.3 })); body.rotation.x = Math.PI / 2; g.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.45, 10), new THREE.MeshStandardMaterial({ color: 0xe02020 })); nose.rotation.x = Math.PI / 2; nose.position.z = 0.8; g.add(nose);
    const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,200,80,1)', 'rgba(255,100,20,.6)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); fl.scale.set(3.2, 3.2, 1); fl.position.z = -1.0; g.add(fl);
    g.scale.setScalar(2.4); const hh = ev ? ev.h : (tg ? Math.atan2(tg.x - c.x, tg.z - c.z) : c.h), spd = ev ? ev.sp : Math.max(c.speed, 40) + 26; g.position.set(c.x + Math.sin(hh) * 3, c.y + 1.1, c.z + Math.cos(hh) * 3); g.rotation.y = hh; scene.add(g); projectiles.push({ m: g, tg, owner: c, t: 0, h: hh, sp: spd }); sfx('rocket'); if (ONLINE && !ev) netEv({ e: 'rkt', h: +hh.toFixed(3), sp: +spd.toFixed(1), tg: tg ? tg.pid : null });
  }
}
/* weapons test the cruisers exactly as they test a rival: they live in PUR.cops, a separate
   list, so before this every weapon loop simply never saw them. One list, same tests, same stun. */
function weaponCars() { const out = cars.slice(); for (const c of PUR.cops) out.push(c); return out; }
function itemsUpdate(dt) {
  for (const b of itemBoxes) { b.m.rotation.y += dt * 2.2; b.m.rotation.x += dt * 1.1; b.m.position.y = b.y + Math.sin(tAll * 3 + b.x) * 0.15; if (b.t > 0) { b.t -= dt; if (b.t <= 0) b.m.visible = true; } else for (const c of cars) if (!c.finished && (!ONLINE || c.human) && Math.hypot(c.x - b.x, c.z - b.z) < 2.3) { b.t = 6; b.m.visible = false; giveItem(c); if (c.human) statAdd('boxes'); if (ONLINE) netEv({ e: 'box', i: itemBoxes.indexOf(b) }); break; } }
  for (const c of weaponCars()) {
    if (!c.human && c.item && !c.finished) { c.itemT -= dt * (CUPRUN ? 1 : (DIF().items || 1)); if (c.itemT <= 0) useItem(c); }
    if (c.shield > 0) c.shield -= dt; if (c.spin > 0) { c.spin -= dt; c.tilt.rotation.y = c.spin * 9; } else c.tilt.rotation.y = 0;
    if (!c.shieldSp) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(120,200,255,.8)', 'rgba(60,140,255,.35)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); s.scale.set(5.2, 5.2, 1); s.position.y = 0.9; c.root.add(s); c.shieldSp = s; }
    c.shieldSp.visible = c.shield > 0;
  }
  for (let k = projectiles.length - 1; k >= 0; k--) {
    const p = projectiles[k]; p.t += dt; const g = p.m; let done = p.t > 20;
    // homing: keep the lock, retarget if the target is gone, never expire short of a car ahead
    if (p.tg && (p.tg.finished || p.tg.dnf)) p.tg = null;
    if (!p.tg) {
      let bd = 1e9;
      for (const o of weaponCars()) {
        if (o === p.owner || o.finished || o.left || o.dnf) continue;
        const dd = Math.hypot(o.x - g.position.x, o.z - g.position.z);
        if (dd < bd && dd < 900) { bd = dd; p.tg = o; }
      }
      if (!p.tg) done = true;
    }
    if (p.tg) {
      p.sp = Math.max(p.sp, (p.tg.speed || 0) + 30);
      const dx = p.tg.x - g.position.x, dz = p.tg.z - g.position.z, d = Math.hypot(dx, dz) || 1;
      const th = Math.atan2(dx, dz);
      p.h += clamp(((th - p.h + Math.PI * 3) % (Math.PI * 2)) - Math.PI, -9 * dt, 9 * dt);
    }
    g.position.x += Math.sin(p.h) * p.sp * dt; g.position.z += Math.cos(p.h) * p.sp * dt; g.rotation.y = p.h; glow.emit(g.position.x, g.position.y, g.position.z, 0, 0.5, 0, 0.35, 1.8, 0.4, 1, 0.7, 0.2, 1, 0.94); glow.emit(g.position.x, g.position.y, g.position.z, 0, 0.8, 0, 1.1, 1.2, 3.2, 0.75, 0.75, 0.72, 0.75, 0.97);
    /* the rocket lands on whatever it actually reaches, not only on the car it locked: a cruiser in its path
       takes it like any other car. Police cars are cars - that is the rule he gave. */
    if (!done && (!ONLINE || p.owner.human)) {
      let hitc = null, hd = 3;
      for (const o of weaponCars()) {
        if (o === p.owner || o.finished || o.left || o.dnf) continue;
        const dd = Math.hypot(o.x - g.position.x, o.z - g.position.z);
        if (dd < hd) { hd = dd; hitc = o; }
      }
      if (hitc) { const sh = hitc.shield > 0; /* a cruiser is a police car, and the wanted level is police attention: taking one out with a rocket
         pays the same single star the trap path already pays. A rival goes through stunCar, which pays
         that same star itself - so each takedown is counted once, whichever weapon did it. */
      if (hitc.copId !== undefined && !sh) { copWreck(hitc, 40); if (p.owner && p.owner.human) wantedUp(WANTED.upTakedown, 'rocket'); } else stunCar(hitc, p.owner); if (hitc.human && !sh) hitFx('rocket'); if (ONLINE && hitc.pid) netEv({ e: 'hit', to: hitc.pid }); done = true; }
    }
    if (done) { scene.remove(g); projectiles.splice(k, 1); }
  }
  for (let k = hazards.length - 1; k >= 0; k--) {
    const hz = hazards[k]; hz.t += dt;
    if (hz.shim) { const rem = hz.life - hz.t; hz.shim.material.opacity = 0.8 * Math.min(1, Math.max(0, rem / 2.5)); }
    if (hz.t > hz.life) { scene.remove(hz.m); hazards.splice(k, 1); continue; }
    for (const c of weaponCars()) {
      if (c.finished || c.left || c.dnf) continue;
      if (ONLINE && !c.human) continue;
      if (Math.hypot(c.x - hz.x, c.z - hz.z) > hz.r) continue;
      if (hz.type === 'oil') { if (!(c.oil > 0)) { c.oil = c.copId !== undefined ? 2.6 : 1.7; if (c.human) { fx.shake = Math.max(fx.shake, 0.35); sfx('pass'); hitFx('oil'); } else if (hz.owner && hz.owner.human) wantedUp(WANTED.upTakedown, 'oil'); } }
      else if (!(c.punct > 0)) { c.punct = c.copId !== undefined ? 4.5 : 2.6; if (!c.human && hz.owner && hz.owner.human) wantedUp(WANTED.upTakedown, 'spikes'); for (let j = 0; j < 12; j++) sparkFx.emit(c.x, c.y + 0.35, c.z, (Math.random() - 0.5) * 11, 2 + Math.random() * 6, (Math.random() - 0.5) * 11, 0.45, 1.5, 0.35, 1, 0.86, 0.3, 1, 0.95); if (c.human) { fx.shake = Math.max(fx.shake, 0.7); sfx('boom'); hitFx('caltrops'); } }
    }
  }
  for (let k = mines.length - 1; k >= 0; k--) {
    const m = mines[k]; m.t += dt; m.gl.material.opacity = 0.5 + 0.5 * Math.sin(tAll * 8); let hitc = null;
    for (const c of weaponCars()) if (!c.finished && (!ONLINE || c.human) && (c !== m.owner || m.t > m.arm) && Math.hypot(c.x - m.x, c.z - m.z) < 2.4) { hitc = c; break; }
    if (hitc) { stunCar(hitc, m.owner); if (ONLINE) netEv({ e: 'mineX', id: m.id, by: m.owner.pid, to: hitc.pid }); scene.remove(m.m); mines.splice(k, 1); }
  }
}
(function () {
  const b = document.createElement('button'); b.id = 'itemBtn'; b.style.display = 'none'; b.setAttribute('aria-label', 'السلاح'); document.getElementById('hud').appendChild(b); itemBtn = b;
  const fire = (e) => { e.preventDefault(); e.stopPropagation(); if (player) useItem(player); };
  b.addEventListener('pointerdown', fire); b.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
  if (window.__race) window.__race.giveItem = (it) => { player.item = it; updItemBtn(); };
  window.__items = { give: (it) => { player.item = it; updItemBtn(); }, use: () => useItem(player), boxes: itemBoxes, mines, projectiles, hazards };
})();



/* ---------- store: his art, three tabs, coins and gems only (no real money) ---------- */
function stCoins() { return +(localStorage.getItem('ar-coins') || 0); }
function balTouch() { try { localStorage.setItem('ar-bal-t', String(Date.now())); } catch (e) { } }
function stCoinsSet(v) { localStorage.setItem('ar-coins', String(v)); balTouch(); const cv = $('#coinV'); if (cv) cv.textContent = v.toLocaleString('en-US'); const gg = $('#garCoins'); if (gg) gg.textContent = v.toLocaleString('en-US'); }
const RACE_GEMS = { win: 2, podium: 1, finish: 1, dnf: 0 }; /* economy: win / 2nd-3rd / other finish / did not finish */
function gemsGet() { return +(localStorage.getItem('ar-gems') || 0); }
function walletCommit(obj) { // cache only: coins and gems are the server's, this mirrors the rest
  try { localStorage.setItem('ar-wallet', JSON.stringify(Object.assign({ t: Date.now() }, obj))); } catch (e) { }
  try {
    if (obj.upg) localStorage.setItem('ar-upg', JSON.stringify(obj.upg));
    if (obj.claim) localStorage.setItem('ar-claim', JSON.stringify(obj.claim));
    if (obj.champ) localStorage.setItem('ar-champ', JSON.stringify(obj.champ));
    if (obj.gift) localStorage.setItem('ar-gift', JSON.stringify(obj.gift));
  } catch (e) { }
  if (window.EARN) EARN.paint();
}
function walletApply() { try { const w = JSON.parse(localStorage.getItem('ar-wallet') || 'null'); if (!w) return;
  const _fresh = (w.t || 0) >= +(localStorage.getItem('ar-bal-t') || 0); /* a snapshot older than the last balance write must not overwrite it */
  if (_fresh && typeof w.coins === 'number') localStorage.setItem('ar-coins', String(w.coins));
  if (_fresh && typeof w.gems === 'number') localStorage.setItem('ar-gems', String(w.gems));
  if (w.upg) localStorage.setItem('ar-upg', JSON.stringify(w.upg));
  if (w.claim) localStorage.setItem('ar-claim', JSON.stringify(w.claim));
  if (w.champ) localStorage.setItem('ar-champ', JSON.stringify(w.champ));
  if (w.gift) localStorage.setItem('ar-gift', JSON.stringify(w.gift));
} catch (e) { } }
function gemsSet(v) { localStorage.setItem('ar-gems', String(v)); balTouch(); const gv = $('#gemV'); if (gv) gv.textContent = v.toLocaleString('en-US'); }
/* the bar reads the same balances the buttons check against, so the header and the reason can never disagree */
function storeBar() { const e = storeEl && storeEl.querySelector('.stbar'); if (e) e.textContent = 'عملات: ' + arG(storeBal('coins')) + '   ·   جواهر: ' + arG(storeBal('gems')); }
const STORE_TABS = [
  { name: 'عملات', pay: 'gem', items: [[1000, 20], [3000, 50], [8000, 120], [16000, 220], [30000, 400], [60000, 750]] },
  { name: 'جواهر', pay: 'coin', items: [[10, 1000], [30, 2800], [80, 7000], [150, 12000], [300, 22000], [600, 40000]] },
  { name: 'هدايا', pay: 'gift', items: [[200, 0], [5, 1], [500, 0], [10, 1], [1000, 0], [20, 1]] },
];
let storeEl = null, storeL = null, storeP = null, storeTab = 0;   /* storeEl is whichever layout is on screen */
function giftState() { let g = {}; try { g = JSON.parse(localStorage.getItem('ar-gift') || '{}'); } catch (e) { } const today = new Date().toISOString().slice(0, 10); if (g.date !== today) g = { date: today, got: [] }; return g; }
function openStore() {
  if (innerWidth < innerHeight) { openStorePortrait(); return; }   /* a phone gets the two-column layout, not a shrunken wide stage */
  if (!storeL) {
    const css = document.createElement('style');
    css.textContent = '#store{position:fixed;inset:0;z-index:70;display:none;background:#050508;direction:rtl}#store.on{display:block}'
      + '#storeStage{position:absolute;left:50%;top:50%;width:1280px;height:801px;transform-origin:50% 50%;z-index:1}'
      + '#storeStage>img{position:absolute;inset:0;width:1280px;height:801px;display:block}'
      + '#storeStage .sx{position:absolute;border:0;border-radius:14px;font:800 17px/1 Cairo,sans-serif;color:#fff;background:linear-gradient(180deg,#ff3d3d,#9c0b0b);box-shadow:0 0 16px rgba(255,50,50,.6);cursor:pointer}'
      + '#storeStage .sx[disabled]{background:linear-gradient(180deg,#3a3a3e,#1d1d20);color:#8d939a;box-shadow:none;cursor:default}'
      + '#storeStage .sx.short{background:linear-gradient(180deg,#3a3a3e,#1d1d20);color:#8d939a;box-shadow:none;cursor:pointer}'
      + '#storeStage .stmsg{position:absolute;left:262px;top:78px;width:773px;height:26px;text-align:center;font:700 15px/1.2 Cairo,sans-serif;color:#ffb37a;display:none}'
      + '#storeStage .stab{position:absolute;border:0;background:transparent;cursor:pointer;backdrop-filter:none;-webkit-backdrop-filter:none}'
      + '#storeStage .stab.on{box-shadow:0 0 0 3px rgba(255,60,60,.95) inset,0 0 22px rgba(255,50,50,.55);border-radius:22px}'
      + '#storeStage .sx.sx7,#storeStage .sx.sx7[disabled]{border-radius:8px;font:800 12.5px/1 Cairo,sans-serif;background:linear-gradient(180deg,#ffd873,#a86206);color:#2a1400;box-shadow:0 0 18px rgba(255,180,60,.5)}'
      + '#storeStage .stbar{position:absolute;left:370px;top:26px;width:540px;height:48px;display:flex;align-items:center;justify-content:center;font:700 20px/1 Cairo,sans-serif;color:#ffd9a0;text-shadow:0 0 12px rgba(255,120,40,.7)}'
      + '#storeStage .stx{position:absolute;left:1195px;top:16px;width:64px;height:64px;border:0;background:transparent;cursor:pointer}';
    document.head.appendChild(css);
    storeL = document.createElement('div'); storeL.id = 'store';
    const st = document.createElement('div'); st.id = 'storeStage';
    const art = document.createElement('img'); art.src = 'racing/screens/store.jpg'; art.alt = ''; st.appendChild(art);
    const mk = (tag, c, txt) => { const e = document.createElement(tag); e.style.cssText = 'position:absolute;' + c; if (txt) e.textContent = txt; st.appendChild(e); return e; };
    mk('div', 'left:370px;top:26px;width:540px;height:48px').className = 'stbar';
    mk('div', 'left:262px;top:78px;width:773px;height:26px;text-align:center;font:700 15px/1.2 Cairo,sans-serif;color:#ffb37a;display:none').className = 'stmsg';
    const x = mk('button', 'left:1178px;top:22px;width:74px;height:74px;border-radius:50%;border:2px solid rgba(255,190,190,.65);background:radial-gradient(circle at 40% 34%,#ff4d4d,#8c0707);box-shadow:0 0 22px rgba(255,50,50,.8);cursor:pointer');
    x.innerHTML = '<svg viewBox="0 0 24 24" width="34" height="34" style="display:block;margin:0 auto"><path d="M6 6l12 12M18 6L6 18" stroke="#fff" stroke-width="2.6" stroke-linecap="round" fill="none"/></svg>';
    x.setAttribute('aria-label', 'إغلاق'); x.onclick = () => { sfx('click'); storeL.classList.remove('on'); };
    const tabX = [[250, 245], [520, 245], [790, 250]];
    STORE_TABS.forEach((t, i) => { const b = mk('button', 'left:' + tabX[i][0] + 'px;top:130px;width:' + tabX[i][1] + 'px;height:76px'); b.className = 'stab' + (i === storeTab ? ' on' : ''); b.setAttribute('aria-label', t.name); b.onclick = () => { storeTab = i; sfx('click'); openStore(); }; });
    const bx = [[262, 193], [545, 200], [835, 200]], by = [412, 652];
    for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) { const i = r * 3 + c; const b = mk('button', 'left:' + bx[c][0] + 'px;top:' + by[r] + 'px;width:' + bx[c][1] + 'px;height:38px'); b.dataset.i = i; b.className = 'sx'; b.onclick = () => buyStore(i, b); }
    { const b = mk('button', 'left:262px;top:690px;width:773px;height:18px'); b.dataset.i = 6; b.className = 'sx sx7'; b.onclick = () => buyStore(6, b); }   /* was 700/28: the bar started inside the panel and ran 34 px past its bottom edge */
    storeL.appendChild(st); bgFill(storeL, 'racing/screens/store.jpg'); document.body.appendChild(storeL);
    addEventListener('resize', () => storeFit());
  }
  storeEl = storeL; storeEl.classList.add('on'); storeFit(); drawStore();
}
/* ---------- the store on a phone: the same six tiles and the same art, two columns, no letterbox ---------- */
/* each card is lifted out of the wide artwork by showing its own region of the same image - nothing is redrawn */
const STORE_TILE = { w: 200, h: 220, x: [258, 545, 835], y: [246, 482] };
/* every price must sit inside its own red bar, on one line, at one size for all six: the longest string sets
   the size and the rest match it, so the six bars look like one row of the same control */
const STORE_COIN_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" style="flex:0 0 auto"><circle cx="12" cy="12" r="9" fill="#ffcf4d" stroke="#8a5b00" stroke-width="1.6"/><circle cx="12" cy="12" r="5" fill="#fff0b8"/></svg>';
const STORE_GEM_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" style="flex:0 0 auto"><path d="M12 2.5 21 9l-9 12L3 9z" fill="#63c6ff" stroke="#0b4a75" stroke-width="1.6"/><path d="M3 9h18M12 2.5 8.5 9 12 21l3.5-12z" fill="none" stroke="#0b4a75" stroke-width="1.2"/></svg>';
const storePair = (svg, n) => '<span style="display:inline-flex;align-items:center;gap:3px">' + svg + '<b style="font-weight:800">' + arG(n) + '</b></span>';
/* coin pair first on every tile, in a fixed left-to-right row: the icon says which currency it is wherever bidi puts it */
const storePriceRow = (coinN, gemN) => storePair(STORE_COIN_SVG, coinN) + '<i style="font-style:normal;opacity:.5">·</i>' + storePair(STORE_GEM_SVG, gemN);
function storeFitPrices() {
  if (!storeP) return;
  /* icon rows are narrow enough to keep one size: shrinking them is what made the price unreadable */
  const btns = [].slice.call(storeP.querySelectorAll('.sx')).filter((b) => (b.textContent || '').trim() && !b.querySelector('svg'));
  if (!btns.length) return;
  const cv = document.createElement('canvas').getContext('2d');
  let size = 16;
  btns.forEach((b) => {
    let k = 16;
    const room = Math.max(40, b.clientWidth - 8);
    const ICONS = 44 * b.querySelectorAll('svg').length;   /* 15px icons and their gaps: measureText does not see them */
    for (; k > 10; k--) { cv.font = '800 ' + k + 'px Cairo, sans-serif'; if (cv.measureText(b.textContent).width + ICONS <= room) break; }   /* never below 11px: an unreadable price is not a fit */
    size = Math.min(size, k);
  });
  btns.forEach((b) => { b.style.font = '800 ' + size + 'px/1 Cairo, sans-serif'; b.style.whiteSpace = 'nowrap'; });
  storeP.querySelectorAll('.sx').forEach((b) => { if (b.querySelector('svg')) b.style.font = '800 14px/1 Cairo, sans-serif'; });
}
function storePortraitFit() {
  if (!storeP) return;
  const gap = 10, pad = 10, tw = Math.max(120, Math.floor((innerWidth - pad * 2 - gap) / 2));
  const sc = tw / STORE_TILE.w, th = Math.round(STORE_TILE.h * sc);
  const img = 'racing/screens/store.jpg';
  storeP.querySelectorAll('.ptile').forEach((d) => {
    const i = +d.dataset.i, c = i % 3, r = (i / 3) | 0;
    d.style.width = tw + 'px'; d.style.height = th + 'px';
    d.style.backgroundImage = 'url(' + img + ')';
    d.style.backgroundSize = (1280 * sc) + 'px ' + (801 * sc) + 'px';
    d.style.backgroundPosition = '-' + (STORE_TILE.x[c] * sc) + 'px -' + (STORE_TILE.y[r] * sc) + 'px';
  });
  storeP.querySelector('.pgrid').style.gridTemplateColumns = tw + 'px ' + tw + 'px';
  /* drawStore sets a wide-screen font inline; on a phone the price needs two lines, so it is reset here */
  storeFitPrices();
  storeP.querySelector('.pgrid').style.gap = gap + 'px';
}
function openStorePortrait() {
  if (!storeP) {
    const css = document.createElement('style');
    css.textContent = '#storeP{position:fixed;inset:0;z-index:70;display:none;background:#050508;direction:rtl;overflow:auto;-webkit-overflow-scrolling:touch}'
      + '#storeP.on{display:block}'
      + '#storeP .pbar{position:sticky;top:0;z-index:4;display:flex;align-items:center;gap:8px;padding:calc(env(safe-area-inset-top) + 8px) 10px 6px;background:linear-gradient(180deg,#0a0508 60%,rgba(10,5,8,.85))}'
      + '#storeP .stbar{flex:1 1 auto;text-align:center;font:800 15px/1.3 Cairo,sans-serif;color:#ffd9a0;text-shadow:0 0 10px rgba(255,120,40,.6)}'
      + '#storeP .px{flex:0 0 auto;width:44px;height:44px;border-radius:50%;border:2px solid rgba(255,190,190,.6);background:radial-gradient(circle at 40% 34%,#ff4d4d,#8c0707);box-shadow:0 0 16px rgba(255,50,50,.7);cursor:pointer;display:flex;align-items:center;justify-content:center}'
      + '#storeP .ptabs{display:flex;gap:8px;padding:0 10px 8px}'
      + '#storeP .stab{flex:1 1 0;height:46px;border:0;border-radius:14px;background:rgba(12,10,14,.72);box-shadow:inset 0 0 0 2px rgba(255,255,255,.10);cursor:pointer}'
      + '#storeP .stab.on{background:rgba(255,60,60,.16);box-shadow:inset 0 0 0 2px rgba(255,70,70,.9),0 0 18px rgba(255,50,50,.45)}'
      + '#storeP .stmsg{margin:0 10px 8px;padding:9px 10px;border-radius:12px;background:rgba(96,16,8,.95);box-shadow:inset 0 0 0 2px rgba(255,190,90,.55);color:#ffd9b0;font:700 12.5px/1.45 Cairo,sans-serif;text-align:center}'
      + '#storeP .pgrid{display:grid;justify-content:center;padding:0 10px calc(env(safe-area-inset-bottom) + 18px)}'
      + '#storeP .ptile{position:relative;border-radius:16px;background-repeat:no-repeat;overflow:hidden;box-shadow:0 8px 20px rgba(0,0,0,.55)}'
      + '#storeP .sx{position:absolute;left:6%;right:6%;bottom:3%;height:17%;min-height:26px;border:0;border-radius:10px;background:transparent;color:#fff;font:800 12px/1 Cairo,sans-serif;cursor:pointer;text-shadow:0 1px 3px rgba(0,0,0,.85);padding:0 3px;display:flex;align-items:center;justify-content:center;text-align:center;white-space:nowrap;overflow:visible}'
      + '#storeP .sx[disabled]{color:#ffd7d7;opacity:.85;cursor:default}'
      + '#storeP .sx.short{color:#ffe0a8}';
    document.head.appendChild(css);
    storeP = document.createElement('div'); storeP.id = 'storeP';
    const bar = document.createElement('div'); bar.className = 'pbar';
    const sb = document.createElement('div'); sb.className = 'stbar'; bar.appendChild(sb);
    const x = document.createElement('button'); x.className = 'px'; x.setAttribute('aria-label', 'إغلاق');
    x.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" style="display:block"><path d="M6 6l12 12M18 6L6 18" stroke="#fff" stroke-width="2.6" stroke-linecap="round" fill="none"/></svg>';
    x.onclick = () => { sfx('click'); storeP.classList.remove('on'); };
    bar.appendChild(x); storeP.appendChild(bar);
    const tabs = document.createElement('div'); tabs.className = 'ptabs';
    STORE_TABS.forEach((t, i) => {
      const b = document.createElement('button'); b.className = 'stab' + (i === storeTab ? ' on' : '');
      b.setAttribute('aria-label', t.name);
      b.style.cssText = 'display:flex;flex-direction:row;align-items:center;justify-content:center;gap:5px';
      b.innerHTML = (i === 0 ? '<svg viewBox="0 0 24 24" width="26" height="26"><circle cx="12" cy="12" r="9" fill="#ffcf4d" stroke="#8a5b00" stroke-width="1.6"/><circle cx="12" cy="12" r="5" fill="#fff0b8"/></svg>'
        : i === 1 ? '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M12 2.5 21 9l-9 12L3 9z" fill="#63c6ff" stroke="#0b4a75" stroke-width="1.6"/><path d="M3 9h18M12 2.5 8.5 9 12 21l3.5-12z" fill="none" stroke="#0b4a75" stroke-width="1.2"/></svg>'
          : '<svg viewBox="0 0 24 24" width="26" height="26"><rect x="3" y="9" width="18" height="12" rx="2" fill="#ffb020" stroke="#8a5b00" stroke-width="1.6"/><path d="M3 9h18M12 9v12M8 9c-2 0-3-1.5-3-3s2-2 3-1 4 4 4 4M16 9c2 0 3-1.5 3-3s-2-2-3-1-4 4-4 4" fill="none" stroke="#8a3d00" stroke-width="1.6"/></svg>') + '<span style="font:800 12.5px/1 Cairo,sans-serif;color:#ffe7bd">' + t.name + '</span>';
      b.onclick = () => { storeTab = i; sfx('click'); drawStore(); storePortraitFit(); storeFitPrices(); };
      tabs.appendChild(b);
    });
    storeP.appendChild(tabs);
    const msg = document.createElement('div'); msg.className = 'stmsg'; msg.style.display = 'none';
    storeP.appendChild(msg);
    const grid = document.createElement('div'); grid.className = 'pgrid';
    for (let i = 0; i < 6; i++) {
      const d = document.createElement('div'); d.className = 'ptile'; d.dataset.i = i;
      const b = document.createElement('button'); b.className = 'sx'; b.dataset.i = i;
      b.onclick = () => buyStore(i, b);
      d.appendChild(b); grid.appendChild(d);
    }
    storeP.appendChild(grid);
    document.body.appendChild(storeP);
    addEventListener('resize', () => storePortraitFit());
  }
  storeEl = storeP;
  storeP.classList.add('on');
  storePortraitFit();
  drawStore();
  storeFitPrices();
}
function storeFit() { const st = storeEl && storeEl.querySelector('#storeStage'); if (!st) return; const sc = Math.min(innerWidth / 1280, innerHeight / 801); st.style.transform = 'translate(-50%,-50%) scale(' + sc + ')'; }
function drawStore() {
  if (!storeEl) return;
  const t = STORE_TABS[storeTab], g = giftState();
  storeEl.querySelectorAll('.stab').forEach((b, i) => b.classList.toggle('on', i === storeTab));
  storeEl.querySelectorAll('.sx').forEach((b) => {
    const i = +b.dataset.i, it = t.items[i]; if (!it && !(i === 6 && t.pay === 'gift')) { b.style.display = 'none'; return; } b.style.display = '';
    b.style.font = (t.pay === 'gift' && i < 6) ? '800 14px/1 Cairo,sans-serif' : '';
    if (t.pay === 'gift') {
      const st = window.EARN ? EARN.state() : null;
      const wait = !!(st && st.next > Date.now());
      const done = st ? Math.min(st.streak || 0, 7) : 0;
      const gday = i + 1;   /* day 1 first in reading order: the ladder used to open on day 3 and read 3,2,1 / 6,5,4 */
      const r = (st && st.daily && st.daily[gday - 1]) || { coins: 0, gems: 0 };
      /* the amounts are the server's; until the account has reported them the table is empty and every day would
         read 0 عملة, which looks like the streak pays nothing. Show the day alone in that case. */
      const known = (+r.coins || 0) > 0 || (+r.gems || 0) > 0;
      const val = known ? (storePair(STORE_COIN_SVG, r.coins) + (r.gems > 0 ? '<i style="font-style:normal;opacity:.5">·</i>' + storePair(STORE_GEM_SVG, r.gems) : '')) : '';
      b.innerHTML = gday === 1 ? (wait ? 'استلمت' : (known ? 'استلام · ' + val : 'استلام')) : (done >= gday ? 'تم' : (known ? 'يوم ' + arN(gday) + ' · ' + val : 'يوم ' + arN(gday)));
      b.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:4px;white-space:nowrap';
      b.disabled = gday !== 1 || wait;
    }
    else if (t.pay === 'gem') { const sp = storePrice(STORE_ITEM[0][i], it[0], it[1], 'gems'); b.innerHTML = storePriceRow(sp.amount, sp.price); b.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:4px;direction:ltr;white-space:nowrap'; b.disabled = false;   /* Arabic-Indic digits are wider: 15px ran past the tile */ b.classList.toggle('short', storeBal('gems') < sp.price); }
    else { const sp = storePrice(STORE_ITEM[1][i], it[1], it[0], 'coins'); b.innerHTML = storePriceRow(sp.price, sp.amount); b.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:4px;direction:ltr;white-space:nowrap'; b.disabled = false;   /* Arabic-Indic digits are wider: 15px ran past the tile */ b.classList.toggle('short', storeBal('coins') < sp.price); }
  });
  storeBar();
}
const STORE_ITEM = [['x_c1', 'x_c2', 'x_c3', 'x_c4', 'x_c5', 'x_c6'], ['x_g1', 'x_g2', 'x_g3', 'x_g4', 'x_g5', 'x_g6']];
/* what a pack costs, and in which currency, is the server's item record - the local table is only the fallback for a page
   that has not booted yet. Reading the price from one place and the balance from another is how a purchase gets invited
   and then refused, or charged a number nobody showed. */
function storePrice(key, fallbackAmount, fallbackPrice, fallbackCur) {
  try { const it = window.EARN && EARN.state ? EARN.state().items[key] : null;
    if (it && it.prices && it.prices[0] != null) return { amount: it.gives_coins || it.gives_gems || fallbackAmount, price: it.prices[0], cur: it.currency || fallbackCur }; } catch (e) { }
  return { amount: fallbackAmount, price: fallbackPrice, cur: fallbackCur };
}
function storeBal(cur) {
  try { const st = window.EARN && EARN.state ? EARN.state() : null; if (st && typeof st[cur === 'gems' ? 'gems' : 'coins'] === 'number') return st[cur === 'gems' ? 'gems' : 'coins']; } catch (e) { }
  return cur === 'gems' ? gemsGet() : stCoins();
}
function buyStore(i, btn) {
  const t = STORE_TABS[storeTab], it = t.items[i]; if (!it && !(i === 6 && t.pay === 'gift')) return;
  if (!window.EARN) return;
  if (t.pay === 'gift') { EARN.claim().then(() => { drawStore(); }); sfx('click'); return; }
  const key = STORE_ITEM[t.pay === 'gem' ? 0 : 1][i]; if (!key) return;
  const sp = t.pay === 'gem' ? storePrice(key, it[0], it[1], 'gems') : storePrice(key, it[1], it[0], 'coins');
  const price = sp.price, cur = sp.cur, bal = storeBal(cur);
  const say = (msg, ms) => { const el = storeEl && storeEl.querySelector('.stmsg'); if (!el) return; el.textContent = msg; el.style.display = 'block'; clearTimeout(el._t); el._t = setTimeout(() => { el.style.display = 'none'; }, ms || 3000); };
  if (bal < price) { say('محتاج ' + price.toLocaleString('en-US') + ' ' + (cur === 'gems' ? 'جوهرة' : 'عملة') + ' · معاك ' + bal.toLocaleString('en-US') + ' — ' + (cur === 'gems' ? 'الجواهر بتيجي من السباق والهدايا' : 'العملات بتيجي من السباق والهدايا')); return; }
  EARN.buy(key).then((r) => {
    if (r.ok) sfx('click');
    else say(r.err === 'poor' ? 'رصيدك مش كفاية' : r.err === 'max-level' ? 'وصلت لأقصى مستوى' : r.err === 'no-price' || r.err === 'no-item' ? 'المنتج ده مش متاح' : 'السيرفر رفض العملية', 4000);
    drawStore();
  });
}

/* ---------- his-art screens: challenges + leaderboard ---------- */
function statAll() { try { return JSON.parse(localStorage.getItem('ar-stat') || '{}') || {}; } catch (e) { return {}; } }
function statGet(k) { return statAll()[k] || 0; }
function statAdd(k, n) { const a = statAll(); a[k] = (a[k] || 0) + (n || 1); localStorage.setItem('ar-stat', JSON.stringify(a)); }
function bestAll() { try { return JSON.parse(localStorage.getItem('ar-best') || '{}') || {}; } catch (e) { return {}; } }
function bestSet(c, t) { const a = bestAll(); if (!a[c] || t < a[c]) a[c] = t; localStorage.setItem('ar-best', JSON.stringify(a)); }
function claimAll() { try { return JSON.parse(localStorage.getItem('ar-claim') || '[]') || []; } catch (e) { return []; } }
function getChamp() { try { return Object.assign({ round: 0, paid: false }, JSON.parse(localStorage.getItem('ar-champ') || '{}')); } catch (e) { return { round: 0, paid: false }; } }
function setChamp(c) { localStorage.setItem('ar-champ', JSON.stringify(c)); }
let champRace = false, champRoundAt = 0; let CUPRUN = null, CUP_RB = null; let cupBackTo = 'champ';   // where رجوع goes: back to البطولة, or back to the menu when the cup was opened from there   // Arab Cup state: the running cup, and its rubber-band override
let scrEl = null;
function bgFill(el, src) {
  const im = document.createElement('img'); im.src = src; im.alt = '';
  im.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:blur(30px) brightness(.42) saturate(1.06);pointer-events:none;z-index:0';
  el.appendChild(im); return im;
}
function scrClose(keep) { if (scrEl) { scrEl.remove(); scrEl = null; } if (!keep) scrOpenFn = null; }
function scrStage(art, w, h, title, noX, pBuild) {
  scrClose(true);
  scrEl = document.createElement('div'); scrEl.id = 'scr2';
  const css = document.createElement('style');
  css.textContent = '#scr2{position:fixed;inset:0;z-index:68;background:#050508;direction:rtl;overflow:hidden}'
    + '#scr2 .st{position:absolute;left:50%;top:50%;transform-origin:50% 50%;z-index:1}'
    + '#scr2 .st>img{position:absolute;left:0;top:0;display:block}'
    + '#scr2 .bb{position:absolute;border:0;border-radius:14px;font:800 17px/1 Cairo,sans-serif;cursor:pointer;padding:0}'
    + '#scr2 .bb.red{background:linear-gradient(180deg,#ff3d3d,#9c0b0b);color:#fff;box-shadow:0 0 18px rgba(255,50,50,.6)}'
    + '#scr2 .bb.dark{background:linear-gradient(180deg,#2a2b30,#141518);color:#f0d9b4;box-shadow:inset 0 0 0 2px rgba(255,190,90,.5)}'
    + '#scr2 .bb.gold{background:linear-gradient(180deg,#ffd25a,#a5741a);color:#2a1a05}'
    + '#scr2 .bb.off{background:#15161a;color:#6f6a62;box-shadow:inset 0 0 0 2px rgba(120,110,95,.35);cursor:default}'
    + '#scr2 .bb.dim{filter:grayscale(.5) brightness(.55);box-shadow:none;cursor:default}'
    + '#scr2 .track{position:absolute;border-radius:8px;background:rgba(255,255,255,.10);box-shadow:inset 0 0 8px rgba(0,0,0,.9);overflow:hidden}'
    + '#scr2 .fill{position:absolute;left:0;top:0;height:100%;background:linear-gradient(90deg,#ff3a3a,#ff8a3a)}'
    + '#scr2 .coin{position:absolute;border-radius:50%;background:radial-gradient(circle at 38% 32%,#2a1c07,#0d0903 70%);box-shadow:inset 0 0 0 2px rgba(255,190,90,.55);display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:Cairo,sans-serif;color:#ffd27a}'
    + '#scr2 .ln{position:absolute;font-family:Cairo,sans-serif;display:flex;align-items:center}'
    + '#scr2 button{appearance:none;-webkit-appearance:none;background:transparent;border:0;backdrop-filter:none;-webkit-backdrop-filter:none}'
    + '#scr2.p .st{position:absolute;inset:0;width:100%!important;height:100%!important;transform:none!important;zoom:1!important}'
    + '#scr2.p .st>img.bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.9}';
  document.head.appendChild(css);
  const PORT = !!(pBuild && innerHeight > innerWidth * 1.05);
  scrBuiltPort = PORT; scrBuiltW = innerWidth; scrBuiltH = innerHeight;
  if (PORT) scrEl.classList.add('p');
  const st = document.createElement('div'); st.className = 'st'; st.style.width = w + 'px'; st.style.height = h + 'px';
  const img = document.createElement('img'); img.src = art; img.alt = '';
  if (PORT) img.className = 'bg'; else { img.width = w; img.height = h; }
  st.appendChild(img);
  scrEl.appendChild(st); const _fill = bgFill(scrEl, art);
  if (/garage-art/.test(art)) _fill.style.filter = 'blur(8px) brightness(.98) saturate(1.04)'; // the garage photo must continue to the edges, not fade to black bands
  document.body.appendChild(scrEl);
  const fit = () => { if (PORT) return; const sc = Math.min(innerWidth / w, innerHeight / h); st.style.transform = 'translate(-50%,-50%)'; st.style.zoom = String(sc); };
  addEventListener('resize', fit); fit();
  if (!window.__escBound) { window.__escBound = true; addEventListener('keydown', (e) => { if (e.key === 'Escape' && scrEl && scrEl.parentNode) { e.preventDefault(); sfx('click'); scrClose(); } }); }
  const mk = (tag, cssTxt, txt) => { const e = document.createElement(tag); e.style.cssText = 'position:absolute;' + cssTxt; if (txt != null) e.textContent = txt; st.appendChild(e); return e; };
  if (PORT) { const api = { st: st, mk: mk, fit: fit, portrait: true, close: () => scrClose() }; const xb = mk('button', 'left:12px;top:12px;width:52px;height:52px;border-radius:50%;background:rgba(10,10,12,.9);box-shadow:inset 0 0 0 2px rgba(255,190,90,.5);z-index:3'); xb.className = 'bb'; xb.setAttribute('aria-label', 'رجوع'); xb.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#ffd27a" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'; xb.onclick = () => { sfx('click'); scrClose(); }; pBuild(api); return api; }
  if (title) mk('div', 'left:390px;top:40px;width:500px;height:58px;display:flex;align-items:center;justify-content:center;font:800 26px/1 Cairo,sans-serif;color:#ffdf9a;text-shadow:0 0 16px rgba(255,140,40,.65);pointer-events:none', title);
  if (noX) return { st: st, mk: mk, fit: fit };
  const x = mk('button', 'left:22px;top:20px;width:56px;height:56px;border-radius:50%;background:rgba(10,10,12,.85);box-shadow:inset 0 0 0 2px rgba(255,190,90,.45)');
  x.className = 'bb'; x.setAttribute('aria-label', 'رجوع');
  x.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#ffd27a" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  x.onclick = () => { sfx('click'); scrClose(); };
  return { st: st, mk: mk, fit: fit };
}
const CLBL = { egypt: 'مصر', saudi: 'السعودية', uae: 'الإمارات', qatar: 'قطر', kuwait: 'الكويت', palestine: 'فلسطين', morocco: 'المغرب', jordan: 'الأردن', lebanon: 'لبنان' };
const CHAL = [
  ['wins', 3, 'اكسب ٣ سباقات', 300],
  ['clean', 1, 'أكمل سباق نظيف بدون تصادم', 250],
  ['boxes', 5, 'اجمع ٥ صناديق في السباق', 200],
  ['upg', 1, 'طوّر عربيتك مرة واحدة', 350],
  ['nitro', 10, 'استخدم النيترو ١٠ مرات', 150]
];
function openChallengesPortrait(api) {
  const W = innerWidth, cl = claimAll();
  api.mk('div', 'inset:0;background:rgba(5,4,6,.55);backdrop-filter:blur(7px) saturate(.85)');
  api.mk('div', 'left:0;top:22px;width:100%;height:44px;justify-content:center;font:800 24px/44px Cairo,sans-serif;color:#ffdf9a;text-shadow:0 0 16px rgba(255,140,40,.65)', 'تحديات اليوم').className = 'ln';
  CHAL.forEach((c, i) => {
    const k = c[0], need = c[1], nm = c[2], rw = c[3], have = Math.min(need, statGet(k)), pct = Math.round(have / need * 100), done = statGet(k) >= need, got = cl.indexOf(k) >= 0;
    const y = 86 + i * 108;
    api.mk('div', 'left:16px;top:' + y + 'px;width:' + (W - 32) + 'px;height:100px;border-radius:18px;background:rgba(12,10,10,.92);box-shadow:inset 0 0 0 2px rgba(255,255,255,.13)');
    api.mk('div', 'left:170px;top:' + (y + 8) + 'px;width:' + (W - 198) + 'px;height:40px;justify-content:flex-end;white-space:normal;overflow:hidden;font:800 15px/19px Cairo,sans-serif;color:#f4e3c6', nm).className = 'ln';
    api.mk('div', 'left:170px;top:' + (y + 52) + 'px;width:' + (W - 186) + 'px;height:18px;box-sizing:border-box;padding-right:12px;justify-content:flex-end;direction:ltr;unicode-bidi:bidi-override;font:600 12px/18px Cairo,sans-serif;color:#c9b89c', arN(have) + ' / ' + arN(need)).className = 'ln';
    const tr = api.mk('div', 'left:170px;top:' + (y + 76) + 'px;width:' + (W - 186) + 'px;height:14px'); tr.className = 'track';
    const fl = document.createElement('div'); fl.className = 'fill'; fl.style.width = pct + '%'; tr.appendChild(fl);
    const co = api.mk('div', 'left:112px;top:' + (y + 25) + 'px;width:50px;height:50px'); co.className = 'coin';
    co.innerHTML = '<b style="font:800 15px/1 Cairo,sans-serif">' + arN(rw) + '</b><span style="font:600 8px/1 Cairo,sans-serif;opacity:.8">عملة</span>';
    const b = api.mk('button', 'left:16px;top:' + (y + 25) + 'px;width:88px;height:50px;font:800 16px/1 Cairo,sans-serif;border-radius:14px;z-index:3');
    b.className = 'bb ' + (got ? 'off' : done ? 'gold' : 'red');
    b.textContent = got ? 'تم' : done ? 'استلم' : 'ابدأ';
    b.onclick = () => { if (got) return; sfx('click'); if (done) { const c2 = claimAll(); c2.push(k); walletCommit({ claim: c2 }); if (window.EARN) EARN.bonus('ch:' + k); scrClose(); openChallenges(); return; } scrClose(); if (state === 'menu') startGame(); };
  });
}
function openChallenges() {
  scrOpenFn = openChallenges;
  const s = scrStage('racing/screens/challenges.jpg', 1280, 720, 'التحديات اليومية', false, openChallengesPortrait);
  if (s.portrait) return;
  const cl = claimAll();
  CHAL.forEach((c, i) => {
    const k = c[0], need = c[1], nm = c[2], rw = c[3];
    const y0 = 192 + 96 * i, have = Math.min(need, statGet(k)), pct = Math.round(have / need * 100), done = statGet(k) >= need, got = cl.indexOf(k) >= 0;
    s.mk('div', 'left:420px;top:' + (y0 - 44) + 'px;width:356px;height:20px;justify-content:flex-end;font:700 15px/20px Cairo,sans-serif;color:#f4e3c6', nm).className = 'ln';
    s.mk('div', 'left:470px;top:' + (y0 - 20) + 'px;width:300px;height:15px;justify-content:flex-start;direction:ltr;font:600 12px/15px Cairo,sans-serif;color:#c9b89c', have + ' / ' + need).className = 'ln';
    const tr = s.mk('div', 'left:468px;top:' + (y0 + 4) + 'px;width:302px;height:16px'); tr.className = 'track';
    const fl = document.createElement('div'); fl.className = 'fill'; fl.style.width = pct + '%'; tr.appendChild(fl);
    const co = s.mk('div', 'left:797px;top:' + (y0 - 33) + 'px;width:66px;height:66px'); co.className = 'coin';
    co.innerHTML = '<b style="font:800 17px/1 Cairo,sans-serif">' + rw + '</b><span style="font:600 9px/1 Cairo,sans-serif;opacity:.8">عملة</span>';
    const b = s.mk('button', 'left:868px;top:' + (y0 - 24) + 'px;width:148px;height:48px');
    b.className = 'bb ' + (got ? 'off' : done ? 'gold' : 'red');
    b.textContent = got ? 'تم' : done ? 'استلم' : 'ابدأ';
    b.onclick = () => {
      if (got) return;
      sfx('click');
      if (done) { const c2 = claimAll(); c2.push(k); walletCommit({ claim: c2 }); if (window.EARN) EARN.bonus('ch:' + k); scrClose(); openChallenges(); return; }
      scrClose(); if (state === 'menu') startGame();
    };
  });
}
let boardTab = 'ctry';
let carBrowse = -1;
let scrOpenFn = null, scrRotT = 0, scrBuiltPort = null, scrBuiltW = 0, scrBuiltH = 0;
function scrRelayout() {
  if (window.__rl) window.__rl.push([innerWidth, innerHeight, scrBuiltW, scrBuiltH, scrBuiltPort]);
  if (!scrEl || !scrOpenFn) return;
  const want = innerHeight > innerWidth * 1.05;
  if (want === scrBuiltPort && Math.abs(innerWidth - scrBuiltW) < 2 && Math.abs(innerHeight - scrBuiltH) < 2) return;
  const fn = scrOpenFn; scrOpenFn = null; scrClose(true); fn();
}
addEventListener('orientationchange', () => { setTimeout(scrRelayout, 200); setTimeout(scrRelayout, 700); });
addEventListener('resize', () => { clearTimeout(scrRotT); scrRotT = setTimeout(scrRelayout, 200); setTimeout(scrRelayout, 700); });
function openBoardPortrait(api) {
  const W = innerWidth, best = bestAll(), stt = statAll();
  const veil = api.mk('div', 'inset:0;background:rgba(5,4,6,.55);backdrop-filter:blur(7px) saturate(.85)');
  api.mk('div', 'left:0;top:26px;width:100%;height:44px;justify-content:center;font:800 24px/44px Cairo,sans-serif;color:#ffdf9a;text-shadow:0 0 16px rgba(255,140,40,.65)', 'الترتيب').className = 'ln';
  const val = (c) => boardTab === 'lap' ? (best[c] == null ? null : best[c]) : (stt['w:' + c] || 0);
  const keys = Object.keys(CLBL);
  const list = keys.slice().sort((a, b) => { const A = val(a), B = val(b); if (A == null && B == null) return 0; if (A == null) return 1; if (B == null) return -1; return boardTab === 'lap' ? A - B : B - A; });
  const hw = (W - 44) / 3;
  const mkTab = (i, label, key) => {
    const b = api.mk('button', 'left:' + (16 + i * (hw + 6)) + 'px;top:78px;width:' + hw + 'px;height:52px;font:800 15px/1 Cairo,sans-serif;border-radius:14px;z-index:3');
    b.className = 'bb ' + (boardTab === key ? 'red' : 'dark'); b.textContent = label;
    b.onclick = () => { if (boardTab !== key) { boardTab = key; sfx('click'); scrClose(); openBoard(); } };
  };
  mkTab(0, 'أسرع لفة', 'lap'); mkTab(1, 'أكثر فوزًا', 'win'); mkTab(2, 'بالدولة', 'ctry');
  if (boardTab === 'ctry') {   /* rows come from earn_board, split by the player's own plate */
    ctryBoardLoad();
    const mine = ctryNow();
    const pill = (top, h, w) => api.mk('div', 'left:' + Math.round((W - w) / 2) + 'px;top:' + top + 'px;width:' + w + 'px;height:' + h + 'px;border-radius:' + Math.round(h / 2) + 'px;background:rgba(8,6,8,.7);box-shadow:0 0 0 1px rgba(255,190,90,.3)');
    const lbl = (top) => api.mk('div', 'left:16px;top:' + top + 'px;width:' + (W - 32) + 'px;height:22px;justify-content:center;font:800 13px/22px Cairo,sans-serif;color:#ffd27a', 'ترتيب ' + CTRY_LABEL[mine]).className = 'ln';
    if (ctryBoard.busy) { pill(134, 30, Math.min(W - 40, 300)); lbl(138); pill(182, 44, Math.min(W - 40, 320)); api.mk('div', 'left:16px;top:180px;width:' + (W - 32) + 'px;height:40px;justify-content:center;font:800 15px/40px Cairo,sans-serif;color:#cfc3ae', 'بنجيب الترتيب…').className = 'ln'; return; }
    if (!ctryBoard.rows || !ctryBoard.rows.length) {
      if (veil) veil.remove();   /* an empty board shows the panel art sharp, the same as the wide layout */
      const s1 = Math.round(W * 0.495), sh = Math.round(W * 0.085);   /* the art's first-place row, which has nothing in it */
      api.mk('div', 'left:' + Math.round(W * 0.02) + 'px;top:' + s1 + 'px;width:' + Math.round(W * 0.96) + 'px;height:' + sh + 'px;border-radius:14px;background:#141213;box-shadow:inset 0 0 0 2px rgba(255,255,255,.09)');
      api.mk('div', 'left:16px;top:' + (s1 + Math.round(sh / 2) - 13) + 'px;width:' + (W - 32) + 'px;height:26px;justify-content:center;font:800 15px/26px Cairo,sans-serif;color:#cfc3ae', ctryBoard.err === 'offline' ? 'مفيش اتصال دلوقتي' : 'لسه محدش كسب سباق').className = 'ln';
      lbl(s1 - 30);
      return;
    }
    pill(134, 30, Math.min(W - 40, 300)); lbl(138);
    ctryBoard.rows.slice(0, 9).forEach((r, i) => {
      const y = 168 + i * 62;
      api.mk('div', 'left:16px;top:' + y + 'px;width:' + (W - 32) + 'px;height:54px;border-radius:14px;background:rgba(12,10,10,.92);box-shadow:inset 0 0 0 2px ' + (i < 3 ? 'rgba(255,196,80,.55)' : 'rgba(255,255,255,.1)'));
      api.mk('div', 'left:' + (W - 60) + 'px;top:' + y + 'px;width:44px;height:54px;justify-content:center;font:800 16px/54px Cairo,sans-serif;color:#e8c78a', arN(r.rank || i + 1)).className = 'ln';
      const av = api.mk('div', 'left:' + (W - 116) + 'px;top:' + (y + 5) + 'px;width:44px;height:44px;border-radius:50%;overflow:hidden;background:#0b0b0d');
      const im = document.createElement('img'); im.src = flagSrc(CTRY_ID[(r.country || '').toUpperCase()] || mine); im.style.cssText = 'width:44px;height:44px;object-fit:cover;display:block'; av.appendChild(im);
      api.mk('div', 'left:120px;top:' + (y + 6) + 'px;width:' + (W - 250) + 'px;height:26px;justify-content:flex-end;font:800 17px/26px Cairo,sans-serif;color:#fff', String(r.name || 'لاعب')).className = 'ln';
      api.mk('div', 'left:120px;top:' + (y + 30) + 'px;width:' + (W - 250) + 'px;height:18px;justify-content:flex-end;direction:rtl;font:700 13px/18px Cairo,sans-serif;color:#c9b89c', arN(r.wins || 0) + ' فوز').className = 'ln';
    });
    return;
  }
  list.forEach((c, i) => {
    const y = 148 + i * 62, v = val(c);
    api.mk('div', 'left:16px;top:' + y + 'px;width:' + (W - 32) + 'px;height:54px;border-radius:14px;background:rgba(12,10,10,.92);box-shadow:inset 0 0 0 2px ' + (i < 3 ? 'rgba(255,196,80,.55)' : 'rgba(255,255,255,.1)'));
    api.mk('div', 'left:' + (W - 60) + 'px;top:' + y + 'px;width:44px;height:54px;justify-content:center;font:800 16px/54px Cairo,sans-serif;color:#e8c78a', String(i + 1)).className = 'ln';
    const av = api.mk('div', 'left:' + (W - 116) + 'px;top:' + (y + 5) + 'px;width:44px;height:44px;border-radius:50%;overflow:hidden;background:#0b0b0d');
    const im = document.createElement('img'); im.src = 'racing/env/cars/' + c + '-v2.webp'; im.style.cssText = 'width:44px;height:44px;object-fit:cover;display:block'; av.appendChild(im);
    api.mk('div', 'left:120px;top:' + (y + 6) + 'px;width:' + (W - 250) + 'px;height:26px;justify-content:flex-end;font:800 17px/26px Cairo,sans-serif;color:#fff', CLBL[c]).className = 'ln';
    api.mk('div', 'left:120px;top:' + (y + 30) + 'px;width:' + (W - 250) + 'px;height:18px;justify-content:flex-end;direction:ltr;font:700 13px/18px Cairo,sans-serif;color:#c9b89c', v == null ? (boardTab === 'lap' ? 'لسه' : 'لسه فوز') : (boardTab === 'lap' ? fmt(v) : arN(v) + ' فوز')).className = 'ln';
  });
}
function openBoard(fresh) {
  if (fresh) ctryBoard = { code: null, rows: null, err: null, busy: false, settled: false };
  scrOpenFn = openBoard;
  const s = scrStage('racing/screens/leaderboard.jpg', 1280, 799, 'الترتيب', false, openBoardPortrait);
  if (s.portrait) return;
  const best = bestAll(), stt = statAll();
  const val = (c) => boardTab === 'lap' ? (best[c] == null ? null : best[c]) : (stt['w:' + c] || 0);
  const keys = Object.keys(CLBL);
  const list = keys.slice().sort((a, b) => { const A = val(a), B = val(b); if (A == null && B == null) return 0; if (A == null) return 1; if (B == null) return -1; return boardTab === 'lap' ? A - B : B - A; });
  const tabL = s.mk('button', 'left:372px;top:286px;width:262px;height:46px');
  tabL.className = 'bb ' + (boardTab === 'lap' ? 'red' : 'dark'); tabL.textContent = 'أسرع لفة';
  tabL.onclick = () => { if (boardTab !== 'lap') { boardTab = 'lap'; sfx('click'); scrClose(); openBoard(); } };
  const tabR = s.mk('button', 'left:654px;top:286px;width:258px;height:46px');
  tabR.className = 'bb ' + (boardTab === 'win' ? 'red' : 'dark'); tabR.textContent = 'أكثر فوزًا';
  tabR.onclick = () => { if (boardTab !== 'win') { boardTab = 'win'; sfx('click'); scrClose(); openBoard(); } };
  const tabC = s.mk('button', 'left:932px;top:286px;width:200px;height:46px');
  tabC.className = 'bb ' + (boardTab === 'ctry' ? 'red' : 'dark'); tabC.textContent = 'بالدولة';
  tabC.onclick = () => { if (boardTab !== 'ctry') { boardTab = 'ctry'; sfx('click'); scrClose(); openBoard(); } };
  if (boardTab === 'ctry') {
    ctryBoardLoad();
    const mine = ctryNow();
    s.mk('div', 'left:283px;top:336px;width:700px;height:24px;justify-content:center;font:800 15px/24px Cairo,sans-serif;color:#ffd27a', 'ترتيب ' + CTRY_LABEL[mine]).className = 'ln';
    if (ctryBoard.busy) { s.mk('div', 'left:283px;top:400px;width:700px;height:40px;justify-content:center;font:800 15px/40px Cairo,sans-serif;color:#cfc3ae', 'بنجيب الترتيب…').className = 'ln'; return; }
    if (!ctryBoard.rows || !ctryBoard.rows.length) { s.mk('div', 'left:283px;top:366px;width:700px;height:46px;border-radius:14px;background:#141213;box-shadow:inset 0 0 0 2px rgba(255,255,255,.09)'); s.mk('div', 'left:283px;top:369px;width:700px;height:40px;justify-content:center;font:800 15px/40px Cairo,sans-serif;color:#cfc3ae', ctryBoard.err === 'offline' ? 'مفيش اتصال دلوقتي' : 'لسه محدش كسب سباق').className = 'ln'; s.mk('div', 'left:283px;top:336px;width:700px;height:24px;justify-content:center;font:800 15px/24px Cairo,sans-serif;color:#ffd27a', 'ترتيب ' + CTRY_LABEL[ctryNow()]).className = 'ln'; return; }
    const tops = [366, 419, 472, 534, 588, 643, 700];
    ctryBoard.rows.slice(0, tops.length).forEach((r, i) => {
      const top = tops[i];
      if (i >= 3) s.mk('div', 'left:283px;top:' + top + 'px;width:60px;height:46px;justify-content:center;font:800 15px/46px Cairo,sans-serif;color:#e8c78a', arN(r.rank || i + 1)).className = 'ln';
      const av = s.mk('div', 'left:400px;top:' + (top + 1) + 'px;width:44px;height:44px;border-radius:50%;overflow:hidden;background:#0b0b0d');
      const im = document.createElement('img'); im.src = flagSrc(CTRY_ID[(r.country || '').toUpperCase()] || mine); im.style.cssText = 'width:44px;height:44px;object-fit:cover;display:block'; av.appendChild(im);
      s.mk('div', 'left:460px;top:' + top + 'px;width:372px;height:46px;justify-content:flex-end;font:700 16px/46px Cairo,sans-serif;color:#fff', String(r.name || 'لاعب')).className = 'ln';
      s.mk('div', 'left:846px;top:' + top + 'px;width:146px;height:46px;justify-content:center;font:800 15px/46px Cairo,sans-serif;color:#ffd27a', arN(r.wins || 0) + ' فوز').className = 'ln';
    });
    return;
  }
  [[378, 0], [600, 1], [826, 2]].forEach((pp) => {
    const c = list[pp[1]];
    s.mk('div', 'left:' + (pp[0] - 80) + 'px;top:100px;width:160px;height:28px;justify-content:center;font:800 15px/28px Cairo,sans-serif;color:#ffe0a6;text-shadow:0 2px 8px #000,0 0 14px rgba(0,0,0,.95)', CLBL[c]).className = 'ln';
  });
  const tops = [356, 409, 462, 524, 578, 633, 690];
  for (let i = 0; i < tops.length; i++) {
    const c = list[i]; if (!c) continue;
    const top = tops[i], v = val(c);
    if (i >= 3) s.mk('div', 'left:283px;top:' + top + 'px;width:60px;height:46px;justify-content:center;font:800 15px/46px Cairo,sans-serif;color:#e8c78a', String(i + 1)).className = 'ln';
    const av = s.mk('div', 'left:400px;top:' + (top + 1) + 'px;width:44px;height:44px;border-radius:50%;overflow:hidden;background:#0b0b0d');
    const im = document.createElement('img'); im.src = 'racing/env/cars/' + c + '-v2.webp'; im.style.cssText = 'width:44px;height:44px;object-fit:cover;display:block'; av.appendChild(im);
    s.mk('div', 'left:460px;top:' + top + 'px;width:372px;height:46px;justify-content:flex-end;font:700 16px/46px Cairo,sans-serif;color:' + (c === S.env ? '#fff' : '#f4e6cd'), CLBL[c] + (c === S.env ? ' · عربيتك' : '')).className = 'ln';
    s.mk('div', 'left:846px;top:' + top + 'px;width:146px;height:46px;justify-content:center;font:800 15px/46px Cairo,sans-serif;color:' + (v == null ? '#8d8377' : '#ffd27a'), v == null ? '—' : (boardTab === 'lap' ? fmt(v) : String(v) + ' فوز')).className = 'ln';
  }
}

/* ---------- cars screen: his garage stage, his cars, real selection ---------- */
const CARLIST = ['egypt', 'saudi', 'uae', 'qatar', 'kuwait', 'palestine', 'morocco', 'jordan', 'lebanon'];
let carIdx = 0;
function openCarsPortrait(api) {
  const L = CARLIST, W = innerWidth, id = L[carIdx], best = bestAll()[id];
  const pic = api.mk('img', 'left:' + (W / 2 - 160) + 'px;top:96px;width:320px;height:250px;object-fit:contain;pointer-events:none;filter:drop-shadow(0 16px 22px rgba(0,0,0,.8))');
  pic.src = 'racing/env/cars/' + id + '-v2.webp'; pic.alt = '';
  api.mk('div', 'left:0;top:356px;width:100%;height:44px;justify-content:center;font:800 30px/44px Cairo,sans-serif;color:#ffe0a6;text-shadow:0 2px 10px #000', CLBL[id]).className = 'ln';
  api.mk('div', 'left:0;top:404px;width:100%;height:30px;justify-content:center;direction:ltr;font:800 21px/30px Cairo,sans-serif;color:#ffd27a', (carIdx + 1) + ' / 9').className = 'ln';
  api.mk('div', 'left:0;top:440px;width:100%;height:26px;justify-content:center;font:600 16px/26px Cairo,sans-serif;color:#c9b89c', best == null ? 'لم تسابق بعد' : 'أفضل زمن ' + fmt(best)).className = 'ln';
  api.mk('div', 'left:0;top:22px;width:' + (W - 84) + 'px;height:52px;justify-content:flex-end;direction:ltr;font:800 20px/52px Cairo,sans-serif;color:#ffd27a', arG(stCoins())).className = 'ln';
  const arrow = (left, dir, path) => {
    const b = api.mk('button', 'left:' + left + 'px;top:206px;width:68px;height:68px;border-radius:50%;background:rgba(10,10,12,.92);box-shadow:inset 0 0 0 3px rgba(255,190,90,.85),0 0 22px rgba(255,60,60,.45);z-index:3');
    b.className = 'bb';
    b.innerHTML = '<svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="#ffd27a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>';
    b.onclick = () => { sfx('click'); carIdx = (carIdx + dir + 9) % 9; carBrowse = carIdx; scrClose(); openCars(); };
  };
  arrow(12, 1, 'M9 5l7 7-7 7');
  arrow(W - 80, -1, 'M15 5l-7 7 7 7');
  const pick = api.mk('button', 'left:24px;top:498px;width:' + (W - 48) + 'px;height:66px;font:800 19px/1 Cairo,sans-serif;border-radius:16px;z-index:3');
  pick.className = 'bb ' + (id === S.env ? 'dark' : 'red');
  pick.textContent = id === S.env ? 'عربيتك الحالية' : 'اختر هذه العربية';
  pick.onclick = () => { sfx('click'); audioInit(); carBrowse = -1; if (id === S.env) { scrClose(); return; } S.env = id; saveS(); buildMenu(); if (APPLIED !== id) setEnv(id); scrClose(); };
}
function openCars() {
  scrOpenFn = openCars;
  const L = CARLIST;
  if (carBrowse < 0) carBrowse = Math.max(0, L.indexOf(S.env));
  carIdx = carBrowse;
  const s = scrStage('racing/ui/garage-art-v2.webp', 1280, 720, '', true, openCarsPortrait);
  if (s.portrait) return;
  const id = L[carIdx], best = bestAll()[id];
  const pic = s.mk('img', 'left:398px;top:288px;width:484px;height:280px;object-fit:contain;pointer-events:none;filter:drop-shadow(0 16px 22px rgba(0,0,0,.8))');
  pic.src = 'racing/env/cars/' + id + '-v2.webp'; pic.alt = '';
  s.mk('div', 'left:395px;top:580px;width:478px;height:36px;justify-content:center;font:800 27px/36px Cairo,sans-serif;color:#ffe0a6;text-shadow:0 2px 10px #000', CLBL[id]).className = 'ln';
  s.mk('div', 'left:395px;top:618px;width:360px;height:24px;justify-content:flex-start;direction:ltr;font:600 14px/24px Cairo,sans-serif;color:#c9b89c', (carIdx + 1) + ' / 9').className = 'ln';
  s.mk('div', 'left:513px;top:618px;width:360px;height:24px;justify-content:flex-end;font:600 14px/24px Cairo,sans-serif;color:#c9b89c', best == null ? 'لم تسابق بعد' : 'أفضل زمن ' + fmt(best)).className = 'ln';
  s.mk('div', 'left:1096px;top:24px;width:148px;height:52px;justify-content:flex-end;direction:ltr;font:800 19px/52px Cairo,sans-serif;color:#ffd27a', arG(stCoins())).className = 'ln';
  const arrow = (left, dir, path) => {
    const b = s.mk('button', 'left:' + left + 'px;top:414px;width:58px;height:58px;border-radius:50%;background:rgba(10,10,12,.88);box-shadow:inset 0 0 0 2px rgba(255,190,90,.5),0 0 18px rgba(255,60,60,.35)');
    b.className = 'bb';
    b.innerHTML = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="#ffd27a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>';
    b.onclick = () => { sfx('click'); carIdx = (carIdx + dir + 9) % 9; carBrowse = carIdx; scrClose(); openCars(); };
  };
  arrow(374, 1, 'M9 5l7 7-7 7');
  arrow(926, -1, 'M15 5l-7 7 7 7');
  const pick = s.mk('button', 'left:895px;top:586px;width:290px;height:64px');
  pick.className = 'bb ' + (id === S.env ? 'dark' : 'red');
  pick.textContent = id === S.env ? 'عربيتك الحالية' : 'اختر هذه العربية';
  pick.onclick = () => {
    sfx('click'); audioInit();
    if (id === S.env) { scrClose(); return; }
    S.env = id; saveS(); buildMenu(); if (APPLIED !== id) setEnv(id);
    scrClose();
  };
  /* the way out is a button he can see: a gold ring with the same cross every other screen uses, and the
     word beside it. It used to be a transparent rectangle with no glyph, which is why he could not find it. */
  const back = s.mk('button', 'left:20px;top:12px;width:88px;height:88px;border-radius:50%;border:0;cursor:pointer;background:radial-gradient(circle at 42% 36%,rgba(255,214,106,.30),rgba(10,10,12,.92) 62%);box-shadow:inset 0 0 0 3px rgba(255,190,90,.75),0 6px 20px rgba(0,0,0,.6);z-index:7');
  back.className = 'bb'; back.setAttribute('aria-label', 'رجوع');
  back.innerHTML = '<svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="#ffd27a" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  back.onclick = () => { sfx('click'); scrClose(); };
  s.mk('div', 'left:114px;top:40px;width:110px;height:32px;display:flex;align-items:center;font:800 20px/32px Cairo,sans-serif;color:#ffd27a;text-shadow:0 2px 8px #000;pointer-events:none;z-index:7', 'رجوع');
}

/* ---------- championship: three rounds, real progress, saved ---------- */
const CHROUNDS = [['egypt', 'الجولة ١ · مصر', 300], ['saudi', 'الجولة ٢ · السعودية', 400], ['uae', 'الجولة ٣ · الإمارات', 600]];
function openChampPortrait(api) {
  const W = innerWidth, c = getChamp();
  api.mk('div', 'inset:0;background:rgba(5,4,6,.55);backdrop-filter:blur(7px) saturate(.85)');
  const rowUi = (i, nm, rw, state, stxt) => {
    const y = 78 + i * 94;
    api.mk('div', 'left:16px;top:' + y + 'px;width:' + (W - 32) + 'px;height:86px;border-radius:18px;background:rgba(12,10,10,.62);box-shadow:inset 0 0 0 2px rgba(255,255,255,.13)');
    api.mk('div', 'left:170px;top:' + (y + 10) + 'px;width:' + (W - 186) + 'px;height:26px;justify-content:flex-end;white-space:nowrap;overflow:hidden;font:800 15px/26px Cairo,sans-serif;color:#f4e3c6', nm).className = 'ln';
    api.mk('div', 'left:170px;top:' + (y + 36) + 'px;width:' + (W - 186) + 'px;height:18px;justify-content:flex-end;font:600 12px/18px Cairo,sans-serif;color:#c9b89c', stxt).className = 'ln';
    const pct = state === 'done' ? 100 : state === 'now' ? 15 : 0;
    const tr = api.mk('div', 'left:170px;top:' + (y + 60) + 'px;width:' + (W - 186) + 'px;height:14px'); tr.className = 'track';
    const fl = document.createElement('div'); fl.className = 'fill'; fl.style.width = pct + '%'; tr.appendChild(fl);
    if (rw != null) { const co = api.mk('div', 'left:112px;top:' + (y + 18) + 'px;width:50px;height:50px'); co.className = 'coin';
      co.innerHTML = '<b style="font:800 15px/1 Cairo,sans-serif">' + rw + '</b><span style="font:600 8px/1 Cairo,sans-serif;opacity:.8">عملة</span>'; }
    return api.mk('button', 'left:16px;top:' + (y + 18) + 'px;width:88px;height:50px;font:800 16px/1 Cairo,sans-serif;border-radius:14px;z-index:3');
  };
  /* no cup button here: the cup is entered from the menu's #cupBtn only */
  CHROUNDS.forEach((r, i) => {
    const state = i < c.round ? 'done' : i === c.round ? 'now' : 'locked';
    const stxt = state === 'done' ? 'مكتملة' : state === 'now' ? 'الجولة الحالية' : 'مقفولة';
    const b = rowUi(i, r[1], r[2], state, stxt);
    b.className = 'bb ' + (state === 'now' ? 'red' : 'off');
    b.textContent = state === 'done' ? 'تم' : state === 'now' ? 'ابدأ' : 'مقفول';
    b.onclick = () => { if (state !== 'now') return; sfx('click'); audioInit(); S.env = r[0]; saveS(); buildMenu(); champRace = true; champRoundAt = i; scrClose(); if (APPLIED !== r[0]) setEnv(r[0]); startGame(); };
  });
  { const allDone = c.round >= 3, b = rowUi(3, 'مكافأة إتمام البطولة', 1000, allDone ? (c.paid ? 'done' : 'now') : 'locked', allDone ? (c.paid ? 'تم الاستلام' : 'جاهزة للاستلام') : 'أكمل الجولات الثلاث');   /* the server pays 1000 for champ:done; the label used to promise 2000 */
    b.className = 'bb ' + (allDone && !c.paid ? 'gold' : 'off');
    b.textContent = c.paid ? 'تم' : allDone ? 'استلم' : 'مقفول';
    b.onclick = () => { if (!allDone || c.paid) return; sfx('click'); c.paid = true; walletCommit({ champ: c }); if (window.EARN) EARN.bonus('champ:done'); scrClose(); openChamp(); }; }
  { const b = rowUi(4, 'ابدأ البطولة من جديد', null, 'reset', 'من الجولة الأولى');
    b.className = 'bb ' + (c.round === 0 && !c.paid ? 'off' : 'dark');
    b.textContent = 'إعادة';
    b.onclick = () => { if (c.round === 0 && !c.paid) return; sfx('click'); setChamp({ round: 0, paid: false }); scrClose(); openChamp(); }; }
}
/* ---------- Arab Cup: elimination, 9 cars down to 5, saved in localStorage ---------- */
const CUP_LADDER = [['jordan', 0, 2], ['kuwait', 0, 2], ['saudi', 1, 3], ['uae', 1, 3], ['egypt', 2, 4]];   // [country road, level 0/1/2, laps]
const CUP_ALL = ['egypt', 'saudi', 'uae', 'qatar', 'kuwait', 'palestine', 'morocco', 'jordan', 'lebanon'];
const CUP_PAY = [60, 90, 140, 200], CUP_CHAMP = 3000, CUP_CHAMP_GEMS = 25, CUP_CONS = 500;   // base amounts; the server scales them by the strength setting
/* the server pays from one of four levels, not from two dials: hardcore is its own level, so it replaces the chip */
const cupLevel = (o) => (!o ? 'ordinary' : o.hardcore ? 'hardcore' : o.strength === 'danger' ? 'danger' : o.strength === 'strong' ? 'strong' : 'ordinary');
const cupMul = (o) => ({ ordinary: 1, strong: 1.5, danger: 2, hardcore: 3 })[cupLevel(o)];
const arN = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
const arG = (n) => { try { return arN(Number(n).toLocaleString('en-US')).replace(/,/g, '\u066c'); } catch (e) { return arN(n); } };
const cupLabel = (id) => (ENVS[id] && ENVS[id].label) || id;
function cupGet() { try { const o = JSON.parse(localStorage.getItem('ar-cup') || 'null'); return o && o.v === 1 ? o : null; } catch (e) { return null; } }
function cupSave(o) { try { localStorage.setItem('ar-cup', JSON.stringify(o)); } catch (e) { } }
function cupNew(strength, hardcore) {
  const plate = CUP_ALL.indexOf(S.env) >= 0 ? S.env : 'egypt';
  const alive = CUP_ALL.filter((k) => k !== plate), u = {}; alive.forEach((k) => { u[k] = Math.random(); });
  return { v: 1, round: 0, alive, u, plate, strength, hardcore: !!hardcore, tokenUsed: false, status: 'between', placed: 0, run: null, prev: { env: S.env, diff: S.diff, laps: S.laps, lapsUser: S.lapsUser || 0 } };
}
/* a rival keeps one strength for the whole cup; the level of the round, the round number and the strength setting lift it */
function cupSkill(o, id) {
  const D = DIFF[CUP_LADDER[o.round][1]], off = (o.hardcore || o.strength === 'danger') ? 0.03 : o.strength === 'strong' ? 0.015 : 0;   /* hardcore pays x3, so it also fields danger-strength rivals */
  /* everything above 1.0 was discarded by speedMul's min(1, ...) on every straight, so it bought nothing.
     The cup's extra bite goes where it actually has an effect: harder defence and fewer mistakes. */
  return Math.min(1, D.skill[0] + (o.u[id] || 0) * (D.skill[1] - D.skill[0]) + o.round * 0.02 + off);
}
function cupRestore() {
  CUPRUN = null; CUP_RB = null; const o = cupGet(); if (!o || !o.prev) return;
  S.diff = o.prev.diff; S.laps = o.prev.laps; S.lapsUser = o.prev.lapsUser; S.env = o.prev.env; saveS(); makeTrackData();
  if (APPLIED === S.env) buildTrack(); else setEnv(S.env);
}
function cupClose() { const e = document.getElementById('cupOv'); if (e) e.remove(); }
function cupStartRound() {
  const o = cupGet(); if (!o || o.status === 'over') return;
  /* two rounds can never complete inside the same second: a round that just finished holds the next start
     off until a second has passed, so its race and the next race cannot land on the server together */
  const since = o.doneAt ? Date.now() - o.doneAt : 9e9;
  if (since < 1050) { setTimeout(cupStartRound, 1050 - since); return; }
  const L = CUP_LADDER[o.round];
  o.status = 'racing'; cupSave(o); CUPRUN = o; CUP_RB = null;   /* the [1,1] pin turned the band off entirely for danger strength, which is the opposite of what a hard cup needs */
  S.diff = L[1]; S.laps = L[2]; S.lapsUser = 1; S.env = L[0]; saveS(); makeTrackData(); if (APPLIED === L[0]) buildTrack();
  cupClose(); $('#results').classList.remove('on'); champRace = false; sfx('click'); audioInit(); startGame();
}
const cupEarn = (fn, a) => { try { if (window.EARN && typeof EARN[fn] === 'function') return Promise.resolve(EARN[fn].apply(EARN, a)).catch(() => null); } catch (e) { } return Promise.resolve(null); };
function cupAfterRace(rk, me, raceP) {
  const o = CUPRUN; if (!o) return; const r = o.round, fin = r === CUP_LADDER.length - 1, last = rk[rk.length - 1]; let res = 'next', out = null;
  if (fin) { res = 'done'; o.placed = me; o.status = 'over'; }
  else if (last === player) { if (!o.hardcore && !o.tokenUsed) { res = 'retry'; o.tokenUsed = true; o.status = 'between'; } else { res = 'out'; o.status = 'over'; o.placed = 0; } }
  else { out = last; o.alive = o.alive.filter((k) => k !== last.cupId); o.round = r + 1; o.status = 'between'; }
  o.doneAt = Date.now();   /* stamped on the round that just finished, so the next one cannot start inside the same second */
  cupSave(o); CUPRUN = o;
  /* the server pays: each of the four elimination rounds through earn_cup_round, the final through earn_cup_finish.
     earn.js drains the race queue first, so the race row the claim checks for is already recorded. */
  const run = o.run; let pay = null;
  if (run && res === 'next') pay = cupEarn('cupRound', [run, r + 1, raceP]);
  else if (run && res === 'done') pay = cupEarn('cupFinish', [run, raceP]);   /* the champion takes the cup, the runner-up the consolation; the server decides which */
  cupResScreen(o, res, rk, me, out, r, pay);
}
function cupCss() {
  if (document.getElementById('cupCss')) return; const s = document.createElement('style'); s.id = 'cupCss';
  s.textContent = '#cupOv{position:fixed;inset:0;z-index:99990;background:radial-gradient(120% 90% at 50% 0,#4a0f14 0,#1a0709 55%,#0b0405 100%);color:#f4e3c6;direction:rtl;font-family:Cairo,Tahoma,sans-serif;overflow:auto;-webkit-overflow-scrolling:touch}'
    + '#cupOv .wrap{min-height:100%;display:flex;gap:28px;align-items:center;justify-content:center;padding:18px max(18px,env(safe-area-inset-left)) 18px max(18px,env(safe-area-inset-right))}'
    + '#cupOv .side{width:270px;flex:0 0 auto;text-align:center}#cupOv .main{flex:1 1 auto;max-width:760px;min-width:0}'
    + '#cupOv h1{font:800 30px/1.2 Cairo,Tahoma;color:#f3c969;text-shadow:0 2px 14px #000;text-align:center}#cupOv .sub{font:600 14px/1.5 Cairo,Tahoma;color:#c9b89c;text-align:center;margin:4px 0 12px}'
    + '#cupOv .r{display:flex;align-items:center;gap:12px;min-height:54px;margin-bottom:8px;padding:6px 14px;border-radius:15px;background:rgba(12,10,10,.62);box-shadow:inset 0 0 0 2px rgba(255,255,255,.13);font:700 16px Cairo,Tahoma}'
    + '#cupOv .r.now{box-shadow:inset 0 0 0 3px #f3c969,0 0 20px rgba(243,201,105,.35);background:rgba(60,12,16,.8)}#cupOv .r.lock{opacity:.55}#cupOv .r.done{opacity:.8}#cupOv .r.out{background:rgba(120,10,16,.55);box-shadow:inset 0 0 0 2px #e3262f;opacity:.9}#cupOv .r.out .nm{text-decoration:line-through}'
    + '#cupOv .n{width:34px;height:34px;flex:0 0 auto;border-radius:50%;background:#7a1119;display:flex;align-items:center;justify-content:center;font:800 17px Cairo}#cupOv .now .n{background:#f3c969;color:#2a0b0e}'
    + '#cupOv .sp{flex:1}#cupOv .pill{padding:3px 11px;border-radius:12px;font:700 12px Cairo;background:rgba(255,255,255,.1);white-space:nowrap}#cupOv .d0{background:#2e6b3a}#cupOv .d1{background:#a2651a}#cupOv .d2{background:#9d1420}#cupOv .cars{font:600 12px Cairo;color:#c9b89c;white-space:nowrap}#cupOv .ok{color:#8be08b;font:800 13px Cairo}#cupOv .no{color:#ff8b8b;font:800 13px Cairo}'
    + '#cupOv .btn{display:block;width:100%;height:54px;margin-top:10px;border:0;border-radius:15px;background:linear-gradient(#e3262f,#9d1420);color:#fff;font:800 20px Cairo,Tahoma;box-shadow:0 6px 18px #000a;cursor:pointer}#cupOv .btn.alt{background:#23201f;color:#f0d9b4;box-shadow:inset 0 0 0 2px rgba(255,190,90,.45);height:46px;font-size:16px}'
    + '#cupOv .chips{display:flex;gap:6px;justify-content:center;margin:6px 0}#cupOv .chip{padding:7px 12px;border-radius:12px;border:0;background:#23201f;color:#c9b89c;font:700 14px Cairo;box-shadow:inset 0 0 0 2px rgba(255,255,255,.12);cursor:pointer}#cupOv .chip.on{background:#7a1119;color:#fff3d6;box-shadow:inset 0 0 0 2px #f3c969}'
    + '#cupOv .lb{font:700 13px Cairo;color:#f3c969;margin-top:8px}#cupOv .note{font:600 11px/1.5 Cairo;color:#9d8f78;text-align:center;margin-top:8px}'
    + '@media (max-height:640px) and (orientation:landscape){#cupOv .rs .r{min-height:34px!important;margin-bottom:3px!important;padding:2px 12px}#cupOv .rs .n{width:24px!important;height:24px!important;font-size:12px!important}#cupOv h1{font-size:24px}#cupOv .sub{font-size:13px}#cupOv .lb{margin-top:4px}#cupOv .note{margin-top:2px}#cupOv .tro{width:120px!important}#cupOv .btn{height:46px;margin-top:6px}#cupOv .sub{margin:2px 0 6px}#cupOv .r{min-height:48px;margin-bottom:6px}}'
    + '@media (orientation:portrait),(max-width:760px){#cupOv .wrap{flex-direction:column;gap:10px;justify-content:flex-start}#cupOv .side{width:100%;max-width:420px}#cupOv .main{width:100%}#cupOv .tro{width:130px!important}}';
  document.head.appendChild(s);
  s.textContent += '#cupOv .r{display:grid;grid-template-columns:auto 1fr auto auto;grid-template-rows:auto auto;column-gap:10px;row-gap:2px;align-items:center;min-height:54px}'
    + '#cupOv .r .n{grid-column:1;grid-row:1 / span 2}'
    + '#cupOv .r .nm{grid-column:2 / span 3;grid-row:1;display:block;font-weight:900;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '#cupOv .r .nm b{font-weight:900}'
    + '#cupOv .r .sp{display:none}'
    + '#cupOv .r .cars{grid-column:2;grid-row:2;justify-self:start}'
    + '#cupOv .r .pill{grid-row:2;justify-self:end}'
    + '#cupOv .r .pill.d0,#cupOv .r .pill.d1,#cupOv .r .pill.d2{grid-column:3}'
    + '#cupOv .r .pill:not(.d0):not(.d1):not(.d2){grid-column:4}'
    + '#cupOv .r .n{background:#a01522;color:#fff;font-weight:900;box-shadow:inset 0 0 0 2px rgba(255,230,180,.5)}'
    + '#cupOv .r.lock .n{background:#a01522;color:#fff;box-shadow:inset 0 0 0 2px rgba(255,230,180,.5)}'
    + '#cupOv .r.done .n{background:#1f6b32;color:#fff}';

}
const CUP_TROPHY = '<svg class="tro" viewBox="0 0 200 220" width="200" style="display:block;margin:0 auto"><defs><linearGradient id="cpg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0b0"/><stop offset=".5" stop-color="#f3c969"/><stop offset="1" stop-color="#a8761a"/></linearGradient></defs><path d="M50 20h100v50c0 38-24 62-50 62S50 108 50 70z" fill="url(#cpg)" stroke="#6b4710" stroke-width="3"/><path d="M50 34H20c0 34 14 50 36 56M150 34h30c0 34-14 50-36 56" fill="none" stroke="url(#cpg)" stroke-width="9"/><rect x="92" y="130" width="16" height="36" fill="url(#cpg)"/><rect x="62" y="166" width="76" height="14" rx="4" fill="url(#cpg)"/><rect x="50" y="180" width="100" height="22" rx="5" fill="#5a0d14" stroke="#f3c969" stroke-width="2"/><text x="100" y="78" text-anchor="middle" font-size="40" fill="#7a1119" font-family="Cairo" font-weight="800">★</text></svg>';
const CUP_DN = ['سهل', 'صعب', 'صعب جدا'];
function cupShell(html) { cupCss(); cupClose(); const e = document.createElement('div'); e.id = 'cupOv'; e.innerHTML = html; document.body.appendChild(e); return e; }
function cupLadderHtml(o, mul) {
  const m = mul || 1;
  return CUP_LADDER.map((L, i) => {
    const st = !o ? (i === 0 ? 'now' : 'lock') : i < o.round ? 'done' : i === o.round ? 'now' : 'lock';
    const pay = i === 4 ? '🏆 ' + arN(Math.round(CUP_CHAMP * m)) : arN(Math.round(CUP_PAY[i] * m));
    return '<div class="r ' + st + '"><div class="n">' + (st === 'done' ? '✓' : arN(i + 1)) + '</div><span class="nm"><b>' + (i === 4 ? 'النهائي' : cupLabel(L[0])) + '</b></span><span class="sp"></span><span class="cars">' + arN(9 - i) + ' سيارات · ' + arN(L[2]) + ' لفّات</span><span class="pill d' + L[1] + '">' + CUP_DN[L[1]] + '</span><span class="pill" style="color:#ffd27a">' + pay + ' عملة</span></div>';
  }).join('');
}
function openCup() {
  scrClose(true); let o = cupGet(); const active = o && o.status !== 'over'; let strength = (o && o.strength) || 'normal', hard = !!(o && o.hardcore);
  const drawE = () => {
    const m = cupMul(active ? o : { strength: strength, hardcore: hard });
    const last = o && o.status === 'over' ? '<div class="lb">آخر بطولة: ' + (o.placed === 1 ? 'بطل كأس العرب 🏆' : o.placed > 1 ? 'المركز ' + arN(o.placed) + ' في النهائي' : 'خرجت في الجولة ' + arN(o.round + 1)) + '</div>' : '';
    const settings = active ? '<div class="lb">' + (o.strength === 'danger' ? 'خطر' : o.strength === 'strong' ? 'قوي' : 'عادي') + ' · ' + (o.hardcore ? 'هاردكور · بدون فرصة ثانية' : o.tokenUsed ? 'الفرصة الثانية مستخدمة' : 'فرصة ثانية: ١') + '</div>'
      : '<div class="lb">قوة المنافسين</div><div class="chips">' + [['normal', 'عادي'], ['strong', 'قوي'], ['danger', 'خطر']].map((x) => '<button class="chip' + (strength === x[0] ? ' on' : '') + '" data-s="' + x[0] + '">' + x[1] + '</button>').join('') + '</div>'
      + '<div class="chips"><button class="chip' + (hard ? ' on' : '') + '" data-h="1">هاردكور: بدون فرصة ثانية</button></div>';
    const e = cupShell('<div class="wrap"><div class="side">' + CUP_TROPHY + '<h1 style="font-size:24px;margin-top:6px">بطولة كأس العرب</h1><div class="sub">٩ سيارات · الأخير يخرج كل جولة · آخر ٥ في النهائي</div>' + last + settings
      + '<button class="btn" id="cupGo">' + (active ? 'تابع · الجولة ' + arN(o.round + 1) : 'ابدأ البطولة') + '</button>' + (active ? '<button class="btn alt" id="cupReset">إنهاء البطولة</button>' : '') + '<button class="btn alt" id="cupBack">رجوع</button></div>'
      + '<div class="main">' + cupLadderHtml(active ? o : null, m) + '<div class="note">المكافآت تُضاف لحسابك من السيرفر بعد كل جولة · النهائي: ' + arN(Math.round(CUP_CHAMP * m)) + ' للبطل و ' + arN(Math.round(CUP_CONS * m)) + ' للوصيف</div></div></div>');
    e.querySelectorAll('[data-s]').forEach((b) => { b.onclick = () => { sfx('click'); strength = b.dataset.s; drawE(); }; });
    const hb = e.querySelector('[data-h]'); if (hb) hb.onclick = () => { sfx('click'); hard = !hard; drawE(); };
    e.querySelector('#cupBack').onclick = () => { sfx('click'); cupClose(); if (cupBackTo === 'menu') cupBackTo = 'champ'; else openChamp(); };
    const rs = e.querySelector('#cupReset'); if (rs) rs.onclick = () => { sfx('click'); cupRestore(); try { localStorage.removeItem('ar-cup'); } catch (x) { } o = null; openCup(); };
    e.querySelector('#cupGo').onclick = () => {
      if (!active) { o = cupNew(strength, hard); cupSave(o); cupEarn('cupStart', [cupLevel(o)]).then((r) => { const c = cupGet(); if (c && r && r.ok && r.run) { c.run = r.run; cupSave(c); if (CUPRUN) CUPRUN.run = r.run; } }); }
      cupStartRound();
    };
  };
  drawE();
}
function cupResScreen(o, res, rk, me, out, r, pay) {
  const left = o.alive.length + 1;
  const title = res === 'done' ? (me === 1 ? 'بطل كأس العرب! 🏆' : 'انتهت البطولة · المركز ' + arN(me)) : res === 'out' ? 'خرجت من البطولة' : res === 'retry' ? 'آخر مكان · خرجت من الجولة' : 'نجوت من الجولة ' + arN(r + 1);
  const sub = res === 'done' ? 'النهائي · ' + arN(rk.length) + ' سيارات' : res === 'out' ? 'وصلت للجولة ' + arN(r + 1) + ' من ٥' : res === 'retry' ? 'معاك فرصة ثانية واحدة · أعد نفس الجولة' : (out ? 'خرجت: ' + out.name + ' · ' : '') + 'الجولة ' + arN(r + 2) + ' · ' + arN(left) + ' سيارات · المنافسون أقوى';
  const reward = (res === 'next' || res === 'done') ? '<div class="lb" id="cupPay">' + (pay ? 'جارٍ احتساب المكافأة من السيرفر…' : '') + '</div>' : '';
  const rows = rk.map((c, k) => { const isOut = c === out || (res === 'out' && c === player) || (res === 'retry' && c === player); return '<div class="r' + (c.human ? ' now' : '') + (isOut ? ' out' : '') + '" style="min-height:40px;margin-bottom:5px"><div class="n" style="width:28px;height:28px;font-size:14px">' + arN(k + 1) + '</div><span class="nm">' + (c.human ? 'أنت' : c.name) + '</span><span class="sp"></span>' + (isOut ? '<span class="no">خرج</span>' : res === 'done' ? '' : '<span class="ok">تأهل</span>') + '</div>'; }).join('');
  const e = cupShell('<div class="wrap"><div class="main"><h1>' + title + '</h1><div class="sub">' + sub + '</div><div class="rs">' + rows + '</div>' + reward + '</div><div class="side">' + CUP_TROPHY
    + '<button class="btn" id="cupNext">' + (res === 'next' ? 'الجولة التالية' : res === 'retry' ? 'أعد الجولة' : 'رجوع للبطولة') + '</button><button class="btn alt" id="cupExit">القائمة</button></div></div>');
  if (pay) pay.then((ans) => {
    const el = e.querySelector('#cupPay'); if (!el) return;
    if (!ans) { el.textContent = 'لم يصل رد السيرفر'; return; }
    if (ans.dup) { el.textContent = 'هذه المكافأة محسوبة في حسابك بالفعل'; return; }
    if (!ans.ok) { el.innerHTML = '<span class="no">لم تُحتسب هذه المكافأة</span><div class="note">' + (ans.err === 'no-race' ? 'سباق هذه الجولة لم يصل للسيرفر' : ans.err === 'offline' ? 'تعذّر الاتصال بالسيرفر' : 'رفض السيرفر الاحتساب') + '</div>'; return; }
    const what = res === 'done' ? (me === 1 ? 'الكأس' : 'مكافأة الوصيف') : 'مكافأة الجولة';
    el.innerHTML = what + ': <span style="color:#8be08b">+' + arN(ans.coins) + ' عملة' + (ans.gems > 0 ? ' و ' + arN(ans.gems) + ' جوهرة' : '') + '</span><div class="note">أُضيفت لحسابك من السيرفر</div>';
  });
  const nx = e.querySelector('#cupNext');
  /* the next round cannot start until this round's claim has been answered, which is what stopped round two
     from slipping past unpaid when two races landed together */
  let canGo = !pay;
  nx.onclick = () => { if (!canGo) return; sfx('click'); if (res === 'next' || res === 'retry') cupStartRound(); else { cupClose(); cupRestore(); toMenu(); openCup(); } };
  if (pay) {
    const label = nx.textContent; nx.disabled = true; nx.style.opacity = '.65'; nx.textContent = 'جارٍ احتساب المكافأة…';
    const free = () => { canGo = true; nx.disabled = false; nx.style.opacity = ''; nx.textContent = label; };
    pay.then(free, free);
    setTimeout(free, 12000);   /* a silent server must not lock him out of the next round */
  }
  e.querySelector('#cupExit').onclick = () => { sfx('click'); cupClose(); cupRestore(); toMenu(); };
}

function openChamp() {
  scrOpenFn = openChamp;
  const s = scrStage('racing/screens/challenges.jpg', 1280, 720, 'البطولة', false, openChampPortrait);
  if (s.portrait) return;
  /* no cup button here: the cup is entered from the menu's #cupBtn only */
  const c = getChamp();
  const rowUi = (i, nm, rw, state) => {
    const y0 = 192 + 96 * i;
    s.mk('div', 'left:420px;top:' + (y0 - 44) + 'px;width:356px;height:20px;justify-content:flex-end;font:700 15px/20px Cairo,sans-serif;color:#f4e3c6', nm).className = 'ln';
    const pct = state === 'done' ? 100 : state === 'now' ? 15 : 0;
    const stxt = state === 'done' ? 'مكتملة' : state === 'now' ? 'الجولة الحالية' : state === 'reset' ? 'يعيد من الجولة الأولى' : 'مقفولة';
    s.mk('div', 'left:470px;top:' + (y0 - 20) + 'px;width:300px;height:15px;justify-content:flex-start;font:600 12px/15px Cairo,sans-serif;color:#c9b89c', stxt).className = 'ln';
    const tr = s.mk('div', 'left:468px;top:' + (y0 + 4) + 'px;width:302px;height:16px'); tr.className = 'track';
    const fl = document.createElement('div'); fl.className = 'fill'; fl.style.width = pct + '%'; tr.appendChild(fl);
    const co = s.mk('div', 'left:797px;top:' + (y0 - 33) + 'px;width:66px;height:66px'); co.className = 'coin';
    co.innerHTML = '<b style="font:800 17px/1 Cairo,sans-serif">' + (rw == null ? '—' : rw) + '</b><span style="font:600 9px/1 Cairo,sans-serif;opacity:.8">' + (rw == null ? '' : 'عملة') + '</span>';
    return s.mk('button', 'left:868px;top:' + (y0 - 24) + 'px;width:148px;height:48px');
  };
  CHROUNDS.forEach((r, i) => {
    const state = i < c.round ? 'done' : i === c.round ? 'now' : 'locked';
    const b = rowUi(i, r[1], r[2], state);
    b.className = 'bb ' + (state === 'now' ? 'red' : 'off');
    b.textContent = state === 'done' ? 'تم' : state === 'now' ? 'ابدأ' : 'مقفول';
    b.onclick = () => {
      if (state !== 'now') return;
      sfx('click'); audioInit();
      S.env = r[0]; saveS(); buildMenu();
      champRace = true; champRoundAt = i;
      scrClose();
      if (APPLIED !== r[0]) setEnv(r[0]);
      startGame();
    };
  });
  { const allDone = c.round >= 3, b = rowUi(3, 'مكافأة إتمام البطولة', 1000, allDone ? (c.paid ? 'done' : 'now') : 'locked');
    b.className = 'bb ' + (allDone && !c.paid ? 'gold' : 'off');
    b.textContent = c.paid ? 'تم' : allDone ? 'استلم' : 'مقفول';
    b.onclick = () => { if (!allDone || c.paid) return; sfx('click'); c.paid = true; walletCommit({ champ: c }); if (window.EARN) EARN.bonus('champ:done'); scrClose(); openChamp(); };
  }
  { const b = rowUi(4, 'ابدأ البطولة من جديد', null, 'reset');
    b.className = 'bb ' + (c.round === 0 && !c.paid ? 'off' : 'dark');
    b.textContent = 'إعادة';
    b.onclick = () => { if (c.round === 0 && !c.paid) return; sfx('click'); setChamp({ round: 0, paid: false }); scrClose(); openChamp(); };
  }
}

/* ---------- the five cosmetics: bought in the garage, worn on his car ---------- */
/* these three are sold but cannot be drawn on the car in this build: cosApply recolours material names that only exist
   in ferrari.glb, which the race never loads, and the car on the road is a photo with the 3D body hidden. Off the shelf
   until the car can show them. Nothing else is touched: ownership, worn flags, prices and the database stay as they are,
   and emptying the set below puts them back on sale. */
const COS_OFF_SHELF = { livery: 1, rim: 1, tint: 1 };
const COS = [['livery', 'بدنة خاصة', 600], ['rim', 'جنوط ذهبية', 250], ['tint', 'تظليل زجاج', 200], ['plate', 'لوحة معدنية', 150], ['neon', 'إضاءة أرضية', 400]].filter((r) => !COS_OFF_SHELF[r[0]]);
let garMode = 'upg';
function cosAll() { try { const o = JSON.parse(localStorage.getItem('ar-cos') || '{}') || {}; o.owned = o.owned || {}; o.worn = o.worn || {}; return o; } catch (e) { return { owned: {}, worn: {} }; } }
function cosSave(o) { localStorage.setItem('ar-cos', JSON.stringify(o)); }
function cosGlowTex() { // the ground light: a real falloff, so it can never read as a white panel
  if (cosGlowTex._t) return cosGlowTex._t;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 6, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; cosGlowTex._t = t; return t;
}
function cosPlateTex() {
  if (cosPlateTex._t) return cosPlateTex._t;
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#0b0b10'; g.fillRect(0, 0, 256, 64);
  g.strokeStyle = '#f4c56f'; g.lineWidth = 6; g.strokeRect(3, 3, 250, 58);
  g.fillStyle = '#f4c56f'; g.font = 'bold 34px Cairo, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const code = { egypt: 'EG', saudi: 'SA', uae: 'AE', qatar: 'QA', kuwait: 'KW', jordan: 'JO', morocco: 'MA', palestine: 'PS', lebanon: 'LB' }[S.env] || 'AR';
  g.fillText(code + ' 82', 128, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; cosPlateTex._t = t; return t;
}
function cosApply(root, W) {
  if (!root) return;
  if (!W) W = cosAll().worn;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const arr = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of arr) {
      if (!m || !m.name) continue; const n = m.name;
      if (n === 'Body_Color' && W.livery) { m.color.setHex(0x17171d); m.metalness = 0.9; m.roughness = 0.16; if (m.clearcoat !== undefined) m.clearcoat = 1; }
      else if (W.rim && /^(metal_chrome|metal_gray|_0098_DodgerBlue)$/.test(n)) { m.color.setHex(0xe8b23c); m.metalness = 1; m.roughness = 0.2; }
      else if (W.tint && n === 'Glass_Gray') { m.color.setHex(0x0a0c14); m.metalness = 0.7; m.roughness = 0.06; }
    }
  });
  let ng = root.getObjectByName('cosNeon');
  if (!ng) {
    const mat = new THREE.MeshBasicMaterial({ map: cosGlowTex(), color: 0x2ad4ff, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });   // soft radial falloff, normal blending: an additive cyan panel read as a white rectangle
    ng = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 5.0), mat); ng.rotation.x = -Math.PI / 2; ng.position.y = 0.05; ng.name = 'cosNeon'; ng.renderOrder = 4; root.add(ng);
  }
  ng.visible = !!W.neon;
  let pl = root.getObjectByName('cosPlate');
  if (!pl) {
    const mat = new THREE.MeshBasicMaterial({ map: cosPlateTex(), transparent: true });
    pl = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.16), mat); pl.position.set(0, 0.62, -1.98); pl.rotation.y = Math.PI; pl.name = 'cosPlate'; root.add(pl);
  }
  pl.visible = !!W.plate;
}
function garList() { return garMode === 'upg' ? UPGR : COS; }
function garLevel(k) { return garMode === 'upg' ? upgGet(k) : (cosAll().owned[k] ? 1 : 0); }
function garLevelText(k, lv) { return garMode === 'upg' ? ('المستوى ' + lv + ' من 4') : (lv ? (cosAll().worn[k] ? 'شغّال' : 'مملوكة') : 'غير مملوكة'); }
function garPrice(k) {
  if (garMode === 'upg') { const u = UPGR.find((x) => x[0] === k); return u ? u[2][upgGet(k)] : undefined; }
  if (!window.EARN) return undefined;
  const it = EARN.state().items[k]; if (!it) return undefined;
  return cosAll().owned[k] ? undefined : it.prices[0];
}
/* the currency a price is quoted in comes from the server's item, not from a local table: a number with no unit asks
   the player to confirm a purchase without telling him what it costs, and gems and coins are not the same money */
function garUnit(k) {
  try { const it = window.EARN && EARN.state ? EARN.state().items[k] : null; if (it && it.currency === 'gems') return 'جوهرة'; if (it && it.currency === 'coins') return 'عملة'; } catch (e) { }
  return '';
}
function garBuyLabel(k) {
  if (garMode === 'upg') { const p = garPrice(k); return p === undefined ? 'أقصى مستوى' : 'تطوير'; }
  const c = cosAll(); if (!c.owned[k]) return 'شراء';
  return c.worn[k] ? 'خلع' : 'تلبيس';
}
let garErrSink = null;   /* set by whichever garage screen is on top, so a refusal is written where the player is looking */
function garBuy(k) {
  if (!window.EARN) return false;
  const p = garPrice(k);
  if (garMode === 'upg' && (p === undefined || stCoins() < p)) return false;
  if (garMode === 'cos' && p !== undefined && gemsGet() < p) return false;
  EARN.buy(k).then((r) => {
    if (!r.ok) { if (garErrSink) garErrSink(r.err || 'refused'); return; }
    if (garMode === 'upg') statAdd('upg');
    cosApply(player && player.root); cosApply(menuCar && menuCar.root); buildGarage();
  });
  return true;
}
const UPGR = [['tyres','الإطارات',[400,900,1800,3200]],['engine','المحرك',[500,1100,2200,4000]],['nitro','النيترو',[350,800,1600,2800]],['brakes','الفرامل',[300,700,1400,2400]],['chassis','الشاسيه',[450,1000,2000,3600]]];
function upgAll() { // one shared team garage for all nine cars; old per-car saves migrate to the highest level owned
  try {
    const a = JSON.parse(localStorage.getItem('ar-upg') || '{}') || {};
    if (a.team && typeof a.team === 'object') return a;
    const t = {}; let moved = false;
    for (const k in a) { if (k === 'team' || !a[k] || typeof a[k] !== 'object') continue; for (const c in a[k]) { const v = +a[k][c] || 0; if (!(c in t) || v > t[c]) t[c] = v; } moved = true; }
    if (moved) { a.team = t; localStorage.setItem('ar-upg', JSON.stringify(a)); }
    return a;
  } catch (e) { return {}; }
}
function upgGet(k) { const a = upgAll(); return (a.team && a.team[k]) || 0; }
function upgSet(k, v) { const a = upgAll(); a.team = a.team || {}; a.team[k] = v; localStorage.setItem('ar-upg', JSON.stringify(a)); }
function coinsGet() { return +(localStorage.getItem('ar-coins') || 0); }
function coinsSet(v) { localStorage.setItem('ar-coins', String(v)); const cv = $('#coinV'); if (cv) cv.textContent = v.toLocaleString('en-US'); const gg = $('#garCoins'); if (gg) gg.textContent = v.toLocaleString('en-US'); }
let garSel = 'tyres';
function buildGarage() {
  const box = $('#garSlots'); if (!box) return; box.innerHTML = '';
  UPGR.forEach(([k, nm, pr]) => { const lv = upgGet(k); const b = document.createElement('button'); b.className = 'gslot' + (k === garSel ? ' sel' : ''); b.dataset.s = k;
    for (let i2 = 0; i2 < 4; i2++) { const d = document.createElement('i'); d.className = 'p' + (i2 < lv ? ' on' : ''); b.appendChild(d); }
    b.onclick = () => { garSel = k; sfx('click'); buildGarage(); }; box.appendChild(b); });
  const cur = UPGR.find((u) => u[0] === garSel) || UPGR[0]; const lv = upgGet(cur[0]); const price = cur[2][lv];
  const nm = $('#garName'), lvl = $('#garLvl'), pv = $('#garPrice'), buy = $('#garBuy'), cc = $('#garCoins'), car = $('#garCar');
  if (nm) nm.textContent = cur[1];
  if (lvl) lvl.textContent = 'المستوى ' + lv + ' من 4';
  if (pv) pv.textContent = (garMode === 'cos' ? '◆ ' : '') + (price === undefined ? '—' : price.toLocaleString('en-US'));
  if (cc) cc.textContent = coinsGet().toLocaleString('en-US');
  if (buy) { const can = price !== undefined && coinsGet() >= price; buy.disabled = !can; buy.textContent = price === undefined ? 'أقصى مستوى' : 'تطوير'; }
  if (car) car.src = 'racing/env/cars/' + S.env + '-v2.webp';
}
/* ---------- garage on his art stage: slots, pips, price, upgrade ---------- */
function safeBottom() {   /* the real env(safe-area-inset-bottom): a phone with a home indicator reserves it */
  try {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:env(safe-area-inset-bottom);pointer-events:none;visibility:hidden';
    document.body.appendChild(d);
    const v = Math.round(d.getBoundingClientRect().height) || 0;
    d.remove();
    return v;
  } catch (e) { return 0; }
}
function openGaragePortrait(api) {
  const W = innerWidth, H = innerHeight;
  const price = (k) => garPrice(k);
  [['upg', 'تطوير'], ['cos', 'مظهر']].forEach((t, i) => {
    const on = garMode === t[0], bw = (W - 36) / 2;
    const b = api.mk('button', 'left:' + (16 + i * (bw + 4)) + 'px;top:104px;width:' + bw + 'px;height:44px;border-radius:14px;font:800 17px/1 Cairo,sans-serif;z-index:4' + (on ? ';color:#ffe6b0' : ';color:#cfcbc2'), t[1]);
    b.style.background = on ? 'rgba(255,196,80,.22)' : 'rgba(12,10,10,.62)';
    b.style.boxShadow = 'inset 0 0 0 2px ' + (on ? 'rgba(255,196,80,.95)' : 'rgba(255,255,255,.14)');
    b.onclick = () => { if (garMode === t[0]) return; garMode = t[0]; garSel = garList()[0][0]; sfx('click'); scrClose(); openGarage(); };
  });
  const top = 160, rowH = 60, gap = 7;   /* clear of the back button and the tab row above it */
  const LIST = garList(); if (!LIST.find((x) => x[0] === garSel)) garSel = LIST[0][0];
  LIST.forEach((u, i) => {
    const k = u[0], y = top + i * (rowH + gap), lv = garLevel(k);
    api.mk('div', 'left:16px;top:' + y + 'px;width:' + (W - 32) + 'px;height:' + rowH + 'px;border-radius:18px;background:rgba(12,10,10,.62);box-shadow:inset 0 0 0 2px ' + (k === garSel ? 'rgba(255,196,80,.95)' : 'rgba(255,255,255,.14)'));
    for (let j = 0; j < (garMode === 'upg' ? 4 : 0); j++) api.mk('div', 'left:' + (W - 32 - 20 - (3 - j) * 30) + 'px;top:' + (y + rowH / 2 - 11) + 'px;width:22px;height:22px;border-radius:50%;' + (j < lv ? 'background:radial-gradient(circle at 40% 35%,#ffe9a8,#c9921c);box-shadow:0 0 10px rgba(255,200,80,.9)' : 'background:rgba(0,0,0,.5);box-shadow:inset 0 0 0 2px #6d5c2c'));
    api.mk('div', 'left:26px;top:' + (y + rowH / 2 - 16) + 'px;width:' + (W - (garMode === 'cos' ? 60 : 200)) + 'px;height:32px;justify-content:flex-start;font:800 18px/32px Cairo,sans-serif;color:#fff;text-shadow:0 2px 6px #000', u[1]).className = 'ln';
    const b = api.mk('button', 'left:16px;top:' + y + 'px;width:' + (W - 32) + 'px;height:' + rowH + 'px;background:transparent;border:0;cursor:pointer;z-index:2');
    b.setAttribute('aria-label', u[1]);
    b.onclick = () => { if (garSel === k) return; garSel = k; sfx('click'); scrClose(); openGarage(); };
  });
  const cur = LIST.find((x) => x[0] === garSel) || LIST[0], lv = garLevel(cur[0]), pr = price(cur[0]);
  const carY = top + 5 * (rowH + gap) + 2;
  /* the bottom block is laid out from the bottom up, so a home-indicator inset moves the whole stack instead of pushing
     the button onto the item name. Before this the name and the level line sat at 701/735 under a button at 704. */
  const sb = safeBottom();
  const buyH = 56, buyBot = 36;
  const buyTop = Math.round(H - buyH - buyBot - sb);
  const lvTop = buyTop - 26, nmTop = lvTop - 34;
  const carH = Math.max(92, Math.min(150, nmTop - 12 - carY));
  const carW = Math.round(Math.min(310, carH * 1.6));   /* the art is 640x400: size the box to the art, so nothing is cropped and the tyres stay inside the frame */
  const carX = Math.round(W / 2 - carW / 2);
  api.mk('div', 'left:' + Math.round(W / 2 - carW * 0.53) + 'px;top:' + (carY + carH - 16) + 'px;width:' + Math.round(carW * 1.06) + 'px;height:26px;border-radius:50%;background:radial-gradient(ellipse at 50% 50%,rgba(0,0,0,.55),rgba(0,0,0,0) 78%);pointer-events:none;z-index:0');   /* the contact shadow reads as ground only when it runs past the tyres: it now passes the car box on both sides at .55 */
  const car = api.mk('img', 'left:' + carX + 'px;top:' + carY + 'px;width:' + carW + 'px;height:' + carH + 'px;object-fit:contain;pointer-events:none;z-index:1;filter:drop-shadow(0 10px 18px rgba(0,0,0,.6))');
  car.src = 'racing/env/cars/' + S.env + '-v2.webp'; car.alt = '';
  api.mk('div', 'left:0;top:' + nmTop + 'px;width:100%;height:30px;justify-content:center;font:800 20px/30px Cairo,sans-serif;color:#fff;text-shadow:0 2px 6px #000', cur[1]).className = 'ln';
  api.mk('div', 'left:0;top:' + lvTop + 'px;width:100%;height:22px;justify-content:center;font:' + (garMode === 'cos' ? '800 16px' : '700 14px') + '/22px Cairo,sans-serif;color:' + (garMode === 'cos' ? '#f4e3c6' : '#cfcbc2') + '', garLevelText(cur[0], lv)).className = 'ln';
  const by = buyTop;
  const buy = api.mk('button', 'left:16px;top:' + by + 'px;width:' + (W - 32) + 'px;height:' + buyH + 'px;font:800 19px/1 Cairo,sans-serif;border-radius:16px;z-index:3');
  const can = pr !== undefined && (garMode === 'cos' ? gemsGet() : stCoins()) >= pr;
  buy.className = 'bb red' + (pr === undefined || !can ? ' dim' : '');
  buy.textContent = pr === undefined ? 'مش متاح دلوقتي' : (can ? garBuyLabel(cur[0]) : 'رصيدك مش كفاية') + ' · ' + arG(pr) + (garUnit(cur[0]) ? ' ' + garUnit(cur[0]) : '');
  garErrSink = (err) => {
    const m = err === 'max-level' ? 'أقصى مستوى' : err === 'poor' ? 'رصيدك مش كفاية' : err === 'no-price' || err === 'no-item' ? 'مش متاح' : 'السيرفر رفض العملية';
    buy.textContent = m; buy.className = 'bb red dim'; pmsg.textContent = m; pmsg.style.display = 'flex';
  };
  const pmsg = api.mk('div', 'left:16px;top:' + Math.max(6, by - 54) + 'px;width:' + (W - 32) + 'px;height:44px;display:none;align-items:center;justify-content:center;border-radius:14px;background:rgba(96,16,8,.95);box-shadow:inset 0 0 0 2px rgba(255,190,90,.55);font:800 15px/1.25 Cairo,sans-serif;color:#ffe9c9;text-align:center;z-index:6;padding:0 8px;box-sizing:border-box');
  buy.onclick = () => { if (!garBuy(cur[0])) { if (pr !== undefined) { const gem = garMode === 'cos', have = gem ? gemsGet() : stCoins(); pmsg.textContent = 'محتاج ' + pr.toLocaleString('en-US') + ' ' + (gem ? 'جوهرة' : 'عملة') + ' · معاك ' + have.toLocaleString('en-US'); pmsg.style.display = 'flex'; clearTimeout(pmsg._t); pmsg._t = setTimeout(() => { pmsg.style.display = 'none'; }, 2800); sfx('click'); } return; } sfx('click'); scrClose(); openGarage(); };
  { const bal = api.mk('div', 'left:0;top:70px;width:' + (W - 24) + 'px;height:24px;justify-content:flex-end;direction:ltr;font:800 16px/24px Cairo,sans-serif;color:#ffd27a;gap:6px', '');
    bal.className = 'ln';
    bal.innerHTML = '<span style="display:inline-block;width:15px;height:15px;border-radius:50%;background:radial-gradient(circle at 38% 32%,#ffe9a8,#c9921c);box-shadow:0 0 8px rgba(255,200,80,.85)"></span>' + arG(stCoins()); }
}
function openGarage() {
  scrOpenFn = openGarage;
  const s = scrStage('racing/ui/garage-art-v2.webp', 1280, 720, '', true, openGaragePortrait);
  if (s.portrait) return;
  [['upg', 'تطوير'], ['cos', 'مظهر']].forEach((t, i) => {
    const on = garMode === t[0];
    const b = s.mk('button', 'left:' + (44 + i * 176) + 'px;top:100px;width:168px;height:40px;border-radius:14px;font:800 17px/1 Cairo,sans-serif;z-index:4' + (on ? ';color:#ffe6b0' : ';color:#cfcbc2'), t[1]);
    b.style.background = on ? 'rgba(255,196,80,.22)' : 'rgba(12,10,10,.62)';
    b.style.boxShadow = 'inset 0 0 0 2px ' + (on ? 'rgba(255,196,80,.95)' : 'rgba(255,255,255,.14)');
    b.onclick = () => { if (garMode === t[0]) return; garMode = t[0]; garSel = garList()[0][0]; sfx('click'); scrClose(); openGarage(); };
  });
  const ROWY = [190, 280, 370, 460, 550];
  const price = (k) => garPrice(k);
  const LIST = garList(); if (!LIST.find((x) => x[0] === garSel)) garSel = LIST[0][0];
  s.mk('div', 'left:44px;top:150px;width:344px;height:472px;border-radius:24px;background:rgba(9,8,7,.66);box-shadow:inset 0 0 0 2px rgba(255,196,80,.28)');
  LIST.forEach((u, i) => {
    const k = u[0], y = ROWY[i], lv = garLevel(k);
    const ring = s.mk('div', 'left:56px;top:' + (y - 34) + 'px;width:320px;height:68px;border-radius:18px;background:rgba(14,12,10,.72);box-shadow:inset 0 0 0 2px rgba(255,255,255,.12);pointer-events:none;' + (k === garSel ? 'box-shadow:0 0 0 2px rgba(255,196,80,.9),0 0 26px rgba(255,170,40,.35) inset' : ''));
    s.mk('div', 'left:76px;top:' + (y - 18) + 'px;width:' + (garMode === 'cos' ? 250 : 96) + 'px;height:36px;justify-content:flex-end;font:800 ' + (garMode === 'cos' ? 17 : 19) + 'px/36px Cairo,sans-serif;color:#f4e3c6;text-shadow:0 2px 6px #000', u[1]).className = 'ln';
    const cover = garMode === 'upg' ? s.mk('div', 'left:182px;top:' + (y - 18) + 'px;width:172px;height:36px;border-radius:18px;background:linear-gradient(90deg,rgba(8,6,6,0),#0b0908 12%,#0b0908 88%,rgba(8,6,6,0))') : null;
    for (let j = 0; j < (garMode === 'upg' ? 4 : 0); j++) {
      s.mk('div', 'left:' + (186 + j * 45) + 'px;top:' + (y - 14) + 'px;width:28px;height:28px;border-radius:50%;' + (j < lv ? 'background:radial-gradient(circle at 40% 35%,#ffe9a8,#c9921c);box-shadow:0 0 10px rgba(255,200,80,.9)' : 'background:rgba(0,0,0,.5);box-shadow:inset 0 0 0 2px #6d5c2c'));
    }
    const b = s.mk('button', 'left:72px;top:' + (y - 34) + 'px;width:282px;height:68px;background:transparent;border:0;cursor:pointer');
    b.setAttribute('aria-label', u[1]);
    b.onclick = () => { if (garSel === k) return; garSel = k; sfx('click'); scrClose(); openGarage(); };
  });
  const cur = LIST.find((x) => x[0] === garSel) || LIST[0], lv = garLevel(cur[0]), pr = price(cur[0]);
  s.mk('div', 'left:392px;top:584px;width:492px;height:62px;border-radius:18px;background:rgba(9,8,7,.78);box-shadow:inset 0 0 0 2px rgba(255,196,80,.22)');
  const car = s.mk('img', 'left:522px;top:262px;width:420px;height:244px;object-fit:contain;pointer-events:none;filter:drop-shadow(0 18px 26px rgba(0,0,0,.75))');
  car.src = 'racing/env/cars/' + S.env + '-v2.webp'; car.alt = '';
  // idle turn on the turntable: a slow sweep of the photo, since the garage stage is his art plus a car picture
  if (!document.getElementById('garTurnCss')) { const gs = document.createElement('style'); gs.id = 'garTurnCss'; gs.textContent = '@keyframes garTurn{0%,100%{transform:perspective(1200px) rotateY(-9deg)}50%{transform:perspective(1200px) rotateY(9deg)}}'; document.head.appendChild(gs); }
  car.style.animation = 'garTurn 13s ease-in-out infinite'; car.style.transformOrigin = '50% 88%';
  s.mk('div', 'left:560px;top:584px;width:306px;height:32px;justify-content:flex-end;font:800 24px/32px Cairo,sans-serif;color:#fff;text-shadow:0 2px 6px #000', cur[1]).className = 'ln';
  s.mk('div', 'left:560px;top:616px;width:306px;height:22px;justify-content:flex-end;font:' + (garMode === 'cos' ? '800 17px' : '700 14px') + '/22px Cairo,sans-serif;color:' + (garMode === 'cos' ? '#f4e3c6' : '#cfcbc2') + ';text-shadow:0 2px 6px #000', garLevelText(cur[0], lv)).className = 'ln';
  s.mk('div', 'left:415px;top:594px;width:130px;height:36px;justify-content:flex-end;direction:ltr;font:900 19px/36px Cairo,sans-serif;color:#f6dfa0;text-shadow:0 2px 6px #000', (garMode === 'cos' || pr === undefined) ? '' : pr.toLocaleString('en-US')).className = 'ln';
  s.mk('div', 'left:1096px;top:24px;width:148px;height:52px;justify-content:flex-end;direction:ltr;font:800 19px/52px Cairo,sans-serif;color:#ffd27a', arG(stCoins())).className = 'ln';
  const buy = s.mk('button', 'left:894px;top:588px;width:300px;height:62px');
  const can = (garMode === 'cos' && cosAll().owned[cur[0]]) ? true : (pr !== undefined && (garMode === 'cos' ? gemsGet() : stCoins()) >= pr);
  buy.className = 'bb red' + (pr === undefined || !can ? ' dim' : '');
  buy.textContent = pr === undefined ? 'مش متاح دلوقتي' : (can ? garBuyLabel(cur[0]) : 'رصيدك مش كفاية') + ' · ' + arG(pr) + (garUnit(cur[0]) ? ' ' + garUnit(cur[0]) : '');
  /* a refusal from the server lands on the button itself, so a tap is never answered with silence */
  garErrSink = (err) => {
    const m = err === 'max-level' ? 'أقصى مستوى' : err === 'poor' ? 'رصيدك مش كفاية' : err === 'no-price' || err === 'no-item' ? 'مش متاح' : 'السيرفر رفض العملية';
    buy.textContent = m; buy.className = 'bb red dim'; gmsg.textContent = m; gmsg.style.display = 'flex';
  };
  /* same line the store uses, in the garage: a tap he cannot afford says why instead of doing nothing */
  const gmsg = s.mk('div', 'left:894px;top:524px;width:300px;height:52px;display:none;align-items:center;justify-content:center;border-radius:14px;background:rgba(96,16,8,.95);box-shadow:inset 0 0 0 2px rgba(255,190,90,.55),0 8px 22px rgba(0,0,0,.6);font:800 16px/1.25 Cairo,sans-serif;color:#ffe9c9;text-align:center;z-index:6;padding:0 8px;box-sizing:border-box');
  buy.onclick = () => { if (!garBuy(cur[0])) { if (pr !== undefined) { const gem = garMode === 'cos', have = gem ? gemsGet() : stCoins(); gmsg.textContent = 'محتاج ' + pr.toLocaleString('en-US') + ' ' + (gem ? 'جوهرة' : 'عملة') + ' · معاك ' + have.toLocaleString('en-US'); gmsg.style.display = 'flex'; clearTimeout(gmsg._t); gmsg._t = setTimeout(() => { gmsg.style.display = 'none'; }, 2800); sfx('click'); } return; } sfx('click'); scrClose(); openGarage(); };
  /* the way out is a button he can see: a gold ring with the same cross every other screen uses, and the
     word beside it. It used to be a transparent rectangle with no glyph, which is why he could not find it. */
  const back = s.mk('button', 'left:20px;top:12px;width:88px;height:88px;border-radius:50%;border:0;cursor:pointer;background:radial-gradient(circle at 42% 36%,rgba(255,214,106,.30),rgba(10,10,12,.92) 62%);box-shadow:inset 0 0 0 3px rgba(255,190,90,.75),0 6px 20px rgba(0,0,0,.6);z-index:7');
  back.className = 'bb'; back.setAttribute('aria-label', 'رجوع');
  back.innerHTML = '<svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="#ffd27a" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  back.onclick = () => { sfx('click'); scrClose(); };
  s.mk('div', 'left:114px;top:40px;width:110px;height:32px;display:flex;align-items:center;font:800 20px/32px Cairo,sans-serif;color:#ffd27a;text-shadow:0 2px 8px #000;pointer-events:none;z-index:7', 'رجوع');
}
/* ---------- settings: his art, real controls, saved ---------- */
const SET_DEF = { sfx: 70, music: 55, assist: 1, quality: 'auto', units: 0 };
let SET = (() => { try { const o = Object.assign({}, SET_DEF, JSON.parse(localStorage.getItem('ar-set') || '{}')); if (!o.assist) { o.assist = 1; try { localStorage.setItem('ar-set', JSON.stringify(o)); } catch (e2) { } } return o; } catch (e) { return Object.assign({}, SET_DEF); } })();   /* assist-off was the branch that drove straight into the kerb: every saved profile is migrated to on */
function setSave() { localStorage.setItem('ar-set', JSON.stringify(SET)); }
function setAudio() { if (master) master.gain.value = soundOn ? 0.8 * (SET.sfx / 100) : 0; if (MU && MU.a) MU.a.volume = Math.min(1, musicLevel()); if (CR && CR.a) CR.a.volume = Math.min(1, crowdLevel()); }   /* only the music and the crowd: the old loop also reset every commentary clip to the music slider, mid-line */
let setEl = null;
function setFit() { const st = setEl && setEl.firstChild; if (!st) return; const sc = Math.min(innerWidth / 1280, innerHeight / 720); st.style.transform = 'translate(-50%,-50%) scale(' + sc + ')'; }
/* ---------- the player's name: on the profile, on the device, editable ---------- */
const NAME_KEY = 'aq-name';
const NAME_WORDS = ['صقر', 'شبح', 'برق', 'نمر', 'سهم', 'عاصفة', 'ذيب', 'فهد'];
function nameGet() { try { return (localStorage.getItem(NAME_KEY) || '').trim().slice(0, 16); } catch (e) { return ''; } }
function nameServer() {   /* what the account holds; undefined when the server cannot say */
  try { const st = window.EARN && EARN.state ? EARN.state() : null; if (!st || !('name' in st)) return undefined; return typeof st.name === 'string' && st.name ? st.name : null; } catch (e) { return undefined; }
}
function nameNow() { return nameServer() || nameGet() || ''; }   /* the profile is the authority, the device only remembers it */
function nameSuggest() { const w = NAME_WORDS[Math.floor(Math.random() * NAME_WORDS.length)]; return w + ' ' + (10 + Math.floor(Math.random() * 90)); }
function nameSave(v, cb) {   /* the device first, then the profile: the same player either way, so wins stay */
  const n = String(v == null ? '' : v).trim().replace(/\s+/g, ' ').slice(0, 16);
  if (!n) { if (cb) cb(false); return false; }
  try { localStorage.setItem(NAME_KEY, n); } catch (e) { }
  const inp = document.getElementById('lobName'); if (inp) inp.value = n;
  paintMenuName();
  if (window.EARN && EARN.setName) {
    try { EARN.setName(n).then((r) => { paintMenuName(); if (cb) cb(!!(r && r.ok)); }).catch(() => { if (cb) cb(false); }); return true; } catch (e) { }
  }
  if (cb) cb(false);
  return true;
}
/* ---------- level: a lifetime counter of the coins he actually earned ----------
   The header used to be mockup text ("Lv. 24", a fixed 62% bar) that nothing ever wrote, so every
   account on every device read the same number. XP only ever goes up: spending coins at the store
   takes nothing back, and the one-time seed below is the only thing that reads the wallet. */
const XP_KEY = 'ar-xp', XP_SEEDED = 'ar-xp-seeded', XP_PER_LEVEL = 600;
function xpGet() { try { return Math.max(0, Math.round(+(localStorage.getItem(XP_KEY) || 0)) || 0); } catch (e) { return 0; } }
function xpSet(v) { try { localStorage.setItem(XP_KEY, String(Math.max(0, Math.round(v)))); } catch (e) { } }
function xpSeed() {   /* once per device: an account that already has money keeps a level that matches it */
  try { if (localStorage.getItem(XP_SEEDED)) return; } catch (e) { return; }
  if (xpGet() > 0) { try { localStorage.setItem(XP_SEEDED, '1'); } catch (e) { } return; }
  let w = 0; try { w = stCoins() + gemsGet() * 10; } catch (e) { w = 0; }
  if (w <= 0) return;   /* the wallet has not loaded yet: try again on the next paint, do not burn the one seed */
  xpSet(w); try { localStorage.setItem(XP_SEEDED, '1'); } catch (e) { }
}
function xpAdd(n) { if (n > 0) xpSet(xpGet() + n); }
function levelOf(xp) { return 1 + Math.floor(Math.max(0, xp) / XP_PER_LEVEL); }
function paintMenuName() {   /* the menu header is the player, not a placeholder */
  try { const b = document.querySelector('#menu .pn b'); const n = nameNow(); if (b && n) b.textContent = n; } catch (e) { }
  try {
    xpSeed();
    const xp = xpGet(), lv = levelOf(xp), into = xp % XP_PER_LEVEL;
    const sm = document.querySelector('#menu .pn small'); if (sm) sm.textContent = 'Lv. ' + lv;
    const bar = document.querySelector('#menu .xp i'); if (bar) bar.style.width = Math.round(into / XP_PER_LEVEL * 100) + '%';
    const chip = document.querySelector('#menu .pn'); if (chip) chip.title = into + ' / ' + XP_PER_LEVEL;
  } catch (e) { }
}
function openRename(after) {
  const old = document.getElementById('renameSheet'); if (old && old.parentNode) old.parentNode.removeChild(old);
  const el = document.createElement('div');
  el.id = 'renameSheet';
  el.style.cssText = 'position:fixed;inset:0;z-index:90;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(8,4,18,.74);backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px);direction:rtl';
  el.innerHTML = '<div style="width:min(340px,88vw);border-radius:18px;border:1px solid rgba(244,197,111,.35);background:rgba(24,12,40,.97);padding:18px;text-align:center;font-family:Cairo,sans-serif;color:#f2e6d2">'
    + '<b style="display:block;color:#ffd45a;font-size:17px;margin-bottom:10px">اسمك على الحلبة</b>'
    + '<input id="renameIn" maxlength="16" autocomplete="off" style="width:100%;box-sizing:border-box;min-height:48px;border-radius:12px;border:1px solid rgba(255,212,90,.45);background:rgba(255,255,255,.07);color:#fff;font:800 17px/1 Cairo,sans-serif;padding:0 12px;direction:rtl;text-align:right;margin-bottom:12px">'
    + '<div style="display:flex;gap:8px"><button id="renameOk" style="flex:1;min-height:46px;border:0;border-radius:12px;background:linear-gradient(180deg,#ff3d3d,#9c0b0b);color:#fff;font:900 16px/1 Cairo,sans-serif;cursor:pointer">تم</button>'
    + '<button id="renameNo" style="flex:1;min-height:46px;border:0;border-radius:12px;background:rgba(255,255,255,.08);color:#e9dcc6;font:800 15px/1 Cairo,sans-serif;cursor:pointer">إلغاء</button></div>'
    + '<div style="margin-top:8px;font-size:12px;opacity:.7;line-height:1.6">الاسم الجديد بيحل محل القديم على نفس الحساب، ورصيدك وفوزاتك بيفضلوا زي ما هما.</div></div>';
  document.body.appendChild(el);
  const inp = el.querySelector('#renameIn');
  inp.value = nameNow() || nameSuggest();
  const close = () => { if (el.parentNode) el.parentNode.removeChild(el); };
  const commit = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } nameSave(v); close(); if (after) after(); };
  el.querySelector('#renameOk').onclick = () => { sfx('click'); commit(); };
  el.querySelector('#renameNo').onclick = () => { sfx('click'); close(); };
  inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } };
  setTimeout(() => { try { inp.focus(); inp.select(); } catch (e) { } }, 60);
}


/* ---- استرجاع حساب: one small sheet, opened from the account card in either settings layout ----
   The landscape stage is 1280x720 scaled to fit, so anything low on it is clipped on a short screen,
   and the portrait settings had no account card at all. This sheet is fixed to the viewport instead,
   so it is reachable at any size, mid-session, on an account the game has already booted. */
function restoreSheet(repaint) {
  const old = document.getElementById('rsSheet'); if (old) old.remove();
  const wrap = document.createElement('div'); wrap.id = 'rsSheet';
  wrap.style.cssText = 'position:fixed;inset:0;z-index:95;background:rgba(4,3,6,.72);display:flex;align-items:center;justify-content:center;padding:16px;direction:rtl;font-family:Cairo,Tahoma,sans-serif';
  const card = document.createElement('div');
  card.style.cssText = 'width:min(360px,94vw);max-height:92vh;overflow:auto;border-radius:18px;border:1px solid rgba(244,197,111,.38);background:rgba(24,12,40,.98);padding:16px;color:#f2e6d2;box-shadow:0 18px 60px rgba(0,0,0,.6)';
  card.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px">'
    + '<b style="font:900 17px/1.2 Cairo,Tahoma,sans-serif;color:#ffd45a">استرجاع حساب</b>'
    + '<button id="rsClose" aria-label="إغلاق" style="width:38px;height:38px;flex:0 0 auto;border:0;border-radius:50%;background:rgba(255,255,255,.08);color:#ffd27a;font:900 18px/1 Cairo,sans-serif;cursor:pointer">✕</button></div>'
    + '<div style="border:1px solid rgba(255,212,90,.28);border-radius:12px;padding:8px 10px;margin-bottom:10px;background:rgba(255,255,255,.04)">'
    + '<div style="font:800 11px/16px Cairo,Tahoma,sans-serif;color:#cfd4da;opacity:.9">كود حسابك</div>'
    + '<div style="display:flex;align-items:center;gap:8px;margin-top:2px">'
    + '<b id="rsCode" style="flex:1;font:900 20px/28px Cairo,Tahoma,sans-serif;color:#ffd45a;letter-spacing:4px;direction:ltr">— — — —</b>'
    + '<button id="rsCopy" style="flex:0 0 auto;min-height:36px;padding:0 12px;border:1px solid rgba(255,212,90,.45);border-radius:10px;background:rgba(255,212,90,.12);color:#ffd45a;font:800 13px/1 Cairo,Tahoma,sans-serif;cursor:pointer">نسخ</button></div></div>'
    + '<div style="font:700 12px/18px Cairo,Tahoma,sans-serif;opacity:.85;margin-bottom:8px">الصق كود حسابك القديم. الكود 8 حروف، والمسافات مش مشكلة.</div>'
    + '<div style="display:flex;gap:8px;align-items:center">'
    + '<input id="rsIn" maxlength="16" autocomplete="off" placeholder="الصق الكود" style="flex:1;min-width:0;min-height:46px;border-radius:12px;border:1px solid rgba(255,212,90,.45);background:rgba(255,255,255,.07);color:#fff;font:900 16px/1 Cairo,Tahoma,sans-serif;padding:0 12px;direction:ltr;text-align:center;letter-spacing:3px;text-transform:uppercase">'
    + '<button id="rsGo" style="flex:0 0 auto;min-height:46px;padding:0 16px;border:0;border-radius:12px;cursor:pointer;background:linear-gradient(180deg,#ff3d3d,#9c0b0b);color:#fff;font:900 15px/1 Cairo,Tahoma,sans-serif">استرجاع</button></div>'
    + '<div id="rsMsg" style="font:800 12px/18px Cairo,Tahoma,sans-serif;margin-top:8px;min-height:18px"></div>';
  wrap.appendChild(card); document.body.appendChild(wrap);
  const inp = card.querySelector('#rsIn'), go = card.querySelector('#rsGo'), msg = card.querySelector('#rsMsg');
  const codeEl = card.querySelector('#rsCode'), copyBtn = card.querySelector('#rsCopy');
  const paintCode = () => { let c = ''; try { const st = window.EARN && EARN.state ? EARN.state() : null; if (st && st.code) c = String(st.code).toUpperCase().slice(0, 12); } catch (e) { } codeEl.textContent = c || '— — — —'; };
  paintCode();
  copyBtn.onclick = () => {
    try { sfx('click'); } catch (e) { }
    const t = String(codeEl.textContent || '').replace(/[^A-Z0-9]/g, '');
    if (t.length < 6) { say('الكود لسه مجاش', false); return; }
    let done = false;
    try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t); done = true; } } catch (e) { }
    try { const r = document.createRange(); r.selectNodeContents(codeEl); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); document.execCommand('copy'); done = true; } catch (e) { }
    say(done ? 'اتنسخ ✓' : 'اضغط على الكود وانسخه بإيدك', done);
  };
  const say = (t, ok) => { msg.textContent = t; msg.style.color = ok ? '#9be08a' : '#ff9b8a'; };
  const close = () => { try { wrap.remove(); } catch (e) { } };
  const clean = (v) => String(v || '').toUpperCase().replace(/[\s\-]/g, '');
  inp.addEventListener('input', () => { const c = clean(inp.value); if (c !== inp.value) inp.value = c; });
  const submit = () => {
    const v = clean(inp.value);
    if (!v) { say('اكتب الكود الأول', false); return; }
    if (v.length < 6) { say('الكود ناقص', false); return; }
    if (!(window.EARN && EARN.restore)) { say('مش متاح دلوقتي', false); return; }
    say('بسترجع…', true);
    EARN.restore(v).then((r) => {
      if (r && r.ok) {
        say(r.busy ? 'انت على حسابك بالفعل' : 'رجعت لحسابك', true);
        try { paintCode(); } catch (e) { }
        try { paintMenuName(); } catch (e) { }
        try { if (window.__idPaint) window.__idPaint(); } catch (e) { }
        try { if (window.__setNamePaint) window.__setNamePaint(); } catch (e) { }
        try { if (repaint) repaint(); } catch (e) { }
        try { if (window.__setPCodePaint) window.__setPCodePaint(); } catch (e) { }
        setTimeout(close, 900);
      }
      else if (r && r.err === 'busy-other') say('الجهاز ده عليه حساب تاني فيه رصيد (' + (r.mine || '—') + ')، والكود اللي كتبته لحساب مختلف (' + (r.theirs || '—') + ').', false);
      else if (r && r.err === 'short') say('الكود ناقص', false);
      else if (r && r.err === 'bad-code') say('الكود مش صح', false);
      else if (r && r.err === 'offline') say('مفيش نت، جرب تاني', false);
      else say('معرفتش أرجّع الحساب', false);
    }).catch(() => say('معرفتش أرجّع الحساب', false));
  };
  go.onclick = () => { try { sfx('click'); } catch (e) { } submit(); };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  card.querySelector('#rsClose').onclick = () => { try { sfx('click'); } catch (e) { } close(); };
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  setTimeout(() => { try { inp.focus(); } catch (e) { } }, 60);
  return wrap;
}
window.__restoreSheet = restoreSheet;
function openSettings() {
  if (innerWidth < innerHeight) { openSettingsPortrait(); return; }
  if (!setEl) {
    setEl = document.createElement('div'); setEl.id = 'set';
    const css = document.createElement('style');
    css.textContent = '#set{position:fixed;inset:0;z-index:70;display:none;background:#050508;direction:rtl}'
      + '#set.on{display:block}#setStage{position:absolute;left:50%;top:50%;width:1280px;height:720px;transform-origin:50% 50%;z-index:1}'
      + '#setStage>img{position:absolute;inset:0;width:1280px;height:720px;display:block}'
      + '#setStage .hs{position:absolute;cursor:pointer;background:transparent;border:0;padding:0;backdrop-filter:none;-webkit-backdrop-filter:none}'
      + '#setStage input[type=range]{-webkit-appearance:none;appearance:none;background:transparent;height:34px;margin:0;position:absolute;cursor:pointer}'
      + '#setStage input[type=range]::-webkit-slider-runnable-track{height:9px;border-radius:6px;background:linear-gradient(90deg,#ff3a3a,#b80d0d)}'
      + '#setStage input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:26px;height:26px;margin-top:-8.5px;border-radius:50%;background:radial-gradient(circle at 34% 30%,#fff,#c3cad2 55%,#6f7883);box-shadow:0 0 12px rgba(255,60,60,.85)}'
      + '#setStage .tg{position:absolute;border-radius:999px;background:radial-gradient(ellipse at 50% 40%,#7d1515,#240808);box-shadow:inset 0 0 16px rgba(255,45,45,.65),0 0 14px rgba(255,40,40,.35);cursor:pointer}'
      + '#setStage .tg b{position:absolute;top:11%;width:34%;height:78%;border-radius:50%;background:radial-gradient(circle at 34% 30%,#fff,#d3dae1 60%,#8b939c);transition:right .16s,left .16s}'
      + '#setStage .sg{position:absolute;display:flex;gap:2%}'
      + '#setStage .sg button{flex:1;border:0;border-radius:13px;background:rgba(12,12,14,.88);color:#cfd4da;font:700 15px/1 Cairo,sans-serif;box-shadow:inset 0 0 0 2px rgba(255,70,70,.30);cursor:pointer}'
      + '#setStage .sg button.on{background:linear-gradient(180deg,#ff3d3d,#a80d0d);color:#fff;box-shadow:0 0 20px rgba(255,50,50,.8),inset 0 0 0 2px rgba(255,140,140,.85)}'
      + '#setStage .bb{position:absolute;border:0;border-radius:16px;font:800 19px/1 Cairo,sans-serif;color:#fff;cursor:pointer}'
      + '#setStage .bb.red{background:linear-gradient(180deg,#ff3d3d,#9c0b0b);box-shadow:0 0 22px rgba(255,50,50,.7)}'
      + '#setStage .bb.dark{background:linear-gradient(180deg,#2a2b30,#141518);box-shadow:inset 0 0 0 2px rgba(255,70,70,.45)}';
    document.head.appendChild(css);
    const st = document.createElement('div'); st.id = 'setStage';
    const art = document.createElement('img'); art.src = 'racing/screens/settings.jpg'; art.alt = ''; st.appendChild(art);
    const mk = (tag, cssTxt, txt) => { const e = document.createElement(tag); e.style.cssText = 'position:absolute;' + cssTxt; if (txt) e.textContent = txt; st.appendChild(e); return e; };
    const close = mk('button', 'left:985px;top:78px;width:48px;height:48px;background:transparent;border:0;cursor:pointer'); close.setAttribute('aria-label', 'إغلاق'); close.onclick = () => { sfx('click'); closeSettings(); };
    const slider = (top, val, onch) => {   // opaque track on top of the art's own bar, so there is only ever one knob
      const cover = mk('div', 'left:566px;top:' + (top - 18) + 'px;width:388px;height:36px;border-radius:18px;background:#131315;box-shadow:inset 0 0 12px rgba(0,0,0,.95);overflow:hidden');
      const fill = document.createElement('div'); fill.style.cssText = 'position:absolute;left:0;top:0;height:100%;background:linear-gradient(90deg,#ff3a3a,#b80d0d)'; cover.appendChild(fill);
      const knob = document.createElement('div'); knob.style.cssText = 'position:absolute;top:50%;width:26px;height:26px;margin-top:-13px;border-radius:50%;background:radial-gradient(circle at 34% 30%,#fff,#c3cad2 55%,#6f7883);box-shadow:0 0 12px rgba(255,60,60,.85)'; cover.appendChild(knob);
      const inp = mk('input', 'left:566px;top:' + (top - 18) + 'px;width:388px;height:36px;opacity:0'); inp.type = 'range'; inp.min = 0; inp.max = 100; inp.value = val;
      const upd = () => { fill.style.width = inp.value + '%'; knob.style.left = 'calc(' + inp.value + '% - 13px)'; };
      inp.oninput = () => { upd(); onch(+inp.value); }; inp.onchange = () => sfx('click'); upd();
      return inp;
    };
    slider(171, SET.sfx, (v) => { SET.sfx = v; setAudio(); setSave(); });
    slider(251, SET.music, (v) => { SET.music = v; setAudio(); setSave(); });
    const tg = mk('div', 'left:868px;top:311px;width:82px;height:44px'); tg.className = 'tg'; const kb = document.createElement('b'); tg.appendChild(kb);
    const drawTg = () => { kb.style.right = SET.assist ? '8%' : '58%'; kb.style.left = SET.assist ? '58%' : '8%'; };
    tg.onclick = () => { SET.assist = 1; drawTg(); setSave(); sfx('click'); };
    const seg = (left, top, w, h, items, cur, pick) => { const box = mk('div', 'left:' + left + 'px;top:' + top + 'px;width:' + w + 'px;height:' + h + 'px'); box.className = 'sg';
      const draw = () => { box.innerHTML = ''; items.forEach(([v, t]) => { const b = document.createElement('button'); b.textContent = t; if (v === cur()) b.className = 'on'; b.onclick = () => { pick(v); draw(); sfx('click'); }; box.appendChild(b); }); };
      draw(); return box; };
    seg(578, 386, 357, 46, [['auto', 'تلقائي'], ['low', 'منخفضة'], ['high', 'عالية']], () => SET.quality, (v) => { SET.quality = v; S.quality = v; qLevel = v === 'auto' ? (matchMedia('(pointer:coarse)').matches ? 1 : 2) : QLEVELS.indexOf(v); _baseLevel = qLevel; _rung = 0; applyQuality(); setSave(); });
    seg(630, 461, 305, 46, [[0, 'كم/س'], [1, 'ميل/س']], () => SET.units, (v) => { SET.units = v; setSave(); });
    /* the name on the profile: shown here, renamed in place, the same player either way */
    const nameChip = mk('button', 'left:372px;top:462px;width:246px;height:44px;border:0;border-radius:12px;cursor:pointer;'
      + 'background:rgba(12,12,14,.88);color:#ffe0a6;font:800 15px/1 Cairo,sans-serif;box-shadow:inset 0 0 0 2px rgba(255,70,70,.30);'
      + 'display:flex;align-items:center;justify-content:center;gap:8px;padding:0 12px;overflow:hidden');
    const namePaint = () => {
      nameChip.innerHTML = '';
      const t = document.createElement('span'); t.textContent = nameNow() || 'اكتب اسمك';
      t.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      const p = document.createElement('span'); p.textContent = '✎'; p.style.cssText = 'opacity:.85;flex:0 0 auto';
      nameChip.appendChild(p); nameChip.appendChild(t);
    };
    nameChip.onclick = () => { sfx('click'); openRename(() => { namePaint(); }); };
    window.__setNamePaint = namePaint;
    namePaint();
    /* which profile this device is on: small, readable, so it can be told back to us */
    /* the account code: the one thing that brings this player back on another browser.
       shown here only, never in a room, a board or a link someone else can read. */
    const codeLab = mk('div', 'left:352px;top:500px;width:286px;height:14px;font:800 11px/14px Cairo,sans-serif;color:#cfd4da;opacity:.85;text-align:center;direction:rtl');
    codeLab.textContent = 'كود حسابك';
    const idLine = mk('div', 'left:352px;top:514px;width:216px;height:32px;font:900 24px/32px Cairo,sans-serif;color:#ffd45a;text-align:center;direction:ltr;letter-spacing:5px;overflow:hidden;white-space:nowrap');
    const idHint = mk('div', 'left:352px;top:546px;width:286px;height:14px;font:700 10px/14px Cairo,sans-serif;color:#cfd4da;opacity:.8;text-align:center;direction:rtl');
    idHint.textContent = 'احتفظ بيه · بيه ترجع حسابك على أي متصفح أو جهاز';
    /* the code with a button that copies it: losing this is exactly how an account gets stranded */
    const idCopy = mk('button', 'left:574px;top:514px;width:64px;height:32px;border:1px solid rgba(255,212,90,.45);border-radius:10px;cursor:pointer;background:rgba(255,212,90,.12);color:#ffd45a;font:800 12px/1 Cairo,sans-serif');
    idCopy.id = 'setCodeCopy'; idCopy.type = 'button'; idCopy.textContent = 'نسخ';
    const idFlash = (msg, col, back) => { idHint.textContent = msg; idHint.style.color = col; if (back) setTimeout(() => { idHint.textContent = back; idHint.style.color = ''; }, 2600); };
    const idDoCopy = () => {
      const t = String(idLine.textContent || '').replace(/[^A-Z0-9]/g, '');
      const BACK = 'احتفظ بيه · بيه ترجع حسابك على أي متصفح أو جهاز';
      if (t.length < 6) { idFlash('الكود لسه مجاش', '#ff9b8a', BACK); return; }
      const done = () => idFlash('اتنسخ ✓ احتفظ بيه في مكان آمن', '#9be08a', BACK);
      try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t); done(); return; } } catch (e) { }
      try { const r = document.createRange(); r.selectNodeContents(idLine); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); document.execCommand('copy'); done(); } catch (e) { idFlash('اضغط على الكود وانسخه بإيدك', '#ff9b8a', BACK); }
    };
    idCopy.onclick = (e) => { if (e && e.stopPropagation) e.stopPropagation(); try { sfx('click'); } catch (er) { } idDoCopy(); };
    const rIn = mk('input', 'left:352px;top:564px;width:176px;height:32px;box-sizing:border-box;border-radius:10px;border:1px solid rgba(255,212,90,.45);background:rgba(255,255,255,.07);color:#fff;font:800 14px/1 Cairo,sans-serif;padding:0 10px;direction:ltr;text-align:center;letter-spacing:2px;text-transform:uppercase');
    rIn.id = 'setCode'; rIn.maxLength = 12; rIn.placeholder = 'الصق الكود'; rIn.autocomplete = 'off'; rIn.style.display = 'none';
    /* a visible way in, on the account row beside نسخ: the footer buttons own the band below y562, and this
       row is free, so the affordance sits where it can be seen instead of hiding behind the art */
    const rBtn = mk('button', 'left:642px;top:514px;width:122px;height:32px;border:0;border-radius:10px;cursor:pointer;background:linear-gradient(180deg,#ff3d3d,#9c0b0b);color:#fff;font:900 11.5px/1 Cairo,sans-serif;box-shadow:0 0 14px rgba(255,50,50,.45)');
    rBtn.id = 'setRestore'; rBtn.textContent = 'استرجاع حساب';
    const rMsg = mk('div', 'left:352px;top:600px;width:286px;height:14px;font:800 10.5px/14px Cairo,sans-serif;color:#ffd45a;text-align:center;direction:rtl;opacity:0');
    const idPaint = () => {
      let code = '';
      try { const s = window.EARN && EARN.state ? EARN.state() : null; if (s && s.code) code = String(s.code).toUpperCase().slice(0, 12); } catch (e) { }
      idLine.textContent = code || '— — — —';
    };
    const rSay = (txt, ok) => { rMsg.textContent = txt; rMsg.style.color = ok ? '#9be08a' : '#ff9b8a'; rMsg.style.opacity = '1'; };
    const doRestore = (code) => {
      const v = String(code || '').trim();
      if (!v) { rSay('اكتب الكود الأول', false); return; }
      if (!(window.EARN && EARN.restore)) { rSay('مش متاح دلوقتي', false); return; }
      rSay('بسترجع…', true);
      EARN.restore(v).then((r) => {
        if (r && r.ok) {
          rSay(r.busy ? 'انت على حسابك بالفعل' : 'رجعت لحسابك', true);
          paintMenuName(); idPaint();
          try { if (window.__setNamePaint) window.__setNamePaint(); } catch (e) { }
          try { const cd = document.querySelector('#setCtry'); if (cd && cd.__redraw) cd.__redraw(); } catch (e) { }
        } else if (r && r.err === 'busy-other') rSay('الجهاز ده عليه حساب تاني فيه رصيد (' + (r.mine || '—') + ')، والكود اللي كتبته لحساب مختلف (' + (r.theirs || '—') + '). مش هسيب الحساب اللي عليه من غير ما تقوللي.', false);
        else if (r && r.err === 'short') rSay('الكود ناقص', false);
        else if (r && r.err === 'bad-code') rSay('الكود مش صح', false);
        else if (r && r.err === 'offline') rSay('مفيش نت، جرب تاني', false);
        else rSay('معرفتش أرجّع الحساب', false);
      }).catch(() => rSay('معرفتش أرجّع الحساب', false));
    };
    rBtn.onclick = () => { try { sfx('click'); } catch (e) { } restoreSheet(() => { try { idPaint(); } catch (er) { } }); };
    rIn.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); doRestore(rIn.value); } };
    idPaint();
    idLine.id = 'setCodeLine'; idLine.style.cursor = 'pointer';
    /* the whole account block opens the sheet: the stage is a fixed 1280x720 art image with controls on top,
       and the footer buttons paint over anything low on it, so a modal is the only thing that cannot collide */
    const openSheet = () => { try { sfx('click'); } catch (e) { } restoreSheet(() => { try { idPaint(); } catch (er) { } }); };
    idLine.onclick = openSheet;
    codeLab.style.cursor = 'pointer'; codeLab.onclick = openSheet;
    idHint.style.cursor = 'pointer'; idHint.onclick = openSheet;
    window.__idPaint = idPaint;
    window.__doRestore = doRestore;
    /* the plate, changeable here at any time: his own choice, nothing is verified */
    const ctryBox = mk('div', 'left:330px;top:632px;width:620px;height:50px;display:flex;gap:5px;align-items:center');
    ctryBox.id = 'setCtry';
    const ctryDraw = () => {
      ctryBox.innerHTML = '';
      const lab = document.createElement('span'); lab.textContent = 'الدولة'; lab.style.cssText = 'font:800 14px/1 Cairo,sans-serif;color:#ffe0a6;white-space:nowrap;margin-inline-end:4px';
      ctryBox.appendChild(lab);
      const cur = ctryNow();
      for (const id of CTRY_LIST) {
        const on = id === cur;
        const b = document.createElement('button');
        b.style.cssText = 'flex:1;min-height:44px;padding:2px;border:0;border-radius:11px;cursor:pointer;font:800 10px/1.15 Cairo,sans-serif;'
          + 'background:' + (on ? 'linear-gradient(180deg,#ff3d3d,#a80d0d)' : 'rgba(12,12,14,.88)') + ';color:' + (on ? '#fff' : '#cfd4da') + ';'
          + 'box-shadow:' + (on ? '0 0 16px rgba(255,50,50,.7),inset 0 0 0 2px rgba(255,140,140,.85)' : 'inset 0 0 0 2px rgba(255,70,70,.30)');
        const im = document.createElement('img'); im.src = flagSrc(id); im.alt = ''; im.style.cssText = 'width:18px;height:12px;border-radius:2px;object-fit:cover;display:block;margin:0 auto 3px';
        const t = document.createElement('span'); t.textContent = CTRY_LABEL[id]; t.style.cssText = 'display:block';
        b.appendChild(im); b.appendChild(t);
        b.onclick = () => { ctrySet(id); sfx('click'); ctryDraw(); };
        ctryBox.appendChild(b);
      }
    };
    ctryDraw();
    const done = mk('button', 'left:330px;top:562px;width:295px;height:56px', 'تم'); done.className = 'bb red'; done.onclick = () => { sfx('click'); setSave(); closeSettings(); };
    const rst = mk('button', 'left:665px;top:562px;width:285px;height:56px', 'الافتراضي'); rst.className = 'bb dark';
    rst.onclick = () => { SET = Object.assign({}, SET_DEF); setAudio(); S.quality = SET.quality; qLevel = matchMedia('(pointer:coarse)').matches ? 1 : 2; _baseLevel = qLevel; _rung = 0; applyQuality(); setSave(); sfx('click'); closeSettings(); openSettings(); };
    drawTg();
    setEl.appendChild(st); bgFill(setEl, 'racing/screens/settings.jpg'); document.body.appendChild(setEl);
    addEventListener('resize', setFit);
  }
  setAudio(); if (window.__setNamePaint) window.__setNamePaint(); if (window.__idPaint) window.__idPaint(); setEl.classList.add('on'); setFit();
}
function closeSettings() { if (setEl) setEl.classList.remove('on'); const p = document.getElementById('setP'); if (p) p.remove(); }
let setPStyled = false;
/* Portrait phones get their own settings layout: the wide 1280x720 stage shrinks to an unreadable strip there.
   Same controls, same order, same wording, sized for a 360-wide screen. */
function openSettingsPortrait() {
  if (!setPStyled) {
    setPStyled = true;
    const css = document.createElement('style');
    css.textContent = '#setP{position:fixed;inset:0;z-index:70;background:radial-gradient(120% 70% at 50% 0%,#2a0a10 0%,#0b0509 58%,#050308 100%);direction:rtl;font-family:Cairo,Tahoma,sans-serif;color:#f2e6d2;display:flex;flex-direction:column;overflow:hidden}'
      + '#setP .sh{flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;padding:6px 14px 2px;gap:10px}'
      + '#setP .sh b{font:900 18px/1.2 Cairo,Tahoma,sans-serif;color:#ffdf9a}'
      + '#setP .sh button{width:42px;height:42px;flex:0 0 auto;border:0;border-radius:50%;background:rgba(255,255,255,.08);color:#ffd27a;font:900 20px/1 Cairo,sans-serif;cursor:pointer}'
      + '#setP .sb{flex:1 1 auto;overflow-y:auto;padding:2px 14px 6px;display:flex;flex-direction:column;gap:7px}'
      + '#setP .card{background:rgba(18,12,20,.92);border:1px solid rgba(255,120,90,.22);border-radius:14px;padding:7px 11px}'
      + '#setP .row{display:flex;align-items:center;justify-content:space-between;gap:10px}'
      + '#setP .lab{font:800 15px/1.25 Cairo,Tahoma,sans-serif;color:#f3e7d4;display:flex;align-items:center;gap:8px}'
      + '#setP .lab svg{width:19px;height:19px;stroke:#ffcf7a;fill:none;stroke-width:2}'
      + '#setP input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:30px;margin:2px 0 0;background:transparent}'
      + '#setP input[type=range]::-webkit-slider-runnable-track{height:10px;border-radius:6px;background:linear-gradient(90deg,#ff3a3a,#b80d0d)}'
      + '#setP input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:28px;height:28px;margin-top:-9px;border-radius:50%;background:radial-gradient(circle at 34% 30%,#fff,#c3cad2 55%,#6f7883);box-shadow:0 0 12px rgba(255,60,60,.85)}'
      + '#setP .tg{position:relative;width:60px;height:32px;flex:0 0 auto;border-radius:999px;background:radial-gradient(ellipse at 50% 40%,#7d1515,#240808);box-shadow:inset 0 0 14px rgba(255,45,45,.65);cursor:pointer}'
      + '#setP .tg b{position:absolute;top:4px;width:26px;height:26px;border-radius:50%;background:radial-gradient(circle at 34% 30%,#fff,#d3dae1 60%,#8b939c);transition:right .16s,left .16s}'
      + '#setP .sg{display:flex;gap:8px;flex:1 1 auto;justify-content:flex-end}'
      + '#setP .sg button{flex:1 1 0;min-height:40px;border:0;border-radius:12px;background:rgba(12,12,14,.9);color:#cfd4da;font:800 15px/1 Cairo,Tahoma,sans-serif;box-shadow:inset 0 0 0 2px rgba(255,70,70,.3);cursor:pointer}'
      + '#setP .sg button.on{background:linear-gradient(180deg,#ff3d3d,#a80d0d);color:#fff;box-shadow:0 0 18px rgba(255,50,50,.7),inset 0 0 0 2px rgba(255,140,140,.85)}'
      + '#setP .name{flex:1 1 auto;min-height:42px;border:0;border-radius:12px;background:rgba(12,12,14,.9);color:#ffe0a6;font:800 15px/1 Cairo,Tahoma,sans-serif;box-shadow:inset 0 0 0 2px rgba(255,70,70,.3);cursor:pointer;padding:0 10px;display:flex;align-items:center;justify-content:center;gap:8px;overflow:hidden}'
      + '#setP .sf{flex:0 0 auto;display:flex;gap:10px;padding:4px 14px calc(8px + env(safe-area-inset-bottom,0px))}'
      + '#setP .sf button{flex:1 1 0;min-height:46px;border:0;border-radius:14px;font:900 17px/1 Cairo,Tahoma,sans-serif;cursor:pointer}'
      + '#setP .sf .ok{background:linear-gradient(180deg,#ff3d3d,#9c0b0b);color:#fff;box-shadow:0 0 20px rgba(255,50,50,.6)}'
      + '#setP .sf .df{background:linear-gradient(180deg,#2a2b30,#141518);color:#fff;box-shadow:inset 0 0 0 2px rgba(255,70,70,.45)}'
      + '#setP .ctry{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:6px}'
      + '#setP .ctry button{min-height:40px;padding:2px;border:0;border-radius:11px;cursor:pointer;font:800 11.5px/1.15 Cairo,Tahoma,sans-serif;background:rgba(12,12,14,.9);color:#cfd4da;box-shadow:inset 0 0 0 2px rgba(255,70,70,.3)}'
      + '#setP .ctry button.on{background:linear-gradient(180deg,#ff3d3d,#a80d0d);color:#fff;box-shadow:0 0 16px rgba(255,50,50,.7),inset 0 0 0 2px rgba(255,140,140,.85)}'
      + '#setP .ctry img{width:20px;height:14px;border-radius:2px;object-fit:cover;display:block;margin:0 auto 3px}'
      + '#setP::before{content:"";position:absolute;inset:0;background:url(racing/screens/settings.jpg) center/cover no-repeat;filter:blur(11px) brightness(.5) saturate(1.05);z-index:-1}'
      + '#setP .stack{display:block}'
      + '#setP .stack .lab{margin-bottom:6px}'
      + '#setP .stack .sg{width:100%}';
    document.head.appendChild(css);
  }
  const old = document.getElementById('setP'); if (old) old.remove();
  const el = document.createElement('div'); el.id = 'setP';
  const IC = { snd: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 8.5a5 5 0 0 1 0 7"/>', mus: '<path d="M9 18V6l10-2v12"/><circle cx="7" cy="18" r="2.4"/><circle cx="17" cy="16" r="2.4"/>', whl: '<circle cx="12" cy="12" r="8.4"/><path d="M12 3.6v6M4.3 15.4l5.6-2M19.7 15.4l-5.6-2"/>', mon: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M9 20h6"/>', pad: '<rect x="2.6" y="8" width="18.8" height="9" rx="4.5"/><path d="M7 11v3M5.5 12.5h3M15.5 11.6h.01M17.6 13.7h.01"/>' };
  el.innerHTML = '<div class="sh"><b>الإعدادات</b><button id="setPClose" aria-label="إغلاق">✕</button></div>'
    + '<div class="sb">'
    + '<div class="card"><div class="row"><span class="lab"><svg viewBox="0 0 24 24">' + IC.snd + '</svg>المؤثرات</span><span id="setPSfxV" style="font:800 15px/1 Cairo;color:#ffcf7a;direction:ltr">0</span></div><input id="setPSfx" type="range" min="0" max="100"></div>'
    + '<div class="card"><div class="row"><span class="lab"><svg viewBox="0 0 24 24">' + IC.mus + '</svg>الموسيقى</span><span id="setPMusV" style="font:800 15px/1 Cairo;color:#ffcf7a;direction:ltr">0</span></div><input id="setPMus" type="range" min="0" max="100"></div>'
    + '<div class="card"><div class="row"><span class="lab"><svg viewBox="0 0 24 24">' + IC.whl + '</svg>مساعد التوجيه</span><div class="tg" id="setPAssist" role="switch"><b></b></div></div></div>'
    + '<div class="card stack"><span class="lab"><svg viewBox="0 0 24 24">' + IC.mon + '</svg>جودة الرسم</span><div class="sg" id="setPQ"></div></div>'
    + '<div class="card stack"><span class="lab"><svg viewBox="0 0 24 24">' + IC.pad + '</svg>الوحدات</span><div class="sg" id="setPU"></div></div>'
    + '<div class="card"><div class="row"><span class="lab"><svg viewBox="0 0 24 24">' + IC.pad + '</svg>الاسم</span><button class="name" id="setPName"></button></div></div>'
    + '<div class="card"><div class="row"><span class="lab">كود حسابك</span>'
    + '<b id="setPCode" style="font:900 16px/1 Cairo,Tahoma,sans-serif;color:#ffd45a;letter-spacing:3px;direction:ltr">— — — —</b>'
    + '<button id="setPCopy" style="min-height:38px;padding:0 12px;border:1px solid rgba(255,212,90,.45);border-radius:10px;background:rgba(255,212,90,.12);color:#ffd45a;font:800 13px/1 Cairo,Tahoma,sans-serif;cursor:pointer">نسخ</button></div>'
    + '<button id="setPRestore" style="width:100%;min-height:44px;margin-top:7px;border:0;border-radius:12px;background:linear-gradient(180deg,#ff3d3d,#9c0b0b);color:#fff;font:900 15px/1 Cairo,Tahoma,sans-serif;cursor:pointer">استرجاع حساب</button></div>'
    + '<div class="card"><span class="lab">الدولة</span><div class="ctry" id="setPCtry"></div></div>'
    + '</div>'
    + '<div class="sf"><button class="ok" id="setPOk">تم</button><button class="df" id="setPDef">الافتراضي</button></div>'
;
  document.body.appendChild(el);
  const q = (x) => el.querySelector(x);
  const sfx = q('#setPSfx'), mus = q('#setPMus');
  sfx.value = SET.sfx; mus.value = SET.music;
  const showV = () => { q('#setPSfxV').textContent = sfx.value; q('#setPMusV').textContent = mus.value; };
  showV();
  {   /* the account card in portrait: code, copy, and the restore sheet */
    const codeEl = q('#setPCode');
    const paintCode = () => { let c = ''; try { const st = window.EARN && EARN.state ? EARN.state() : null; if (st && st.code) c = String(st.code).toUpperCase().slice(0, 12); } catch (e) { } codeEl.textContent = c || '— — — —'; };
    window.__setPCodePaint = paintCode; paintCode();
    q('#setPCopy').onclick = () => {
      try { sfx('click'); } catch (e) { }
      const t = String(codeEl.textContent || '').replace(/[^A-Z0-9]/g, '');
      if (t.length < 6) { codeEl.textContent = '— — — —'; return; }
      try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t); } } catch (e) { }
      try { const r = document.createRange(); r.selectNodeContents(codeEl); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); document.execCommand('copy'); } catch (e) { }
    };
    q('#setPRestore').onclick = () => { try { sfx('click'); } catch (e) { } restoreSheet(paintCode); };
  }
  sfx.oninput = () => { SET.sfx = +sfx.value; showV(); setAudio(); setSave(); };
  mus.oninput = () => { SET.music = +mus.value; showV(); setAudio(); setSave(); };
  const kb = q('#setPAssist b');
  const drawTg = () => { kb.style.right = SET.assist ? '6px' : 'auto'; kb.style.left = SET.assist ? 'auto' : '6px'; };
  drawTg();
  q('#setPAssist').onclick = () => { SET.assist = 1; drawTg(); setSave(); sfx0(); };
  const sfx0 = () => { try { sfx('click'); } catch (e) { } };
  const seg = (host, items, cur, pick) => {
    const draw = () => { host.innerHTML = ''; items.forEach(([v, t]) => { const b = document.createElement('button'); b.textContent = t; if (v === cur()) b.className = 'on'; b.onclick = () => { pick(v); draw(); sfx0(); }; host.appendChild(b); }); };
    draw();
  };
  seg(q('#setPQ'), [['auto', 'تلقائي'], ['low', 'منخفضة'], ['high', 'عالية']], () => SET.quality, (v) => { SET.quality = v; S.quality = v; qLevel = v === 'auto' ? (matchMedia('(pointer:coarse)').matches ? 1 : 2) : QLEVELS.indexOf(v); _baseLevel = qLevel; _rung = 0; applyQuality(); setSave(); });
  seg(q('#setPU'), [[0, 'كم/س'], [1, 'ميل/س']], () => SET.units, (v) => { SET.units = v; setSave(); });
  const paintName = () => { const t = nameNow() || 'اكتب اسمك'; q('#setPName').innerHTML = '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + t + '</span><span style="opacity:.85;flex:0 0 auto">✎</span>'; };
  paintName();
  q('#setPName').onclick = () => { sfx0(); openRename(() => { paintName(); }); };
  q('#setPOk').onclick = () => { sfx0(); setSave(); closeSettings(); };
  q('#setPDef').onclick = () => { SET = Object.assign({}, SET_DEF); setAudio(); S.quality = SET.quality; qLevel = matchMedia('(pointer:coarse)').matches ? 1 : 2; _baseLevel = qLevel; _rung = 0; applyQuality(); setSave(); sfx0(); closeSettings(); openSettings(); };
  const ctryBox = q('#setPCtry');
  const ctryDraw = () => {
    ctryBox.innerHTML = '';
    const cur = ctryNow();
    for (const id of CTRY_LIST) {
      const b = document.createElement('button');
      if (id === cur) b.className = 'on';
      const im = document.createElement('img'); im.src = flagSrc(id); im.alt = '';
      const t = document.createElement('span'); t.textContent = CTRY_LABEL[id]; t.style.display = 'block';
      b.appendChild(im); b.appendChild(t);
      b.onclick = () => { ctrySet(id); sfx0(); ctryDraw(); };
      ctryBox.appendChild(b);
    }
  };
  ctryDraw();
  q('#setPClose').onclick = () => { sfx0(); closeSettings(); };
  addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSettings(); }, { once: true });
}

/* ---------- settings toggle + desktop keys ---------- */
{
  const sb = $('#setBtn'), adv = $('#adv');
  if (sb) sb.onclick = () => { sfx('click'); audioInit(); openSettings(); };
  const ax = $('#advX'); if (ax) ax.onclick = () => { adv.classList.remove('on'); sb.setAttribute('aria-expanded', 'false'); sfx('click'); };
  document.querySelectorAll('#menu [data-st]').forEach((el) => { el.addEventListener('click', () => { const t = el.getAttribute('data-st'); if (!t) return; sfx('click'); audioInit(); if (t === 'المتجر') { openStore(); return; } if (t === 'التحديات' || t === 'التحديات اليومية') { openChallenges(); return; } if (t === 'الترتيب') { openBoard(true); return; } if (t === 'السيارات') { openCars(); return; } if (t === 'طور القصة') { openChamp(); return; } }); });
  { const cb2 = $('#cupBtn'); if (cb2) cb2.addEventListener('click', () => { sfx('click'); audioInit(); cupBackTo = 'menu'; openCup(); }); }
  { const chb = $('#champBtn'); if (chb) chb.addEventListener('click', () => { sfx('click'); audioInit(); openChamp(); }); }
  { const gb = $('#garageBtn'); if (gb) gb.addEventListener('click', () => { sfx('click'); audioInit(); openGarage(); });
    const gbk = $('#garBack'); if (gbk) gbk.onclick = () => { sfx('click'); $('#gar').classList.remove('on'); };
    const gbuy = $('#garBuy'); if (gbuy) gbuy.onclick = () => { const k = garSel; if (garBuy(k)) sfx('click'); };
    const nc = $('#navCars'); if (nc) nc.addEventListener('click', () => { sfx('click'); audioInit(); openCars(); }); }
  if (matchMedia('(pointer:fine)').matches && innerWidth >= 700) { const hn = $('#hint'); if (hn) hn.innerHTML = 'الأسهم ← → للتوجيه · Space نيترو · E سلاح · C كاميرا'; }
  addEventListener('keydown', (e) => { if ((e.code === 'KeyE' || e.code === 'ControlLeft') && player && state === 'race') useItem(player); });
}

/* ---------- rocket lock marker on the car ahead ---------- */
let lockEl = null; const _lv = new THREE.Vector3();
function lockTarget() { if (!player || !player.item || player.item !== 'rocket') return null;
  /* a cruiser in the cone shows the lock marker like any rival; with nothing ahead the marker shows
     what the rocket will turn round and take, so the rear shot is aimed at something he can see */
  for (const side of [1, -1]) {
    let tg = null, bd = 1e9;
    for (const o of weaponCars()) {
      if (o === player || o.finished || o.left) continue;
      const dx = o.x - player.x, dz = o.z - player.z, d = Math.hypot(dx, dz); if (d < 1 || d > 900) continue;
      const along = (Math.sin(player.h) * dx + Math.cos(player.h) * dz) / d;
      if (side > 0 ? along < 0.25 : along > -0.25) continue;
      if (d < bd) { bd = d; tg = o; }
    }
    if (bd < 900) return tg;
  }
  return null; }
function lockUpdate() {
  if (!lockEl) { lockEl = document.createElement('div'); lockEl.id = 'lock'; lockEl.innerHTML = '<b></b><i></i>'; document.body.appendChild(lockEl); }
  const tg = state === 'race' ? lockTarget() : null; if (!tg) { lockEl.style.display = 'none'; return; }
  _lv.set(tg.x, tg.y + 1.5, tg.z).project(camera); if (_lv.z > 1 || Math.abs(_lv.x) > 1.1 || Math.abs(_lv.y) > 1.1) { lockEl.style.display = 'none'; return; }
  lockEl.style.display = 'block'; lockEl.style.left = ((_lv.x + 1) / 2 * innerWidth) + 'px'; lockEl.style.top = ((1 - _lv.y) / 2 * innerHeight) + 'px'; lockEl.firstChild.textContent = tg.name || '';
}
window.__hitBanner = hitBanner;

/* ---------- country plate: his own pick, guessed from the network, never verified ---------- */
const CTRY_LIST = ['egypt', 'saudi', 'uae', 'qatar', 'kuwait', 'jordan', 'morocco', 'palestine', 'lebanon'];
const CTRY_LABEL = { egypt: 'مصر', saudi: 'السعودية', uae: 'الإمارات', qatar: 'قطر', kuwait: 'الكويت', jordan: 'الأردن', morocco: 'المغرب', palestine: 'فلسطين', lebanon: 'لبنان' };
const CTRY_FLAG = { egypt: 'eg', saudi: 'sa', uae: 'ae', qatar: 'qa', kuwait: 'kw', jordan: 'jo', morocco: 'ma', palestine: 'ps', lebanon: 'lb' };
const CTRY_ID = { EG: 'egypt', SA: 'saudi', AE: 'uae', QA: 'qatar', KW: 'kuwait', JO: 'jordan', MA: 'morocco', PS: 'palestine', LB: 'lebanon' };
const flagSrc = (cc) => 'racing/flags/' + (CTRY_FLAG[cc] || 'eg') + '.png';
function ctryGuess() {   /* what the network suggests, nothing more: the plate is never verified */
  let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { }
  const TZ = { 'Africa/Cairo': 'egypt', 'Asia/Riyadh': 'saudi', 'Asia/Dubai': 'uae', 'Asia/Qatar': 'qatar', 'Asia/Kuwait': 'kuwait', 'Asia/Amman': 'jordan', 'Africa/Casablanca': 'morocco', 'Asia/Gaza': 'palestine', 'Asia/Hebron': 'palestine', 'Asia/Beirut': 'lebanon' };
  if (TZ[tz]) return TZ[tz];
  const R = { eg: 'egypt', sa: 'saudi', ae: 'uae', qa: 'qatar', kw: 'kuwait', jo: 'jordan', ma: 'morocco', ps: 'palestine', lb: 'lebanon' };
  let lang = ''; try { lang = (navigator.language || '').toLowerCase(); } catch (e) { }
  return R[lang.split('-')[1]] || 'egypt';
}
function ctryGet() { try { const v = localStorage.getItem('ar-cc'); if (v && CTRY_LABEL[v]) return v; } catch (e) { } return null; }
function ctryServer() {   /* what the account already holds, or null on a first run */
  try { const st = window.EARN && EARN.state ? EARN.state() : null; const c = st && st.country; if (typeof c === 'string' && c) return CTRY_ID[c.toUpperCase()] || null; } catch (e) { }
  return null;
}
function ctrySet(v, cb) {   /* local cache first, then the server; it answers with the plate it now holds */
  if (!CTRY_LABEL[v]) return;
  try { localStorage.setItem('ar-cc', v); } catch (e) { }
  const code = CTRY_FLAG[v];
  if (window.EARN && EARN.setCountry) {
    try { EARN.setCountry(code).then((r) => { if (cb) cb(r || { ok: true }); }).catch(() => { if (cb) cb({ ok: false, err: 'offline' }); }); return; } catch (e) { }
  }
  if (cb) cb({ ok: true, local: true, country: code });
}
const ctryNow = () => ctryServer() || ctryGet() || ctryGuess();

/* ---------- country board: the server's rows, or an honest empty state ---------- */
let ctryBoard = { code: null, rows: null, err: null, busy: false, settled: false };
function ctryBoardLoad() {
  const code = CTRY_FLAG[ctryNow()];
  if (ctryBoard.code === code && (ctryBoard.busy || ctryBoard.settled || (ctryBoard.rows && ctryBoard.rows.length))) return;   /* an empty board is drawn once and left alone; a fresh visit re-checks */
  if (!(window.EARN && EARN.board)) { ctryBoard = { code, rows: [], err: 'nofn', busy: false, settled: true }; return; }
  ctryBoard = { code, rows: null, err: null, busy: true, settled: false };
  const done = (rows, err) => { ctryBoard = { code, rows: rows || [], err: err || null, busy: false, settled: true }; if (boardTab === 'ctry') { scrClose(); openBoard(); } };
  try { Promise.race([EARN.board(code, 50), new Promise((res) => setTimeout(() => res('__timeout'), 6000))]).then((r) => { if (r === '__timeout') { done([], 'timeout'); return; } done(Array.isArray(r) ? r : (r && r.rows) || [], null); }).catch(() => done([], 'offline')); }
  catch (e) { done([], 'offline'); }
}

/* ---------- online: lobby UI + glue to online.js ---------- */
{
  const COL = ['#d63a3a', '#e8b10c', '#2c9a4a', '#7a45c8', '#2f6fd8', '#cfd4dc'];
  let O = null; const L = { on: false };
  const ar = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
  const myName = () => { let n = $('#lobName').value.trim().slice(0, 14); if (!n) { n = 'لاعب' + (10 + Math.floor(Math.random() * 90)); $('#lobName').value = n; } localStorage.setItem('aq-name', n); return n; };
  /* the room's real size, as the host created it: 0 means there is no room yet and the picker is the host's own choice */
  let roomSeats = 0, roomHost = false, waBtn = null, capPaint = () => { };
  const cb = () => ({
    onLobby: draw, onStatus: (m) => { $('#lobMsg').textContent = m; }, onNet: (n) => showNet(n),
    onStart: (info) => { if (!L.on) return; ONLINE = info; $('#lobby').classList.remove('on'); L.on = false; startGame(); },
    onState: (id, m) => remoteState(id, m), onEvent: (m) => netEvent(m), onPeerLeft: (id) => peerLeft(id), onHostLeft: () => { if (ONLINE) { flashMsg('صاحب الغرفة خرج'); setTimeout(() => toMenu(), 1500); } else { $('#lobMsg').textContent = 'صاحب الغرفة خرج'; } },
    laps: () => S.laps,
  });
  /* a private room that already has a code must not be replaced by a stray tap: the code is what a player
     reads out to his friends. The create button turns into "new room" and needs a second, deliberate tap. */
  let privArm = false;
  function draw(info) {
    const el = $('#slots'); el.innerHTML = ''; const pl = (info && info.players) || [];
    const seats = Math.max(2, Math.min(9, (info && info.seats) || 6));
    for (let i = 0; i < seats; i++) { const p = pl[i]; const d = document.createElement('div'); d.className = 'sl' + (p ? (info.me === p.id ? ' me' : '') : ' emp'); d.style.setProperty('--c', COL[i % 6]); d.innerHTML = p ? `<div class="av">${p.name[0]}</div><div class="nm"></div><div class="tg">${info.me === p.id ? 'أنت' : 'جاهز ✓'}</div>` : '<div class="av">+</div><div class="nm">في الانتظار</div><div class="tg"></div>'; if (p) { const nm = d.querySelector('.nm'); if (p.cc && CTRY_FLAG[p.cc]) { const fl = document.createElement('img'); fl.src = flagSrc(p.cc); fl.alt = ''; fl.style.cssText = 'width:16px;height:11px;border-radius:2px;object-fit:cover;vertical-align:-1px;margin-inline-end:6px;box-shadow:0 0 0 1px rgba(0,0,0,.4)'; nm.appendChild(fl); } nm.appendChild(document.createTextNode(arN(String(p.name))));   /* one numeral system in the seat row: the counter beside it is Arabic-Indic too */ } el.appendChild(d); }
    /* the counter and the bar follow the seats actually drawn, so the number can never disagree with the grid under it */
    const drawn = Math.max(1, el.children.length);
    $('#lobCnt').textContent = `${ar(pl.length)}/${ar(drawn)}`; $('#lobBar').style.width = Math.min(100, pl.length / drawn * 100) + '%';
    if (info && info.code) roomSeats = seats; else if (!info) roomSeats = 0; /* landing screen: back to the picker; a peek keeps the size it found */
    roomHost = !!(info && info.role === 'host'); capPaint();
    if (waBtn) waBtn.style.display = (info && info.code && info.mode === 'priv') ? 'flex' : 'none'; /* only a room with a code has something to share */
    const host = info && info.role === 'host', pub = info && info.mode === 'pub';
    if (info && info.code && info.mode === 'priv') { $('#privOut').textContent = 'الكود: ' + '\u2068' + info.code + '\u2069' + ' (اضغط للنسخ)'; $('#privOut').dataset.c = info.code; }
    else if (!(info && info.code)) { $('#privOut').dataset.c = ''; $('#privOut').textContent = ''; privArm = false; }   /* left the room: the code is dead, and so is the guard */
    { const pn = $('#privNew'); const live = !!(info && info.code && info.mode === 'priv');
      if (pn) {
        if (!live) { privArm = false; pn.textContent = 'أنشئ غرفة'; pn.classList.remove('alt'); pn.style.display = ''; }
        else if (host) { pn.style.display = ''; pn.classList.toggle('alt', !privArm); if (!privArm) pn.textContent = 'غرفة جديدة'; }
        else { pn.style.display = 'none'; }   /* a guest does not get to replace the host's room */
      } }
    if (pub) $('#lobMsg').textContent = pl.length < 2 ? 'منتظرين لاعبين…' + (info.left ? ` (${ar(info.left)})` : '') : (info.left != null ? `تبدأ بعد ${ar(info.left)} ث أو لما تكتمل ٦` : 'جاري الانتظار');
    else $('#lobMsg').textContent = !info || !info.code ? '' : host ? (pl.length < 2 ? 'ابعت الكود لصحابك وانتظرهم' : 'اضغط «ابدأ» لما صحابك يدخلوا') : 'في انتظار صاحب الغرفة يضغط ابدأ';
    $('#privStart').style.display = host && info.mode === 'priv' && pl.length >= 2 ? '' : 'none';
  }
  function open() {
    cleanup(); L.on = true; $('#lobName').value = localStorage.getItem('aq-name') || ''; $('#lobTitle').textContent = 'العب أونلاين'; $('#lobby').classList.add('on', 'pick'); $('#privP').classList.remove('on');
    $('#privOut').textContent = ''; $('#privOut').dataset.c = ''; privArm = false;   /* a code from an earlier room must not survive the panel closing */
    draw(null);
    /* the preview opens on the size he last chose, not a hard 6 that disagrees with what the room will be */
    { const n = +(localStorage.getItem('aq-seats') || 6); if (n >= 2 && n <= 9) draw({ players: [], seats: n, mode: 'priv', role: 'host', me: null, code: null }); }
    audioInit(); sfx('click');
  }
  function cleanup() { if (O) { O.leave(); O = null; } }
  function close() { cleanup(); L.on = false; $('#lobby').classList.remove('on'); }
  async function go(mode) {
    $('#lobby').classList.remove('pick'); $('#privP').classList.toggle('on', mode === 'priv'); $('#lobby').classList.toggle('inpriv', mode === 'priv'); $('#lobTitle').textContent = mode === 'pub' ? 'غرفة عامة' : 'غرفة خاصة';
    { const n = +(localStorage.getItem('aq-seats') || 6);   /* the private panel opens on the size he last chose */
      draw(mode === 'priv' && n >= 2 && n <= 9 ? { players: [], seats: n, mode: 'priv', role: 'host', me: null, code: null } : null); }
    $('#lobNote').textContent = mode === 'pub' ? 'بتبدأ لما تكتمل ٦، أو بعد المهلة لو فيه ٢ على الأقل. تقدر تخرج في أي وقت' : 'مفيش بدء تلقائي. صاحب الغرفة بس هو اللي بيضغط ابدأ'; sfx('click');
    if (mode === 'pub') { cleanup(); O = createOnline(cb()); try { await O.publicSearch(myName(), S.car, capGet(), ctryNow()); } catch (e) { $('#lobMsg').textContent = 'تعذّر الاتصال. جرّب تاني'; } }
    else $('#lobMsg').textContent = 'أنشئ غرفة أو اكتب كود صاحبك';
  }
  $('#pickPub').onclick = () => go('pub'); $('#pickPriv').onclick = () => go('priv');
  $('#onlineBtn').onclick = open; $('#lobX').onclick = $('#lobLeave').onclick = close;
  $('#lobName').oninput = () => localStorage.setItem('aq-name', $('#lobName').value);
  $('#privNew').onclick = async () => {
    const live = $('#privOut').dataset.c;
    if (live && !privArm) {
      privArm = true; sfx('click');
      $('#privNew').textContent = 'متأكد؟ الغرفة الحالية هتتقفل';
      $('#lobMsg').textContent = 'الكود ' + live + ' هيبطل. اضغط تاني لو عايز غرفة جديدة';
      setTimeout(() => { if (privArm) { privArm = false; $('#privNew').textContent = 'غرفة جديدة'; $('#privNew').classList.add('alt'); } }, 6000);
      return;
    }
    privArm = false; $('#privOut').dataset.c = ''; $('#privOut').textContent = '';
    cleanup(); O = createOnline(cb()); $('#lobMsg').textContent = 'بنجهّز الغرفة…'; try { await O.host('priv', myName(), S.car, capGet(), ctryNow()); } catch (e) { $('#lobMsg').textContent = 'تعذّر إنشاء الغرفة'; } };
  $('#privJoin').onclick = async () => {
    const c = $('#privCode').value.trim().toUpperCase(); if (!/^[A-Z0-9]{6}$/.test(c)) { $('#lobMsg').textContent = 'الكود ٦ حروف/أرقام'; return; }
    cleanup(); O = createOnline(cb()); $('#lobMsg').textContent = 'بندخل الغرفة…';
    try { await O.join(c, myName(), S.car, 20000, ctryNow()); } catch (e) { $('#lobMsg').textContent = e.message === 'nocode' ? 'مفيش غرفة بالكود ده' : e.message === 'full' ? 'الغرفة مليانة' : 'تعذّر الاتصال (الشبكة ممكن تمنع الاتصال المباشر)'; cleanup(); }
  };
  $('#privStart').onclick = () => { if (O) O.start(); };
  $('#privOut').onclick = () => { const c = $('#privOut').dataset.c; if (!c) return; const url = location.origin + location.pathname + '?room=' + c; try { if (navigator.share) navigator.share({ title: 'سباق', text: 'ادخل غرفتي: ' + c, url }); else navigator.clipboard.writeText(url); } catch (e) { /* ignore */ } };
  const rm = Q.get('room'); if (rm && /^[A-Za-z0-9]{6}$/.test(rm)) { setTimeout(() => { open(); $('#pickPriv').click(); $('#privCode').value = rm.toUpperCase(); }, 600); }
  // state sender (independent of render rate)
  setInterval(() => {
    if (!ONLINE || !O || !player || !(state === 'race' || state === 'cd' || state === 'finished')) return; const c = player;
    O.sendState({ x: +c.x.toFixed(2), y: +c.y.toFixed(2), z: +c.z.toFixed(2), h: +c.h.toFixed(3), vx: +c.vx.toFixed(2), vz: +c.vz.toFixed(2), sp: +c.speed.toFixed(1), idx: c.idx, pr: c.prog, lap: c.lap, lat: +(c.lat || 0).toFixed(1), b: c.boost ? 1 : 0, st: +(c.steer || 0).toFixed(2), fin: c.finished ? +c.fin.toFixed(2) : 0, sh: c.shield > 0 ? 1 : 0, sn: c.stun > 0 ? 1 : 0 });
  }, 66);
  /* ---- room size: the creator picks 2 to 9 seats, a joiner sees the size before entering ---- */
  const capRow = document.createElement('div'); capRow.id = 'privCapRow';
  const capLine = document.createElement('div'); capLine.className = 'lrow';
  const capLab = document.createElement('span'); capLab.textContent = 'الغرفة بتشيل'; capLab.style.cssText = 'align-self:center;font-weight:900;font-size:13px;opacity:.85;white-space:nowrap';
  const capWrap = document.createElement('div'); capWrap.style.cssText = 'display:flex;gap:3px;flex:1';
  let capN = +(localStorage.getItem('aq-seats') || 6); if (!(capN >= 2 && capN <= 9)) capN = 6;
  const capHint = document.createElement('div'); capHint.style.cssText = 'font-size:10px;line-height:1.5;opacity:.62;text-align:center;font-weight:700';
  /* the row shows the room's real size the moment a room exists; the host's own pick only before that, so a guest
     can never be shown 6 in a room that holds 9, and can never touch the creator's size */
  capPaint = () => {
    const lock = roomSeats > 0, shown = lock ? roomSeats : capN;
    for (const b of capWrap.children) { const on = +b.dataset.n === shown; b.style.background = on ? '#ffd45a' : 'rgba(255,255,255,.08)'; b.style.color = on ? '#1a1030' : '#fff'; b.disabled = lock; b.style.opacity = lock && !on ? '.4' : '1'; b.style.cursor = lock ? 'default' : 'pointer'; }
    capHint.textContent = lock ? (roomHost ? 'الحجم اتحدد وقت إنشاء الغرفة' : 'الحجم بيحدده صاحب الغرفة') : 'اختار عدد اللاعبين قبل ما تعمل الغرفة';
  };
  for (let n = 2; n <= 9; n++) { const b = document.createElement('button'); b.dataset.n = n; b.textContent = arN(n); b.style.cssText = 'flex:1;min-width:26px;min-height:34px;padding:0;font-weight:900;font-size:14px;border-radius:9px'; b.onclick = () => { if (roomSeats > 0) return; capN = n; localStorage.setItem('aq-seats', String(n)); capPaint(); sfx('click'); draw({ players: [], seats: n, mode: 'priv', role: 'host', me: null, code: null }); };   /* the grid follows the chip: it used to keep showing 6 */ capWrap.appendChild(b); }
  capLine.appendChild(capLab); capLine.appendChild(capWrap); capRow.appendChild(capLine); capRow.appendChild(capHint);
  { const pp = document.getElementById('privP'); if (pp) pp.insertBefore(capRow, pp.firstChild); }
  capPaint();
  const capGet = () => capN;

  /* ---- one tap: the code and the link, already written, straight into WhatsApp (the copy button is untouched) ---- */
  waBtn = document.createElement('button');
  waBtn.id = 'privWa';
  /* unmistakably WhatsApp: brand green, white glyph on the leading edge, the lobby's own radius and height */
  waBtn.style.cssText = 'min-height:44px;font-weight:900;font-size:15px;display:flex;align-items:center;justify-content:center;gap:9px;margin-top:2px;background:#25d366;border:1px solid #25d366;border-radius:14px;color:#fff';
  waBtn.style.display = 'none';
  waBtn.innerHTML = '<svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor" aria-hidden="true" style="flex:0 0 auto"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38c1.45.79 3.08 1.21 4.79 1.21 5.46 0 9.91-4.45 9.91-9.91S17.5 2 12.04 2zm5.8 14.06c-.24.68-1.4 1.3-1.93 1.35-.53.05-1.02.23-3.45-.72-2.92-1.15-4.75-4.2-4.89-4.39-.14-.19-1.14-1.52-1.14-2.9 0-1.38.72-2.06.98-2.34.26-.28.56-.35.75-.35.19 0 .38 0 .54.01.17.01.4-.07.63.48.24.56.81 1.97.88 2.11.07.14.12.31.02.5-.09.19-.19.31-.38.53-.19.22-.28.33-.4.52-.12.19-.26.4-.11.66.15.26.66 1.09 1.42 1.77.97.87 1.79 1.14 2.05 1.27.26.13.41.11.56-.07.15-.18.65-.76.82-1.02.17-.26.35-.22.59-.13.24.09 1.53.72 1.79.85.26.13.43.19.5.3.06.11.06.65-.18 1.33z"/></svg><span>شارك الكود على واتساب</span>';
  const waText = (code) => 'تعالى نلعب سباق أونلاين 🏁\nكود الغرفة: ' + code + '\n' + location.origin + location.pathname + '?room=' + code;
  const waUrl = (code) => 'https://wa.me/?text=' + encodeURIComponent(waText(code)).replace(/%20/g, '+');
  window.__waUrl = waUrl; /* diag: the exact link the button opens */
  waBtn.onclick = () => { const c = $('#privOut').dataset.c; if (!c) { $('#lobMsg').textContent = 'لسه مفيش كود'; return; } sfx('click'); const u = waUrl(c); try { const w = window.open(u, '_blank'); if (!w) location.href = u; } catch (e) { location.href = u; } };
  { const po = $('#privOut'); if (po && po.parentNode) po.parentNode.insertBefore(waBtn, po.nextSibling); }

  /* ---- live network readout: ping, path, seats ---- */
  const chip = document.createElement('div');
  chip.style.cssText = 'position:fixed;top:8px;left:8px;z-index:9;font:900 12px/1.15 Cairo,sans-serif;padding:4px 8px;border-radius:9px;background:rgba(10,6,24,.72);color:#ffe9a8;display:none;pointer-events:none;direction:ltr';
  document.body.appendChild(chip);
  function showNet(n) { window.__net = n; if (!n) return; const live = n.peers > 0; chip.style.display = live ? 'block' : 'none'; chip.textContent = (n.rtt || 0) + 'ms ' + (n.transport === 'p2p' ? 'P2P' : 'RELAY') + ' ' + (n.peers + 1) + '/' + (roomSeats || capN); }

  /* ---- a typed code tells you the room's size before you commit ---- */
  let peekTimer = 0;
  $('#privCode').addEventListener('input', () => {
    const c = $('#privCode').value.trim().toUpperCase();
    clearTimeout(peekTimer);
    if (!/^[A-Z0-9]{6}$/.test(c)) { if (!(O && O.info && O.info().code)) { roomSeats = 0; draw(null); } return; }
    peekTimer = setTimeout(async () => {
      try { const t = createOnline(cb()); const inf = await t.peek(c); t.leave(); roomSeats = Math.max(2, Math.min(9, inf.seats || 0)); roomHost = false;
        const ph = []; for (let i = 0; i < Math.min(inf.filled || 0, roomSeats); i++) ph.push({ id: 'peek' + i, name: 'لاعب' });
        draw({ players: ph, seats: roomSeats, mode: 'priv', role: null, me: null, code: null }); /* slots and counter follow the room too, not the local 6 */
        $('#lobMsg').textContent = 'الغرفة بتشيل ' + ar(roomSeats) + ' · فيها ' + ar(inf.filled); }
      catch (e) { if (!(O && O.info && O.info().code)) { roomSeats = 0; draw(null); } $('#lobMsg').textContent = 'مفيش غرفة بالكود ده'; }
    }, 350);
  });

  /* the commentator script and its manifest are fetched in idle time after the first frame,
   never on the open path, and nothing plays until a race actually starts */
(function () { const kick = () => { try { cmLoad(); } catch (e) { } }; if (window.requestIdleCallback) requestIdleCallback(kick, { timeout: 2000 }); setTimeout(kick, 2200); })();
window.__diag = () => ({ state, cars: cars.length, net: window.__net || null, q: qLevel, pr: renderer.getPixelRatio(), prog: player ? +player.prog.toFixed(1) : 0, fin: !!(player && player.finished), rank: player ? rankOf(player) : 0, diff: S.diff | 0, road: +ROAD.toFixed(2), lapsN: laps, rivals: Math.max(0, cars.length - 1), skills: cars.filter((c) => !c.human).map((c) => +((c.skill || 0)).toFixed(3)), defend: cars[1] ? (cars[1].defend || 0) : 0, rprog: cars.filter((c) => !c.human).map((c) => +((c.prog || 0)).toFixed(1)), rfin: cars.filter((c) => !c.human).map((c) => c.finished ? +((c.fin || 0)).toFixed(2) : null), lapsDone: player ? (player.lap | 0) : 0 });
  window.__endOnline = () => { cleanup(); };
  window.__online = () => O;
}

/* ---------- sun glare: soft CSS flare where the sun is on screen ---------- */
let glareEl = null; const _gv = new THREE.Vector3();
let _gcE = null;
function glareUpdate() {
  if (!glareEl) { glareEl = document.createElement('div'); glareEl.id = 'glare'; document.body.insertBefore(glareEl, document.getElementById('vig')); }
  if (!ENV || ENV.ring || ENV.sunI < 1.2 || (state !== 'race' && state !== 'cd' && state !== 'finished')) { glareEl.style.opacity = 0; return; }
  _gv.copy(camera.position).addScaledVector(SUNDIR, 1000).project(camera);
  if (_gv.z > 1) { glareEl.style.opacity = 0; return; }
  const edge = Math.max(Math.abs(_gv.x), Math.abs(_gv.y)); const o = clamp(1.25 - edge, 0, 1) * Math.min(1, ENV.sunI / 3);
  glareEl.style.opacity = o.toFixed(2); glareEl.style.left = ((_gv.x + 1) / 2 * innerWidth) + 'px'; glareEl.style.top = ((1 - _gv.y) / 2 * innerHeight) + 'px';
  if (_gcE !== ENV) { _gcE = ENV; glareEl.style.setProperty('--gc', '#' + new THREE.Color(ENV.sunC).getHexString()); }
}

/* ---------- version + fps meter (long-press the time box, or ?debug) ---------- */
const BUILD = 'v' + CACHE_V + ' · ' + 'b20261204e-items';
(function () {
  const fb = document.createElement('div'); fb.id = 'fpsb'; fb.style.cssText = 'position:fixed;left:6px;top:calc(env(safe-area-inset-top,0px) + 96px);z-index:60;background:rgba(0,0,0,.6);color:#9f9;font:11px/1.3 monospace;padding:3px 6px;border-radius:6px;pointer-events:none;display:none;direction:ltr;white-space:pre';
  document.body.appendChild(fb); let on = !!DEBUG, fr = 0, t0 = performance.now(), worst = 0, last = t0;
  const tick = (t) => { requestAnimationFrame(tick); worst = Math.max(worst, t - last); last = t; fr++; if (t - t0 >= 1000) { if (on) fb.textContent = Math.round(fr * 1000 / (t - t0)) + ' fps · worst ' + Math.round(worst) + 'ms\nres ' + (renderer.getPixelRatio()).toFixed(2) + ' q' + qLevel + ' cam' + camMode + '\n' + BUILD; fr = 0; worst = 0; t0 = t; } };
  requestAnimationFrame(tick);
  const set = (v) => { on = v; fb.style.display = v ? 'block' : 'none'; };
  set(on); let tm; const tn = document.getElementById('timeN'); const box = tn && tn.parentElement;
  if (box) { box.addEventListener('touchstart', () => { tm = setTimeout(() => set(!on), 600); }, { passive: true }); box.addEventListener('touchend', () => clearTimeout(tm)); box.addEventListener('mousedown', () => { tm = setTimeout(() => set(!on), 600); }); box.addEventListener('mouseup', () => clearTimeout(tm)); }
  const adv = document.getElementById('adv'); if (adv) { const d = document.createElement('div'); d.style.cssText = 'text-align:center;font-size:11px;opacity:.6;margin-top:8px;direction:ltr'; d.textContent = BUILD; const b = document.createElement('button'); b.className = 'setb'; b.style.marginTop = '8px'; b.textContent = '📈 عدّاد الإطارات'; b.onclick = () => set(!on); adv.appendChild(b); adv.appendChild(d); }
})();

/* ---------- add to home screen: one quiet offer inside the menu, never a nag ---------- */
const A2H_KEY = 'ar-a2h';
let _a2hEv = null;
const a2hEl = () => document.getElementById('a2h');
function a2hInstalled() { try { return matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; } }
function a2hSnoozed() { try { const t = +(JSON.parse(localStorage.getItem(A2H_KEY) || '{}').t || 0); return Date.now() - t < 14 * 864e5; } catch (e) { return false; } }
function a2hShow() {
  const b = a2hEl(); if (!b) return;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  b.hidden = !(!a2hInstalled() && !a2hSnoozed() && (_a2hEv || ios));
}
function a2hHide() { const b = a2hEl(); if (b) b.hidden = true; const sh = document.getElementById('a2hSheet'); if (sh) sh.hidden = true; }
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); _a2hEv = e; a2hShow(); });
addEventListener('appinstalled', () => { _a2hEv = null; a2hHide(); });
document.addEventListener('click', async (e) => {
  const x = e.target.closest && e.target.closest('#a2hX');
  const b = e.target.closest && e.target.closest('#a2h');
  const ok = e.target.closest && e.target.closest('#a2hOk');
  if (x) { e.stopPropagation(); try { localStorage.setItem(A2H_KEY, JSON.stringify({ t: Date.now() })); } catch (er) { } a2hHide(); return; }
  if (ok) { a2hHide(); return; }
  if (!b) return;
  if (_a2hEv) { const ev = _a2hEv; _a2hEv = null; a2hHide(); try { ev.prompt(); await ev.userChoice; } catch (er) { } return; }
  const sh = document.getElementById('a2hSheet'); if (sh) sh.hidden = false;
}, true);
setTimeout(a2hShow, 1200);

/* ---------- the webview warning: this browser is not keeping the account ---------- */
function inAppShell() {   /* an in-app browser keeps its storage until the app closes, and sometimes not that long */
  const ua = navigator.userAgent || '';
  return /Telegram|WhatsApp|FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|Twitter/i.test(ua)
    || !!window.TelegramWebviewProxy
    || (/Android/i.test(ua) && /;\s*wv\)/i.test(ua))
    || (/iPhone|iPad|iPod/i.test(ua) && !/Safari/i.test(ua));
}
function storageOk() {   /* can this browser hold a value at all? */
  try {
    const k = 'ar-probe', v = String(Date.now());
    localStorage.setItem(k, v); const back = localStorage.getItem(k); localStorage.removeItem(k);
    return back === v;
  } catch (e) { return false; }
}
function warnHide() {
  const w = document.getElementById('persistWarn'), m = document.getElementById('menu');
  if (w) w.hidden = true;
  if (m) m.style.setProperty('--warnH', '0px');
  try { fitLcol(); } catch (e) { }
}
function warnShow(msg) {
  const w = document.getElementById('persistWarn'), tx = document.getElementById('persistWarnTx'), m = document.getElementById('menu');
  if (!w || !tx) return;
  tx.textContent = msg; w.hidden = false;
  if (m) m.style.setProperty('--warnH', Math.round(w.getBoundingClientRect().height) + 'px');
  try { fitLcol(); } catch (e) { }
  const x = document.getElementById('persistWarnX');
  if (x) x.onclick = () => { sfx('click'); warnHide(); };
}
function warnBoot() {
  let lost = '0';
  try { lost = localStorage.getItem('ar-id-lost') || '0'; } catch (e) { }
  if (lost === '1') {   /* the id this device was on is gone: say it, never pretend it is a new player */
    warnShow('معرّف حسابك القديم ضاع من الجهاز ده، فاتعمل حساب جديد. رصيدك القديم لسه على الحساب القديم ومش اتمسح.');
    return;
  }
  if (inAppShell()) {
    warnShow('انت بتلعب من جوّه تطبيق تاني، وده مش بيحفظ حسابك. افتح اللعبة في سفاري أو كروم وضيفها للشاشة الرئيسية، وإلا رصيدك هيتصفّر كل مرة. واحتفظ بكود حسابك من الإعدادات.');
    return;
  }
  if (!storageOk()) {
    warnShow('المتصفح ده مش بيحفظ بيانات اللعبة. افتحها في سفاري أو كروم عادي، واحتفظ بكود حسابك من الإعدادات.');
  }
}
/* the left column is the whole menu on a phone: shrink it, never clip it, when the viewport is short */
function fitLcol() {
  const m = document.getElementById('menu'); if (!m) return;
  const st = m.querySelector('.stage'), lc = m.querySelector('.lcol'); if (!st || !lc) return;
  lc.style.transform = '';
  const top = lc.getBoundingClientRect().top, sb = st.getBoundingClientRect().bottom;
  const need = lc.scrollHeight, avail = sb - top - 4;
  if (!(need > 0) || !(avail > 0)) return;
  const k = need > avail ? Math.max(0.6, avail / need) : 1;
  if (k < 0.999) { lc.style.transformOrigin = 'top left'; lc.style.transform = 'scale(' + k.toFixed(3) + ')'; }
}
try { window.fitLcol = fitLcol; } catch (e) { }
addEventListener('resize', () => setTimeout(fitLcol, 60));
addEventListener('orientationchange', () => setTimeout(fitLcol, 250));
setTimeout(fitLcol, 700); setTimeout(fitLcol, 2200);
setTimeout(warnBoot, 1600);
/* a link or a home-screen icon can carry the account code; it is read once and taken out of the address */
(function () {
  let pc = '';
  try { pc = (new URL(location.href)).searchParams.get('p') || ''; } catch (e) { }
  if (!pc) return;
  try { const u = new URL(location.href); u.searchParams.delete('p'); history.replaceState(null, '', u.pathname + (u.search || '') + (u.hash || '')); } catch (e) { }
  const run = () => {
    try {
      if (!(window.EARN && EARN.restore)) { setTimeout(run, 400); return; }
      EARN.restore(pc).then((r) => {
        paintMenuName(); if (window.__idPaint) window.__idPaint(); if (window.__setNamePaint) window.__setNamePaint();
        if (r && r.ok) return;
        /* a link that cannot be applied says why, in the same place the storage warning lives */
        if (r && r.err === 'busy-other') warnShow('الكود اللي في اللينك لحساب تاني، والجهاز ده عليه حساب فيه رصيد (كود ' + (r.mine || '—') + '). حسابك القديم زي ما هو، قوللي تحب تكمّل بأنهي واحد.');
        else if (r && r.err === 'bad-code') warnShow('الكود اللي في اللينك مش صح.');
        else if (r && r.err === 'short') warnShow('الكود اللي في اللينك ناقص.');
      });
    } catch (e) { }
  };
  try { (window.EARN && EARN.ready ? Promise.race([EARN.ready, new Promise((r) => setTimeout(r, 4000))]) : Promise.resolve()).then(() => setTimeout(run, 60)); } catch (e) { setTimeout(run, 1200); }
})();

/* ---------- first run: one dismissible screen saying what this is and how to play with friends, never again ---------- */
(function () {
  const KEY = 'ar-intro';
  const seen = () => { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return true; } };
  /* the account is the authority: a plate already on it means no first run, whatever this device remembers */
  const serverSays = () => { try { const st = window.EARN && EARN.state ? EARN.state() : null; if (!st) return undefined; if (typeof st.country === 'string') return st.country; return st.country === null ? null : undefined; } catch (e) { return undefined; } };
  /* the device holds the name, the profile keeps it too: nothing here waits for the server to report it */
  const haveName = () => !!nameGet();
  /* nothing is drawn until the account has answered: a player the profile already knows is never asked again */
  const acct = () => { try { const s = window.EARN && EARN.state ? EARN.state() : null; return s && s.booted ? s : null; } catch (e) { return null; } };
  if (haveName() || nameServer()) return;   /* this device or the profile already knows the player */
  let el = null;
  function done(pick) {
    const nm = el && el.querySelector('#introName');
    const nmv = nm ? String(nm.value || '').trim().replace(/\s+/g, ' ') : '';
    if (!nmv) {   /* a nameless player does not get past this card */
      if (nm) {
        nm.value = '';
        nm.style.borderColor = '#ff5a5a';
        nm.style.boxShadow = '0 0 0 2px rgba(255,90,90,.35)';
        nm.placeholder = 'اكتب اسمك الأول';
        try { nm.focus(); nm.select(); } catch (e) { }
      }
      return;
    }
    try { localStorage.setItem(KEY, '1'); } catch (e) { }
    nameSave(nmv);          /* name first: the same player, renamed, never a second profile */
    if (pick) ctrySet(pick);
    if (el && el.parentNode) el.parentNode.removeChild(el); el = null;
    paintMenuName();
  }
  function build() {
    el = document.createElement('div');
    el.id = 'introSheet';
    el.style.cssText = 'position:fixed;inset:0;z-index:8;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(8,4,18,.74);backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px);direction:rtl';
    el.innerHTML = '<div style="width:min(340px,88vw);border-radius:18px;border:1px solid rgba(244,197,111,.35);background:rgba(24,12,40,.97);padding:18px;text-align:center;font-family:Cairo,sans-serif;color:#f2e6d2"><b style="display:block;color:#ffd45a;font-size:17px;margin-bottom:8px">إيه اللعبة دي؟</b><p style="margin:0 0 12px;font-size:14px;line-height:1.75">سباق سيارات سريع على موبايلك. تلعب لوحدك ضد الكمبيوتر، أو أونلاين مع صحابك: اعمل غرفة وابعت الكود أو اللينك على واتساب، وأول ما تدخلوا اضغط «ابدأ».</p><div style="margin:0 0 12px;text-align:right"><div style="font-size:12px;font-weight:800;opacity:.85;margin-bottom:6px">اسمك · بيظهر في الترتيب والغرف</div><div style="display:flex;gap:6px;align-items:center"><input id="introName" maxlength="16" autocomplete="off" style="flex:1;min-width:0;min-height:46px;border-radius:12px;border:1px solid rgba(255,212,90,.45);background:rgba(255,255,255,.07);color:#fff;font:800 16px/1 Cairo,sans-serif;padding:0 12px;direction:rtl;text-align:right"><button id="introRoll" aria-label="اسم تاني" style="flex:0 0 auto;width:46px;min-height:46px;border-radius:12px;border:1px solid rgba(255,212,90,.45);background:rgba(255,255,255,.07);color:#ffd45a;font:800 18px/1 Cairo,sans-serif;cursor:pointer">↻</button></div></div><div style="margin:0 0 12px;text-align:right"><div style="font-size:12px;font-weight:800;opacity:.85;margin-bottom:6px">بلدك · تختارها انت، وتقدر تغيّرها من الإعدادات</div><div id="introCtry" style="display:flex;gap:5px;overflow-x:auto;padding-bottom:3px;-webkit-overflow-scrolling:touch"></div></div><div style="margin:0 0 10px"><button id="introCode" type="button" style="background:none;border:0;color:#cfd4da;font:800 12px/18px Cairo,sans-serif;text-decoration:underline;cursor:pointer;padding:2px">عندك كود حسابك؟</button></div><div id="introCodeRow" style="display:none;margin:0 0 12px;text-align:right"><div style="font-size:12px;font-weight:800;opacity:.85;margin-bottom:6px">الصق كود حسابك القديم</div><div style="display:flex;gap:6px;align-items:center"><input id="introCodeIn" maxlength="12" autocomplete="off" placeholder="XXXXXX" style="flex:1;min-width:0;min-height:46px;border-radius:12px;border:1px solid rgba(255,212,90,.45);background:rgba(255,255,255,.07);color:#fff;font:900 16px/1 Cairo,sans-serif;padding:0 12px;direction:ltr;text-align:center;letter-spacing:3px;text-transform:uppercase"><button id="introCodeGo" type="button" style="flex:0 0 auto;min-height:46px;padding:0 14px;border:0;border-radius:12px;cursor:pointer;background:linear-gradient(180deg,#ff3d3d,#9c0b0b);color:#fff;font:900 14px/1 Cairo,sans-serif">استرجاع</button></div><div id="introCodeMsg" style="font:800 11px/16px Cairo,sans-serif;color:#ff9b8a;margin-top:6px;min-height:16px"></div></div><button id="introGo" class="go" style="width:100%;min-height:46px;font-weight:900;font-size:17px;margin-bottom:8px">العب مع صحابك</button><button id="introOk" style="width:100%;min-height:40px;font-weight:800">تمام</button></div>';
    document.body.appendChild(el);
    /* the plate is his own pick: the network only decides what is selected when the card opens */
    let pick = ctryNow();
    const nameInp = el.querySelector('#introName');
    nameInp.value = nameNow() || nameSuggest();
    el.querySelector('#introRoll').onclick = () => { sfx('click'); nameInp.value = nameSuggest(); try { nameInp.focus(); nameInp.select(); } catch (e) { } };
    const strip = el.querySelector('#introCtry');
    const paintCtry = () => {
      strip.innerHTML = '';
      for (const id of CTRY_LIST) {
        const on = id === pick;
        const b = document.createElement('button');
        b.style.cssText = 'flex:0 0 auto;width:58px;min-height:54px;padding:4px 2px;border-radius:11px;cursor:pointer;'
          + 'border:1px solid ' + (on ? 'rgba(255,212,90,.95)' : 'rgba(255,255,255,.14)') + ';'
          + 'background:' + (on ? 'rgba(255,212,90,.20)' : 'rgba(255,255,255,.06)') + ';'
          + 'color:' + (on ? '#ffe6a6' : '#e9dcc6') + ';font:800 10px/1.2 Cairo,sans-serif';
        const im = document.createElement('img'); im.src = flagSrc(id); im.alt = ''; im.style.cssText = 'width:24px;height:16px;border-radius:2px;object-fit:cover;display:block;margin:0 auto 4px';
        const t = document.createElement('span'); t.textContent = CTRY_LABEL[id]; t.style.cssText = 'display:block';
        b.appendChild(im); b.appendChild(t);
        b.onclick = () => { pick = id; paintCtry(); sfx('click'); };
        strip.appendChild(b);
      }
    };
    paintCtry();
    el.querySelector('#introOk').onclick = () => { sfx('click'); done(pick); };
    /* the account can live in an old home-screen shortcut: its code carries it to this browser */
    const cRow = el.querySelector('#introCodeRow'), cIn = el.querySelector('#introCodeIn'), cMsg = el.querySelector('#introCodeMsg');
    el.querySelector('#introCode').onclick = () => { sfx('click'); cRow.style.display = cRow.style.display === 'none' ? 'block' : 'none'; if (cRow.style.display === 'block') { try { cIn.focus(); } catch (e) { } } };
    const cSay = (t, ok) => { if (cMsg) { cMsg.textContent = t; cMsg.style.color = ok ? '#9be08a' : '#ff9b8a'; } };
    const cGo = () => {
      const v = String(cIn.value || '').trim();
      if (!v) { cSay('اكتب الكود الأول', false); return; }
      if (!(window.EARN && EARN.restore)) { cSay('مش متاح دلوقتي', false); return; }
      cSay('بسترجع…', true);
      EARN.restore(v).then((r) => {
        if (r && r.ok) { cSay('رجعت لحسابك، بفتح اللعبة تاني…', true); setTimeout(() => { location.reload(); }, 700); }
        else if (r && r.err === 'busy-other') cSay('الجهاز ده عليه حساب تاني فيه رصيد (' + (r.mine || '—') + ') والكود لحساب مختلف (' + (r.theirs || '—') + ').', false);
        else if (r && r.err === 'short') cSay('الكود ناقص', false);
        else if (r && r.err === 'bad-code') cSay('الكود مش صح', false);
        else if (r && r.err === 'offline') cSay('مفيش نت، جرب تاني', false);
        else cSay('معرفتش أرجّع الحساب', false);
      }).catch(() => cSay('معرفتش أرجّع الحساب', false));
    };
    el.querySelector('#introCodeGo').onclick = () => { sfx('click'); cGo(); };
    cIn.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); cGo(); } };
    el.querySelector('#introGo').onclick = () => { sfx('click'); done(pick); try { const b = document.getElementById('onlineBtn'); if (b) b.click(); } catch (e) { } };
  }
  function tryShow(tries) {
    if (el || nameNow()) return;
    const mn = document.getElementById('menu'), lb = document.getElementById('lobby'), ld = document.getElementById('loading');
    const inMenu = state === 'menu' && mn && mn.classList.contains('on') && !(lb && lb.classList.contains('on'));
    let covering = false;
    if (ld) { const cs = getComputedStyle(ld); if (cs.display !== 'none' && +cs.opacity > 0.5) { const mid = document.elementFromPoint(innerWidth / 2, innerHeight / 2); covering = mid === ld; } }
    /* wait for the splash to stop covering the menu, but never let a slow splash swallow the card */
    if (inMenu && (!covering || tries <= 0)) { build(); return; }
    if (tries > 0) setTimeout(() => tryShow(tries - 1), 700);
  }
  let waits = 0;
  const poll = () => {
    if (el || nameNow()) return;                 /* the device or the profile knows the player */
    const a = acct();
    if (!a) { if (++waits <= 40) setTimeout(poll, 500); else tryShow(4); return; }   /* wait for the account, then a slow offline first run may still name itself */
    if (a.name) { paintMenuName(); return; }      /* named on the profile: never ask again */
    if (a.country || (a.race_wins || 0) > 0 || (a.coins || 0) > 0) return;   /* has played: this is not a first run */
    if (state !== 'menu' || cupGet()) return;     /* never over a screen that is already in play */
    tryShow(6);
  };
  setTimeout(poll, 1500);
  try { if (window.EARN && EARN.on) EARN.on('state', () => setTimeout(poll, 60)); } catch (e) { }
})();

/* the header keeps up with the profile once boot answers */
setTimeout(paintMenuName, 1500); setTimeout(paintMenuName, 4500);
