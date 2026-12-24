# SPDX-License-Identifier: GPL-3.0-only
"""skills_from_video.py: from a video of a hand moving an object to a path a gripper can follow. Needs only NumPy.

    curl -O https://qureshinomaan.github.io/skills-from-video/skills_from_video.py
    python skills_from_video.py                        # solve a made-up clip whose true motion is known
    python skills_from_video.py clip.json -o path.csv  # or path.json; see --help
    python skills_from_video.py --cite                 # BibTeX for the paper

    from skills_from_video import clip_from_masks, solve, gripper_path, to_csv
    clip = clip_from_masks(hand, obj, fps=12)          # boolean arrays (frames, height, width), e.g. from SAM 2
    motion = solve(clip)                               # one to two minutes; starts=3 takes longer and fits better
    path = gripper_path(motion, rate=50)               # positions, quaternions, open or closed

A compact port of the method and code of Petrik, Qureshi, Sivic and Tapaswi, "Learning Object Manipulation Skills
from Video via Approximate Differentiable Physics", IROS 2022, https://arxiv.org/abs/2208.01960
Original code: Copyright (c) 2022 CTU in Prague, Vladimir Petrik (GPL-3.0),
  https://github.com/petrikvladimir/video_skills_learning_with_approx_physics
This port: Copyright (c) 2026 M. Nomaan Qureshi. Changed in 2026: NumPy only, forward-mode differentiation, fixed-step
  integration, and outlines reduced to boxes. It is not the paper's code and does not reproduce its exact numbers.

World frame: metres, x right, y away from the camera, z up, table at z = 0. Hand frame: origin at the fingertips,
+z back along the forearm. Quaternions are w, x, y, z.

A clip is a dict: fps, width, height, frames, and optionally camera = {"fov": degrees across the longer side}.
Each frame: {"hand": box, "object": box, "static": box, "contact": bool}; a box is [x1, y1, x2, y2] in pixels or None.
"static" is an object that stays put, such as the thing the object is placed on. On hardware, check the path and keep
your own speed and safety limits."""
import argparse
import json
import sys
import time

import numpy as np

BIBTEX = """@inproceedings{petrik2022learning,
  author    = {Vladimir Petrik and Mohammad Nomaan Qureshi and Josef Sivic and Makarand Tapaswi},
  title     = {Learning Object Manipulation Skills from Video via Approximate Differentiable Physics},
  booktitle = {2022 IEEE/RSJ International Conference on Intelligent Robots and Systems (IROS)},
  year      = {2022},
  pages     = {7375-7382},
  doi       = {10.1109/IROS47612.2022.9982084}
}"""


def cite():
    return BIBTEX


# ---------- numbers that carry their derivatives ----------
class Dual:
    """v: an array; d: its derivatives, one extra last axis over the parameters."""
    __slots__ = ("v", "d")

    def __init__(self, v, d):
        self.v, self.d = v, d

    def __add__(a, b):
        if isinstance(b, Dual):
            return Dual(a.v + b.v, a.d + b.d)
        v = a.v + b
        return Dual(v, a.d if np.shape(v) == np.shape(a.v) else np.broadcast_to(a.d, np.shape(v) + a.d.shape[-1:]))

    __radd__ = __add__

    def __neg__(a):
        return Dual(-a.v, -a.d)

    def __sub__(a, b):
        return Dual(a.v - b.v, a.d - b.d) if isinstance(b, Dual) else a + (-b)

    def __rsub__(a, b):
        return (-a) + b

    def __mul__(a, b):
        if isinstance(b, Dual):
            return Dual(a.v * b.v, a.d * np.asarray(b.v)[..., None] + b.d * np.asarray(a.v)[..., None])
        return Dual(a.v * b, a.d * np.asarray(b)[..., None])

    __rmul__ = __mul__

    def __truediv__(a, b):
        if not isinstance(b, Dual):
            return a * (1 / np.asarray(b))
        q = a.v / b.v
        return Dual(q, (a.d - b.d * np.asarray(q)[..., None]) / np.asarray(b.v)[..., None])

    def __getitem__(a, i):
        j = i + (slice(None),) if isinstance(i, tuple) and any(k is Ellipsis for k in i) else i
        return Dual(a.v[i], a.d[j])

    def sq(a):
        return Dual(a.v * a.v, 2 * np.asarray(a.v)[..., None] * a.d)

    def sum(a, axis=None):
        if axis is None:
            return Dual(a.v.sum(), a.d.reshape(-1, a.d.shape[-1]).sum(0))
        axis = axis % a.v.ndim
        return Dual(a.v.sum(axis), a.d.sum(axis))

    def mean(a):
        return a.sum() * (1 / a.v.size)


def const(v, n):
    v = np.asarray(v, float)
    return Dual(v, np.zeros(v.shape + (n,)))


def stack(items, axis=0):
    return Dual(np.stack([i.v for i in items], axis), np.stack([i.d for i in items], axis if axis >= 0 else axis - 1))


def where(c, a, b):
    return Dual(np.where(c, a.v, b.v), np.where(np.asarray(c)[..., None], a.d, b.d))


_S, _SG = np.array([[0, 2, 1], [2, 0, 0], [1, 0, 0]]), np.array([[0, -1, 1], [1, 0, -1], [-1, 1, 0]])


def cross(a, b):                                              # through skew matrices
    A, B = a.v[..., _S] * _SG, b.v[..., _S] * _SG
    return Dual((A @ b.v[..., None])[..., 0], A @ b.d - B @ a.d)


_Q = np.zeros((4, 4, 4))                                      # quaternion product: r_i = Q[i, j, k] p_j q_k
for _i, _row in enumerate([[(0, 0, 1), (1, 1, -1), (2, 2, -1), (3, 3, -1)], [(0, 1, 1), (1, 0, 1), (2, 3, 1), (3, 2, -1)],
                           [(0, 2, 1), (1, 3, -1), (2, 0, 1), (3, 1, 1)], [(0, 3, 1), (1, 2, 1), (2, 1, -1), (3, 0, 1)]]):
    for _j, _k, _s in _row:
        _Q[_i, _j, _k] = _s


def qmul(p, q):
    left, right = np.einsum("ijk,...j->...ik", _Q, p.v), np.einsum("ijk,...k->...ij", _Q, q.v)
    return Dual((left @ q.v[..., None])[..., 0], left @ q.d + right @ p.d)


def qnorm(q):
    n = np.linalg.norm(q.v, axis=-1, keepdims=True)
    u = q.v / n
    return Dual(u, (q.d - u[..., None] * (u[..., None, :] @ q.d)) / n[..., None])


_M = np.zeros((9, 4, 4))                                      # rotation matrix: R_a = q M[a] q + identity, for a unit quaternion
for _a, _terms in enumerate([[(2, 2, -2), (3, 3, -2)], [(1, 2, 2), (0, 3, -2)], [(1, 3, 2), (0, 2, 2)], [(1, 2, 2), (0, 3, 2)], [(1, 1, -2), (3, 3, -2)],
                             [(2, 3, 2), (0, 1, -2)], [(1, 3, 2), (0, 2, -2)], [(2, 3, 2), (0, 1, 2)], [(1, 1, -2), (2, 2, -2)]]):
    for _i, _j, _s in _terms:
        _M[_a, _i, _j] += _s / 2
        _M[_a, _j, _i] += _s / 2
_M, _I = _M.reshape(36, 4), np.eye(3).ravel()


def qmat(q):
    s = q.v.shape[:-1]
    A = (_M @ q.v[..., None]).reshape(s + (9, 4))
    d = 2 * (A @ q.d)
    return Dual(((A @ q.v[..., None])[..., 0] + _I).reshape(s + (3, 3)), d.reshape(s + (3, 3, d.shape[-1])))


def matvec(R, v):                                             # R (..., 3, 3) times v (..., 3)
    return Dual((R.v @ v.v[..., None])[..., 0], R.v @ v.d + (R.d * v.v[..., None, :, None]).sum(-2))


def spin(w, h):                                               # small rotation: w rad/s for h seconds; w may hold many steps
    half = w * h * .5
    return qnorm(Dual(np.concatenate([np.ones(half.v.shape[:-1] + (1,)), half.v], -1), np.concatenate([np.zeros(half.d.shape[:-2] + (1, half.d.shape[-1])), half.d], -2)))


# ---------- plain helpers ----------
def _mulq(a, b):
    return np.einsum("ijk,...j,...k->...i", _Q, np.asarray(a, float), np.asarray(b, float))


def _conj(q):
    return np.asarray(q, float) * [1, -1, -1, -1]


def _axisq(axis, angle):
    return np.concatenate([[np.cos(angle / 2)], np.sin(angle / 2) * np.asarray(axis, float)])


def _matq(q):
    q = np.asarray(q, float)
    A = (_M @ q[..., None]).reshape(q.shape[:-1] + (9, 4))
    return ((A @ q[..., None])[..., 0] + _I).reshape(q.shape[:-1] + (3, 3))


def _camq(tilt):                                              # camera (x left, y up, z forward) to world
    return _mulq(_axisq([0, 0, 1], np.pi), _mulq(_axisq([1, 0, 0], np.pi / 2), _axisq([1, 0, 0], tilt)))


def _rotvec(a, b):
    q = _mulq(b, _conj(a))
    q = -q if q[0] < 0 else q
    s = np.linalg.norm(q[1:])
    return q[1:] * (2 * np.arctan2(s, q[0]) / s if s > 1e-9 else 0)


HAND_LENGTH, HAND_RADIUS, NEAR, DEPTH, MIN_STATIC, DEEP = .4, .04, .08, .5, .02, 10.0
RING = np.array([[np.cos(i * np.pi / 4), np.sin(i * np.pi / 4)] for i in range(8)])
CORNERS = np.array([[.5 if i & 1 else -.5, .5 if i & 2 else -.5, .5 if i & 4 else -.5] for i in range(8)])
SURFACE = np.array(CORNERS.tolist() + [p for a in (-.25, 0, .25) for b in (-.25, 0, .25) for c in (-.5, .5) for p in ([c, a, b], [a, c, b], [a, b, c])])
G, KP, KV, FRICTION, DAMPING, HELD, EPS, SLIP, CORNER_GAIN = 9.81, 500, 5, 10, .5, 100, 1e-3, .015, 13 / 4
WEIGHTS = dict(hand=1.0, object=10.0, static=2.0, grasp=1e4, stable=100.0, speed=.1, start=.1)


def intrinsics(clip):
    w, h, c = clip["width"], clip["height"], clip.get("camera") or {}
    if "fx" in c:
        return c["fx"], c.get("fy", c["fx"]), c.get("cx", w / 2), c.get("cy", h / 2)
    if "fov" in c:
        f = max(w, h) / (2 * np.tan(np.radians(c["fov"]) / 2))
        return f, f, w / 2, h / 2
    return w / (2 * np.tan(np.radians(40))), h / (2 * np.tan(np.radians(30))), w / 2, h / 2    # the paper's fixed field of view


# ---------- what the camera sees ----------
def _corners(pos, R, size):                                   # (..., 8, 3)
    C = R * size[..., None, :]
    return Dual(pos.v[..., None, :] + CORNERS @ np.swapaxes(C.v, -1, -2), pos.d[..., None, :, :] + np.einsum("cj,...ijp->...cip", CORNERS, C.d))


def _rims(pos, R):                                            # forearm cylinder, fingertip rim first
    L = np.array([[a * HAND_RADIUS, b * HAND_RADIUS, z] for z in (0, HAND_LENGTH) for a, b in RING])
    return Dual(pos.v[..., None, :] + L @ np.swapaxes(R.v, -1, -2), pos.d[..., None, :, :] + np.einsum("cj,...ijp->...cip", L, R.d))


def _tocam(cam, p):                                           # world points to camera points
    s, c, z = cam
    dz = p[..., 2] - z
    return stack([-p[..., 0], p[..., 1] * s + dz * c, p[..., 1] * c - dz * s], -1)


def _extent(K, pts, rims):                                    # bounding boxes (N, 4) and which are valid
    fx, fy, cx, cy = K
    if rims:                                                  # cut a forearm that passes the lens at the near plane
        a, b = pts[:, :8], pts[:, 8:]
        ok = ~((a.v[..., 2] < NEAR) & (b.v[..., 2] < NEAR)).any(1)
        gap = a[..., 2] - b[..., 2]
        gap = Dual(np.where(np.abs(gap.v) < 1e-9, 1e-9, gap.v), gap.d)
        t = (a[..., 2] - NEAR) / gap
        cut = a + (b - a) * t[..., None]
        pts = Dual(np.concatenate([np.where((a.v[..., 2] < NEAR)[..., None], cut.v, a.v), np.where((b.v[..., 2] < NEAR)[..., None], cut.v, b.v)], 1),
                   np.concatenate([np.where((a.v[..., 2] < NEAR)[..., None, None], cut.d, a.d), np.where((b.v[..., 2] < NEAR)[..., None, None], cut.d, b.d)], 1))
    else:
        ok = (pts.v[..., 2] >= NEAR).all(1)
    z = Dual(np.maximum(pts.v[..., 2], NEAR * .999), pts.d[..., 2, :])
    u, v = pts[..., 0] / z * -fx + cx, pts[..., 1] / z * -fy + cy
    n = np.arange(len(u.v))
    return stack([u[n, u.v.argmin(1)], v[n, v.v.argmin(1)], u[n, u.v.argmax(1)], v[n, v.v.argmax(1)]], -1), ok


def _boxloss(b, ok, ref, seen, ignore, W, H, avg):            # 1 - IoU + normalised centre distance; hidden things should project outside the image
    P = b.d.shape[-1]
    inside = (b.v[:, 2] > 0) & (b.v[:, 0] < W) & (b.v[:, 3] > 0) & (b.v[:, 1] < H)
    lim = const(np.broadcast_to([0, 0, W, H], b.v.shape), P)
    q = where(np.stack([b.v[:, 0] < 0, b.v[:, 1] < 0, b.v[:, 2] > W, b.v[:, 3] > H], -1) & inside[:, None], lim, b)
    area = (q[:, 2] - q[:, 0]) * (q[:, 3] - q[:, 1])
    r = const(ref, P)
    cx, cy = (q[:, 0] + q[:, 2]) * .5 - (ref[:, 0] + ref[:, 2]) / 2, (q[:, 1] + q[:, 3]) * .5 - (ref[:, 1] + ref[:, 3]) / 2
    dw = where(q.v[:, 2] > ref[:, 2], q[:, 2], r[:, 2]) - where(q.v[:, 0] < ref[:, 0], q[:, 0], r[:, 0])
    dh = where(q.v[:, 3] > ref[:, 3], q[:, 3], r[:, 3]) - where(q.v[:, 1] < ref[:, 1], q[:, 1], r[:, 1])
    far = (cx.sq() + cy.sq()) / (dw.sq() + dh.sq() + 1e-12)
    iw = where(q.v[:, 2] < ref[:, 2], q[:, 2], r[:, 2]) - where(q.v[:, 0] > ref[:, 0], q[:, 0], r[:, 0])
    ih = where(q.v[:, 3] < ref[:, 3], q[:, 3], r[:, 3]) - where(q.v[:, 1] > ref[:, 1], q[:, 1], r[:, 1])
    I = iw * ih
    U = area - I + (ref[:, 2] - ref[:, 0]) * (ref[:, 3] - ref[:, 1])
    meet = inside & (iw.v > 0) & (ih.v > 0)
    U = Dual(np.where(meet, U.v, 1.0), U.d)
    L = where(meet, far + 1 - I / U, far + 1)
    zero = const(np.zeros(len(ref)), P)
    L = where(seen, L, where(inside, area * (1 / avg), zero))
    L = where(ok, L, const(np.where(seen, 1.0, 0.0), P))
    return where(ignore, zero, L)


# ---------- approximate physics ----------
def _sdf(p, pos, R, size):                                    # signed distance to a box: largest of the six plane distances
    r = p - pos
    l = Dual(r.v @ R.v, R.v.T @ r.d + (R.d * r.v[:, None, None]).sum(0))
    q = np.concatenate([-l.v, l.v]) - np.tile(size.v, 2) / 2
    k = int(q.argmax())
    i, s = k % 3, -1 if k < 3 else 1
    return Dual(q[k], s * l.d[i] - size.d[i] / 2)


def _level(p, q, tip, g, size, slack):                        # negative while the hand has the object, plain numbers only
    return max(-float(g), float((np.abs((tip - p) @ _matq(q)) - size / 2).max()) - slack)


def _contacts(p, v, w, C, sta):                               # summed contact impulses on the object: force and torque
    F = T = None

    def push(r, dist, n, gain):
        nonlocal F, T
        vel = v[None] + cross(w[None], r)
        vn = vel[:, 2] if n is None else (vel * n).sum(-1)
        mag = dist * -KP - where(vn.v < 0, vn, const(np.zeros(len(vn.v)), vn.d.shape[-1])) * KV
        k = mag.v > 0
        if not k.any():
            return
        mag, r, vel, vn = mag[k], r[k], vel[k], vn[k]
        if n is None:
            f = stack([vel[:, 0] * -FRICTION, vel[:, 1] * -FRICTION, mag], -1)
        else:
            m = n[k]
            f = m * mag[:, None] - (vel - m * vn[:, None]) * FRICTION
        f, t = (f * gain).sum(0), (cross(r, f) * gain).sum(0)
        F, T = (f, t) if F is None else (F + f, T + t)

    r = CORNERS @ C.v.T
    z = p.v[2] + r[:, 2]
    k = -KP * z - KV * np.minimum(v.v[2] + w.v[0] * r[:, 1] - w.v[1] * r[:, 0], 0) > 0
    if k.any():
        a = Dual(r[k], np.einsum("cj,ijp->cip", CORNERS[k], C.d))
        push(a, a[:, 2] + p[2], None, CORNER_GAIN)
    if sta is not None:
        sp, sz, cs, sn = sta
        r = SURFACE @ C.v.T
        d = p.v + r - sp.v
        lx, ly, z = cs.v * d[:, 0] + sn.v * d[:, 1], -sn.v * d[:, 0] + cs.v * d[:, 1], p.v[2] + r[:, 2]
        q = np.stack([-lx - sz.v[0] / 2, lx - sz.v[0] / 2, -ly - sz.v[1] / 2, ly - sz.v[1] / 2, z - sz.v[2]], -1)
        face, best = q.argmax(-1), q.max(-1)
        for f in np.unique(face[best < .02]):
            k = (best < .02) & (face == f)
            a = Dual(r[k], np.einsum("cj,ijp->cip", SURFACE[k], C.d))
            P, m, n0 = a + p, int(k.sum()), p.d.shape[-1]
            if f == 4:
                n, dist = const(np.tile([0.0, 0, 1], (m, 1)), n0), P[:, 2] - sz[2]
            else:
                g = 1 if f % 2 else -1
                ax, ay = (cs * g, sn * g) if f < 2 else (sn * -g, cs * g)
                n = stack([ax, ay, const(0.0, n0)])
                n = Dual(np.tile(n.v, (m, 1)), np.tile(n.d, (m, 1, 1)))
                dist = (P[:, 0] - sp[0]) * ax + (P[:, 1] - sp[1]) * ay - sz[0 if f < 2 else 1] * .5
            push(a, dist, n, 1.0)
    return F, T


def _advance(st, hand, h, size, sta):                         # one step of h seconds; hand: (tip before, tip after, rotation over the step)
    p, q, v, w, held, rest = st
    n = p.d.shape[-1]
    F, T = _contacts(p, v, w, qmat(q) * size, sta)

    def vel(x, imp, acc, drag):
        s = const(np.zeros(3), n) if imp is None else imp
        return (x + (s + acc) * h) / (h * drag + 1)
    if held:
        v, w = vel(v, F, 0.0, HELD), vel(w, T, 0.0, HELD)
        p0, p1, dq = hand
        return p1 + matvec(qmat(dq), p - p0) + v * h, qnorm(qmul(spin(w, h), qmul(dq, q))), v, w, True, 0
    v0 = v.v
    v, w = vel(v, F, np.array([0, 0, -G]), DAMPING), vel(w, T, 0.0, DAMPING)
    still = F is not None and np.linalg.norm(v.v) < 2e-3 and np.linalg.norm(w.v) < 6e-3 and np.linalg.norm(v.v - v0) < 1e-3
    return p + v * h, qnorm(qmul(spin(w, h), q)), v, w, False, rest + 1 if still else 0


def _spline(K, T, t):                                         # natural cubic spline: value at t of the curve through each unit vector
    h = T / (K - 1)
    A, B = np.eye(K), np.zeros((K, K))
    for i in range(1, K - 1):
        A[i, i - 1:i + 2] = 1, 4, 1
        B[i, i - 1:i + 2] = 6 / h ** 2, -12 / h ** 2, 6 / h ** 2
    M = np.linalg.solve(A, B)
    i = int(np.clip(np.floor(t / h), 0, K - 2))
    u = t / h - i
    e = np.eye(K)
    return (1 - u) * e[i] + u * e[i + 1] + h * h / 6 * (((1 - u) ** 3 - (1 - u)) * M[i] + (u ** 3 - u) * M[i + 1])


class _Schedule:
    def __init__(self, N, fps, K, sub, roll):
        self.N, self.K, self.T, self.sub, self.dt = N, K, (N - 1) / fps, sub, 1 / (fps * sub)
        self.steps, self.roll = (N - 1) * sub, round(roll * fps * sub)
        f = lambda t: _spline(K, self.T, t)
        self.vel = np.array([(f(k * self.dt) + 4 * f((k + .5) * self.dt) + f((k + 1) * self.dt)) / 6 for k in range(self.steps)])
        self.pos = np.concatenate([np.zeros((1, K)), np.cumsum(self.vel, 0) * self.dt])


def _simulate(par, S, loose):
    op, oq, size, hp, hq, hg, Y, st = par
    n, h = op.d.shape[-1], const(S.dt, op.d.shape[-1])
    HP = Dual(hp.v + S.pos @ Y.v[:, :3], hp.d + np.einsum("kj,jcp->kcp", S.pos, Y.d[:, :3]))
    HG = Dual(hg.v + S.pos @ Y.v[:, 6], hg.d + S.pos @ Y.d[:, 6])
    WV = Dual(S.vel @ Y.v[:, :3], np.einsum("kj,jcp->kcp", S.vel, Y.d[:, :3]))
    WW = Dual(S.vel @ Y.v[:, 3:6], np.einsum("kj,jcp->kcp", S.vel, Y.d[:, 3:6]))
    HQ, DQ = [hq], spin(WW, h[None, None])
    for k in range(S.steps):
        HQ.append(qmul(DQ[k], HQ[-1]))
    sta = None
    if st is not None:
        a = st["yaw"]
        sta = st["p"], st["size"], Dual(np.cos(a.v), -np.sin(a.v) * a.d), Dual(np.sin(a.v), np.cos(a.v) * a.d)

    def signal(p, q, tip, g, held):
        d = _sdf(tip, p, qmat(q), size) - (SLIP if held else 0)
        return -g if -g.v > d.v else d
    c = _corners(op, qmat(oq), size)
    low = c[int(c.v[:, 2].argmin()), 2]
    if low.v < 0:
        op = op - stack([const(0.0, n), const(0.0, n), low])
    zero, still = const(np.zeros(3), n), const([1.0, 0, 0, 0], n)
    s = (op, oq, zero, zero, bool(signal(op, oq, hp, hg, False).v < 0), 0)
    start, frames, events, asleep = s, [], [], [None]

    def go(s, hw, dq, ha, hb, ga, gb, wv, t):
        if not s[4] and s[5] > 6:                             # asleep on a surface: nothing moves until the hand takes it
            if asleep[0] is None:
                asleep[0] = _matq(s[1].v)
            l = np.abs((hb.v - s[0].v) @ asleep[0]) - size.v / 2
            if max(-gb.v, l.max()) > -EPS:
                return s
        else:
            asleep[0] = None
        held = s[4]
        nx = _advance(s, (ha, hb, dq), h, size, None if loose and held else sta)
        thr, y = EPS if held else -EPS, _level(nx[0].v, nx[1].v, hb.v, gb.v, size.v, SLIP if held else 0)
        if (y > thr) if held else (y < thr):                  # taken or let go inside this step: find when, so gradients see the timing
            x, y = signal(s[0], s[1], ha, ga, held), signal(nx[0], nx[1], hb, gb, held)
            d = y - x
            al = const(0.0, n) if abs(d.v) < 1e-9 or ((x.v > thr) if held else (x.v < thr)) else (thr - x) / d
            he, pe, qe = ha + (hb - ha) * al, s[0] + (nx[0] - s[0]) * al, qnorm(s[1] + (nx[1] - s[1]) * al)
            v, w = (wv + cross(hw, pe - he), hw) if held else (zero, zero)
            events.append((float(t + al.v * S.dt), not held))
            s = (pe, qe, v, w, not held, 0)
            left = al * -S.dt + S.dt
            nx = _advance(s, (he, hb, spin(hw, left)), left, size, None if loose and not held else sta) if left.v > 1e-7 else s
        return nx
    for k in range(S.roll):
        s = go(s, zero, still, HP[0], HP[0], HG[0], HG[0], zero, -(S.roll - k) * S.dt)
    for k in range(S.steps + 1):
        if k % S.sub == 0:
            frames.append(s)
        if k < S.steps:
            s = go(s, WW[k], DQ[k], HP[k], HP[k + 1], HG[k], HG[k + 1], WV[k], k * S.dt)
    for k in range(S.roll):
        s = go(s, zero, still, HP[-1], HP[-1], HG[-1], HG[-1], zero, S.T + k * S.dt)
    return dict(frames=frames, start=start, end=s, events=events, tips=HP, quats=HQ, grip=HG)


# ---------- fitting ----------
class _Adam:                                                  # step halving with a return to the best point on a plateau, as in the original
    def __init__(self, x, lr, patience, limit=np.inf, memory=.999):
        self.x, self.lr, self.patience, self.limit, self.b = x, lr, patience, limit, memory
        self.best, self.keep, self.bad = np.inf, x.copy(), 0
        self.zero()

    def zero(self):
        self.m, self.v, self.h, self.t = np.zeros_like(self.x), np.zeros_like(self.x), np.zeros_like(self.x), 0

    def step(self, loss, g):
        g = g * min(1, self.limit / max(np.linalg.norm(g), 1e-12))
        if loss < self.best:
            if loss < self.best * (1 - 1e-4):
                self.bad = -1
            self.best, self.keep = loss, self.x.copy()
        self.t += 1
        self.m += .1 * (g - self.m)
        self.v += (1 - self.b) * (g * g - self.v)
        self.h = np.maximum(self.h, self.v) if self.b > .99 else self.v.copy()
        self.x -= self.lr * self.m / (1 - .9 ** self.t) / (np.sqrt(self.h / (1 - self.b ** self.t)) + 1e-8)
        self.bad += 1
        if self.bad > self.patience:
            self.lr, self.bad = self.lr / 2, 0
            self.x[:] = self.keep
            self.zero()
        return self.lr >= 1e-5


def _filled(rows):                                            # linear interpolation over missing entries, held at the ends
    at = [i for i, r in enumerate(rows) if r is not None]
    a = np.array([rows[i] for i in at], float)
    return np.stack([np.interp(np.arange(len(rows)), at, a[:, k]) for k in range(a.shape[1])], 1)


def _moving(b):
    c = np.array([[(r[0] + r[2]) / 2, (r[1] + r[3]) / 2] for r in b])
    return bool((np.abs(c - c.mean(0)).mean(0) > 5).any())


def prepare(clip):
    F, W, H = clip["frames"], clip["width"], clip["height"]
    N = len(F)
    if N < 6:
        raise ValueError("The clip is too short: at least 6 frames are needed.")
    box = {k: [f.get(k) or None for f in F] for k in ("hand", "object", "static")}
    if not any(box["object"]) or not any(box["hand"]):
        raise ValueError("The hand and the object must each be visible in some frame.")
    contact = np.array([bool(f.get("contact")) for f in F])
    if not contact.any():
        raise ValueError("The hand never touches the object, so there is no motion to learn.")
    on, seen = np.flatnonzero(contact), [b for b in box["object"] if b]
    if _moving(seen[:5]) or not box["object"][0]:             # an object that already moves, or arrives from outside, is in the hand
        contact[:on[0]] = True
    if _moving(seen[-5:]):
        contact[on[-1]:] = True
    c = dict(N=N, W=W, H=H, fps=clip.get("fps", 12), contact=contact, K=intrinsics(clip), box=box, static=any(box["static"]), ref={}, seen={}, ignore={}, avg={})
    for k, b in box.items():
        s = np.array([x is not None for x in b])
        c["seen"][k], c["ref"][k] = s, np.array([x if x else [0, 0, 1, 1] for x in b], float)
        at = np.flatnonzero(s)
        inner = (np.arange(N) > at[0]) & (np.arange(N) < at[-1]) if len(at) else np.zeros(N, bool)
        c["ignore"][k] = ~s & (inner if k != "static" else True)      # missing between two sightings: covered, not out of view
        r = c["ref"][k][s]
        c["avg"][k] = float(((r[:, 2] - r[:, 0]) * (r[:, 3] - r[:, 1])).mean()) if len(r) else 1.0
    return c


def _hand_guess(c):                                           # where the arm enters the picture, and the fingertip end of the hand box
    W, H, B, t = c["W"], c["H"], c["box"]["hand"], max(3, c["W"] * .01)
    b = np.array([x for x in B if x], float)
    d = np.array([(b[:, 2] > W - t).mean() - (b[:, 0] < t).mean(), (b[:, 3] > H - t).mean() - (b[:, 1] < t).mean()])
    if np.linalg.norm(d) < .25:
        both = [(h, o) for h, o in zip(B, c["box"]["object"]) if h and o]
        d = np.sum([[h[0] + h[2] - o[0] - o[2], h[1] + h[3] - o[1] - o[3]] for h, o in both], 0) if both else np.array([1, .5])
    d = d / max(np.linalg.norm(d), 1e-9)
    return _filled([None if x is None else [(x[0] + x[2]) / 2 - d[0] * (x[2] - x[0]) * .4, (x[1] + x[3]) / 2 - d[1] * (x[3] - x[1]) * .4] for x in B]), d


def _turn2(q, r, dq, dr):                                     # (1 - cos angle)^2 between quaternions with its gradients
    s = (q * r).sum(-1)
    a = 2 - 2 * s * s
    return a * a, (-8 * a * s)[:, None] * r, (-8 * a * s)[:, None] * q


def _fit_frames(c, iterations):                               # first pass: each frame on its own, no physics, camera frame
    N, (fx, fy, cx, cy), contact = c["N"], c["K"], c["contact"]
    tips, d = _hand_guess(c)
    ob, full = _filled(c["box"]["object"]), np.array([b for b in c["box"]["object"] if b], float)
    mid = lambda v: np.sort(v)[len(v) // 2]
    sx, sy = np.clip([mid(full[:, 2] - full[:, 0]) * DEPTH / fx, mid(full[:, 3] - full[:, 1]) * DEPTH / fy], .01, .6)
    X = np.zeros((N, 11))
    X[:, 0], X[:, 1], X[:, 2] = -((ob[:, 0] + ob[:, 2]) / 2 - cx) / fx * DEPTH, -((ob[:, 1] + ob[:, 3]) / 2 - cy) / fy * DEPTH, DEPTH
    X[:, 4], X[:, 5], X[:, 6] = -(tips[:, 0] - cx) / fx * DEPTH, -(tips[:, 1] - cy) / fy * DEPTH, DEPTH
    X[:, 7:] = _mulq(_axisq([0, 0, 1], -np.arctan2(-d[1], d[0])), _axisq([0, 1, 0], -np.pi / 2))
    x = np.concatenate([X.ravel(), np.sqrt([sx * .8, sy * .7, min(sx, sy) * .8])])
    opt, rest, M = _Adam(x, 1e-2, 5), ~contact[:-1], max(1, int((~contact[:-1]).sum()))
    E = np.broadcast_to(np.eye(14), (N, 14, 14))
    for _ in range(iterations):
        X, root = x[:-3].reshape(N, 11), x[-3:]
        size = Dual(np.broadcast_to(root, (N, 3)), E[:, 11:]).sq()
        pos, a = Dual(X[:, :3], E[:, :3]), Dual(X[:, 3], E[:, 3])
        z = const(np.zeros(N), 14)
        oq = stack([Dual(np.cos(a.v / 2), (-np.sin(a.v / 2) / 2)[:, None] * a.d), z, z, Dual(np.sin(a.v / 2), (np.cos(a.v / 2) / 2)[:, None] * a.d)], -1)
        tip, hq = Dual(X[:, 4:7], E[:, 4:7]), qnorm(Dual(X[:, 7:11], E[:, 7:11]))
        R = qmat(oq)
        bo, ko = _extent(c["K"], _corners(pos, R, size), False)
        bh, kh = _extent(c["K"], _rims(tip, qmat(hq)), True)
        L = (_boxloss(bo, ko, c["ref"]["object"], c["seen"]["object"], c["ignore"]["object"], c["W"], c["H"], c["avg"]["object"])
             + _boxloss(bh, kh, c["ref"]["hand"], c["seen"]["hand"], c["ignore"]["hand"], c["W"], c["H"], c["avg"]["hand"])) * (1 / N)
        r = tip - pos                                         # fingertips inside the object while it is held
        l = Dual((r.v[:, None, :] @ R.v)[:, 0], np.swapaxes(R.v, 1, 2) @ r.d + (R.d * r.v[:, :, None, None]).sum(1))
        q = stack([l * -1 - size * .5, l - size * .5], 1)
        q = Dual(q.v.reshape(N, 6), q.d.reshape(N, 6, 14))
        s = q[np.arange(N), q.v.argmax(1)]
        L = L + where((s.v > 0) & contact, s.sq() * (1e3 / contact.sum()), const(np.zeros(N), 14))
        loss, g, gs = L.v.sum(), L.d[:, :11].copy(), L.d[:, 11:].sum(0)
        dp, dt = X[1:, :3] - X[:-1, :3], X[1:, 4:7] - X[:-1, 4:7]      # smoothness, and an object that rests when nothing touches it
        k1 = 1e3 / 3 / (N - 1)
        loss += k1 * ((dp ** 2).sum() + (dt ** 2).sum()) + 1e6 / 3 / M * (dp[rest] ** 2).sum()
        gp = 2 * k1 * dp + 2e6 / 3 / M * dp * rest[:, None]
        g[1:, :3] += gp
        g[:-1, :3] -= gp
        g[1:, 4:7] += 2 * k1 * dt
        g[:-1, 4:7] -= 2 * k1 * dt
        e, ga, gb = _turn2(oq.v[1:], oq.v[:-1], None, None)
        w = 1e6 / (N - 1) + 1e9 / M * rest
        loss += (w * e).sum()
        g[1:, 3] += w * (ga * oq.d[1:, :, 3]).sum(1)
        g[:-1, 3] += w * (gb * oq.d[:-1, :, 3]).sum(1)
        e, ga, gb = _turn2(hq.v[1:], hq.v[:-1], None, None)
        loss += 1e6 / (N - 1) * e.sum()
        g[1:, 7:] += 1e6 / (N - 1) * np.einsum("ni,nij->nj", ga, hq.d[1:, :, 7:11])
        g[:-1, 7:] += 1e6 / (N - 1) * np.einsum("ni,nij->nj", gb, hq.d[:-1, :, 7:11])
        sv = root ** 2
        i = 0 if (sv[0] - sv[2]) ** 2 < (sv[1] - sv[2]) ** 2 else 1
        loss += 10 * (sv[i] - sv[2]) ** 2
        gs[i] += 40 * (sv[i] - sv[2]) * root[i]
        gs[2] -= 40 * (sv[i] - sv[2]) * root[2]
        if not opt.step(float(loss), np.concatenate([g.ravel(), gs])):
            break
    X, root = opt.keep[:-3].reshape(N, 11), opt.keep[-3:]
    q = X[:, 7:] / np.linalg.norm(X[:, 7:], axis=1, keepdims=True)
    return dict(op=X[:, :3], oq=np.array([_axisq([0, 0, 1], a) for a in X[:, 3]]), hp=X[:, 4:7], hq=q, size=root ** 2)


def _fit_static(c, first, tilt, iterations):                  # place the object that does not move, level with the table
    fx, fy, cx, cy = c["K"]
    on = np.flatnonzero(c["seen"]["static"])
    z, b = first["op"][:, 2].mean(), c["ref"]["static"][on].mean(0)
    x = np.array([-((b[0] + b[2]) / 2 - cx) / fx * z, -((b[1] + b[3]) / 2 - cy) / fy * z, z, .2, .2, .2])
    pick, opt, R = on[::int(np.ceil(len(on) / 8))], _Adam(x, 1e-2, 5), const(_matq(_conj(_camq(tilt))), 6)
    m, E = len(pick), np.eye(6)
    for _ in range(iterations):
        p, size = Dual(x[:3], E[:3]), Dual(x[3:], E[3:]).sq() + MIN_STATIC
        e, ok = _extent(c["K"], _corners(p, R, size)[None], False)
        e = Dual(np.repeat(e.v, m, 0), np.repeat(e.d, m, 0))
        L = _boxloss(e, np.repeat(ok, m), c["ref"]["static"][pick], np.ones(m, bool), np.zeros(m, bool), c["W"], c["H"], c["avg"]["static"]).mean()
        L = L + (p[2] - z).sq() + (size[1] - size[0]).sq() * DEEP
        if not opt.step(float(L.v), L.d):
            break
    return opt.keep[:3], opt.keep[3:] ** 2 + MIN_STATIC


def _lstsq(A, b):
    return np.linalg.solve(A.T @ A + 1e-6 * np.eye(A.shape[1]), A.T @ b)


def solve(clip, starts=1, frame_iterations=300, iterations=400, loose=100, substeps=8, knots=5, roll=.6, tilt=np.pi / 4, progress=None):
    """Fit hand and object motion to a clip. Returns a dict with the motion, the support, the camera and the misfit.

    Contacts make the fit bumpy, so a tiny change can lead it elsewhere. More starts take longer and keep the best."""
    c, t0 = prepare(clip), time.time()
    N, fps, contact = c["N"], c["fps"], c["contact"]
    first = _fit_frames(c, frame_iterations)
    S, touch = _Schedule(N, fps, knots, substeps, roll), int(contact.argmax())
    cq = _camq(tilt)
    Rc = _matq(cq)
    if c["static"]:
        p, s = _fit_static(c, first, tilt, 400)
        w = Rc @ p
        cz, sta = s[2] / 2 - w[2], [w[0], w[1], 0.0, *np.sqrt(np.maximum(s - MIN_STATIC, 1e-6))]
    else:
        q = _mulq(cq, first["oq"][touch])
        cz, sta = -((Rc @ first["op"][touch])[2] + (CORNERS * first["size"] @ _matq(q).T)[:, 2]).min(), []
    lift = np.array([0, 0, cz])
    wo, wh, qo, qh = first["op"] @ Rc.T + lift, first["hp"] @ Rc.T + lift, _mulq(cq, first["oq"]), _mulq(cq, first["hq"])
    support = dict(position=[sta[0], sta[1], (sta[5] ** 2 + MIN_STATIC) / 2], yaw=0.0, size=(np.array(sta[3:]) ** 2 + MIN_STATIC).tolist()) if sta else None
    plain = dict(hand=dict(position=wh.tolist(), quaternion=qh.tolist()), object=dict(position=wo.tolist(), quaternion=qo.tolist(), size=first["size"].tolist()),
                 support=support, camera=dict(tilt=tilt, height=float(cz)), held=contact.tolist())
    A = np.concatenate([S.pos[::substeps], np.ones((N, 1))], 1)    # start the hand curve from the per-frame fit
    y, Y = _lstsq(A, np.concatenate([wh, np.where(contact, .1, -.1)[:, None]], 1)), np.zeros((knots, 7))
    Y[:, :3], Y[:, 6] = y[:-1, :3], y[:-1, 3]
    Y[:, 3:6] = _lstsq(np.array([_spline(knots, S.T, (i + .5) / fps) for i in range(N - 1)]), np.array([_rotvec(qh[i], qh[i + 1]) * fps for i in range(N - 1)]))
    p0 = wh[0] if contact[0] else wo[touch]
    x = np.concatenate([p0, _mulq(_axisq([1, 0, 0], tilt), qo[0]), np.sqrt(np.maximum(first["size"], 1e-6)), y[-1, :3], qh[0], [y[-1, 3]], Y.ravel(), [tilt, cz], sta])
    P, nY, E = len(x), 18 + 7 * knots, np.eye(len(x))
    basis = np.array([_spline(knots, S.T, i / fps) for i in range(N)])
    x0, k0, state, absent = x.copy(), np.arange(len(x)), dict(loose=False), ~c["seen"]["object"]
    first_touch, free = contact, ~contact

    def build(full=True):
        X = Dual(x.copy(), E)
        el = X[nY]
        cam = Dual(np.sin(el.v), np.cos(el.v) * el.d), Dual(np.cos(el.v), -np.sin(el.v) * el.d), X[nY + 1]
        size, st = X[7:10].sq(), None
        if sta:
            ss = X[nY + 5:nY + 8].sq() + MIN_STATIC
            st = dict(size=ss, yaw=X[nY + 4], p=stack([X[nY + 2], X[nY + 3], ss[2] * .5]))
        YY = Dual(X.v[18:nY].reshape(knots, 7), X.d[18:nY].reshape(knots, 7, P))
        return X, cam, size, st, YY, _simulate((X[:3], qnorm(X[3:7]), size, X[10:13], qnorm(X[13:17]), X[17], YY, st), S, state["loose"])

    def objective():
        X, cam, size, st, YY, sim = build()
        w, fr, parts = WEIGHTS, sim["frames"], {}
        op, oq, ov, ow = (stack([f[k] for f in fr]) for k in range(4))
        at = np.arange(N) * substeps
        tip, grip, hq = sim["tips"][at], sim["grip"][at], stack([sim["quats"][k] for k in at])
        R, sz = qmat(oq), Dual(np.broadcast_to(size.v, (N, 3)), np.broadcast_to(size.d, (N, 3, P)))
        see = lambda k, e, ok: _boxloss(e, ok, c["ref"][k], c["seen"][k], c["ignore"][k], c["W"], c["H"], c["avg"][k]).mean() * w[k]
        parts["object"] = see("object", *_extent(c["K"], _tocam(cam, _corners(op, R, sz)), False))
        parts["hand"] = see("hand", *_extent(c["K"], _tocam(cam, _rims(tip, qmat(hq))), True))
        if st:
            a = st["yaw"] * .5
            z = const(0.0, P)
            q = stack([Dual(np.cos(a.v), -np.sin(a.v) * a.d), z, z, Dual(np.sin(a.v), np.cos(a.v) * a.d)])
            e, ok = _extent(c["K"], _tocam(cam, _corners(st["p"], qmat(q), st["size"])[None]), False)
            parts["static"] = see("static", Dual(np.repeat(e.v, N, 0), np.repeat(e.d, N, 0)), np.repeat(ok, N)) + (st["size"][1] - st["size"][0]).sq() * DEEP
        r = tip - op
        l = Dual((r.v[:, None, :] @ R.v)[:, 0], np.swapaxes(R.v, 1, 2) @ r.d + (R.d * r.v[:, :, None, None]).sum(1))
        q = Dual(np.concatenate([-l.v, l.v], 1) - np.tile(sz.v, 2) / 2, np.concatenate([-l.d, l.d], 1) - np.tile(sz.d, (1, 2, 1)) / 2)
        s = q[np.arange(N), q.v.argmax(1)] + EPS
        g = const(0.0, P)
        for value, on in ((s, contact & (s.v > 0)), (grip, contact & (grip.v < 0))):
            if on.any():
                g = g + value[on].sq().sum() * (w["grasp"] / contact.sum())
        on = free & (grip.v > 0)
        if on.any():
            g = g + grip[on].sq().sum() * (w["grasp"] / free.sum())
        parts["grasp"] = g
        a, b, s0, s1 = fr[0], fr[-1], sim["start"], sim["end"]

        def turned(p, q):
            t = 2 - (p * q).sum().sq() * 2
            return t.sq()
        g = ((s0[0] - a[0]).sq().mean() + (s1[0] - b[0]).sq().mean() + turned(s0[1], a[1]) + turned(s1[1], b[1])) * w["stable"]
        if absent.any():
            g = g + (ov[absent].sq().mean() + ow[absent].sq().mean()) * w["stable"]
        parts["stable"] = g
        vel = Dual(basis @ YY.v[:, :6], np.einsum("kj,jcp->kcp", basis, YY.d[:, :6]))
        parts["speed"] = vel.sq().sum() * (w["speed"] / 3 / N)
        parts["start"] = (X[:3] - a[0]).sq().mean() * w["start"]
        total = const(0.0, P)
        for v in parts.values():
            total = total + v
        return total, {k: float(v.v) for k, v in parts.items()}
    win = None
    for start in range(starts):
        x[:] = x0 + (.004 * np.sin(97 * start + 31 * k0 * k0 + k0) if start else 0)
        opt, best, it = _Adam(x, 5e-3, 10, 20, .98), {}, 0
        state["loose"] = bool(sta) and loose > 0
        while it < iterations:
            if state["loose"] and it >= loose:                    # the path first, then the contacts of a held object with the support
                state["loose"] = False
                x[:] = opt.keep
                opt.best, opt.lr, opt.bad = np.inf, 5e-3, 0
                opt.zero()
            L, parts = objective()
            loss = float(L.v)
            if not np.isfinite(loss):
                x[:] = opt.keep
                opt.lr /= 2
                opt.zero()
                if opt.lr < 1e-5:
                    break
                it += 1
                continue
            if loss < opt.best:
                best = parts
            if progress and it % 20 == 0:
                progress(start * iterations + it, starts * iterations, loss)
            if not opt.step(loss, np.nan_to_num(L.d)):
                if not state["loose"]:
                    break
                it = max(it, loose - 1)
            it += 1
        if win is None or opt.best < win[0]:
            win = float(opt.best), opt.keep.copy(), best, it
    loss, x[:], best, it = win
    state["loose"] = False
    X, cam, size, st, YY, sim = build()
    fr, at = sim["frames"], np.arange(N) * substeps
    out = lambda items: [np.asarray(i.v).tolist() for i in items]
    on = np.flatnonzero(c["seen"]["hand"] | contact)             # outside this range nobody saw the hand, so nothing holds its curve in place
    motion = dict(fps=fps, hand=dict(position=sim["tips"].v[at].tolist(), quaternion=out([sim["quats"][k] for k in at])),
                  object=dict(position=out([f[0] for f in fr]), quaternion=out([f[1] for f in fr]), size=size.v.tolist()),
                  support=dict(position=st["p"].v.tolist(), yaw=float(st["yaw"].v), size=st["size"].v.tolist()) if st else None,
                  held=[bool(f[4]) for f in fr], events=[dict(t=t, held=h) for t, h in sim["events"]], camera=dict(tilt=float(x[nY]), height=float(x[nY + 1])),
                  fine=dict(rate=fps * substeps, position=sim["tips"].v.tolist(), quaternion=out(sim["quats"])), plain=plain, seen=[int(on[0]), int(on[-1])],
                  loss=loss, parts=best, iterations=it, seconds=time.time() - t0)
    return motion


# ---------- output for a robot ----------
def _slerp(a, b, t):
    d = float(a @ b)
    b, d = (-b, -d) if d < 0 else (b, d)
    if d > .9995:
        q = a + t * (b - a)
    else:
        w = np.arccos(min(1, d))
        q = (np.sin((1 - t) * w) * a + np.sin(t * w) * b) / np.sin(w)
    return q / np.linalg.norm(q)


def _quat(R):                                                 # rotation matrix to quaternion
    t = [R[0, 0] + R[1, 1] + R[2, 2], R[0, 0] - R[1, 1] - R[2, 2], R[1, 1] - R[0, 0] - R[2, 2], R[2, 2] - R[0, 0] - R[1, 1]]
    k = int(np.argmax(t))
    a, b, c = R[2, 1] - R[1, 2], R[0, 2] - R[2, 0], R[1, 0] - R[0, 1]
    d, e, f = R[1, 0] + R[0, 1], R[0, 2] + R[2, 0], R[2, 1] + R[1, 2]
    q = np.array([[1 + t[0], a, b, c], [a, 1 + t[1], d, e], [b, d, 1 + t[2], f], [c, e, f, 1 + t[3]]][k])
    return q / np.linalg.norm(q)


def gripper_path(m, rate=0, clearance=.01):
    """The recovered hand as a parallel gripper. Position: the point between the fingertips. Gripper z points out of the
    gripper, along the forearm; y is the axis the fingers close along. A forearm drawn as a cylinder says nothing about its
    own twist, so the twist is chosen once, at the grasp: across the narrowest side of the object the gripper can straddle.
    The path covers the time the hand is in view or holding something, and stays a clearance above the table (metres)."""
    held, hq = m["held"], np.array(m["hand"]["quaternion"])
    N, k0 = len(held), held.index(True) if True in held else 0
    R, a, size = _matq(m["object"]["quaternion"][k0]), -_matq(hq[k0])[:, 2], m["object"]["size"]
    y, best = None, np.inf
    for k in range(3):
        d = R[:, k] @ a
        s = size[k] / max(.2, 1 - abs(d))
        if abs(d) < .8 and s < best:
            y, best = R[:, k] - d * a, s
    y = np.array([-a[1], a[0], 1e-6]) if y is None else y
    y = y / np.linalg.norm(y)
    twist = _mulq(_conj(hq[k0]), _quat(np.stack([np.cross(y, a), y, a], 1)))
    pos, quat, fr = np.array(m["fine"]["position"]), np.array(m["fine"]["quaternion"]), m["fine"]["rate"]
    (first, end), dt = m.get("seen", (0, N - 1)), 1 / (rate or m["fps"])
    n = int((end - first) / m["fps"] * rate + 1e-9) + 1 if rate else end - first + 1
    path, last, peak = [], None, 0.0
    for i in range(n):
        t = first / m["fps"] + i * dt
        f = min(max(t * fr, 0), len(pos) - 1)
        j = min(len(pos) - 2, int(f))
        q = _mulq(_slerp(quat[j], quat[j + 1], f - j), twist)
        q = -q if last is not None and q @ last < 0 else q
        last, h = q, held[0] and not (m["events"] and m["events"][0]["t"] <= 0 and m["events"][0]["held"])
        for e in m["events"]:
            h = e["held"] if e["t"] <= t else h
        p = pos[j] + (f - j) * (pos[j + 1] - pos[j])
        p[2] = max(p[2], clearance)
        peak = max(peak, float(np.linalg.norm(p - path[-1]["position"])) / dt) if path else peak
        path.append(dict(t=round(t, 4), position=np.round(p, 4).tolist(), quaternion=np.round(q / np.linalg.norm(q), 4).tolist(), closed=bool(h)))
    r = lambda v: np.round(v, 4).tolist()
    sup = m["support"]
    return dict(format="gripper-path", units="metres and seconds", frame="x right, y away from the camera, z up, table at z = 0",
                quaternion="w, x, y, z; gripper z points out of the gripper, y is the closing axis", rate=rate or m["fps"], clearance=clearance, peak_speed=round(peak, 4),
                object=dict(size=r(size), start=r(m["object"]["position"][0]), end=r(m["object"]["position"][-1])),
                support=dict(size=r(sup["size"]), position=r(sup["position"]), yaw=round(sup["yaw"], 4)) if sup else None, path=path)


def to_csv(path):
    rows = ["t,x,y,z,qw,qx,qy,qz,closed"] + [",".join(str(v) for v in [r["t"], *r["position"], *r["quaternion"], int(r["closed"])]) for r in path["path"]]
    return "\n".join(rows) + "\n"


# ---------- input ----------
def _boxes(masks):
    out = []
    for m in np.asarray(masks) > 0:
        ys, xs = np.flatnonzero(m.any(1)), np.flatnonzero(m.any(0))
        out.append([float(xs[0]), float(ys[0]), float(xs[-1] + 1), float(ys[-1] + 1)] if m.sum() > 8 else None)
    return out


def guess_contact(hand, obj, width, fps):
    """The hand holds the object from just before the object moves until it stops, as long as the hand is near."""
    near = [h is not None and o is not None and max(o[0] - h[2], h[0] - o[2], o[1] - h[3], h[1] - o[3]) < width * .03 for h, o in zip(hand, obj)]
    c = [None if o is None else np.array([o[0] + o[2], o[1] + o[3]]) / 2 for o in obj]
    k = max(1, round(fps * .1))
    go = [n and i >= k and i + k < len(c) and c[i - k] is not None and c[i + k] is not None and np.linalg.norm(c[i + k] - c[i - k]) / (2 * k) * fps > width * .06 for i, n in enumerate(near)]
    on = np.flatnonzero(go)
    return [len(on) > 0 and on[0] - 1 <= i <= on[-1] for i in range(len(near))]


def clip_from_masks(hand, obj, static=None, contact=None, fps=12, camera=None):
    """hand, obj, static: arrays (frames, height, width), nonzero where the thing is visible. The hand mask should include the
    forearm. Bring the clip to about 12 frames a second first. camera: {"fov": degrees across the longer side of the picture}."""
    h, o = _boxes(hand), _boxes(obj)
    s = _boxes(static) if static is not None else [None] * len(o)
    H, W = np.asarray(obj).shape[1:]
    contact = guess_contact(h, o, W, fps) if contact is None else contact
    return dict(fps=fps, width=W, height=H, camera=camera or dict(fov=62),
                frames=[dict(hand=a, object=b, static=e, contact=bool(k)) for a, b, e, k in zip(h, o, s, contact)])


def example():
    """A made-up clip with known motion: a hand slides a 9 cm box 22 cm to the right. Returns (clip, true object positions)."""
    N, W, H, tilt, hgt = 36, 427, 240, .7, .5
    K = intrinsics(dict(width=W, height=H))
    u = np.clip((np.arange(N) - 9) / 16, 0, 1)
    u = u * u * (3 - 2 * u)
    obj = np.stack([-.12 + .22 * u, np.full(N, .42), np.full(N, .045)], 1)
    away = np.clip((9 - np.arange(N)) / 9, 0, 1) + np.clip((np.arange(N) - 26) / 9, 0, 1)
    tip = obj + [.04, 0, .03] + away[:, None] * [.25, -.05, .12]
    q = np.tile(_mulq(_axisq([0, 1, 0], 1.0), _axisq([1, 0, 0], .15)), (N, 1))
    cam = tuple(const(v, 1) for v in (np.sin(tilt), np.cos(tilt), hgt))
    eye = const(np.tile(np.eye(3), (N, 1, 1)), 1)
    bo, _ = _extent(K, _tocam(cam, _corners(const(obj, 1), eye, const(np.full((N, 3), .09), 1))), False)
    bh, _ = _extent(K, _tocam(cam, _rims(const(tip, 1), qmat(const(q, 1)))), True)

    def cut(b):
        b = [max(0, b[0]), max(0, b[1]), min(W, b[2]), min(H, b[3])]
        return [round(float(v), 1) for v in b] if b[2] - b[0] > 2 and b[3] - b[1] > 2 else None
    return dict(fps=12, width=W, height=H, frames=[dict(hand=cut(bh.v[i]), object=cut(bo.v[i]), static=None, contact=9 <= i <= 26) for i in range(N)]), obj


def main(argv):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("clip", nargs="?", help="JSON file in the clip format; leave it out to solve a made-up clip")
    p.add_argument("-o", metavar="PATH", help="write the gripper path to a .csv or .json file")
    p.add_argument("--rate", type=float, default=50, help="path samples per second (50)")
    p.add_argument("--starts", type=int, default=1, help="tries from slightly different starts, the best is kept (1)")
    p.add_argument("--cite", action="store_true", help="print BibTeX for the paper")
    a = p.parse_args(argv)
    if a.cite:
        return print(cite())
    say = lambda *t, **k: print(*t, file=sys.stderr, flush=True, **k)
    if a.clip:
        with open(a.clip) as f:
            clip = json.load(f)
    else:
        say("No clip given: solving a made-up one whose true motion is known.")
        clip = example()[0]
    show = (lambda i, n, loss: say(f"\r  step {i:3d} of up to {n}, misfit {loss:.2f} ", end="")) if sys.stderr.isatty() else None
    m = solve(clip, starts=a.starts, progress=show)
    say(f"\rsolved in {m['seconds']:.0f} s, {m['iterations']} steps, misfit {m['loss']:.2f}. Held in {sum(m['held'])} of {len(m['held'])} frames.")
    path = gripper_path(m, rate=a.rate)
    if a.o:
        with open(a.o, "w") as f:
            f.write(to_csv(path) if a.o.endswith(".csv") else json.dumps(path, indent=1))
        say("wrote", a.o)
    elif a.clip:
        print(json.dumps(path, indent=1))
    else:
        q = np.array(m["object"]["position"])
        say(f"The object really moved 22.0 cm, recovered: {100 * np.linalg.norm(q[-1] - q[0]):.1f} cm. Scale is a guess, so it can differ.")
        print("\n".join(to_csv(path).splitlines()[:6]) + "\n...")


if __name__ == "__main__":
    main(sys.argv[1:])
