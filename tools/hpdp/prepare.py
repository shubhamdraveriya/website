#!/usr/bin/env python3
"""Cut the Indian Pines scene for the site and compress it with assets/js/hpdp.js.

    python3 tools/hpdp/prepare.py Indian_pines_corrected.npy Indian_pines_gt.npy

Indian Pines: AVIRIS, 12 June 1992, Purdue University Research Repository,
doi:10.4231/R7RX991C (CC0). 128 x 128 pixels, every second band of the 200 that
remain after the water-absorption bands are removed, cut into 8 scenes of 16 lines.
"""
import pathlib, subprocess, sys, tempfile
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[2]
cube = np.load(sys.argv[1])[:128, 8:136, ::2].astype("<u2")
gt = np.load(sys.argv[2])[:128, 8:136].astype("u1")
assert cube.max() < 1 << 14, cube.max()
out = ROOT / "assets/data"
(out / "labels.bin").write_bytes(gt.tobytes())
with tempfile.TemporaryDirectory() as tmp:
    raw = pathlib.Path(tmp) / "cube.bip"
    raw.write_bytes(cube.tobytes())
    subprocess.run(["node", ROOT / "tools/hpdp/pack.mjs", raw, out / "indian-pines.bin"], check=True)
