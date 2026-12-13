/* Stylized low-poly landmarks, built in code (no external assets). Each builder returns a Group; local +z faces the road, y=0 is the ground. */
import * as THREE from './three.module.min.js';   /* this file is loaded by a dynamic import, so the bundler's 'three' alias never applies: it has to name the real module or the browser cannot resolve it */
const mats = {};
const M = (c, em = 0.18) => (mats[c + ':' + em] ||= new THREE.MeshLambertMaterial({ color: c, flatShading: true, emissive: c, emissiveIntensity: em }));
const add = (g, geo, mat, x = 0, y = 0, z = 0, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; g.add(m); return m; };
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const pyr = (base, h) => { const g = new THREE.ConeGeometry(base * Math.SQRT1_2, h, 4, 1); g.translate(0, h / 2, 0); g.rotateY(Math.PI / 4); return g; };
const cyl = (rt, rb, h, s = 16) => { const g = new THREE.CylinderGeometry(rt, rb, h, s); g.translate(0, h / 2, 0); return g; };

const TL = new THREE.TextureLoader();
const stone = (f, rx, ry, col) => { const t = TL.load(f); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); return new THREE.MeshLambertMaterial({ map: t, color: col, emissive: 0x3a3020, emissiveMap: t, emissiveIntensity: 0.45 }); };
const ext = (pts, w, bev = 1.5) => { const sh = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b))); const d = Math.max(0.5, w - bev * 2); const g = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 4 }); g.translate(0, 0, -d / 2); g.rotateY(-Math.PI / 2); return g; };
const pyrMat = () => { // crisp block courses drawn in code over the photo crop (lazy, no extra download)
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(8, 5); t.anisotropy = 4;
  const draw = (img) => { x.fillStyle = '#d2a868'; x.fillRect(0, 0, 256, 256); if (img) { x.globalAlpha = 0.55; x.drawImage(img, 0, 0, 256, 256); x.globalAlpha = 1; }
    let sd = 7; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    for (let r = 0; r < 8; r++) { const off = (r % 2) * 16; for (let k = -1; k < 8; k++) { const shade = (rnd() - 0.5) * 46; x.fillStyle = `rgba(${shade > 0 ? 255 : 60},${shade > 0 ? 235 : 40},${shade > 0 ? 190 : 20},${Math.abs(shade) / 120})`; x.fillRect(k * 32 + off, r * 32, 32, 32); } }
    x.strokeStyle = 'rgba(70,45,20,.75)'; x.lineWidth = 2.5; for (let r = 0; r <= 8; r++) { x.beginPath(); x.moveTo(0, r * 32); x.lineTo(256, r * 32); x.stroke(); for (let k = -1; k < 9; k++) { const o = (r % 2) * 16; x.beginPath(); x.moveTo(k * 32 + o, r * 32); x.lineTo(k * 32 + o, r * 32 + 32); x.stroke(); } }
    t.needsUpdate = true; };
  draw(null); const im = new Image(); im.onload = () => draw(im); im.src = './racing/lm/egypt-pyr.jpg';
  return new THREE.MeshLambertMaterial({ map: t, emissive: 0x4a3a22, emissiveMap: t, emissiveIntensity: 0.5 });
};
function egypt() { // Cairo Tower: one slim open lattice shaft, a flared lotus crown on a wide flat disc, thin mast. No dome, no balcony, no finial.
  const g = new THREE.Group();
  const conc = M(0xc79a63, 0.55), rib = M(0xd8ab74, 0.6), dark = M(0x8a6039, 0.34);
  // the plate is drawn unfogged, so the tower is too, or the scene fog turns it grey-blue beside a warm skyline
  for (const m of [conc, rib, dark]) { m.fog = false; m.needsUpdate = true; }
  add(g, cyl(9.5, 11.5, 4, 16), conc, 0, 0, 0);
  // open trellis shaft in three tapering stages: sixteen ribs, nothing solid in the middle
  const stages = [[4, 36, 8.2], [36, 66, 7.6], [66, 86, 7.0]];
  for (const [y0, y1, r] of stages) {
    const h = y1 - y0;
    for (let k = 0; k < 16; k++) { const a = k * Math.PI * 2 / 16; add(g, box(0.95, h, 0.95), rib, Math.sin(a) * r, y0 + h / 2, Math.cos(a) * r, a); }
    add(g, cyl(r + 0.7, r + 0.7, 1.1, 16), dark, 0, y1, 0);
  }
  for (const y of [14, 24, 46, 56, 76]) add(g, cyl(7.3, 7.3, 0.8, 16), dark, 0, y, 0);
  // open observation deck ring under the crown
  add(g, cyl(8.3, 8.3, 2.4, 16), conc, 0, 86, 0);
  add(g, cyl(9.0, 9.0, 0.7, 16), rib, 0, 88.4, 0);
  // flared lotus crown: eight ribs leaning outward
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI * 2 / 8, geo = box(1.05, 12, 1.05); geo.rotateX(0.42);
    add(g, geo, rib, Math.sin(a) * 7.0, 95.5, Math.cos(a) * 7.0, a);
  }
  // the wide flat disc the lotus opens into
  add(g, cyl(15.5, 12.5, 2.0, 24), conc, 0, 100.5, 0);
  add(g, cyl(15.9, 15.9, 0.6, 24), rib, 0, 102.5, 0);
  // thin antenna mast from the centre of the crown
  add(g, cyl(0.35, 0.9, 24, 8), dark, 0, 103.1, 0);
  return g;
}
function uae() { // Burj Khalifa
  const g = new THREE.Group(); const glass = M(0xaec8e6, 0.35), glass2 = M(0x8fb0d6, 0.35), steel = M(0xe8eef6, 0.5);
  add(g, cyl(9, 11, 120, 12), glass, 0, 0, 0);
  const tiers = [[30, 150], [26, 190], [22, 222], [18, 246], [14, 266], [10, 282]];
  tiers.forEach(([r, h], k) => { for (let a = 0; a < 3; a++) { const ang = a * Math.PI * 2 / 3 + 0.4; const w = 14 - k * 1.4; add(g, box(w, h, w * 1.5), k % 2 ? glass : glass2, Math.sin(ang) * r * 0.55, h / 2, Math.cos(ang) * r * 0.55, ang); } });
  add(g, cyl(8, 9, 285, 12), glass, 0, 0, 0); add(g, cyl(5, 8, 30, 12), steel, 0, 285, 0); add(g, cyl(0.6, 2.2, 55, 8), steel, 0, 315, 0);
  for (const [x, z, h] of [[-70, 25, 40], [60, 30, 28], [-45, 70, 22], [85, -10, 34]]) add(g, box(22, h, 20), M(0xd8c8a8, 0.15), x, h / 2, z);
  return g;
}
function saudi() { return null; } // the photo backdrop carries the skyline; no flat cards
export function saudiRoadside(samples) {
  const g=new THREE.Group(), pole=M(0xbcb9ab), bark=M(0x795130), leaf=M(0x537033);
  const trunkGeo=cyl(.22,.48,10,6), frondGeo=new THREE.ConeGeometry(1.1,6,4);frondGeo.translate(0,3,0);
  const trunks=new THREE.InstancedMesh(trunkGeo,bark,samples.length), crowns=new THREE.InstancedMesh(frondGeo,leaf,samples.length*7);
  const mat=new THREE.Matrix4(),pos=new THREE.Vector3(),sc=new THREE.Vector3(1,1,1),q=new THREE.Quaternion(),e=new THREE.Euler();
  const ft=TL.load('./racing/lm/saudi-flag.webp');ft.colorSpace=THREE.SRGBColorSpace;
  const fm=new THREE.MeshBasicMaterial({map:ft,transparent:true,alphaTest:.3,side:THREE.DoubleSide});
  samples.forEach((p,i)=>{pos.set(p.x,p.y,p.z);q.identity();mat.compose(pos,q,sc);trunks.setMatrixAt(i,mat);
    for(let j=0;j<7;j++){pos.set(p.x,p.y+10,p.z);q.setFromEuler(e.set(1.05,j*Math.PI*2/7,0,'YXZ'));mat.compose(pos,q,sc);crowns.setMatrixAt(i*7+j,mat);}
    if(i%2===0){add(g,cyl(.075,.1,13,5),pole,p.fx,p.y,p.fz);add(g,new THREE.PlaneGeometry(5.2,4.5),fm,p.fx+Math.cos(p.a)*2.4,p.y+10.4,p.fz-Math.sin(p.a)*2.4,p.a);}
  });g.add(trunks,crowns);return g;
}
function kuwait() { // Kuwait Towers
  const g = new THREE.Group(); const blue = M(0x2f78c4, 0.4), stripe = M(0xf0f4f8, 0.5), shaft = M(0xe6ecf2, 0.4);
  const tower = (x, z, H, R) => {
    const t = new THREE.Group(); t.position.set(x, 0, z); g.add(t);
    add(t, cyl(1.2, 4.2, H, 12), shaft, 0, 0, 0);
    const y1 = H * 0.62; const s = add(t, new THREE.SphereGeometry(R, 20, 14), blue, 0, y1, 0);
    for (let k = -2; k <= 2; k++) { const ring = new THREE.TorusGeometry(Math.sqrt(Math.max(0.01, R * R - (k * R * 0.38) ** 2)) + 0.12, 0.45, 6, 28); ring.rotateX(Math.PI / 2); add(t, ring, stripe, 0, y1 + k * R * 0.38, 0); }
    add(t, new THREE.SphereGeometry(R * 0.32, 12, 10), blue, 0, H * 0.9, 0);
    add(t, cyl(0.2, 1.0, H * 0.14, 8), shaft, 0, H * 0.9, 0);
  };
  tower(0, 0, 187, 15); tower(42, 20, 147, 10); add(g, cyl(0.3, 1.6, 113, 8), shaft, -32, 0, 14);
  return g;
}
function qatar() { // Aspire Tower (the Torch)
  const g = new THREE.Group(); const sil = M(0xc6d0da, 0.4), ring = M(0xe8f0f8, 0.6), flame = M(0xff8a2a, 1.0);
  const pts = [[11, 0], [14, 40], [17, 100], [16, 170], [12, 230], [9, 262], [12, 270], [16, 282], [7, 294]].map(([r, y]) => new THREE.Vector2(r, y));
  add(g, new THREE.LatheGeometry(pts, 14), sil, 0, 0, 0);
  for (let a = 0; a < 8; a++) { const ang = a * Math.PI / 4; add(g, box(1.6, 270, 1.6), ring, Math.sin(ang) * 15, 135, Math.cos(ang) * 15).rotation.y = 0; }
  for (let y = 30; y < 260; y += 28) { const t = new THREE.TorusGeometry(12 + Math.sin(y / 70) * 4, 0.7, 6, 20); t.rotateX(Math.PI / 2); add(g, t, ring, 0, y, 0); }
  add(g, cyl(0.2, 9, 30, 10), flame, 0, 280, 0); add(g, new THREE.SphereGeometry(5, 10, 8), flame, 0, 296, 0);
  add(g, box(60, 18, 40), M(0xd8c8a8, 0.15), 60, 9, 20);
  return g;
}
function jordan() { // Petra, Al-Khazneh (the Treasury)
  const g = new THREE.Group(); const rose = M(0xc97a5a, 0.3), rose2 = M(0xb4644a, 0.3), dk = M(0x4a2a22, 0.1), lite = M(0xe0a280, 0.35);
  add(g, box(150, 150, 70), rose2, 0, 75, -40); add(g, box(150, 50, 60), rose2, -130, 25, -35); add(g, box(150, 70, 60), rose2, 130, 35, -35);
  const g0 = g; const F = new THREE.Group(); F.scale.setScalar(1.8); F.position.z = -3; g0.add(F); const g1 = g; 
  add(F, box(60, 52, 8), rose, 0, 26, -3);  // lower tier
  add(F, box(46, 30, 2), dk, 0, 14, 1.5);
  for (let k = -2; k <= 2; k++) add(F, cyl(1.6, 1.6, 40, 10), lite, k * 10, 0, 3);
  add(F, box(58, 4, 10), lite, 0, 40, 2);
  add(F, box(18, 22, 3), rose, 0, 52, 1).visible = true; // tholos base wall
  add(F, cyl(8, 8, 22, 14), lite, 0, 44, 3); add(F, new THREE.ConeGeometry(8.6, 8, 14), lite, 0, 70, 3);
  for (const sx of [-1, 1]) { add(F, box(18, 24, 6), rose, sx * 22, 44, 1); add(F, new THREE.ConeGeometry(11, 7, 4), lite, sx * 22, 80, 1).rotation.y = Math.PI / 4; add(F, cyl(1.2, 1.2, 22, 8), lite, sx * 14, 42, 4); add(F, cyl(1.2, 1.2, 22, 8), lite, sx * 30, 42, 4); }
  add(F, new THREE.ConeGeometry(3, 8, 6), lite, 0, 78, 3);
  return g;
}
function morocco() { // Hassan II Mosque
  const g = new THREE.Group(); const cream = M(0xf0e6cc, 0.35), green = M(0x1f8a68, 0.35), dk = M(0x3a2e22, 0.1), gold = M(0xe8c060, 0.6);
  add(g, box(24, 190, 24), cream, -40, 0, 0).geometry.translate(0, 95, 0);
  for (const y of [40, 90, 140]) add(g, box(25, 6, 25), green, -40, y, 0);
  add(g, box(18, 18, 18), cream, -40, 190, 0).geometry.translate(0, 9, 0);
  add(g, box(10, 12, 10), green, -40, 208, 0); add(g, new THREE.ConeGeometry(7, 14, 4), green, -40, 226, 0).rotation.y = Math.PI / 4;
  for (let k = 0; k < 3; k++) add(g, new THREE.SphereGeometry(3.2 - k * 0.7, 8, 6), gold, -40, 238 + k * 5, 0);
  add(g, box(120, 40, 90), cream, 40, 20, -10); add(g, box(124, 5, 94), green, 40, 42, -10);
  add(g, box(110, 10, 80), green, 40, 48, -10);
  for (let k = -3; k <= 3; k++) add(g, box(7, 20, 2), dk, 40 + k * 15, 14, 36);
  return g;
}

export const BUILD = { egypt, uae, saudi, kuwait, qatar, jordan, morocco };
export function build(name) { const f = BUILD[name]; return f ? f() : null; }
