import fs from "node:fs";
import * as h from "../../assets/js/hpdp.js";
const dir = process.argv[2] + "/", jobs = JSON.parse(fs.readFileSync(dir + "jobs.json"));
const packed = jobs.map(([nx, ny, nz, D], i) => {
  const b = fs.readFileSync(`${dir}${i}.bip`), s = new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  const c = h.compress(s, nx, ny, nz, D), back = h.decompress(c).samples;
  if (back.some((v, k) => v !== s[k])) throw new Error("round trip failed on scene " + i);
  fs.writeFileSync(`${dir}${i}.c123`, c);
  return c;
});
const st = { seq: 0, vc: 0 }, fr = [1, 2, 3].flatMap((i, k) => h.frames(packed[i], k, k * jobs[i][1], st));
const stream = new Uint8Array(fr.length * h.CADU);
fr.forEach((f, i) => h.cadu(h.rsEncode(f), stream, i * h.CADU));
fs.writeFileSync(dir + "cadus", stream);
const g = { cadus: 0, fixed: 0, lost: 0 };
for (const [, block] of h.frameSync(new Uint8Array(fs.readFileSync(dir + "noisy")))) {
  g.cadus++;
  const { frame, fixed } = h.rsDecode(block);
  if (frame) g.fixed += fixed; else g.lost++;
}
fs.writeFileSync(dir + "ground.json", JSON.stringify(g));
