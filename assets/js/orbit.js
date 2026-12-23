/*
  Hero scene: an imaging satellite over the Indian Ocean, reading the ground one line at a time.
  Earth, cloud and relief maps are crops of NASA Blue Marble imagery (lon 25..135 E, lat 60 N..40 S).
*/
import * as THREE from "three";

const R = 40; // Earth radius
const ALT = 9;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const rng = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;

// Hero, then under the telescope watching the scan line.
const KEYS = [
  { cam: [-4.6, 3.4, 9.4], look: [0, -0.9, 0], yaw: -1.02, fan: 0.6 },
  { cam: [-7.5, 4.4, 15.5], look: [0, -3.5, 0], yaw: -0.5, fan: 1 },
];

export async function mount({ canvas, progress, reduce }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#050608");
  scene.environment = surroundings(renderer);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 400);
  const aniso = renderer.capabilities.getMaxAnisotropy();

  // ---------- Earth ----------
  const loader = new THREE.TextureLoader();
  const url = (n) => new URL(`../../images/orbit/${n}.jpg`, import.meta.url).href;
  const [day, clouds, relief] = await Promise.all(["earth", "clouds", "relief"].map((n) => loader.loadAsync(url(n))));
  for (const t of [day, clouds, relief]) t.anisotropy = aniso;
  day.colorSpace = THREE.SRGBColorSpace;

  const rad = THREE.MathUtils.degToRad;
  const patch = (r) => new THREE.SphereGeometry(r, 200, 180, rad(205), rad(110), rad(30), rad(100));
  const globe = new THREE.Group(); // spins under the satellite
  const oriented = new THREE.Group(); // puts 12 N 78 E on top, north away from the camera
  {
    const phi = rad(180 + 78), th = rad(90 - 12);
    const up = new THREE.Vector3(-Math.cos(phi) * Math.sin(th), Math.cos(th), Math.sin(phi) * Math.sin(th));
    const north = new THREE.Vector3(0, 1, 0).addScaledVector(up, -up.y).normalize();
    const east = new THREE.Vector3().crossVectors(north, up);
    oriented.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(east, up, north.negate()).transpose());
  }
  globe.add(oriented);
  globe.position.y = -R - ALT;
  scene.add(globe);

  const ground = new THREE.Mesh(patch(R), new THREE.MeshStandardMaterial({ map: day, bumpMap: relief, bumpScale: 5, roughness: 0.82, metalness: 0, envMapIntensity: 0.25 }));
  // Blue Marble is a flat mosaic: let the sea reflect the sun and the land stay matte.
  ground.material.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <roughnessmap_fragment>",
      "float roughnessFactor = roughness; float sea = smoothstep(0.02, 0.12, diffuseColor.b - diffuseColor.r); roughnessFactor = mix(0.95, 0.48, sea); diffuseColor.rgb *= mix(1.15, 0.7, sea);");
  };
  const cloudMat = new THREE.MeshStandardMaterial({ color: "#ffffff", alphaMap: clouds, transparent: true, roughness: 1, depthWrite: false, envMapIntensity: 0.3 });
  const NOISE = `
    float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
    float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x), mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x), f.y); }
    float fbm(vec2 p){ return vn(p)*.5+vn(p*2.1+7.)*.27+vn(p*4.3+3.)*.15+vn(p*8.9)*.08; }
  `;
  cloudMat.onBeforeCompile = (s) => {
    s.fragmentShader = NOISE + s.fragmentShader.replace("#include <alphamap_fragment>",
      "float c = texture2D(alphaMap, vAlphaMapUv).g; float d = fbm(vAlphaMapUv*vec2(330.,300.)); diffuseColor.a *= smoothstep(.12,.95, c*1.25 + (d-.5)*.75*smoothstep(.04,.4,c));");
  };
  const cloudMesh = new THREE.Mesh(patch(R + 0.16), cloudMat);
  const shade = new THREE.Mesh(patch(R + 0.03), new THREE.MeshBasicMaterial({ color: "#04070d", alphaMap: clouds, transparent: true, opacity: 0.45, depthWrite: false }));
  shade.rotation.y = 0.003;
  oriented.add(ground, shade, cloudMesh);

  // Air: a thin shell that brightens towards the limb on the sunlit side
  const sunDir = new THREE.Vector3(-0.62, 0.62, 0.48).normalize();
  const air = (r, side, body) => new THREE.Mesh(new THREE.SphereGeometry(r, 128, 96), new THREE.ShaderMaterial({
    side, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { sun: { value: sunDir } },
    vertexShader: "varying vec3 n, p; void main(){ vec4 w = modelMatrix * vec4(position,1.); p = w.xyz; n = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix*viewMatrix*w; }",
    fragmentShader: `uniform vec3 sun; varying vec3 n, p; void main(){ float v = dot(normalize(n), normalize(cameraPosition-p)); float l = smoothstep(-.25,.7,dot(normalize(n),sun)); ${body} }`,
  }));
  const haze = air(R + 0.2, THREE.FrontSide, "float f = pow(1.-clamp(v,0.,1.), 3.2); gl_FragColor = vec4(vec3(.32,.58,1.)*f*l*.95, 1.);");
  const halo = air(R + 1.5, THREE.BackSide, "float f = pow(clamp(-v*2.9,0.,1.), 2.6); gl_FragColor = vec4(vec3(.22,.48,1.)*f*l*1.1, 1.);");
  haze.position.copy(globe.position);
  halo.position.copy(globe.position);
  scene.add(haze, halo);

  // Stars, all behind the Earth
  {
    const r = rng(9), n = 900, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.set(r() * 2 - 1, r() * 1.2 - 0.2, -r()).normalize().multiplyScalar(250).toArray(pos, i * 3);
      const b = 0.12 + r() ** 5 * 0.9;
      col.set([b, b, b * (0.9 + r() * 0.25)], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true })));
  }

  // ---------- Satellite ----------
  const sat = new THREE.Group();
  scene.add(sat);
  const tex = (w, h, draw, srgb) => {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    draw(c.getContext("2d"), w, h);
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    return t;
  };
  const add = (geo, mat, x = 0, y = 0, z = 0, parent = sat) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);

  // Insulation foil: ridged noise makes long sharp creases with soft hollows between them.
  const crinkle = tex(512, 512, (g, S) => {
    const r = rng(41), H = new Float32Array(S * S);
    for (const [n, amp] of [[4, 1], [9, 0.62], [19, 0.3], [41, 0.1]]) {
      const v = Float32Array.from({ length: n * n }, r);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const fx = (x / S) * n, fy = (y / S) * n, ix = Math.floor(fx), iy = Math.floor(fy), a = ease(fx - ix), b = ease(fy - iy);
        const at = (p, q) => v[(q % n) * n + (p % n)];
        const m = lerp(lerp(at(ix, iy), at(ix + 1, iy), a), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), a), b);
        H[y * S + x] += amp * (1 - Math.abs(m * 2 - 1)) ** 2 * (14 / Math.sqrt(n));
      }
    }
    const img = g.createImageData(S, S), h = (x, y) => H[((y + S) % S) * S + ((x + S) % S)];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dx = (h(x - 1, y) - h(x + 1, y)) * 3.2, dy = (h(x, y - 1) - h(x, y + 1)) * 3.2, l = Math.hypot(dx, dy, 1);
      img.data.set([128 + (dx / l) * 127, 128 + (dy / l) * 127, 128 + 127 / l, 255], (y * S + x) * 4);
    }
    g.putImageData(img, 0, 0);
  });
  const foil = new THREE.MeshStandardMaterial({ color: "#e8ac52", metalness: 1, roughness: 0.3, normalMap: crinkle, normalScale: new THREE.Vector2(0.9, 0.9) });
  const white = new THREE.MeshStandardMaterial({ color: "#e9ebee", roughness: 0.5, metalness: 0.05 });
  const black = new THREE.MeshStandardMaterial({ color: "#0c0d10", roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide });
  const metal = new THREE.MeshStandardMaterial({ color: "#c6cad1", roughness: 0.32, metalness: 1 });
  const carbon = new THREE.MeshStandardMaterial({ color: "#1b1d22", roughness: 0.45, metalness: 0.3 });

  // Bus: foil core inside an aluminium frame, with white radiators on the sides
  add(box(1.02, 1.3, 1.02), foil);
  for (const x of [-0.52, 0.52]) for (const z of [-0.52, 0.52]) add(box(0.026, 1.33, 0.026), carbon, x, 0, z);
  for (const y of [-0.67, 0.67]) {
    for (const z of [-0.52, 0.52]) add(box(1.06, 0.026, 0.026), carbon, 0, y * 0.98, z);
    for (const x of [-0.52, 0.52]) add(box(0.026, 0.026, 1.06), carbon, x, y * 0.98, 0);
  }
  const radiator = tex(256, 256, (g, S) => {
    g.fillStyle = "#e6e8ea"; g.fillRect(0, 0, S, S);
    g.strokeStyle = "#a9adb4"; g.lineWidth = 2;
    for (let i = 0; i <= 4; i++) { g.strokeRect(0, (i * S) / 4, S, S / 4); g.strokeRect((i * S) / 4, 0, S / 4, S); }
    g.fillStyle = "#8d9199";
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (const [a, b] of [[8, 8], [56, 8], [8, 56], [56, 56]]) g.fillRect(i * 64 + a - 2, j * 64 + b - 2, 4, 4);
  }, true);
  add(box(0.72, 0.86, 0.03), new THREE.MeshStandardMaterial({ map: radiator, roughness: 0.42 }), 0, 0.12, 0.525);
  add(box(0.34, 0.2, 0.09), carbon, -0.2, -0.47, 0.54);
  add(box(0.18, 0.2, 0.07), white, 0.22, -0.47, 0.54);

  // Telescope looking straight down
  const scope = new THREE.Group();
  scope.position.y = -0.66;
  sat.add(scope);
  add(new THREE.CylinderGeometry(0.44, 0.44, 0.14, 64), metal, 0, -0.05, 0, scope);
  add(new THREE.CylinderGeometry(0.36, 0.38, 0.62, 64, 1, true), foil, 0, -0.4, 0, scope);
  add(new THREE.CylinderGeometry(0.345, 0.365, 0.62, 64, 1, true), black, 0, -0.4, 0, scope);
  const rim = add(new THREE.TorusGeometry(0.372, 0.016, 12, 80), black, 0, -0.71, 0, scope);
  rim.rotation.x = Math.PI / 2;
  const glass = add(new THREE.CircleGeometry(0.34, 64), new THREE.MeshPhysicalMaterial({ color: "#1a2450", metalness: 0.6, roughness: 0.05, clearcoat: 1, iridescence: 1, iridescenceIOR: 1.8, side: THREE.DoubleSide }), 0, -0.42, 0, scope);
  glass.rotation.x = Math.PI / 2;

  // Star trackers, sun sensor and downlink dish
  for (const [x, tilt] of [[-0.24, 0.5], [0.1, -0.35]]) {
    const t = new THREE.Group();
    t.position.set(x, 0.78, -0.12);
    t.rotation.set(-0.5, 0, tilt);
    sat.add(t);
    add(new THREE.CylinderGeometry(0.085, 0.085, 0.12, 32), white, 0, 0, 0, t);
    add(new THREE.CylinderGeometry(0.13, 0.075, 0.2, 32, 1, true), black, 0, 0.15, 0, t);
  }
  add(box(0.2, 0.09, 0.2), carbon, 0.33, 0.72, 0.28);
  {
    const arm = new THREE.Group();
    arm.position.set(0.3, -0.66, 0.42);
    sat.add(arm);
    add(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 12), metal, 0.1, -0.12, 0.06, arm);
    const dish = new THREE.Group();
    dish.position.set(0.12, -0.3, 0.08);
    dish.rotation.set(2.6, 0, -0.45);
    arm.add(dish);
    const prof = Array.from({ length: 12 }, (_, i) => new THREE.Vector2(0.004 + i * 0.019, (i / 11) ** 2 * 0.075));
    add(new THREE.LatheGeometry(prof, 48), new THREE.MeshStandardMaterial({ color: "#f1f2f4", roughness: 0.4, side: THREE.DoubleSide }), 0, 0, 0, dish);
    add(new THREE.CylinderGeometry(0.018, 0.03, 0.05, 16), metal, 0, 0.13, 0, dish);
    for (let i = 0; i < 3; i++) {
      const s = add(new THREE.CylinderGeometry(0.004, 0.004, 0.17, 6), metal, Math.cos(i * 2.09) * 0.075, 0.09, Math.sin(i * 2.09) * 0.075, dish);
      s.rotation.set(-Math.sin(i * 2.09) * 0.9, 0, Math.cos(i * 2.09) * 0.9);
    }
  }

  // Solar wings
  const cells = tex(512, 768, (g, W, H) => {
    const r = rng(3);
    g.fillStyle = "#b9bdc6"; g.fillRect(0, 0, W, H);
    const cx = 6, cy = 12, w = W / cx, h = H / cy;
    for (let i = 0; i < cx; i++) for (let j = 0; j < cy; j++) {
      const v = r() * 9;
      g.fillStyle = `rgb(${14 + v},${20 + v},${52 + v * 2.2})`;
      const x = i * w + 2.5, y = j * h + 2.5, a = w - 5, b = h - 5, c = 9;
      g.beginPath(); // clipped corners, like real space-grade cells
      g.moveTo(x + c, y); g.lineTo(x + a - c, y); g.lineTo(x + a, y + c); g.lineTo(x + a, y + b); g.lineTo(x, y + b); g.lineTo(x, y + c); g.fill();
      g.fillStyle = "rgba(190,198,215,.42)";
      for (let k = 1; k < 9; k++) g.fillRect(x + (a * k) / 9, y + 3, 0.8, b - 4);
      g.fillRect(x, y + b - 5, a, 2);
    }
  }, true);
  const cellMat = new THREE.MeshPhysicalMaterial({ map: cells, metalness: 0.35, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 });
  const wings = [];
  for (const side of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.x = side * 0.54;
    sat.add(wing);
    wings.push(wing);
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.14, 24), metal, side * 0.07, 0, 0, wing).rotation.z = Math.PI / 2;
    for (const z of [-0.3, 0.3]) {
      const yoke = add(new THREE.CylinderGeometry(0.014, 0.014, 0.52, 10), carbon, side * 0.33, 0, z / 2, wing);
      yoke.rotation.set(0, (-side * z) / 0.6, Math.PI / 2);
      yoke.rotation.order = "YXZ";
    }
    for (let i = 0; i < 3; i++) {
      const x = side * (1.04 + i * 0.99);
      add(box(0.95, 0.03, 1.42), carbon, x, 0, 0, wing);
      const face = new THREE.PlaneGeometry(0.92, 1.38);
      face.rotateX(-Math.PI / 2);
      add(face, cellMat, x, 0.0165, 0, wing).castShadow = false;
      if (i) for (const z of [-0.45, 0.45]) add(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 10), metal, x - side * 0.495, 0, z, wing).rotation.x = Math.PI / 2;
    }
    wing.rotation.x = 0.62; // towards the sun
  }

  // ---------- Pushbroom: one fan of view, one bright line, and the strip already read ----------
  const HALF = 0.085; // half swath, radians at the Earth's centre
  const onGround = (across, along, lift = 0.24) => {
    const r = R + lift;
    return new THREE.Vector3(Math.sin(across) * r, Math.cos(across) * Math.cos(along) * r - R - ALT, Math.cos(across) * Math.sin(along) * r);
  };
  const lens = new THREE.Vector3(0, -1.36, 0);
  const segs = 48, fanPos = [], fanA = [];
  for (let i = 0; i < segs; i++) {
    const a = onGround(lerp(-HALF, HALF, i / segs), 0), b = onGround(lerp(-HALF, HALF, (i + 1) / segs), 0);
    fanPos.push(...lens.toArray(), ...a.toArray(), ...b.toArray());
    fanA.push(0.5, 0.035, 0.035);
  }
  const fanGeo = new THREE.BufferGeometry();
  fanGeo.setAttribute("position", new THREE.Float32BufferAttribute(fanPos, 3));
  fanGeo.setAttribute("a", new THREE.Float32BufferAttribute(fanA, 1));
  const glow = (geo, frag) => {
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { k: { value: 1 }, t: { value: 0 } },
      vertexShader: "attribute float a; varying float A; varying vec2 U; void main(){ A=a; U=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `uniform float k, t; varying float A; varying vec2 U; void main(){ ${frag} }`,
    }));
    m.renderOrder = 3;
    scene.add(m);
    return m;
  };
  fanGeo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(segs * 6), 2));
  const fan = glow(fanGeo, "gl_FragColor=vec4(vec3(1.,.36,.46)*A*k*.62,1.);");
  const strip = (from, to, lift, rows) => {
    const g = new THREE.PlaneGeometry(1, 1, 40, rows), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) onGround(p.getX(i) * 2 * HALF, lerp(from, to, p.getY(i) + 0.5), lift).toArray(p.array, i * 3);
    g.setAttribute("a", new THREE.Float32BufferAttribute(new Float32Array(p.count), 1));
    return g;
  };
  // The satellite flies north (away from the camera), so the strip already read trails towards us.
  const swath = glow(strip(0.62, 0, 0.22, 90), "float e=smoothstep(0.,.02,U.x)*smoothstep(1.,.98,U.x); float s=.86+.14*step(.5,fract((U.y*90.)+t)); gl_FragColor=vec4(vec3(1.,.30,.42)*e*s*pow(U.y,1.7)*.42*k,1.);");
  const line = glow(strip(0.0011, -0.0011, 0.26, 1), "gl_FragColor=vec4(vec3(1.,.72,.76)*1.5*k,1.);");

  // ---------- Light ----------
  const sun = new THREE.DirectionalLight("#fff4e6", 3.4);
  sun.position.copy(sunDir).multiplyScalar(14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 4, far: 24 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.01;
  scene.add(sun);
  const earthshine = new THREE.DirectionalLight("#6f9ed6", 0.7);
  earthshine.position.set(1, -6, 2);
  scene.add(earthshine);

  // ---------- Frame ----------
  const v = (a) => new THREE.Vector3(...a);
  const now = { cam: v(KEYS[0].cam), look: v(KEYS[0].look), fan: KEYS[0].fan };
  const to = { cam: v([0, 0, 0]), look: v([0, 0, 0]) };
  const [A, B] = KEYS.map((k) => ({ cam: v(k.cam), look: v(k.look), fan: k.fan }));
  const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  let yaw = KEYS[0].yaw, wide = true, visible = true, started = false;
  const resize = () => {
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H) return;
    wide = W >= 860;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    if (wide) camera.setViewOffset(W, H, -W * 0.2, 0, W, H);
    else camera.setViewOffset(W, H, 0, H * 0.24, W, H);
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  if (!reduce && matchMedia("(hover: hover)").matches) addEventListener("pointermove", (e) => { ptr.tx = e.clientX / innerWidth - 0.5; ptr.ty = e.clientY / innerHeight - 0.5; }, { passive: true });

  const clock = new THREE.Clock();
  const tick = () => {
    const dt = Math.min(clock.getDelta(), 0.05), t = reduce ? 0 : clock.elapsedTime;
    const f = ease(clamp((progress() - 0.12) / 0.76));
    const k = reduce || !started ? 1 : 1 - Math.exp(-dt * 6);
    now.cam.lerp(to.cam.lerpVectors(A.cam, B.cam, f), k);
    now.look.lerp(to.look.lerpVectors(A.look, B.look, f), k);
    now.fan = lerp(now.fan, lerp(A.fan, B.fan, f), k);
    yaw = lerp(yaw, lerp(KEYS[0].yaw, KEYS[1].yaw, f), k);
    ptr.x += (ptr.tx - ptr.x) * (1 - Math.exp(-dt * 3));
    ptr.y += (ptr.ty - ptr.y) * (1 - Math.exp(-dt * 3));
    const back = wide ? Math.max(1, 1.55 / camera.aspect) : Math.max(1.25, 0.72 / camera.aspect);
    camera.position.copy(now.cam).sub(now.look).multiplyScalar(back).add(now.look);
    camera.position.x += ptr.x * 0.9;
    camera.position.y -= ptr.y * 0.6;
    camera.lookAt(now.look);
    globe.rotation.x = Math.sin(t * 0.02) * 0.09;
    cloudMesh.rotation.y = Math.sin(t * 0.017) * 0.012;
    sat.rotation.set(Math.sin(t * 0.3) * 0.012, yaw + Math.sin(t * 0.21) * 0.02, Math.sin(t * 0.26) * 0.012);
    for (const m of [fan, swath, line]) m.material.uniforms.k.value = now.fan;
    swath.material.uniforms.t.value = t * 1.4;
    renderer.render(scene, camera);
    if (!started) { started = true; document.documentElement.classList.add("scene-on"); }
  };
  const run = () => renderer.setAnimationLoop(visible && !document.hidden ? tick : null);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; run(); }).observe(canvas);
  document.addEventListener("visibilitychange", run);
  run();
}

// What the metal reflects: black sky, a hard sun, and the blue Earth filling everything below.
function surroundings(renderer) {
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.SphereGeometry(20, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, vertexShader: "varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: "varying vec3 d; void main(){ float e=smoothstep(-.12,-.3,d.y); vec3 c=mix(vec3(.13,.14,.165), mix(vec3(.62,.8,1.05),vec3(.16,.27,.42),smoothstep(-.25,-.8,d.y)), e); gl_FragColor=vec4(c,1.); }",
  })));
  const lamp = (x, y, z, s, p) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(s, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color("#fff2df").multiplyScalar(p) }));
    m.position.set(x, y, z);
    room.add(m);
  };
  lamp(-9, 9, 7, 2.6, 22);
  lamp(10, 5, 8, 3.2, 1.6);
  const gen = new THREE.PMREMGenerator(renderer), map = gen.fromScene(room, 0.015).texture;
  gen.dispose();
  return map;
}
