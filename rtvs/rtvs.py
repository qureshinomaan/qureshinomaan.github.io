# SPDX-License-Identifier: MIT
# Copyright (c) 2026 M. Nomaan Qureshi. Licence text: https://qureshinomaan.github.io/rtvs/LICENSE.txt
"""rtvs.py: visual servoing from optical flow, in one NumPy file.

    curl -O https://qureshinomaan.github.io/rtvs/rtvs.py
    python rtvs.py            # servo a simulated camera, print the result
    python rtvs.py --cite     # BibTeX for the paper

    from rtvs import RTVS, from_images
    controller = RTVS()
    points = from_images(flow, depth, fx, fy, cx, cy)   # flow: HxWx2 px, current -> goal
    v = controller.step(*points)                        # [vx vy vz wx wy wz], m/s and rad/s

A compact re-implementation of the controller in Qureshi, Katara, Gupta et al., "RTVS: A
Lightweight Differentiable MPC Framework for Real-Time Visual Servoing", IROS 2021,
https://doi.org/10.1109/IROS51168.2021.9636290. If it helps your work, please cite the paper.

Camera frame: x right, y down, z forward. Any optical flow method and any depth source
will do. On hardware, clip the velocity and add your own safety limits.
"""
import sys

import numpy as np

BIBTEX = """@inproceedings{qureshi2021rtvs,
  author    = {M. Nomaan Qureshi and Pushkal Katara and Abhinav Gupta and Harit Pandya and Y V S Harish and AadilMehdi Sanchawala and Gourav Kumar and Brojeshwar Bhowmick and K. Madhava Krishna},
  title     = {RTVS: A Lightweight Differentiable MPC Framework for Real-Time Visual Servoing},
  booktitle = {2021 IEEE/RSJ International Conference on Intelligent Robots and Systems (IROS)},
  year      = {2021},
  pages     = {3798-3805},
  doi       = {10.1109/IROS51168.2021.9636290}
}"""


def cite():
    return BIBTEX


def interaction_matrix(xy, Z):
    """N points (N,2) and depths (N,) -> (N,2,6): image velocity = L(Z) @ camera velocity (eq. 3)."""
    x, y = np.asarray(xy, float).T
    i, o = 1.0 / np.asarray(Z, float), np.zeros(len(x))
    return np.stack([np.stack([-i, o, x * i, x * y, -(1 + x * x), y], -1),
                     np.stack([o, -i, y * i, 1 + y * y, -x * y, -x], -1)], 1)


def from_images(flow, depth, fx, fy, cx, cy, stride=7):
    """Dense flow (H,W,2, pixels) and depth (H,W, metres) -> normalised xy, Z, flow at every 7th pixel."""
    v, u = np.mgrid[stride // 2:depth.shape[0]:stride, stride // 2:depth.shape[1]:stride]
    v, u = v.ravel(), u.ravel()
    Z, f = depth[v, u], flow[v, u]
    ok = np.isfinite(Z) & (Z > 0) & np.isfinite(f).all(1)
    xy = np.stack([(u + 0.5 - cx) / fx, (v + 0.5 - cy) / fy], 1)
    return xy[ok], Z[ok], (f / [fx, fy])[ok]


def least_squares(xy, Z, flow, h=1.0, damping=1e-4):
    """Closed-form velocity that best explains the flow over horizon h: classical one-step servoing."""
    L = interaction_matrix(xy, Z).reshape(-1, 6)
    return np.linalg.solve(L.T @ L / len(L) + damping * np.eye(6), L.T @ np.ravel(flow) / len(L)) / h


class RTVS:
    """A Gaussian feeds a small network; the network proposes 8 velocities; each is scored by the flow it
    would cause; one Adam step per tick trains the network and the best few refit the Gaussian."""

    def __init__(self, samples=8, elites=3, h=1.0, lr=0.005, layers=(16, 32, 256, 64), reach=3.5, seed=7):
        self.samples, self.elites, self.h, self.lr, self.reach = samples, elites, h, lr, reach
        self.rng, sizes = np.random.default_rng(seed), (6, *layers, 6)
        self.W = [self.rng.normal(0, np.sqrt(2 / m), (m, n)) for m, n in zip(sizes, sizes[1:])]
        self.W[-1] *= 0.3 / np.sqrt(2)
        self.b = [np.zeros(n) for n in sizes[1:]]
        self.m = [np.zeros_like(p) for p in self.W + self.b]
        self.s = [np.zeros_like(p) for p in self.W + self.b]
        self.mu, self.sigma, self.t = np.zeros(6), np.full(6, 0.5), 0

    def step(self, xy, Z, flow):
        L, F = interaction_matrix(xy, Z).reshape(-1, 6), np.ravel(flow)
        size = np.sqrt(np.mean(F ** 2)) + 1e-9          # the network sees a unit-size flow
        A, g = L.T @ L / len(L), L.T @ F / (len(L) * size)
        acts = [self.mu + self.sigma * self.rng.normal(size=(self.samples, 6))]
        for W, b in zip(self.W[:-1], self.b[:-1]):
            acts.append(np.maximum(acts[-1] @ W + b, 0))
        out = 2 / (1 + np.exp(-(acts[-1] @ self.W[-1] + self.b[-1]))) - 1
        loss = self.reach ** 2 * np.einsum("si,ij,sj->s", out, A, out) - 2 * self.reach * out @ g + 1
        d = 2 * (self.reach ** 2 * out @ A - self.reach * g) / self.samples * (1 - out ** 2) / 2
        gW, gb = [], []
        for k in range(len(self.W) - 1, -1, -1):
            gW.insert(0, acts[k].T @ d)
            gb.insert(0, d.sum(0))
            d = d @ self.W[k].T * (acts[k] > 0)
        self.t += 1
        rate = self.lr * np.sqrt(1 - 0.999 ** self.t) / (1 - 0.9 ** self.t)
        for p, q, m, s in zip(self.W + self.b, gW + gb, self.m, self.s):
            m += 0.1 * (q - m)
            s += 0.001 * (q * q - s)
            p -= rate * m / (np.sqrt(s) + 1e-8)
        order = np.argsort(loss)
        best = out[order[:self.elites]]
        self.mu, self.sigma = best.mean(0), np.clip(best.std(0), 0.05, 0.5)
        return out[order[0]] * size * self.reach / self.h


def _rot(w):
    t = np.linalg.norm(w)
    if t < 1e-12:
        return np.eye(3)
    x, y, z = w / t
    K = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(t) * K + (1 - np.cos(t)) * K @ K


def demo(seed=1, dt=1 / 30, controller=None):
    """Servo a camera to a goal view of a random point cloud. Returns (final flow error, seconds)."""
    r = np.random.default_rng(seed)
    z = r.uniform(1.2, 3.5, 300)
    P = np.stack([r.uniform(-1, 1, 300) * z * 0.67, r.uniform(-1, 1, 300) * z * 0.5, z], 1)
    R, p = _rot(r.uniform([-.16, -.16, -.35], [.16, .16, .35])), r.uniform([-.4, -.3, -.5], [.4, .3, .1])
    controller = controller or RTVS(seed=seed)
    for k in range(3000):
        q = (P - p) @ R
        ok = (q[:, 2] > .1) & (np.abs(q[:, 0]) < .59 * q[:, 2]) & (np.abs(q[:, 1]) < .42 * q[:, 2])
        xy, Z = q[ok, :2] / q[ok, 2:], q[ok, 2]
        flow = P[ok, :2] / P[ok, 2:] - xy
        err = np.linalg.norm(flow, axis=1).mean()
        if err < 0.004:
            break
        v = controller.step(xy, Z, flow)
        v = v * min(1, 1.2 / np.linalg.norm(v))
        p, R = p + R @ v[:3] * dt, R @ _rot(v[3:] * dt)
    return err, k * dt


if __name__ == "__main__":
    if "--cite" in sys.argv:
        print(cite())
    else:
        for s in range(1, 6):
            e, t = demo(s)
            print(f"start {s}: flow error {e:.4f} after {t:.1f} s of motion")
        print("\nPaper: https://doi.org/10.1109/IROS51168.2021.9636290   (python rtvs.py --cite for BibTeX)")
