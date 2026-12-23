import { scenes, eye } from "./results.js";

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const near = (el, fn, margin = "600px") => {
  const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); fn(); } }, { rootMargin: margin });
  io.observe(el);
};

// ---------- Orbit ----------
{
  const stage = document.querySelector(".stage"), copies = [...stage.querySelectorAll(".copy")];
  const progress = () => (scrollY - stage.offsetTop + 64) / (stage.offsetHeight / copies.length);
  const narrow = matchMedia("(max-width: 859px)");
  // On phones the copy stays below the satellite and cross-fades instead of scrolling over it.
  const fade = () => {
    root.classList.toggle("pinned", narrow.matches);
    const p = Math.max(0, Math.min(copies.length - 1, progress()));
    copies.forEach((el, i) => {
      const o = narrow.matches ? Math.max(0, Math.min(1, (0.46 - Math.abs(p - i)) / 0.26)) : 1;
      el.style.opacity = o;
      el.style.visibility = o ? "" : "hidden";
    });
  };
  addEventListener("scroll", fade, { passive: true });
  addEventListener("resize", fade);
  fade();
  import("./orbit.js?v=2").then((m) => m.mount({ canvas: $("orbit"), progress, reduce })).catch((e) => console.warn("3D scene unavailable:", e));
}

// ---------- Scene data, decoded in a worker ----------
const NX = 128, NY = 128, NZ = 100, STRIP = 16;
const CROPS = ["Not surveyed", "Alfalfa", "Corn, no-till", "Corn, min-till", "Corn", "Grass pasture", "Grass and trees", "Mown pasture", "Hay, windrowed", "Oats",
  "Soybean, no-till", "Soybean, min-till", "Soybean, clean-till", "Wheat", "Woods", "Buildings, grass and trees", "Stone and steel towers"];
// AVIRIS bands, about 9.6 nm apart from 400 nm; the water-absorption bands are missing from the public scene.
const WAVE = [];
for (let b = 1, i = 0; b < 220; b++) if (!(b >= 104 && b <= 108) && !(b >= 150 && b <= 163)) if (i++ % 2 === 0) WAVE.push(400 + (b - 1) * 9.6);
const CIR = [24, 13, 8]; // near infrared, red, green shown as red, green, blue
let stretch;
const colour = (s, i) => {
  const c = CIR.map((z, k) => Math.max(0, Math.min(1, (s[i * NZ + z] - stretch[k][0]) / (stretch[k][1] - stretch[k][0]))));
  const grey = c[0] * 0.35 + c[1] * 0.45 + c[2] * 0.2;
  return c.map((v) => (0.05 + 0.88 * (grey + (v - grey) * 0.68)) * 255);
};

const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
let onLink = () => {};
worker.onmessage = ({ data }) => {
  if (data.cube) begin(data);
  else if (data.error) {
    console.error(data.error);
    $("cubewait").textContent = $("verdict").textContent = "The scene didn't load. Reload the page to try again.";
  } else onLink(data);
};
near($("data"), () => worker.postMessage({ load: new URL("../data/indian-pines.bin", import.meta.url).href }), "1200px");

async function begin({ cube, bytes }) {
  stretch = CIR.map((z) => {
    const v = [];
    for (let i = z; i < cube.length; i += NZ * 5) v.push(cube[i]);
    v.sort((a, b) => a - b);
    return [v[Math.floor(v.length * 0.003)], v[Math.floor(v.length * 0.997)]];
  });
  const raw = (cube.length * 14) / 8;
  $("sizes").textContent = `${(bytes / 1e6).toFixed(2)} MB instead of ${(raw / 1e6).toFixed(2)} MB, with nothing lost`;
  const labels = new Uint8Array(await fetch(new URL("../data/labels.bin", import.meta.url)).then((r) => r.arrayBuffer()));

  const svg = $("spectrum");
  let px = 96, py = 30, view, band = -1;
  const top = cube.reduce((a, b) => Math.max(a, b), 0);
  const draw = () => {
    const W = svg.clientWidth, H = 190, B = H - 26, x = (nm) => ((nm - 400) / 2100) * W, y = (v) => B - (v / top) * (B - 8);
    let d = "", last = 0;
    WAVE.forEach((nm, z) => { d += `${nm - last > 40 ? "M" : "L"}${x(nm).toFixed(1)} ${y(cube[(py * NX + px) * NZ + z]).toFixed(1)}`; last = nm; });
    // Visible light sits in the first seventh of the range.
    const vis = ["#5a3fd6", "#2f7bff", "#25c06d", "#e8d534", "#ff7a2f", "#e02828"].map((c, i, a) => `<stop offset="${i / (a.length - 1)}" stop-color="${c}"/>`).join("");
    svg.innerHTML = `<defs><linearGradient id="vis">${vis}</linearGradient></defs>
      <rect x="0" y="${B + 1}" width="${x(700)}" height="4" fill="url(#vis)"/><path d="M${x(700)} ${B + 3}H${W}" stroke="#4a4f5b"/>
      ${band >= 0 ? `<path d="M${x(WAVE[band])} 0V${B}" stroke="#ff4d6d" stroke-width="1.5"/>` : ""}
      <path d="${d}" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>
      <text x="0" y="${H - 3}">visible</text><text x="${x(1300)}" y="${H - 3}" text-anchor="middle">infrared</text><text x="${W}" y="${H - 3}" text-anchor="end">2.5 µm</text>`;
    $("crop").textContent = CROPS[labels[py * NX + px]];
    $("where").textContent = `pixel ${px}, ${py}`;
  };
  const pick = (x, y) => { px = x; py = y; view?.setPin(x, y); draw(); };
  try {
    const { mount } = await import("./cube.js");
    view = mount({ canvas: $("cube"), cube, nx: NX, ny: NY, nz: NZ, rgb: (x, y) => colour(cube, y * NX + x), onPick: pick, reduce });
    $("cubewait").remove();
  } catch (e) {
    console.warn("3D cube unavailable:", e);
    $("cubewait").textContent = "This browser can't show the 3D cube.";
  }
  pick(px, py);
  $("band").addEventListener("input", (e) => {
    band = +e.target.value;
    $("bandout").textContent = band < 0 ? "False colour" : `about ${(WAVE[band] / 1000).toFixed(2)} µm`;
    view?.setBand(band);
    draw();
  });
  new ResizeObserver(draw).observe(svg);
}

// ---------- Break the link ----------
{
  const LEVELS = [0, 1e-6, 1e-5, 1e-4, 5e-4, 1e-3, 2e-3, 2.5e-3, 3e-3, 3.5e-3, 5e-3];
  const words = (p) => (p ? `1 bit in ${Math.round(1 / p).toLocaleString("en-US")} flipped` : "No noise");
  const ctx = $("rx").getContext("2d", { willReadFrequently: true }), grid = $("grid"), g = grid.getContext("2d");
  const marks = Array.from({ length: 8 }, () => $("strips").appendChild(document.createElement("span")));
  let run = 0, total = 0, state = new Uint8Array(0), ready = false, busy = false, seen = false;
  let cols = 1, size = 1;
  const num = (id, v) => ($(id).textContent = v.toLocaleString("en-US"));
  // One hue, light when more was repaired; lost frames take the accent.
  const shade = (v) => {
    if (v === 255) return "#ff4d6d";
    if (!v) return "#2d323d";
    const f = Math.min(1, 0.12 + v / 48);
    return `rgb(${53 + 131 * f},${89 + 135 * f},${127 + 128 * f})`;
  };
  const cell = (i, c) => { g.fillStyle = c; g.fillRect((i % cols) * size, Math.floor(i / cols) * size, size - 1.2, size - 1.2); };
  const layout = () => {
    if (!total) return;
    const w = grid.clientWidth, dpr = Math.min(devicePixelRatio, 2);
    cols = Math.round(w / (w < 480 ? 6 : 9));
    size = w / cols;
    const h = Math.ceil(total / cols) * size;
    grid.width = w * dpr; grid.height = h * dpr; grid.style.height = h + "px";
    g.scale(dpr, dpr);
    for (let i = 0; i < total; i++) cell(i, i < state.length && state[i] !== 254 ? shade(state[i]) : "#1a1d24");
  };
  const send = () => {
    if (!ready) return;
    busy = true;
    run++;
    worker.postMessage({ send: { ber: LEVELS[$("ber").value], rs: $("rs").checked, run } });
  };
  const label = () => { $("berout").textContent = words(LEVELS[$("ber").value]); $("ber").setAttribute("aria-valuetext", words(LEVELS[$("ber").value])); };

  onLink = (m) => {
    if (m.ready) {
      total = m.ready;
      ready = true;
      state = new Uint8Array(total).fill(254);
      $("send").disabled = false;
      layout();
      $("verdict").textContent = "Ready to send.";
      if (seen) send();
      return;
    }
    if (m.run !== run) return;
    if (m.start) {
      state.fill(254);
      layout();
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, NX, NY);
      marks.forEach((s) => { s.className = ""; s.textContent = ""; });
      num("flips", m.flips); num("fixed", 0); num("lost", 0);
      $("verdict").textContent = "Receiving.";
    } else if (m.status) {
      state.set(m.status, m.from);
      m.status.forEach((v, i) => cell(m.from + i, shade(v)));
      num("fixed", m.fixed); num("lost", m.lost);
    } else if ("scene" in m) {
      if (m.samples) {
        const im = ctx.createImageData(NX, STRIP);
        for (let i = 0; i < NX * STRIP; i++) im.data.set([...colour(m.samples, i), 255], i * 4);
        ctx.putImageData(im, 0, m.scene * STRIP);
      }
      const s = marks[m.scene];
      s.className = m.exact ? "" : "bad";
      s.textContent = m.exact ? "" : m.samples ? `${m.wrong < 0.01 ? "Under 1" : Math.round(m.wrong * 100)}% of values wrong` : "Lost";
    } else if (m.end) {
      busy = false;
      marks.forEach((s, i) => { if (!s.className && !filled(i)) { s.className = "bad"; s.textContent = "Lost"; } });
      const fixed = m.fixed.toLocaleString("en-US"), rs = $("rs").checked;
      $("verdict").textContent =
        m.good === m.count
          ? m.flips ? (m.fixed ? `Every bit of the image came back. ${fixed} damaged bytes were repaired on the way.` : "Every bit came back. The few flipped bits missed the image data.") : "A perfect link. Every bit came back."
          : rs
            ? m.good ? `${m.good} of ${m.count} strips came back exact. Frames with more damage than the code can repair cost only their own strip.` : "Too much noise. Nearly every frame has more damage than the code can repair."
            : `Without the coding, ${m.good ? `only ${m.good} of ${m.count} strips survived` : "no strip survived"}. Each value is predicted from earlier ones, so one wrong bit throws off what follows.`;
    }
  };
  const filled = (i) => ctx.getImageData(64, i * STRIP + 8, 1, 1).data.some((v, k) => k < 3 && v > 0);

  $("ber").addEventListener("input", label);
  $("ber").addEventListener("change", send);
  $("rs").addEventListener("change", send);
  $("send").addEventListener("click", send);
  label();
  new ResizeObserver(layout).observe(grid);
  near(document.querySelector(".bench"), () => { seen = true; if (ready && !busy) send(); }, "0px 0px -25% 0px");
}

// ---------- 63 scenes ----------
{
  const svg = $("scenes"), tip = $("tip");
  const data = [...scenes].sort((a, b) => a[1] - b[1]);
  const draw = () => {
    const W = svg.clientWidth, H = 300, L = 28, B = H - 26, y = (v) => B - (v / 12) * (B - 12), x = (i) => L + 10 + (i * (W - L - 20)) / (data.length - 1);
    const r = W < 600 ? 2.6 : 4.5;
    svg.innerHTML = [0, 4, 8, 12].map((v) => `<path d="M${L} ${y(v)}H${W}" stroke="#2b313c"/><text x="0" y="${y(v) + 4}">${v}</text>`).join("") +
      data.map(([, a, b], i) => `<path d="M${x(i)} ${y(a)}V${y(b)}" stroke="#434a58" stroke-width="1.5"/><circle cx="${x(i)}" cy="${y(b)}" r="${r}" fill="#8b92a1"/><circle cx="${x(i)}" cy="${y(a)}" r="${r}" fill="#ff4d6d"/>`).join("") +
      `<text x="${L}" y="${H - 4}">Easiest scene</text><text x="${W}" y="${H - 4}" text-anchor="end">Hardest</text>`;
    svg.onpointermove = (e) => {
      const b = svg.getBoundingClientRect(), i = Math.max(0, Math.min(data.length - 1, Math.round(((e.clientX - b.left - L - 10) / (W - L - 20)) * (data.length - 1))));
      const [n, mine, zip] = data[i], sensor = n.startsWith("aviris") ? "AVIRIS scene" : n.startsWith("hyperion") ? "Hyperion scene" : "Indian Pines";
      tip.hidden = false;
      tip.textContent = `${sensor}: ${mine.toFixed(2)} bits, ZIP ${zip.toFixed(2)}`;
      tip.style.left = Math.max(115, Math.min(W - 115, x(i))) + "px";
      tip.style.top = y(zip) - 12 + "px";
    };
    svg.onpointerleave = () => (tip.hidden = true);
  };
  new ResizeObserver(draw).observe(svg);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `Bits per sample for 63 scenes: my compressor from ${data[0][1].toFixed(1)} to ${data[62][1].toFixed(1)}, deflate higher on every scene.`);
}

// ---------- Eye diagram and radiation dots ----------
{
  const c = $("eye"), w = eye[0].length, h = eye.length, small = new OffscreenCanvas(w, h), s = small.getContext("2d"), im = s.createImageData(w, h);
  // Same heat scale as the cube: bright where bits go wrong, dark where none do.
  const lo = [252, 226, 150], mid = [205, 66, 72], hi = [9, 9, 18];
  eye.forEach((row, j) => row.forEach((v, i) => {
    const f = Math.max(0, Math.min(1, (v - 3) / 57)), a = f < 0.5 ? lo : mid, b = f < 0.5 ? mid : hi, k = (f % 0.5) * 2;
    im.data.set(f >= 1 ? [...hi, 255] : [...a.map((p, n) => p + (b[n] - p) * k), 255], (j * w + i) * 4);
  }));
  s.putImageData(im, 0, 0);
  c.width = w * 6; c.height = h * 8;
  const x = c.getContext("2d");
  x.imageSmoothingQuality = "high";
  x.drawImage(small, 0, 0, c.width, c.height);
  $("dots").innerHTML = "<i></i>".repeat(198) + '<i class="m"></i>'.repeat(53);
}
