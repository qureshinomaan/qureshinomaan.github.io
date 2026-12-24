// SPDX-License-Identifier: GPL-3.0-only
/* A Franka Emika Panda that follows a recovered hand path.
 * As in the paper, the gripper tracks the estimated hand, grasps the object at a fixed local pose when contact
 * starts, and lets go when it ends. Joint angles come from damped least squares inside the joint limits. */
import * as THREE from "three";
import PANDA from "../js/vendor/panda/panda.js";

const H = Math.PI / 2, M = () => new THREE.Matrix4(), V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const FRAMES = [[0, 0, .333, 0], [0, 0, 0, -H], [0, -.316, 0, H], [.0825, 0, 0, H], [-.0825, .384, 0, -H], [0, 0, 0, H], [.088, 0, 0, H]].map(([x, y, z, r]) => M().makeRotationX(r).setPosition(x, y, z));
const HANDF = M().makeRotationZ(-Math.PI / 4).setPosition(0, 0, .107), TCP = .1034, FINGER = .0584, OPEN = .04;
const LIM = [[-2.8, 2.8], [-1.7, 1.7], [-2.8, 2.8], [-3.0, -.12], [-2.8, 2.8], [.05, 3.65], [-2.8, 2.8]], REST = [0, -.35, 0, -2.25, 0, 1.95, Math.PI / 4];
const COLORS = ["#eef1ee", "#d5dcdc", "#23282c", "#1287c4", "#3fd07f"];
const bytes = (s, T) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new T(u.buffer); };

function creased(P, I, cos = .82) {                      // smooth shading that keeps hard edges
  const n = I.length / 3, F = new Float32Array(n * 3), by = Array.from({ length: P.length / 3 }, () => []), pos = new Float32Array(n * 9), nor = new Float32Array(n * 9);
  for (let f = 0; f < n; f++) { const [a, b, c] = [I[3 * f] * 3, I[3 * f + 1] * 3, I[3 * f + 2] * 3], u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]; F.set([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], 3 * f); for (let k = 0; k < 3; k++) by[I[3 * f + k]].push(f); }
  const len = (f) => Math.hypot(F[3 * f], F[3 * f + 1], F[3 * f + 2]) || 1e-12;
  for (let f = 0; f < n; f++) for (let k = 0; k < 3; k++) { const i = I[3 * f + k], o = 9 * f + 3 * k, l = len(f); let x = 0, y = 0, z = 0; for (const g of by[i]) if ((F[3 * f] * F[3 * g] + F[3 * f + 1] * F[3 * g + 1] + F[3 * f + 2] * F[3 * g + 2]) / (l * len(g)) > cos) { x += F[3 * g]; y += F[3 * g + 1]; z += F[3 * g + 2]; } const q = Math.hypot(x, y, z) || 1; pos.set([P[3 * i], P[3 * i + 1], P[3 * i + 2]], o); nor.set([x / q, y / q, z / q], o); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); return g;
}

export class Arm {
  constructor() {
    this.root = new THREE.Group(); this.links = [this.root]; let p = this.root;
    for (let i = 0; i < 7; i++) { const g = new THREE.Group(); g.matrixAutoUpdate = false; p.add(g); this.links.push(g); p = g; }
    this.hand = new THREE.Group(); this.hand.matrixAutoUpdate = false; this.hand.matrix.copy(HANDF); p.add(this.hand);
    this.fingers = [0, 1].map((i) => { const g = new THREE.Group(); g.position.set(0, 0, FINGER); if (i) g.rotation.z = Math.PI; this.hand.add(g); return g; });
    this.mats = COLORS.map((c, i) => new THREE.MeshStandardMaterial({ color: c, roughness: i === 2 ? .55 : .38, metalness: i === 2 ? .15 : .02, envMapIntensity: .9 }));
    for (const [link, mat, pos, tri] of PANDA.parts) {
      const P = Float32Array.from(bytes(pos, Int16Array), (v) => v / PANDA.q), geo = creased(P, bytes(tri, Uint16Array)), to = link === "hand" ? [this.hand] : link === "left_finger" ? this.fingers : [this.links[+link[4]]];
      for (const g of to) { const m = new THREE.Mesh(geo, this.mats[mat]); m.castShadow = m.receiveShadow = true; g.add(m); }
    }
    this.set(REST, .02);
  }
  set(q, gap) { for (let i = 0; i < 7; i++) this.links[i + 1].matrix.copy(FRAMES[i]).multiply(M().makeRotationZ(q[i])); const w = clamp(gap / 2, 0, OPEN); this.fingers[0].position.y = w; this.fingers[1].position.y = -w; this.root.updateMatrixWorld(true); }
}
function chain(q) { const o = []; let m = M(); for (let i = 0; i < 7; i++) { m = m.clone().multiply(FRAMES[i]).multiply(M().makeRotationZ(q[i])); o.push(m); } return o; }
const flangeToTcp = M().multiplyMatrices(HANDF, M().makeTranslation(0, 0, TCP));
function solve6(A, b) { for (let c = 0; c < 6; c++) { let p = c; for (let r = c + 1; r < 6; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;[A[c], A[p]] = [A[p], A[c]];[b[c], b[p]] = [b[p], b[c]]; for (let r = c + 1; r < 6; r++) { const f = A[r][c] / A[c][c]; for (let k = c; k < 6; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; } } for (let r = 5; r >= 0; r--) { for (let k = r + 1; k < 6; k++) b[r] -= A[r][k] * b[k]; b[r] /= A[r][r]; } return b; }
const ROT = .28;                                         // weight of a radian against a metre
export function reach(q0, target, steps = 40) {          // target: { p, q } of the fingertip point in the base frame
  const q = [...q0]; let err = 0; const p = V(), r = new THREE.Quaternion(), s = V();
  for (let it = 0; it <= steps; it++) {
    const C = chain(q); C[6].clone().multiply(flangeToTcp).decompose(p, r, s); const dp = target.p.clone().sub(p), d = target.q.clone().multiply(r.invert()); if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
    const n = Math.hypot(d.x, d.y, d.z), k = n < 1e-9 ? 0 : 2 * Math.atan2(n, d.w) / n, w = V(d.x * k, d.y * k, d.z * k); err = dp.length() + .1 * w.length(); if (it === steps || err < 4e-4) break;
    dp.clampLength(0, .12); w.clampLength(0, .5); const J = C.map((m) => { const e = m.elements, z = V(e[8], e[9], e[10]), l = z.clone().cross(p.clone().sub(V(e[12], e[13], e[14]))); return [l.x, l.y, l.z, z.x * ROT, z.y * ROT, z.z * ROT]; });
    const pull = q.map((v, i) => .04 * (REST[i] - v) * [.2, .3, 1, .2, 1, .2, .15][i]), t = [dp.x, dp.y, dp.z, w.x * ROT, w.y * ROT, w.z * ROT].map((v, r) => v - J.reduce((s, j, i) => s + j[r] * pull[i], 0));
    const A = Array.from({ length: 6 }, (_, a) => Array.from({ length: 6 }, (_, b) => J.reduce((s, j) => s + j[a] * j[b], a === b ? 4e-4 : 0))), y = solve6(A, t);
    for (let i = 0; i < 7; i++) q[i] = clamp(q[i] + clamp(pull[i] + J[i].reduce((s, j, r) => s + j * y[r], 0), -.35, .35), ...LIM[i]);
  }
  return { q, err };
}

/* ---------- from a recovered motion to a gripper the arm can carry ---------- */
const quat = (q) => new THREE.Quaternion(q[1], q[2], q[3], q[0]), vec = (p) => V(p[0], p[1], p[2]);
const frame = (approach, close) => { const z = approach.clone().normalize(), y = close.clone().addScaledVector(z, -close.dot(z)).normalize(), x = y.clone().cross(z); return new THREE.Quaternion().setFromRotationMatrix(M().makeBasis(x, y, z)); };
const steep = (u, deg) => { const a = deg * Math.PI / 180; return V(u.x * Math.cos(a), u.y * Math.cos(a), -Math.sin(a)); };
const smooth = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };

export function plan(m, contact) {                       // m: { hand, object, held }, returns base pose, joint angles and gripper gap per frame
  const N = m.hand.position.length, hp = m.hand.position.map(vec), hq = m.hand.quaternion.map(quat), op = m.object.position.map(vec), oq = m.object.quaternion.map(quat), size = m.object.size, held = contact;
  const a0 = Math.max(0, held.indexOf(true)), a1 = Math.max(a0, held.lastIndexOf(true)), out = hq.map((q) => V(0, 0, 1).applyQuaternion(q)), arm = out[a0].clone().setZ(0); if (arm.length() < .15) arm.set(1, .3, 0); arm.normalize();
  /* the base stands where the person was, but never between the video camera and the table */
  let ang = Math.atan2(arm.y, arm.x); if (ang < -.55 && ang > -Math.PI / 2) ang = -.55; else if (ang <= -Math.PI / 2 && ang > -Math.PI + .55) ang = Math.PI + .55;
  const mid = op[a0].clone().add(op[a1]).multiplyScalar(.5).setZ(0), span = Math.max(...op.slice(a0, a1 + 1).map((p) => Math.hypot(p.x - mid.x, p.y - mid.y)));
  /* one local grasp: across a side the fingers can span, or on the rim nearest the hand */
  const R = M().makeRotationFromQuaternion(oq[a0]), ax = [0, 1, 2].map((i) => V().setFromMatrixColumn(R, i)), up = ax.reduce((b, v, i) => (Math.abs(v.z) > Math.abs(ax[b].z) ? i : b), 0), flat = [0, 1, 2].filter((i) => i !== up), rel = hp[a0].clone().sub(op[a0]);
  const topZ = Math.abs(ax[up].z) * size[up] / 2, slim = flat.reduce((b, i) => (size[i] < size[b] ? i : b), flat[0]), grab = (u) => {
    let close, at = op[a0].clone(), gap, pitch;
    if (size[slim] < .072) { close = ax[slim].clone().setZ(0).normalize(); const o = flat.find((i) => i !== slim), h = ax[o].clone().setZ(0).normalize(); at.addScaledVector(h, clamp(rel.dot(h), -size[o] * .32, size[o] * .32)); at.z += topZ - Math.min(.022, size[up] * .55); gap = size[slim] + .002; pitch = 78; }
    else { let face = null, d = Infinity; for (const i of flat) for (const s of [-1, 1]) { const n = ax[i].clone().multiplyScalar(s), v = size[i] / 2 - rel.dot(n) - .25 * size[i] * n.dot(u); if (v < d) { d = v; face = { i, n }; } } const o = flat.find((i) => i !== face.i), h = ax[o]; close = face.n.clone().setZ(0).normalize(); at.addScaledVector(face.n, size[face.i] / 2 - .006).addScaledVector(h, clamp(rel.dot(h), -size[o] * .3, size[o] * .3)); at.z += topZ - .012; gap = .014; pitch = 68; }
    at.z = Math.max(at.z, .012); return { at, close, gap, pitch };
  };
  let best = null;
  for (const da of [0, .45, -.45, .9, -.9]) for (const far of [.5, .58]) {
    const th = ang + da; if (th < -.6 && th > -Math.PI + .6) continue; const u = V(Math.cos(th), Math.sin(th), 0), base = mid.clone().addScaledVector(u, far + Math.min(.08, span * .3)), g = grab(u), inv = u.clone().negate();
    let c = g.close.clone(); const side = V(-inv.y, inv.x, 0); if (g.gap > .02 ? c.dot(side) < 0 : false) c.negate();
    const gq = frame(steep(inv, g.pitch), c), opts = [gq, gq.clone().multiply(new THREE.Quaternion(0, 0, 1, 0))], yaw = Math.atan2(inv.y, inv.x), toBase = new THREE.Quaternion(0, 0, Math.sin(-yaw / 2), Math.cos(-yaw / 2));
    for (const G of opts) {
      const local = { p: g.at.clone().sub(op[a0]).applyQuaternion(oq[a0].clone().invert()), q: oq[a0].clone().invert().multiply(G) }, T = [];
      for (let i = 0; i < N; i++) {
        const j = clamp(i, a0, a1), gp = local.p.clone().applyQuaternion(oq[j]).add(op[j]), gQ = oq[j].clone().multiply(local.q); let p, q = gQ, gap = .078;
        if (i >= a0 && i <= a1) { p = gp; gap = g.gap; }
        else { const k = i < a0 ? a0 : a1, off = gp.clone().sub(hp[k]), w = 1 - smooth(Math.abs(i - k) / 9), lift = smooth(Math.abs(i - k) / 4) * .05; p = hp[i].clone().addScaledVector(off, .35 + .65 * w); p.z = Math.max(p.z, gp.z) + lift; const r = p.clone().sub(base).setZ(0), l = r.length(); if (l > .74) p.sub(r.multiplyScalar((l - .74) / l)); if (l < .3) p.add(r.multiplyScalar((.3 - l) / Math.max(l, .05))); p.z = clamp(p.z, .03, .62); }
        T.push({ p: p.clone().sub(base).applyQuaternion(toBase), q: toBase.clone().multiply(q), gap });
      }
      let q = [...REST], sum = 0, far2 = 0; const Q = []; q[0] = Math.atan2(T[a0].p.y, T[a0].p.x); q = reach(q, T[a0], 160).q; const start = q;
      for (let i = a0; i < N; i++) { const s = reach(q, T[i], 14); q = s.q; Q[i] = q; sum += s.err; far2 = Math.max(far2, i <= a1 ? s.err : 0); } q = start; for (let i = a0 - 1; i >= 0; i--) { const s = reach(q, T[i], 14); q = s.q; Q[i] = q; sum += s.err; }
      const cost = sum / N + far2 * 2 + Math.abs(da) * .004; if (!best || cost < best.cost) best = { cost, worst: far2, base, yaw, joints: Q, gap: T.map((t) => t.gap), tip: T.map((t) => t.p.clone().applyQuaternion(toBase.clone().invert()).add(base)) };
      if (best.cost < .004) break;
    }
    if (best && best.cost < .004) break;
  }
  return best;
}
export function limbs(best, every = 5) {                // the arm as a bent line, base to flange, at a few moments of the motion
  const place = M().makeRotationZ(best.yaw).setPosition(best.base), at = (m) => V().setFromMatrixPosition(m).applyMatrix4(place);
  return best.joints.map((q, i) => ({ q, i })).filter(({ i }) => i % every === 0).map(({ q, i }) => { const c = chain(q); return { i, line: [best.base.clone(), ...[0, 2, 3, 4, 5].map((k) => at(c[k]))] }; });
}
