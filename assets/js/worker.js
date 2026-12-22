// Runs the coding chain off the main thread. Messages: {load}, then {send: {ber, rs, run}}.
import * as h from "./hpdp.js";

const NX = 128, NY = 16, NZ = 100, COUNT = 8;
let original, stream, latest = 0;

async function load(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`data: ${res.status}`);
  const file = new Uint8Array(await res.arrayBuffer()), view = new DataView(file.buffer);
  const images = [];
  for (let o = 0; o < file.length;) { const n = view.getUint32(o, true); images.push(file.subarray(o + 4, o + 4 + n)); o += 4 + n; }
  original = new Uint16Array(NX * NY * NZ * COUNT);
  images.forEach((c, i) => original.set(h.decompress(c).samples, i * NX * NY * NZ));
  postMessage({ cube: original, nx: NX, ny: NY * COUNT, nz: NZ, bytes: images.reduce((n, c) => n + c.length, 0) });
  // Satellite side: packets, frames, Reed-Solomon, randomizer, sync markers
  const st = { seq: 0, vc: 0 };
  const fr = images.flatMap((c, i) => h.frames(c, i, i * NY, st));
  stream = new Uint8Array(fr.length * h.CADU);
  fr.forEach((f, i) => h.cadu(h.rsEncode(f), stream, i * h.CADU));
  postMessage({ ready: fr.length });
}

async function send({ ber, rs, run }) {
  latest = run;
  const { out, flips } = h.addNoise(stream, ber), total = stream.length / h.CADU;
  postMessage({ run, start: total, flips });
  const pause = () => new Promise((r) => setTimeout(r));
  const done = [];
  const de = h.deframer((s) => done.push(s));
  let status = [], fixed = 0, lost = 0, good = 0, from = 0;
  const flush = () => {
    if (status.length) postMessage({ run, from, status: Uint8Array.from(status), fixed, lost });
    from += status.length;
    status = [];
  };
  const image = (s) => {
    if (s.id >= COUNT) return;
    const len = s.parts.reduce((n, p) => n + p.length, 0), data = new Uint8Array(len);
    let o = 0;
    for (const p of s.parts) { data.set(p, o); o += p.length; }
    let samples = null, exact = false, wrong = 0;
    // With coding on, an incomplete scene is dropped, as the ground station does. Without it we show the damage.
    if ((s.ok && s.ended) || !rs) {
      try { samples = h.decompress(data).samples; } catch { samples = null; }
      const at = s.id * NX * NY * NZ;
      if (samples) for (let i = 0; i < samples.length; i++) if (samples[i] !== original[at + i]) wrong++;
      exact = !!samples && s.ok && !wrong;
      wrong /= NX * NY * NZ;
    }
    if (exact) good++;
    postMessage({ run, scene: s.id, samples, exact, wrong, good });
  };
  let i = 0;
  for (const [pos, block] of h.frameSync(out)) {
    const at = Math.floor(pos / h.CADU);
    while (from + status.length < at) { status.push(255); lost++; }
    let r;
    if (rs) r = h.rsDecode(block);
    else r = { frame: block.slice(0, 892), fixed: 0 };
    if (r.frame) { fixed += r.fixed; status.push(Math.min(254, r.fixed)); de.feed(r.frame); }
    else { lost++; status.push(255); }
    if (++i % 24 === 0 || done.length) {
      flush();
      while (done.length) image(done.shift());
      await pause();
      if (latest !== run) return;
    }
  }
  de.end();
  while (from + status.length < total) { status.push(255); lost++; }
  flush();
  while (done.length) image(done.shift());
  postMessage({ run, end: true, good, count: COUNT, fixed, lost, flips, total });
}

onmessage = async ({ data }) => {
  try {
    if (data.load) await load(data.load);
    if (data.send) await send(data.send);
  } catch (e) {
    postMessage({ error: String(e) });
  }
};
