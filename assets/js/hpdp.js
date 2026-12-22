/*
  JavaScript port of the reference models in github.com/shubhamdraveriya/Hyperspectral-Payload-Processor
  (model/hpdp_model): CCSDS 123.0-B-2 at the project's default settings, space packets, AOS frames,
  Reed-Solomon (255,223) I=4, randomizer, sync markers and frame sync.
  tools/hpdp/check.py compares every stage with the Python model, byte for byte.
*/

// ---------- CCSDS 123.0-B-2: P=3, full prediction, wide neighbour sums, omega=13, R=32, BIP order ----------
const P = 3, OM = 13, UMAX = 18, VMIN = -1, VMAX = 3, TINC = 6, G0 = 1, GSTAR = 6;
const WMIN = -(1 << (OM + 2)), WMAX = (1 << (OM + 2)) - 1;

// Shared by both directions: visit(z, t, code) gets the prediction and must return the sample.
function predictor(nx, ny, nz, D, sample) {
  const n = nx * ny, smax = 2 ** D - 1, smid = 2 ** (D - 1);
  const rep = Array.from({ length: nz }, () => new Int32Array(n));
  const cen = Array.from({ length: nz }, () => new Int32Array(n));
  const W = new Float64Array(nz * 6), u = new Float64Array(6);
  for (let z = 0; z < nz; z++) for (let i = 0, w = 7 << (OM - 3); i < Math.min(z, P); i++, w = Math.floor(w / 8)) W[z * 6 + 3 + i] = w;
  const two = 2 ** (OM + 1), top = smax * 2 * two + two;
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const t = y * nx + x;
    for (let z = 0; z < nz; z++) {
      const r = rep[z];
      if (t === 0) { r[0] = sample(z, 0, x, y, z ? 2 * rep[z - 1][0] : 2 * smid, smax); continue; }
      let sig;
      if (y === 0) sig = 4 * r[t - 1];
      else if (x === 0) sig = 2 * (r[t - nx] + r[t - nx + 1]);
      else sig = r[t - 1] + r[t - nx - 1] + r[t - nx] + (x < nx - 1 ? r[t - nx + 1] : r[t - nx]);
      if (y > 0) {
        u[0] = 4 * r[t - nx] - sig;
        u[1] = x ? 4 * r[t - 1] - sig : u[0];
        u[2] = x ? 4 * r[t - nx - 1] - sig : u[0];
      } else u[0] = u[1] = u[2] = 0;
      const pz = Math.min(z, P), o = z * 6;
      let d = W[o] * u[0] + W[o + 1] * u[1] + W[o + 2] * u[2];
      for (let i = 0; i < pz; i++) d += W[o + 3 + i] * (u[3 + i] = cen[z - 1 - i][t]);
      let hr = ((d + (sig - 4 * smid) * 2 ** OM) | 0) + smid * 2 * two + two; // |0 is the 32-bit register wrap
      hr = hr < 0 ? 0 : hr > top ? top : hr;
      const dbl = Math.floor(hr / two);
      const s = (r[t] = sample(z, t, x, y, dbl, smax));
      cen[z][t] = 4 * s - sig;
      const sgn = 2 * s - dbl >= 0 ? 1 : -1;
      const rho = Math.max(VMIN, Math.min(VMIN + ((t - nx) >> TINC), VMAX)) + D - OM;
      for (let i = 0; i < 3 + pz; i++) {
        const v = u[i] * sgn;
        const inc = rho >= 0 ? (v + (1 << rho)) >> (rho + 1) : (v * (1 << -rho) + 1) >> 1;
        const w = W[o + i] + inc;
        W[o + i] = w < WMIN ? WMIN : w > WMAX ? WMAX : w;
      }
    }
  }
}

function coder(nz, D) {
  const K = Math.min(7, D - 2), g1 = 1 << G0, limit = (1 << GSTAR) - 1;
  const count = new Int32Array(nz).fill(g1), acc = new Int32Array(nz).fill((((3 << (K + 6)) - 49) * g1) >> 7);
  return {
    k(z) {
      const g = count[z], th = acc[z] + ((49 * g) >> 7);
      if (2 * g > th) return 0;
      let k = 1;
      while (k < D - 2 && g * 2 ** (k + 1) <= th) k++;
      return k;
    },
    update(z, v) {
      if (count[z] < limit) { acc[z] += v; count[z]++; }
      else { acc[z] = (acc[z] + v + 1) >> 1; count[z] = (count[z] + 1) >> 1; }
    },
  };
}

function header(nx, ny, nz, D) {
  const f = [[0, 8], [nx, 16], [ny, 16], [nz, 16], [0, 3], [D % 16, 4], [0, 1], [nz, 16], [0, 2], [1, 3], [0, 11],
    [0, 2], [P, 4], [0, 2], [0, 2], [32, 6], [OM - 4, 4], [TINC - 4, 4], [VMIN + 6, 4], [VMAX + 6, 4], [0, 8],
    [UMAX, 5], [GSTAR - 4, 3], [G0, 3], [Math.min(7, D - 2), 4], [0, 1]];
  const bits = f.map(([v, w]) => v.toString(2).padStart(w, "0")).join("");
  return Uint8Array.from(bits.match(/.{8}/g), (b) => parseInt(b, 2));
}

/** Samples in BIP order (y, x, band). */
export function compress(s, nx, ny, nz, D) {
  const out = new Uint8Array(s.length * 5 + 64);
  const head = header(nx, ny, nz, D);
  out.set(head);
  let at = head.length, buf = 0, nb = 0;
  const put = (v, w) => {
    while (w > 0) {
      const take = Math.min(w, 8 - nb);
      buf = (buf << take) | ((v >>> (w - take)) & ((1 << take) - 1));
      nb += take; w -= take;
      if (nb === 8) { out[at++] = buf; buf = nb = 0; }
    }
  };
  const c = coder(nz, D);
  predictor(nx, ny, nz, D, (z, t, x, y, dbl, smax) => {
    const v = s[t * nz + z], sh = dbl >> 1, q = v - sh, aq = Math.abs(q), th = Math.min(sh, smax - sh);
    const sg = dbl & 1 ? -q : q;
    const m = aq > th ? aq + th : sg >= 0 ? 2 * aq : 2 * aq - 1;
    if (t === 0) put(m, D);
    else {
      const k = c.k(z), hi = m >> k;
      if (hi < UMAX) { put(0, hi); put(1, 1); put(m & ((1 << k) - 1), k); }
      else { put(0, UMAX); put(m, D); }
      c.update(z, m);
    }
    return v;
  });
  if (nb) put(0, 8 - nb);
  return out.slice(0, at);
}

/** Tolerates damaged input: it reads zeros past the end and clamps, so errors show up as wrong samples. */
export function decompress(data) {
  const u16 = (i) => (data[i] << 8) | data[i + 1];
  const nx = u16(1), ny = u16(3), nz = u16(5), D = ((data[7] >> 1) & 15) || 16;
  const want = header(nx, ny, nz, D);
  if (want.some((b, i) => b !== data[i])) throw new Error("unexpected image header");
  const out = new Uint16Array(nx * ny * nz), c = coder(nz, D);
  let pos = want.length * 8;
  const bit = () => ((data[pos >> 3] ?? 0) >> (7 - (pos++ & 7))) & 1;
  const read = (w) => { let v = 0; while (w--) v = v * 2 + bit(); return v; };
  predictor(nx, ny, nz, D, (z, t, x, y, dbl, smax) => {
    let m;
    if (t === 0) m = read(D);
    else {
      const k = c.k(z);
      let hi = 0;
      while (hi < UMAX && !bit()) hi++;
      m = hi === UMAX ? read(D) : hi * 2 ** k + read(k);
      c.update(z, m);
    }
    const sh = dbl >> 1, th = Math.min(sh, smax - sh);
    let q;
    if (m > 2 * th) q = th === sh ? m - th : th - m;
    else { q = m & 1 ? -((m + 1) >> 1) : m >> 1; if (dbl & 1) q = -q; }
    return (out[t * nz + z] = Math.max(0, Math.min(smax, sh + q)));
  });
  return { nx, ny, nz, samples: out };
}

// ---------- Space packets and AOS frames ----------
const SCID = 0x42, VCID = 1, APID = 0x100, MAXDATA = 2048, ZONE = 884, FRAME = 892, IDLE = 0x7ff;

function packet(apid, flags, seq, body, secondary) {
  const p = new Uint8Array(6 + body.length), v = new DataView(p.buffer);
  v.setUint16(0, (secondary << 11) | apid);
  v.setUint16(2, (flags << 14) | (seq & 0x3fff));
  v.setUint16(4, body.length - 1);
  p.set(body, 6);
  return p;
}

/** One compressed scene -> AOS frames; `st` carries the packet and frame counters between scenes. */
export function frames(payload, id, timestamp, st) {
  const parts = [], starts = [];
  let len = 0;
  const push = (p) => { starts.push(len); parts.push(p); len += p.length; };
  const n = Math.ceil(payload.length / MAXDATA);
  for (let i = 0; i < n; i++) {
    const chunk = payload.subarray(i * MAXDATA, (i + 1) * MAXDATA), b = new Uint8Array(8 + chunk.length), v = new DataView(b.buffer);
    v.setUint16(0, id); v.setUint16(2, i); v.setUint32(4, timestamp * 256);
    b.set(chunk, 8);
    push(packet(APID, n === 1 ? 3 : i === 0 ? 1 : i === n - 1 ? 2 : 0, st.seq++, b, 1));
  }
  if (len % ZONE) {
    const room = ZONE - (len % ZONE);
    push(packet(IDLE, 3, 0, new Uint8Array((room >= 7 ? room : room + ZONE) - 6).fill(0x55), 0));
  }
  const all = new Uint8Array(len);
  parts.forEach((p, i) => all.set(p, starts[i]));
  const out = [];
  for (let o = 0; o < len; o += ZONE) {
    const f = new Uint8Array(FRAME), v = new DataView(f.buffer), first = starts.find((s) => s >= o && s < o + ZONE);
    v.setUint16(0, (1 << 14) | (SCID << 6) | VCID);
    v.setUint32(2, st.vc++ * 256);
    v.setUint16(6, first === undefined ? 0x7ff : first - o);
    f.set(all.subarray(o, o + ZONE), 8);
    out.push(f);
  }
  return out;
}

/** AOS frames -> scenes. A gap in the frame count drops data until the next packet start. */
export function deframer(onScene) {
  let expected = null, buf = [], synced = false, cur = null;
  const close = () => { if (cur) onScene(cur); cur = null; };
  const take = (p) => {
    const v = new DataView(p.buffer, p.byteOffset, p.length);
    if ((v.getUint16(0) & 0x7ff) === IDLE || p.length < 14) return;
    const flags = p[2] >> 6, id = v.getUint16(6), index = v.getUint16(8), first = flags === 1 || flags === 3;
    if (first || !cur || cur.id !== id) { close(); cur = { id, next: 0, ok: first, parts: [] }; }
    if (index !== cur.next) cur.ok = false;
    cur.next = index + 1;
    cur.parts.push(p.subarray(14));
    if (flags >= 2) { cur.ended = true; close(); }
  };
  return {
    feed(f) {
      const v = new DataView(f.buffer, f.byteOffset, f.length), w = v.getUint16(0);
      if (w >> 14 !== 1 || ((w >> 6) & 255) !== SCID || (w & 63) !== VCID) return;
      const count = v.getUint32(2) >>> 8;
      if (expected !== null && count !== expected) { buf = []; synced = false; }
      expected = (count + 1) & 0xffffff;
      let zone = f.subarray(8);
      if (!synced) {
        const fhp = v.getUint16(6) & 0x7ff;
        if (fhp === 0x7ff) return;
        zone = zone.subarray(fhp);
        synced = true;
      }
      const all = new Uint8Array(buf.length + zone.length);
      all.set(buf); all.set(zone, buf.length);
      let o = 0;
      while (all.length - o >= 6) {
        const n = ((all[o + 4] << 8) | all[o + 5]) + 7;
        if (all.length - o < n) break;
        take(all.slice(o, o + n));
        o += n;
      }
      buf = all.slice(o);
    },
    end: close,
  };
}

// ---------- Reed-Solomon (255,223), CCSDS dual basis ----------
const N = 255, KK = 223, R = 32, FCR = 112, PRIM = 11;
const EXP = new Uint8Array(512), LOG = new Uint8Array(256), TO = new Uint8Array(256), FROM = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x187; }
const TAL = [0x8d, 0xef, 0xec, 0x86, 0xfa, 0x99, 0xaf, 0x7b];
for (let i = 0; i < 256; i++) { let t = 0; for (let k = 0; k < 8; k++) if (i & (1 << k)) t ^= TAL[7 - k]; TO[i] = t; FROM[t] = i; }
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
const pow = (a, n) => EXP[(LOG[a] * n) % 255];
let GEN = [1];
for (let j = FCR; j < FCR + R; j++) {
  const root = EXP[(PRIM * j) % 255], next = [...GEN, 0];
  for (let i = 1; i < next.length; i++) next[i] ^= mul(GEN[i - 1], root);
  GEN = next;
}
const GL = Uint8Array.from(GEN.slice(1), (g) => LOG[g]);
const ROOT = Array.from({ length: R }, (_, j) => (PRIM * (FCR + j)) % 255);

export function rsEncode(frame) {
  const out = new Uint8Array(1020), rem = new Uint8Array(R + 1);
  out.set(frame);
  for (let j = 0; j < 4; j++) {
    rem.fill(0);
    for (let i = 0; i < KK; i++) {
      const fb = FROM[frame[i * 4 + j]] ^ rem[0];
      for (let k = 0; k < R; k++) rem[k] = rem[k + 1] ^ (fb ? EXP[LOG[fb] + GL[k]] : 0);
    }
    for (let k = 0; k < R; k++) out[FRAME + k * 4 + j] = TO[rem[k]];
  }
  return out;
}

function syndromes(r) {
  const s = new Uint8Array(R);
  for (let j = 0; j < R; j++) { let v = 0; const g = ROOT[j]; for (let i = 0; i < N; i++) v = (v ? EXP[LOG[v] + g] : 0) ^ r[i]; s[j] = v; }
  return s;
}

// Corrects r in place; returns the number of symbols fixed or -1.
function rsFix(r) {
  const s = syndromes(r);
  if (!s.some((v) => v)) return 0;
  let lam = new Uint8Array(R + 1), prev = new Uint8Array(R + 1), L = 0, shift = 1, b = 1;
  lam[0] = prev[0] = 1;
  for (let n = 0; n < R; n++) {
    let d = s[n];
    for (let i = 1; i <= L; i++) d ^= mul(lam[i], s[n - i]);
    if (!d) { shift++; continue; }
    const coef = EXP[LOG[d] + 255 - LOG[b]], next = lam.slice();
    for (let i = shift; i <= R; i++) next[i] ^= mul(coef, prev[i - shift]);
    if (2 * L <= n) { prev = lam; L = n + 1 - L; b = d; shift = 1; } else shift++;
    lam = next;
  }
  if (L > 16) return -1;
  const omega = new Uint8Array(R), hits = [];
  for (let i = 0; i < R; i++) for (let j = 0; j <= Math.min(i, L); j++) omega[i] ^= mul(lam[j], s[i - j]);
  for (let i = 0; i < N; i++) {
    const xi = EXP[(255 * PRIM - PRIM * (N - 1 - i)) % 255];
    let v = 0;
    for (let k = L; k >= 0; k--) v = mul(v, xi) ^ lam[k];
    if (!v) hits.push([i, xi]);
  }
  if (hits.length !== L) return -1;
  for (const [i, xi] of hits) {
    let num = 0, den = 0;
    for (let k = R - 1; k >= 0; k--) num = mul(num, xi) ^ omega[k];
    for (let k = 1; k <= L; k += 2) den ^= mul(lam[k], pow(xi, k - 1));
    if (!den) return -1;
    const x = EXP[255 - LOG[xi]];
    r[i] ^= mul(pow(x, (255 * 112 + 1 - FCR) % 255), num ? EXP[LOG[num] + 255 - LOG[den]] : 0);
  }
  return syndromes(r).some((v) => v) ? -1 : L;
}

/** Codeblock -> { frame or null, fixed }. */
export function rsDecode(block) {
  const frame = new Uint8Array(FRAME), r = new Uint8Array(N);
  let fixed = 0, ok = true;
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < N; i++) r[i] = FROM[block[i * 4 + j]];
    const n = rsFix(r);
    if (n < 0) { ok = false; continue; }
    fixed += n;
    for (let i = 0; i < KK; i++) frame[i * 4 + j] = TO[r[i]];
  }
  return { frame: ok ? frame : null, fixed };
}

// ---------- Randomizer, sync marker, frame sync, noise ----------
export const CADU = 1024;
const ASM = [0x1a, 0xcf, 0xfc, 0x1d];
const PN = new Uint8Array(1020);
for (let i = 0, r = 255; i < 1020; i++) { let b = 0; for (let k = 0; k < 8; k++) { b = (b << 1) | (r >> 7); r = ((r << 1) | ((r ^ (r >> 2) ^ (r >> 4) ^ (r >> 7)) & 1)) & 255; } PN[i] = b; }

export function cadu(block, out, at) {
  out.set(ASM, at);
  for (let i = 0; i < 1020; i++) out[at + 4 + i] = block[i] ^ PN[i];
}

const ones = (v) => { let n = 0; while (v) { n += v & 1; v >>= 1; } return n; };

/** Byte-aligned frame sync: search, verify, lock, and a three-frame flywheel. Yields [position, codeblock]. */
export function* frameSync(s) {
  const err = (p) => { let n = 0; for (let i = 0; i < 4; i++) n += ones(s[p + i] ^ ASM[i]); return n; };
  const block = (p) => { const b = new Uint8Array(1020); for (let i = 0; i < 1020; i++) b[i] = s[p + 4 + i] ^ PN[i]; return b; };
  let p = 0, lock = false, miss = 0;
  while (p + CADU <= s.length) {
    if (!lock) {
      if (err(p) <= 2 && p + 2 * CADU <= s.length && err(p + CADU) <= 2) { yield [p, block(p)]; p += CADU; lock = true; miss = 0; } else p++;
      continue;
    }
    if (err(p) <= 2) miss = 0;
    else if (++miss > 3) { lock = false; miss = 0; p++; continue; }
    yield [p, block(p)];
    p += CADU;
  }
}

/** Flips each bit independently with probability ber. */
export function addNoise(s, ber, rand = Math.random) {
  const out = s.slice(), bits = out.length * 8;
  let flips = 0;
  if (ber > 0) for (let p = -1; ;) {
    p += Math.floor(Math.log(1 - rand()) / Math.log(1 - ber)) + 1;
    if (p >= bits) break;
    out[p >> 3] ^= 128 >> (p & 7);
    flips++;
  }
  return { out, flips };
}
