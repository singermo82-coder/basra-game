/* Stylized low-poly landmarks, built in code (no external assets). Each builder returns a Group; local +z faces the road, y=0 is the ground. */
import * as THREE from 'three';
const mats = {};
const M = (c, em = 0.18) => (mats[c + ':' + em] ||= new THREE.MeshLambertMaterial({ color: c, flatShading: true, emissive: c, emissiveIntensity: em }));
const add = (g, geo, mat, x = 0, y = 0, z = 0, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; g.add(m); return m; };
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const pyr = (base, h) => { const g = new THREE.ConeGeometry(base * Math.SQRT1_2, h, 4, 1); g.translate(0, h / 2, 0); g.rotateY(Math.PI / 4); return g; };
const cyl = (rt, rb, h, s = 16) => { const g = new THREE.CylinderGeometry(rt, rb, h, s); g.translate(0, h / 2, 0); return g; };

function egypt() {
  const g = new THREE.Group(); const sand = M(0xe2bd78), sand2 = M(0xd1a862), cap = M(0xf3dc9a, 0.3), dark = M(0xb98a4c);
  for (const [x, z, b, h] of [[0, 0, 140, 88], [-125, -45, 120, 74], [105, -70, 70, 44]]) {
    add(g, pyr(b, h), sand, x, 0, z);
    add(g, pyr(b * 0.45, h * 0.45), sand2, x, 0, z).scale.set(1.012, 1.01, 1.012);
    add(g, pyr(b * 0.14, h * 0.14), cap, x, h * 0.86, z).scale.set(1.01, 1.01, 1.01);
  }
  const S = new THREE.Group(); S.position.set(70, 0, 70); g.add(S);
  add(S, box(16, 11, 44), sand, 0, 5.5, -2);
  add(S, box(5, 6, 22), sand, -5.5, 3, 20); add(S, box(5, 6, 22), sand, 5.5, 3, 20);
  add(S, box(9, 11, 9), sand2, 0, 16.5, 14); add(S, box(15, 12, 5), dark, 0, 16, 11.5);
  add(S, box(9.6, 2.5, 9.6), cap, 0, 22.5, 14); add(S, box(2, 3, 2), dark, 0, 15, 18.8);
  S.rotation.y = -0.5;
  return g;
}
export const BUILD = { egypt };
export function build(name) { const f = BUILD[name]; return f ? f() : null; }
