#!/usr/bin/env python3
"""Compare assets/js/hpdp.js with the project's Python model, byte for byte.

    python3 tools/hpdp/check.py path/to/Hyperspectral-Payload-Processor
"""
import json, pathlib, struct, subprocess, sys, tempfile
from array import array

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(pathlib.Path(sys.argv[1]) / "model"))
from hpdp_model import ccsds123, channel, framing, pipeline, synth  # noqa: E402
from hpdp_model.formats import Scene  # noqa: E402

data = (ROOT / "assets/data/indian-pines.bin").read_bytes()
n, = struct.unpack_from("<I", data)
site = ccsds123.decompress(data[4:4 + n])  # the Python model must read the file the site ships
scenes = [site] + [f(20, 9, 12, d, seed=3) for d in (8, 12, 14, 16) for f in (synth.hyperspectral, synth.noise, synth.zero, synth.full_scale)]

with tempfile.TemporaryDirectory() as tmp:
    tmp = pathlib.Path(tmp)
    jobs = []
    for i, s in enumerate(scenes):
        bip = array("H", (s.samples[(y * s.nz + z) * s.nx + x] for y in range(s.ny) for x in range(s.nx) for z in range(s.nz)))
        (tmp / f"{i}.bip").write_bytes(bip.tobytes())
        jobs.append([s.nx, s.ny, s.nz, s.depth])
    small = scenes[1:4]
    clean, _, _ = pipeline.satellite(small, None)
    noisy, _ = channel.inject_bit_errors(clean, 2.5e-3, seed=5)
    (tmp / "noisy").write_bytes(noisy)
    (tmp / "jobs.json").write_text(json.dumps(jobs))
    subprocess.run(["node", ROOT / "tools/hpdp/check.mjs", tmp], check=True)
    for i, s in enumerate(scenes):
        assert (tmp / f"{i}.c123").read_bytes() == ccsds123.compress(s), f"compressor differs on scene {i}"
    assert (tmp / "cadus").read_bytes() == clean, "downlink stream differs"
    _, st = pipeline.ground(noisy)
    got = json.loads((tmp / "ground.json").read_text())
    want = {"cadus": st.cadus, "fixed": st.rs_corrected_symbols, "lost": st.rs_uncorrectable}
    assert got == want, (got, want)
print(f"{len(scenes)} compressed images, {len(clean) // 1024} CADUs and a noisy reception match the Python model:", want)
