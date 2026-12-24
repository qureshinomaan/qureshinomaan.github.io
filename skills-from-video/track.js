// SPDX-License-Identifier: GPL-3.0-only
/* Follow one object through a short clip, starting from a box someone drew. No network, no model to download.
 * Motion comes from points tracked with pyramidal Lucas-Kanade flow; where the object is comes from its colours
 * against the background's. The hand is left out of both, so an object can be partly covered while it is carried.
 *
 *   trackObject(frames, k, [x1, y1, x2, y2], hands) -> { boxes, sure }
 * frames: [{ width, height, data }] (RGBA). hands: per frame null or a Uint8Array mask of covered pixels. */
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), med = (l) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };

function pyramid(f) {
  const n = f.width * f.height, g = new Float32Array(n); for (let i = 0; i < n; i++) g[i] = .299 * f.data[4 * i] + .587 * f.data[4 * i + 1] + .114 * f.data[4 * i + 2];
  const L = [{ w: f.width, h: f.height, g: blur(g, f.width, f.height) }]; while (L.length < 4 && Math.min(L[L.length - 1].w, L[L.length - 1].h) > 24) { const p = L[L.length - 1], w = p.w >> 1, h = p.h >> 1, q = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = 2 * y * p.w + 2 * x; q[y * w + x] = (p.g[i] + p.g[i + 1] + p.g[i + p.w] + p.g[i + p.w + 1]) / 4; } L.push({ w, h, g: blur(q, w, h) }); }
  return L;
}
function blur(g, w, h) { const t = new Float32Array(w * h), o = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t[y * w + x] = (g[y * w + Math.max(0, x - 1)] + 2 * g[y * w + x] + g[y * w + Math.min(w - 1, x + 1)]) / 4; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = (t[Math.max(0, y - 1) * w + x] + 2 * t[y * w + x] + t[Math.min(h - 1, y + 1) * w + x]) / 4; return o; }
const lerp2 = (g, w, h, x, y) => { x = clamp(x, 0, w - 1.001); y = clamp(y, 0, h - 1.001); const i = x | 0, j = y | 0, a = x - i, b = y - j, k = j * w + i; return (g[k] * (1 - a) + g[k + 1] * a) * (1 - b) + (g[k + w] * (1 - a) + g[k + w + 1] * a) * b; };
function flow(A, B, x, y, R = 5) {                       // one point from pyramid A to pyramid B, or null
  let dx = 0, dy = 0; const n = 2 * R + 1, I = new Float32Array(n * n), Ix = new Float32Array(n * n), Iy = new Float32Array(n * n);
  for (let l = A.length - 1; l >= 0; l--) {
    const s = 1 / (1 << l), { w, h, g } = A[l], b = B[l].g, px = x * s, py = y * s; let gxx = 0, gxy = 0, gyy = 0, k = 0;
    for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++, k++) { I[k] = lerp2(g, w, h, px + u, py + v); const a = Ix[k] = (lerp2(g, w, h, px + u + 1, py + v) - lerp2(g, w, h, px + u - 1, py + v)) / 2, c = Iy[k] = (lerp2(g, w, h, px + u, py + v + 1) - lerp2(g, w, h, px + u, py + v - 1)) / 2; gxx += a * a; gxy += a * c; gyy += c * c; }
    const det = gxx * gyy - gxy * gxy; if (det < 1e-2 * n * n) { dx *= 2; dy *= 2; if (l === 0) return null; continue; }
    for (let it = 0; it < 8; it++) { let ex = 0, ey = 0; k = 0; for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++, k++) { const d = I[k] - lerp2(b, w, h, px + dx + u, py + dy + v); ex += d * Ix[k]; ey += d * Iy[k]; } const mx = (gyy * ex - gxy * ey) / det, my = (gxx * ey - gxy * ex) / det; dx += mx; dy += my; if (mx * mx + my * my < 4e-4) break; }
    if (l) { dx *= 2; dy *= 2; }
  }
  return [x + dx, y + dy];
}
function points(L, ok, box, max = 90) {                  // well-textured points inside a box, spread out
  const { w, h, g } = L, [x1, y1, x2, y2] = box, C = [], st = Math.max(1, Math.round(Math.sqrt((x2 - x1) * (y2 - y1) / 900)));
  for (let y = Math.max(3, Math.ceil(y1)); y < Math.min(h - 3, y2); y += st) for (let x = Math.max(3, Math.ceil(x1)); x < Math.min(w - 3, x2); x += st) { if (!ok(x, y)) continue; let a = 0, b = 0, c = 0; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const i = clamp(y + v, 1, h - 2) * w + clamp(x + u, 1, w - 2), p = g[i + 1] - g[i - 1], q = g[i + w] - g[i - w]; a += p * p; b += p * q; c += q * q; } C.push([(a + c) / 2 - Math.sqrt((a - c) ** 2 / 4 + b * b), x, y]); }
  C.sort((p, q) => q[0] - p[0]); const gap = Math.max(2, Math.sqrt((x2 - x1) * (y2 - y1) / max) * .7), out = []; for (const [s, x, y] of C) { if (s < 60 || out.length >= max) break; if (out.every((p) => Math.abs(p[0] - x) > gap || Math.abs(p[1] - y) > gap)) out.push([x, y]); } return out;
}
function similarity(P, Q, rnd) {                         // robust scale and shift from point pairs, rotation ignored (the output is an upright box)
  let best = [], tol = 1.6; const n = P.length; if (n < 4) return null;
  for (let it = 0; it < 120; it++) { const i = (rnd() * n) | 0, j = (rnd() * n) | 0; if (i === j) continue; const a = Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]); if (a < 6) continue; const s = Math.hypot(Q[i][0] - Q[j][0], Q[i][1] - Q[j][1]) / a; if (s < .85 || s > 1.18) continue; const cs = ((Q[j][0] - Q[i][0]) * (P[j][0] - P[i][0]) + (Q[j][1] - Q[i][1]) * (P[j][1] - P[i][1])) / (a * a), sn = ((Q[j][1] - Q[i][1]) * (P[j][0] - P[i][0]) - (Q[j][0] - Q[i][0]) * (P[j][1] - P[i][1])) / (a * a), tx = Q[i][0] - cs * P[i][0] + sn * P[i][1], ty = Q[i][1] - sn * P[i][0] - cs * P[i][1], inl = []; for (let k = 0; k < n; k++) if (Math.hypot(cs * P[k][0] - sn * P[k][1] + tx - Q[k][0], sn * P[k][0] + cs * P[k][1] + ty - Q[k][1]) < tol) inl.push(k); if (inl.length > best.length) best = inl; }
  if (best.length < 4) return null; const m = (l, d) => best.reduce((s, k) => s + l[k][d], 0) / best.length, px = m(P, 0), py = m(P, 1), qx = m(Q, 0), qy = m(Q, 1); let num = 0, den = 0, cr = 0; for (const k of best) { const a = P[k][0] - px, b = P[k][1] - py, c = Q[k][0] - qx, d = Q[k][1] - qy; num += a * c + b * d; cr += a * d - b * c; den += a * a + b * b; }
  return { s: den > 40 ? clamp(Math.hypot(num, cr) / den, .9, 1.11) : 1, a: Math.atan2(cr, num), px, py, qx, qy, part: best.length / n, n: best.length };
}
const BINS = 12, bin = (d, i) => ((d[i] * BINS >> 8) * BINS + (d[i + 1] * BINS >> 8)) * BINS + (d[i + 2] * BINS >> 8);
class Colours {                                          // smoothed colour histograms of the object and of everything else
  constructor() { this.f = new Float32Array(BINS ** 3); this.b = new Float32Array(BINS ** 3); }
  learn(fr, inside, outside, rate) { const f = new Float32Array(BINS ** 3), b = new Float32Array(BINS ** 3); let nf = 0, nb = 0; for (let y = 0; y < fr.height; y++) for (let x = 0; x < fr.width; x++) { const i = y * fr.width + x, k = bin(fr.data, 4 * i), u = inside(x, y, i), v = outside(x, y, i); if (u) { f[k] += u; nf += u; } if (v) { b[k] += v; nb += v; } } if (nf < 12) return; const F = spread(f), B = spread(b); for (let k = 0; k < F.length; k++) { this.f[k] += rate * (F[k] / nf - this.f[k]); this.b[k] += rate * (B[k] / Math.max(1, nb) - this.b[k]); } }
  map(fr) { const n = fr.width * fr.height, o = new Float32Array(n); for (let i = 0; i < n; i++) { const k = bin(fr.data, 4 * i), f = this.f[k] + 2e-5, b = this.b[k] + 2e-5; o[i] = f / (f + b); } return blur(blur(o, fr.width, fr.height), fr.width, fr.height); }
}
function spread(h) { const B = BINS, o = new Float32Array(h.length); for (let r = 0; r < B; r++) for (let g = 0; g < B; g++) for (let b = 0; b < B; b++) { const v = h[(r * B + g) * B + b]; if (!v) continue; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const x = r + i, y = g + j, z = b + k; if (x < 0 || y < 0 || z < 0 || x >= B || y >= B || z >= B) continue; o[(x * B + y) * B + z] += v * [.4, .1, .04, .016][Math.abs(i) + Math.abs(j) + Math.abs(k)]; } } return o; }
const inBox = (b, x, y, m = 0) => x >= b[0] - m && x < b[2] + m && y >= b[1] - m && y < b[3] + m;

export function outline(fr, box, covered) {              // the object inside a drawn box: colours first, then the box is tightened around it
  const c = new Colours(), w = box[2] - box[0], h = box[3] - box[1], hid = (i) => covered && covered[i]; let mask = null, map = null;
  for (let it = 0; it < 5; it++) { c.learn(fr, (x, y, i) => (hid(i) ? 0 : mask ? +(mask[i] && inBox(box, x, y)) : inBox(box, x, y) ? Math.exp(-3 * (((x - box[0]) / w - .5) ** 2 + ((y - box[1]) / h - .5) ** 2)) : 0), (x, y, i) => +(!hid(i) && !inBox(box, x, y, 1)) * (inBox(box, x, y, Math.max(w, h) * .6) ? 1 : .25) + (mask && inBox(box, x, y) && !mask[i] ? .7 : 0), 1); map = c.map(fr); mask = new Uint8Array(map.length); for (let i = 0; i < map.length; i++) mask[i] = map[i] > .5 && inBox(box, i % fr.width, (i / fr.width) | 0) ? 1 : 0; }
  let n = 0; for (const v of mask) n += v; const fill = n / (w * h); return { colours: c, map, mask, fill, good: fill > .22 };
}
const tightTo = (map, W, H, box, covered) => {           // move each side to where the object's colours end, unless the hand is there
  const [x1, y1, x2, y2] = box.map(Math.round), out = [...box], w = x2 - x1, h = y2 - y1, R = Math.max(2, Math.round(Math.min(w, h) * .12)), line = (vert, p, a, b) => { let s = 0, n = 0, c = 0; for (let q = a; q < b; q++) { const x = vert ? p : q, y = vert ? q : p; if (x < 0 || y < 0 || x >= W || y >= H) continue; const i = y * W + x; if (covered && covered[i]) { c++; continue; } s += map[i] > .5; n++; } return n < Math.max(3, (b - a) * .3) ? null : s / n; };
  for (const [k, vert, p0, a, b, dir] of [[0, 1, x1, y1 + h * .15, y2 - h * .15, -1], [2, 1, x2 - 1, y1 + h * .15, y2 - h * .15, 1], [1, 0, y1, x1 + w * .15, x2 - w * .15, -1], [3, 0, y2 - 1, x1 + w * .15, x2 - w * .15, 1]]) { let last = null, bad = 0; for (let d = -R; d <= R; d++) { const v = line(vert, p0 + dir * d, Math.round(a), Math.round(b)); if (v == null) { bad++; continue; } if (v > .3) last = d; } if (bad > R || last == null || last === R) continue; out[k] = p0 + dir * last + (dir > 0 ? 1 : 0); } return out;
};

export function trackObject(frames, k, box, hands = [], onProgress) {
  const N = frames.length, W = frames[0].width, H = frames[0].height, P = new Array(N), py = (i) => P[i] || (P[i] = pyramid(frames[i])), start = outline(frames[k], box, hands[k]), col = start.colours, useColour = start.good; let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const first = useColour ? tightTo(start.map, W, H, box, hands[k]) : [...box], boxes = new Array(N).fill(null), sure = new Array(N).fill(0); boxes[k] = first; sure[k] = 1; const W0 = first[2] - first[0], H0 = first[3] - first[1];
  for (const dir of [1, -1]) {
    let b = [...first], lost = 0, vx = 0, vy = 0, c = new Colours(); c.f.set(col.f); c.b.set(col.b);
    for (let i = k + dir; i >= 0 && i < N; i += dir) {
      const A = py(i - dir), B = py(i), hp = hands[i - dir], hc = hands[i], w = b[2] - b[0], h = b[3] - b[1], map = c.map(frames[i]); P[i - 2 * dir] = undefined;
      const from = points(A[0], (x, y) => !(hp && hp[y * W + x]), [b[0] + w * .06, b[1] + h * .06, b[2] - w * .06, b[3] - h * .06]), S = [], T = []; for (const p of from) { const q = flow(A, B, p[0], p[1]); if (!q || q[0] < 2 || q[1] < 2 || q[0] > W - 3 || q[1] > H - 3) continue; const r = flow(B, A, q[0], q[1]); if (!r || Math.hypot(r[0] - p[0], r[1] - p[1]) > 1) continue; if (hc && hc[(q[1] | 0) * W + (q[0] | 0)]) continue; S.push(p); T.push(q); }
      const m = similarity(S, T, rnd); let nb; const strong = m && m.n >= 6 && m.part > .35, score = (q) => { let s = 0, n = 0; const mg = Math.max(2, Math.min(w, h) * .14), x1 = Math.round(q[0] - mg), x2 = Math.round(q[2] + mg), y1 = Math.round(q[1] - mg), y2 = Math.round(q[3] + mg), st = Math.max(1, Math.round(Math.sqrt(w * h / 1600))); for (let y = y1; y < y2; y += st) for (let x = x1; x < x2; x += st) { const a = inBox(q, x, y); if (x < 0 || y < 0 || x >= W || y >= H) { continue; } const j = y * W + x; if (hc && hc[j]) continue; s += a ? map[j] - .5 : .5 - map[j]; n++; } return n ? s / n : -1; };
      if (strong) { const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, cs = Math.cos(m.a) * m.s, sn = Math.sin(m.a) * m.s, x = m.qx + cs * (cx - m.px) - sn * (cy - m.py), y = m.qy + sn * (cx - m.px) + cs * (cy - m.py), s = clamp(m.s, .97, 1.03); nb = [x - w * s / 2, y - h * s / 2, x + w * s / 2, y + h * s / 2]; } else nb = [b[0] + vx, b[1] + vy, b[2] + vx, b[3] + vy];
      if (useColour) {                                   // small correction where the colours agree better, a wider search when the points are lost
        const R = strong ? 2 : Math.round(clamp(Math.max(W0, H0) * .45, 6, 26)), step = strong ? 1 : 2, move = (dx, dy) => [nb[0] + dx, nb[1] + dy, nb[2] + dx, nb[3] + dy]; let top = score(nb) + .02, at = [0, 0]; for (let dy = -R; dy <= R; dy += step) for (let dx = -R; dx <= R; dx += step) { const s = score(move(dx, dy)) - .0009 * Math.hypot(dx, dy); if (s > top) { top = s; at = [dx, dy]; } } nb = move(...at);
        const t = tightTo(map, W, H, nb, hc); for (let e = 0; e < 4; e++) nb[e] += .35 * (t[e] - nb[e]); const nw = clamp(nb[2] - nb[0], W0 * .6, W0 * 1.7), nh = clamp(nb[3] - nb[1], H0 * .6, H0 * 1.7), cx = (nb[0] + nb[2]) / 2, cy = (nb[1] + nb[3]) / 2; nb = [cx - nw / 2, cy - nh / 2, cx + nw / 2, cy + nh / 2];
        if (top > .16 && strong) c.learn(frames[i], (x, y, j) => +(inBox(nb, x, y, -1) && !(hc && hc[j]) && map[j] > .5), (x, y, j) => +(!inBox(nb, x, y, 2) && !(hc && hc[j])), .06);
        lost = top < .04 && !strong ? lost + 1 : 0; sure[i] = clamp((strong ? .5 : .2) + top, 0, 1);
      } else { lost = strong ? 0 : lost + 1; sure[i] = strong ? .7 : .2; }
      vx = .6 * vx + .4 * ((nb[0] + nb[2]) / 2 - (b[0] + b[2]) / 2); vy = .6 * vy + .4 * ((nb[1] + nb[3]) / 2 - (b[1] + b[3]) / 2); if (!strong && !useColour) { vx *= .5; vy *= .5; }
      const seen = (Math.min(W, nb[2]) - Math.max(0, nb[0])) * (Math.min(H, nb[3]) - Math.max(0, nb[1])) / ((nb[2] - nb[0]) * (nb[3] - nb[1])); if (lost > 10 || seen < .2 || nb[2] < 4 || nb[0] > W - 4) break; b = nb; boxes[i] = nb; onProgress && onProgress(i);
    }
  }
  const smooth = boxes.map((q, i) => (q ? q.map((_, e) => { const l = []; for (let j = Math.max(0, i - 2); j <= Math.min(N - 1, i + 2); j++) if (boxes[j]) l.push(boxes[j][e]); return (med(l) + q[e]) / 2; }) : null));
  return { boxes: smooth.map((q) => q && [clamp(q[0], 0, W), clamp(q[1], 0, H), clamp(q[2], 0, W), clamp(q[3], 0, H)]), sure, colour: useColour, fill: start.fill, mask: start.mask };
}

/* ---------- the hand: what changes against a still background, apart from the object ---------- */
export function steady(frames, skip, onProgress) {       // shift of every frame against the first, from points all over the picture (a phone in the hand shakes)
  const W = frames[0].width, H = frames[0].height, ref = pyramid(frames[0]), pts = []; let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, X = 6, Y = 4;
  for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) for (const p of points(ref[0], (x, y) => !inBox(skip, x, y, 4), [i * W / X + 4, j * H / Y + 4, (i + 1) * W / X - 4, (j + 1) * H / Y - 4], 5)) pts.push([...p, j * X + i]);
  return frames.map((f, i) => {
    if (!i || pts.length < 10) return [0, 0]; const L = pyramid(f), d = pts.map((p) => { const q = flow(ref, L, p[0], p[1]); return q && [q[0] - p[0], q[1] - p[1], p[2]]; }).filter(Boolean); let best = [0, 0], n = 0, cells = 0;
    for (let k = 0; k < 40; k++) { const c = d[(rnd() * d.length) | 0]; if (!c) break; const s = d.filter((v) => Math.hypot(v[0] - c[0], v[1] - c[1]) < 1), u = new Set(s.map((v) => v[2])).size; if (u > cells || (u === cells && s.length > n)) { n = s.length; cells = u; best = [s.reduce((a, v) => a + v[0], 0) / n, s.reduce((a, v) => a + v[1], 0) / n]; } }
    const all = new Set(d.map((v) => v[2])).size; onProgress && onProgress(i); return cells >= 5 && cells > all * .45 && Math.hypot(...best) < W * .08 ? best : [0, 0];
  });
}
export function shift(f, dx, dy) {                       // bilinear shift by a whole-picture offset
  if (Math.hypot(dx, dy) < .15) return f; const { width: W, height: H, data: a } = f, o = new Uint8ClampedArray(a.length); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = clamp(x + dx, 0, W - 1.001), v = clamp(y + dy, 0, H - 1.001), i = u | 0, j = v | 0, p = u - i, q = v - j, k = 4 * (j * W + i), t = 4 * (y * W + x); for (let c = 0; c < 3; c++) o[t + c] = (a[k + c] * (1 - p) + a[k + 4 + c] * p) * (1 - q) + (a[k + 4 * W + c] * (1 - p) + a[k + 4 * W + 4 + c] * p) * q; o[t + 3] = 255; } return { width: W, height: H, data: o };
}
function empty(frames, boxes) {                          // the table without object or hand: per-pixel median over frames where the object is elsewhere
  const W = frames[0].width, H = frames[0].height, n = W * H, B = new Float32Array(3 * n), known = new Uint8Array(n), v = [new Uint8Array(frames.length), new Uint8Array(frames.length), new Uint8Array(frames.length)], cnt = new Uint16Array(256), mid = (a, m) => { cnt.fill(0); for (let i = 0; i < m; i++) cnt[a[i]]++; let s = 0, k = 0; while ((s += cnt[k]) <= m / 2) k++; return k; };
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { let m = 0; for (let t = 0; t < frames.length; t++) { if (boxes[t] && inBox(boxes[t], x, y, 3)) continue; const d = frames[t].data; v[0][m] = d[4 * i]; v[1][m] = d[4 * i + 1]; v[2][m++] = d[4 * i + 2]; } if (m < Math.max(3, frames.length * .08)) continue; known[i] = 1; for (let c = 0; c < 3; c++) B[3 * i + c] = mid(v[c], m); }
  return { B, known, W, H };
}
function changed(f, bg) {                                // pixels that differ from the empty table, forgiving a one-pixel wobble and soft shadows
  const { B, known, W, H } = bg, d = f.data, o = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (!known[i]) continue; const r = d[4 * i], g = d[4 * i + 1], b = d[4 * i + 2]; let best = 1e9; for (const j of [i, i - 1, i + 1, i - W, i + W]) { const R = B[3 * j], G = B[3 * j + 1], Q = B[3 * j + 2], l = (r + g + b) / Math.max(1, R + G + Q), k = l > .62 && l < 1.02 ? l : 1, e = Math.abs(r - k * R) + Math.abs(g - k * G) + Math.abs(b - k * Q); if (e < best) best = e; } o[i] = best > 54 ? 1 : 0; }
  return o;
}
const spreadMask = (m, W, H, r, grow) => { let a = m; for (let k = 0; k < r; k++) { const o = new Uint8Array(a.length); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, l = x ? a[i - 1] : a[i], q = x < W - 1 ? a[i + 1] : a[i], u = y ? a[i - W] : a[i], d = y < H - 1 ? a[i + W] : a[i]; o[i] = grow ? a[i] | l | q | u | d : a[i] & l & q & u & d; } a = o; } return a; };
function parts(m, W, H) { const lab = new Int32Array(m.length), out = [], st = []; for (let s = 0; s < m.length; s++) { if (!m[s] || lab[s]) continue; const c = { id: out.length + 1, n: 0, px: [] }; st.push(s); lab[s] = c.id; while (st.length) { const i = st.pop(), x = i % W; c.n++; c.px.push(i); for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < m.length && m[j] && !lab[j]) { lab[j] = c.id; st.push(j); } } out.push(c); } return out; }

export function findHand(frames, boxes, fps) {           // per frame: { mask, box, tip, arm } or null
  const W = frames[0].width, H = frames[0].height, bg = empty(frames, boxes), D = Math.hypot(W, H), raw = frames.map((f, t) => { const m = changed(f, bg), b = boxes[t]; if (b) for (let y = Math.max(0, b[1] | 0); y < Math.min(H, b[3]); y++) for (let x = Math.max(0, b[0] | 0); x < Math.min(W, b[2]); x++) m[y * W + x] = 0; return spreadMask(spreadMask(m, W, H, 1, false), W, H, 2, true); });
  const reach = (px, b) => { let d = 1e9; for (const i of px) { const x = i % W, y = (i / W) | 0, q = Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3])); if (q < d) d = q; } return d; };
  const w = Math.max(1, Math.round(fps * .085)), speed = boxes.map((b, t) => { const i = Math.max(0, t - w), j = Math.min(boxes.length - 1, t + w), p = boxes[i], q = boxes[j]; return b && p && q ? Math.max(Math.hypot(q[0] + q[2] - p[0] - p[2], q[1] + q[3] - p[1] - p[3]) / 2, Math.hypot(q[0] + q[2] - p[0] - p[2], q[3] * 2 - p[3] * 2) / 2.4) / (j - i) * fps / D : 0; }), busy = speed.map((v) => v > .075),     // picture diagonals per second
     P = raw.map((m) => parts(m, W, H).filter((c) => c.n > W * H * .003));
  /* start where the object moves: the part that touches it is the hand; follow that part both ways */
  let k = -1, top = 0; P.forEach((l, t) => { if (!busy[t] || !boxes[t]) return; for (const c of l) { const d = reach(c.px, boxes[t]); if (d < D * .03 && c.n * Math.min(1, speed[t]) > top) { top = c.n * Math.min(1, speed[t]); k = t; } } }); if (k < 0) return { hands: frames.map(() => null), busy, speed, bg };
  const pick = new Array(frames.length).fill(null); pick[k] = P[k].filter((c) => reach(c.px, boxes[k]) < D * .03).sort((a, b) => b.n - a.n)[0]; const tint = (c, t) => { const h = new Float32Array(BINS ** 3), d = frames[t].data; for (const i of c.px) h[bin(d, 4 * i)] += 1 / c.n; return spread(h); }, same = (a, b) => { let s = 0, u = 0, v = 0; for (let i = 0; i < a.length; i++) { s += Math.min(a[i], b[i]); u += a[i]; v += b[i]; } return s / Math.max(1e-6, Math.min(u, v)); }, skin = tint(pick[k], k), size = pick[k].n;
  const near = (a, b) => { const s = new Set(b.px); let n = 0; for (const i of a.px) if (s.has(i)) n++; return n / Math.min(a.n, b.n); };
  for (const dir of [1, -1]) { let last = pick[k], gone = 0; for (let t = k + dir; t >= 0 && t < frames.length; t += dir) { let best = null, v = .04; for (const c of P[t]) { if (c.n < size * .06 || same(tint(c, t), skin) < .3) continue; let s = near(c, last); if (boxes[t] && reach(c.px, boxes[t]) < D * .03 && busy[t]) s += .3; if (s > v) { v = s; best = c; } } if (best) { pick[t] = last = best; gone = 0; } else if (++gone > 6) break; } }
  const hands = pick.map((c, t) => {
    if (!c) return null; const m = new Uint8Array(W * H); for (const i of c.px) m[i] = 1; let ex = 0, ey = 0, n = 0; for (const i of c.px) { const x = i % W, y = (i / W) | 0; if (x < 4 || y < 4 || x > W - 5 || y > H - 5) { ex += x; ey += y; n++; } }
    let mx = 0, my = 0; for (const i of c.px) { mx += i % W; my += (i / W) | 0; } mx /= c.n; my /= c.n; const b = boxes[t], E = n > 3 ? [ex / n, ey / n] : b ? [2 * mx - (b[0] + b[2]) / 2, 2 * my - (b[1] + b[3]) / 2] : [mx, my + 1], far = c.px.map((i) => [Math.hypot(i % W - E[0], ((i / W) | 0) - E[1]), i]).sort((p, q) => q[0] - p[0]).slice(0, Math.max(6, c.n * .06 | 0)); let tx = 0, ty = 0; for (const [, i] of far) { tx += i % W; ty += (i / W) | 0; } const tip = [tx / far.length, ty / far.length], l = Math.hypot(E[0] - tip[0], E[1] - tip[1]) || 1, xs = c.px.map((i) => i % W).sort((p, q) => p - q), ys = c.px.map((i) => (i / W) | 0).sort((p, q) => p - q), cut = (c.n * .004) | 0;
    return { mask: m, tip, arm: [(E[0] - tip[0]) / l, (E[1] - tip[1]) / l], box: [xs[cut], ys[cut], xs[xs.length - 1 - cut] + 1, ys[ys.length - 1 - cut] + 1], gap: b ? reach(c.px, b) / D : 1 };
  });
  return { hands, busy, speed, bg };
}

/* ---------- a clip the solver understands ---------- */
export function observe(frames, { at = 0, object, support = null, fps = 24, out = 12, fov = 62, onProgress = () => {} }) {
  const N = frames.length, W = frames[0].width, H = frames[0].height; onProgress("steady", 0); const drift = steady(frames, object, (i) => onProgress("steady", i / N)), still = frames.map((f, i) => shift(f, ...drift[i]));
  onProgress("object", 0); let tr = trackObject(still, at, object, [], (i) => onProgress("object", i / N / 2)); onProgress("hand", 0); let H1 = findHand(still, tr.boxes, fps); if (H1.hands.some(Boolean)) { tr = trackObject(still, at, object, H1.hands.map((h) => h && h.mask), (i) => onProgress("object", .5 + i / N / 2)); H1 = findHand(still, tr.boxes, fps); }
  const { hands, busy, speed } = H1, B = tr.boxes, wide = Math.round(fps * .3), seen = hands.map((_, t) => hands.slice(Math.max(0, t - wide), t + wide + 1).some((h) => h)), runs = [];
  for (let t = 0, from = -1, quiet = 0; t <= N; t++) { const go = t < N && busy[t] && !!B[t] && (seen[t] || !hands.some(Boolean)); if (go) { if (from < 0) from = t; quiet = 0; } else if (from >= 0 && (++quiet > fps * .4 || t === N)) { const to = t - quiet, d = speed.slice(from, to + 1).reduce((x, v) => x + v, 0) / fps; if (d > .035) runs.push([from, to, d]); from = -1; } }
  if (!runs.length) throw new Error("The object does not move in this clip, or it was lost. Draw the box tightly around the thing you move and try again.");
  const [a, z] = runs.sort((p, q) => q[2] - p[2])[0];
  if (!hands.some(Boolean)) throw new Error("No hand was found. Keep the phone still, and let the hand enter the picture during the clip.");
  /* contact: from just before the object moves until the hand backs off; from the first frame if the hand already has it */
  const pad = Math.round(fps * .08), gaps = hands.slice(a, z + 1).filter(Boolean).map((h) => h.gap), usual = gaps.length ? med(gaps) : 0, near = (t) => hands[t] && hands[t].gap <= usual + .045; let c0 = Math.max(0, a - pad), c1 = z, miss = 0;
  if (a < fps * .8 && hands.slice(0, a + 1).filter((h, t) => near(t)).length > a * .6) c0 = 0; for (let t = z + 1; t < N; t++) { if (near(t)) { c1 = t; miss = 0; } else if (++miss > fps * .15) break; }
  const step = fps / out, F = [], idx = [];
  for (let q = 0; Math.round(q * step) < N; q++) { const t = Math.round(q * step), h = hands[t], b = B[t], edge = (r) => r.map((v, k) => (k % 2 ? (v < 3 ? 0 : v > H - 3 ? H : v) : v < 3 ? 0 : v > W - 3 ? W : v)); idx.push(t); F.push({ object: b && (b[2] - b[0]) * (b[3] - b[1]) > 12 ? edge(b) : null, hand: h ? edge(h.box) : null, static: support, contact: t >= c0 && t <= c1, early: t >= c0 && t <= z, ...(h ? { tip: h.tip, arm: h.arm } : {}) }); }
  const visible = F.filter((f) => f.object).length, sure = idx.reduce((s, t) => s + tr.sure[t], 0) / idx.length, handSeen = F.filter((f) => f.contact && f.hand).length / Math.max(1, F.filter((f) => f.contact).length);
  return { clip: { title: "Your clip", action: null, names: { object: "object", static: support ? "other object" : undefined }, fps: out, width: W, height: H, camera: { fov }, frames: F }, frames: idx, drift, quality: { objectSeen: visible / F.length, sure, handSeen, shake: Math.max(...drift.map((d) => Math.hypot(...d))) }, debug: { boxes: B, hands, busy, sure: tr.sure } };
}

/* When did the hand let go? First assume it held on until it backed off; if that explains the picture badly, try the moment the object stopped. */
export async function settle(clip, solve) {
  const first = await solve(clip); if (first.loss < 3.2 || clip.frames.every((f) => f.contact === f.early)) return first;
  const second = await solve({ ...clip, frames: clip.frames.map((f) => ({ ...f, contact: f.early })) }); if (second.loss < first.loss - 1.2) { clip.frames.forEach((f) => { f.contact = f.early; }); return second; } return first;
}

/* As a module worker: post { frames: [{ width, height, data }], options }, receive { progress } and then { result } or { error }. */
if (typeof WorkerGlobalScope !== "undefined" && globalThis instanceof WorkerGlobalScope) globalThis.onmessage = ({ data }) => {
  if (!data || !data.frames) return; let last = 0;
  try { const { clip, frames, drift, quality } = observe(data.frames, { ...data.options, onProgress: (stage, part) => { const t = performance.now(); if (t - last > 90 || !part) { last = t; globalThis.postMessage({ progress: { stage, part } }); } } }); globalThis.postMessage({ result: { clip, frames, drift, quality } }); } catch (e) { globalThis.postMessage({ error: e.message }); }
};
