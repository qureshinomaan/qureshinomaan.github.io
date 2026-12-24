// SPDX-License-Identifier: GPL-3.0-only
/* skills-from-video.js: from a video of a hand moving an object to a path a gripper can follow.
 *
 * A compact port of the method and code of Petrik, Qureshi, Sivic and Tapaswi, "Learning Object
 * Manipulation Skills from Video via Approximate Differentiable Physics", IROS 2022,
 * https://arxiv.org/abs/2208.01960
 * Original code: Copyright (c) 2022 CTU in Prague, Vladimir Petrik (GPL-3.0),
 *   https://github.com/petrikvladimir/video_skills_learning_with_approx_physics
 * This port: Copyright (c) 2026 M. Nomaan Qureshi. Changed in 2026: rewritten for the browser with its
 *   own automatic differentiation, fixed-step integration and box or low-resolution mask losses.
 *
 *   import { solve, gripperPath, toCSV } from "./skills-from-video.js";
 *   const motion = solve(clip);             // clip: per-frame hand and object boxes or masks, and contact
 *   const path = gripperPath(motion);       // positions, quaternions, open or closed
 *
 * World frame: metres, x right, y away from the camera, z up, table at z = 0.
 * Hand frame: origin at the fingertips, +z back along the forearm. */

/* ---------- reverse-mode automatic differentiation on a flat tape ---------- */
let CAP = 1 << 17, ECAP = 1 << 19, n = 1, e = 0;
let V = new Float64Array(CAP), G = new Float64Array(CAP), E = new Int32Array(CAP), P = new Int32Array(ECAP), D = new Float64Array(ECAP);
function grow() {
  if (n + 4096 > CAP) { CAP *= 2; const v = new Float64Array(CAP), t = new Int32Array(CAP); v.set(V); t.set(E); V = v; E = t; G = new Float64Array(CAP); }
  if (e + 32768 > ECAP) { ECAP *= 2; const p = new Int32Array(ECAP), d = new Float64Array(ECAP); p.set(P); d.set(D); P = p; D = d; }
}
const clear = () => { n = 1; e = 0; E[0] = 0; };
const ed = (p, d) => { P[e] = p; D[e++] = d; };
const end = (v) => { V[n] = v; E[n] = e; return n++; };
const leaf = (x) => end(x);
const add = (a, b) => { ed(a, 1); ed(b, 1); return end(V[a] + V[b]); };
const sub = (a, b) => { ed(a, 1); ed(b, -1); return end(V[a] - V[b]); };
const mul = (a, b) => { ed(a, V[b]); ed(b, V[a]); return end(V[a] * V[b]); };
const div = (a, b) => { const q = V[a] / V[b]; ed(a, 1 / V[b]); ed(b, -q / V[b]); return end(q); };
const sc = (a, k) => { ed(a, k); return end(k * V[a]); };
const addc = (a, k) => { ed(a, 1); return end(V[a] + k); };
const sq = (a) => { ed(a, 2 * V[a]); return end(V[a] * V[a]); };
const sqrt = (a) => { const r = Math.sqrt(V[a]); ed(a, .5 / r); return end(r); };
const lin = (ids, ks, k0 = 0) => { let s = k0; for (let i = 0; i < ids.length; i++) { ed(ids[i], ks[i]); s += ks[i] * V[ids[i]]; } return end(s); };
const madd = (a, b, c) => { ed(a, 1); ed(b, V[c]); ed(c, V[b]); return end(V[a] + V[b] * V[c]); };           // a + b c
const dot3 = (a, b) => { let s = 0; for (let i = 0; i < 3; i++) { ed(a[i], V[b[i]]); ed(b[i], V[a[i]]); s += V[a[i]] * V[b[i]]; } return end(s); };
const vsub = (a, b) => [sub(a[0], b[0]), sub(a[1], b[1]), sub(a[2], b[2])];
const cross = (a, b) => [0, 1, 2].map((i) => { const j = (i + 1) % 3, k = (i + 2) % 3; ed(a[j], V[b[k]]); ed(b[k], V[a[j]]); ed(a[k], -V[b[j]]); ed(b[j], -V[a[k]]); return end(V[a[j]] * V[b[k]] - V[a[k]] * V[b[j]]); });
const lerp = (a, b, t) => { const d = V[b] - V[a]; ed(a, 1 - V[t]); ed(b, V[t]); ed(t, d); return end(V[a] + V[t] * d); };
const matv = (R, v) => [dot3([R[0], R[1], R[2]], v), dot3([R[3], R[4], R[5]], v), dot3([R[6], R[7], R[8]], v)];
function qmul(p, q) {
  const S = [[0, 1, 2, 3, 1, -1, -1, -1], [1, 0, 3, 2, 1, 1, 1, -1], [2, 3, 0, 1, 1, -1, 1, 1], [3, 2, 1, 0, 1, 1, -1, 1]];
  return S.map((r) => { let s = 0; for (let i = 0; i < 4; i++) { const a = p[i], b = q[r[i]], k = r[4 + i]; ed(a, k * V[b]); ed(b, k * V[a]); s += k * V[a] * V[b]; } return end(s); });
}
function qnorm(q) {
  const l = Math.hypot(V[q[0]], V[q[1]], V[q[2]], V[q[3]]), u = q.map((i) => V[i] / l);
  return q.map((_, i) => { for (let j = 0; j < 4; j++) ed(q[j], ((i === j ? 1 : 0) - u[i] * u[j]) / l); return end(u[i]); });
}
function qmat(q) {
  const [w, x, y, z] = q, W = V[w], X = V[x], Y = V[y], Z = V[z];
  const off = (a, A, b, B, c, C, d, F) => { ed(a, 2 * B); ed(b, 2 * A); ed(c, 2 * F); ed(d, 2 * C); return end(2 * (A * B + C * F)); };     // 2(ab + cd)
  const neg = (a, A, b, B, c, C, d, F) => { ed(a, 2 * B); ed(b, 2 * A); ed(c, -2 * F); ed(d, -2 * C); return end(2 * (A * B - C * F)); };   // 2(ab - cd)
  const dia = (a, A, b, B) => { ed(a, -4 * A); ed(b, -4 * B); return end(1 - 2 * (A * A + B * B)); };
  return [dia(y, Y, z, Z), neg(x, X, y, Y, w, W, z, Z), off(x, X, z, Z, w, W, y, Y),
    off(x, X, y, Y, w, W, z, Z), dia(x, X, z, Z), neg(y, Y, z, Z, w, W, x, X),
    neg(x, X, z, Z, w, W, y, Y), off(y, Y, z, Z, w, W, x, X), dia(x, X, y, Y)];
}
const spin = (w, h) => { const c = leaf(1), s = sc(h, .5); return qnorm([c, mul(w[0], s), mul(w[1], s), mul(w[2], s)]); };    // small rotation, w for h seconds
function backward(out) {
  G.fill(0, 0, n); G[out] = 1;
  for (let k = out; k > 0; k--) { const g = G[k]; if (g !== 0) for (let i = E[k - 1], z = E[k]; i < z; i++) G[P[i]] += g * D[i]; }
}

/* ---------- plain helpers ---------- */
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mulQ = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2], a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
const conj = (q) => [q[0], -q[1], -q[2], -q[3]];
const unit = (q) => { const l = Math.hypot(...q); return q.map((x) => x / l); };
const axisQ = (x, y, z, a) => { const s = Math.sin(a / 2); return [Math.cos(a / 2), x * s, y * s, z * s]; };
const matQ = ([w, x, y, z]) => [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
const rot = (q, v) => { const R = matQ(q); return [0, 3, 6].map((i) => R[i] * v[0] + R[i + 1] * v[1] + R[i + 2] * v[2]); };
const camQ = (el) => mulQ(axisQ(0, 0, 1, Math.PI), mulQ(axisQ(1, 0, 0, Math.PI / 2), axisQ(1, 0, 0, el)));              // camera (x left, y up, z forward) to world
const HAND = { length: .4, radius: .04 }, RING = [...Array(8)].map((_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
const CORNERS = [...Array(8)].map((_, i) => [i & 1 ? .5 : -.5, i & 2 ? .5 : -.5, i & 4 ? .5 : -.5]);
const SURFACE = (() => { const s = [-.25, 0, .25], out = [...CORNERS]; for (const a of s) for (const b of s) for (const c of [-.5, .5]) out.push([c, a, b], [a, c, b], [a, b, c]); return out; })();

export function intrinsics(clip) {                       // the paper's fixed field of view unless the clip says otherwise
  const { width: w, height: h, camera: c = {} } = clip;
  if (c.fx) return { fx: c.fx, fy: c.fy ?? c.fx, cx: c.cx ?? w / 2, cy: c.cy ?? h / 2 };
  if (c.fov) { const f = Math.max(w, h) / (2 * Math.tan(c.fov * Math.PI / 360)); return { fx: f, fy: f, cx: w / 2, cy: h / 2 }; }     // across the longer side
  return { fx: w / (2 * Math.tan(40 * Math.PI / 180)), fy: h / (2 * Math.tan(30 * Math.PI / 180)), cx: w / 2, cy: h / 2 };
}

class Adam {                                             // step halving with a return to the best point on a plateau, as in the original
  constructor(x, lr, patience, limit = 1e9, memory = .999) { Object.assign(this, { x, lr, patience, limit, memory, best: Infinity, keep: Float64Array.from(x), bad: 0 }); this.zero(); }
  zero() { const k = this.x.length; this.m = new Float64Array(k); this.v = new Float64Array(k); this.h = new Float64Array(k); this.t = 0; }
  step(loss, g) {
    const x = this.x; let s = 0; for (const v of g) s += v * v; const k = Math.min(1, this.limit / Math.sqrt(s || 1));
    if (loss < this.best) { if (loss < this.best * (1 - 1e-4)) this.bad = -1; this.best = loss; this.keep.set(x); }
    this.t++; const M = this.memory, max = M > .99, a = 1 - .9 ** this.t, b = 1 - M ** this.t;     // long memory keeps the largest scale seen (AMSGrad)
    for (let i = 0; i < x.length; i++) { const q = g[i] * k; this.m[i] += .1 * (q - this.m[i]); this.v[i] += (1 - M) * (q * q - this.v[i]); this.h[i] = max ? Math.max(this.h[i], this.v[i]) : this.v[i]; x[i] -= this.lr * this.m[i] / a / (Math.sqrt(this.h[i] / b) + 1e-8); }
    if (++this.bad > this.patience) { this.lr *= .5; this.bad = 0; x.set(this.keep); this.zero(); }
    return this.lr >= 1e-5;
  }
}

/* ---------- what the camera sees ---------- */
// p: 3 nodes in the camera frame (x left, y up, z forward) -> pixel nodes
const px = (K, p) => { const q = -K.fx * V[p[0]] / V[p[2]]; ed(p[0], -K.fx / V[p[2]]); ed(p[2], -q / V[p[2]]); return end(K.cx + q); };
const py = (K, p) => { const q = -K.fy * V[p[1]] / V[p[2]]; ed(p[1], -K.fy / V[p[2]]); ed(p[2], -q / V[p[2]]); return end(K.cy + q); };
function toCam(cam, p) {                                 // world nodes to camera nodes; cam: { s, c, z } nodes for sine, cosine of the tilt and height
  if (!cam) return p;
  const dz = sub(p[2], cam.z);
  return [sc(p[0], -1), end2(p[1], cam.s, dz, cam.c), end3(p[1], cam.c, dz, cam.s)];
}
const end2 = (a, b, c, d) => { ed(a, V[b]); ed(b, V[a]); ed(c, V[d]); ed(d, V[c]); return end(V[a] * V[b] + V[c] * V[d]); };
const end3 = (a, b, c, d) => { ed(a, V[b]); ed(b, V[a]); ed(c, -V[d]); ed(d, -V[c]); return end(V[a] * V[b] - V[c] * V[d]); };
const NEAR = .08;
function boxPoints(pos, R, size) {                       // eight corners
  const C = R.map((r, i) => mul(r, size[i % 3]));
  return CORNERS.map((c) => [0, 1, 2].map((i) => lin([pos[i], C[3 * i], C[3 * i + 1], C[3 * i + 2]], [1, ...c])));
}
function handPoints(pos, R) {                            // rims of the forearm cylinder, fingertip rim first
  const at = (x, y, z) => [0, 1, 2].map((i) => lin([pos[i], R[3 * i], R[3 * i + 1], R[3 * i + 2]], [1, x, y, z]));
  const r = HAND.radius; return [...RING.map(([a, b]) => at(a * r, b * r, 0)), ...RING.map(([a, b]) => at(a * r, b * r, HAND.length))];
}
function image(K, cam, pts, rims) {                      // camera points, with a forearm that passes the lens cut at the near plane
  const c = pts.map((p) => toCam(cam, p));
  const cut = (a, b) => { const t = div(sc(addc(a[2], -NEAR), 1), sub(a[2], b[2])); return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; };
  if (rims) for (let i = 0; i < 8; i++) { const a = V[c[i][2]], b = V[c[i + 8][2]]; if (a > NEAR && b < NEAR) c[i + 8] = cut(c[i], c[i + 8]); else if (a < NEAR && b > NEAR) c[i] = cut(c[i + 8], c[i]); else if (a < NEAR) return null; }
  else if (c.some((p) => V[p[2]] < NEAR)) return null;
  return c.map((p) => [px(K, p), py(K, p)]);
}
function extent(uv) {                                    // bounding box nodes [x1, y1, x2, y2]
  let a = 0, b = 0, c = 0, d = 0;
  uv.forEach((p, i) => { if (V[p[0]] < V[uv[a][0]]) a = i; if (V[p[1]] < V[uv[b][1]]) b = i; if (V[p[0]] > V[uv[c][0]]) c = i; if (V[p[1]] > V[uv[d][1]]) d = i; });
  return [uv[a][0], uv[b][1], uv[c][0], uv[d][1]];
}
function boxLoss(b, ref, W, H, avg) {                    // 1 - IoU + normalised centre distance; hidden things should project outside the image
  const inside = V[b[2]] > 0 && V[b[0]] < W && V[b[3]] > 0 && V[b[1]] < H;
  const q = inside ? [V[b[0]] < 0 ? leaf(0) : b[0], V[b[1]] < 0 ? leaf(0) : b[1], V[b[2]] > W ? leaf(W) : b[2], V[b[3]] > H ? leaf(H) : b[3]] : b;
  const area = (x) => mul(sub(x[2], x[0]), sub(x[3], x[1]));
  if (!ref) return inside ? sc(area(q), 1 / avg) : leaf(0);
  const cx = lin([q[0], q[2]], [.5, .5], -(ref[0] + ref[2]) / 2), cy = lin([q[1], q[3]], [.5, .5], -(ref[1] + ref[3]) / 2);
  const over = (a, k, s) => (s * V[a] > s * k ? a : leaf(k)), dw = sub(over(q[2], ref[2], 1), over(q[0], ref[0], -1)), dh = sub(over(q[3], ref[3], 1), over(q[1], ref[1], -1));
  const far = div(add(sq(cx), sq(cy)), add(sq(dw), sq(dh)));
  if (!inside) return addc(far, 1);
  const hi = (a, k) => (V[a] < k ? a : leaf(k)), lo = (a, k) => (V[a] > k ? a : leaf(k));
  const iw = sub(hi(q[2], ref[2]), lo(q[0], ref[0])), ih = sub(hi(q[3], ref[3]), lo(q[1], ref[1]));
  if (V[iw] <= 0 || V[ih] <= 0) return addc(far, 1);
  const I = mul(iw, ih), U = lin([area(q), I], [1, -1], (ref[2] - ref[0]) * (ref[3] - ref[1]));
  return lin([div(I, U), far], [-1, 1], 1);
}

/* ---------- soft silhouettes for masks ---------- */
function hull(uv) {                                      // indices of the convex hull, counter-clockwise in image axes
  const id = uv.map((_, i) => i).sort((a, b) => V[uv[a][0]] - V[uv[b][0]] || V[uv[a][1]] - V[uv[b][1]]);
  const turn = (o, a, b) => (V[uv[a][0]] - V[uv[o][0]]) * (V[uv[b][1]] - V[uv[o][1]]) - (V[uv[a][1]] - V[uv[o][1]]) * (V[uv[b][0]] - V[uv[o][0]]);
  const half = (l) => { const h = []; for (const i of l) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], i) <= 1e-9) h.pop(); h.push(i); } h.pop(); return h; };
  return [...half(id), ...half(id.reverse())];
}
function raster(uv, s, w, h, sigma) {                    // coverage of a convex shape on a w x h grid; s: grid cells per pixel
  const id = hull(uv), m = id.length, X = id.map((i) => V[uv[i][0]] * s - .5), Y = id.map((i) => V[uv[i][1]] * s - .5);
  const M = new Float64Array(w * h), near = new Int8Array(w * h).fill(-1), R = 5 * sigma;
  const x0 = clamp(Math.floor(Math.min(...X) - R), 0, w), x1 = clamp(Math.ceil(Math.max(...X) + R) + 1, 0, w), y0 = clamp(Math.floor(Math.min(...Y) - R), 0, h), y1 = clamp(Math.ceil(Math.max(...Y) + R) + 1, 0, h);
  const nx = [], ny = [], L = [];
  for (let k = 0; k < m; k++) { const q = (k + 1) % m, dx = X[q] - X[k], dy = Y[q] - Y[k], l = Math.hypot(dx, dy) || 1e-9; nx.push(-dy / l); ny.push(dx / l); L.push(l); }
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    let d = 1e9, b = 0; for (let k = 0; k < m; k++) { const t = nx[k] * (x - X[k]) + ny[k] * (y - Y[k]); if (t < d) { d = t; b = k; } }
    if (d > -R) { const i = y * w + x; M[i] = 1 / (1 + Math.exp(-d / sigma)); near[i] = b; }
  }
  return { M, near, id, X, Y, nx, ny, L, uv, s, w, sigma, box: [x0, y0, x1, y1] };
}
function pull(r, g, out) {                               // add dLoss/dM to the vertices of a raster
  const [x0, y0, x1, y1] = r.box, m = r.id.length, gx = new Float64Array(m), gy = new Float64Array(m);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = y * r.w + x, k = r.near[i]; if (k < 0 || g[i] === 0) continue;
    const c = r.M[i], w = g[i] * c * (1 - c) / r.sigma, q = (k + 1) % m;
    const t = clamp((r.ny[k] * (x - r.X[k]) - r.nx[k] * (y - r.Y[k])) / r.L[k], -1, 2);     // position along the edge
    gx[k] -= w * (1 - t) * r.nx[k]; gy[k] -= w * (1 - t) * r.ny[k]; gx[q] -= w * t * r.nx[k]; gy[q] -= w * t * r.ny[k];
  }
  r.id.forEach((v, k) => { out.push([r.uv[v][0], gx[k] * r.s], [r.uv[v][1], gy[k] * r.s]); });
}
function maskLoss(M, ref, w, h, avg, g) {                // the same loss on soft masks; g receives dLoss/dM
  let A = 0, B = 0, I = 0, ax = 0, ay = 0, bx = 0, by = 0; const N = w * h;
  for (let i = 0; i < N; i++) { const x = i % w, y = (i / w) | 0, a = M[i], b = ref ? ref[i] : 0; A += a; B += b; I += a * b; ax += a * x; ay += a * y; bx += b * x; by += b * y; }
  if (B < 1e-6) { if (g) g.fill(1 / avg); return A / avg; }
  if (A < 1e-6) { if (g) g.fill(0); return B / avg; }
  ax /= A; ay /= A; bx /= B; by /= B; const U = A + B - I, far = (ax - bx) ** 2 + (ay - by) ** 2;
  const side = (F) => { let p = 0, q = 0; const c = new Float64Array(w); for (let y = 0; y < h; y++) { let r = 0; for (let x = 0; x < w; x++) { r += F[y * w + x]; c[x] += F[y * w + x]; } p = Math.max(p, r); } for (const v of c) q = Math.max(q, v); return [p, q]; };
  const [aw, ah] = side(M), [bw, bh] = side(ref);
  const cw = Math.max(ax + aw / 2, bx + bw / 2) - Math.min(ax - aw / 2, bx - bw / 2), ch = Math.max(ay + ah / 2, by + bh / 2) - Math.min(ay - ah / 2, by - bh / 2), c2 = cw * cw + ch * ch + 1e-7;
  if (g) for (let i = 0; i < N; i++) { const x = i % w, y = (i / w) | 0; g[i] = -ref[i] / U + I / (U * U) * (1 - ref[i]) + 2 * ((ax - bx) * (x - ax) + (ay - by) * (y - ay)) / (A * c2); }
  return 1 - I / U + far / c2;
}

/* ---------- approximate physics ---------- */
const PH = { gravity: 9.81, kp: 500, kv: 5, friction: 10, damping: .5, held: 100, eps: 1e-3, slip: .015 };
const CORNER_GAIN = 13 / 4;                              // four corners stand in for the 13 points of a resting face
function sdfBox(p, pos, R, size) {                       // signed distance of a point to a box: largest of the six plane distances
  let best = -1e9, k = 0, s = 1; const d = [V[p[0]] - V[pos[0]], V[p[1]] - V[pos[1]], V[p[2]] - V[pos[2]]], l = [];
  for (let i = 0; i < 3; i++) { l.push(V[R[i]] * d[0] + V[R[3 + i]] * d[1] + V[R[6 + i]] * d[2]); for (const q of [-1, 1]) { const v = q * l[i] - V[size[i]] / 2; if (v > best) { best = v; k = i; s = q; } } }
  return { v: best, node: () => { for (let j = 0; j < 3; j++) { const r = R[3 * j + k]; ed(r, s * d[j]); ed(p[j], s * V[r]); ed(pos[j], -s * V[r]); } ed(size[k], -.5); return end(best); } };
}
function contact(st, C, sizeV, sta, f, tq) {             // add contact impulses to the lists f and tq
  const O = st.p, R = C, push = (r, pz, gain, nrm, dist) => {
    const w = cross(st.w, r), v = [add(st.v[0], w[0]), add(st.v[1], w[1]), add(st.v[2], w[2])];
    const vn = nrm ? dot3(v, nrm) : v[2], un = Math.min(V[vn], 0), mag = -PH.kp * V[dist] - PH.kv * un; if (mag <= 0) return;
    ed(dist, -PH.kp * gain); if (V[vn] < 0) ed(vn, -PH.kv * gain); const m = end(mag * gain), mu = PH.friction * gain;
    const F = nrm ? [0, 1, 2].map((i) => { ed(m, V[nrm[i]]); ed(nrm[i], V[m] + mu * V[vn]); ed(v[i], -mu); ed(vn, mu * V[nrm[i]]); return end(V[m] * V[nrm[i]] - mu * (V[v[i]] - V[vn] * V[nrm[i]])); }) : [sc(v[0], -mu), sc(v[1], -mu), m];
    const t = cross(r, F); for (let i = 0; i < 3; i++) { f[i].push(F[i]); tq[i].push(t[i]); }
  };
  const arm = (u) => [0, 1, 2].map((i) => lin([R[3 * i], R[3 * i + 1], R[3 * i + 2]], u));
  const vz = V[st.v[2]], wx = V[st.w[0]], wy = V[st.w[1]];
  for (const u of CORNERS) {
    const r = [0, 1, 2].map((i) => V[R[3 * i]] * u[0] + V[R[3 * i + 1]] * u[1] + V[R[3 * i + 2]] * u[2]), z = V[O[2]] + r[2];
    if (-PH.kp * z - PH.kv * Math.min(vz + wx * r[1] - wy * r[0], 0) > 0) { const a = arm(u); push(a, 0, CORNER_GAIN, null, add(O[2], a[2])); }
  }
  if (!sta) return;
  const { p: sp, s: ss, c: cs, sn, size: sz } = sta, hx = V[sz[0]] / 2, hy = V[sz[1]] / 2, top = V[sz[2]];
  for (const u of SURFACE) {
    const r = [0, 1, 2].map((i) => V[R[3 * i]] * u[0] + V[R[3 * i + 1]] * u[1] + V[R[3 * i + 2]] * u[2]);
    const dx = V[O[0]] + r[0] - V[sp[0]], dy = V[O[1]] + r[1] - V[sp[1]], c = V[cs], s = V[sn], lx = c * dx + s * dy, ly = -s * dx + c * dy, z = V[O[2]] + r[2];
    const q = [-lx - hx, lx - hx, -ly - hy, ly - hy, z - top]; let k = 0; for (let i = 1; i < 5; i++) if (q[i] > q[k]) k = i;
    if (q[k] > .02) continue;
    const a = arm(u), P0 = [add(O[0], a[0]), add(O[1], a[1]), add(O[2], a[2])]; let nrm, dist;
    if (k === 4) { nrm = [leaf(0), leaf(0), leaf(1)]; dist = sub(P0[2], sz[2]); }
    else {
      const g = k % 2 ? 1 : -1, ax = k < 2 ? [sc(cs, g), sc(sn, g)] : [sc(sn, -g), sc(cs, g)], h = sz[k < 2 ? 0 : 1];
      nrm = [ax[0], ax[1], leaf(0)]; const X = sub(P0[0], sp[0]), Y = sub(P0[1], sp[1]);
      ed(X, V[ax[0]]); ed(ax[0], V[X]); ed(Y, V[ax[1]]); ed(ax[1], V[Y]); ed(h, -.5); dist = end(q[k]);
    }
    push(a, 0, 1, nrm, dist);
  }
}
function advance(st, hand, h, size, sta) {               // one step of h seconds; hand: { p0, p1, w } over this step
  const R = qmat(st.q), C = R.map((r, i) => mul(r, size[i % 3])), f = [[], [], []], t = [[], [], []];
  contact(st, C, size, sta, f, t);
  const dt = V[h], sum = (l) => l.reduce((s, i) => s + V[i], 0);
  const vel = (v, imp, acc, drag) => { const S = sum(imp), k = 1 / (1 + dt * drag), out = (V[v] + dt * (S + acc)) * k; ed(v, k); for (const i of imp) ed(i, dt * k); ed(h, (S + acc) * k - out * drag * k); return end(out); };
  if (st.held) {
    const v = st.v.map((x, i) => vel(x, f[i], 0, PH.held)), w = st.w.map((x, i) => vel(x, t[i], 0, PH.held));
    const dq = spin(hand.w, h), r = matv(qmat(dq), vsub(st.p, hand.p0));
    const p = [0, 1, 2].map((i) => add(hand.p1[i], madd(r[i], v[i], h))), q = qnorm(qmul(spin(w, h), qmul(dq, st.q)));
    return { p, q, v, w, held: true };
  }
  const v = st.v.map((x, i) => vel(x, f[i], i === 2 ? -PH.gravity : 0, PH.damping)), w = st.w.map((x, i) => vel(x, t[i], 0, PH.damping));
  const still = f[2].length && Math.hypot(...v.map((i) => V[i])) < 2e-3 && Math.hypot(...w.map((i) => V[i])) < 6e-3 && Math.hypot(...v.map((x, i) => V[x] - V[st.v[i]])) < 1e-3;
  return { p: [0, 1, 2].map((i) => madd(st.p[i], v[i], h)), q: qnorm(qmul(spin(w, h), st.q)), v, w, held: false, rest: still ? (st.rest || 0) + 1 : 0 };
}
function splineBasis(K, T, t) {                          // natural cubic spline: value at t of the curve through each unit vector
  const h = T / (K - 1), M = [];
  for (let j = 0; j < K; j++) {                          // second derivatives by the tridiagonal system
    const y = i => +(i === j), a = new Float64Array(K), b = new Float64Array(K);
    for (let i = 1; i < K - 1; i++) { const d = 6 * (y(i + 1) - 2 * y(i) + y(i - 1)) / (h * h), m = 4 - (i > 1 ? a[i - 1] : 0); a[i] = 1 / m; b[i] = (d - (i > 1 ? b[i - 1] : 0)) / m; }
    const m = new Float64Array(K); for (let i = K - 2; i > 0; i--) m[i] = b[i] - a[i] * m[i + 1]; M.push(m);
  }
  const i = clamp(Math.floor(t / h), 0, K - 2), u = t / h - i, w = 1 - u;
  return M.map((m, j) => w * (i === j) + u * (i + 1 === j) + h * h / 6 * ((w ** 3 - w) * m[i] + (u ** 3 - u) * m[i + 1]));
}
function schedule(N, fps, K, sub, roll) {                // spline weights for velocity and for travelled distance on the simulation grid
  const T = (N - 1) / fps, dt = 1 / (fps * sub), steps = (N - 1) * sub, vel = [], pos = [new Float64Array(K)];
  for (let k = 0; k < steps; k++) { const a = splineBasis(K, T, k * dt), m = splineBasis(K, T, (k + .5) * dt), b = splineBasis(K, T, (k + 1) * dt), s = a.map((x, j) => (x + 4 * m[j] + b[j]) / 6); vel.push(s); pos.push(pos[k].map((x, j) => x + dt * s[j])); }
  return { N, K, T, dt, sub, steps, vel, pos, roll: Math.round(roll / dt) };
}
function simulate(par, S, hasStatic, pass = false) {                   // nodes for every frame, plus the state before and after the clip
  const { op, oq, size, hp, hq, hg, Y, st } = par, K = S.K, h = leaf(S.dt);
  const chan = (c) => [...Array(K)].map((_, j) => Y[j * 7 + c]);
  const cols = [...Array(7)].map((_, c) => chan(c));
  const HP = [], HG = [], HQ = [hq], W = [], zero = [leaf(0), leaf(0), leaf(0)];
  for (let k = 0; k <= S.steps; k++) { const w = S.pos[k]; HP.push([0, 1, 2].map((c) => { ed(hp[c], 1); let s = V[hp[c]]; for (let j = 0; j < K; j++) { ed(cols[c][j], w[j]); s += w[j] * V[cols[c][j]]; } return end(s); })); ed(hg, 1); let s = V[hg]; for (let j = 0; j < K; j++) { ed(cols[6][j], w[j]); s += w[j] * V[cols[6][j]]; } HG.push(end(s)); }
  for (let k = 0; k < S.steps; k++) { const w = S.vel[k]; W.push([3, 4, 5].map((c) => lin(cols[c], w))); HQ.push(qnorm(qmul(spin(W[k], h), HQ[k]))); grow(); }
  let sta = null;
  if (hasStatic) { const a = st.rz, c = Math.cos(V[a]), s = Math.sin(V[a]); ed(a, -s); const cs = end(c); ed(a, c); const sn = end(s); sta = { p: st.p, size: st.size, c: cs, sn }; }
  const signal = (p, q, hpos, g, held) => { const R = qmat(q), d = sdfBox(hpos, p, R, size), k = held ? PH.slip : 0; return -V[g] > d.v - k ? { v: -V[g], node: () => sc(g, -1) } : { v: d.v - k, node: () => addc(d.node(), -k) }; };
  const quick = (R, p, hpos, g) => { let m = -V[g]; for (let i = 0; i < 3; i++) { const l = V[R[i]] * (V[hpos[0]] - V[p[0]]) + V[R[3 + i]] * (V[hpos[1]] - V[p[1]]) + V[R[6 + i]] * (V[hpos[2]] - V[p[2]]); m = Math.max(m, Math.abs(l) - V[size[i]] / 2); } return m; };
  /* start on the table, outside the static object */
  let p0 = op; const R0 = qmat(oq);
  { const c = boxPoints(op, R0, size); let k = 0; c.forEach((x, i) => { if (V[x[2]] < V[c[k][2]]) k = i; }); if (V[c[k][2]] < 0) p0 = [op[0], op[1], sub(op[2], c[k][2])]; }
  let s = { p: p0, q: oq, v: zero, w: zero, held: false, rest: 0 }; s.held = signal(p0, oq, hp, hg).v < 0;
  const frames = [], events = []; const start = s; let sleepR = null;
  const go = (hand, ha, hb, ga, gb, wv, t) => {
    if (!s.held && s.rest > 6) {                         // asleep on a surface: nothing moves until the hand takes it
      if (!sleepR) sleepR = qmat(s.q);
      if (quick(sleepR, s.p, hb, gb) > -PH.eps) return;
    } else sleepR = null;
    let nx = advance(s, { p0: ha, p1: hb, w: hand }, h, size, pass && s.held ? null : sta);
    const thr = s.held ? PH.eps : -PH.eps, b = signal(nx.p, nx.q, hb, gb, s.held);
    if (s.held ? b.v > thr : b.v < thr) {                // taken or let go inside this step: find when, so gradients see the timing
      const a = signal(s.p, s.q, ha, ga, s.held), x = a.node(), y = b.node(), d = V[y] - V[x];
      let al; if (Math.abs(d) < 1e-9 || (s.held ? V[x] > thr : V[x] < thr)) al = leaf(0); else al = div(addc(sc(x, -1), thr), sub(y, x));
      const he = [0, 1, 2].map((i) => lerp(ha[i], hb[i], al)), pe = [0, 1, 2].map((i) => lerp(s.p[i], nx.p[i], al)), qe = qnorm(s.q.map((q, i) => lerp(q, nx.q[i], al)));
      const left = lin([al], [-S.dt], S.dt); let v = zero, w = zero;
      if (s.held) { const r = cross(hand, vsub(pe, he)); w = hand; v = [0, 1, 2].map((i) => add(wv[i], r[i])); }
      events.push({ t: t + V[al] * S.dt, held: !s.held });
      s = { p: pe, q: qe, v, w, held: !s.held, rest: 0 };
      if (V[left] > 1e-7) nx = advance(s, { p0: he, p1: hb, w: hand }, left, size, pass && s.held ? null : sta); else nx = s;
    }
    s = nx;
  };
  for (let k = 0; k < S.roll; k++) { go(zero, HP[0], HP[0], HG[0], HG[0], zero, -(S.roll - k) * S.dt); grow(); }
  for (let k = 0; k <= S.steps; k++) {
    if (k % S.sub === 0) { const i = k; frames.push({ p: s.p, q: s.q, v: s.v, w: s.w, held: s.held, hp: HP[i], hq: HQ[i], hg: HG[i] }); }
    if (k < S.steps) { const wv = [0, 1, 2].map((c) => (s.held ? lin(cols[c], S.vel[k]) : 0)); go(W[k], HP[k], HP[k + 1], HG[k], HG[k + 1], s.held ? wv : zero, k * S.dt); }
    grow();
  }
  const last = frames[frames.length - 1];
  for (let k = 0; k < S.roll; k++) { go(zero, HP[S.steps], HP[S.steps], HG[S.steps], HG[S.steps], zero, S.T + k * S.dt); grow(); }
  return { frames, start, end: s, cols, events, sta, HP, HQ };
}

/* ---------- fitting ---------- */
const DEPTH = .5, MIN_STATIC = .02, TILT = Math.PI / 4;
const mean = (ids, k = 1) => lin(ids, ids.map(() => k / ids.length));
const turn = (a, b) => { let s = 0; for (let i = 0; i < 4; i++) { ed(a[i], V[b[i]]); ed(b[i], V[a[i]]); s += V[a[i]] * V[b[i]]; } const c = end(s); ed(c, -4 * s); return end(2 - 2 * s * s); };        // 1 - cos(angle) between quaternions
const leaves = (x, i, k) => { const o = []; for (let j = 0; j < k; j++) o.push(leaf(x[i + j])); return o; };
const vals = (ids) => ids.map((i) => V[i]);

function filled(list) {                                  // linear interpolation over missing entries, held at the ends
  const at = list.map((x, i) => (x ? i : -1)).filter((i) => i >= 0); if (!at.length) return null;
  return list.map((x, i) => { if (x) return x; const b = at.find((j) => j > i), a = [...at].reverse().find((j) => j < i); if (a == null) return list[b]; if (b == null) return list[a]; const u = (i - a) / (b - a); return list[a].map((v, k) => v * (1 - u) + list[b][k] * u); });
}
const boxOf = (m, w, h, s) => { let a = w, b = h, c = -1, d = -1, sum = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x] > .5) { sum++; a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, y); d = Math.max(d, y); } return sum > 2 ? [a / s, b / s, (c + 1) / s, (d + 1) / s] : null; };

const moving = (b) => { const dev = (l) => { const m = l.reduce((s, v) => s + v, 0) / l.length; return l.reduce((s, v) => s + Math.abs(v - m), 0) / l.length; }; return dev(b.map((r) => (r[0] + r[2]) / 2)) > 5 || dev(b.map((r) => (r[1] + r[3]) / 2)) > 5; };

export function prepare(clip) {                          // check a clip, fill what can be derived
  const N = clip.frames.length, W = clip.width, H = clip.height, fps = clip.fps || 12, F = clip.frames.map((f) => ({ ...f }));
  if (N < 6) throw new Error("The clip is too short: at least 6 frames are needed.");
  const M = clip.masks; if (M) for (const k of ["hand", "object", "static"]) if (M[k]) F.forEach((f, i) => { f[k] = M[k][i] ? boxOf(M[k][i], M.width, M.height, M.width / W) : null; });
  if (!F.some((f) => f.object)) throw new Error("The object is not visible in any frame.");
  for (const f of F) if (f.depth && !(f.depth > 0)) delete f.depth;
  if (!F.some((f) => f.hand)) throw new Error("The hand is not visible in any frame.");
  const contact = F.map((f) => !!f.contact); if (!contact.some(Boolean)) throw new Error("The hand never touches the object, so there is no motion to learn.");
  const a = contact.indexOf(true), z = contact.lastIndexOf(true), seen = F.map((f) => f.object).filter(Boolean);     // an object that already moves, or arrives from outside, is in the hand
  if (moving(seen.slice(0, 5)) || !F[0].object) contact.fill(true, 0, a);
  if (moving(seen.slice(-5))) contact.fill(true, z);
  const hidden = {};                                     // missing between two sightings, or a missing support: covered by something, not out of view
  for (const k of ["hand", "object", "static"]) { const at = F.map((f, i) => (f[k] ? i : -1)).filter((i) => i >= 0); hidden[k] = F.map((f, i) => !f[k] && (k === "static" || (i > at[0] && i < at[at.length - 1]))); }
  return { N, W, H, fps, F, contact, hidden, K: intrinsics(clip), M, hasStatic: F.some((f) => f.static) };
}
function handGuess(c) {                                  // where the arm enters the picture, and the fingertip end of the hand box
  const side = [0, 0, 0, 0]; let seen = 0; const t = Math.max(3, c.W * .01);
  for (const f of c.F) if (f.hand) { seen++; const [a, b, x, y] = f.hand; if (a < t) side[0]++; if (b < t) side[1]++; if (x > c.W - t) side[2]++; if (y > c.H - t) side[3]++; }
  let dx = (side[2] - side[0]) / seen, dy = (side[3] - side[1]) / seen;
  if (Math.hypot(dx, dy) < .25) { let k = 0; dx = dy = 0; for (const f of c.F) if (f.hand && f.object) { dx += f.hand[0] + f.hand[2] - f.object[0] - f.object[2]; dy += f.hand[1] + f.hand[3] - f.object[1] - f.object[3]; k++; } if (!k) { dx = 1; dy = .5; } }
  const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
  const tips = c.F.map((f) => (f.hand ? [(f.hand[0] + f.hand[2]) / 2 - dx * (f.hand[2] - f.hand[0]) * .4, (f.hand[1] + f.hand[3]) / 2 - dy * (f.hand[3] - f.hand[1]) * .4] : null));
  return { tips: filled(c.F.map((f, i) => f.tip || tips[i])), dir: c.F.some((f) => f.arm) ? filled(c.F.map((f) => f.arm || null)) : c.F.map(() => [dx, dy]) };
}
function rayBox(o, d, R, p, s) {                         // depth where a pixel's ray enters a box
  let a = -1e9, b = 1e9; for (let k = 0; k < 3; k++) { let O = 0, L = 0; for (let j = 0; j < 3; j++) { O += R[3 * j + k] * (o[j] - p[j]); L += R[3 * j + k] * d[j]; } const i = 1 / (L || 1e-12), u = (-s[k] / 2 - O) * i, v = (s[k] / 2 - O) * i; a = Math.max(a, Math.min(u, v)); b = Math.min(b, Math.max(u, v)); }
  return a <= b ? a : 1e9;
}
function rayHand(o, d, R, p) {
  const O = [0, 0, 0], L = [0, 0, 0]; for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) { O[k] += R[3 * j + k] * (o[j] - p[j]); L[k] += R[3 * j + k] * d[j]; }
  const a = L[0] * L[0] + L[1] * L[1], b = O[0] * L[0] + O[1] * L[1], c = O[0] * O[0] + O[1] * O[1] - HAND.radius ** 2, q = b * b - a * c; let best = 1e9;
  if (q >= 0 && a > 1e-12) { const t = (-b - Math.sqrt(q)) / a, z = O[2] + t * L[2]; if (z >= 0 && z <= HAND.length) best = t; }
  for (const z of [0, HAND.length]) { const t = (z - O[2]) / (L[2] || 1e-12), x = O[0] + t * L[0], y = O[1] + t * L[1]; if (x * x + y * y <= HAND.radius ** 2) best = Math.min(best, t); }
  return best;
}
/* perceptual loss of one frame. shapes: { hand, object, static } each { uv, R, p, size } with camera-frame values for depth */
function see(c, i, shapes, avg) {
  const out = {};
  if (!c.M) { for (const k in shapes) out[k] = c.hidden[k][i] ? leaf(0) : shapes[k].uv ? boxLoss(extent(shapes[k].uv), c.F[i][k], c.W, c.H, avg[k]) : leaf(c.F[i][k] ? 1 : 0); return out; }
  const { width: w, height: h } = c.M, s = w / c.W, keys = Object.keys(shapes).filter((k) => shapes[k].uv), r = {}, vis = {}, g = {};
  for (const k of keys) { r[k] = raster(shapes[k].uv, s, w, h, .55); vis[k] = Float64Array.from(r[k].M); }
  const front = [];                                      // pairs [behind, before, pixels]
  for (let a = 0; a < keys.length; a++) for (let b = a + 1; b < keys.length; b++) {
    const A = keys[a], B = keys[b], ma = r[A].M, mb = r[B].M;
    for (let q = 0; q < w * h; q++) if (ma[q] > .02 && mb[q] > .02) {
      const u = (q % w + .5) / s, v = (((q / w) | 0) + .5) / s, d = [-(u - c.K.cx) / c.K.fx, -(v - c.K.cy) / c.K.fy, 1], o = [0, 0, 0];
      const depth = (k) => (k === "hand" ? rayHand(o, d, shapes[k].R, shapes[k].p) : rayBox(o, d, shapes[k].R, shapes[k].p, shapes[k].size)), za = depth(A), zb = depth(B);
      front.push(za <= zb ? [B, A, q] : [A, B, q]);
    }
  }
  for (const [B, F, q] of front) vis[B][q] *= 1 - r[F].M[q];
  const L = {}; for (const k of keys) { g[k] = new Float64Array(w * h); L[k] = maskLoss(vis[k], c.M[k] && c.M[k][i], w, h, avg[k] * s * s, g[k]); }
  for (const k in shapes) {                              // each loss as one node over all vertices it depends on
    if (!r[k]) { out[k] = leaf(c.F[i][k] ? 1 : 0); continue; }
    const gk = { [k]: Float64Array.from(g[k]) };
    for (const [B, F, q] of front) if (B === k) { gk[F] = gk[F] || new Float64Array(w * h); gk[F][q] -= g[k][q] * r[k].M[q]; gk[k][q] *= 1 - r[F].M[q]; }
    const list = []; for (const f in gk) pull(r[f], gk[f], list);
    for (const [id, d] of list) ed(id, d); out[k] = end(L[k]);
  }
  return out;
}

function hints(c, i, K, cam, p, w) {                    // optional: where a hand tracker sees the fingertips, and how far away
  const f = c.F[i], out = []; if (!f.tip && !f.depth) return out; const q = toCam(cam, p); if (V[q[2]] < NEAR) return out;
  if (f.tip) { const s = w / (c.W * c.W * .01); out.push(sc(sq(addc(px(K, q), -f.tip[0])), s), sc(sq(addc(py(K, q), -f.tip[1])), s)); }
  if (f.depth) out.push(sc(sq(addc(sc(q[2], 1 / f.depth), -1)), w * 2)); return out;
}

function fitFrames(c, iters) {                           // first pass: each frame on its own, no physics, camera frame
  const { N, K, F } = c, g = handGuess(c), ob = filled(F.map((f) => f.object)), O = 11 * N, x = new Float64Array(O + 3);
  const med = (l) => [...l].sort((a, b) => a - b)[l.length >> 1], full = F.map((f) => f.object).filter(Boolean);
  const sx = clamp(med(full.map((b) => b[2] - b[0])) * DEPTH / K.fx, .01, .6), sy = clamp(med(full.map((b) => b[3] - b[1])) * DEPTH / K.fy, .01, .6);
  x.set([Math.sqrt(sx * .8), Math.sqrt(sy * .7), Math.sqrt(Math.min(sx, sy) * .8)], O);
  for (let i = 0; i < N; i++) {
    const [u, v] = g.tips[i], b = ob[i], th = Math.atan2(-g.dir[i][1], g.dir[i][0]);
    x.set([-((b[0] + b[2]) / 2 - K.cx) / K.fx * DEPTH, -((b[1] + b[3]) / 2 - K.cy) / K.fy * DEPTH, DEPTH, 0], 11 * i);
    x.set([-(u - K.cx) / K.fx * DEPTH, -(v - K.cy) / K.fy * DEPTH, DEPTH, ...mulQ(axisQ(0, 0, 1, -th), axisQ(0, 1, 0, -Math.PI / 2))], 11 * i + 4);
  }
  const area = (k) => { const l = F.map((f) => f[k]).filter(Boolean); return l.reduce((s, b) => s + (b[2] - b[0]) * (b[3] - b[1]), 0) / Math.max(1, l.length); };
  c.avg = { hand: area("hand"), object: area("object"), static: area("static") };
  const opt = new Adam(x, 1e-2, 5), grad = new Float64Array(x.length); let it = 0, loss = 0;
  for (; it < iters; it++) {
    clear(); const ids = []; for (const v of x) ids.push(leaf(v));
    const size = [0, 1, 2].map((k) => sq(ids[O + k])), L = [], zero = leaf(0), pos = [], quat = [], tip = [], arm = [];
    for (let i = 0; i < N; i++) {
      const p = ids.slice(11 * i, 11 * i + 3), a = ids[11 * i + 3], hp = ids.slice(11 * i + 4, 11 * i + 7), hq = qnorm(ids.slice(11 * i + 7, 11 * i + 11));
      const half = V[a] / 2; ed(a, -Math.sin(half) / 2); const qc = end(Math.cos(half)); ed(a, Math.cos(half) / 2); const qs = end(Math.sin(half)), q = [qc, zero, zero, qs];
      const R = qmat(q), Rh = qmat(hq); pos.push(p); quat.push(q); tip.push(hp); arm.push(hq);
      const S = { hand: { uv: image(K, null, handPoints(hp, Rh), true), R: vals(Rh), p: vals(hp) }, object: { uv: image(K, null, boxPoints(p, R, size)), R: vals(R), p: vals(p), size: vals(size) } };
      const l = see(c, i, S, c.avg); L.push(sc(l.hand, 1 / N), sc(l.object, 1 / N), ...hints(c, i, K, null, hp, 1 / N));
      if (c.contact[i]) { const d = sdfBox(hp, p, R, size); if (d.v > 0) L.push(sc(sq(d.node()), 1e3 / c.contact.filter(Boolean).length)); }
      if (i) {
        for (let k = 0; k < 3; k++) L.push(sc(sq(sub(p[k], pos[i - 1][k])), 1e3 / 3 / (N - 1)), sc(sq(sub(hp[k], tip[i - 1][k])), 1e3 / 3 / (N - 1)));
        const ro = turn(q, quat[i - 1]); L.push(sc(sq(ro), 1e6 / (N - 1)), sc(sq(turn(hq, arm[i - 1])), 1e6 / (N - 1)));
        if (!c.contact[i - 1]) { const m = c.contact.slice(0, -1).filter((v) => !v).length; for (let k = 0; k < 3; k++) L.push(sc(sq(sub(p[k], pos[i - 1][k])), 1e6 / 3 / m)); L.push(sc(sq(ro), 1e9 / m)); }
      }
      grow();
    }
    const a = sq(sub(size[0], size[2])), b = sq(sub(size[1], size[2])); L.push(sc(V[a] < V[b] ? a : b, 10));
    const out = lin(L, L.map(() => 1)); loss = V[out]; backward(out); for (let k = 0; k < x.length; k++) grad[k] = G[ids[k]];
    if (!opt.step(loss, grad)) break;
  }
  const y = opt.keep, r = { op: [], oq: [], hp: [], hq: [], size: [0, 1, 2].map((k) => y[O + k] ** 2), loss: opt.best, iterations: it };
  for (let i = 0; i < N; i++) { r.op.push([...y.slice(11 * i, 11 * i + 3)]); r.oq.push(axisQ(0, 0, 1, y[11 * i + 3])); r.hp.push([...y.slice(11 * i + 4, 11 * i + 7)]); r.hq.push(unit([...y.slice(11 * i + 7, 11 * i + 11)])); }
  return r;
}
function fitStatic(c, first, el, iters) {                // place the object that does not move, level with the table
  const { N, K, F } = c, on = F.map((f, i) => (f.static ? i : -1)).filter((i) => i >= 0), q = conj(camQ(el)), z = first.op.reduce((s, p) => s + p[2], 0) / N;
  const b = F.map((f) => f.static).filter(Boolean), m = (k) => b.reduce((s, x) => s + x[k], 0) / b.length;
  const x = Float64Array.from([-((m(0) + m(2)) / 2 - K.cx) / K.fx * z, -((m(1) + m(3)) / 2 - K.cy) / K.fy * z, z, ...[0, 1, 2].map(() => Math.sqrt(.04))]);
  const opt = new Adam(x, 1e-2, 5), grad = new Float64Array(6), pick = on.filter((_, i) => i % Math.ceil(on.length / 8) === 0);
  for (let it = 0; it < iters; it++) {
    clear(); const ids = [...x].map(leaf), p = ids.slice(0, 3), size = [3, 4, 5].map((k) => addc(sq(ids[k]), MIN_STATIC)), R = matQ(q).map(leaf), uv = image(K, null, boxPoints(p, R, size));
    const L = pick.map((i) => (uv ? sc(boxLoss(extent(uv), F[i].static, c.W, c.H, c.avg.static), 1 / pick.length) : leaf(1))); L.push(sq(addc(p[2], -z)), sc(sq(sub(size[1], size[0])), DEEP));
    const out = lin(L, L.map(() => 1)); backward(out); for (let k = 0; k < 6; k++) grad[k] = G[ids[k]]; if (!opt.step(V[out], grad)) break;
  }
  const y = opt.keep; return { p: [y[0], y[1], y[2]], size: [3, 4, 5].map((k) => y[k] ** 2 + MIN_STATIC) };
}
function leastSquares(A, b) {                            // small normal equations with a touch of damping
  const k = A[0].length, M = [...Array(k)].map(() => new Float64Array(k + 1));
  A.forEach((r, i) => { for (let a = 0; a < k; a++) { for (let c = 0; c < k; c++) M[a][c] += r[a] * r[c]; M[a][k] += r[a] * b[i]; } });
  for (let a = 0; a < k; a++) M[a][a] += 1e-6;
  for (let c = 0; c < k; c++) { let p = c; for (let r = c + 1; r < k; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;[M[c], M[p]] = [M[p], M[c]]; for (let r = 0; r < k; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let j = c; j <= k; j++) M[r][j] -= f * M[c][j]; } }
  return M.map((r, i) => r[k] / r[i]);
}
const rotVec = (a, b) => { let q = mulQ(b, conj(a)); if (q[0] < 0) q = q.map((v) => -v); const s = Math.hypot(q[1], q[2], q[3]); if (s < 1e-9) return [0, 0, 0]; const k = 2 * Math.atan2(s, q[0]) / s; return [q[1] * k, q[2] * k, q[3] * k]; };

const DEEP = 10;                                         // a support is taken to be about as deep as it is wide: the picture alone cannot tell depth from height
export const WEIGHTS = { hand: 1, object: 10, static: 2, grasp: 1e4, stable: 100, speed: .1, start: .1 };

/* The whole fit as a generator: yields progress, returns the motion. */
export function* fitting(clip, opts = {}) {
  const o = { frameIterations: 300, iterations: 400, starts: 1, loose: 100, substeps: 8, knots: 5, roll: .6, report: 0, tilt: TILT, ...opts }, c = prepare(clip), { N, fps, K, F } = c, t0 = now();
  const splineAt = [], first = fitFrames(c, o.frameIterations); yield { stage: "frames", loss: first.loss };
  const S = schedule(N, fps, o.knots, o.substeps, o.roll), firstTouch = c.contact.indexOf(true), touching = c.contact.filter(Boolean).length;
  const cq = camQ(o.tilt), up = (p, tz) => { const r = rot(cq, p); return [r[0], r[1], r[2] + tz]; }; let tz, sta = null;
  if (c.hasStatic) { const s = fitStatic(c, first, o.tilt, 400), w = rot(cq, s.p); tz = -w[2] + s.size[2] / 2; sta = { x: w[0], y: w[1], yaw: 0, size: s.size }; }
  else { const q = mulQ(cq, first.oq[firstTouch]), p = rot(cq, first.op[firstTouch]); tz = -Math.min(...CORNERS.map((k) => p[2] + rot(q, k.map((v, i) => v * first.size[i]))[2])); }
  const W = { op: first.op.map((p) => up(p, tz)), oq: first.oq.map((q) => mulQ(cq, q)), hp: first.hp.map((p) => up(p, tz)), hq: first.hq.map((q) => mulQ(cq, q)) };
  const plain = { ...pack(W, first.size, sta), camera: { tilt: o.tilt, height: tz }, held: c.contact };
  /* start the hand curve from the per-frame fit */
  const row = (i) => S.pos[i * o.substeps], sig = c.contact.map((v) => (v ? .1 : -.1)), Y = new Float64Array(7 * o.knots), start = [];
  for (let k = 0; k < 4; k++) { const y = leastSquares(F.map((_, i) => [...row(i), 1]), k < 3 ? W.hp.map((p) => p[k]) : sig); for (let j = 0; j < o.knots; j++) Y[7 * j + (k < 3 ? k : 6)] = y[j]; start.push(y[o.knots]); }
  { const w = W.hq.slice(1).map((q, i) => rotVec(W.hq[i], q).map((v) => v * fps)); for (let k = 0; k < 3; k++) { const y = leastSquares(w.map((_, i) => splineBasis(o.knots, S.T, (i + .5) / fps)), w.map((v) => v[k])); for (let j = 0; j < o.knots; j++) Y[7 * j + 3 + k] = y[j]; } }
  const p0 = c.contact[0] ? W.hp[0] : W.op[firstTouch], q0 = mulQ(axisQ(1, 0, 0, o.tilt), W.oq[0]);
  const root = (s) => s.map((v) => Math.sqrt(Math.max(v, 1e-6)));
  const x = Float64Array.from([...p0, ...q0, ...root(first.size), ...start.slice(0, 3), ...W.hq[0], start[3], ...Y, o.tilt, tz, ...(sta ? [sta.x, sta.y, 0, ...root(sta.size.map((v) => v - MIN_STATIC))] : [])]);
  const nY = 18 + Y.length, x0 = Float64Array.from(x), grad = new Float64Array(x.length); let opt, it, parts = {}, win = null;
  const build = () => {
    clear(); const id = []; for (const v of x) id.push(leaf(v));
    const el = id[nY], s = Math.sin(V[el]), k = Math.cos(V[el]); ed(el, k); const es = end(s); ed(el, -s); const ec = end(k), cam = { s: es, c: ec, z: id[nY + 1] };
    const size = [7, 8, 9].map((i) => sq(id[i])), st = sta ? { size: [3, 4, 5].map((i) => addc(sq(id[nY + 2 + i]), MIN_STATIC)), rz: id[nY + 4] } : null; if (st) st.p = [id[nY + 2], id[nY + 3], sc(st.size[2], .5)];
    return { id, cam, size, st, sim: simulate({ op: id.slice(0, 3), oq: qnorm(id.slice(3, 7)), size, hp: id.slice(10, 13), hq: qnorm(id.slice(13, 17)), hg: id[17], Y: id.slice(18, nY), st }, S, !!sta, loose) };
  };
  let loose = false;                                     // at first a held object may pass through the support, so the path is found before the contacts
  const objective = () => {
      const m = build(), { sim, size, cam, st } = m, L = { hand: [], object: [], static: [], grasp: [], stable: [], speed: [], start: [] }, fr = sim.frames, w = WEIGHTS;
      let stuv = null, stR = null; if (st) { const q = [cosHalf(st.rz), leaf(0), leaf(0), sinHalf(st.rz)]; stR = qmat(q); stuv = image(K, cam, boxPoints(st.p, stR, st.size)); }
      const inCam = (R, p) => { const C = camBasis(x[nY]), T = [V[p[0]], V[p[1]], V[p[2]] - x[nY + 1]], r = new Float64Array(9); for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) for (let k = 0; k < 3; k++) r[3 * a + b] += C[a][k] * V[R[3 * k + b]]; return { R: r, p: C.map((v) => v[0] * T[0] + v[1] * T[1] + v[2] * T[2]) }; };
      const absent = F.filter((f) => !f.object).length;
      fr.forEach((f, i) => {
        const R = qmat(f.q), Rh = qmat(f.hq), sh = { hand: { uv: image(K, cam, handPoints(f.hp, Rh), true) }, object: { uv: image(K, cam, boxPoints(f.p, R, size)) } };
        if (st) sh.static = { uv: stuv };
        if (c.M) { Object.assign(sh.hand, inCam(Rh, f.hp)); Object.assign(sh.object, inCam(R, f.p), { size: vals(size) }); if (st) Object.assign(sh.static, inCam(stR, st.p), { size: vals(st.size) }); }
        const l = see(c, i, sh, c.avg); L.hand.push(sc(l.hand, w.hand / N), ...hints(c, i, K, cam, f.hp, w.hand / N)); L.object.push(sc(l.object, w.object / N)); if (st) L.static.push(sc(l.static, w.static / N));
        if (c.contact[i]) { const d = sdfBox(f.hp, f.p, R, size); if (d.v + PH.eps > 0) L.grasp.push(sc(sq(addc(d.node(), PH.eps)), w.grasp / touching)); if (V[f.hg] < 0) L.grasp.push(sc(sq(f.hg), w.grasp / touching)); }
        else if (V[f.hg] > 0) L.grasp.push(sc(sq(f.hg), w.grasp / (N - touching)));
        if (!F[i].object) for (let k = 0; k < 3; k++) L.stable.push(sc(sq(f.v[k]), w.stable / 3 / absent), sc(sq(f.w[k]), w.stable / 3 / absent));
        const vb = splineAt[i] || (splineAt[i] = splineBasis(o.knots, S.T, i / fps)); for (let k = 0; k < 6; k++) L.speed.push(sc(sq(lin(sim.cols[k], vb)), w.speed / 3 / N));
        grow();
      });
      if (st) L.static.push(sc(sq(sub(st.size[1], st.size[0])), DEEP));
    const a = fr[0], b = fr[N - 1];
      for (let k = 0; k < 3; k++) { L.stable.push(sc(sq(sub(sim.start.p[k], a.p[k])), w.stable / 3), sc(sq(sub(sim.end.p[k], b.p[k])), w.stable / 3)); L.start.push(sc(sq(sub(m.id[k], a.p[k])), w.start / 3)); }
      L.stable.push(sc(sq(turn(sim.start.q, a.q)), w.stable), sc(sq(turn(sim.end.q, b.q)), w.stable));
      const sums = Object.entries(L).map(([k, l]) => { const s = l.length ? lin(l, l.map(() => 1)) : leaf(0); parts[k] = V[s]; return s; }), out = lin(sums, sums.map(() => 1)), loss = V[out]; return { m, out, loss };
  };
  if (o.check) return check(x, objective, grad, o.check);
  /* contacts make the fit bumpy, so a tiny change can lead it elsewhere: more starts cost more time and keep the best */
  for (let s = 0; s < o.starts; s++) {
    x.set(x0); if (s) for (let k = 0; k < x.length; k++) x[k] += .004 * Math.sin(97 * s + 31 * k * k + k); opt = new Adam(x, 5e-3, 10, 20, .98); loose = !!sta && o.loose > 0;
    for (it = 0; it < o.iterations; it++) {
      if (loose && it >= o.loose) { loose = false; x.set(opt.keep); opt.best = Infinity; opt.zero(); opt.lr = 5e-3; opt.bad = 0; }
      const { m, out, loss } = objective();
      if (!Number.isFinite(loss)) { x.set(opt.keep); opt.lr *= .5; opt.zero(); if (opt.lr < 1e-5) break; continue; }
      if (loss < opt.best) opt.parts = { ...parts };
      backward(out); let size2 = 0; for (let k = 0; k < x.length; k++) { grad[k] = Number.isFinite(G[m.id[k]]) ? G[m.id[k]] : 0; size2 += grad[k] * grad[k]; }
      if (o.report && it % o.report === 0) yield { stage: "physics", iteration: s * o.iterations + it, of: o.starts * o.iterations, loss, parts: { ...parts }, motion: read(m, x, nY, !!sta, c) };
      if (!opt.step(loss, grad)) { if (loose) { it = Math.max(it, o.loose - 1); continue; } break; }
    }
    if (!win || opt.best < win.loss) win = { x: opt.keep, loss: opt.best, parts: opt.parts, iterations: it };
  }
  loose = false; x.set(win.x); const m = build(), motion = read(m, x, nY, !!sta, c), fine = { rate: fps * o.substeps, ...motion.dense() }; delete motion.dense;
  const on = F.map((f, i) => !!f.hand || c.contact[i]);  // outside this range nobody saw the hand, so nothing holds its curve in place
  return { ...motion, fps, fine, plain, seen: [on.indexOf(true), on.lastIndexOf(true)], loss: win.loss, parts: win.parts, iterations: win.iterations, seconds: (now() - t0) / 1000, image: { width: c.W, height: c.H, ...K } };
}
 
const now = () => (typeof performance === "undefined" ? Date.now() : performance.now());
const cosHalf = (a) => { ed(a, -Math.sin(V[a] / 2) / 2); return end(Math.cos(V[a] / 2)); }, sinHalf = (a) => { ed(a, Math.cos(V[a] / 2) / 2); return end(Math.sin(V[a] / 2)); };
const camBasis = (el) => { const s = Math.sin(el), c = Math.cos(el); return [[-1, 0, 0], [0, s, c], [0, c, -s]]; };
const pack = (w, size, sta) => ({ hand: { position: w.hp, quaternion: w.hq }, object: { position: w.op, quaternion: w.oq, size }, support: sta ? { position: [sta.x, sta.y, sta.size[2] / 2], yaw: sta.yaw, size: sta.size } : null });
function read(m, x, nY, st, c) {
  const f = m.sim.frames, s = m.st;
  return { ...pack({ op: f.map((a) => vals(a.p)), oq: f.map((a) => vals(a.q)), hp: f.map((a) => vals(a.hp)), hq: f.map((a) => vals(a.hq)) }, vals(m.size), st ? { x: V[s.p[0]], y: V[s.p[1]], yaw: V[s.rz], size: vals(s.size) } : null), held: f.map((a) => a.held), camera: { tilt: x[nY], height: x[nY + 1] }, events: m.sim.events.slice(), dense: () => ({ position: m.sim.HP.map(vals), quaternion: m.sim.HQ.map(vals) }) };
}
function check(x, objective, grad, h) {                  // numerical gradient check, for development
  const { m, out } = objective(); backward(out); const g = m.id.map((i) => G[i]), rows = [];
  for (let k = 0; k < x.length; k++) { const v = x[k]; x[k] = v + h; const a = objective().loss; x[k] = v - h; const b = objective().loss; x[k] = v; rows.push([k, g[k], (a - b) / (2 * h)]); }
  return rows;
}
export function solve(clip, opts = {}) { const g = fitting(clip, opts); for (;;) { const r = g.next(); if (r.done) return r.value; if (opts.onProgress) opts.onProgress(r.value); } }

/* ---------- output for a robot ---------- */
const slerp = (a, b, t) => { let d = a.reduce((s, v, i) => s + v * b[i], 0); const q = d < 0 ? b.map((v) => -v) : b; d = Math.min(1, Math.abs(d)); if (d > .9995) return unit(a.map((v, i) => v + t * (q[i] - v))); const w = Math.acos(d), s = Math.sin(w); return a.map((v, i) => (Math.sin((1 - t) * w) * v + Math.sin(t * w) * q[i]) / s); };
const quatOf = (x, y, z) => {                            // rotation with the given axes as columns
  const t = x[0] + y[1] + z[2]; let q;
  if (t > 0) { const s = 2 * Math.sqrt(t + 1); q = [s / 4, (y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s]; }
  else if (x[0] > y[1] && x[0] > z[2]) { const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2]); q = [(y[2] - z[1]) / s, s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s]; }
  else if (y[1] > z[2]) { const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2]); q = [(z[0] - x[2]) / s, (y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s]; }
  else { const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1]); q = [(x[1] - y[0]) / s, (z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4]; }
  return unit(q);
};
/* The recovered hand as a parallel gripper. Position: the point between the fingertips. Gripper z points out of the
 * gripper, along the forearm; y is the axis the fingers close along. A forearm drawn as a cylinder says nothing about
 * its own twist, so the twist is chosen once, at the grasp: across the object's narrowest side that the gripper can straddle.
 * The path covers the time the hand is in view or holding something, and stays a clearance above the table (metres). */
export function gripperPath(m, { rate = 0, clearance = .01 } = {}) {
  const N = m.held.length, [first, end] = m.seen || [0, N - 1], k0 = Math.max(0, m.held.indexOf(true)), hand = m.hand.quaternion, R = matQ(m.object.quaternion[k0]), a = rot(hand[k0], [0, 0, -1]);
  let y = null, best = Infinity; for (let k = 0; k < 3; k++) { const u = [R[k], R[3 + k], R[6 + k]], d = u[0] * a[0] + u[1] * a[1] + u[2] * a[2], c = m.object.size[k] / Math.max(.2, 1 - Math.abs(d)); if (Math.abs(d) < .8 && c < best) { best = c; y = u.map((v, i) => v - d * a[i]); } }
  y = unit(y || [-a[1], a[0], 1e-6]); const x = [y[1] * a[2] - y[2] * a[1], y[2] * a[0] - y[0] * a[2], y[0] * a[1] - y[1] * a[0]], twist = mulQ(conj(hand[k0]), quatOf(x, y, a));
  const at = (t) => { if (!m.fine) { const f = clamp(t * m.fps, 0, N - 1), i = Math.min(N - 2, Math.floor(f)); return [m.hand.position[i].map((v, k) => v + (f - i) * (m.hand.position[i + 1][k] - v)), slerp(hand[i], hand[i + 1], f - i)]; } const f = clamp(t * m.fine.rate, 0, m.fine.position.length - 1), i = Math.min(m.fine.position.length - 2, Math.floor(f)); return [m.fine.position[i].map((v, k) => v + (f - i) * (m.fine.position[i + 1][k] - v)), slerp(m.fine.quaternion[i], m.fine.quaternion[i + 1], f - i)]; };
  const ev = m.events, closed = (t) => { if (!ev) return !!m.held[Math.min(N - 1, Math.round(t * m.fps))]; let h = m.held[0] && !(ev[0] && ev[0].t <= 0 && ev[0].held); for (const e of ev) if (e.t <= t) h = e.held; return h; };
  const n = rate ? Math.floor((end - first) / m.fps * rate + 1e-9) + 1 : end - first + 1, dt = 1 / (rate || m.fps), path = []; let last = null, peak = 0;
  for (let i = 0; i < n; i++) { const t = first / m.fps + i * dt, [p, q0] = at(t); p[2] = Math.max(p[2], clearance); let q = unit(mulQ(q0, twist)); if (last && q.reduce((s, v, k) => s + v * last[k], 0) < 0) q = q.map((v) => -v); last = q; if (i) peak = Math.max(peak, Math.hypot(...path[i - 1].position.map((v, k) => v - p[k])) / dt); path.push({ t: r4(t), position: p.map(r4), quaternion: q.map(r4), closed: closed(t) }); }
  return { format: "gripper-path", units: "metres and seconds", frame: "x right, y away from the camera, z up, table at z = 0", quaternion: "w, x, y, z; gripper z points out of the gripper, y is the closing axis", rate: rate || m.fps, clearance, peak_speed: r4(peak),
    object: { size: m.object.size.map(r4), start: m.object.position[0].map(r4), end: m.object.position[N - 1].map(r4) }, support: m.support ? { size: m.support.size.map(r4), position: m.support.position.map(r4), yaw: r4(m.support.yaw) } : null, path };
}
const r4 = (v) => Math.round(v * 1e4) / 1e4;
export const toCSV = (g) => "t,x,y,z,qw,qx,qy,qz,closed\n" + g.path.map((r) => [r.t, ...r.position, ...r.quaternion, r.closed ? 1 : 0].join(",")).join("\n") + "\n";
export const BIBTEX = `@inproceedings{petrik2022learning,
  author    = {Vladimir Petrik and Mohammad Nomaan Qureshi and Josef Sivic and Makarand Tapaswi},
  title     = {Learning Object Manipulation Skills from Video via Approximate Differentiable Physics},
  booktitle = {2022 IEEE/RSJ International Conference on Intelligent Robots and Systems (IROS)},
  pages     = {7375--7382},
  year      = {2022},
  doi       = {10.1109/IROS47612.2022.9982084}
}`;
export const cite = () => BIBTEX;

/* As a module worker: post { clip, options }, receive { progress } messages and then { motion } or { error }. */
if (typeof WorkerGlobalScope !== "undefined" && globalThis instanceof WorkerGlobalScope) globalThis.onmessage = ({ data }) => {
  if (!data || !data.clip) return; const { id, clip, options } = data;
  try { const motion = solve(clip, { ...options, onProgress: (p) => { if (p.motion) delete p.motion.dense; globalThis.postMessage({ id, progress: p }); } }); globalThis.postMessage({ id, motion }); } catch (err) { globalThis.postMessage({ id, error: err.message }); }
};

/* On the command line: node skills-from-video.js clip.json [-o path.csv | path.json] [--rate 50] [--starts 1] */
if (typeof process !== "undefined" && process.versions?.node && process.argv[1] && import.meta.url === (await import("node:url")).pathToFileURL((await import("node:fs")).realpathSync(process.argv[1])).href) {
  const fs = await import("node:fs"), a = process.argv.slice(2), opt = (k) => { const i = a.indexOf(k); return i < 0 ? null : a.splice(i, 2)[1]; }, out = opt("-o"), rate = +(opt("--rate") ?? 50), starts = +(opt("--starts") ?? 1);
  if (a[0] === "--cite") console.log(BIBTEX);
  else if (!a[0]) { console.error("usage: node skills-from-video.js clip.json [-o path.csv | path.json] [--rate 50] [--starts 1] | --cite"); process.exitCode = 2; }
  else { const m = solve(JSON.parse(fs.readFileSync(a[0], "utf8")), { starts }), g = gripperPath(m, { rate }), t = out?.endsWith(".csv") ? toCSV(g) : JSON.stringify(g, null, 1); out ? fs.writeFileSync(out, t + "\n") : console.log(t); console.error(`solved in ${m.seconds.toFixed(1)} s, ${m.iterations} steps, misfit ${m.loss.toFixed(2)}`); }
}
