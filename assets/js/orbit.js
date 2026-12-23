/*
  Opening scene, one continuous shot driven by scroll. Every point is a real pixel of the Indian Pines
  scene: scanned off the ground, fanned out into bands, compressed, sent down in frames, rebuilt.
  Earth maps are crops of NASA Blue Marble and Black Marble imagery (lon 25..135 E, lat 60 N..40 S).
*/
import * as THREE from "three";

const R = 40; // Earth radius
const ALT = 9;
const DRIFT = 0.006; // ground speed, rad/s
const HALF = 0.085; // half swath, rad
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const step = (a, b, x) => ease(clamp((x - a) / (b - a)));
const rng = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const v3 = (a) => new THREE.Vector3(...a);

// One camera pose per chapter. `far` backs the camera off on tall phone screens.
const KEYS = [
  { cam: [-4.4, 2.9, 9.6], look: [0, -1.0, 0], far: 1.3, yaw: -1.02, lift: 0, fan: 0.7 },
  { cam: [-6.4, 0.2, 10.5], look: [0, -5.9, 0.6], far: 1.45, yaw: -0.5, lift: 0, fan: 1 },
  { cam: [-7.2, -1.4, 13.2], look: [0, -4.1, 2], far: 1.75, yaw: -0.4, lift: 5, fan: 0 },
  { cam: [5.6, -2.0, 13.6], look: [0, -4.4, 2], far: 2.05, yaw: 0.4, lift: 5, fan: 0 },
  { cam: [-17, -0.4, 5.2], look: [0.6, -5.0, -5.2], far: 1.25, yaw: -1.75, lift: 0.9, fan: 0 },
  { cam: [-0.6, -3.2, 12.4], look: [0, -4.0, 2], far: 1.7, yaw: 0, lift: 6, fan: 0 },
];

const NOISE = `
  float h2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x), mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x), f.y); }
  float fbm(vec2 p){ return vn(p)*.5+vn(p*2.1+7.)*.27+vn(p*4.3+3.)*.15+vn(p*8.9)*.08; }
`;

export async function mount({ canvas, progress, reduce }) {
  const small = Math.min(innerWidth, innerHeight) < 600;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#020306");
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 400);
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  // Morning over India: the sun is low in the east, and it is still night to the west.
  const sunDir = new THREE.Vector3(0.88, 0.25, 0.4).normalize();
  scene.environment = surroundings(renderer, sunDir);

  const loader = new THREE.TextureLoader();
  const url = (n) => new URL(`../../images/orbit/${n}.jpg`, import.meta.url).href;
  const [day, night, clouds, relief, layers] = await Promise.all(["earth", "night", "clouds", "relief", "layers"].map((n) => loader.loadAsync(url(n))));
  for (const t of [day, night, clouds, relief]) t.anisotropy = aniso;
  for (const t of [day, night, layers]) t.colorSpace = THREE.SRGBColorSpace;
  layers.minFilter = layers.magFilter = THREE.NearestFilter;
  layers.generateMipmaps = false;

  // ---------- Earth ----------
  const rad = THREE.MathUtils.degToRad;
  const globe = new THREE.Group(), oriented = new THREE.Group(); // 12 N 78 E on top, north away from the camera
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
  const earth = new THREE.ShaderMaterial({
    uniforms: { day: { value: day }, night: { value: night }, clouds: { value: clouds }, relief: { value: relief }, sun: { value: sunDir } },
    vertexShader: "varying vec2 U; varying vec3 N, P, E, T; void main(){ U=uv; mat3 m=mat3(modelMatrix); N=m*normal; vec3 e=normalize(vec3(normal.z,0.,-normal.x)); E=m*e; T=m*cross(normal,e); vec4 w=modelMatrix*vec4(position,1.); P=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }",
    fragmentShader: `uniform sampler2D day, night, clouds, relief; uniform vec3 sun; varying vec2 U; varying vec3 N, P, E, T; ${NOISE}
      float cloud(vec2 u){ float c=texture2D(clouds,u).g; float d=fbm(u*vec2(330.,300.)); return smoothstep(.12,1.02,c*1.2+(d-.5)*.42*smoothstep(.02,.5,c)); }
      void main(){
        vec3 n=normalize(N), e=normalize(E), t=normalize(T), v=normalize(cameraPosition-P);
        vec2 s2=vec2(dot(sun,e),dot(sun,t));
        float px=1./1400.;
        float hx=texture2D(relief,U+vec2(px,0.)).g-texture2D(relief,U-vec2(px,0.)).g, hy=texture2D(relief,U+vec2(0.,px)).g-texture2D(relief,U-vec2(0.,px)).g;
        vec3 b=normalize(n-(e*hx+t*hy)*1.7);
        float l=dot(n,sun), lb=dot(b,sun);
        float c=cloud(U), cs=cloud(U+s2*.0042), ct=cloud(U+s2*.0016);
        vec3 a=texture2D(day,U).rgb;
        float sea=smoothstep(.004,.05,a.b-a.r);
        a=mix(a*1.5,a*vec3(.55,.8,1.),sea);
        a*=.86+.28*fbm(U*900.);
        float lit=smoothstep(-.03,.42,mix(lb,l,sea*.8));
        vec3 warm=mix(vec3(1.,.42,.16),vec3(1.,.93,.84),smoothstep(-.02,.24,l));
        vec3 col=a*lit*warm*3.1*(1.-.62*cs);
        float spec=pow(max(dot(reflect(-sun,normalize(n+(vec3(vn(U*2600.),0.,vn(U*2600.+9.))-.5)*.05)),v),0.),26.);
        col+=sea*spec*warm*1.5*(1.-cs)*smoothstep(0.,.1,l);
        float cl=smoothstep(-.09,.36,l+(c-ct)*.5);
        col=mix(col,(vec3(1.)*cl*warm*1.75+vec3(.012,.018,.035)),c*.95);
        vec3 city=texture2D(night,U).rgb; float g=max(city.r-.35*city.b-.012,0.);
        col+=vec3(1.,.62,.27)*(g*5.+g*g*46.)*(1.-smoothstep(-.06,.14,l))*(1.-.8*c);
        float f=pow(1.-max(dot(n,v),0.),3.);
        vec3 air=mix(vec3(.75,.3,.14),vec3(.2,.46,1.),smoothstep(-.06,.14,l))*smoothstep(-.14,.34,l);
        col=mix(col,air*1.15,clamp(f*.95+.05*smoothstep(0.,.4,l),0.,.93));
        gl_FragColor=vec4(col,1.);
      }`,
  });
  oriented.add(new THREE.Mesh(new THREE.SphereGeometry(R, 200, 180, rad(205), rad(110), rad(30), rad(100)), earth));
  const halo = new THREE.Mesh(new THREE.SphereGeometry(R + 1.3, 160, 120), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { sun: { value: sunDir } },
    vertexShader: "varying vec3 n, p; void main(){ vec4 w=modelMatrix*vec4(position,1.); p=w.xyz; n=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }",
    fragmentShader: "uniform vec3 sun; varying vec3 n, p; void main(){ float v=-dot(normalize(n),normalize(cameraPosition-p)), l=dot(normalize(n),sun); float f=pow(clamp(v*3.1,0.,1.),3.4); vec3 c=mix(vec3(1.,.36,.12),vec3(.2,.48,1.),smoothstep(-.06,.22,l))*smoothstep(-.26,.3,l); gl_FragColor=vec4(c*f*1.5,1.); }",
  }));
  halo.position.copy(globe.position);
  scene.add(halo);
  {
    const r = rng(9), n = 1400, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.set(r() * 2 - 1, r() * 1.2 - 0.2, -r()).normalize().multiplyScalar(250).toArray(pos, i * 3);
      const b = 0.05 + r() ** 7 * 1.6, w = r();
      col.set([b * (0.8 + w * 0.3), b * 0.92, b * (1.2 - w * 0.4)], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: small ? 2.2 : 1.8, sizeAttenuation: false, vertexColors: true })));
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
    g.fillStyle = "#7d88a8"; g.fillRect(0, 0, W, H);
    const cx = 6, cy = 12, w = W / cx, h = H / cy;
    for (let i = 0; i < cx; i++) for (let j = 0; j < cy; j++) {
      const v = r() * 9;
      g.fillStyle = `rgb(${26 + v},${38 + v},${98 + v * 2.6})`;
      const x = i * w + 1.5, y = j * h + 1.5, a = w - 3, b = h - 3, c = 8;
      g.beginPath(); // clipped corners, like real space-grade cells
      g.moveTo(x + c, y); g.lineTo(x + a - c, y); g.lineTo(x + a, y + c); g.lineTo(x + a, y + b); g.lineTo(x, y + b); g.lineTo(x, y + c); g.fill();
      g.fillStyle = "rgba(190,198,215,.3)";
      for (let k = 1; k < 9; k++) g.fillRect(x + (a * k) / 9, y + 3, 0.8, b - 4);
      g.fillRect(x, y + b - 5, a, 2);
    }
  }, true);
  const cellMat = new THREE.MeshPhysicalMaterial({ map: cells, metalness: 0.2, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.12, envMapIntensity: 0.6 });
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
    wing.rotation.x = 0.95; // towards the sun
  }

  // ---------- Telescope view ----------
  const onGround = (across, along, lift = 0.1) => {
    const r = R + lift;
    return new THREE.Vector3(Math.sin(across) * r, Math.cos(across) * Math.cos(along) * r - R - ALT, Math.cos(across) * Math.sin(along) * r);
  };
  const glow = (geo, frag, parent = scene) => {
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { k: { value: 1 }, t: { value: 0 } },
      vertexShader: "varying vec2 U; void main(){ U=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `uniform float k, t; varying vec2 U; void main(){ ${frag} }`,
    }));
    m.renderOrder = 3;
    parent.add(m);
    return m;
  };
  const fan = (() => {
    const g = new THREE.PlaneGeometry(1, 1, 60, 1), p = g.attributes.position, top = [0, -1.36, 0];
    for (let i = 0; i < p.count; i++) (p.getY(i) > 0 ? v3(top) : onGround(p.getX(i) * 2 * HALF, 0)).toArray(p.array, i * 3);
    return glow(g, "float s=.55+.45*sin(U.x*190.)*sin(U.x*47.+t); float e=smoothstep(0.,.03,U.x)*smoothstep(1.,.97,U.x); gl_FragColor=vec4(vec3(1.,.34,.42)*k*e*(pow(U.y,7.)*.5+.03+.045*s*(1.-U.y)),1.);", sat);
  })();
  const line = (() => {
    const g = new THREE.PlaneGeometry(1, 1, 60, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) onGround(p.getX(i) * 2 * HALF, p.getY(i) * 0.0022, 0.13).toArray(p.array, i * 3);
    return glow(g, "gl_FragColor=vec4(vec3(1.,.5,.52)*3.2*k,1.);");
  })();

  // ---------- The pixels ----------
  const COLS = 128, N = small ? 5 : 8, count = COLS * COLS * N;
  const STACK = 4.2, IMAGE = 4.6, STACK_AT = [0, -4.1, 2], IMAGE_AT = [0, -4.0, 2];
  const from = new THREE.Vector3(0, -0.4, 0), to = onGround(0.05, -0.33, 0);
  const dir = to.clone().sub(from).normalize(), side = new THREE.Vector3(1, 0, 0), upv = new THREE.Vector3().crossVectors(dir, side).normalize();
  const uni = {
    map: { value: layers }, p: { value: 0 }, t: { value: 0 }, px: { value: 1 }, turn: { value: new THREE.Matrix3() }, face: { value: new THREE.Matrix3() },
    A: { value: from }, G: { value: to }, X: { value: side }, Y: { value: upv }, Z: { value: dir },
  };
  const points = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    uniforms: uni,
    vertexShader: `
      attribute float id; uniform sampler2D map; uniform float p, t, px; uniform mat3 turn, face; uniform vec3 A, G, X, Y, Z; varying vec3 C;
      ${NOISE}
      float sm(float a, float b, float x){ x=clamp((x-a)/(b-a),0.,1.); return x*x*(3.-2.*x); }
      void main(){
        float c=mod(id,128.), r=floor(mod(id,16384.)/128.), l=floor(id/16384.), z=l/${(N - 1).toFixed(1)}, h=h2(vec2(c+l*3.1,r)+.5), first=step(l,.5);
        // 1. On the ground: the newest line sits under the telescope and older ones drift away
        float al=mod(r/128.*${(2 * HALF).toFixed(3)}+t*${DRIFT}, ${(2 * HALF).toFixed(3)}), ac=((c+.5)/128.-.5)*${(2 * HALF).toFixed(3)}, rr=${(R + 0.12).toFixed(2)};
        vec3 g=vec3(sin(ac)*rr, cos(ac)*cos(al)*rr-${(R + ALT).toFixed(1)}, cos(ac)*sin(al)*rr);
        float gs=.0535*sm(1.,.8,al/${(2 * HALF).toFixed(3)})*first;
        // 2. Bands fanned out, then squeezed to 48 % of the volume: 440 of 922 Mbit/s
        float m1=sm(0.,1.,(p-1.22)*2.5-(1.-al/${(2 * HALF).toFixed(3)})*.55-h*.22);
        float sq=sm(2.25,2.85,p);
        vec3 q=vec3((c+.5)/128.-.5, .5-(r+.5)/128., .5-z)*vec3(${STACK},${STACK},mix(4.4,4.1,sq))*mix(1.,.8,sq);
        q.z+=sin(z*6.283+t*.8)*.05*(1.-sq);
        vec3 s=vec3(${STACK_AT.map((v) => v.toFixed(2))})+turn*q; float ss=${(STACK / 128).toFixed(4)}*mix(1.,.8,sq);
        // 3. Frames: 1,024 pixels each, one after another down the link
        float i=r*128.+c, f=floor(i/1024.), j=mod(i,1024.), u=fract(f/16.+t*.035);
        vec3 k=mix(A,G,u)+X*((mod(j,32.)+.5)/32.-.5)*1.1+Y*((floor(j/32.)+.5)/32.-.5)*1.1+Z*(z-.5)*.24;
        float ks=.036*sm(0.,.07,u)*sm(1.,.95,u), m2=sm(0.,1.,(p-3.2)*2.4-f/16.*.45-h*.2);
        // 4. The image again, every pixel back in its place
        vec3 e=vec3(${IMAGE_AT.map((v) => v.toFixed(2))})+face*vec3(((c+.5)/128.-.5)*${IMAGE},(.5-(r+.5)/128.)*${IMAGE},-l*.004);
        float m3=sm(0.,1.,(p-4.2)*2.3-r/128.*.35-h*.35), es=${(IMAGE / 128).toFixed(4)}*mix(1.,first,sm(.8,1.,m3));
        vec3 w=mix(mix(mix(g,s,m1),k,m2),e,m3);
        float fly=m1*(1.-m1)*4.+m2*(1.-m2)*4.+m3*(1.-m3)*4.;
        vec3 d=vec3(vn(vec2(h*40.,t*.3+l)),vn(vec2(h*70.+9.,t*.3)),vn(vec2(h*55.+4.,t*.3+l)))-.5;
        w+=d*fly*1.5;
        float size=mix(mix(mix(gs,ss,m1),ks,m2),es,m3)*(1.-.35*min(fly,1.));
        vec3 a=texture2D(map,vec2((floor(z*7.+.5)*128.+c+.5)/1024.,1.-(r+.5)/128.)).rgb;
        // Noise strikes half way down; the ground repairs it
        float in4=m2*(1.-m3), hit=step(.93,h2(vec2(h*91.,f)))*in4;
        float bad=hit*sm(.3,.36,u)*(1.-sm(.56,.6,u)), good=hit*sm(.56,.6,u)*(1.-sm(.9,.99,u));
        a=mix(a,dot(a,vec3(.4,.4,.2))*vec3(.62,.78,1.)*1.1,in4*.9);
        a=mix(a,vec3(4.,.22,.34),bad); a=mix(a,vec3(.3,1.9,5.),good);
        C=a*(1.05+.7*min(fly,1.))*mix(.75,1.,max(m1,m3));
        vec4 mv=viewMatrix*vec4(w,1.);
        gl_Position=projectionMatrix*mv;
        gl_PointSize=size*1.1*(1.+bad*.7)*px/-mv.z;
        if(size<.0005) gl_Position=vec4(2.,2.,2.,1.);
      }`,
    fragmentShader: "varying vec3 C; void main(){ gl_FragColor=vec4(C,1.); }",
  }));
  points.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  points.geometry.setAttribute("id", new THREE.BufferAttribute(Float32Array.from({ length: count }, (_, i) => i), 1));
  points.frustumCulled = false;
  scene.add(points);
  // The size it was before compression
  const ghost = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(STACK, STACK, 4.4)), new THREE.LineBasicMaterial({ color: "#aeb9cf", transparent: true, opacity: 0, depthWrite: false }));
  ghost.position.set(...STACK_AT);
  scene.add(ghost);
  const station = glow(new THREE.CircleGeometry(1.5, 64), "float d=length(U-.5)*2.; float w=fract(t*.5); float ring=smoothstep(.07,0.,abs(d-w))*(1.-w)+smoothstep(.16,.0,d)*1.6; gl_FragColor=vec4(vec3(.45,.8,1.4)*ring*k,1.);");
  station.position.copy(onGround(0.05, -0.33, 0.12));
  station.lookAt(station.position.clone().multiplyScalar(2).sub(globe.position));

  // ---------- Light ----------
  const sun = new THREE.DirectionalLight("#ffe3c2", 4.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 4, far: 24 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.012;
  scene.add(sun, sun.target);
  const earthshine = new THREE.DirectionalLight("#5f8fd0", 0.75);
  earthshine.position.set(0.5, -6, 2.5);
  scene.add(earthshine);

  // ---------- Film: glow, tone curve, grain ----------
  const post = film(renderer);

  // ---------- Frame ----------
  const poses = KEYS.map((k) => ({ ...k, cam: v3(k.cam), look: v3(k.look) }));
  const cam = new THREE.Vector3(), look = new THREE.Vector3(), now = { p: 0 }, ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  let wide = true, visible = true, started = false, scale = Math.min(devicePixelRatio, small ? 2 : 1.75);
  const resize = () => {
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H) return;
    wide = W >= 860;
    renderer.setPixelRatio(scale);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    if (wide) camera.setViewOffset(W, H, -W * 0.2, 0, W, H);
    else camera.setViewOffset(W, H, 0, H * 0.22, W, H);
    camera.updateProjectionMatrix();
    post.size(Math.round(W * scale), Math.round(H * scale));
    uni.px.value = (H * scale) / (2 * Math.tan(rad(16)));
  };
  // Resizing wipes the canvas, so it waits for the start of a frame that will redraw it.
  let stale = true;
  new ResizeObserver(() => (stale = true)).observe(canvas);
  if (!reduce && matchMedia("(hover: hover)").matches) addEventListener("pointermove", (e) => { ptr.tx = e.clientX / innerWidth - 0.5; ptr.ty = e.clientY / innerHeight - 0.5; }, { passive: true });

  const e4 = new THREE.Matrix4(), eu = new THREE.Euler(), clock = new THREE.Clock();
  let slow = 0, frames = 0;
  const tick = () => {
    if (stale) { stale = false; resize(); }
    const raw = clock.getDelta(), dt = Math.min(raw, 0.05), t = reduce ? 6 : clock.elapsedTime + 6;
    const goal = clamp(progress(), 0, KEYS.length - 1);
    now.p = reduce || !started ? goal : lerp(now.p, goal, 1 - Math.exp(-dt * 5));
    const p = now.p, i = Math.min(KEYS.length - 2, Math.floor(p)), f = step(0.16, 0.9, p - i), a = poses[i], b = poses[i + 1];
    cam.lerpVectors(a.cam, b.cam, f);
    look.lerpVectors(a.look, b.look, f);
    const mix = (k) => lerp(a[k], b[k], f), back = wide ? Math.max(1, 1.55 / camera.aspect) : mix("far") * Math.max(1, 0.47 / camera.aspect);
    ptr.x += (ptr.tx - ptr.x) * (1 - Math.exp(-dt * 3));
    ptr.y += (ptr.ty - ptr.y) * (1 - Math.exp(-dt * 3));
    camera.position.copy(cam).sub(look).multiplyScalar(back).add(look);
    camera.position.x += ptr.x * 0.9 + Math.sin(t * 0.13) * 0.12;
    camera.position.y += -ptr.y * 0.6 + Math.sin(t * 0.17) * 0.07;
    camera.lookAt(look);
    globe.rotation.x = clamp(t * DRIFT, 0, 0.32) - 0.1;
    sat.position.y = mix("lift");
    sat.visible = sat.position.y < 5.8;
    sat.rotation.set(Math.sin(t * 0.3) * 0.012, mix("yaw") + Math.sin(t * 0.21) * 0.02, Math.sin(t * 0.26) * 0.012);
    sun.target.position.copy(sat.position);
    sun.position.copy(sunDir).multiplyScalar(14).add(sat.position);
    const beam = mix("fan") * step(1.65, 1.25, p);
    fan.rotation.y = -sat.rotation.y;
    for (const m of [fan, line]) { m.material.uniforms.k.value = beam; m.visible = beam > 0.01; }
    fan.material.uniforms.t.value = station.material.uniforms.t.value = t;
    station.material.uniforms.k.value = step(3.5, 3.9, p) * step(4.6, 4.2, p);
    uni.p.value = p;
    uni.t.value = t;
    eu.set(0.1, lerp(-1.02, 0.86, step(2.1, 3, p)) + Math.sin(t * 0.25) * 0.05, 0);
    e4.makeRotationFromEuler(eu);
    uni.turn.value.setFromMatrix4(e4);
    ghost.rotation.copy(eu);
    ghost.visible = p > 2.2 && p < 3.5;
    ghost.material.opacity = step(2.3, 2.6, p) * step(3.45, 3.2, p) * 0.55;
    eu.set(-0.03 + ptr.y * 0.12, -0.1 + ptr.x * 0.25 + Math.sin(t * 0.3) * 0.03, 0);
    uni.face.value.setFromMatrix4(e4.makeRotationFromEuler(eu));
    post.render(scene, camera, t);
    if (!started) { started = true; document.documentElement.classList.add("scene-on"); }
    // Slower devices get fewer pixels rather than fewer frames.
    if (++frames > 20 && raw < 0.25) {
      slow = lerp(slow, raw, 0.06);
      if (frames > 80 && slow > 0.024 && scale > 0.9) { scale = Math.max(0.9, scale * 0.8); frames = 0; slow = 0; stale = true; }
    }
  };
  const run = () => { clock.getDelta(); renderer.setAnimationLoop(visible && !document.hidden ? tick : null); };
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; run(); }).observe(canvas);
  document.addEventListener("visibilitychange", run);
  run();
}

// Render in linear light, blur the highlights through a chain of small targets, then grade.
function film(renderer) {
  const type = THREE.HalfFloatType, main = new THREE.WebGLRenderTarget(4, 4, { type, samples: 4 });
  const chain = Array.from({ length: 6 }, () => new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: false }));
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), stage = new THREE.Scene();
  quad.frustumCulled = false;
  stage.add(quad);
  const pass = (uniforms, frag, extra = {}) => new THREE.ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false, ...extra,
    vertexShader: "varying vec2 U; void main(){ U=uv; gl_Position=vec4(position.xy,0.,1.); }", fragmentShader: `varying vec2 U; ${frag}`,
  });
  const down = pass({ tex: { value: null }, d: { value: new THREE.Vector2() }, cut: { value: 0 } },
    `uniform sampler2D tex; uniform vec2 d; uniform float cut;
     vec3 s(vec2 o){ vec3 c=texture2D(tex,U+o*d).rgb; if(!(c.r+c.g+c.b<1e4)) c=vec3(0.); c=min(c,vec3(12.)); float m=max(c.r,max(c.g,c.b)); return cut>0.?c*smoothstep(cut,cut*2.2,m)/(1.+m*.12):c; }
     void main(){ gl_FragColor=vec4((s(vec2(0.))*4.+s(vec2(-1.,-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))+s(vec2(1.,1.)))/8.,1.); }`);
  const up = pass({ tex: { value: null }, d: { value: new THREE.Vector2() } },
    `uniform sampler2D tex; uniform vec2 d; vec3 s(float x,float y){ return texture2D(tex,U+vec2(x,y)*d).rgb; }
     void main(){ gl_FragColor=vec4((s(-1.,0.)+s(1.,0.)+s(0.,-1.)+s(0.,1.))/6.+(s(-1.,-1.)+s(1.,-1.)+s(-1.,1.)+s(1.,1.))/12.,1.); }`,
    { blending: THREE.AdditiveBlending, transparent: true });
  const grade = pass({ tex: { value: main.texture }, glow: { value: chain[0].texture }, t: { value: 0 } },
    `uniform sampler2D tex, glow; uniform float t;
     vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
     void main(){
       vec3 c=texture2D(tex,U).rgb+texture2D(glow,U).rgb*.2;
       c=aces(c*.92);
       c=mix(c*12.92,1.055*pow(max(c,vec3(.0031308)),vec3(1./2.4))-.055,step(.0031308,c));
       float g=fract(sin(dot(gl_FragCoord.xy+fract(t)*61.,vec2(12.9898,78.233)))*43758.5453)-.5;
       gl_FragColor=vec4(c+g*.022,1.);
     }`);
  const draw = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(stage, cam); };
  return {
    size(w, h) {
      main.setSize(w, h);
      chain.forEach((c, i) => c.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    },
    render(scene, camera, t) {
      renderer.setRenderTarget(main);
      renderer.render(scene, camera);
      const auto = renderer.autoClear;
      chain.forEach((c, i) => {
        const src = i ? chain[i - 1] : main;
        down.uniforms.tex.value = src.texture;
        down.uniforms.d.value.set(1 / src.width, 1 / src.height);
        down.uniforms.cut.value = i ? 0 : 0.95;
        draw(down, c);
      });
      renderer.autoClear = false;
      for (let i = chain.length - 1; i > 0; i--) {
        up.uniforms.tex.value = chain[i].texture;
        up.uniforms.d.value.set(1 / chain[i].width, 1 / chain[i].height);
        draw(up, chain[i - 1]);
      }
      renderer.autoClear = auto;
      grade.uniforms.t.value = t;
      draw(grade, null);
    },
  };
}

// What the metal reflects: black sky, a low hard sun, and the Earth below, lit on one side.
function surroundings(renderer, sunDir) {
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.SphereGeometry(20, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, uniforms: { s: { value: sunDir } },
    vertexShader: "varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: "uniform vec3 s; varying vec3 d; void main(){ float e=smoothstep(-.1,-.24,d.y), w=smoothstep(-.7,.7,d.x); vec3 g=mix(vec3(.05,.06,.1),mix(vec3(.55,.75,1.1),vec3(.2,.28,.4),smoothstep(-.2,-.7,d.y)),w); vec3 k=vec3(.035,.045,.07)+vec3(1.,.75,.5)*pow(max(dot(d,s),0.),5.)*.7; gl_FragColor=vec4(mix(k,g,e),1.); }",
  })));
  const lamp = (p, s, k, c) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(s, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) }));
    m.position.copy(p);
    room.add(m);
  };
  lamp(sunDir.clone().multiplyScalar(15), 2.6, 30, "#ffe2bd");
  lamp(new THREE.Vector3(-9, 4, 9), 3, 0.9, "#8fb4ff");
  const gen = new THREE.PMREMGenerator(renderer), map = gen.fromScene(room, 0.015).texture;
  gen.dispose();
  return map;
}
