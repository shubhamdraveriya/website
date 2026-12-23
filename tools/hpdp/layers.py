#!/usr/bin/env python3
"""Colour tiles for the opening scene: false colour, then seven single bands tinted by wavelength.

    python3 tools/hpdp/layers.py Indian_pines_corrected.npy
"""
import pathlib, subprocess, sys
import numpy as np

cube = np.load(sys.argv[1])[:128, 8:136, ::2].astype(float)
wave = [400 + (b - 1) * 9.6 for b in range(1, 220) if not (104 <= b <= 108 or 150 <= b <= 163)][::2]
norm = lambda a, lo, hi: np.clip((a - np.percentile(a, lo)) / (np.percentile(a, hi) - np.percentile(a, lo)), 0, 1)
c = np.stack([norm(cube[:, :, z], 0.3, 99.7) for z in (24, 13, 8)], 2)
grey = (c * [0.35, 0.45, 0.2]).sum(2, keepdims=True)
tiles = [0.05 + 0.9 * (grey + (c - grey) * 0.66)]
for nm, tint in ((470, (.25, .5, 1)), (550, (.25, .95, .55)), (660, (1, .38, .25)), (860, (1, .3, .5)), (1240, (1, .55, .2)), (1650, (.75, .35, 1)), (2200, (.4, .4, 1))):
    z = int(np.argmin([abs(w - nm) for w in wave]))
    v = norm(cube[:, :, z], 1, 99)[..., None]
    tiles.append(np.clip(0.06 + v ** 0.9 * np.array(tint) + v ** 4 * 0.3, 0, 1))
out = pathlib.Path(__file__).resolve().parents[2] / "images/orbit/layers.jpg"
img = (np.concatenate(tiles, 1) * 255).astype("u1")
subprocess.run(["convert", "-size", "1024x128", "-depth", "8", "rgb:-", "-sampling-factor", "4:4:4", "-quality", "92", out], input=img.tobytes(), check=True)
