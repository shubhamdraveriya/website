/*
  A ceramic pin-grid package, the kind prototype silicon comes back in: gold-plated lid,
  stepped cavity, bond wires, die, and the copper wiring above it. Inside it, the core's own
  Verilog and the recorded run of its Fibonacci program.
  site.js calls mount(); scroll position (0..5) moves between the poses in KEYS.
*/
import * as THREE from "three";
import { film } from "./film.js";
import { programs } from "./trace.js";
import { source } from "./rtl.js";

const RUN = programs.fib;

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

// package, lid off, source, wires, pipeline, forwarding. tall: the same moment framed for a phone
const KEYS = [
  { cam: [4.4, 4.3, 11.8], look: [-0.32, 0.55, 0], tall: { cam: [5.6, 5.6, 13.8], look: [0, 0.75, 0] }, lift: 0, yaw: -0.3 },
  { cam: [2.7, 5.2, 7.2], look: [-0.1, 1.3, 0], tall: { cam: [3.5, 7.0, 9.6], look: [0, 1.5, 0] }, lift: 0.46, yaw: 0.2 },
  { cam: [0.4, 2.1, 4.3], look: [0, 1.6, 0], tall: { cam: [0.4, 2.5, 6.9], look: [0, 1.74, 0] }, lift: 1, yaw: 0 },
  { cam: [1.35, 1.75, 2.15], look: [0.05, 1.06, 0], tall: { cam: [1.5, 1.85, 2.4], look: [0.05, 1.02, 0] }, lift: 1, yaw: 0.35 },
  { cam: [-2.9, 3.9, 6.4], look: [-0.08, 2.15, 0], tall: { cam: [-7.4, 5.1, 8.4], look: [0, 2.15, 0] }, lift: 1, yaw: 0.1 },
  { cam: [1.7, 3.5, 7.7], look: [-0.12, 2.6, 0], tall: { cam: [6.2, 4.9, 9.6], look: [0, 2.55, 0] }, lift: 1, yaw: -0.1 },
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
const step = (a, b, v) => ease(clamp((v - a) / (b - a)));

function rng(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

export function mount({ canvas, labels, progress, reduce, onCycle }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.environment = studio(renderer);
  scene.background = new THREE.Color("#050506");
  const camera = new THREE.PerspectiveCamera(27, 1, 0.12, 60);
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

  // Shared by every animated material: time, scroll position, and the simulated clock.
  const uT = { value: 0 }, uP = { value: 0 };
  const ORANGE = "vec3(1.,.2,.045)", BLUE = "vec3(.09,.26,1.)";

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
  // Blocks light up in the cycles where the recorded run really uses them.
  const act = { value: new Float32Array(BLOCKS.length) }, live = { value: 0 };
  dieFace.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { act, live, t: uT, rect: { value: BLOCKS.map((b) => new THREE.Vector4(...b.r)) } });
    sh.fragmentShader = `uniform float act[${BLOCKS.length}], live, t; uniform vec4 rect[${BLOCKS.length}];
      float rnd(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }\n` + sh.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      {
        vec2 q=vec2(vMapUv.x,1.-vMapUv.y); float on=0.;
        for(int i=0;i<${BLOCKS.length};i++){ vec4 b=rect[i]; vec2 e=smoothstep(b.xy-.004,b.xy+.004,q)*(1.-smoothstep(b.zw-.004,b.zw+.004,q)); on+=e.x*e.y*act[i]; }
        vec2 g=floor(q*vec2(150.,220.)); float cell=step(.62,rnd(g+floor(t*7.+rnd(g)*7.)*.37));
        // Traffic on the strips between the blocks
        float lane=floor(q.y*110.), way=rnd(vec2(lane,3.))>.5?1.:-1., head=fract(q.x*way-t*(.18+.3*rnd(vec2(lane,1.)))+rnd(vec2(lane,2.)));
        float core=step(.07,q.x)*step(q.x,.93)*step(.07,q.y)*step(q.y,.93);
        float go=step(.72,rnd(vec2(lane,5.)))*smoothstep(.82,1.,head)*smoothstep(.5,.2,abs(fract(q.y*110.)-.5))*core;
        totalEmissiveRadiance+=live*(${ORANGE}*(on*(.16+cell*1.5*diffuseColor.r)+go*2.2));
      }`);
  };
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
  const flow = { value: 0 };
  const signals = (mat, alongX) => {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { t: uT, flow, ax: { value: alongX ? 1 : 0 } });
      sh.vertexShader = "varying vec3 vS; uniform float ax;\n" + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
        vec4 at=instanceMatrix*vec4(position,1.); vec2 o=vec2(instanceMatrix[3].x,instanceMatrix[3].z);
        vS=vec3(mix(at.z,at.x,ax),fract(sin(dot(o,vec2(41.3,289.1)))*4758.5),fract(sin(dot(o,vec2(91.7,17.9)))*9631.1));`);
      sh.fragmentShader = "varying vec3 vS; uniform float t, flow;\n" + sh.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        float head=fract(vS.x*(vS.z>.5?.9:-.9)-t*(.35+vS.z*.5)+vS.y*7.);
        float pulse=step(.5,vS.y)*(smoothstep(.8,.985,head)*smoothstep(1.,.985,head)*3.6+smoothstep(.45,1.,head)*.16);
        totalEmissiveRadiance+=(vS.y>.86?${BLUE}*1.6:${ORANGE})*pulse*flow;`);
    };
    return mat;
  };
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
    instanced(new THREE.BoxGeometry(1, 1, 1), signals(new THREE.MeshStandardMaterial({ color: L.color, metalness: 1, roughness: 0.36 }), alongX), segs.map((s) => {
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
  const lidTop = add(lid, lidFace, new THREE.MeshStandardMaterial({ map: lidMap, metalness: 1, roughness: 0.92, roughnessMap: lidRough }), { y: 0.0585, cast: false });
  chip.add(lid);

  // ---------- Lettering drawn on the graphics card: the source code and the machine words ----------
  const glyphs = tex(1024, (g, S) => {
    const cw = S / 16, ch = S / 8;
    g.fillStyle = "#000";
    g.fillRect(0, 0, S, S);
    g.fillStyle = "#fff";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `600 ${ch * 0.62}px "Martian Mono", monospace`;
    const squeeze = Math.min(1, (cw * 0.9) / g.measureText("M").width);
    for (let c = 33; c < 127; c++) {
      g.setTransform(squeeze, 0, 0, 1, ((c % 16) + 0.5) * cw, (Math.floor(c / 16) + 0.5) * ch);
      g.fillText(String.fromCharCode(c), 0, 0);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  });
  const LETTER = `vec2 letter(float c, vec2 u){ return vec2((mod(c,16.)+u.x)/16.,1.-(floor(c/16.)+1.-u.y)/8.); }`;
  const quads = (attrs, n, uniforms, vert, frag) => {
    const geo = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1);
    geo.index = q.index;
    geo.setAttribute("position", q.attributes.position);
    geo.setAttribute("uv", q.attributes.uv);
    for (const [k, [size, data]] of Object.entries(attrs)) geo.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(data), size));
    geo.instanceCount = n;
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: { t: uT, p: uP, glyphs: { value: glyphs }, ...uniforms }, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false }));
    m.frustumCulled = false;
    m.renderOrder = 5;
    return m;
  };
  const glass = (w, h, uniforms, frag, blending = THREE.NormalBlending) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.ShaderMaterial({
    uniforms: { t: uT, size: { value: new THREE.Vector2(w, h) }, ...uniforms }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending,
    vertexShader: "varying vec2 U; void main(){ U=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: `varying vec2 U; uniform float t; uniform vec2 size;
      float box(vec2 q, vec2 b, float r){ vec2 d=abs(q)-b+r; return length(max(d,0.))+min(max(d.x,d.y),0.)-r; }
      float edge(float d, float w){ float a=fwidth(d); return 1.-smoothstep(w,w+a*1.5,abs(d)); }
      ${frag}`,
  }));

  // Each block's Verilog stands above it, the three rows of the floorplan stepped like seats in a theatre.
  const GW = innerWidth < 860 ? 0.0205 : 0.0142, GH = GW * 1.75, ROWS = Math.floor(0.44 / GH), TIER = ROWS * GH;
  const code = { at: [], txt: [], ink: [] }, sheets = new THREE.Group(), anchors = [];
  const up = { value: 0 };
  let letters = 0;
  const rc = rng(41);
  BLOCKS.forEach(({ file, r: [a, b, c, d] }, n) => {
    const tier = b < 0.3 ? 2 : b < 0.6 ? 1 : 0, y0 = 0.98 + tier * (TIER + 0.075);
    const x0 = (a - 0.5) * DIE, w = (c - a) * DIE, z = ((b + d) / 2 - 0.5) * DIE;
    const cols = Math.floor((w - 0.02) / GW), lines = source[file], span = Math.max(lines.length + 2, ROWS);
    lines.forEach((line, row) => {
      const note = line.indexOf("//");
      const hot = new Set();
      for (const m of line.matchAll(/\b(module|endmodule|input|output|reg|wire|assign|always|begin|end|if|else|case|endcase|default|parameter|localparam|integer|for|initial|posedge|negedge|or)\b/g)) for (let i = 0; i < m[0].length; i++) hot.add(m.index + i);
      for (let i = 0; i < Math.min(cols, line.length); i++) {
        if (line[i] === " ") continue;
        code.at.push(x0 + 0.01 + (i + 0.5) * GW, row, z, y0);
        code.txt.push(line.charCodeAt(i), span, rc(), (b + rc() * (d - b) - 0.5) * DIE);
        code.ink.push(note >= 0 && i >= note ? 0 : hot.has(i) ? 2 : 1);
        letters++;
      }
    });
    const pane = glass(w, TIER + 0.03, { up }, `uniform float up; void main(){ vec2 q=(U-.5)*size; float d=box(q,size*.5-.002,.012); float a=1.-smoothstep(0.,fwidth(d),d);
      gl_FragColor=vec4(mix(vec3(.006,.007,.009),vec3(.2,.21,.24),edge(d+.0015,.0008)),a*smoothstep(.45,.95,up)*.95); }`);
    pane.position.set(x0 + w / 2, y0 + TIER / 2, z - 0.006);
    pane.renderOrder = 4;
    sheets.add(pane);
    const ray = glass(w, y0 - DIE_TOP, { up }, `uniform float up; void main(){ float k=pow(1.-U.y,1.6); gl_FragColor=vec4(${ORANGE}*k*up*(.12+.05*sin(U.x*90.)),1.); }`, THREE.AdditiveBlending);
    ray.position.set(x0 + w / 2, (y0 + DIE_TOP) / 2, z);
    ray.renderOrder = 3;
    sheets.add(ray);
    anchors.push(new THREE.Vector3(x0, y0 + TIER + 0.034, z));
  });
  sheets.add(quads({ at: [4, code.at], txt: [4, code.txt], ink: [1, code.ink] }, letters, { up, rows: { value: ROWS }, cell: { value: new THREE.Vector2(GW, GH) }, top: { value: TIER }, base: { value: DIE_TOP } }, `
    attribute vec4 at, txt; attribute float ink; uniform float t, up, rows, top, base; uniform vec2 cell; varying vec2 G; varying vec4 C; ${LETTER}
    void main(){
      // The file scrolls through its window and wraps round
      float row=mod(at.y-t*.55+1.,txt.y)-1.;
      float seen=smoothstep(-.6,.2,row)*smoothstep(rows-.4,rows-1.2,row);
      float m=smoothstep(0.,1.,clamp(up*1.7-txt.z*.7,0.,1.));
      vec3 home=vec3(at.x,base+.01,txt.w), there=vec3(at.x,at.w+top-(row+.5)*cell.y,at.z);
      vec3 q=mix(home,there,m); q.x+=sin(txt.z*40.+m*5.)*.05*sin(m*3.1416);
      float s=seen*smoothstep(0.,.12,m);
      G=letter(txt.x,uv);
      vec3 k=ink<.5?vec3(.2,.22,.26):ink<1.5?vec3(.72,.76,.84):vec3(1.5,.42,.13);
      C=vec4(mix(vec3(2.4,.5,.1),k,smoothstep(.75,1.,m)),s);
      gl_Position=s<.01?vec4(2.,2.,2.,1.):projectionMatrix*modelViewMatrix*vec4(q+vec3(position.xy*cell*vec2(1.06,1.),0.),1.);
    }`, `uniform sampler2D glyphs; varying vec2 G; varying vec4 C; void main(){ float a=texture2D(glyphs,G).r*C.a; if(a<.02) discard; gl_FragColor=vec4(C.rgb,a); }`));
  chip.add(sheets);

  // ---------- The pipeline: 32-bit words from the recorded run crossing four pipeline registers ----------
  const PIPE_Y = 2.45, DX = 0.68, CARD = 0.5, words = RUN.hex.map((h) => parseInt(h, 16));
  const pipe = new THREE.Group();
  scene.add(pipe);
  const rise = { value: 0 }, tickAt = { value: 0 };
  const cards = Array.from({ length: 7 }, () => {
    const u = { k: { value: 0 }, hot: { value: 0 } }, g = new THREE.Group();
    const face = glass(CARD, CARD, u, `uniform float k, hot; void main(){ vec2 q=(U-.5)*size; float d=box(q,size*.5-.006,.035); float a=1.-smoothstep(0.,fwidth(d),d);
      vec3 c=mix(vec3(.016,.018,.023),vec3(.2,.03,.006),hot)+mix(vec3(.05),vec3(.3,.05,.01),hot)*pow(U.y,3.);
      c=mix(c,mix(vec3(.5,.54,.62),vec3(3.,.62,.14),hot),edge(d+.004,.0025));
      gl_FragColor=vec4(c,a*k*.94); }`);
    face.renderOrder = 6;
    g.add(face);
    pipe.add(g);
    return { g, u, slot: -9 };
  });
  const bit = { id: [], v: [] };
  for (let c = 0; c < 7; c++) for (let i = 0; i < 32; i++) { bit.id.push(c, i % 8, i >> 3, rc()); bit.v.push(0); }
  const bits = quads({ id: [4, bit.id], v: [1, bit.v] }, 224, { rise, home: { value: cards.map(() => new THREE.Vector4()) }, base: { value: DIE_TOP - PIPE_Y } }, `
    attribute vec4 id; attribute float v; uniform float t, rise, base; uniform vec4 home[7]; varying vec2 G; varying vec4 C; ${LETTER}
    void main(){
      vec4 h=home[int(id.x+.5)];
      vec3 q=vec3(h.x+(id.y-3.5)*.054,h.y+(1.5-id.z)*.107,.008);
      // On the way in, the bits stream up out of the die.
      float m=smoothstep(0.,1.,clamp(rise*1.8-id.w*.8,0.,1.)), a=id.w*40.+m*4.;
      vec3 from=vec3(sin(id.w*91.)*.6,base,cos(id.w*57.)*.6);
      q=mix(from,q,m)+vec3(cos(a),0.,sin(a))*.35*sin(m*3.1416);
      float on=v;
      G=letter(48.+v,uv);
      vec3 k=mix(mix(vec3(.13,.14,.17),vec3(.95,1.,1.1),on),mix(vec3(.5,.1,.03),vec3(4.2,1.5,.5),on),h.w);
      C=vec4(mix(vec3(3.,.6,.12),k,smoothstep(.8,1.,m)),h.z*smoothstep(0.,.1,m));
      gl_Position=C.a<.01?vec4(2.,2.,2.,1.):projectionMatrix*modelViewMatrix*vec4(q+vec3(position.xy*vec2(.058,.1),0.),1.);
    }`, `uniform sampler2D glyphs; varying vec2 G; varying vec4 C; void main(){ float a=texture2D(glyphs,G).r*C.a; if(a<.02) discard; gl_FragColor=vec4(C.rgb,a); }`);
  bits.renderOrder = 7;
  pipe.add(bits);
  // The registers themselves: IF/ID, ID/EX, EX/MEM and MEM/WB. They flash on the clock edge.
  for (let i = 0; i < 4; i++) {
    const reg = glass(0.8, 0.84, { rise, tickAt }, `uniform float rise, tickAt; void main(){ vec2 q=(U-.5)*size; float d=box(q,size*.5-.006,.04); float a=1.-smoothstep(0.,fwidth(d),d);
      float f=exp(-tickAt*5.), rows=edge(fract(U.y*16.)-.5,.03)*step(.06,U.x)*step(U.x,.94)*step(.05,U.y)*step(U.y,.95);
      gl_FragColor=vec4((vec3(.75,.8,.95)*(edge(d+.004,.003)*(.5+f*2.)+rows*(.05+f*.45)+.018+f*.06))*a*rise,1.); }`, THREE.AdditiveBlending);
    reg.rotation.y = Math.PI / 2;
    reg.position.x = (i - 1.5) * DX;
    reg.renderOrder = 8;
    pipe.add(reg);
  }
  const rail = glass(DX * 5.6, 0.8, { rise }, `uniform float rise; void main(){ vec2 q=(U-.5)*size; float e=smoothstep(0.,.12,U.x)*smoothstep(1.,.88,U.x);
      float l=edge(abs(q.y)-.29,.002)+edge(fract(q.x*8.)-.5,.012)*step(abs(q.y),.29)*.35; gl_FragColor=vec4(vec3(.32,.35,.42)*l*e*rise,1.); }`, THREE.AdditiveBlending);
  rail.rotation.x = -Math.PI / 2;
  rail.position.y = -0.36;
  rail.renderOrder = 2;
  pipe.add(rail);
  // A forwarded result leaves Memory or Writeback and lands on Execute, over the top of the queue.
  const arcs = [[1, 0.42, 0.06], [2, 0.8, -0.06]].map(([from, h, z]) => {
    const y = CARD / 2 + 0.02, X = from * DX;
    const path = new THREE.CubicBezierCurve3(new THREE.Vector3(X, y, z), new THREE.Vector3(X, y + h, z), new THREE.Vector3(from * 0.06, y + h, z), new THREE.Vector3(from * 0.06, y, z));
    const k = { value: 0 }, go = { value: 0 };
    const m = new THREE.Mesh(new THREE.TubeGeometry(path, 60, 0.0115, 10), new THREE.ShaderMaterial({
      uniforms: { k, go }, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      vertexShader: "varying vec2 U; void main(){ U=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `varying vec2 U; uniform float k, go; void main(){ float lit=smoothstep(go,go-.02,U.x), head=exp(-pow((U.x-go)*9.,2.)); gl_FragColor=vec4((vec3(.1,.3,1.7)*(.14+lit*1.5)+vec3(1.2,2.,5.)*head)*k,1.); }`,
    }));
    m.renderOrder = 9;
    pipe.add(m);
    return { k, go };
  });
  pipe.position.y = PIPE_Y;
  // Light rising from the die into the pipeline
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.5, DIE * 0.42, PIPE_Y - DIE_TOP - 0.36, 48, 1, true), new THREE.ShaderMaterial({
    uniforms: { rise }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: "varying vec2 U; varying float F; void main(){ U=uv; vec3 n=normalize(normalMatrix*normal), v=normalize(-(modelViewMatrix*vec4(position,1.)).xyz); F=abs(dot(n,v)); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: `varying vec2 U; varying float F; uniform float rise; void main(){ gl_FragColor=vec4(${ORANGE}*pow(1.-U.y,2.2)*F*F*.2*rise,1.); }`,
  }));
  shaft.position.y = (PIPE_Y - 0.36 + DIE_TOP) / 2;
  scene.add(shaft);

  // ---------- Table and light ----------
  const floor = new THREE.PlaneGeometry(60, 60);
  floor.rotateX(-Math.PI / 2);
  add(scene, floor, new THREE.ShaderMaterial({
    vertexShader: "varying vec2 P; void main(){ P=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: "varying vec2 P; void main(){ float d=length(P*vec2(.8,1.)-vec2(-1.4,-1.8)); gl_FragColor=vec4(mix(vec3(.002,.0021,.0025),vec3(.052,.052,.058),exp(-d*d*.045)),1.); }",
  }), { cast: false, receive: false });
  const pool = new THREE.PlaneGeometry(40, 40);
  pool.rotateX(-Math.PI / 2);
  add(scene, pool, new THREE.ShadowMaterial({ opacity: 0.75, color: "#000" }), { y: 0.001, cast: false });
  // Soft occlusion where the package sits on the table
  const contact = add(scene, new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    map: tex(256, (g, S) => {
      g.filter = `blur(${S * 0.055}px)`;
      g.fillStyle = "rgba(0,0,0,.95)";
      g.fillRect(S * 0.24, S * 0.24, S * 0.52, S * 0.52);
    }, { color: true }), transparent: true, depthWrite: false,
  }), { y: 0.002, cast: false, receive: false });

  const sun = new THREE.DirectionalLight("#ffeedd", 2.3);
  sun.position.set(-5.5, 6.5, -2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 24 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.012;
  sun.shadow.radius = 5;
  scene.add(sun);
  // The die lights the cavity around it once it is running
  const glow = new THREE.PointLight("#ff5a1e", 0, 6, 2);
  glow.position.set(0, DIE_TOP + 1.3, -0.9);
  scene.add(glow);
  const sweep = new THREE.PointLight("#fff1df", 9, 12, 2);
  scene.add(sweep);

  // ---------- The clock ----------
  const C = RUN.cycles, LAST = C.length, RATE = 1.05, REST = 10; // REST: both operands forwarded, for a still frame
  let at = 0, shown = -1, entered = false;
  const target = new Float32Array(BLOCKS.length);
  function newCycle(n) {
    const c = C[Math.min(n, LAST - 1)], [f, d, e, m, w] = c.s.map((x) => x !== null);
    // imem, pc, control, registers, alu, hazard, dmem, forwarding
    target.set([f, f, d, d || w, e, !!c.stall, !!(c.rd || c.wr), !!c.fwd].map((x) => (x ? 1 : 0)));
    onCycle?.(Math.min(n, LAST - 1), n >= LAST);
  }

  // ---------- Pose and render ----------
  const post = film(renderer);
  const shots = [false, true].map((tall) => KEYS.map((k) => {
    const { cam, look } = tall ? k.tall : k;
    return { ...k, cam: new THREE.Vector3(...cam), look: new THREE.Vector3(...look) };
  }));
  const cam = new THREE.Vector3(), look = new THREE.Vector3(), v = new THREE.Vector3();
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  let W = 1, H = 1, wide = true, visible = true, started = false, scale = Math.min(devicePixelRatio, 2), frames = 0, slow = 0, p = 0;

  function resize() {
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    if (!W || !H) return;
    wide = W >= 860;
    renderer.setPixelRatio(scale);
    renderer.setSize(W, H, false);
    post.size(canvas.width, canvas.height);
    camera.aspect = W / H;
    if (wide) camera.setViewOffset(W, H, -W * 0.2, 0, W, H);
    else camera.setViewOffset(W, H, 0, H * 0.2, W, H);
    camera.updateProjectionMatrix();
  }
  // Resizing wipes the canvas, so it waits for the start of a frame that will redraw it.
  let stale = true;
  new ResizeObserver(() => (stale = true)).observe(canvas);

  if (!reduce && matchMedia("(hover: hover)").matches) {
    addEventListener("pointermove", (e) => {
      pointer.tx = (e.clientX / innerWidth) * 2 - 1;
      pointer.ty = (e.clientY / innerHeight) * 2 - 1;
    }, { passive: true });
  }

  const tags = [...labels.children], stageTags = tags.slice(BLOCKS.length), hotTag = stageTags[5], fwdTags = stageTags.slice(6);
  const place = (el, x, y, z, parent, o) => {
    el.style.opacity = o;
    el.style.visibility = o > 0.01 ? "visible" : "hidden";
    if (o <= 0.01) return;
    v.set(x, y, z).applyMatrix4(parent.matrixWorld).project(camera);
    el.style.setProperty("--x", `${(((v.x + 1) / 2) * W).toFixed(1)}px`);
    el.style.setProperty("--y", `${(((1 - v.y) / 2) * H).toFixed(1)}px`);
  };
  const signed = (n) => (n > 0x7fffffff ? n - 2 ** 32 : n);

  const clock = new THREE.Clock();
  function tick() {
    if (stale) { stale = false; resize(); }
    const raw = clock.getDelta(), dt = Math.min(raw, 0.05), t = reduce ? 4 : clock.elapsedTime;
    const goal = clamp(progress(), 0, KEYS.length - 1);
    p = reduce || !started ? goal : lerp(p, goal, 1 - Math.exp(-dt * 7));
    const keys = shots[wide ? 0 : 1], i = Math.min(Math.floor(p), KEYS.length - 2), f = ease(clamp((p - i - 0.12) / 0.76)), a = keys[i], b = keys[i + 1];
    cam.lerpVectors(a.cam, b.cam, f);
    look.lerpVectors(a.look, b.look, f);
    const mix = (k) => lerp(a[k], b[k], f);

    // The program starts from its first instruction each time the pipeline comes into view.
    if (reduce) at = REST;
    else {
      if (p > 3.55 && !entered) { entered = true; at = 0; }
      if (p < 3.3) entered = false;
      at = (at + Math.min(raw, 0.5) * RATE) % (LAST + 3);
    }
    const n = Math.floor(at), part = reduce ? 0.8 : at - n, slide = ease(clamp(part / 0.42));
    if (n !== shown) { shown = n; newCycle(n); }
    for (let k = 0; k < target.length; k++) act.value[k] = lerp(act.value[k], target[k], reduce ? 1 : 1 - Math.exp(-dt * 9));

    uT.value = t;
    uP.value = p;
    pointer.x += (pointer.tx - pointer.x) * (1 - Math.exp(-dt * 4));
    pointer.y += (pointer.ty - pointer.y) * (1 - Math.exp(-dt * 4));
    chip.rotation.y = mix("yaw") + (reduce ? 0 : Math.sin(t * 0.25) * 0.06 * step(2, 0.9, p)) + pointer.x * 0.08;
    contact.rotation.y = chip.rotation.y;
    pipe.rotation.y = pointer.x * 0.06;

    // Fit narrow or squarish screens by stepping back.
    const back = wide ? Math.max(1, 1.5 / (W / H)) : Math.max(0.8, 0.5 / (W / H));
    camera.position.copy(cam).sub(look).multiplyScalar(back).add(look);
    camera.position.y = Math.max(0.3, camera.position.y - pointer.y * 0.15);
    camera.lookAt(look);

    const L = mix("lift");
    lid.position.set(L * 0.5, LID_Y + Math.pow(L, 1.5) * 5.4, -L * 1.1);
    // Rise first, tilt after: tilting early would push the front edge through the package.
    const tilt = Math.sin(L * Math.PI) * ease(clamp(L / 0.42));
    lid.rotation.set(tilt * 0.5, L * 0.25, -tilt * 0.14);
    // Halfway up it would mirror the whole softbox and lose its lettering.
    lidTop.material.envMapIntensity = lidBody.material.envMapIntensity = 1 - 0.68 * step(0.02, 0.16, L) * step(0.46, 0.3, L);
    lid.visible = L < 0.97;
    live.value = step(0.6, 1.5, p);
    glow.intensity = live.value * 1.5;
    sweep.position.set(Math.sin(t * 0.35) * 3.4, 2.4, Math.cos(t * 0.35) * 1.6 + 1.2);
    sweep.intensity = 11 * step(1.6, 0.6, p);

    up.value = step(1.4, 1.95, p) * step(2.62, 2.1, p);
    sheets.visible = up.value > 0.001;
    const spread = step(2.3, 2.95, p) * step(3.75, 3.15, p);
    flow.value = spread;
    const layerY = (k) => lerp(DIE_TOP - 0.05, DIE_TOP + 0.09 + k * 0.2, spread);
    metals.forEach((m, k) => {
      m.group.visible = spread > 0.03;
      m.group.position.y = layerY(k);
    });
    vias.forEach((g, k) => {
      g.visible = spread > 0.03;
      g.position.y = layerY(k);
      g.scale.y = Math.max(0.001, layerY(k + 1) - layerY(k));
    });

    rise.value = step(3.3, 3.95, p);
    pipe.visible = shaft.visible = rise.value > 0.001;
    tickAt.value = part;
    let ex = -1;
    if (pipe.visible) {
      const solid = step(0.75, 1, rise.value);
      for (let k = 0; k < 7; k++) {
        const c = cards[k], w = n + 1 - k; // instruction w is in stage n - w
        const s = n - w - 1 + slide, real = w >= 0 && w < words.length, o = real ? clamp((s + 0.95) / 0.7) * clamp((4.75 - s) / 0.7) : 0;
        const hot = real ? clamp(1 - Math.abs(s - 2) * 1.6) : 0;
        c.g.visible = o > 0.01 && solid > 0.01;
        c.g.position.set((s - 2) * DX, 0, 0);
        c.u.k.value = o * solid;
        c.u.hot.value = hot;
        bits.material.uniforms.home.value[k].set((s - 2) * DX, 0, o, hot);
        if (real && c.slot !== w) {
          c.slot = w;
          for (let q = 0; q < 32; q++) bits.geometry.attributes.v.array[k * 32 + q] = (words[w] >>> (31 - q)) & 1;
          bits.geometry.attributes.v.needsUpdate = true;
        }
        if (hot > 0.6) ex = w;
      }
    }
    const now = C[Math.min(n, LAST - 1)], over = n >= LAST, fwd = over || !now.fwd ? [] : now.fwd;
    const queue = step(4.35, 4.9, p);
    arcs.forEach((arc, k) => {
      const on = fwd.includes(2 - k) ? step(0.38, 0.5, part) * (reduce ? 1 : step(1, 0.92, part)) : 0;
      arc.k.value = queue * (0.1 + on * 0.9);
      arc.go.value = on ? clamp((part - 0.42) / 0.3) * 1.15 : -0.3;
    });

    chip.updateMatrixWorld();
    pipe.updateMatrixWorld();
    camera.updateMatrixWorld();
    const names = step(0.85, 1, up.value), stages = step(0.85, 1, rise.value);
    anchors.forEach((q, k) => place(tags[k], q.x, q.y, q.z, chip, names));
    for (let k = 0; k < 5; k++) place(stageTags[k], (k - 2) * DX, -0.36, 0.29, pipe, stages);
    const held = ex >= 0 ? stages * step(0.3, 0.5, part) * (reduce ? 1 : step(1, 0.94, part)) : 0;
    if (ex >= 0) hotTag.textContent = RUN.asm[ex];
    place(hotTag, 0, 0.31, 0, pipe, held * (1 - queue));
    // Each arc carries the value it delivers, taken from the recorded run.
    [[2, 0.5, 0.36], [1, 1, 0.64]].forEach(([from, x, h], k) => {
      const port = fwd.indexOf(from);
      if (port >= 0) fwdTags[k].textContent = signed(now.alu[port]);
      place(fwdTags[k], x * DX, CARD / 2 + h, 0, pipe, port >= 0 ? queue * step(0.4, 0.5, part) * (reduce ? 1 : step(1, 0.92, part)) : 0);
    });

    post.render(scene, camera, t);
    if (!started) {
      started = true;
      document.documentElement.classList.add("scene-on");
    }
    // Slower devices get fewer pixels rather than fewer frames.
    if (++frames > 20 && raw < 0.25) {
      slow = lerp(slow, raw, 0.06);
      if (frames > 80 && slow > 0.024 && scale > 0.9) { scale = Math.max(0.9, scale * 0.8); frames = 0; slow = 0; stale = true; }
    }
  }

  const run = () => { clock.getDelta(); renderer.setAnimationLoop(visible && !document.hidden ? tick : null); };
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; run(); }).observe(canvas);
  document.addEventListener("visibilitychange", run);
  run();
}

// Product-shot surroundings: a dark room with one long softbox overhead and two thin strips to draw the edges.
function studio(renderer) {
  const room = new THREE.Scene();
  const box = (w, h, d, pos, color, power = 1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power) }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  room.add(new THREE.Mesh(new THREE.SphereGeometry(30, 24, 16), new THREE.MeshBasicMaterial({ color: "#15161a", side: THREE.BackSide })));
  box(40, 0.1, 40, [0, -8, 0.01], "#0b0b0d");
  box(9, 5, 0.1, [-5, 11, -7], "#ffeedc", 5);
  box(1.6, 12, 0.1, [12, 5, 1], "#cfe0ff", 6);
  box(1.2, 12, 0.1, [-13, 4, 3], "#fff3e2", 6);
  box(9, 1.2, 0.1, [2, 6, 13], "#ffe9d2", 1.6);
  box(12, 1.6, 0.1, [3, 3.2, -13], "#ffd9b4", 2.4);
  const gen = new THREE.PMREMGenerator(renderer);
  const map = gen.fromScene(room, 0.02).texture;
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
