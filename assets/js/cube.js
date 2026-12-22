// The hyperspectral cube: false-colour image on the front, all bands along the sides.
import * as THREE from "three";

// Dark-to-light ramp for brightness along the sides (one direction, perceptually ordered).
const RAMP = [[6, 4, 18], [52, 14, 82], [120, 28, 109], [186, 54, 85], [237, 105, 37], [251, 180, 60], [252, 246, 190]];
const ramp = (v) => {
  const x = Math.max(0, Math.min(0.9999, v)) * (RAMP.length - 1), i = Math.floor(x), f = x - i;
  return RAMP[i].map((c, k) => c + (RAMP[i + 1][k] - c) * f);
};

export function mount({ canvas, cube, nx, ny, nz, rgb, onPick, reduce }) {
  const at = (x, y, z) => cube[(y * nx + x) * nz + z];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 0, 8.4);

  // Each band scaled to its own 1-99 % range, so dim bands stay visible.
  const lo = [], hi = [];
  for (let z = 0; z < nz; z++) {
    const s = [];
    for (let i = z; i < cube.length; i += nz * 7) s.push(cube[i]);
    s.sort((a, b) => a - b);
    lo.push(s[Math.floor(s.length * 0.01)]);
    hi.push(s[Math.floor(s.length * 0.99)]);
  }
  const peak = Math.max(...hi);
  const make = (w, h, color) => {
    const d = new Uint8Array(w * h * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) d.set([...color(i, j), 255], (j * w + i) * 4);
    const t = new THREE.DataTexture(d, w, h);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  };
  const heat = (v) => ramp((v / peak) ** 0.62);
  const grey = (z) => (i, j) => { const g = Math.max(0, Math.min(1, (at(i, ny - 1 - j, z) - lo[z]) / (hi[z] - lo[z]))) ** 0.8 * 255; return [g, g, g]; };
  const front = make(nx, ny, (i, j) => rgb(i, ny - 1 - j));
  const S = 2.5, DEPTH = 2.0;
  // u runs from the front face (band 0) to the back
  const sides = {
    right: make(nz, ny, (i, j) => heat(at(nx - 1, ny - 1 - j, i))),
    left: make(nz, ny, (i, j) => heat(at(0, ny - 1 - j, i))),
    top: make(nx, nz, (i, j) => heat(at(i, 0, j))),
    bottom: make(nx, nz, (i, j) => heat(at(i, ny - 1, j))),
  };
  const mat = (map) => new THREE.MeshBasicMaterial({ map });
  const group = new THREE.Group();
  scene.add(group);
  const quad = (pts, uv, m) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts.flat(), 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv.flat(), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    m.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(g, m);
    group.add(mesh);
    return mesh;
  };
  const h = S / 2, F = DEPTH / 2, K = -DEPTH / 2;
  const face = quad([[-h, -h, F], [h, -h, F], [h, h, F], [-h, h, F]], [[0, 0], [1, 0], [1, 1], [0, 1]], mat(front));
  const wall = [
    quad([[h, -h, F], [h, -h, K], [h, h, K], [h, h, F]], [[0, 0], [1, 0], [1, 1], [0, 1]], mat(sides.right)),
    quad([[-h, -h, F], [-h, -h, K], [-h, h, K], [-h, h, F]], [[0, 0], [1, 0], [1, 1], [0, 1]], mat(sides.left)),
    quad([[-h, h, F], [h, h, F], [h, h, K], [-h, h, K]], [[0, 0], [1, 0], [1, 1], [0, 1]], mat(sides.top)),
    quad([[-h, -h, F], [h, -h, F], [h, -h, K], [-h, -h, K]], [[0, 0], [1, 0], [1, 1], [0, 1]], mat(sides.bottom)),
  ];
  quad([[-h, -h, K], [h, -h, K], [h, h, K], [-h, h, K]], [[0, 0], [1, 0], [1, 1], [0, 1]], mat(make(nx, ny, grey(nz - 1))));
  const ghost = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(S, S, DEPTH)), new THREE.LineBasicMaterial({ color: "#8b8f9a", transparent: true, opacity: 0.5 }));
  group.add(ghost);
  const pin = new THREE.Group();
  const ring = (a, b, c) => pin.add(new THREE.Mesh(new THREE.RingGeometry(a, b, 32), new THREE.MeshBasicMaterial({ color: c, depthTest: false, side: THREE.DoubleSide })));
  ring(0.05, 0.085, "#000000");
  ring(0.056, 0.078, "#ffffff");
  pin.renderOrder = 5;
  group.add(pin);

  let band = -1, dirty = true, visible = false, yaw = -0.62, pitch = 0.36, ty = yaw, tp = pitch;
  let slice;
  function setBand(z) {
    band = z;
    const cut = z < 0 ? 0 : z / (nz - 1), zf = F - cut * DEPTH;
    const p = face.geometry.attributes.position;
    for (let i = 0; i < 4; i++) p.setZ(i, zf);
    p.needsUpdate = true;
    wall.forEach((w, n) => {
      const q = w.geometry.attributes.position, t = w.geometry.attributes.uv;
      for (const i of n < 2 ? [0, 3] : [0, 1]) { q.setZ(i, zf); n < 2 ? t.setX(i, cut) : t.setY(i, cut); }
      q.needsUpdate = t.needsUpdate = true;
    });
    pin.position.z = zf + 0.004;
    slice?.dispose();
    slice = z < 0 ? null : make(nx, ny, grey(z));
    face.material.map = slice || front;
    dirty = true;
  }
  function setPin(x, y) {
    pin.position.x = ((x + 0.5) / nx - 0.5) * S;
    pin.position.y = (0.5 - (y + 0.5) / ny) * S;
    dirty = true;
  }

  const ray = new THREE.Raycaster(), m = new THREE.Vector2();
  const pick = (e) => {
    const b = canvas.getBoundingClientRect();
    m.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2);
    ray.setFromCamera(m, camera);
    face.geometry.computeBoundingSphere();
    const hit = ray.intersectObject(face)[0];
    if (hit) onPick(Math.min(nx - 1, Math.floor(hit.uv.x * nx)), Math.min(ny - 1, Math.floor((1 - hit.uv.y) * ny)));
  };
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, ty, tp, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) { if (e.pointerType === "mouse") pick(e); return; }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 5) drag.moved = true;
    ty = Math.max(-1.25, Math.min(1.25, drag.ty + dx * 0.008));
    tp = Math.max(-0.9, Math.min(0.9, drag.tp + dy * 0.006));
    dirty = true;
  });
  canvas.addEventListener("pointerup", (e) => { if (drag && !drag.moved) pick(e); drag = null; });
  canvas.addEventListener("pointercancel", () => (drag = null));

  new ResizeObserver(() => {
    const w = canvas.clientWidth, H = canvas.clientHeight;
    renderer.setSize(w, H, false);
    camera.aspect = w / H;
    camera.position.z = 8.4 * Math.max(1, 1.02 / camera.aspect);
    camera.updateProjectionMatrix();
    dirty = true;
  }).observe(canvas);

  const tick = () => {
    const k = reduce ? 1 : 0.14;
    yaw += (ty - yaw) * k;
    pitch += (tp - pitch) * k;
    if (Math.abs(ty - yaw) + Math.abs(tp - pitch) > 1e-4) dirty = true;
    if (!dirty) return;
    dirty = false;
    group.rotation.set(pitch, yaw, 0);
    renderer.render(scene, camera);
  };
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; renderer.setAnimationLoop(visible ? tick : null); }).observe(canvas);
  setBand(-1);
  return { setBand, setPin };
}
