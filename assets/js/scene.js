/*
  A ceramic pin-grid package, the kind prototype silicon comes back in: gold-plated lid,
  stepped cavity, bond wires, die, and the copper wiring above it.
  site.js calls mount(); scroll position (0..3) moves between the poses in KEYS.
*/
import * as THREE from "three";

// Floorplan blocks: die-relative u0, v0, u1, v1. Sizes are illustrative, names are real RTL modules.
export const BLOCKS = [
  { file: "instruction_memory.v", r: [0.09, 0.09, 0.44, 0.4], kind: "ram", film: 0.25 },
  { file: "program_counter.v", r: [0.09, 0.43, 0.3, 0.55], kind: "logic", film: 0.7 },
  { file: "control_unit.v", r: [0.47, 0.09, 0.62, 0.4], kind: "logic", film: 0.55 },
  { file: "register_file.v", r: [0.65, 0.09, 0.91, 0.4], kind: "ram", film: 0.85 },
  { file: "alu.v", r: [0.55, 0.43, 0.91, 0.62], kind: "logic", film: 0.12 },
  { file: "hazard_unit.v", r: [0.33, 0.43, 0.52, 0.55], kind: "logic", film: 0.4 },
  { file: "data_memory.v", r: [0.09, 0.65, 0.66, 0.91], kind: "ram", film: 0.5 },
  { file: "forwarding_unit.v", r: [0.69, 0.65, 0.91, 0.91], kind: "logic", film: 0.95 },
];

// hero, lid off, die, metal
const KEYS = [
  { cam: [5.8, 6.2, 9.9], look: [0, 0.6, 0], lift: 0, spread: 0, yaw: -0.12, labels: 0 },
  { cam: [3.8, 7.6, 8.9], look: [0, 1.45, 0], lift: 0.46, spread: 0, yaw: 0.25, labels: 0 },
  { cam: [0.75, 8.6, 4.1], look: [0, 0.7, 0], lift: 1, spread: 0, yaw: 0, labels: 1 },
  { cam: [4.2, 5.2, 6.6], look: [0, 1.15, 0], lift: 1, spread: 1, yaw: 0.3, labels: 0 },
];

const BODY = 4.4;
const BASE_Y = 0.5; // underside of the ceramic; pins fill the gap to the table
const FLOOR = BASE_Y + 0.14; // cavity floor
const SHELF = FLOOR + 0.16;
const TOP = SHELF + 0.16;
const DIE = 1.7;
const DIE_H = 0.07;
const DIE_TOP = FLOOR + 0.012 + DIE_H;
const PER_SIDE = 22;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);

function rng(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

export function mount({ canvas, labels, progress, reduce }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.environment = studio(renderer);
  const camera = new THREE.PerspectiveCamera(27, 1, 0.1, 60);
  const aniso = renderer.capabilities.getMaxAnisotropy();

  const tex = (size, draw, { color = false, repeat = 0 } = {}) => {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    draw(c.getContext("2d"), size);
    const t = new THREE.CanvasTexture(c);
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repeat, repeat);
    }
    t.anisotropy = aniso;
    return t;
  };
  const add = (parent, geo, mat, { y = 0, cast = true, receive = true } = {}) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    m.castShadow = cast;
    m.receiveShadow = receive;
    parent.add(m);
    return m;
  };

  // ---------- Materials ----------
  const grain = tex(512, (g, S) => {
    const r = rng(11);
    const img = g.createImageData(S, S);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 150 + r() * 70 + (r() < 0.01 ? -70 : 0);
      img.data.set([v, v, v, 255], i);
    }
    g.putImageData(img, 0, 0);
  }, { repeat: 0.7 });
  // Fine directionless handling scratches, used as roughness on the plated parts.
  const scuffs = (seed, base, n) => tex(1024, (g, S) => {
    const r = rng(seed);
    g.fillStyle = `rgb(${base},${base},${base})`;
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 26; i++) {
      const x = r() * S, y = r() * S, R = 80 + r() * 240;
      const grad = g.createRadialGradient(x, y, 0, x, y, R);
      const v = r() < 0.5 ? 255 : 0;
      grad.addColorStop(0, `rgba(${v},${v},${v},0.045)`);
      grad.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, S, S);
    }
    for (let i = 0; i < n; i++) {
      const x = r() * S, y = r() * S, a = r() * 6.28, l = 6 + Math.pow(r(), 3) * 170;
      g.strokeStyle = `rgba(255,255,255,${0.02 + r() * 0.06})`;
      g.lineWidth = 0.4 + r() * 0.5;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
  });

  const ceramic = new THREE.MeshPhysicalMaterial({
    color: "#37313a", roughness: 0.62, roughnessMap: grain, bumpMap: grain, bumpScale: 0.6,
    clearcoat: 0.12, clearcoatRoughness: 0.55,
  });
  const gold = new THREE.MeshStandardMaterial({ color: "#e3b260", metalness: 1, roughness: 0.3 });
  const goldSoft = new THREE.MeshStandardMaterial({ color: "#d9a95a", metalness: 1, roughness: 0.46 });

  // ---------- Package body ----------
  const chip = new THREE.Group();
  scene.add(chip);

  // Square outline with rounded corners; the package has one chamfered corner for pin 1.
  const square = (size, radius, Kind = THREE.Shape, chamfer = 0) => {
    const h = size / 2;
    const s = new Kind();
    s.moveTo(-h + radius, -h);
    s.lineTo(h - radius, -h);
    s.quadraticCurveTo(h, -h, h, -h + radius);
    s.lineTo(h, h - radius);
    s.quadraticCurveTo(h, h, h - radius, h);
    if (chamfer) {
      s.lineTo(-h + chamfer, h);
      s.lineTo(-h, h - chamfer);
    } else {
      s.lineTo(-h + radius, h);
      s.quadraticCurveTo(-h, h, -h, h - radius);
    }
    s.lineTo(-h, -h + radius);
    s.quadraticCurveTo(-h, -h, -h + radius, -h);
    return s;
  };
  const slab = (outer, hole, height, { radius = 0.07, chamfer = 0, bevel = 0.012, holeRadius = 0.06 } = {}) => {
    const shape = square(outer - bevel * 2, radius, THREE.Shape, chamfer);
    if (hole) shape.holes.push(square(hole + bevel * 2, holeRadius, THREE.Path));
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.001, height - bevel * 2), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 8,
    });
    geo.translate(0, 0, bevel);
    geo.rotateX(-Math.PI / 2);
    return geo;
  };

  add(chip, slab(BODY, 0, 0.14, { chamfer: 0.34 }), ceramic, { y: BASE_Y });
  add(chip, slab(BODY, 2.36, 0.16, { chamfer: 0.34, bevel: 0.006 }), ceramic, { y: FLOOR });
  add(chip, slab(BODY, 2.98, 0.16, { chamfer: 0.34 }), ceramic, { y: SHELF });
  add(chip, slab(3.56, 2.99, 0.014, { bevel: 0.004 }), gold, { y: TOP }); // seal ring
  add(chip, slab(2.2, 0, 0.01, { bevel: 0.003 }), goldSoft, { y: FLOOR }); // die attach pad

  // Pin 1 marker, plated on the chamfered corner
  const mark = new THREE.Shape([[-2.02, 1.72], [-1.72, 2.02], [-1.72, 1.72]].map(([x, y]) => new THREE.Vector2(x, y)));
  const markGeo = new THREE.ShapeGeometry(mark);
  markGeo.rotateX(-Math.PI / 2);
  add(chip, markGeo, gold, { y: TOP + 0.002, cast: false });

  // White ink on the ceramic margin
  const inkTex = tex(2048, (g, S) => {
    g.fillStyle = "#e9e6e2";
    g.font = `600 ${S * 0.021}px "Martian Mono", monospace`;
    g.fillText("RV32I  5-STAGE", S * 0.12, S * 0.965);
    g.textAlign = "right";
    g.fillText("S. DRAVERIYA", S * 0.97, S * 0.965);
  }, { color: true });
  const ink = new THREE.PlaneGeometry(BODY, BODY);
  ink.rotateX(-Math.PI / 2);
  add(chip, ink, new THREE.MeshStandardMaterial({ map: inkTex, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }), { y: TOP + 0.003, cast: false });

  // ---------- Pins ----------
  const prof = [[0, 0], [0.028, 0.006], [0.036, 0.03], [0.036, 0.36], [0.07, 0.375], [0.07, 0.4], [0.036, 0.415], [0.036, 0.46], [0.085, 0.485], [0.09, 0.505]];
  const pinGeo = new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 14);
  const spots = [];
  const N = 15;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    if (Math.min(i, j, N - 1 - i, N - 1 - j) < 3) spots.push([(i - 7) * 0.275, 0, (j - 7) * 0.275]);
  }
  const m4 = new THREE.Matrix4();
  const instanced = (geo, mat, list, parent = chip, cast = true) => {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((v, i) => mesh.setMatrixAt(i, v.isMatrix4 ? v : m4.makeTranslation(...v)));
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  };
  instanced(pinGeo, gold, spots);

  // ---------- Die ----------
  const macro = (g, S, paint) => BLOCKS.forEach((b) => {
    const [a, c, d, e] = b.r.map((v) => v * S);
    paint(b, a, c, d - a, e - c);
  });
  const dieTex = tex(2048, (g, S) => {
    const r = rng(7);
    g.fillStyle = "#4b4d58";
    g.fillRect(0, 0, S, S);
    // Standard-cell rows, individually barely visible, as in a die photo
    for (let y = S * 0.07; y < S * 0.93; y += 6) {
      for (let x = S * 0.07; x < S * 0.93;) {
        const w = 2 + r() * 9, v = 62 + r() * 62;
        g.fillStyle = `rgb(${v + 6},${v},${v + 12})`;
        g.fillRect(x, y, w, 5);
        x += w + 1;
      }
    }
    macro(g, S, (b, x, y, w, h) => {
      g.fillStyle = "#23242c";
      g.fillRect(x - 5, y - 5, w + 10, h + 10);
      if (b.kind === "ram") {
        // Bit-cell arrays split into banks by sense-amp and decoder strips
        const cols = Math.max(2, Math.round(w / 170)), rows = Math.max(2, Math.round(h / 200));
        for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
          const bx = x + (i * w) / cols + 5, by = y + (j * h) / rows + 5, bw = w / cols - 10, bh = h / rows - 16;
          g.fillStyle = "#7d8290";
          g.fillRect(bx, by, bw, bh);
          g.fillStyle = "rgba(30,32,44,.55)";
          for (let k = 0; k < bh; k += 4) g.fillRect(bx, by + k, bw, 1.6);
          g.fillStyle = "rgba(20,22,34,.35)";
          for (let k = 0; k < bw; k += 8) g.fillRect(bx + k, by, 2, bh);
          g.fillStyle = "#a9a493";
          g.fillRect(bx, by + bh + 3, bw, 5);
        }
      } else {
        for (let yy = y; yy < y + h; yy += 5) for (let xx = x; xx < x + w;) {
          const cw = 2 + r() * 8, v = 60 + r() * 90;
          g.fillStyle = `rgb(${v},${v * 0.96},${v * 1.04})`;
          g.fillRect(xx, yy, Math.min(cw, x + w - xx), 4);
          xx += cw + 0.8;
        }
      }
    });
    // Power straps
    g.fillStyle = "rgba(196,184,160,.34)";
    for (let k = 0.075; k < 0.93; k += 0.0385) g.fillRect(k * S, S * 0.066, 5, S * 0.868);
    g.fillStyle = "rgba(196,184,160,.2)";
    for (let k = 0.075; k < 0.93; k += 0.0385) g.fillRect(S * 0.066, k * S, S * 0.868, 4);
    // Power ring, seal ring
    g.strokeStyle = "#b9ad95";
    for (const [k, w] of [[0.062, 9], [0.055, 9], [0.006, 6]]) {
      g.lineWidth = w;
      g.strokeRect(k * S, k * S, S * (1 - 2 * k), S * (1 - 2 * k));
    }
    // Bond pads: aluminium in a passivation opening
    for (let i = 0; i < PER_SIDE; i++) {
      const t = padT(i) * S;
      for (const [x, y] of [[t, 0.03 * S], [t, 0.97 * S], [0.03 * S, t], [0.97 * S, t]]) {
        g.fillStyle = "#1d1e25";
        g.fillRect(x - 25, y - 25, 50, 50);
        g.fillStyle = "#cfd0d2";
        g.fillRect(x - 20, y - 20, 40, 40);
      }
    }
  }, { color: true });
  // Oxide thickness per block. Thin-film interference turns this into the colours of a real die shot.
  const filmTex = tex(512, (g, S) => {
    const grad = g.createLinearGradient(0, 0, S, S);
    grad.addColorStop(0, "rgb(60,60,60)");
    grad.addColorStop(1, "rgb(150,150,150)");
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);
    macro(g, S, (b, x, y, w, h) => {
      const v = Math.round(b.film * 255);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, y, w, h);
    });
  });
  const silicon = new THREE.MeshStandardMaterial({ color: "#5c5f69", metalness: 0.6, roughness: 0.4 });
  const dieFace = new THREE.MeshPhysicalMaterial({
    map: dieTex, metalness: 0.85, roughness: 0.3, bumpMap: dieTex, bumpScale: 0.25,
    iridescence: 1, iridescenceIOR: 1.75, iridescenceThicknessRange: [190, 620], iridescenceThicknessMap: filmTex,
  });
  add(chip, new THREE.BoxGeometry(DIE, DIE_H, DIE), [silicon, silicon, dieFace, silicon, silicon, silicon], { y: DIE_TOP - DIE_H / 2 });

  function padT(i) {
    return 0.09 + (0.82 * i) / (PER_SIDE - 1);
  }

  // ---------- Bond wires ----------
  const wires = [], balls = [], fingers = [], wedges = [];
  const r = rng(77);
  for (let side = 0; side < 4; side++) {
    const rot = new THREE.Matrix4().makeRotationY((side * Math.PI) / 2);
    for (let i = 0; i < PER_SIDE; i++) {
      const x0 = (padT(i) - 0.5) * DIE, z0 = 0.47 * DIE;
      const x1 = ((i / (PER_SIDE - 1)) * 2 - 1) * 1.08, z1 = 1.27;
      const peak = DIE_TOP + 0.17 + r() * 0.02;
      const lean = (r() - 0.5) * 0.012;
      const at = (t) => [lerp(x0, x1, t) + lean * Math.sin(t * Math.PI), lerp(z0, z1, t)];
      const pts = [[0, DIE_TOP + 0.02], [0.03, DIE_TOP + 0.1], [0.14, peak], [0.38, peak - 0.012], [0.72, SHELF + 0.085], [1, SHELF + 0.016]]
        .map(([t, y]) => { const [x, z] = at(t); return new THREE.Vector3(x, y, z).applyMatrix4(rot); });
      wires.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, 0.0072, 6));
      balls.push(new THREE.Matrix4().compose(pts[0], new THREE.Quaternion(), new THREE.Vector3(1, 0.55, 1)));
      const dir = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (side * Math.PI) / 2 + Math.atan2(x1 - x0, z1 - z0) * 0.6);
      wedges.push(new THREE.Matrix4().compose(pts[5], dir, new THREE.Vector3(1, 1, 1)));
      fingers.push(new THREE.Matrix4().compose(new THREE.Vector3(x1 * 1.02, SHELF + 0.004, 1.33).applyMatrix4(rot), dir, new THREE.Vector3(1, 1, 1)));
    }
  }
  add(chip, merge(wires), new THREE.MeshStandardMaterial({ color: "#f0c068", metalness: 1, roughness: 0.22 }));
  instanced(new THREE.SphereGeometry(0.019, 12, 8), gold, balls);
  instanced(new THREE.BoxGeometry(0.02, 0.008, 0.045), gold, wedges);
  instanced(new THREE.BoxGeometry(0.056, 0.008, 0.27), goldSoft, fingers, chip, false);

  // ---------- Copper interconnect: four routed layers and the vias between them ----------
  const LAYERS = [
    { pitch: 0.034, w: 0.016, h: 0.018, color: "#f0a47c" },
    { pitch: 0.05, w: 0.024, h: 0.024, color: "#f0a47c" },
    { pitch: 0.082, w: 0.04, h: 0.032, color: "#f3ab84" },
    { pitch: 0.16, w: 0.09, h: 0.05, color: "#eceef2" },
  ];
  const half = DIE * 0.45;
  const metals = LAYERS.map((L, n) => {
    const rr = rng(300 + n * 17), alongX = n % 2 === 0, segs = [];
    const lanes = Math.floor((half * 2) / L.pitch);
    for (let i = 0; i <= lanes; i++) {
      const lane = -half + i * L.pitch;
      for (let p = -half + rr() * 0.2; p < half;) {
        const len = Math.min(half - p, n === 3 ? 1.6 : 0.12 + rr() * 0.75);
        if (len > 0.05) segs.push({ lane, a: p, b: p + len });
        p += len + 0.03 + rr() * 0.16;
      }
    }
    const group = new THREE.Group();
    instanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: L.color, metalness: 1, roughness: 0.42 }), segs.map((s) => {
      const c = (s.a + s.b) / 2, len = s.b - s.a;
      return new THREE.Matrix4().compose(
        new THREE.Vector3(alongX ? c : s.lane, 0, alongX ? s.lane : c), new THREE.Quaternion(),
        new THREE.Vector3(alongX ? len : L.w, L.h, alongX ? L.w : len));
    }), group);
    chip.add(group);
    return { group, segs, alongX };
  });
  // A via only exists where a wire on one layer really crosses a wire on the next.
  const viaMat = new THREE.MeshStandardMaterial({ color: "#f3b592", metalness: 1, roughness: 0.42 });
  const vias = [0, 1, 2].map((n) => {
    const lo = metals[n], hi = metals[n + 1], rr = rng(900 + n), list = [];
    for (let tries = 0; tries < 6000 && list.length < 110; tries++) {
      const a = lo.segs[Math.floor(rr() * lo.segs.length)], b = hi.segs[Math.floor(rr() * hi.segs.length)];
      if (b.lane > a.a && b.lane < a.b && a.lane > b.a && a.lane < b.b) list.push(lo.alongX ? [b.lane, 0.5, a.lane] : [a.lane, 0.5, b.lane]);
    }
    const s = 0.007 + n * 0.003;
    const group = new THREE.Group();
    instanced(new THREE.CylinderGeometry(s, s, 1, 8), viaMat, list, group);
    chip.add(group);
    return group;
  });

  // ---------- Lid ----------
  const lid = new THREE.Group();
  const LID_Y = TOP + 0.016;
  const lidMap = tex(1024, (g, S) => {
    g.fillStyle = "#e6b765";
    g.fillRect(0, 0, S, S);
    g.fillStyle = "#6d5228";
    g.font = `800 ${S * 0.1}px Archivo, sans-serif`;
    g.fillText("RV32I", S * 0.1, S * 0.24);
    g.font = `500 ${S * 0.031}px "Martian Mono", monospace`;
    ["5-STAGE PIPELINE", "VERILOG-2001"].forEach((t, i) => g.fillText(t, S * 0.1, S * (0.315 + i * 0.05)));
    g.fillText("SHUBHAM DRAVERIYA", S * 0.1, S * 0.89);
    g.beginPath();
    g.arc(S * 0.88, S * 0.875, S * 0.018, 0, 7);
    g.fill();
  }, { color: true });
  const lidRough = scuffs(5, 104, 900);
  const lidBody = add(lid, slab(3.44, 0, 0.055, { radius: 0.09, bevel: 0.014 }), new THREE.MeshPhysicalMaterial({ color: "#e6b765", metalness: 1, roughness: 0.34 }));
  lidBody.receiveShadow = false;
  const lidFace = new THREE.PlaneGeometry(3.36, 3.36);
  lidFace.rotateX(-Math.PI / 2);
  add(lid, lidFace, new THREE.MeshStandardMaterial({ map: lidMap, metalness: 1, roughness: 0.92, roughnessMap: lidRough }), { y: 0.0565, cast: false });
  chip.add(lid);

  // ---------- Table and light ----------
  const floor = new THREE.PlaneGeometry(40, 40);
  floor.rotateX(-Math.PI / 2);
  add(scene, floor, new THREE.ShadowMaterial({ opacity: 0.22, color: "#15161a" }), { cast: false });
  // Soft occlusion where the package sits on the table
  const contact = add(scene, new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    map: tex(256, (g, S) => {
      g.filter = `blur(${S * 0.055}px)`;
      g.fillStyle = "rgba(16,17,22,.8)";
      g.fillRect(S * 0.24, S * 0.24, S * 0.52, S * 0.52);
    }, { color: true }), transparent: true, depthWrite: false,
  }), { y: 0.002, cast: false, receive: false });

  const sun = new THREE.DirectionalLight("#fff6ea", 2.4);
  sun.position.set(-4.5, 8, 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 24 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.012;
  sun.shadow.radius = 5;
  scene.add(sun);

  // ---------- Pose and render ----------
  const fields = ["lift", "spread", "yaw", "labels"];
  const vec = (a) => new THREE.Vector3(...a);
  const keys = KEYS.map((k) => ({ ...k, cam: vec(k.cam), look: vec(k.look) }));
  const now = { cam: keys[0].cam.clone(), look: keys[0].look.clone(), lift: 0, spread: 0, yaw: KEYS[0].yaw, labels: 0 };
  const want = { cam: vec([0, 0, 0]), look: vec([0, 0, 0]) };
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  let W = 1, H = 1, wide = true, visible = true, started = false;

  const anchors = BLOCKS.map(({ r: [a, b, c, d] }) => new THREE.Vector3(((a + c) / 2 - 0.5) * DIE, DIE_TOP, ((b + d) / 2 - 0.5) * DIE));
  const v = new THREE.Vector3();

  function resize() {
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    if (!W || !H) return;
    wide = W >= 860;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    if (wide) camera.setViewOffset(W, H, -W * 0.225, 0, W, H);
    else camera.setViewOffset(W, H, 0, H * 0.2, W, H);
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  if (!reduce && matchMedia("(hover: hover)").matches) {
    addEventListener("pointermove", (e) => {
      pointer.tx = (e.clientX / innerWidth) * 2 - 1;
      pointer.ty = (e.clientY / innerHeight) * 2 - 1;
    }, { passive: true });
  }

  const clock = new THREE.Clock();
  function tick() {
    const dt = Math.min(clock.getDelta(), 0.05);
    const p = clamp(progress(), 0, keys.length - 1);
    const i = Math.min(Math.floor(p), keys.length - 2);
    const f = ease(clamp((p - i - 0.15) / 0.7));
    const a = keys[i], b = keys[i + 1];
    want.cam.lerpVectors(a.cam, b.cam, f);
    want.look.lerpVectors(a.look, b.look, f);
    fields.forEach((k) => (want[k] = lerp(a[k], b[k], f)));
    const k = reduce || !started ? 1 : 1 - Math.exp(-dt * 7);
    now.cam.lerp(want.cam, k);
    now.look.lerp(want.look, k);
    fields.forEach((n) => (now[n] = lerp(now[n], want[n], k)));

    pointer.x += (pointer.tx - pointer.x) * (1 - Math.exp(-dt * 4));
    pointer.y += (pointer.ty - pointer.y) * (1 - Math.exp(-dt * 4));
    const drift = reduce ? 0 : Math.sin(clock.elapsedTime * 0.25) * 0.09 * (1 - now.labels);
    chip.rotation.y = now.yaw + drift + pointer.x * 0.12 * (1 - now.labels * 0.7);
    contact.rotation.y = chip.rotation.y;

    // Fit the package on narrow or squarish screens by stepping back.
    const back = wide ? Math.max(1, 1.5 / (W / H)) : Math.max(1, 0.86 / (W / H)) * 0.92;
    camera.position.copy(now.cam).sub(now.look).multiplyScalar(back).add(now.look);
    camera.position.y -= pointer.y * 0.25;
    camera.lookAt(now.look);

    const L = now.lift;
    lid.position.set(L * 0.5, LID_Y + Math.pow(L, 1.5) * 5.4, -L * 1.1);
    // Rise first, tilt after: tilting early would push the front edge through the package.
    const tilt = Math.sin(L * Math.PI) * ease(clamp(L / 0.42));
    lid.rotation.set(tilt * 0.5, L * 0.25, -tilt * 0.14);
    lid.visible = L < 0.97;

    const layerY = (n) => lerp(DIE_TOP - 0.05, DIE_TOP + 0.1 + n * 0.32, now.spread);
    metals.forEach((m, n) => {
      m.group.visible = now.spread > 0.03;
      m.group.position.y = layerY(n);
    });
    vias.forEach((g, n) => {
      g.visible = now.spread > 0.03;
      g.position.y = layerY(n);
      g.scale.y = Math.max(0.001, layerY(n + 1) - layerY(n));
    });

    const show = clamp((now.labels - 0.75) * 4);
    labels.style.opacity = show;
    if (show > 0) {
      chip.updateMatrixWorld();
      camera.updateMatrixWorld();
      anchors.forEach((pt, n) => {
        v.copy(pt).applyMatrix4(chip.matrixWorld).project(camera);
        labels.children[n].style.transform = `translate(-50%,-50%) translate(${(((v.x + 1) / 2) * W).toFixed(1)}px,${(((1 - v.y) / 2) * H).toFixed(1)}px)`;
      });
    }
    renderer.render(scene, camera);
    if (!started) {
      started = true;
      document.documentElement.classList.add("scene-on");
    }
  }

  const run = () => renderer.setAnimationLoop(visible && !document.hidden ? tick : null);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; run(); }).observe(canvas);
  document.addEventListener("visibilitychange", run);
  run();
}

// Photo-studio surroundings for reflections: dark room, one big overhead softbox, strip lights.
function studio(renderer) {
  const room = new THREE.Scene();
  const box = (w, h, d, pos, color, power = 1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power) }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  room.add(new THREE.Mesh(new THREE.SphereGeometry(30, 24, 16), new THREE.MeshBasicMaterial({ color: "#6d7079", side: THREE.BackSide })));
  box(40, 0.1, 40, [0, -8, 0.01], "#b9bac0");
  box(9, 6, 0.1, [-5, 11, -6], "#fff8ee", 4.6);
  box(2.2, 12, 0.1, [12, 5, 2], "#eaf1ff", 6);
  box(1.4, 12, 0.1, [-13, 4, 4], "#ffffff", 5);
  box(10, 2, 0.1, [2, 5, 13], "#fff3e4", 2.4);
  box(7, 5, 0.1, [8, 7, -12], "#17181d");
  box(9, 7, 0.1, [-10, 4, -11], "#17181d");
  box(16, 5, 0.1, [6, 1.5, 12], "#e9eaee", 1.5);
  box(5, 10, 0.1, [-11, 2, 9], "#fff6ea", 2.2);
  const gen = new THREE.PMREMGenerator(renderer);
  const map = gen.fromScene(room, 0.025).texture;
  gen.dispose();
  return map;
}

function merge(geos) {
  const out = new THREE.BufferGeometry();
  const total = geos.reduce((n, g) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), idx = [];
  let at = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, at * 3);
    nor.set(g.attributes.normal.array, at * 3);
    for (const i of g.index.array) idx.push(i + at);
    at += g.attributes.position.count;
    g.dispose();
  }
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}
