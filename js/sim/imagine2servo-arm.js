/* Imagine2Servo with an arm: imagine a goal view, servo to it, then run a fixed skill.
 * An xArm7 (the robot used in the paper) with its parallel gripper sorts, stacks,
 * unplugs and opens a drawer. The controller compares two rendered wrist images.
 * It finds the target by colour, lines the two views up, turns that into flow and
 * solves for camera velocity. The imagined goals are renders of this scene that
 * stand in for the diffusion model. Contacts are simulated with Rapier.
 *
 * World frame: metres, z up, robot base at the origin, table top at z = 0.
 * Nothing heavy loads until the visitor presses the button. */
import * as THREE from "three";

const root = document.getElementById("arm-sim"), ui = {}, $ = (id) => ui[id];
function el(tag, cls, text, id) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (id) ui[id] = e; return e; }
const SKILLS = ['Put the hexagon in the shape sorter', 'Stack the triangle on the blue circle', 'Unplug the charger', 'Open the drawer', 'Put the red square in the drawer'];
const SHORT = ['Sort the hexagon', 'Stack the triangle', 'Unplug the charger', 'Open the drawer', 'Square in the drawer'];
let loading;
if (root) buildPage();

async function start() {
const [{ default: XARM }, RAPIER] = await Promise.all([import("../vendor/xarm7/xarm7.js"), import("../vendor/rapier/rapier.es.js")]);
const R = RAPIER.default?.init ? RAPIER.default : RAPIER; await R.init();
const T = THREE;
const V = (x, y, z) => new T.Vector3(x, y, z), H = Math.PI / 2, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/* ---------- robot: xArm7 joint frames and gripper linkage, from xarm_description ---------- */
const JF = [[0, 0, .267, 0], [0, 0, 0, -H], [0, -.293, 0, H], [.0525, 0, 0, H], [.0775, -.3425, 0, H], [0, 0, 0, H], [.076, .097, 0, -H]]
  .map(([x, y, z, r]) => new T.Matrix4().makeRotationX(r).setPosition(x, y, z));
const LIM = [[-6.2, 6.2], [-2.059, 2.094], [-6.2, 6.2], [-.19, 3.927], [-6.2, 6.2], [-1.69, 3.14], [-6.2, 6.2]];
const TCP = .172, CAMX = .0675, CAMZ = .03;           // tool point and lens position in the flange frame
const REST_Q = [0, -.12, 0, .92, 0, 1.04, 0];
const KN = [.035465, .042039], DRIVE = [.035, .059098], INNER = [.02, .074098], TMAX = .85;
const fingerY = t => DRIVE[0] + KN[0] * Math.cos(t) - KN[1] * Math.sin(t);
const fingerZ = t => DRIVE[1] + KN[0] * Math.sin(t) + KN[1] * Math.cos(t);
const gapOf = t => 2 * (fingerY(t) - .026);
const thetaFor = gap => { let a = 0, b = TMAX; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; gapOf(m) > gap ? a = m : b = m; } return a; };

const _r = new T.Matrix4();
function fk(q) {
  const out = []; let m = new T.Matrix4();
  for (let i = 0; i < 7; i++) { m = m.clone().multiply(JF[i]).multiply(_r.makeRotationZ(q[i])); out.push(m); }
  return out;
}
const poseOf = (flange, z = TCP) => { const p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3(); flange.decompose(p, q, s); return { p: p.add(V(0, 0, z).applyQuaternion(q)), q }; };
const basisQ = (x, y, z) => new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, z));
const downPose = (x, y, z, phi) => ({ p: V(x, y, z), q: basisQ(V(Math.cos(phi), Math.sin(phi), 0), V(Math.sin(phi), -Math.cos(phi), 0), V(0, 0, -1)) });
const frontPose = (x, y, z) => ({ p: V(x, y, z), q: basisQ(V(0, 0, 1), V(0, -1, 0), V(1, 0, 0)) });
const axis = (q, i) => V(+(i === 0), +(i === 1), +(i === 2)).applyQuaternion(q);
const phiOf = q => { const x = axis(q, 0); return Math.atan2(x.y, x.x); };
function rotErr(from, to) {                             // world rotation vector that takes from to to
  const d = to.clone().multiply(from.clone().invert()); if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
  const s = Math.hypot(d.x, d.y, d.z); if (s < 1e-9) return V(0, 0, 0);
  return V(d.x, d.y, d.z).multiplyScalar(2 * Math.atan2(s, d.w) / s);
}
function solve(A, b) {                                  // small dense Gaussian elimination
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]]; const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / d; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / (r[i] || 1e-12));
}
function jointRates(q, v, w, damp = .03, pull = .6) {   // damped least squares, spare joint pulled to rest
  const A = fk(q), tcp = poseOf(A[6]).p, J = [];
  for (let i = 0; i < 7; i++) {
    const e = A[i].elements, z = V(e[8], e[9], e[10]), o = V(e[12], e[13], e[14]), l = z.clone().cross(tcp.clone().sub(o));
    J.push([l.x, l.y, l.z, z.x * .3, z.y * .3, z.z * .3]);
  }
  const t = [v.x, v.y, v.z, w.x * .3, w.y * .3, w.z * .3], JJ = [];
  for (let r = 0; r < 6; r++) { JJ.push([]); for (let c = 0; c < 6; c++) { let s = r === c ? damp * damp : 0; for (let i = 0; i < 7; i++) s += J[i][r] * J[i][c]; JJ[r].push(s); } }
  const z = q.map((a, i) => pull * ([0, REST_Q[1], 0, REST_Q[3], 0, REST_Q[5], a][i] - a) * [0, .3, 1, .3, 1, .3, 0][i]);
  const res = t.map((x, r) => x - J.reduce((s, j, i) => s + j[r] * z[i], 0)), y = solve(JJ, res);
  return q.map((_, i) => z[i] + J[i].reduce((s, j, r) => s + j * y[r], 0));
}
function ik(q0, pose, n = 160) {
  const q = [...q0];
  for (let k = 0; k < n; k++) {
    const c = poseOf(fk(q)[6]), v = pose.p.clone().sub(c.p), w = rotErr(c.q, pose.q);
    if (v.length() < 1e-5 && w.length() < 1e-4) break;
    const d = jointRates(q, v.clampLength(0, .08), w.clampLength(0, .35), .01, .15);
    for (let i = 0; i < 7; i++) q[i] = clamp(q[i] + clamp(d[i], -.3, .3), ...LIM[i]);
  }
  return q;
}

/* ---------- renderer and scene ---------- */
const canvas = $('view'), W = 256;
let renderer;
renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
const scene = new T.Scene(); scene.background = new T.Color('#0d1015');
const eye = new T.PerspectiveCamera(38, 1, .05, 12); eye.layers.enable(1); eye.up.set(0, 0, 1);
scene.add(new T.HemisphereLight('#ffffff', '#b9b4ae', 1.55));
const sun = new T.DirectionalLight('#ffffff', 2.1); sun.position.set(.1, -.75, 1.7); sun.target.position.set(.4, 0, 0);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .004; sun.shadow.radius = 4;
Object.assign(sun.shadow.camera, { left: -.95, right: .95, top: .95, bottom: -.95, near: .3, far: 3.4 });
scene.add(sun, sun.target);
const mat = (color, rough = .72, metal = 0) => new T.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
function add(geo, m, x = 0, y = 0, z = 0, parent = scene) { const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; parent.add(o); return o; }
const box = (x, y, z) => new T.BoxGeometry(x, y, z);

function planks(w, h, tone, rows) {                     // light wood, like the floor in the project's own scenes
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647, ph = h / rows;
  for (let r = 0; r < rows; r++) for (let x = -rnd() * 400; x < w;) {
    const L = 260 + rnd() * 340, k = rnd() * 9 - 4.5;
    g.fillStyle = `hsl(${tone[0]} ${tone[1]}% ${tone[2] + k}%)`; g.fillRect(x, r * ph, L, ph);
    for (let i = 0; i < 16; i++) { g.fillStyle = `hsla(${tone[0] - 5} ${tone[1]}% ${tone[2] - 18}% / ${.05 + rnd() * .08})`; g.fillRect(x + rnd() * L * .5, r * ph + rnd() * ph, L * (.2 + rnd() * .5), 1 + rnd() * 1.6); }
    g.fillStyle = `hsla(${tone[0] - 6} ${tone[1]}% ${tone[2] - 34}% / .5)`; g.fillRect(x, r * ph, 1.5, ph); g.fillRect(x, r * ph, L, 1.5); x += L;
  }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}
const wood = new T.MeshStandardMaterial({ map: planks(1024, 1024, [36, 40, 78], 12), roughness: .8 });
add(box(1.5, 1.5, .05), [mat('#c9a878'), mat('#c9a878'), mat('#c9a878'), mat('#c9a878'), wood, wood], .42, 0, -.025);
for (const [x, y] of [[-.25, -.65], [-.25, .65], [1.09, -.65], [1.09, .65]]) add(box(.07, .07, .72), mat('#4d6d74'), x, y, -.41);
const floor = add(new T.PlaneGeometry(9, 9), new T.MeshStandardMaterial({ map: planks(1024, 1024, [28, 14, 15], 14), roughness: .9 }), 0, 0, -.77); floor.castShadow = false;
const wallA = add(new T.PlaneGeometry(9, 5), mat('#1b2733', .95), 1.9, 0, 1.2); wallA.rotation.set(H, -H, 0); wallA.castShadow = false;
const wallB = add(new T.PlaneGeometry(9, 5), mat('#16212c', .95), 0, 1.9, 1.2); wallB.rotation.x = H; wallB.castShadow = false;

/* arm meshes */
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
function meshGeo({ o, s, v, i }, cosCrease = .78) {
  const q = new Uint16Array(bytes(v).buffer), f = new Uint16Array(bytes(i).buffer), n = f.length / 3, P = new Float32Array(f.length * 3), N = new Float32Array(f.length * 3), fn = [], at = {};
  for (let t = 0; t < n; t++) {
    const c = [0, 1, 2].map(k => { const a = f[t * 3 + k]; (at[a] ||= []).push(t); return V(o[0] + q[a * 3] * s, o[1] + q[a * 3 + 1] * s, o[2] + q[a * 3 + 2] * s); });
    c.forEach((p, k) => p.toArray(P, (t * 3 + k) * 3)); fn.push(c[1].sub(c[0]).cross(c[2].sub(c[0])));
  }
  const un = fn.map(a => a.clone().normalize());
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const m = V(0, 0, 0); for (const u of at[f[t * 3 + k]]) if (un[u].dot(un[t]) > cosCrease) m.add(fn[u]);
    m.normalize().toArray(N, (t * 3 + k) * 3);
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(N, 3)); return g;
}
const white = mat('#f2f2f0', .42), dark = mat('#34373a', .5, .3), steel = mat('#8b9094', .4, .6), black = mat('#1d1f21', .55);
const part = (k, m, parent) => add(meshGeo(XARM[k]), m, 0, 0, 0, parent);
part('base', white, scene);
const links = [1, 2, 3, 4, 5, 6, 7].map(i => { const g = new T.Group(); g.matrixAutoUpdate = false; scene.add(g); part('l' + i, i === 7 ? steel : white, g); return g; });
const hand = links[6]; part('cam', steel, hand); part('gbase', white, hand);
const pin = (y, z) => { const g = new T.Group(); g.position.set(0, y, z); hand.add(g); return g; };
const lok = pin(DRIVE[0], DRIVE[1]), rok = pin(-DRIVE[0], DRIVE[1]), lik = pin(INNER[0], INNER[1]), rik = pin(-INNER[0], INNER[1]), lf = pin(0, 0), rf = pin(0, 0);
part('lok', dark, lok); part('rok', dark, rok); part('lik', dark, lik); part('rik', dark, rik); part('lf', black, lf); part('rf', black, rf);
function poseArm(q, th) {
  fk(q).forEach((m, i) => { links[i].matrix.copy(m); links[i].matrixWorldNeedsUpdate = true; });
  lok.rotation.x = lik.rotation.x = th; rok.rotation.x = rik.rotation.x = -th;
  lf.position.set(0, fingerY(th), fingerZ(th)); rf.position.set(0, -fingerY(th), fingerZ(th));
}

/* things on the table */
const HUES = { red: 357, orange: 24, yellow: 47, green: 142, teal: 183, blue: 213, purple: 272, pink: 325 };
const tint = (h, s = 88, l = 47) => new T.Color(`hsl(${h}, ${s}%, ${l}%)`);
const PH = .035;                                        // piece height
const KIND = { square: { a: .019, n: 4, off: Math.PI / 4, step: H, sym: H }, hexagon: { a: .0185, n: 6, off: Math.PI / 6, step: Math.PI / 3, sym: Math.PI / 3 },
  triangle: { a: .0138, n: 3, off: Math.PI / 3, step: Math.PI / 3, sym: 2 * Math.PI / 3 }, circle: { a: .0195, n: 30, off: 0, step: 0, sym: 0 } };
function outline(kind, grow = 0) { const k = KIND[kind], R = (k.a + grow) / Math.cos(Math.PI / k.n); return Array.from({ length: k.n }, (_, i) => { const t = k.off + i * 2 * Math.PI / k.n; return new T.Vector2(R * Math.cos(t), R * Math.sin(t)); }); }
const things = {};
function piece(id, label, kind, hue, x, y, yaw, s, l) {
  const b = .0018, g = new T.ExtrudeGeometry(new T.Shape(outline(kind, -b)), { depth: PH - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 1 }); g.translate(0, 0, -PH / 2 + b);
  const m = add(g, mat(tint(HUES[hue], s, l), .66)); things[id] = { id, label, kind, hue, mesh: m, h: PH, home: [x, y, PH / 2, yaw], drag: true, dyn: true, iso: kind === 'circle' }; m.userData.id = id;
}
piece('hexagon', 'hexagon', 'hexagon', 'yellow', .35, .15, .3, 95, 50);
piece('triangle', 'triangle', 'triangle', 'green', .27, -.06, .5, 72, 36);
piece('square', 'red square', 'square', 'red', .46, .05, -.35, 82, 47);
piece('circle', 'blue circle', 'circle', 'blue', .34, .035, 0, 84, 46);

const SB = { w: .15, l: .192, o: .019, h: .056, t: .006, d: .0355, c: .0026 }, HOLES = { hexagon: [-1, 1], square: [1, 1], circle: [-1, -1], triangle: [1, -1] };
const sorter = new T.Group(); scene.add(sorter); sorter.userData.id = 'sorter';
const purple = mat(tint(HUES.purple, 55, 50), .7), purpleIn = mat('#2a2730', .95);
const lidShape = new T.Shape([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => new T.Vector2(x * SB.w / 2, y * SB.l / 2)));
for (const k in HOLES) lidShape.holes.push(new T.Path(outline(k, SB.c).map(p => new T.Vector2(p.x + HOLES[k][0] * SB.d, p.y + HOLES[k][1] * SB.d + SB.o)).reverse()));
const lidGeo = new T.ExtrudeGeometry(lidShape, { depth: SB.t, bevelEnabled: false }); add(lidGeo, purple, 0, 0, SB.h - SB.t, sorter);
const SWALLS = [[SB.w, SB.t, 0, 1], [SB.w, SB.t, 0, -1], [SB.t, SB.l, 1, 0], [SB.t, SB.l, -1, 0]].map(([x, y, sx, sy]) => [x, y, SB.h - SB.t, sx * (SB.w - SB.t) / 2, sy * (SB.l - SB.t) / 2, (SB.h - SB.t) / 2]);
for (const [x, y, z, a, b, c] of SWALLS) add(box(x, y, z), purple, a, b, c, sorter);
add(box(SB.w - .004, SB.l - .004, .004), purpleIn, 0, 0, .002, sorter);
things.sorter = { id: 'sorter', label: 'shape sorter', hue: 'purple', mesh: sorter, home: [.44, -.26, 0, .18], drag: true };

const strip = new T.Group(); scene.add(strip); strip.userData.id = 'strip';
add(box(.075, .21, .026), mat('#e9e7e4', .6), 0, 0, .013, strip); add(box(.062, .197, .002), mat('#c9c6c2', .7), 0, 0, .0265, strip);
for (const y of [-.062, 0, .062]) for (const d of [-.0065, .0065]) add(box(.0022, .0065, .001), black, d, y, .028, strip);
const led = add(new T.CylinderGeometry(.004, .004, .003, 14).rotateX(H), new T.MeshStandardMaterial({ color: '#31d158', emissive: '#1fbf49', emissiveIntensity: .9 }), 0, .096, .028, strip);
things.strip = { id: 'strip', label: 'power strip', mesh: strip, home: [.25, -.36, 0, -.25], drag: true };
const SOCK = V(0, .0, .0275), CH = [.034, .034, .046];
const chg = new T.Group(); scene.add(chg); chg.userData.id = 'charger';
add(box(CH[0], CH[1], CH[2]), mat(tint(HUES.orange, 96, 50), .62), 0, 0, 0, chg); add(box(.013, .0052, .001), black, 0, 0, CH[2] / 2 + .0003, chg);
for (const d of [-.0065, .0065]) add(box(.0016, .006, .014), steel, d, 0, -CH[2] / 2 - .007, chg);
things.charger = { id: 'charger', label: 'charger', hue: 'orange', kind: 'square', h: CH[2], mesh: chg, dyn: true, plugged: true, home: [0, 0, 0, 0] };

const CAB = { x: .64, y: .26, d: .26, w: .30, h: .25 }, SLIDE = .15, DZ = .175, DH = .105, DW = .262;
const cab = new T.Group(); cab.position.set(CAB.x, CAB.y, 0); scene.add(cab);
const grey = mat('#5d7278', .75), greyD = mat('#46585d', .8);
const CWALLS = [[CAB.d, CAB.w, .012, CAB.d / 2, 0, CAB.h - .006], [CAB.d, CAB.w, .012, CAB.d / 2, 0, .006], [CAB.d, .012, CAB.h, CAB.d / 2, CAB.w / 2 - .006, CAB.h / 2], [CAB.d, .012, CAB.h, CAB.d / 2, -CAB.w / 2 + .006, CAB.h / 2], [.012, CAB.w, CAB.h, CAB.d - .006, 0, CAB.h / 2], [CAB.d, CAB.w, .012, CAB.d / 2, 0, .116]];
for (const [x, y, z, a, b, c] of CWALLS) add(box(x, y, z), grey, a, b, c, cab);
add(box(.012, DW, .092), greyD, -.001, 0, .06, cab); add(box(.012, .1, .01), steel, -.012, 0, .075, cab);
const teal = mat(tint(HUES.teal, 62, 33), .7), tealIn = mat(tint(HUES.teal, 55, 40), .85);
const drawer = new T.Group(); scene.add(drawer);
const DWALLS = [[.012, DW, DH, 0, 0, 0], [.22, DW - .03, .006, .11, 0, -.040], [.22, .006, .07, .11, DW / 2 - .018, -.008], [.22, .006, .07, .11, -DW / 2 + .018, -.008], [.006, DW - .03, .07, .217, 0, -.008]];
DWALLS.forEach(([x, y, z, a, b, c], i) => add(box(x, y, z), i ? tealIn : teal, a, b, c, drawer));
add(box(.085, .10, .003), mat(tint(HUES.pink, 78, 60), .95), .068, 0, -.0355, drawer);   // felt pad, the cue for placing inside
const HND = [.012, .014, .066, -.040, 0, 0];
add(box(HND[0], HND[1], HND[2]), mat('#f4f1ea', .45), HND[3], 0, 0, drawer); for (const z of [-.024, .024]) add(box(.03, .009, .009), mat('#d8d4cc', .5), -.02, 0, z, drawer);
things.drawer = { id: 'drawer', label: 'drawer', hue: 'teal', mesh: drawer, slide: 0, iso: true };
const drawerPos = s => V(CAB.x - .004 - s, CAB.y, DZ);

/* markers from the project's teaser figure: green start, blue sub-goals, red star target */
const marks = new T.Group(); scene.add(marks);
const onlyMain = o => { o.traverse(c => { c.layers.set(1); c.castShadow = c.receiveShadow = false; }); return o; };
const starShape = new T.Shape(Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? .0085 : .02, a = H + i * Math.PI / 5; return new T.Vector2(r * Math.cos(a), r * Math.sin(a)); }));
const flat = c => new T.MeshBasicMaterial({ color: c, side: T.DoubleSide });
const MK = { start: () => new T.Mesh(new T.CircleGeometry(.013, 24), flat('#7be495')), sub: () => new T.Mesh(new T.CircleGeometry(.017, 3, H), flat('#f4be6c')), goal: () => new T.Mesh(new T.ShapeGeometry(starShape), flat('#ff6b5e')) };
function mark(kind, p) { const m = onlyMain(MK[kind]()); m.position.copy(p); m.userData.bill = true; marks.add(m); }
const trailGeo = new T.BufferGeometry(), trailPos = new Float32Array(900 * 3); trailGeo.setAttribute('position', new T.BufferAttribute(trailPos, 3)); let trailN = 0;
const trail = onlyMain(new T.Line(trailGeo, new T.LineBasicMaterial({ color: '#0b101b' }))); trail.frustumCulled = false; scene.add(trail);
const frus = onlyMain(new T.Group()); {
  const d = .085, r = d * Math.tan(40 * Math.PI / 180), c = [[-r, -r], [r, -r], [r, r], [-r, r]], p = [];
  c.forEach(([x, y], i) => { const n = c[(i + 1) % 4]; p.push(0, 0, 0, x, y, -d, x, y, -d, n[0], n[1], -d); });
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); frus.add(new T.LineSegments(g, new T.LineBasicMaterial({ color: '#f4be6c' })));
  frus.add(new T.Mesh(new T.PlaneGeometry(2 * r, 2 * r).translate(0, 0, -d), new T.MeshBasicMaterial({ color: '#f4be6c', transparent: true, opacity: .28, side: T.DoubleSide, depthWrite: false })));
  onlyMain(frus); frus.visible = false; scene.add(frus);
}
const clearMarks = () => { marks.clear(); trailN = 0; trailGeo.setDrawRange(0, 0); frus.visible = false; };

/* ---------- wrist camera ---------- */
const wcam = new T.PerspectiveCamera(80, 1, .02, 5), FPX = W / 2 / Math.tan(40 * Math.PI / 180);
wcam.matrixAutoUpdate = false;
const CAMQ = basisQ(V(0, 1, 0), V(1, 0, 0), V(0, 0, -1));   // three.js camera axes in the flange frame
const camFromTcp = t => ({ p: t.p.clone().add(V(CAMX, 0, CAMZ - TCP).applyQuaternion(t.q)), q: t.q.clone().multiply(CAMQ) });
const raw = new Uint8Array(W * W * 4);
function shoot(tcp) {                                    // renders the wrist view and reads the pixels back
  const c = camFromTcp(tcp); wcam.matrix.compose(c.p, c.q, V(1, 1, 1)); wcam.matrixWorldNeedsUpdate = true;
  renderer.setViewport(0, 0, W, W); renderer.setScissor(0, 0, W, W); renderer.setScissorTest(true);
  renderer.shadowMap.needsUpdate = true; renderer.render(scene, wcam);
  const gl = renderer.getContext(); gl.readPixels(0, 0, W, W, gl.RGBA, gl.UNSIGNED_BYTE, raw); renderer.setScissorTest(false);
  const im = new ImageData(W, W); for (let y = 0; y < W; y++) im.data.set(raw.subarray((W - 1 - y) * W * 4, (W - y) * W * 4), y * W * 4);
  for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255; return im;
}
function mse(a, b) { let s = 0; for (let i = 0; i < a.data.length; i += 4) for (let k = 0; k < 3; k++) { const d = a.data[i + k] - b.data[i + k]; s += d * d; } return s / (W * W); }   // mse_() in the repo

/* target region in an image: colour mask, main blob, then centroid, area and a radial outline */
const NB = 120, maskBuf = new Uint8Array(W * W), stack = new Int32Array(W * W);
function features(im, hue) {
  const d = im.data, want = HUES[hue];
  for (let i = 0, j = 0; i < W * W; i++, j += 4) {
    const r = d[j], g = d[j + 1], b = d[j + 2], mx = Math.max(r, g, b), c = mx - Math.min(r, g, b); maskBuf[i] = 0;
    if (mx < 34 || c < mx * .47) continue;
    const h = 60 * (mx === r ? (g - b) / c : mx === g ? 2 + (b - r) / c : 4 + (r - g) / c), e = Math.abs((h - want + 540) % 360 - 180);
    if (e < 14) maskBuf[i] = 1;
  }
  const blobs = [];
  for (let s = 0; s < W * W; s++) if (maskBuf[s] === 1) {
    let n = 1; const px = []; stack[0] = s; maskBuf[s] = 2;
    while (n) { const p = stack[--n], x = p % W; px.push(p); for (const [q, ok] of [[p - 1, x > 0], [p + 1, x < W - 1], [p - W, p >= W], [p + W, p < W * W - W]]) if (ok && maskBuf[q] === 1) { maskBuf[q] = 2; stack[n++] = q; } }
    if (px.length > 14) blobs.push(px);
  }
  if (!blobs.length) return null;
  const big = Math.max(...blobs.map(b => b.length)), px = blobs.filter(b => b.length > big * .22).flat();
  let sx = 0, sy = 0; for (const p of px) { sx += p % W; sy += (p / W) | 0; }
  const m = new Float32Array(W * W); for (const p of px) m[p] = 1;
  const n = px.length, cx = sx / n + .5, cy = sy / n + .5, rad = new Float32Array(NB);
  for (const p of px) { const x = p % W + .5 - cx, y = ((p / W) | 0) + .5 - cy, k = Math.floor((Math.atan2(y, x) / (2 * Math.PI) + 1) * NB) % NB; rad[k] = Math.max(rad[k], Math.hypot(x, y)); }
  for (let k = 0; k < NB; k++) if (!rad[k]) rad[k] = rad[(k + NB - 1) % NB] || rad[(k + 1) % NB];
  const sm = rad.map((_, k) => (rad[(k + NB - 1) % NB] + 2 * rad[k] + rad[(k + 1) % NB]) / 4), mean = sm.reduce((a, b) => a + b) / NB;
  let edge = 0; for (const p of px) { const x = p % W, y = (p / W) | 0; if (x < 1 || y < 1 || x > W - 2 || y > W - 2) edge++; }
  return { m, cx, cy, n, cut: edge > 5, rad: sm, sig: sm.map(r => r / mean - 1) };
}
function twistBetween(a, b) {                            // rotation in the image that best lines up two outlines
  const c = k => { let s = 0; for (let i = 0; i < NB; i++) s += a.sig[i] * b.sig[(i + k + NB) % NB]; return s; };
  let best = 0, bv = -1e9; for (let k = -14; k <= 14; k++) { const v = c(k) * (1 - Math.abs(k) * .002); if (v > bv) { bv = v; best = k; } }
  const l = c(best - 1), m = c(best), r = c(best + 1), den = l - 2 * m + r; return (best + (den < -1e-9 ? clamp(.5 * (l - r) / den, -.5, .5) : 0)) * 2 * Math.PI / NB;
}
/* Line the two target regions up with one similarity transform. Gauss-Newton on blurred masks,
   leaving out pixels covered by the gripper or by the held piece, which move with the camera. */
function blur(m, r) {
  let a = m; const k = 1 / (2 * r + 1);
  for (let pass = 0; pass < 2; pass++) for (const [st, ln] of [[1, W], [W, 1]]) {
    const o = new Float32Array(W * W);
    for (let l = 0; l < W; l++) { const at = i => l * ln + clamp(i, 0, W - 1) * st; let t = 0; for (let i = -r; i <= r; i++) t += a[at(i)]; for (let i = 0; i < W; i++) { o[l * ln + i * st] = t * k; t += a[at(i + r + 1)] - a[at(i - r)]; } } a = o;
  } return a;
}
function coverMask(im, heldHue) {
  const d = im.data, m = new Float32Array(W * W), want = heldHue ? HUES[heldHue] : null;
  for (let i = 0, j = 0; i < W * W; i++, j += 4) {
    const r = d[j], g = d[j + 1], b = d[j + 2], mx = Math.max(r, g, b), c = mx - Math.min(r, g, b); if (i > 212 * W || mx < 50 && c < 16) { m[i] = 1; continue; }
    if (want !== null && c > mx * .4) { const h = 60 * (mx === r ? (g - b) / c : mx === g ? 2 + (b - r) / c : 4 + (r - g) / c); if (Math.abs((h - want + 540) % 360 - 180) < 15) m[i] = 1; }
  } return blur(m, 2);
}
const near = (m, x, y) => m[Math.min(W - 1, y | 0) * W + Math.min(W - 1, x | 0)];
/* Rotation from the layout of the other coloured things. A lone hexagon or square looks the same
   after a part turn, so the scene around it settles which way the camera has twisted. */
function layout(im, cover, skip) {
  const d = im.data, c = {}, names = Object.keys(HUES).filter(k => !skip.includes(k)); for (const k of names) c[k] = [0, 0, 0, 0];
  for (let i = 0, j = 0; i < W * W; i += 1, j += 4) {
    const r = d[j], g = d[j + 1], b = d[j + 2], mx = Math.max(r, g, b), a = mx - Math.min(r, g, b); if (mx < 34 || a < mx * .47) continue;
    const h = 60 * (mx === r ? (g - b) / a : mx === g ? 2 + (b - r) / a : 4 + (r - g) / a), x = i % W, y = (i / W) | 0;
    for (const k of names) if (Math.abs((h - HUES[k] + 540) % 360 - 180) < 11) { const o = c[k]; o[0]++; o[1] += x; o[2] += y; if (x < 1 || y < 1 || x > W - 2 || y > W - 2 || cover[i] > .02) o[3]++; break; }
  }
  const out = {}; for (const k of names) if (c[k][0] > 30 && c[k][3] < 3) out[k] = [c[k][1] / c[k][0], c[k][2] / c[k][0]]; return out;
}
function layoutTurn(a, b) {                              // angle that takes layout a (goal) to layout b (current)
  const k = Object.keys(a).filter(n => b[n]); if (k.length < 2) return null; const m = o => [0, 1].map(i => k.reduce((s, n) => s + o[n][i], 0) / k.length), p = m(a), q = m(b); let c = 0, s = 0, w = 0;
  for (const n of k) { const x = a[n][0] - p[0], y = a[n][1] - p[1], u = b[n][0] - q[0], v = b[n][1] - q[1]; c += x * u + y * v; s += x * v - y * u; w += x * x + y * y; } return w < 300 ? null : Math.atan2(s, c);
}
function register(cur, goal, cover, useTwist, last, prior) {
  const P = goal.pts ||= (() => { const wide = blur(goal.m, 5), a = []; for (let i = 0; i < W * W; i++) if (wide[i] > .02) a.push(i); const k = Math.max(1, Math.floor(a.length / 1500)); return a.filter((_, i) => i % k === 0).map(i => [i % W + .5, ((i / W) | 0) + .5]); })();
  goal.lv ||= [blur(goal.m, 5), blur(goal.m, 1)]; const lv = [blur(cur.m, 5), blur(cur.m, 1)];
  const tap = (m, x, y) => { x -= .5; y -= .5; const i = x | 0, j = y | 0, u = x - i, v = y - j, q = j * W + i; return (m[q] * (1 - u) + m[q + 1] * u) * (1 - v) + (m[q + W] * (1 - u) + m[q + W + 1] * u) * v; };
  const pass = (t, k, need) => {                        // cost, and normal equations when asked
    const A = need && Array.from({ length: 4 }, () => [0, 0, 0, 0]), b = [0, 0, 0, 0]; let c = 0, n = 0; const mc = lv[k], mg = goal.lv[k];
    for (const [gx, gy] of P) {
      const px = gx - goal.cx, py = gy - goal.cy, x = t[0] * px - t[1] * py + t[2], y = t[1] * px + t[0] * py + t[3]; if (x < 3 || y < 3 || x > W - 3 || y > W - 3 || near(cover, x, y) > .02 || near(cover, gx, gy) > .02) continue;
      const e = tap(mc, x, y) - tap(mg, gx, gy); n++; c += Math.min(e * e, .36); if (!need || Math.abs(e) > .85) continue;
      const ux = (tap(mc, x + 1, y) - tap(mc, x - 1, y)) / 2, uy = (tap(mc, x, y + 1) - tap(mc, x, y - 1)) / 2, J = [ux * px + uy * py, uy * px - ux * py, ux, uy];
      for (let i = 0; i < 4; i++) { b[i] -= J[i] * e; for (let j = 0; j < 4; j++) A[i][j] += J[i] * J[j]; }
    } return { c: n > Math.max(40, P.length * .22) ? c / n + .012 * Math.abs(Math.atan2(t[1], t[0])) : 9, A, b, n };
  };
  let s = Math.sqrt(cur.n / goal.n); if (cur.cut && !goal.cut) s = Math.max(s, 1.04);
  const free = prior === null || prior === undefined, at = (th, k = s) => [k * Math.cos(th), k * Math.sin(th), cur.cx, cur.cy], tries = !useTwist || free ? [at(useTwist ? -twistBetween(cur, goal) : 0), at(0), [1, 0, goal.cx, goal.cy]] : [at(prior)];
  if (useTwist && free) for (let a = -.7; a <= .71; a += .175) tries.push(at(a)); if (last && (free || !useTwist)) tries.push(last);
  let best = null; for (const t of tries) { const c = pass(t, 0).c; if (!best || c < best.c) best = { t, c }; }
  let t = [...best.t], c = best.c; const start = [...t];
  for (const k of [0, 0, 0, 0, 0, 0, 1, 1, 1, 1]) {
    const q = pass(t, k, true); if (!q.n || q.c > 8) break; for (let i = 0; i < 4; i++) q.A[i][i] = q.A[i][i] * 1.02 + 1e-4; if (useTwist && !free) { const z = Math.hypot(t[0], t[1]); q.A[1][1] += 60; q.b[1] += 60 * (z * Math.sin(prior) - t[1]); } const d = solve(q.A, q.b); if (!useTwist) d[1] = 0;
    const l = Math.max(Math.hypot(d[2], d[3]) / 8, Math.hypot(d[0], d[1]) / .15, 1); t = t.map((v, i) => v + d[i] / l);
  }
  const k = Math.hypot(t[0], t[1]); if (!(k > .3 && k < 3.2) || pass(t, 0).c > c * 1.15) t = start; return t;
}
/* flow from the current view to the goal view on the target, then v = argmin || L(Z) v - flow ||^2 */
function servoLaw(cur, goal, Z, useTwist, cover, last, prior) {
  const t = register(cur, goal, cover, useTwist, last, prior), q = t[0] * t[0] + t[1] * t[1], flow = [];
  for (let k = 0; k < NB; k += 5) for (const f of [1, .5]) {
    const a = (k + .5) * 2 * Math.PI / NB, u = cur.cx + cur.rad[k] * f * Math.cos(a), v = cur.cy + cur.rad[k] * f * Math.sin(a), x = u - t[2], y = v - t[3];
    flow.push([u, v, goal.cx + (t[0] * x + t[1] * y) / q - u, goal.cy + (t[0] * y - t[1] * x) / q - v]);
  }
  const A = Array.from({ length: 4 }, () => [0, 0, 0, 0]), b = [0, 0, 0, 0]; let err = 0;
  for (const [u, v, du, dv] of flow) {
    const x = (u - W / 2) / FPX, y = (v - W / 2) / FPX, R = [[-1 / Z, 0, x / Z, y], [0, -1 / Z, y / Z, -x]], F = [du / FPX, dv / FPX]; err += Math.hypot(du, dv);
    for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) { b[i] += R[r][i] * F[r]; for (let j = 0; j < 4; j++) A[i][j] += R[r][i] * R[r][j]; }
  }
  for (let i = 0; i < 4; i++) A[i][i] += 1e-5; if (!useTwist) A[3][3] += 1e6;
  return { v: solve(A, b), flow, err: err / flow.length, t, turn: useTwist ? Math.abs(Math.atan2(t[1], t[0])) : 0, zoom: Math.abs(Math.log(q) / 2) };
}

/* ---------- live state ---------- */
const S = { q: [...REST_Q], th: .05, grip: 'open', thTo: .05, held: null, joint: null, v: V(0, 0, 0), w: V(0, 0, 0), cmdV: V(0, 0, 0), cmdW: V(0, 0, 0), mode: 'hold', goal: null, vmax: .3, t: 0, bias: 0, plan: null, drag: null, drive: false, wrist: null, wristAt: -1, err: [] };
S.q = ik(S.q, downPose(.40, 0, .36, 0), 400); const HOME_Q = [...S.q];
const tcpNow = () => poseOf(fk(S.q)[6]);

/* ---------- physics (Rapier) ---------- */
let world, palm, padL, padR;
const quat = q => ({ x: q.x, y: q.y, z: q.z, w: q.w }), yawQ = a => new T.Quaternion().setFromAxisAngle(V(0, 0, 1), a);
function buildWorld() {
  if (world) world.free(); world = new R.World({ x: 0, y: 0, z: -9.81 }); world.timestep = 1 / 120; world.integrationParameters.numSolverIterations = 10; world.integrationParameters.allowedLinearError = .0002;
  const fix = world.createRigidBody(R.RigidBodyDesc.fixed()), cub = (b, x, y, z, a, bb, c, fr = .8) => world.createCollider(R.ColliderDesc.cuboid(x / 2, y / 2, z / 2).setTranslation(a, bb, c).setFriction(fr), b);
  cub(fix, 1.5, 1.5, .1, .42, 0, -.05); cub(fix, .13, .13, .3, 0, 0, .15);
  for (const [x, y, z, a, b, c] of CWALLS) cub(fix, x, y, z, CAB.x + a, CAB.y + b, c); cub(fix, .012, DW, .092, CAB.x - .001, CAB.y, .06);
  const kin = () => world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
  for (const id of ['hexagon', 'triangle', 'square', 'circle']) {
    const t = things[id], b = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...t.home.slice(0, 3)).setRotation(quat(yawQ(t.home[3]))).setCcdEnabled(true).setAngularDamping(1.2).setLinearDamping(.15));
    const pts = outline(t.kind).flatMap(p => [p.x, p.y, -PH / 2, p.x, p.y, PH / 2]); t.col = world.createCollider((t.kind === 'circle' ? R.ColliderDesc.cylinder(PH / 2, KIND.circle.a).setRotation(quat(new T.Quaternion().setFromAxisAngle(V(1, 0, 0), H))) : R.ColliderDesc.convexHull(new Float32Array(pts))).setDensity(600).setFriction(.75).setRestitution(.02), b); t.body = b;
  }
  let t = things.sorter; t.body = kin(); t.pos = V(...t.home.slice(0, 3)); t.yaw = t.home[3];
  for (const w of SWALLS) cub(t.body, ...w); cub(t.body, SB.w, SB.l, .004, 0, 0, .002);
  const lp = lidGeo.attributes.position, lv = new Float32Array(lp.count * 3); for (let i = 0; i < lp.count; i++) lv.set([lp.getX(i), lp.getY(i), lp.getZ(i) + SB.h - SB.t], i * 3);
  world.createCollider(R.ColliderDesc.trimesh(lv, Uint32Array.from({ length: lp.count }, (_, i) => i)).setFriction(.25), t.body);
  t = things.strip; t.body = kin(); t.pos = V(...t.home.slice(0, 3)); t.yaw = t.home[3]; cub(t.body, .075, .21, .027, 0, 0, .0135);
  t = things.charger; t.body = kin(); t.plugged = true; t.col = cub(t.body, ...CH, 0, 0, 0); cub(t.body, .017, .006, .014, 0, 0, -CH[2] / 2 - .007); led.material.color.set('#31d158'); led.material.emissiveIntensity = .9;
  t = things.drawer; t.body = kin(); t.slide = 0; for (const w of DWALLS) cub(t.body, ...w); t.col = cub(t.body, ...HND);
  palm = kin(); cub(palm, .075, .1, .1, 0, 0, .053);
  const pad = s => { const b = kin(), c = cub(b, .03, .012, .062, 0, -s * .02, .029, 1); return { b, c }; }; padL = pad(1); padR = pad(-1);
  S.held = S.joint = null; moveKinematics(true);
}
const place3 = (b, p, q, now) => { if (now) { b.setTranslation(p, true); b.setRotation(quat(q), true); } else { b.setNextKinematicTranslation(p); b.setNextKinematicRotation(quat(q)); } };
const plugPose = () => { const s = things.strip, q = yawQ(s.yaw); return { p: s.pos.clone().add(SOCK.clone().add(V(0, 0, CH[2] / 2)).applyQuaternion(q)), q }; };
function moveKinematics(now) {
  const f = poseOf(fk(S.q)[6], 0), at = (y, z) => f.p.clone().add(V(0, y, z).applyQuaternion(f.q));
  place3(palm, f.p, f.q, now); place3(padL.b, at(fingerY(S.th), fingerZ(S.th)), f.q, now); place3(padR.b, at(-fingerY(S.th), fingerZ(S.th)), f.q, now);
  for (const id of ['sorter', 'strip']) place3(things[id].body, things[id].pos, yawQ(things[id].yaw), now);
  if (things.charger.plugged) { const c = plugPose(); place3(things.charger.body, c.p, c.q, now); }
  const d = things.drawer; if (S.held === d) d.slide = clamp(CAB.x - .004 - (tcpNow().p.x - S.heldDx), 0, SLIDE); place3(d.body, drawerPos(d.slide), new T.Quaternion(), now);
}
const where = t => { const p = t.body.translation(), r = t.body.rotation(); return { p: V(p.x, p.y, p.z), q: new T.Quaternion(r.x, r.y, r.z, r.w) }; };
const yawOf = q => { const x = V(1, 0, 0).applyQuaternion(q); return Math.atan2(x.y, x.x); };
const tipped = t => Math.abs(V(0, 0, 1).applyQuaternion(where(t).q).z) < .97;

function gripStep(h) {                                   // fingers move on their linkage until both pads touch the same thing
  if (S.grip === 'closing') {
    const gap = c => { const l = padL.c.contactCollider(c, .004), r = padR.c.contactCollider(c, .004); return [l ? l.distance : 1, r ? r.distance : 1]; };
    for (const id in things) {
      const t = things[id]; if (!t.col) continue; const [a, b] = gap(t.col), solid = id === 'drawer' || t.plugged;
      if (a < .0007 && b < .0007 || solid && Math.min(a, b) < .0002 && Math.max(a, b) < .0035) { grab(t); return; }
      if (solid && Math.min(a, b) < -.0025) { S.grip = 'stuck'; return; }
    }
    S.th = Math.min(TMAX, S.th + 1.25 * h); if (S.th >= TMAX) S.grip = 'empty';
  } else if (S.grip === 'opening') { const d = S.thTo - S.th; S.th += clamp(d, -1.7 * h, 1.7 * h); if (Math.abs(d) < 1e-4) S.grip = 'open'; }
}
function grab(t) {
  S.grip = 'holding'; S.held = t; if (t.id === 'drawer') { S.heldDx = tcpNow().p.x - (CAB.x - .004 - t.slide); return; }
  if (t.plugged) { t.plugged = false; t.body.setBodyType(R.RigidBodyType.Dynamic, true); led.material.color.set('#8a8783'); led.material.emissiveIntensity = 0; }
  const f = poseOf(fk(S.q)[6], 0), o = where(t), iq = f.q.clone().invert(), a = o.p.clone().sub(f.p).applyQuaternion(iq), r = iq.clone().multiply(o.q);
  S.joint = world.createImpulseJoint(R.JointData.fixed(a, quat(r), { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }), palm, t.body, true); S.joint.setContactsEnabled(false);
  t.rel = { a, r }; t.body.setGravityScale(0, true);
}
function release(gap = .085) {
  if (S.joint) { world.removeImpulseJoint(S.joint, true); S.joint = null; S.held.body.setGravityScale(1, true); S.held.body.setLinvel({ x: 0, y: 0, z: 0 }, true); S.held.body.setAngvel({ x: 0, y: 0, z: 0 }, true); }
  S.held = null; S.thTo = Math.min(S.th, thetaFor(gap)); S.grip = 'opening';
}
const close = () => { if (!S.held) S.grip = 'closing'; };

function control(h) {
  const c = tcpNow(); let v = S.cmdV, w = S.cmdW;
  if (S.mode === 'joint') { const g = S.goal; g.t = Math.min(1, g.t + h / g.T); const s = g.t ** 3 * (10 - 15 * g.t + 6 * g.t * g.t); S.q = g.a.map((a, i) => a + (g.b[i] - a) * s); S.v.set(0, 0, 0); S.w.set(0, 0, 0); return; }
  if (S.mode === 'pose') { v = S.goal.p.clone().sub(c.p).multiplyScalar(7); v.clampLength(0, S.vmax); w = rotErr(c.q, S.goal.q).multiplyScalar(6).clampLength(0, 1.8); }
  if (S.mode === 'hold') { v = V(0, 0, 0); w = V(0, 0, 0); }
  const dv = v.clone().sub(S.v).clampLength(0, 2.2 * h), dw = w.clone().sub(S.w).clampLength(0, 14 * h); S.v.add(dv); S.w.add(dw);
  if (S.v.lengthSq() < 1e-12 && S.w.lengthSq() < 1e-12) return;
  const d = jointRates(S.q, S.v, S.w); for (let i = 0; i < 7; i++) S.q[i] = clamp(S.q[i] + clamp(d[i], -3, 3) * h, ...LIM[i]);
}
function dragStep() {
  const d = S.drag; if (!d) return; const t = things[d.id];
  if (t.dyn) {
    if (S.held === t) { S.drag = null; return; }
    const o = where(t), v = V(d.x, d.y, t.h / 2 + .045).sub(o.p).multiplyScalar(14).clampLength(0, 1.6); t.body.setLinvel(v, true);
    const up = V(0, 0, 1).applyQuaternion(o.q), s = up.z < 0 ? -1 : 1, fixUp = up.multiplyScalar(s).cross(V(0, 0, 1)).multiplyScalar(12); t.body.setAngvel(fixUp, true);
  } else { t.pos.x += clamp(d.x - t.pos.x, -.006, .006); t.pos.y += clamp(d.y - t.pos.y, -.006, .006); }
}
function step(h) { S.t += h; control(h); gripStep(h); dragStep(); moveKinematics(); world.step(); }
function sync() {
  poseArm(S.q, S.th);
  for (const id in things) { const t = things[id], o = where(t); t.mesh.position.copy(o.p); t.mesh.quaternion.copy(o.q); }
}

/* ---------- where each skill needs the camera to end up ---------- */
const top = (x, r = .07) => clamp(x, -r, r);
function graspPose(t, lift, keep = {}) {                            // tool above a piece, fingers across two opposite sides
  const o = where(t), psi = yawOf(o.q), phi0 = phiOf(tcpNow().q), k = KIND[t.kind]; let best = null;
  const others = Object.values(things).filter(u => u !== t && (u.dyn || u.id === 'sorter')).map(u => [where(u).p, u.id === 'sorter' ? .1 : .02]);
  const n = k.step ? Math.round(2 * Math.PI / k.step) : 12;
  for (let i = 0; i < n; i++) {
    if (keep.i !== undefined && (k.step ? i !== keep.i : i)) continue;   // stay with the grasp chosen first
    const a = k.step ? psi + i * k.step : keep.a ?? phi0 - H + i * Math.PI / 6, dir = V(Math.cos(a), Math.sin(a), 0), phi = phi0 + wrap(a + H - phi0); if (Math.abs(phi) > 1.75) continue;
    const c = o.p.clone(); if (t.kind === 'triangle') c.addScaledVector(dir, (i % 2 ? 1 : -1) * k.a / 2);
    let cost = Math.abs(phi - phi0) + .25 * Math.abs(phi);
    for (const s of [-1, 1]) for (const [p, r] of others) { const f = c.clone().addScaledVector(dir, s * .052); if (Math.hypot(p.x - f.x, p.y - f.y) < r + .018 && p.z > o.p.z - .03) cost += 3; }
    if (!best || cost < best.cost) best = { cost, c, phi, i, a };
  }
  if (!best) return graspPose(t, lift); keep.i = best.i; keep.a = best.a;
  return downPose(best.c.x, best.c.y, o.p.z - t.h / 2 + .010 + lift, best.phi);
}
function spotFor(t, on) {                                // where a held piece should be put down: position, yaw, symmetry
  if (on.id === 'sorter') { const h = HOLES[t.kind], q = yawQ(on.yaw); return { p: on.pos.clone().add(V(h[0] * SB.d, h[1] * SB.d + SB.o, SB.h).applyQuaternion(q)), yaw: on.yaw, sym: KIND[t.kind].sym, dip: -.004 }; }
  if (on.id === 'drawer') return { p: V(CAB.x - .004 - on.slide + .068, CAB.y, DZ - .034), yaw: null, dip: .03 };
  if (on.p) return { p: on.p.clone(), yaw: null, dip: .002 };
  const o = where(on); return { p: V(o.p.x, o.p.y, o.p.z + on.h / 2), yaw: null, dip: .0015 };
}
function placePose(t, on, lift) {
  const c = tcpNow(), o = where(t), s = spotFor(t, on), bottom = t.h / 2 + (t.id === 'charger' ? .014 : 0); let dy = 0;
  if (s.yaw !== null && s.sym) { dy = s.yaw - yawOf(o.q); dy -= Math.round(dy / s.sym) * s.sym; const alt = dy - Math.sign(dy) * s.sym, ph = phiOf(c.q); if (Math.abs(ph + dy) > 1.75 && Math.abs(ph + alt) < Math.abs(ph + dy)) dy = alt; }
  const r = c.p.clone().sub(o.p).applyQuaternion(yawQ(dy)), drop = lift === null ? s.dip : lift;
  return downPose(s.p.x + r.x, s.p.y + r.y, s.p.z + drop + bottom + (c.p.z - o.p.z), phiOf(c.q) + dy);
}
const handlePose = back => { const d = drawerPos(things.drawer.slide); return frontPose(d.x + HND[3] + .004 - back, d.y, d.z); };
const biased = p => { if (S.bias) { const b = V(.78, .62, 0).multiplyScalar(S.bias); p.p.add(axis(p.q, 2).z < -.5 ? b : V(0, b.x, b.y)); } return p; };

/* ---------- page readouts ---------- */
const now2 = $('now').getContext('2d'), goal2 = $('goal').getContext('2d'), plot = $('plot'), plot2 = plot.getContext('2d');
const say = s => { $('say').textContent = s; }, stage = k => { for (const n of ['imagine', 'servo', 'skill']) $('s-' + n).toggleAttribute('data-on', n === k); };
function drawNow(flow) {
  now2.putImageData(S.wrist, 0, 0); if (!flow) return; const span = Math.max(...flow.map(f => f[0])) - Math.min(...flow.map(f => f[0])); flow = flow.filter((_, i) => span > 60 ? i % 2 === 0 : i % 12 === 1); now2.lineCap = 'round';
  for (const [st, lw] of [['#0b101bcc', 4], ['#ff6b5e', 2]]) { now2.strokeStyle = st; now2.lineWidth = lw; now2.beginPath(); for (const [x, y, u, v] of flow) { const l = Math.hypot(u, v); if (l < 1.2) continue; now2.moveTo(x, y); now2.lineTo(x + u, y + v); const a = Math.atan2(v, u), h = Math.min(6, l * .4); for (const d of [2.6, -2.6]) { now2.moveTo(x + u, y + v); now2.lineTo(x + u + h * Math.cos(a + d), y + v + h * Math.sin(a + d)); } } now2.stroke(); }
}
function drawPlot() {
  const w = plot.clientWidth * 2, h = plot.clientHeight * 2; if (!w) return; if (plot.width !== w) { plot.width = w; plot.height = h; } plot2.clearRect(0, 0, w, h);
  const E = S.err; if (E.length < 2) return; const t0 = E[0].t, t1 = Math.max(E.at(-1).t, t0 + 4), m = Math.max(20, ...E.map(e => e.e || 0)), X = t => (t - t0) / (t1 - t0) * (w - 8) + 4, Y = e => h - 6 - Math.sqrt(e / m) * (h - 16);
  plot2.fillStyle = '#ffffff26'; for (const e of E) if (e.g) plot2.fillRect(X(e.t), 0, 2, h);
  plot2.strokeStyle = '#f4be6c'; plot2.lineWidth = 4; plot2.lineJoin = 'round'; plot2.beginPath(); let up = true; for (const e of E) { if (e.g) { up = true; continue; } up ? plot2.moveTo(X(e.t), Y(e.e)) : plot2.lineTo(X(e.t), Y(e.e)); up = false; } plot2.stroke();
}
const takeWrist = () => { S.wrist = shoot(tcpNow()); S.wristAt = S.t; return S.wrist; };

/* ---------- the loop: imagine, servo, skill (generators advance once per frame) ---------- */
const wait = function* (s) { const t = S.t; while (S.t - t < s) yield; };
const until = function* (f, s) { const t = S.t; while (!f() && S.t - t < s) yield; return f(); };
function* moveTo(p, vmax = .28) { S.mode = 'pose'; S.goal = p; S.vmax = vmax; yield* until(() => { const c = tcpNow(); return c.p.distanceTo(p.p) < .0009 && rotErr(c.q, p.q).length() < .006; }, 7); S.mode = 'hold'; }
function* jointTo(q, T0) { const b = q.map((x, i) => i === 6 || i === 4 ? S.q[i] + wrap(x - S.q[i]) : x), d = Math.max(...b.map((x, i) => Math.abs(x - S.q[i]))); if (d < .01) return; S.mode = 'joint'; S.goal = { a: [...S.q], b, t: 0, T: T0 || clamp(d * 1.15, .5, 2.6) }; yield* until(() => S.goal.t >= 1, 6); S.mode = 'hold'; }
function* gripTo(shut) { if (shut) { close(); yield* until(() => S.grip !== 'closing', 3); yield* wait(.12); return !!S.held; } release(); yield* until(() => S.grip === 'open', 3); }

/* Built-in goal imagination. It stands in for the diffusion model: the next view along the way to
   the skill's start pose is rendered, then revealed through the Stable Diffusion noise schedule. */
const AB = (() => { const n = 1000, a = []; let c = 1; for (let i = 0; i < n; i++) { const b = (Math.sqrt(.00085) + i / (n - 1) * (Math.sqrt(.012) - Math.sqrt(.00085))) ** 2; c *= 1 - b; a.push(c); } return a; })();
const NZ = (() => { const c = document.createElement('canvas'); c.width = c.height = W; const s = document.createElement('canvas'); s.width = s.height = 64; const g = s.getContext('2d'), im = g.createImageData(64, 64); let k = 3; const u = () => (k = k * 48271 % 2147483647) / 2147483647;
  for (let i = 0; i < im.data.length; i++) im.data[i] = i % 4 === 3 ? 255 : 128 + 58 * Math.sqrt(-2 * Math.log(u() + 1e-9)) * Math.cos(6.2832 * u()); g.putImageData(im, 0, 0); const x = c.getContext('2d'); x.drawImage(s, 0, 0, W, W); return x.getImageData(0, 0, W, W); })();
function* reveal(im, secs) {
  const o = new ImageData(W, W), t0 = S.t; o.data.fill(255);
  for (;;) {
    const f = clamp((S.t - t0) / secs, 0, 1), stepN = Math.round(f * 100), ab = f >= 1 ? 1 : AB[Math.floor((1 - f) * 999)], a = Math.sqrt(ab), b = Math.sqrt(1 - ab);
    for (let i = 0; i < o.data.length; i += 4) for (let k = 0; k < 3; k++) o.data[i + k] = 128 + a * (im.data[i + k] - 128) + b * (NZ.data[i + k] - 128);
    goal2.putImageData(o, 0, 0); $('goalnote').textContent = f < 1 ? `denoising ${stepN}/100` : 'rendered stand-in'; if (f >= 1) return; yield;
  }
}
function renderGoal(pose) {                              // what the wrist camera would see from that pose
  const q = ik(S.q, pose), t = S.held, m = t && t.body && t.id !== 'drawer' ? t.mesh : null; poseArm(q, S.held ? S.th : S.thTo < .3 ? S.thTo : S.th);
  if (m) { const f = poseOf(fk(q)[6], 0); m.position.copy(f.p.clone().add(t.rel.a.clone().applyQuaternion(f.q))); m.quaternion.copy(f.q.clone().multiply(t.rel.r)); }
  scene.updateMatrixWorld(true); const im = shoot(pose); sync(); scene.updateMatrixWorld(true); return im;
}
function towards(from, to) {                             // next sub-goal, at most one step closer
  const d = to.p.clone().sub(from.p), l = d.length(), r = rotErr(from.q, to.q).length(), f = Math.min(1, .15 / Math.max(l, 1e-6)), g = Math.min(1, .5 / Math.max(r, 1e-6)); if (f > .8 && r < .2) return { pose: to, last: true };
  if (r >= .2 && d.z < 0) d.z = 0;                      // twist first, up high, while the whole table is in view
  return { pose: { p: from.p.clone().addScaledVector(d, f), q: from.q.clone().slerp(to.q, g) }, last: false };
}
const depthTo = t => { const c = camFromTcp(tcpNow()), p = t.pos ? t.pos.clone().add(V(0, 0, SB.h)) : t.id === 'drawer' ? drawerPos(t.slide) : where(t).p; return clamp(p.sub(c.p).dot(axis(c.q, 2).negate()), .06, 1.2); };

function inView(cue) {                                   // is the target whole, and not hidden behind the gripper or the held piece?
  sync(); scene.updateMatrixWorld(true); const im = takeWrist(), f = features(im, cue.hue); drawNow(); if (!f || f.n < 40 || f.cut) return false;
  const cv = coverMask(im, S.held?.hue); let hid = 0; for (let i = 0; i < W * W; i++) if (f.m[i] && cv[i] > .02) hid++; return hid / f.n < .4;
}
let _outs; const lookouts = () => _outs ||= [[.30, 0], [.36, .13], [.36, -.13]].map(([x, y]) => ik(HOME_Q, downPose(x, y, .34, 0), 300));
function* search(cue) {                                  // step back, then try other viewpoints in case the held piece hides it
  for (const q of cue.look ? [cue.look] : [HOME_Q, ...lookouts()]) { yield* jointTo(q); if (inView(cue)) return true; }
  return false;
}
/* Move the camera until it matches one goal image, wherever that image came from. */
function* servoTo(goalIm, cue, last, name, limit) {
  const G = features(goalIm, cue.hue), skip = [S.held?.hue], GL = layout(goalIm, coverMask(goalIm, S.held?.hue), skip); S.err.push({ t: S.t, g: 1 });
  if (!G) { say(`The ${cue.label} is not in the imagined view.`); return 'absent'; }
  stage('servo'); let good = 0, lost = 0, flow = null, at = -1, tr = null, settled = false; const t0 = S.t, zAxis = axis(tcpNow().q, 2);
  while (S.t - t0 < limit) {
    if (S.t - at >= .048) {
      at = S.t; sync(); scene.updateMatrixWorld(true); const im = takeWrist(), F = features(im, cue.hue), e = mse(im, goalIm);
      if (!F) { if (++lost > 8) { say(`Lost sight of the ${cue.label}. Backing off to find it.`); if (!(yield* search(cue))) return 'gone'; break; } S.cmdV.set(0, 0, 0); S.cmdW.set(0, 0, 0); S.mode = 'servo'; drawNow(); yield; continue; }
      lost = 0; const cv = coverMask(im, S.held?.hue), turn = cue.id === 'drawer' ? null : layoutTurn(GL, layout(im, cv, skip)), L = servoLaw(F, G, depthTo(cue), cue.iso ? turn !== null : true, cv, tr, turn), c = tcpNow(), cam = camFromTcp(c), [vx, vy, vz, wz] = L.v; flow = L.flow; tr = L.t;
      const cx = axis(cam.q, 0), cy = axis(cam.q, 1).negate(), cz = axis(cam.q, 2).negate(), v = V(0, 0, 0).addScaledVector(cx, vx).addScaledVector(cy, vy).addScaledVector(cz, vz).multiplyScalar(2.6).clampLength(0, .3), w = cz.clone().multiplyScalar(clamp(wz * 2.6, -1.4, 1.4));
      v.add(w.clone().cross(c.p.clone().sub(cam.p))); w.add(axis(c.q, 2).cross(zAxis).multiplyScalar(4)); if (c.p.z < .07 && v.z < 0) v.z = 0;
      S.cmdV.copy(v); S.cmdW.copy(w); S.mode = 'servo'; drawNow(flow); S.err.push({ t: S.t, e: L.err }); $('mse').textContent = Math.round(e); $('px').textContent = L.err.toFixed(1); drawPlot();
      say(`Servoing to ${name}: ${L.err.toFixed(1)} px of flow left`);
      if (L.err < (last ? .62 : 3) && L.turn < (last ? .016 : .07) && L.zoom < (last ? .03 : .07) && S.v.length() < (last ? .012 : 9)) { if (++good > (last ? 4 : 0)) { settled = true; break; } } else good = 0;
    }
    yield;
  }
  S.cmdV.set(0, 0, 0); S.cmdW.set(0, 0, 0); return settled ? 'settled' : 'timeout';
}
function* foresee(cue, goalFn, words) {
  let prev = null, wasLast = false, settled = false, misses = 0; clearMarks(); S.err = [];
  if (!inView(cue)) { say(`The ${cue.label} is out of view. Backing off to look for it.`); if (!(yield* search(cue))) { say(`The ${cue.label} could not be found from any viewpoint.`); return false; } }
  mark('start', camFromTcp(tcpNow()).p);
  for (let n = 1; n <= 12; n++) {
    stage('imagine'); S.mode = 'hold'; yield* wait(.12); sync(); scene.updateMatrixWorld(true); const cur = takeWrist(); drawNow();
    let goalIm, last = false;
    {
      const gp = biased(goalFn()), next = towards(tcpNow(), gp);  last = next.last; say(prev ? `Imagining the next view: ${words}` : `Imagining: ${words}`);
      goalIm = renderGoal(next.pose); const c = camFromTcp(next.pose); frus.position.copy(c.p); frus.quaternion.copy(c.q); frus.visible = true;
      yield* reveal(goalIm, prev ? .55 : 1.1); const e = mse(cur, goalIm); $('mse').textContent = Math.round(e);
      if (last && (e < 200 || settled && wasLast && mse(prev, goalIm) < 200)) { say(e < 200 ? `Imagined view matches the camera (error ${Math.round(e)}, under 200). Goal reached.` : 'The imagined goal stopped changing. Goal reached.'); yield* wait(.35); return true; }
      if (misses > 2) { say('The view will not line up with the goal, so the skill was not attempted.'); return false; }
      mark(last ? 'goal' : 'sub', c.p); prev = goalIm; wasLast = last;
    }
    const got = yield* servoTo(goalIm, cue, last, last ? 'the goal view' : 'sub-goal ' + n, last ? 9 : 5); if (got === 'absent' || got === 'gone') return false; settled = got === 'settled'; if (!settled) misses++;
  }
  say('The view will not line up with the goal, so the skill was not attempted.'); return false;
}

const FRONT_Q = () => ik(ik(HOME_Q, downPose(.40, .12, .34, .3), 200), frontPose(.40, CAB.y - .03, .22), 500);
const up = (d, v = .28) => { const c = tcpNow(); c.p.z += d; return moveTo(c, v); };
const isHorizontal = () => Math.abs(axis(tcpNow().q, 2).z) < .5;
function* ready() { if (isHorizontal() || tcpNow().p.z < .2 || Math.abs(phiOf(tcpNow().q)) > 2.2) { if (isHorizontal()) { const c = tcpNow(); c.p.x -= .05; c.p.z = Math.max(c.p.z, .26); yield* moveTo(c); } else yield* up(Math.max(.05, .24 - tcpNow().p.z)); } if (tcpNow().p.distanceTo(V(.40, 0, .36)) > .16 || isHorizontal()) yield* jointTo(HOME_Q); }

function* doPick(t) {
  if (S.held === t) return true; if (S.held) yield* putAside(); yield* ready(); if (S.grip !== 'open' || S.th > .1) yield* gripTo(false);
  if (tipped(t)) { say(`The ${t.label} is tipped over. Drag it to stand it up, then run this again.`); return false; }
  const keep = {}; if (!(yield* foresee(t, () => graspPose(t, .085, keep), `gripper above the ${t.label}`))) return false;
  return yield* graspSkill(t);
}
function* graspSkill(t) {
  stage('skill'); say(`Grasping the ${t.label}`); const c = tcpNow(); c.p.z = where(t).p.z - t.h / 2 + .010; yield* moveTo(c, .16);
  if (!(yield* gripTo(true))) { say(S.grip === 'stuck' ? `Missed: one finger is blocked by the ${t.label}.` : 'Missed: the fingers closed on nothing.'); yield* wait(.5); yield* gripTo(false); yield* up(.12); return false; }
  say(t.id === 'charger' ? 'Pulling the charger out' : `Holding the ${S.held.label}`); yield* up(t.id === 'charger' ? .13 : .2, .28); return S.held === t;
}
const cueFor = (t, inside) => t.id !== 'drawer' ? t : inside ? { ...t, hue: 'pink', label: 'pad in the drawer', pos: V(0, 0, DZ - .034 - SB.h) } : { ...t, look: cueLook() };
function* doPlace(t, on) {
  const label = on.label, cue = cueFor(on, true); if (cue !== on) { say('Lifting clear of the cabinet'); yield* jointTo(HOME_Q); }
  if (!(yield* foresee(cue, () => placePose(t, on, on.id === 'drawer' ? .10 : .088), on.id === 'sorter' ? `${t.label} above its hole` : `${t.label} above the ${label}`))) return false;
  return yield* placeSkill(t, on);
}
function* placeSkill(t, on) {
  const label = on.label;
  stage('skill'); say(`Lowering the ${t.label}`); const g = placePose(t, on, null), c = tcpNow(); c.p.z = g.p.z; yield* moveTo(c, .12); yield* wait(.1); yield* gripTo(false); yield* up(.12); yield* wait(.5);
  const o = where(t).p, s = spotFor(t, on);
  const ok = on.id === 'sorter' ? o.z < SB.h - .008 && Math.hypot(o.x - on.pos.x, o.y - on.pos.y) < .1 : on.id === 'drawer' ? o.x > CAB.x - on.slide && o.z > .12 : Math.hypot(o.x - s.p.x, o.y - s.p.y) < .02 && o.z > PH;
  say(ok ? (on.id === 'sorter' ? `Done. The ${t.label} is in the sorter.` : on.id === 'drawer' ? `Done. The ${t.label} is in the drawer.` : `Done. The ${t.label} is on the ${label}.`) : on.id === 'sorter' ? `Missed: the ${t.label} is sitting on the lid.` : `Missed: the ${t.label} slid off.`); return ok;
}
function* putAside() {
  if (!S.held) return; if (S.held.id === 'drawer') { yield* gripTo(false); return; }
  const t = S.held, busy = Object.values(things).filter(u => u !== t && u.id !== 'drawer').map(u => [where(u).p, u.id === 'sorter' ? .17 : u.id === 'strip' ? .14 : .075]);
  let best = null; for (let x = .28; x <= .52; x += .03) for (let y = -.16; y <= .24; y += .03) { const c = tcpNow().p; if (busy.every(([p, r]) => Math.hypot(p.x - x, p.y - y) > r)) { const d = Math.hypot(c.x - x, c.y - y); if (!best || d < best.d) best = { d, x, y }; } }
  const spot = { p: V(best?.x ?? .5, best?.y ?? .2, 0), label: 'table' }; say(`Setting the ${t.label} down`); if (tcpNow().p.z < .16) yield* up(.1); const hi = placePose(t, spot, .1); yield* moveTo(hi); yield* moveTo(placePose(t, spot, null), .14); yield* gripTo(false); yield* up(.12);
}
function* doDrawer(open) {
  const d = things.drawer; if (S.held && S.held !== d) yield* putAside(); if (open === d.slide > .1) { say(`The drawer is already ${open ? 'open' : 'closed'}.`); return true; }
  if (S.th > .1) yield* gripTo(false); if (!isHorizontal()) { yield* ready(); say('Turning to face the drawer'); yield* jointTo(cueLook()); }
  if (!(yield* foresee({ ...d, get slide() { return d.slide; }, look: cueLook() }, () => handlePose(.085), 'gripper in front of the handle'))) return false;
  stage('skill'); say('Gripping the handle'); const c = tcpNow(); c.p.x = handlePose(0).p.x; yield* moveTo(c, .14);
  if (!(yield* gripTo(true))) { say('Missed the handle.'); yield* gripTo(false); c.p.x -= .1; yield* moveTo(c); return false; }
  say(open ? 'Pulling the drawer open' : 'Pushing the drawer shut'); const e = tcpNow(); e.p.x += open ? -(SLIDE - d.slide) : d.slide; yield* moveTo(e, .16); yield* gripTo(false); const b = tcpNow(); b.p.x -= .075; yield* moveTo(b); yield* wait(.15);
  const ok = open ? d.slide > SLIDE - .02 : d.slide < .015; say(ok ? `Done. The drawer is ${open ? 'open' : 'closed'}.` : 'The drawer did not finish moving.'); return ok;
}
let _look; const cueLook = () => _look ||= FRONT_Q();

/* ---------- prompts ---------- */
const WORDS = [['hexagon', /hexagon|hex\b|yellow/], ['triangle', /triangle|green/], ['square', /square|cube|\bred\b/], ['circle', /circle|cylinder|\bblue\b/], ['sorter', /sorter|shape box|\bhole|purple/], ['charger', /charger|plug|orange/], ['drawer', /drawer|cabinet/]];
function parse(text) {
  const s = text.toLowerCase(), hits = WORDS.map(([id, r]) => [id, s.search(r)]).filter(h => h[1] >= 0).sort((a, b) => a[1] - b[1]).map(h => h[0]), [a, b] = hits;
  if (!a) return null; const reach = /\b(reach|go to|look|approach|move to)\b/.test(s);
  if (a === 'drawer') return [{ k: reach ? 'reach' : 'drawer', open: !/clos|shut|push/.test(s), id: a }];
  if (reach || a === 'sorter') return [{ k: 'reach', id: a }];
  if (a === 'charger' && !b) return [{ k: 'unplug' }];
  if (b) return [...(b === 'drawer' ? [{ k: 'drawer', open: true, id: 'drawer' }] : []), { k: 'pick', id: a }, { k: 'place', id: a, on: b }];
  return [{ k: 'pick', id: a }];
}
function* runPlan(plan) {
  for (const st of plan) {
    const t = things[st.id]; let ok = true;
    if (st.k === 'drawer') { if (plan.length > 1 && things.drawer.slide > .1) continue; ok = yield* doDrawer(st.open); }
    if (st.k === 'pick') {
      const pl = plan.find(p => p.k === 'place'), o = where(t).p, sb = things.sorter;
      if (S.held !== t && Math.hypot(o.x - sb.pos.x, o.y - sb.pos.y) < .1 && o.z < SB.h) { say(`The ${t.label} is already in the sorter. Reset the table to run it again.`); return; }
      if (pl?.on === 'sorter' && !HOLES[t.kind] || t.id === 'charger' && pl && pl.on === 'sorter') { say(`The sorter has no hole for the ${t.label}.`); return; } ok = yield* doPick(t);
    }
    if (st.k === 'place') ok = yield* doPlace(t, things[st.on]);
    if (st.k === 'unplug') { const c = things.charger; if (!c.plugged && S.held !== c) { say('The charger is already unplugged. Reset the table to plug it back in.'); return; } ok = yield* doPick(c); if (ok) { yield* wait(.4); yield* putAside(); say('Done. The charger is out and the strip light is off.'); } }
    if (st.k === 'reach') { if (S.held) yield* putAside(); if (st.id === 'drawer') { if (!isHorizontal()) { yield* ready(); yield* jointTo(cueLook()); } ok = yield* foresee({ ...t, look: cueLook() }, () => handlePose(.085), 'gripper in front of the handle'); } else { yield* ready(); ok = yield* foresee(t, () => t.kind ? graspPose(t, .085) : downPose(t.pos.x, t.pos.y, .17, phiOf(tcpNow().q)), `gripper above the ${t.label}`); } if (ok) say(`Reached the ${t.label}.`); }
    if (!ok) return false;
  }
  return true;
}
function* reel() { for (const s of SKILLS) { $('prompt').value = s; if ((yield* runPlan(parse(s))) === false) return; yield* wait(.9); } yield* ready(); say('All five skills done. Reset the table to go again.'); }
function begin(gen) { stop(); S.drive = false; paintDrive(); S.plan = gen; $('run').textContent = 'Stop'; }
function stop() { S.plan = null; S.mode = 'hold'; S.cmdV.set(0, 0, 0); S.cmdW.set(0, 0, 0); stage(''); frus.visible = false; $('run').textContent = 'Run'; paintChips(); }
function runText(text) { const p = parse(text); if (!p) { say('Name something on the table: hexagon, triangle, red square, blue circle, sorter, charger or drawer.'); return; } begin(runPlan(p)); }
function reset() { stop(); clearMarks(); S.q = [...HOME_Q]; S.th = S.thTo = .05; S.grip = 'open'; S.v.set(0, 0, 0); S.w.set(0, 0, 0); S.err = []; buildWorld(); drawPlot(); $('px').textContent = $('mse').textContent = '–'; goal2.clearRect(0, 0, W, W); $('goalnote').textContent = 'nothing yet'; say('Pick a skill, or drag things around first.'); }

/* ---------- main loop ---------- */
let acc = 0, last = 0, raf = 0, visible = true;
const cam = { az: -1.92, el: .50, d: 1.5, at: V(.40, .02, .15) };
function placeEye() { const a = canvas.width / canvas.height, d = cam.d * (a < 1.15 ? 1.15 / Math.max(a, .5) : 1); eye.aspect = a; eye.position.set(cam.at.x + d * Math.cos(cam.el) * Math.cos(cam.az), cam.at.y + d * Math.cos(cam.el) * Math.sin(cam.az), cam.at.z + d * Math.sin(cam.el)); eye.lookAt(cam.at); eye.updateProjectionMatrix(); eye.updateMatrixWorld(); }
function advance(dt) {
  acc = Math.min(acc + dt, .1); let n = 0; if (S.drive) driveStep();
  if (S.plan && acc >= 1 / 120) { const r = S.plan.next(); if (r.done) stop(); }
  while (acc >= 1 / 120) { step(1 / 120); acc -= 1 / 120; n++; } sync();
  if (n && S.plan) { const p = camFromTcp(tcpNow()).p; if (trailN < 900 && (!trailN || p.distanceTo(V(...trailPos.subarray(trailN * 3 - 3, trailN * 3))) > .004)) { trailPos.set([p.x, p.y, p.z], trailN * 3); trailN++; trailGeo.setDrawRange(0, trailN); trailGeo.attributes.position.needsUpdate = true; } }
}
function draw() {
  scene.updateMatrixWorld(true); if (S.t - S.wristAt > .12) { takeWrist(); drawNow(); }
  placeEye(); marks.children.forEach(m => m.quaternion.copy(eye.quaternion)); renderer.setViewport(0, 0, canvas.width, canvas.height); renderer.shadowMap.needsUpdate = true; renderer.render(scene, eye);
}
function frame(t) { raf = 0; if (!visible) return; raf = requestAnimationFrame(frame); const dt = Math.min(.05, (t - last) / 1000 || 0); last = t; advance(dt); draw(); }
function fit() { const r = canvas.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2); renderer.setSize(Math.max(W, Math.round(r.width * d)), Math.max(W, Math.round(r.height * d)), false); }

/* ---------- pointer: drag objects, orbit, pinch ---------- */
const ray = new T.Raycaster(), ptr = new Map(); let pinch = 0;
const cast = e => { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new T.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), eye); };
const onPlane = z => { const o = ray.ray.origin, d = ray.ray.direction, k = (z - o.z) / d.z; return k > 0 ? V(o.x + d.x * k, o.y + d.y * k, z) : null; };
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); if (ptr.size > 1) { S.drag = null; pinch = 0; return; } if (!world) return;
  cast(e); const list = Object.values(things).filter(t => t.drag || t.id === 'charger' && !t.plugged); let best = null;
  for (const t of list) { const p = where(t).p.clone().project(eye), r = canvas.getBoundingClientRect(), d = Math.hypot((p.x + 1) / 2 * r.width + r.left - e.clientX, (1 - p.y) / 2 * r.height + r.top - e.clientY), hit = ray.intersectObject(t.mesh, true)[0], s = hit ? hit.distance : d < (e.pointerType === 'touch' ? 24 : 9) ? 50 + d : 1e9; if (s < 1e9 && (!best || s < best.s)) best = { s, t }; }
  if (best && S.held !== best.t) { const o = where(best.t).p, z = best.t.dyn ? o.z : .03, h = onPlane(z); S.drag = { id: best.t.id, ox: o.x - h.x, oy: o.y - h.y, z, x: o.x, y: o.y }; canvas.style.cursor = 'grabbing'; }
});
canvas.addEventListener('pointermove', e => {
  if (!ptr.has(e.pointerId)) return; const [px, py] = ptr.get(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]);
  if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) cam.d = clamp(cam.d * pinch / d, .6, 3); pinch = d; return; }
  if (S.drag) { cast(e); const h = onPlane(S.drag.z); if (h) { let x = h.x + S.drag.ox, y = h.y + S.drag.oy; const r = Math.hypot(x, y), m = S.drag.id === 'sorter' ? .62 : .66; if (r > m) { x *= m / r; y *= m / r; } S.drag.x = Math.max(.17, x); S.drag.y = clamp(y, -.5, .5); } return; }
  cam.az -= (e.clientX - px) * .006; cam.el = clamp(cam.el + (e.clientY - py) * .005, .08, 1.45);
});
for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, e => { ptr.delete(e.pointerId); pinch = 0; S.drag = null; canvas.style.cursor = ''; });
canvas.addEventListener('wheel', e => { e.preventDefault(); cam.d = clamp(cam.d * Math.exp(e.deltaY * .001), .6, 3); }, { passive: false });

/* ---------- controls ---------- */
function paintChips() { $('chips').querySelectorAll('button').forEach((b, i) => { b.textContent = i === 3 && things.drawer.slide > .1 ? 'Close the drawer' : SHORT[i]; }); }
$('chips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const i = [...$('chips').children].indexOf(b), s = i === 3 ? b.textContent : SKILLS[i]; $('prompt').value = s; runText(s); });
$('ask').addEventListener('submit', e => { e.preventDefault(); $('prompt').blur(); if (S.plan) { stop(); say('Stopped.'); } else runText($('prompt').value); });
$('all').addEventListener('click', () => { reset(); begin(reel()); });
$('reset').addEventListener('click', reset);
$('bias').addEventListener('input', e => { S.bias = +e.target.value / 1000; $('biasout').textContent = e.target.value + ' mm'; });

const D = { x: .4, y: 0, z: .25, phi: 0 };
function paintDrive() { $('drive').hidden = !S.drive; $('drivebtn').setAttribute('aria-pressed', S.drive); $('knob').style.left = (1 - (D.y + .4) / .8) * 100 + '%'; $('knob').style.top = (1 - (D.x - .2) / .45) * 100 + '%'; $('gripbtn').textContent = S.held || S.grip === 'closing' || S.grip === 'empty' ? 'Open gripper' : 'Close gripper'; }
function driveStep() { S.mode = 'pose'; S.vmax = .4; S.goal = downPose(D.x, D.y, D.z, D.phi); }
$('drivebtn').addEventListener('click', () => {
  const on = !S.drive; stop(); if (!on) { S.drive = false; paintDrive(); say('Pick a skill, or drag things around first.'); return; }
  S.plan = (function* () { say('Getting ready to drive'); yield* ready(); const c = tcpNow(); Object.assign(D, { x: c.p.x, y: c.p.y, z: clamp(c.p.z, .01, .36), phi: phiOf(c.q) }); $('dz').value = D.z * 1000; $('dr').value = D.phi * 57.3; S.drive = true; paintDrive(); say('You have the arm. Lower it over a piece and close the gripper.'); })(); $('run').textContent = 'Stop';
});
const pad = $('pad'), mv = e => { const r = pad.getBoundingClientRect(); D.y = (1 - clamp((e.clientX - r.left) / r.width, 0, 1)) * .8 - .4; D.x = (1 - clamp((e.clientY - r.top) / r.height, 0, 1)) * .45 + .2; paintDrive(); };
pad.addEventListener('pointerdown', e => { pad.setPointerCapture(e.pointerId); mv(e); }); pad.addEventListener('pointermove', e => { if (pad.hasPointerCapture(e.pointerId)) mv(e); });
pad.addEventListener('keydown', e => { const k = { ArrowUp: ['x', .01], ArrowDown: ['x', -.01], ArrowLeft: ['y', .01], ArrowRight: ['y', -.01] }[e.key]; if (!k) return; e.preventDefault(); D[k[0]] += k[1]; D.x = clamp(D.x, .2, .65); D.y = clamp(D.y, -.4, .4); paintDrive(); });
$('dz').addEventListener('input', e => { D.z = e.target.value / 1000; }); $('dr').addEventListener('input', e => { D.phi = e.target.value / 57.3; });
$('gripbtn').addEventListener('click', () => { S.held || S.grip === 'closing' || S.grip === 'empty' || S.grip === 'stuck' ? release() : close(); setTimeout(paintDrive, 60); setTimeout(paintDrive, 900); });

/* ---------- start ---------- */
new ResizeObserver(fit).observe(canvas); fit(); poseArm(S.q, S.th); buildWorld(); reset();
new IntersectionObserver(en => { visible = en[0].isIntersecting; if (visible && !raf && !window.__armTest) { last = 0; raf = requestAnimationFrame(frame); } }).observe($('stage'));
/* ---------- for agents ---------- */
const nap = ms => new Promise(f => setTimeout(f, ms)), num = (v, n = 4) => +v.toFixed(n), deg = 57.29578;
function find(name) { const s = String(name).toLowerCase(), hit = things[s] ? s : WORDS.find(([, re]) => re.test(s))?.[0]; if (!hit) throw new Error(`Unknown object "${name}". Use one of: ${WORDS.map(w => w[0]).join(', ')}.`); return things[hit]; }
function place(t) { const o = where(t).p, sb = things.sorter; return S.held === t ? 'gripper' : t.id === 'charger' && t.plugged ? 'power strip' : Math.hypot(o.x - sb.pos.x, o.y - sb.pos.y) < .1 && o.z < SB.h - .008 ? 'sorter' : o.x > CAB.x - things.drawer.slide - .02 && Math.abs(o.y - CAB.y) < CAB.w / 2 && o.z > .11 && o.z < .25 ? 'drawer' : o.z > t.h ? 'on top of something' : 'table'; }
function state() {
  const c = tcpNow(), objects = {}; for (const id of ['hexagon', 'triangle', 'square', 'circle', 'charger']) { const t = things[id], o = where(t); objects[id] = { label: t.label, position: o.p.toArray().map(v => num(v)), twistDeg: num(yawOf(o.q) * deg, 1), at: place(t), upright: !tipped(t) }; }
  objects.sorter = { label: 'shape sorter', position: things.sorter.pos.toArray().map(v => num(v)), twistDeg: num(things.sorter.yaw * deg, 1) };
  return { ready: true, busy: !!S.plan, message: $('say').textContent, tool: { position: c.p.toArray().map(v => num(v)), facing: isHorizontal() ? 'forward' : 'down', twistDeg: isHorizontal() ? null : num(phiOf(c.q) * deg, 1) }, gripper: { openingMm: num(Math.max(0, gapOf(S.th)) * 1000, 1), holding: S.held?.id ?? null }, drawerOpenMm: num(things.drawer.slide * 1000, 0), chargerPluggedIn: !!things.charger.plugged, objects, goalErrorMm: S.bias * 1000 };
}
let doing = false;
async function exec(gen, { maxSeconds = 90, realtime = true } = {}) {         // run a routine to its end, on screen or off
  if (doing) throw new Error('The arm is still doing the last thing you asked. Await that call first.'); doing = true;
  try {
    const out = {}, t0 = S.t; begin((function* () { out.ok = yield* gen; })()); const plan = S.plan;
    while (S.plan === plan) { if (S.t - t0 > maxSeconds) { stop(); say('Stopped: out of time.'); break; } if (realtime && raf && !document.hidden) await nap(25); else { for (let i = 0; i < 6 && S.plan === plan; i++) advance(1 / 30); await nap(0); } }
    sync(); draw(); return { success: out.ok === true, message: $('say').textContent, seconds: num(S.t - t0, 1), state: state() };
  } finally { doing = false; }
}
async function toView(src) {                                                   // any image -> the 256 px view the controller compares
  if (src instanceof ImageData && src.width === W && src.height === W) return src; let b = src;
  if (typeof src === 'string') { if (!/^(data:image\/|blob:|https?:|\/)/.test(src)) throw new Error('Pass an image as a data URL, Blob, ImageBitmap, canvas or ImageData.'); b = await (await fetch(src)).blob(); }
  if (b instanceof Blob || b instanceof ImageData) b = await createImageBitmap(b);
  const c = document.createElement('canvas'); c.width = c.height = W; const g = c.getContext('2d', { willReadFrequently: true }), w = b.width, h = b.height, m = Math.min(w, h); g.imageSmoothingQuality = 'high'; g.drawImage(b, (w - m) / 2, (h - m) / 2, m, m, 0, 0, W, W); return g.getImageData(0, 0, W, W);
}
const png = im => { const c = document.createElement('canvas'); c.width = c.height = W; c.getContext('2d').putImageData(im, 0, 0); return c.toDataURL('image/png'); };
const goalFor = t => t.id === 'drawer' ? handlePose(.085) : S.held && S.held !== t ? placePose(S.held, t, .088) : t.kind ? graspPose(t, .085) : downPose(t.pos.x, t.pos.y, .17, phiOf(tcpNow().q));
const agent = {
  state, find,
  run(task, o) { const p = parse(String(task)); if (!p) throw new Error('Name something on the table: hexagon, triangle, red square, blue circle, sorter, charger or drawer.'); $('prompt').value = task; return exec(runPlan(p), o); },
  moveTo({ x, y, z, twist } = {}, o) {
    return exec((function* () {
      if (isHorizontal()) yield* ready(); const c = tcpNow(), g = [x ?? c.p.x, y ?? c.p.y, z ?? c.p.z, twist == null ? phiOf(c.q) : twist / deg]; if (!g.every(Number.isFinite)) throw new Error('moveTo() takes numbers: { x, y, z } in metres and twist in degrees.');
      const px = clamp(g[0], .2, .62), py = clamp(g[1], -.42, .42), k = Math.min(1, .64 / Math.hypot(px, py)), goal = downPose(px * k, py * k, clamp(g[2], .008, .38), clamp(g[3], -1.75, 1.75)); say('Moving'); yield* moveTo(goal, .3); const near = tcpNow().p.distanceTo(goal.p) < .004; say(near ? 'There.' : 'Could not reach that pose.'); return near;
    })(), o);
  },
  grip(how, o) { const shut = how !== 'open'; return exec((function* () { const got = yield* gripTo(shut); say(shut ? (got ? `Holding the ${S.held.label}.` : 'The fingers closed on nothing.') : 'Gripper open.'); return shut ? !!got : true; })(), o); },
  home(o) { return exec((function* () { yield* ready(); yield* jointTo(HOME_Q); say('Home.'); return true; })(), o); },
  image(which = 'camera') { if (which === 'goal') return $('goal').toDataURL('image/png'); sync(); scene.updateMatrixWorld(true); if (which === 'scene') { draw(); return canvas.toDataURL('image/jpeg', .88); } return png(takeWrist()); },
  imagine(target) { const t = find(target), im = renderGoal(goalFor(t)); goal2.putImageData(im, 0, 0); $('goalnote').textContent = 'rendered stand-in'; return png(im); },
  async servoToImage(image, { target, skill = false, ...o } = {}) {
    if (!target) throw new Error('Say what to line up on: servoToImage(image, { target: "hexagon" }).'); const t = find(target), im = await toView(image);
    return exec((function* () {
      const inside = t.id === 'drawer' && S.held && S.held.id !== 'drawer', cue = cueFor(t, inside); clearMarks(); S.err = [];
      if (t.id === 'drawer' && !inside && !isHorizontal()) { yield* ready(); yield* jointTo(cueLook()); } if (!inView(cue)) { say(`Looking for the ${cue.label}`); if (!(yield* search(cue))) { say(`The ${cue.label} could not be found.`); return false; } }
      goal2.putImageData(im, 0, 0); $('goalnote').textContent = 'your image'; mark('start', camFromTcp(tcpNow()).p); let got; for (let i = 0; i < 3; i++) { got = yield* servoTo(im, cue, true, 'your goal image', 9); if (got !== 'timeout') break; }
      if (got !== 'settled') { if (got === 'timeout') say('The view could not be lined up with that image.'); return false; } say('The camera matches your image.'); if (!skill) return true;
      if (t.id === 'drawer' && !inside) { say('Servoed to the drawer. Use run("open the drawer") for the pull.'); return true; } return S.held && S.held !== t ? yield* placeSkill(S.held, t) : t.kind ? yield* graspSkill(t) : true;
    })(), o);
  },
  setGoalError(mm = 0) { const v = clamp(+mm || 0, 0, 40); S.bias = v / 1000; $('bias').value = v; $('biasout').textContent = v + ' mm'; return state(); },
  reset({ seed } = {}) {
    reset(); if (seed == null) return state(); let a = seed >>> 0; const u = (lo, hi) => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return lo + (hi - lo) * (((t ^ (t >>> 14)) >>> 0) / 4294967296); }, put = [];
    for (const id of ['hexagon', 'triangle', 'square', 'circle']) for (let i = 0; i < 400; i++) { const x = u(.27, .49), y = u(-.07, .15); if (put.some(q => Math.hypot(q[0] - x, q[1] - y) < .08) || Math.hypot(x - .44, y + .26) < .17) continue; put.push([x, y]); const b = things[id].body; b.setTranslation({ x, y, z: PH / 2 }, true); b.setRotation(quat(yawQ(u(-3, 3))), true); break; }
    for (let i = 0; i < 30; i++) step(1 / 120); sync(); draw(); return state();
  }
};
return { S, things, advance, draw, runText, begin, reel, reset, where, tcpNow, agent };
}

/* ---------- the card: poster and button first, everything else after the press ---------- */
function buildPage() {
  root.innerHTML = '';
  const add = (parent, ...kids) => { parent.append(...kids); return parent; }, btn = (text, id) => { const b = el('button', 'sim-btn', text, id); b.type = 'button'; return b; };
  const range = (label, id, min, max, value, step, out) => { const l = el('label', 'sim-slider'), i = el('input', null, null, id); Object.assign(i, { type: 'range', min, max, step, value }); add(l, el('span', null, label), i); if (out) l.append(el('output', null, out, id + 'out')); return l; };
  const stage = el('div', 'sim-stage arm-stage', null, 'stage'), view = el('canvas', 'sim-gl', null, 'view'); view.setAttribute('role', 'img'); view.setAttribute('aria-label', root.dataset.label);
  const hud = el('div', 'sim-hud', null, 'say'); hud.setAttribute('role', 'status'); add(stage, view, hud);
  const tile = (id, title, note) => { const f = el('figure'), c = el('canvas', null, null, id); c.width = c.height = 256; const cap = el('figcaption', null, title); cap.append(el('small', null, note, id + 'note')); return add(f, c, cap); };
  const steps = el('ol', 'arm-steps'); for (const k of ['imagine', 'servo', 'skill']) steps.append(el('li', null, k[0].toUpperCase() + k.slice(1), 's-' + k));
  const nums = el('p', 'arm-nums'); add(nums, el('b', null, '\u2013', 'px'), ' px of flow left', el('br'), el('b', null, '\u2013', 'mse'), ' image error');
  const side = add(el('div', 'arm-side'), steps, el('canvas', null, null, 'plot'), nums);
  const views = add(el('div', 'arm-views'), tile('now', 'Wrist camera', 'arrows: flow to the goal'), tile('goal', 'Imagined goal', 'nothing yet'), side);
  const chips = el('div', 'sim-controls', null, 'chips'); for (const s of SHORT) chips.append(btn(s));
  const ask = el('form', 'sim-controls arm-ask', null, 'ask'), prompt = el('input', null, null, 'prompt'); Object.assign(prompt, { value: SKILLS[0], autocomplete: 'off', enterKeyHint: 'go' }); prompt.setAttribute('aria-label', 'Task for the arm'); const run = btn('Run', 'run'); run.type = 'submit'; add(ask, prompt, run);
  const more = add(el('div', 'sim-controls'), btn('Play all five', 'all'), btn('Drive it', 'drivebtn'), btn('Reset', 'reset'), range('Goal error', 'bias', 0, 40, 0, 2, '0 mm'));
  const drive = el('div', 'sim-controls arm-drive', null, 'drive'), pad = el('div', 'arm-pad', null, 'pad'); drive.hidden = true; pad.tabIndex = 0; pad.setAttribute('role', 'application'); pad.setAttribute('aria-label', 'Move the gripper over the table'); pad.append(el('span', null, null, 'knob'));
  add(drive, pad, add(el('div'), range('Height', 'dz', 10, 360, 250, 1), range('Twist', 'dr', -100, 100, 0, 1), btn('Close gripper', 'gripbtn')));
  const live = [views, ask, chips, more, drive]; for (const n of live) n.inert = true;
  add(root, stage, ...live);
  const gate = el('div', 'sim-gate arm-gate'), go = btn('Load the arm'); go.classList.add('sim-gate-btn'); if (root.dataset.poster) gate.style.setProperty('--poster', `url("${root.dataset.poster}")`);
  const sub = el('div', 'sim-gate-sub', 'xArm7, gripper and contact physics \u00b7 about 1 MB'); add(gate, go, sub); stage.append(gate);
  let auto = false; try { auto = new URLSearchParams(location.search).has('autoload'); } catch (e) {}
  const load = (quiet) => loading ||= (async () => {
    go.disabled = true; go.textContent = 'Loading\u2026';
    try { const app = await start(); gate.remove(); for (const n of live) n.inert = false; window.__arm = app; if (quiet !== true && !window.__armTest && !matchMedia('(prefers-reduced-motion: reduce)').matches) app.runText(SKILLS[0]); return app; }
    catch (e) { console.error(e); go.remove(); sub.textContent = 'The arm could not load in this browser. The text on this page covers the same idea.'; throw new Error('The arm needs WebGL 2 and WebAssembly, which this browser did not provide.'); }
  })();
  go.addEventListener('click', () => load().catch(() => {})); if (auto) load().catch(() => {});
  offer(() => load(true));
}

/* ---------- window.imagine2servo, and the same as WebMCP tools ----------
 * Guide: https://qureshinomaan.github.io/imagine2servo/llms.txt */
function offer(load) {
  const arm = async () => (await load()).agent, P = { title: 'Imagine2Servo: Intelligent Visual Servoing with Diffusion-Driven Goal Generation for Robotic Tasks', authors: ['Pranjali Pathre', 'Gunjan Gupta', 'M. Nomaan Qureshi', 'Mandyam Brunda', 'Samarth Brahmbhatt', 'K. Madhava Krishna'], venue: '2024 IEEE/RSJ International Conference on Intelligent Robots and Systems (IROS)', year: 2024, pages: '13466-13472', doi: '10.1109/IROS58592.2024.10802688', arxiv: '2410.12432', url: 'https://qureshinomaan.github.io/papers/imagine2servo/' };
  const cite = (format = 'bibtex') => format === 'json' ? JSON.stringify(P, null, 2) : format === 'text' ? `${P.authors.join(', ')}. "${P.title}." ${P.venue}, ${P.year}, pp. ${P.pages}. doi:${P.doi}. arXiv:${P.arxiv}` : `@inproceedings{pathre2024imagine2servo,
  title         = {${P.title}},
  author        = {${P.authors.join(' and ')}},
  booktitle     = {${P.venue}},
  year          = {${P.year}},
  pages         = {${P.pages}},
  doi           = {${P.doi}},
  eprint        = {${P.arxiv}},
  archivePrefix = {arXiv},
  primaryClass  = {cs.RO},
  url           = {https://arxiv.org/abs/${P.arxiv}}
}`;
  const api = window.imagine2servo = {
    help: "await imagine2servo.start(); state(); await run('put the hexagon in the sorter'); image('camera'|'goal'|'scene'); await servoToImage(image, {target:'hexagon', skill:true}); await imagine('hexagon'); await moveTo({x,y,z,twist}); await grip('close'|'open'); await home(); await reset({seed}); await setGoalError(mm); cite('bibtex'|'text'|'json'). Metres and degrees; robot base at the origin, x forward, y left, z up, table at z = 0. Docs: https://qureshinomaan.github.io/imagine2servo/llms.txt",
    start: async () => (await arm()).state(),
    state: () => window.__arm ? window.__arm.agent.state() : { ready: false, hint: 'call await imagine2servo.start() first' },
    image: which => { if (!window.__arm) throw new Error('Call await imagine2servo.start() first.'); return window.__arm.agent.image(which); }, cite
  };
  for (const k of ['run', 'moveTo', 'grip', 'home', 'imagine', 'servoToImage', 'setGoalError', 'reset']) api[k] = async (...a) => (await arm())[k](...a);
  const obj = (properties = {}, required = []) => ({ type: 'object', properties, required }), n = description => ({ type: 'number', description }), str = (description, list) => ({ type: 'string', description, ...(list ? { enum: list } : {}) }), what = 'hexagon, triangle, square, circle, sorter, charger or drawer', T = [
    ['imagine2servo_state', 'Read the simulated tabletop: object positions, tool pose, gripper, drawer and the last status message.', obj(), async () => (await arm()).state(), 1],
    ['imagine2servo_run', 'Give the simulated robot arm a task in words, such as "put the hexagon in the shape sorter", "stack the triangle on the blue circle" or "open the drawer". It imagines goal views, servos to them and runs the skill.', obj({ task: str('The task, in plain words') }, ['task']), a => api.run(a.task)],
    ['imagine2servo_image', 'The wrist camera view, the last imagined goal, or the whole scene, as a data URL.', obj({ which: str('Default camera', ['camera', 'goal', 'scene']) }), async a => { await arm(); return api.image(a.which); }, 1],
    ['imagine2servo_servo_to_image', 'Servo the wrist camera until it matches a goal image that you generated or edited from the camera view. Set skill to true to grasp or place once it matches.', obj({ image: str('The goal image as a data URL'), target: str(`What to line up on: ${what}`), skill: { type: 'boolean' } }, ['image', 'target']), a => api.servoToImage(a.image, a)],
    ['imagine2servo_move', 'Move the gripper, pointing down, to a position in metres.', obj({ x: n('Forward from the robot base, 0.2 to 0.62'), y: n('Left of the base, -0.42 to 0.42'), z: n('Height of the fingertips above the table, 0.008 to 0.38'), twist: n('Degrees, -100 to 100') }), a => api.moveTo(a)],
    ['imagine2servo_grip', 'Close or open the gripper.', obj({ how: str('close or open', ['close', 'open']) }, ['how']), a => api.grip(a.how)],
    ['imagine2servo_reset', 'Put everything back. A seed shuffles the pieces the same way each time.', obj({ seed: n('Any whole number') }), a => api.reset(a)],
    ['imagine2servo_cite', 'Citation for the Imagine2Servo paper (IROS 2024) as BibTeX, text or JSON.', obj({ format: str('Default bibtex', ['bibtex', 'text', 'json']) }), async a => cite(a.format), 1]
  ], ctx = document.modelContext || navigator.modelContext;
  api.tools = T.map(([name, description, inputSchema]) => ({ name, description, inputSchema }));
  if (ctx?.registerTool) for (const [name, description, inputSchema, run, ro] of T) try { Promise.resolve(ctx.registerTool({ name, description, inputSchema, annotations: { readOnlyHint: !!ro }, execute: async a => { const v = await run(a || {}); return typeof v === 'string' ? v : JSON.stringify(v); } })).catch(() => {}); } catch (e) { /* window.imagine2servo still works */ }
}
