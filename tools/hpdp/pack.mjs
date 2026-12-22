// cube.bip -> [uint32 length, CCSDS 123 image] x 8
import fs from "node:fs";
import { compress } from "../../assets/js/hpdp.js";
const [, , src, dst] = process.argv;
const b = fs.readFileSync(src), s = new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
const nx = 128, ny = 16, nz = 100, parts = [];
for (let i = 0; i < 8; i++) {
  const c = compress(s.subarray(i * nx * ny * nz, (i + 1) * nx * ny * nz), nx, ny, nz, 14);
  const n = Buffer.alloc(4);
  n.writeUInt32LE(c.length);
  parts.push(n, c);
}
fs.writeFileSync(dst, Buffer.concat(parts));
console.log("bytes", fs.statSync(dst).size, "bits/sample", ((fs.statSync(dst).size - 32) * 8 / s.length).toFixed(3));
