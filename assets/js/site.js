import { programs, commit } from "./trace.js";

const $ = (id) => document.getElementById(id);
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- Chip teardown ----------
{
  const stage = document.querySelector(".stage");
  const copies = [...stage.querySelectorAll(".copy")];
  const progress = () => (scrollY - stage.offsetTop + 64) / (stage.offsetHeight / copies.length);

  // The copy holds still and cross-fades, so it never slides over the scene.
  const roomy = matchMedia("(min-height: 520px)");
  const root = document.documentElement;
  const fade = () => {
    const pin = roomy.matches && !root.classList.contains("no-scene");
    root.classList.toggle("pinned", pin);
    const p = Math.max(0, Math.min(copies.length - 1, progress()));
    copies.forEach((el, i) => {
      const o = pin ? Math.max(0, Math.min(1, (0.46 - Math.abs(p - i)) / 0.2)) : 1;
      el.style.opacity = o;
      el.style.visibility = o ? "" : "hidden";
    });
  };
  addEventListener("scroll", fade, { passive: true });
  addEventListener("resize", fade);
  fade();
  // Each sum lights up in the cycle where the recorded run writes it to x4.
  const sums = programs.fib.cycles.flatMap((c, i) => (c.wb && c.wb[0] === 4 ? [[i, c.wb[1]]] : []));
  $("fibs").innerHTML = sums.map(([, v]) => `<span>${v}</span>`).join(" ");
  const count = (n, over) => [...$("fibs").children].forEach((el, i) => {
    el.classList.toggle("on", over || n >= sums[i][0]);
    el.classList.toggle("new", !over && n === sums[i][0]);
  });
  const start = async () => {
    try {
      // The die and lid are drawn with these faces, so wait a moment for them.
      const faces = Promise.all(['800 40px Archivo', '600 40px "Martian Mono"'].map((f) => document.fonts.load(f)));
      await Promise.race([faces, new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
      const { mount, BLOCKS } = await import("./scene.js?v=2");
      const tag = (textContent, className) => Object.assign(document.createElement("span"), { textContent, className });
      $("tags").replaceChildren(
        ...BLOCKS.map((b) => tag(b.file, "file")),
        ...["Fetch", "Decode", "Execute", "Memory", "Writeback"].map((n) => tag(n, "stagename")),
        tag("", "asm"), tag("", "value"), tag("", "value"),
      );
      mount({ canvas: $("chip"), labels: $("tags"), progress, reduce, onCycle: count });
    } catch (err) {
      console.warn("3D scene unavailable:", err);
      root.classList.add("no-scene");
      fade();
    }
  };
  start();
}

// ---------- Waveform viewer ----------
{
  const STAGES = ["Fetch", "Decode", "Execute", "Memory", "Writeback"];
  const CELL = 112;
  const ROW = 44;
  const repo = "https://github.com/shubhamdraveriya/RISC-V/blob/HEAD/riscv_cpu/";
  const file = (path) => `<a href="${repo}${path}" target="_blank" rel="noreferrer">${path.split("/").pop()}</a>`;
  const blurbs = {
    fib: `Each add needs the result of the instruction just before it, so nearly every cycle relies on ${file("rtl/forwarding_unit.v")}.`,
    branch: `Branches resolve in Execute. When one is taken, the two instructions fetched behind it are flushed. The decision is made in ${file("rtl/branch_unit.v")}.`,
    load: `Loaded data arrives too late for the very next instruction. ${file("rtl/hazard_unit.v")} holds the pipeline for one cycle.`,
  };
  const REGS = [1, 2, 3, 4, 10];
  let prog, name, t = 0, timer = 0, svg, touched = false;

  const signed = (v) => (v > 0x7fffffff ? v - 2 ** 32 : v);
  const hex = (pc) => "0x" + pc.toString(16).padStart(2, "0");
  const asm = (pc) => prog.asm[pc / 4];
  const hot = () => prog.cycles[t].s[2]; // follow whatever is in Execute

  function load(n) {
    name = n;
    prog = programs[n];
    t = 0;
    document.querySelectorAll("#tabs button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.p === n));
    $("blurb").innerHTML = blurbs[n];
    $("seek").max = prog.cycles.length - 1;
    $("list").innerHTML = prog.asm.map((a, i) => `<div><i>${(i * 4).toString(16).padStart(2, "0")}</i><span>${a}</span><b></b></div>`).join("");
    const C = prog.cycles, count = (k) => C.filter((c) => c[k]).length;
    $("nums").innerHTML = [
      [C.length, "clock cycles"], [prog.retired, "instructions finished"], [count("fwd"), "cycles using a forwarded result"],
      [count("stall"), count("stall") === 1 ? "stall cycle" : "stall cycles"], [count("flush"), count("flush") === 1 ? "pipeline flush" : "pipeline flushes"],
    ].map(([v, l]) => `<div><dt>${l}</dt><dd>${v}</dd></div>`).join("");
    drawWave();
  }

  // One bus shape per run of cycles an instruction spends in a stage; empty stages draw as an idle line.
  function drawWave() {
    const C = prog.cycles, n = C.length, w = n * CELL;
    let clk = `M0 ${ROW - 11}`;
    for (let i = 0; i < n; i++) clk += `V11H${(i + 0.5) * CELL}V${ROW - 11}H${(i + 1) * CELL}`;
    let out = `<rect class="col" width="${CELL}" height="${ROW * 6}"/><path d="${clk}"/>`;
    for (let s = 0; s < 5; s++) {
      const top = ROW * (s + 1) + 8, bot = top + ROW - 16, mid = (top + bot) / 2;
      for (let i = 0; i < n;) {
        const pc = C[i].s[s];
        let j = i + 1;
        while (j < n && C[j].s[s] === pc && (pc === null || C[j - 1].stall)) j++;
        const a = i * CELL, b = j * CELL;
        if (pc === null) out += `<g class="z"><path d="M${a} ${mid}H${b}"/></g>`;
        else {
          const dead = s < 2 && C[j - 1].flush;
          out += `<g class="bus${dead ? " dead" : ""}" data-pc="${pc}"><path d="M${a} ${mid}L${a + 6} ${top}H${b - 6}L${b} ${mid}L${b - 6} ${bot}H${a + 6}Z"/><text x="${(a + b) / 2}" y="${mid + 1}">${asm(pc)}</text></g>`;
        }
        i = j;
      }
    }
    $("trace").innerHTML = `<svg width="${w}" height="${ROW * 6}">${out}<g class="arcs"></g></svg>`;
    svg = $("trace").firstChild;
  }

  function drawPath(c) {
    const box = (x, w, label, val, s) =>
      `<g class="${s === 2 && c.s[2] !== null ? "hot" : c.s[s] === null ? "off" : ""}"><rect x="${x}" y="60" width="${w}" height="92" rx="3"/><text x="${x + w / 2}" y="98">${label}</text><text class="val" x="${x + w / 2}" y="126">${val}</text></g>`;
    const on = (k) => (c.fwd && c.fwd.includes(k) ? " on" : "");
    const mem = c.rd ? `read ${signed(c.rd[1])}` : c.wr ? `write ${signed(c.wr[1])}` : "–";
    const x = [6, 158, 310, 462, 614];
    const wires = x.slice(1).map((v) => `<line x1="${v - 34}" x2="${v}" y1="106" y2="106"/>`).join("");
    $("path").innerHTML = `<svg viewBox="0 0 740 262" aria-hidden="true">${wires}
      ${box(x[0], 118, "Fetch", c.s[0] === null ? "–" : "pc " + hex(c.s[0]), 0)}
      ${box(x[1], 118, "Decode", c.s[1] === null ? "bubble" : asm(c.s[1]).split(" ")[0], 1)}
      ${box(x[2], 118, "Execute", c.s[2] === null ? "bubble" : "= " + signed(c.alu[2]), 2)}
      ${box(x[3], 118, "Memory", mem, 3)}
      ${box(x[4], 118, "Writeback", c.wb ? `x${c.wb[0]} = ${signed(c.wb[1])}` : "–", 4)}
      <path class="fw${on(2)}" d="M521 152V188H384V152"/><text class="fl${on(2)}" x="452" y="180">from Memory</text>
      <path class="fw${on(1)}" d="M673 152V232H354V152"/><text class="fl${on(1)}" x="513" y="224">from Writeback</text>
      ${c.flush ? `<text class="fl on" x="141" y="36">Branch taken: Fetch and Decode are flushed</text>` : ""}
      ${c.stall ? `<text class="fl on" x="141" y="36">Stalled: Fetch and Decode hold</text>` : ""}</svg>`;
  }

  function narrate(c) {
    const ex = c.s[2];
    if (c.stall) return `${asm(c.s[1])} needs a value that ${asm(ex)} hasn't loaded yet. Fetch and Decode hold for one cycle.`;
    if (c.flush) {
      const lost = [c.s[1], c.s[0]].filter((p) => p !== null).length;
      return `${asm(ex)} is taken. ${lost === 2 ? "The two instructions behind it are" : lost ? "The instruction behind it is" : "Anything fetched behind it is"} thrown away.`;
    }
    if (ex === null) return t < 2 ? "The pipeline is filling. The first instruction hasn't reached Execute yet." : "Execute is empty this cycle: a bubble left by a stall, a flush or the end of the program.";
    if (c.fwd) {
      const from = [...new Set(c.fwd.filter(Boolean))].map((k) => (k === 2 ? "Memory" : "Writeback"));
      return `${asm(ex)} takes ${c.fwd.filter(Boolean).length === 2 ? "both operands" : "an operand"} straight from ${from.join(" and ")} instead of waiting for the register file. The ALU gives ${signed(c.alu[2])}.`;
    }
    return `${asm(ex)} is in Execute. ${/^b/.test(asm(ex)) ? "The branch isn't taken, so fetching carries on." : `The ALU gives ${signed(c.alu[2])}.`}`;
  }

  function show() {
    const c = prog.cycles[t], pc = hot();
    $("seek").value = t;
    $("seek").setAttribute("aria-valuetext", `Cycle ${t + 1} of ${prog.cycles.length}`);
    $("count").textContent = `cycle ${t + 1} of ${prog.cycles.length}`;
    $("say").textContent = narrate(c);

    // Wave: keep the current cycle in view and tint one instruction's path through the stages.
    const view = $("trace").clientWidth, full = prog.cycles.length * CELL;
    const x = Math.min(0, Math.max(view - full, view / 2 - (t + 0.5) * CELL));
    svg.style.transform = `translateX(${x}px)`;
    svg.querySelector(".col").setAttribute("x", t * CELL);
    svg.querySelectorAll(".bus").forEach((g) => g.classList.toggle("hot", pc !== null && +g.dataset.pc === pc && !g.classList.contains("dead")));
    const cx = (t + 0.5) * CELL;
    svg.querySelector(".arcs").innerHTML = [...new Set((c.fwd || []).filter(Boolean))].map((k) => {
      const X = cx + (k === 2 ? -40 : 40), from = ROW * (k === 2 ? 4 : 5) + 9, to = ROW * 4 - 7;
      return `<path class="arc" d="M${X} ${from}V${to + 5}"/><path class="tip" d="M${X - 6} ${to + 7}L${X} ${to - 2}L${X + 6} ${to + 7}Z" style="fill:var(--fwd);stroke:none"/>`;
    }).join("");

    [...$("list").children].forEach((row, i) => {
      const s = c.s.lastIndexOf(i * 4);
      row.className = i * 4 === pc ? "hot" : s >= 0 ? "in" : "";
      row.lastChild.textContent = s >= 0 ? STAGES[s] : "";
    });
    const focus = $("list").children[(pc ?? c.s.find((p) => p !== null) ?? 0) / 4];
    $("list").scrollTop = focus.offsetTop - $("list").clientHeight / 2 + 14;

    // Writeback lands at the end of its cycle, so a register shows its new value from that cycle on.
    const regs = {};
    for (let i = 0; i <= t; i++) if (prog.cycles[i].wb) regs[prog.cycles[i].wb[0]] = prog.cycles[i].wb[1];
    $("regs").tBodies[0].innerHTML = REGS.map((r) => `<tr class="${c.wb && c.wb[0] === r ? "new" : ""}"><th scope="row">x${r}</th><td>${signed(regs[r] ?? 0)}</td></tr>`).join("");
    drawPath(c);
    $("prev").disabled = t === 0;
    $("next").disabled = t === prog.cycles.length - 1;
  }

  const go = (n) => { t = Math.max(0, Math.min(prog.cycles.length - 1, n)); show(); };
  const stop = () => { clearInterval(timer); timer = 0; $("play").textContent = "Play"; };
  const play = () => {
    if (t === prog.cycles.length - 1) go(0);
    $("play").textContent = "Pause";
    clearInterval(timer);
    timer = setInterval(() => (t < prog.cycles.length - 1 ? go(t + 1) : stop()), 1400);
  };
  const manual = (fn) => (e) => { touched = true; stop(); fn(e); };

  // Each program opens on the cycle that shows its hazard.
  const opening = { fib: 7, branch: 4, load: 5 };
  $("tabs").addEventListener("click", manual((e) => {
    const b = e.target.closest("button");
    if (b) { load(b.dataset.p); go(opening[b.dataset.p]); }
  }));
  $("prev").addEventListener("click", manual(() => go(t - 1)));
  $("next").addEventListener("click", manual(() => go(t + 1)));
  $("seek").addEventListener("input", manual((e) => go(+e.target.value)));
  $("play").addEventListener("click", () => { touched = true; timer ? stop() : play(); });
  $("trace").addEventListener("click", manual((e) => go(Math.floor((e.clientX - svg.getBoundingClientRect().left) / CELL))));

  load("fib");
  go(opening.fib);
  $("commit").textContent = commit;
  $("commit").href = `https://github.com/shubhamdraveriya/RISC-V/commit/${commit}`;
  new ResizeObserver(() => show()).observe($("trace"));

  // Runs by itself while on screen, until someone takes the controls.
  if (!reduce) {
    new IntersectionObserver(([e]) => {
      if (touched) return;
      e.isIntersecting ? play() : stop();
    }, { threshold: 0.6 }).observe($("wave"));
  }
}

// ---------- Bench timing sketches ----------
for (const el of document.querySelectorAll("[data-w]")) {
  const rows = el.dataset.w.split("|").map((r) => r.split(":"));
  const n = rows[0][1].length, X0 = 72, W = (480 - X0) / n;
  el.setAttribute("viewBox", "0 0 480 132");
  const [a, b] = [rows[1][1], rows[2][1]];
  let out = "";
  el.setAttribute("preserveAspectRatio", "xMinYMid meet");
  // Shade the cycles where a request and its response are both high: that is the transfer.
  if (/VALID|mem_read/.test(rows[1][0])) for (let i = 0; i < n; i++) if (a[i] === "1" && b[i] === "1") out += `<rect class="hit" x="${X0 + i * W}" y="4" width="${W + 0.8}" height="124"/>`;
  rows.forEach(([label, bits], r) => {
    const y = (v) => r * 44 + (v === "1" ? 10 : 34);
    let d = `M${X0} ${y(bits[0])}`;
    [...bits].forEach((v, i) => (d += `V${y(v)}H${X0 + (i + 1) * W}`));
    out += `<text x="0" y="${r * 44 + 22}">${label}</text><path d="${d}"/>`;
  });
  el.innerHTML = out;
}
