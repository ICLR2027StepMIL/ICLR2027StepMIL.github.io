(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const mk = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  };

  const METHOD = { minet: "MI-Net", millet: "MILLET", stepmil: "StepMIL" };
  const ROW_ORDER = ["minet", "millet", "stepmil"];
  const TABS = [["hapt", "HAPT"], ["harth", "HARTH"], ["opportunity", "OPPORTUNITY"],
                ["mitbih", "MIT-BIH"], ["hmc", "HMC"], ["dodh", "DOD-H"]];
  const SLOTS = ["--c1", "--c2", "--c3", "--c4", "--c5"];

  /* ---------- theme tokens ---------- */

  let tokens = {};
  const tok = (name) =>
    (tokens[name] ??= getComputedStyle(document.documentElement).getPropertyValue(name).trim());

  function inkOn(hex) {
    const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    // Equal contrast against the two available label colors occurs near 0.198 luminance.
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] > 0.198 ? "#14171c" : "#ffffff";
  }

  /* ---------- data ---------- */

  const bytes = (b64) => Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
  // the version in the URL of this script ("?v=...") is passed on to the data files, so that a new release of
  // the page is not mixed with data kept by the browser
  const VERSION = document.currentScript ? new URL(document.currentScript.src, location.href).search : "";
  const loaded = {};
  function load(key) {
    return (loaded[key] ??= fetch(`data/${key}.json${VERSION}`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((ds) => {
        for (const bag of ds.demo ? [...ds.bags, ds.demo] : ds.bags) {
          bag.signal = bag.signal.map((ch) => ({ lo: bytes(ch.lo), hi: bytes(ch.hi) }));
          for (const c of Object.keys(bag.evidence)) bag.evidence[c] = bytes(bag.evidence[c]);
        }
        return ds;
      }));
  }

  const className = (ds, c) =>
    c < 0 ? "background" : ds.classes[c].replace(/^(\w+) to (\w+)$/, "$1 \u2192 $2");

  const colorVar = (bag, c) => {
    if (c < 0) return "--c-bg";
    const i = bag.present.indexOf(c);
    return i >= 0 && i < SLOTS.length ? SLOTS[i] : "--c-other";
  };

  function segmentAt(segs, pos) {
    for (const seg of segs) if (pos < seg[0] + seg[1]) return seg;
    return segs[segs.length - 1];
  }

  function timeText(ds, frac) {
    const total = ds.T / ds.fs, t = frac * total;
    return total >= 600 ? `${(t / 60).toFixed(1)} min` : `${t.toFixed(1)} s`;
  }

  /* ---------- canvas drawing ---------- */

  function fit(canvas) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h, dpr };
  }

  function drawSignal(canvas, channels) {
    const f = fit(canvas);
    if (!f) return;
    const { ctx, w, h } = f;
    const inks = [tok("--sig1"), tok("--sig2"), tok("--sig3")];
    const dense = channels.some(({ lo, hi }) => lo.some((v, j) => v !== hi[j]));
    const lane = dense ? h / channels.length : h;
    for (let i = channels.length - 1; i >= 0; i--) {
      const { lo, hi } = channels[i], n = lo.length;
      const x = (j) => (j / (n - 1)) * w;
      const isLine = !dense;
      const y0 = dense ? i * lane : 0;
      const y = (v) => y0 + lane - 2 - (v / 255) * (lane - 4);
      ctx.beginPath();
      for (let j = 0; j < n; j++) ctx.lineTo(x(j), y(hi[j]));
      ctx.strokeStyle = ctx.fillStyle = dense ? inks[1] : inks[i];
      ctx.lineJoin = "round";
      if (isLine) {
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else {
        for (let j = n - 1; j >= 0; j--) ctx.lineTo(x(j), y(lo[j]));
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
    }
  }

  function drawStrip(canvas, segs, bins, colorOf, labelOf, separate = false) {
    const f = fit(canvas);
    if (!f) return;
    const { ctx, w, h, dpr } = f;
    const wide = (seg) => seg && (seg[1] / bins) * w > 8;
    segs.forEach(([start, len, c], i) => {
      const x0 = (start / bins) * w, x1 = ((start + len) / bins) * w;
      // Cover the last device pixel before the next fill to avoid hairline seams.
      const right = separate
        ? x1 - (wide(segs[i]) && wide(segs[i + 1]) ? 1.5 : 0)
        : Math.ceil(x1 * dpr) / dpr;
      ctx.fillStyle = tok(colorOf(c));
      ctx.fillRect(x0, 0, Math.max(right - x0, 0.6), h);
    });
    if (!labelOf) return;
    ctx.font = `500 ${Math.min(14, Math.max(11.5, h * 0.4))}px ${tok("--font-body")}`;
    ctx.textBaseline = "middle";
    for (const [start, len, c] of segs) {
      if (c < 0) continue;
      const name = labelOf(c), x0 = (start / bins) * w, width = (len / bins) * w;
      if (ctx.measureText(name).width + 16 > width) continue;   // label only where it fits
      ctx.fillStyle = inkOn(tok(colorOf(c)));
      ctx.fillText(name, x0 + 8, h / 2 + 0.5);
    }
  }

  function drawEvidence(canvas, ev, selected, bins, color) {
    const f = fit(canvas);
    if (!f) return;
    const { ctx, w, h } = f;
    const n = ev.length, base = h - 5, top = 2;
    const x = (j) => (j / (n - 1)) * w, y = (v) => base - (v / 255) * (base - top);
    ctx.beginPath();
    ctx.moveTo(0, base);
    for (let j = 0; j < n; j++) ctx.lineTo(x(j), y(ev[j]));
    ctx.lineTo(w, base);
    ctx.closePath();
    ctx.fillStyle = tok(color);
    ctx.globalAlpha = 0.22;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    for (let j = 0; j < n; j++) ctx.lineTo(x(j), y(ev[j]));
    ctx.strokeStyle = tok(color);
    ctx.lineWidth = 1.3;
    ctx.lineJoin = "round";
    ctx.stroke();
    for (const [start, len] of selected) {
      ctx.fillRect((start / bins) * w, h - 3, Math.max((len / bins) * w, 1.5), 3);
    }
  }

  /* ---------- timeline: rows that share one time axis and one cursor ---------- */

  const timelines = new Set();

  function timeline(root, ds, bag, rows) {
    root.textContent = "";
    const draws = [], reads = [], tracks = [];

    const addRow = (cls, label, sub, swatch) => {
      const row = mk("div", `tl-row ${cls}`);
      const lab = mk("div", "tl-label");
      if (swatch) { const sw = mk("i", "sw"); sw.style.background = `var(${swatch})`; lab.append(sw); }
      lab.append(label || "");
      if (sub) lab.append(mk("small", "", sub));
      const track = mk("div", "tl-track"), val = mk("div", "tl-val");
      row.append(lab, track, val);
      root.append(row);
      return { row, track, val };
    };

    const classRead = (val, segs, rest) => reads.push({
      val, rest,
      at: (frac) => {
        const c = segmentAt(segs, Math.min(ds.bins - 1, Math.floor(frac * ds.bins)))[2];
        return { text: className(ds, c), swatch: colorVar(bag, c) };
      },
    });

    for (const spec of rows) {
      if (spec.type === "signal") {
        const { track } = addRow("tl-signal", "Input", ds.signal_label);
        const canvas = mk("canvas");
        track.append(canvas);
        tracks.push(track);
        draws.push(() => drawSignal(canvas, bag.signal));
      } else if (spec.type === "chips") {
        const { track } = addRow("tl-bag", spec.label, spec.sub);
        const box = mk("div", "tl-chips");
        for (const c of bag.present) {
          const chip = mk("span", "chip"), sw = mk("i");
          sw.style.background = `var(${colorVar(bag, c)})`;
          chip.append(sw, className(ds, c));
          box.append(chip);
        }
        if (spec.hint) box.append(mk("span", "hint", spec.hint));
        track.append(box);
        tracks.push(track);
      } else if (spec.type === "strip") {
        const segs = spec.key === "gt" ? bag.gt : bag.pred[spec.key];
        const { row, track, val } = addRow(`tl-strip ${spec.cls || ""}`, spec.label, spec.sub);
        const canvas = mk("canvas");
        track.append(canvas);
        if (spec.ask) {
          // one piece per segment: a dot of its class while the row is hidden, the segment itself once it is shown
          row.dataset.reveal = "";
          track.dataset.ask = spec.ask;
          track.style.setProperty("--n", spec.ask.length);
          track.style.setProperty("--k", bag.present.length);
          const morph = mk("div", "tl-morph");
          morph.setAttribute("aria-hidden", "true");
          for (const [start, len, c] of segs) {
            const piece = mk("b"), i = bag.present.indexOf(c);
            if (i < 0) piece.className = "is-rest";
            piece.style.cssText = `--i:${Math.max(i, 0)};--l:${(start / ds.bins * 100).toFixed(3)}%;` +
              `--w:${(len / ds.bins * 100).toFixed(3)}%;background:var(${colorVar(bag, c)})`;
            morph.append(piece);
          }
          track.append(morph);
        }
        tracks.push(track);
        draws.push(() => drawStrip(canvas, segs, ds.bins, (c) => colorVar(bag, c),
                                   spec.labels ? (c) => className(ds, c) : null, spec.separate));
        const acc = spec.key === "gt" ? null : bag.acc[spec.key];
        classRead(val, segs, acc == null ? "" : `acc ${acc.toFixed(2)}`);
      } else if (spec.type === "evidence") {
        const c = Number(spec.cls), ev = bag.evidence[c];
        const { track, val } = addRow("tl-ev", className(ds, c), null, colorVar(bag, c));
        const canvas = mk("canvas");
        track.append(canvas);
        tracks.push(track);
        draws.push(() => drawEvidence(canvas, ev, bag.selected[c], ds.bins, colorVar(bag, c)));
        reads.push({ val, rest: "", at: (frac) => ({
          text: (ev[Math.min(ev.length - 1, Math.floor(frac * ev.length))] / 255).toFixed(2) }) });
      } else if (spec.type === "note") {
        root.append(mk("p", "tl-sub", spec.text));
      } else if (spec.type === "axis") {
        const { track } = addRow("tl-axis", "", null);
        const total = ds.T / ds.fs, minutes = total >= 600;
        for (const q of [0, 0.25, 0.5, 0.75, 1]) {
          const v = (q * total) / (minutes ? 60 : 1);
          track.append(mk("span", "", `${+v.toFixed(1)} ${minutes ? "min" : "s"}`));
        }
      }
    }

    const cross = mk("div", "tl-cross"), flag = mk("span");
    cross.append(flag);
    const readout = mk("div", "tl-readout");
    root.append(cross, readout);

    let at = null;
    const setCursor = (frac) => {
      at = frac;
      if (frac == null) {
        cross.classList.remove("on");
        for (const r of reads) r.val.textContent = r.rest;
        readout.textContent = "";
        return;
      }
      const first = tracks[0], last = tracks[tracks.length - 1];
      const x = first.offsetLeft + frac * first.offsetWidth;
      cross.style.left = `${x}px`;
      cross.style.top = `${first.offsetTop}px`;
      cross.style.height = `${last.offsetTop + last.offsetHeight - first.offsetTop}px`;
      cross.classList.add("on");
      flag.textContent = timeText(ds, frac);
      flag.style.left = `${Math.min(0, root.clientWidth - x - flag.offsetWidth / 2)}px`;
      for (const r of reads) {
        const { text, swatch } = r.at(frac);
        r.val.textContent = "";
        if (swatch) { const sw = mk("i", "sw"); sw.style.background = `var(${swatch})`; r.val.append(sw); }
        r.val.append(mk("b", "", text));
      }
      // small screens have no value column: one line under the axis instead
      readout.textContent = rows.filter((s) => s.type === "strip")
        .map((s, i) => `${s.label}: ${reads[i].at(frac).text}`).join("  \u00b7  ");
    };

    const fracOf = (clientX) => {
      const r = tracks[0].getBoundingClientRect();
      return (clientX - r.left) / r.width;
    };
    root.onpointermove = (e) => {
      const frac = fracOf(e.clientX);
      setCursor(frac < -0.01 || frac > 1.01 ? null : Math.min(1, Math.max(0, frac)));
    };
    root.onpointerdown = root.onpointermove;
    root.onpointerleave = () => { if (document.activeElement !== root) setCursor(null); };
    root.onblur = () => setCursor(null);
    root.onkeydown = (e) => {
      const step = e.shiftKey ? 0.05 : 0.01;
      const moves = { ArrowLeft: -step, ArrowRight: step };
      if (e.key in moves) setCursor(Math.min(1, Math.max(0, (at ?? 0.5) + moves[e.key])));
      else if (e.key === "Home") setCursor(0);
      else if (e.key === "End") setCursor(1);
      else if (e.key === "Escape") setCursor(null);
      else return;
      e.preventDefault();
    };

    const api = { root, draw: () => {
      draws.forEach((d) => d());
      // A hidden cursor can retain its desktop offset when switching to a narrow viewport.
      if (at == null) cross.style.left = "0px";
      else setCursor(at);
    } };
    for (const t of timelines) if (t.root === root) timelines.delete(t);
    timelines.add(api);
    setCursor(null);
    api.draw();
    return api;
  }

  /* ---------- views that follow the scroll position ---------- */

  // Calls set(true) once the page is scrolled down to turnAt(), and set(false) once it is scrolled back
  // gap() pixels above that. The view changes only when one of the two positions is crossed, so a view
  // chosen by hand stays until then.
  function scrollSwitch(turnAt, gap, set) {
    let zone = null;
    const check = () => {
      const turn = turnAt();
      const next = scrollY >= turn ? true : scrollY <= turn - gap() ? false : zone;
      if (next === zone) return;
      zone = next;
      set(next);
    };
    addEventListener("scroll", check, { passive: true });
    check();
  }

  /* ---------- running text: compounds such as "soft-target" are not broken at the hyphen ---------- */

  function keepCompounds(root) {
    for (const block of root.querySelectorAll("p, h2, h3, h4, dd, figcaption")) {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT), nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const node of nodes) {
        const parent = node.parentElement;
        if (!/\w-\w/.test(node.data) || parent.closest("pre, code, svg, button, .nb")) continue;
        if (/flex|grid/.test(getComputedStyle(parent).display)) continue;   // a span there would become a separate item
        const parts = node.data.split(/(\w+(?:-\w+)+)/);
        node.replaceWith(...parts.map((part, i) => (i % 2 ? mk("span", "nb", part) : part)));
      }
    }
  }

  function initNavigation() {
    const toggle = $(".nav-toggle"), nav = $("#sections");
    const close = () => toggle.setAttribute("aria-expanded", "false");
    toggle.hidden = false;
    toggle.addEventListener("click", () => {
      toggle.setAttribute("aria-expanded", String(toggle.getAttribute("aria-expanded") !== "true"));
    });
    nav.addEventListener("click", close);
    const outside = (e) => { if (!nav.contains(e.target) && !toggle.contains(e.target)) close(); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && toggle.getAttribute("aria-expanded") === "true") {
        close();
        toggle.focus();
      }
    });
    matchMedia("(max-width: 860px)").addEventListener("change", close);

    const links = [...nav.querySelectorAll('a[href^="#"]')];
    const sections = links.map((link) => $(link.hash));
    const name = toggle.querySelector("span");
    let current = -1;
    const locate = () => {
      const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      const readingLine = Math.max(112, Math.min(220, innerHeight * 0.24));
      let next = -1;
      sections.forEach((section, i) => {
        if (atEnd || section.getBoundingClientRect().top <= readingLine) next = i;
      });
      if (next === current) return;
      if (current >= 0) links[current].removeAttribute("aria-current");
      current = next;
      if (current >= 0) links[current].setAttribute("aria-current", "location");
      name.textContent = current < 0 ? "Sections" : links[current].textContent;
      toggle.setAttribute("aria-label", current < 0 ? "Sections" : `Sections, currently ${name.textContent}`);
    };
    addEventListener("scroll", locate, { passive: true });
    addEventListener("resize", locate);
    new ResizeObserver(locate).observe(document.body);
    locate();
  }

  /* ---------- segmented controls: the mark of the selected button slides to the next one ---------- */

  const segPlaces = [];
  function initSegs() {
    for (const seg of document.querySelectorAll(".seg")) {
      const thumb = mk("i", "seg-thumb");
      thumb.setAttribute("aria-hidden", "true");
      seg.prepend(thumb);
      seg.classList.add("has-thumb");
      const place = () => {
        const b = seg.querySelector('button[aria-pressed="true"]');
        if (!b) return;
        thumb.style.width = `${b.offsetWidth}px`;
        thumb.style.height = `${b.offsetHeight}px`;
        thumb.style.transform = `translate(${b.offsetLeft}px, ${b.offsetTop}px)`;
      };
      place();
      segPlaces.push(place);
      new MutationObserver(place).observe(seg,
        { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-pressed"] });
      new ResizeObserver(place).observe(seg);
      // slide only after the first placement
      requestAnimationFrame(() => requestAnimationFrame(() => seg.classList.add("is-live")));
    }
  }

  /* ---------- opener: one HAPT test bag, "which" against "when" ---------- */

  async function initDemo() {
    const root = $("#demo-tl");
    let ds;
    try { ds = await load("hapt"); } catch (err) {
      root.textContent = "The example could not be loaded.";
      return;
    }
    const bag = ds.demo || ds.bags[0];
    timeline(root, ds, bag, [
      { type: "signal" },
      { type: "chips", label: "Bag label", sub: "all that training sees", hint: "no timestamps" },
      { type: "strip", key: "stepmil", label: "StepMIL", sub: "prediction", cls: "tl-ours",
        labels: true, separate: true, ask: "when does each class occur?" },
      { type: "strip", key: "gt", label: "Ground truth", sub: "evaluation only",
        labels: true, separate: true, ask: "never shown during training" },
      { type: "axis" },
    ]);
    const buttons = document.querySelectorAll("#demo .seg button");
    const setMode = (mode) => {
      root.classList.toggle("is-which", mode === "which");
      for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
    };
    for (const b of buttons) b.onclick = () => setMode(b.dataset.mode);
    // The opener starts on "which" and turns to "when" once the hidden rows reach the middle of the window.
    const hidden = root.querySelectorAll(".tl-row[data-reveal]");
    scrollSwitch(() => {
      const top = hidden[0].getBoundingClientRect().top, bottom = hidden[hidden.length - 1].getBoundingClientRect().bottom;
      return Math.max(140, (top + bottom) / 2 + scrollY - innerHeight * 0.56);
    }, () => 90, (on) => setMode(on ? "when" : "which"));
    $("#demo-cap").textContent =
      `HAPT test bag \u00b7 ${Math.round(ds.T / ds.fs)} s \u00b7 waist-worn smartphone, ${ds.fs} Hz \u00b7 ` +
      `StepMIL timestep accuracy ${Math.round(bag.acc.stepmil * 100)}%.`;
  }

  /* ---------- examples ---------- */

  async function initExamples() {
    const tabs = $("#ex-tabs"), bagsBox = $("#ex-bags"), root = $("#ex-tl");
    let current = null;

    const show = async (key, index) => {
      current = key;
      for (const b of tabs.children) b.setAttribute("aria-selected", String(b.dataset.key === key));
      let ds;
      try { ds = await load(key); } catch (err) {
        root.textContent = "The examples of this dataset could not be loaded.";
        return;
      }
      if (current !== key) return;
      const bag = ds.bags[index];
      const total = ds.T / ds.fs;
      const span = total >= 600 ? `${+(total / 60).toFixed(1)} min` : `${+total.toFixed(1)} s`;

      const desc = $("#ex-desc");
      desc.textContent = "";
      desc.append(mk("b", "", ds.name), ` \u00b7 ${ds.domain} \u00b7 ` +
        `${ds.T.toLocaleString("en-US")} timesteps per bag (${span} at ${ds.fs} Hz) \u00b7 ` +
        `${ds.classes.length} classes${ds.background ? " + background" : ""}`);

      bagsBox.textContent = "";
      const baselines = ROW_ORDER.filter((m) => m !== "stepmil" && ds.methods.includes(m));
      const best = (b) => baselines.reduce((p, m) => (b.acc[m] > b.acc[p] ? m : p), baselines[0]);
      const pct = (v) => `${Math.round(v * 100)}%`;
      ds.bags.forEach((b, i) => {
        const btn = mk("button", "", String(i + 1));
        btn.type = "button";
        btn.title = `Timesteps labeled correctly: StepMIL ${pct(b.acc.stepmil)}, ${METHOD[best(b)]} ${pct(b.acc[best(b)])}`;
        btn.setAttribute("aria-label", `Test bag ${i + 1}`);
        btn.setAttribute("aria-pressed", String(i === index));
        btn.onclick = () => show(key, i);
        bagsBox.append(btn);
      });

      const gain = $("#ex-gain");
      gain.textContent = "";
      gain.append("Timestep accuracy \u00b7 StepMIL ", mk("b", "", pct(bag.acc.stepmil)),
                  ` \u00b7 ${METHOD[best(bag)]} `, mk("b", "", pct(bag.acc[best(bag)])), " (better baseline)");

      const legend = $("#ex-legend");
      legend.textContent = "";
      legend.append(mk("span", "lab", "Bag label"));
      const chip = (name, colorName, quiet) => {
        const el = mk("span", `chip${quiet ? " is-quiet" : ""}`), sw = mk("i");
        sw.style.background = `var(${colorName})`;
        el.append(sw, name);
        legend.append(el);
      };
      for (const c of bag.present) chip(className(ds, c), colorVar(bag, c));
      legend.append(mk("span", "sep"));
      if (ds.background) chip("background", "--c-bg", true);
      chip("class not in this bag", "--c-other", true);

      const rows = [{ type: "signal" },
                    { type: "strip", key: "gt", label: "Ground truth", labels: true }];
      for (const m of ROW_ORDER) {
        if (ds.methods.includes(m)) {
          rows.push({ type: "strip", key: m, label: METHOD[m], cls: m === "stepmil" ? "tl-ours" : "" });
        }
      }
      rows.push({ type: "note", text:
        "StepMIL evidence for each class of the bag label, in [0, 1]. The bar under each curve marks " +
        `the ${ds.k.toLocaleString("en-US")} timesteps (one eighth of the bag) selected by pooling.` });
      for (const c of bag.present) rows.push({ type: "evidence", cls: String(c) });
      rows.push({ type: "axis" });
      timeline(root, ds, bag, rows);

      $("#ex-note").textContent =
        `Examples are the test bags of ${ds.name} (${ds.n_test_bags.toLocaleString("en-US")} in total) with the largest ` +
        "improvement over MI-Net and MILLET; results on the full test sets are reported below. All models are trained " +
        "with seed 0, and acc denotes the timestep accuracy on the bag." +
        (ds.bins < ds.T ? ` Timelines are rendered in ${ds.bins.toLocaleString("en-US")} bins, each showing its majority class.` : "");
    };

    let have;
    try { have = await (await fetch(`data/index.json${VERSION}`)).json(); } catch (err) {
      root.textContent = "The examples could not be loaded.";
      return;
    }
    for (const [key, name] of TABS) {
      if (!have.includes(key)) continue;
      const b = mk("button", "", name);
      b.type = "button";
      b.dataset.key = key;
      b.setAttribute("role", "tab");
      b.onclick = () => show(key, 0);
      tabs.append(b);
    }
    if (have.length) await show(TABS.find(([key]) => have.includes(key))[0], 0);
  }

  /* ---------- results ---------- */

  const RESULTS = {
    datasets: ["OPPORTUNITY", "DOD-H", "HARTH", "HAPT", "HMC", "MIT-BIH"],
    methods: ["MI-Net", "ABMIL", "Additive MIL", "MILLET", "TimeMIL", "StepMIL"],
    metrics: [
      { label: "Instance macro-F1", short: "Macro-F1",
        note: "Macro-F1 over all test timesteps. On OPPORTUNITY and HAPT, background is treated as a class.",
        v: [[.113, .301, .567, .548, .359, .269], [.115, .286, .597, .561, .374, .197],
            [.111, .289, .601, .556, .369, .214], [.112, .287, .586, .554, .378, .222],
            [.031, .112, .123, .146, .127, .183], [.213, .368, .611, .655, .449, .362]] },
      { label: "Cohen's \u03ba",
        note: "Agreement with the timestep labels beyond chance. On OPPORTUNITY and HAPT it is computed over the foreground classes.",
        v: [[.250, .166, .787, .751, .207, .062], [.234, .145, .835, .771, .229, .032],
            [.225, .150, .842, .759, .225, .031], [.228, .148, .827, .770, .245, .042],
            [.027, .001, .169, .207, .020, .001], [.297, .318, .856, .860, .327, .269]] },
      { label: "Bag mAP",
        note: "Mean average precision of the bag-level prediction, i.e., how accurately a model identifies the classes present.",
        v: [[.638, .894, .804, .954, .876, .459], [.674, .897, .794, .965, .882, .464],
            [.650, .902, .767, .958, .870, .465], [.666, .894, .799, .961, .876, .468],
            [.521, .696, .803, .947, .767, .493], [.707, .924, .852, .955, .916, .497]] },
    ],
  };
  const OURS = RESULTS.methods.length - 1;
  const fmt = (v) => v.toFixed(3).replace(/^0/, "");
  const signed = (v, digits = 3) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(digits);
  // Compare each dataset with its strongest baseline before averaging across datasets.
  function compareMetric(m) {
    const rows = RESULTS.datasets.map((_, d) => {
      const vals = m.v.map((row) => row[d]);
      const best = Math.max(...vals.slice(0, OURS)), ours = vals[OURS];
      return { vals, best, ours, delta: ours - best, baseline: RESULTS.methods[vals.indexOf(best)] };
    });
    const mean = (key) => rows.reduce((s, r) => s + r[key], 0) / rows.length;
    return { rows, wins: rows.filter((r) => r.delta > 0).length,
             ours: mean("ours"), best: mean("best"), delta: mean("delta") };
  }
  const SVG = "http://www.w3.org/2000/svg";
  const svg = (tag, attrs = {}, text) => {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text != null) el.textContent = text;
    return el;
  };

  function initResults() {
    const box = $("#res-chart"), toggle = $("#res-metrics");
    const stats = RESULTS.metrics.map(compareMetric);
    const [f1, kappa] = stats;
    const both = f1.rows.filter((r, i) => r.delta > 0 && kappa.rows[i].delta > 0).length;
    $("#fact-wins").textContent = `${both} / ${f1.rows.length}`;
    $("#fact-gain").textContent = `${signed(f1.delta * 100, 1)} pp`;
    let metric = 0, parts = [], geom = null;
    const tip = mk("div", "tip");

    const place = () => {
      const m = RESULTS.metrics[metric];
      parts.forEach((p, d) => {
        const { vals, ours, best, delta, baseline } = stats[metric].rows[d];
        vals.forEach((v, i) => { p.dots[i].style.transform = `translate(${geom.x(v)}px, 0px)`; });
        const lo = Math.min(...vals), hi = Math.max(...vals);
        p.range.style.transform = `translate(${geom.x(lo)}px, 0px) scaleX(${geom.x(hi) - geom.x(lo)})`;
        const gap = Math.abs(geom.x(ours) - geom.x(best));
        p.gain.style.transform = `translate(${geom.x(Math.min(ours, best))}px, 0px) scaleX(${gap})`;
        p.val.textContent = ours.toFixed(3);
        if (p.base) p.base.textContent = `${baseline}  ${best.toFixed(3)}`;
        p.delta.textContent = signed(delta);
        p.delta.classList.toggle("positive", delta > 0);
        p.row.setAttribute("aria-label", `${RESULTS.datasets[d]}, ${m.label}: ` +
          RESULTS.methods.map((name, i) => `${name} ${fmt(vals[i])}`).join(", ") +
          `. Difference from best baseline (${baseline}) ${signed(delta)}.`);
      });
    };

    const describe = () => {
      const m = RESULTS.metrics[metric], s = stats[metric];
      $("#res-sum").replaceChildren(
        mk("b", "", `StepMIL leads on ${s.wins} of ${s.rows.length} datasets`),
        `${m.label} averages ${s.ours.toFixed(3)} for StepMIL and ${s.best.toFixed(3)} for the best baseline per dataset. Mean Δ is ${signed(s.delta)}.`);
      $("#res-note").textContent = `Δ measures the difference from the highest baseline score on each dataset. We average differences before rounding. ${m.note}`;

      const table = mk("table");
      const head = mk("tr");
      head.append(mk("th", "", "Method"), ...RESULTS.datasets.map((n) => mk("th", "", n)));
      const thead = mk("thead"), tbody = mk("tbody");
      thead.append(head);
      RESULTS.methods.forEach((name, i) => {
        const tr = mk("tr", i === OURS ? "ours" : "");
        tr.append(mk("td", "", name));
        m.v[i].forEach((v, d) => {
          const top = v >= Math.max(...m.v.map((r) => r[d]));
          tr.append(mk("td", top ? "best" : "", fmt(v)));
        });
        tbody.append(tr);
      });
      const deltaRow = mk("tr");
      deltaRow.append(mk("td", "", "Δ vs best baseline"), ...s.rows.map((r) => mk("td", "", signed(r.delta))));
      tbody.append(deltaRow);
      table.append(mk("caption", "", `${m.label}, mean over three seeds. The best value of each dataset is underlined.`), thead, tbody);
      $("#res-table").replaceChildren(table);
    };

    const showTip = (d, px, py) => {
      const m = RESULTS.metrics[metric];
      tip.textContent = "";
      tip.append(mk("h4", "", `${RESULTS.datasets[d]} \u00b7 ${m.label}`));
      const list = mk("ul");
      RESULTS.methods.map((name, i) => [name, m.v[i][d], i]).sort((a, b) => b[1] - a[1])
        .forEach(([name, v, i]) => {
          const li = mk("li", i === OURS ? "ours" : "");
          li.append(mk("i"), mk("b", "", fmt(v)), mk("span", "", name));
          list.append(li);
        });
      tip.append(list);
      const w = box.clientWidth;
      tip.style.left = `${Math.max(0, Math.min(px + 16, w - tip.offsetWidth - 4))}px`;
      const below = py + 22, above = py - 22 - tip.offsetHeight;
      tip.style.top = `${below + tip.offsetHeight > box.clientHeight && above >= 0 ? above : below}px`;
      tip.classList.add("on");
    };
    const hideTip = () => tip.classList.remove("on");

    const build = () => {
      const W = box.clientWidth;
      if (!W) return;
      // On phones, put the label and numbers above each track so the plot keeps its full width.
      const compact = W < 540, showBest = W >= 720;
      const left = compact ? 14 : 136, right = compact ? 14 : showBest ? 350 : 180;
      const top = 30, rowH = compact ? 62 : 46;
      const xDelta = W - 5, xOurs = W - (compact ? 86 : 99), xBase = W - 190;
      const n = RESULTS.datasets.length, H = top + n * rowH + 30;
      geom = { x: (v) => left + v * (W - left - right) };
      const root = svg("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "group",
                                "aria-label": "Dot plot of each method on the six datasets" });
      const header = (x, label, anchor = "end") =>
        root.append(svg("text", { class: "col-head", x, y: 16, "text-anchor": anchor }, label));
      header(4, "Dataset", "start");
      if (showBest) header(xBase, "Best baseline");
      header(xOurs, "StepMIL");
      header(xDelta, "Δ vs best");
      const ticks = W - left - right < 240 ? 4 : 5;
      for (let t = 0; t <= ticks; t++) {
        const x = geom.x(t / ticks);
        root.append(svg("line", { class: "grid", x1: x, x2: x, y1: top, y2: top + n * rowH }));
        root.append(svg("text", { x, y: top + n * rowH + 20, "text-anchor": "middle" }, String(t / ticks)));
      }
      parts = RESULTS.datasets.map((name, d) => {
        const y = top + d * rowH, cy = y + (compact ? 43 : rowH / 2);
        const ty = compact ? y + 18 : cy + 5;
        const row = svg("g", { class: "row", tabindex: 0, role: "img" });
        row.append(svg("rect", { class: "band", x: 0, y, width: W, height: rowH, rx: 6 }));
        if (compact) row.append(svg("rect", { x: 0, y, width: W, height: 25, fill: "var(--bg)" }));
        row.append(svg("text", { class: "row-name", x: 4, y: ty }, name));
        const range = svg("rect", { class: "range mv", x: 0, y: cy - 1.5, width: 1, height: 3 });
        const gain = svg("rect", { class: "gain mv", x: 0, y: cy - 1.5, width: 1, height: 3 });
        row.append(range, gain);
        const dots = RESULTS.methods.map((_, i) =>
          svg("circle", { class: `dot mv${i === OURS ? " ours" : ""}`, cx: 0, cy, r: i === OURS ? 6.5 : 5 }));
        row.append(...dots);
        const number = (cls, x) => svg("text", { class: cls, x, y: ty, "text-anchor": "end" });
        const base = showBest ? number("baseline", xBase) : null;
        const val = number("val", xOurs), delta = number("delta", xDelta);
        if (base) row.append(base);
        row.append(val, delta);
        row.addEventListener("pointermove", (e) => {
          const r = box.getBoundingClientRect();
          showTip(d, e.clientX - r.left, top + d * rowH + rowH / 2);
          row.classList.add("on");
        });
        row.addEventListener("pointerleave", () => { hideTip(); row.classList.remove("on"); });
        row.addEventListener("focus", () => showTip(d, geom.x(RESULTS.metrics[metric].v[OURS][d]) - 100, top + d * rowH + rowH / 2));
        row.addEventListener("blur", hideTip);
        root.append(row);
        return { row, range, gain, dots, base, val, delta };
      });
      hideTip();
      tip.style.left = "0px";
      box.replaceChildren(root, tip);
      place();
      requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add("anim")));
    };

    RESULTS.metrics.forEach((m, i) => {
      const b = mk("button", "", m.label);
      if (m.short) {
        b.setAttribute("aria-label", m.label);
        const narrow = matchMedia("(max-width: 640px)");
        const label = () => { b.textContent = narrow.matches ? m.short : m.label; };
        narrow.addEventListener("change", label);
        label();
      }
      b.type = "button";
      b.setAttribute("aria-pressed", String(i === 0));
      b.onclick = () => {
        metric = i;
        for (const o of toggle.querySelectorAll("button")) o.setAttribute("aria-pressed", String(o === b));
        hideTip();
        place();
        describe();
      };
      toggle.append(b);
    });

    describe();
    build();
    return build;
  }

  /* ---------- dataset map: time per instance against instances per bag ---------- */

  const DOMAINS = [
    { label: "Activity recognition", shape: "circle" },
    { label: "Sleep staging", shape: "square" },
    { label: "Electrocardiography", shape: "triangle" },
  ];
  // fs: rate after decimation (Hz); T: instances per bag; side: where the direct label goes
  const DATASETS = [
    { name: "OPPORTUNITY", dom: 0, fs: 30, T: 1800, side: -1, input: "113 body-worn sensor channels",
      classes: "17 gestures + background", data: "4 subjects, leave-one-subject-out" },
    { name: "HARTH", dom: 0, fs: 25, T: 1500, side: 1, input: "Two tri-axial accelerometers, 6 channels",
      classes: "12 activities", data: "22 subjects, subject-disjoint split" },
    { name: "HAPT", dom: 0, fs: 25, T: 750, side: 1, input: "Waist smartphone accelerometer and gyroscope, 6 channels",
      classes: "6 activities and 6 postural transitions + background", data: "30 subjects, official test partition" },
    { name: "DOD-H", dom: 1, fs: 50, T: 90000, side: -1, input: "6 EEG derivations",
      classes: "5 sleep stages", data: "25 polysomnograms, five expert scorers" },
    { name: "HMC", dom: 1, fs: 32, T: 57600, side: 1, input: "4 EEG derivations, chin EMG and 2 EOG channels",
      classes: "5 sleep stages", data: "40 overnight polysomnograms, one scorer" },
    { name: "MIT-BIH", dom: 2, fs: 360, T: 3600, side: 1, input: "Two-lead ECG",
      classes: "4 beat classes (N, S, V, F)", data: "Inter-patient DS1/DS2 split" },
  ];

  function marker(shape, cx, cy, r, cls) {
    if (shape === "circle") return svg("circle", { class: cls, cx, cy, r });
    if (shape === "square") {
      return svg("rect", { class: cls, x: cx - r * 0.9, y: cy - r * 0.9, width: r * 1.8, height: r * 1.8, rx: 2 });
    }
    const h = r * 1.2;
    return svg("path", { class: cls, "stroke-linejoin": "round",
                         d: `M${cx} ${cy - h}L${cx + h * 1.05} ${cy + h * 0.8}L${cx - h * 1.05} ${cy + h * 0.8}Z` });
  }

  function initMap() {
    const box = $("#map-chart");
    const tip = mk("div", "tip tip-map");
    const X = [2, 62], Y = [500, 260000];             // ms per instance, instances per bag; both log
    const lg = Math.log10;
    const ms = (d) => 1000 / d.fs;
    const num = (v) => v.toLocaleString("en-US");
    const msText = (d) => `${+ms(d).toFixed(1)} ms`;
    const durText = (d) => {
      const sec = d.T / d.fs;
      return sec >= 120 ? `${+(sec / 60).toFixed(1)} min` : `${+sec.toFixed(1)} s`;
    };
    const f1Text = (d) => {
      const i = RESULTS.datasets.indexOf(d.name), col = RESULTS.metrics[0].v.map((row) => row[i]);
      return `${fmt(col[OURS])} StepMIL, ${fmt(Math.max(...col.slice(0, OURS)))} best baseline`;
    };
    const facts = (d) => [
      ["Input", d.input],
      ["Instance", `${msText(d)} (${d.fs} Hz)`],
      ["Bag", `${num(d.T)} instances, ${durText(d)}`],
      ["Classes", d.classes],
      ["Data", d.data],
      ["Macro-F1", f1Text(d)],
    ];

    DOMAINS.forEach((dm, i) => {
      const li = mk("li"), icon = svg("svg", { viewBox: "0 0 14 14" });
      icon.append(marker(dm.shape, 7, 7, 5.2, `mk d${i}`));
      li.append(icon, dm.label);
      $("#map-legend").append(li);
    });

    const table = mk("table", "t-text"), head = mk("tr");
    for (const h of ["Dataset", "Domain", "Input", "Time per instance", "Instances per bag", "Bag duration", "Classes"]) {
      head.append(mk("th", "", h));
    }
    table.appendChild(mk("thead")).append(head);
    const body = table.appendChild(mk("tbody"));
    for (const d of DATASETS) {
      const tr = mk("tr");
      for (const v of [d.name, DOMAINS[d.dom].label, d.input, `${msText(d)} (${d.fs} Hz)`, num(d.T), durText(d), d.classes]) {
        tr.append(mk("td", "", v));
      }
      body.append(tr);
    }
    $("#map-table").replaceChildren(table);

    // the map is drawn at a fixed size; a column too narrow for it gets the compact size instead
    const SIZE = { full: [600, 420], compact: [328, 300] };
    let sig = "";
    const build = () => {
      const room = box.parentElement.clientWidth;
      if (!room) return;
      const small = room < SIZE.full[0];
      if (sig === `${small}|${tok("--bg")}`) return;
      sig = `${small}|${tok("--bg")}`;
      const [W, H] = small ? SIZE.compact : SIZE.full;
      box.style.width = `${W}px`;
      const m = { l: small ? 54 : 64, r: small ? 52 : 26, t: 28, b: 46 };
      const pw = W - m.l - m.r, ph = H - m.t - m.b;
      const xd = pw / lg(X[1] / X[0]), yd = ph / lg(Y[1] / Y[0]);      // pixels per decade
      const x = (v) => m.l + lg(v / X[0]) * xd;
      const y = (v) => m.t + ph - lg(v / Y[0]) * yd;
      const root = svg("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "group",
        "aria-label": "Map of the six datasets: sampling time per instance against instances per bag" });

      const ticks = [];                                  // axis labels, hidden while a value flag sits on them
      for (const v of [3, 10, 30]) {
        const label = svg("text", { x: x(v), y: m.t + ph + 18, "text-anchor": "middle" }, `${v} ms`);
        root.append(svg("line", { class: "grid", x1: x(v), x2: x(v), y1: m.t, y2: m.t + ph }), label);
        ticks.push({ label, clash: (p) => Math.abs(p.px - x(v)) < 46 });
      }
      for (const v of [1000, 10000, 100000]) {
        const label = svg("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, small ? `${v / 1000}k` : num(v));
        root.append(svg("line", { class: "grid", x1: m.l, x2: m.l + pw, y1: y(v), y2: y(v) }), label);
        ticks.push({ label, clash: (p) => Math.abs(p.py - y(v)) < 15 });
      }
      root.append(svg("text", { class: "axis-title", x: 0, y: 12 }, "Instances per bag"));
      root.append(svg("text", { class: "axis-title", x: m.l + pw, y: H - 6, "text-anchor": "end" },
                      "Sampling time per instance"));

      // dashed lines of equal bag duration: time per instance x instances per bag = duration
      const angle = Math.atan2(yd, xd) * 180 / Math.PI;
      // label position along the line (ms) and side: above the line, or below it where the plot is empty
      for (const [sec, label, at, dy] of [[10, "10 s bags", small ? 4.3 : 4.9, 15], [60, "1 min bags", 7, -6], [1800, "30 min bags", 11, -6]]) {
        const a = Math.max(X[0], sec * 1000 / Y[1]), b = Math.min(X[1], sec * 1000 / Y[0]);
        root.append(svg("line", { class: "iso", x1: x(a), y1: y(sec * 1000 / a), x2: x(b), y2: y(sec * 1000 / b) }));
        root.append(svg("text", { class: "iso-lab", "text-anchor": "middle", y: dy,
          transform: `translate(${x(at)} ${y(sec * 1000 / at)}) rotate(${angle})` }, label));
      }

      const drops = svg("g");
      root.append(drops);
      const r = small ? 6 : 7;
      const pts = DATASETS.map((d, i) => {
        const px = x(ms(d)), py = y(d.T);
        const g = svg("g", { class: "pt", tabindex: 0, role: "img", "aria-label":
          `${d.name}: ${DOMAINS[d.dom].label}, ${msText(d)} per instance, ${num(d.T)} instances per bag` });
        g.append(marker(DOMAINS[d.dom].shape, px, py, r, `mk d${d.dom}`));
        g.append(svg("text", { class: "pt-name", x: px + d.side * (r + 6), y: py + (d.side > 0 ? -3 : 14),
                               "text-anchor": d.side > 0 ? "start" : "end" }, d.name));
        g.addEventListener("focus", () => show(i));
        g.addEventListener("blur", () => hide());
        root.append(g);
        return { g, px, py };
      });

      let active = -1;
      const flag = (text, tx, ty, anchor) => {
        const w = text.length * 7.2 + 10, x0 = anchor === "end" ? tx - w + 4 : tx - w / 2;
        return [svg("rect", { class: "drop-bg", x: x0, y: ty - 12, width: w, height: 17 }),
                svg("text", { class: "drop-lab", x: tx, y: ty, "text-anchor": anchor }, text)];
      };
      const show = (i) => {
        if (i === active) return;
        active = i;
        const d = DATASETS[i], p = pts[i];
        root.classList.add("has-on");
        pts.forEach((q, j) => q.g.classList.toggle("on", j === i));
        for (const t of ticks) t.label.style.visibility = t.clash(p) ? "hidden" : "";
        drops.replaceChildren(
          svg("line", { class: "drop", x1: p.px, x2: p.px, y1: p.py, y2: m.t + ph }),
          svg("line", { class: "drop", x1: m.l, x2: p.px, y1: p.py, y2: p.py }),
          ...flag(msText(d), p.px, m.t + ph + 18, "middle"),
          ...flag(num(d.T), m.l - 8, p.py + 4, "end"));
        tip.textContent = "";
        const h4 = mk("h4", "", d.name), dl = mk("dl");
        h4.append(mk("span", "", DOMAINS[d.dom].label));
        for (const [k, v] of facts(d)) dl.append(mk("dt", "", k), mk("dd", "", v));
        tip.append(h4, dl);
        const tw = tip.offsetWidth, th = tip.offsetHeight, k = box.clientWidth / W;
        const bw = W * k, cx = p.px * k, cy = p.py * k;
        const left = cx + 16 + tw <= bw ? cx + 16 : cx - 16 - tw;
        const top = cy + 24 + th <= H * k + 60 ? cy + 24 : cy - 20 - th;
        tip.style.left = `${Math.max(0, Math.min(left, bw - tw))}px`;
        tip.style.top = `${Math.max(0, top)}px`;
        tip.classList.add("on");
      };
      const hide = () => {
        active = -1;
        root.classList.remove("has-on");
        for (const q of pts) q.g.classList.remove("on");
        for (const t of ticks) t.label.style.visibility = "";
        drops.replaceChildren();
        tip.classList.remove("on");
      };
      const nearest = (e) => {
        const b = root.getBoundingClientRect(), k = b.width / W;
        const mx = (e.clientX - b.left) / k, my = (e.clientY - b.top) / k;
        let best = -1, bd = 42 * 42;
        pts.forEach((p, i) => {
          const dd = (p.px - mx) ** 2 + (p.py - my) ** 2;
          if (dd < bd) { bd = dd; best = i; }
        });
        return best;
      };
      const point = (e) => {
        const i = nearest(e);
        if (i >= 0) show(i); else hide();
      };
      root.addEventListener("pointermove", point);
      root.addEventListener("pointerdown", point);
      root.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hide(); });
      box.replaceChildren(root, tip);
    };

    build();
    return build;
  }

  /* ---------- method: one toy bag followed through the model on a shared time axis ---------- */

  // 24 timesteps. Classes A, B and C occur for 10, 5 and 9 timesteps. Class D is scored like the others but
  // does not occur, so it is not in the bag label. Each class selects three timesteps, one eighth of the bag.
  // ev: the score of each class at each timestep. ang: direction of each timestep's feature, in degrees;
  // it turns by about 130 degrees where the state changes.
  const TOY = {
    T: 24, K: 3,
    seg: [[0, 10, 0], [10, 15, 1], [15, 24, 2]],        // start, end, class
    present: [0, 1, 2],                                  // the bag label
    ev: [
      [.30, .46, .66, .88, .96, .90, .36, .84, .72, .80, .40, .20, .06, .05, .05, .05, .04, .06, .05, .05, .10, .08, .05, .20],
      [.06, .05, .05, .05, .05, .06, .10, .08, .12, .22, .44, .62, .93, .88, .46, .14, .10, .05, .05, .05, .05, .05, .05, .05],
      [.24, .18, .08, .04, .05, .05, .44, .06, .05, .05, .05, .05, .06, .08, .40, .78, .56, .74, .90, .95, .86, .70, .66, .40],
      [.20, .10, .06, .04, .05, .04, .08, .05, .04, .06, .05, .04, .05, .06, .05, .08, .15, .06, .05, .06, .08, .10, .12, .17],
    ],
    ang: [-6, 4, -2, 6, 0, -5, 3, 8, -3, 5, 132, 146, 138, 144, 150, 276, 288, 281, 274, 283, 290, 279, 285, 280],
    tau: 0.15,                                           // temperature of the initial targets
    focus: 10,                                           // timestep followed until the reader picks another
  };

  function initHow() {
    const { T, K, seg, present, ev, ang, tau } = TOY;
    const C = ev.length, steps = [...Array(T).keys()], all = [...Array(C).keys()];
    const top = ev.map((row) => steps.slice().sort((a, b) => row[b] - row[a]).slice(0, K).sort((a, b) => a - b));
    const letters = ["A", "B", "C", "D"];
    const figs = {};
    for (const el of document.querySelectorAll("#how .how-fig")) figs[el.dataset.fig] = el;
    const set = (el, attrs) => { for (const k in attrs) el.setAttribute(k, attrs[k]); };

    // Local Soft-Target Propagation on the toy bag, computed with the rules of the method
    const certainty = (q) => 1 + q.reduce((s, v) => s + (v > 0 ? v * Math.log(v) : 0), 0) / Math.log(present.length);
    const shares = (cls) => steps.map((t) => {
      const w = cls.map((c) => Math.exp(ev[c][t] / tau)), sum = w.reduce((a, b) => a + b, 0);
      return w.map((v) => v / sum);
    });
    const q0 = shares(present);                           // initial targets: only the classes of the bag label
    const qAll = shares(all);                             // what the scores alone would give, for comparison
    const rel0 = q0.map(certainty);                       // source reliability of every timestep
    const aff0 = steps.slice(1).map((t) => (1 + Math.cos((ang[t] - ang[t - 1]) * Math.PI / 180)) / 2);   // link t-1 to t
    const gates = { rel: true, aff: true };
    const propagate = () => {
      const r = rel0.map((v) => (gates.rel ? v : 1)), e = aff0.map((v) => (gates.aff ? v : 1));
      return steps.map((t) => {
        const src = [t - 1, t, t + 1].filter((j) => j >= 0 && j < T)
          .map((j) => ({ j, w: r[j] * (j === t ? 1 : e[Math.min(j, t)]) }));
        const mass = src.reduce((s, o) => s + o.w, 0);
        const q = present.map((_, i) => src.reduce((s, o) => s + o.w * q0[o.j][i], 0) / mass);
        return { src: src.map((o) => ({ j: o.j, share: o.w / mass })), q, weight: mass * certainty(q) / 3 };
      });
    };
    const original = propagate();
    const how = $("#how"), play = $("#lstp-play"), time = $("#lstp-time");
    const count = $("#lstp-count"), weights = $("#lstp-read"), target = $("#target-read");
    const motion = matchMedia("(prefers-reduced-motion: no-preference)");
    let focus = TOY.focus, parts = null, timer = 0, walking = false, started = false;
    time.max = T;

    const updateControls = () => {
      const action = walking ? "Pause" : focus === T - 1 ? "Replay" : "Play";
      play.dataset.action = action;
      play.querySelector("span").textContent = action;
      count.textContent = `${focus + 1} / ${T}`;
      time.value = focus + 1;
      time.setAttribute("aria-valuetext", `${focus + 1} of ${T}`);
      time.style.setProperty("--progress", `${100 * focus / (T - 1)}%`);
    };

    const readTarget = (q) => {
      const comparing = !gates.rel || !gates.aff;
      const pct = (v) => `${Math.round(v * 100)}%`;
      const label = comparing ? "Both on → current" : "Target";
      target.replaceChildren(mk("span", "target-label", label));
      q.forEach((v, i) => {
        const item = mk("span", "target-class");
        const key = mk("b", "", letters[i]);
        key.style.setProperty("--class-color", `var(${SLOTS[i]})`);
        item.append(key);
        if (comparing) item.append(mk("span", "before", `${pct(original[focus].q[i])} → `));
        item.append(pct(v));
        target.append(item);
      });
    };

    const wave = (u) => {
      const f = [
        0.55 * Math.sin(2 * Math.PI * 1.35 * u) + 0.28 * Math.sin(2 * Math.PI * 3.1 * u + 1),
        0.95 * Math.sin(2 * Math.PI * 0.31 * (u - seg[1][0])) + 0.1 * Math.sin(2 * Math.PI * 2.3 * u),
        0.85 * Math.sin(2 * Math.PI * 0.8 * (u - seg[2][0])) * Math.abs(Math.sin(2 * Math.PI * 0.2 * (u - seg[2][0]) + 0.5)),
      ];
      let v = 0, wsum = 0;
      seg.forEach(([s, e], i) => {                       // cross-fade over half a timestep at a boundary
        const w = Math.max(0, Math.min(1, (u - s) / 0.5 + 0.5)) * Math.max(0, Math.min(1, (e - u) / 0.5 + 0.5));
        v += w * f[i]; wsum += w;
      });
      return wsum ? v / wsum : 0;
    };

    // redraw what depends on the gates and on the followed timestep
    const apply = (gateChanged = false) => {
      if (!parts) return;
      const { x, mid, cw, rmax, lw, colY, colH, barY, barH } = parts;
      const out = propagate(), lo = Math.max(focus - 1, 0), hi = Math.min(focus + 1, T - 1);
      how.style.setProperty("--cursor-left", `${mid(focus) - parts.pitch / 2}px`);
      how.style.setProperty("--cursor-width", `${parts.pitch}px`);
      updateControls();
      for (const b of parts.wide) set(b, { x: (x(lo) - 3).toFixed(1), width: (x(hi) + cw + 6 - x(lo)).toFixed(1) });
      for (const b of parts.narrow) set(b, { x: (x(focus) - 3).toFixed(1), width: (cw + 6).toFixed(1) });
      parts.tip.style.transform = `translate(${mid(focus).toFixed(1)}px, ${colY - 2}px)`;
      for (const t of steps) {
        set(parts.dots[t], { r: Math.max(rmax * Math.sqrt(gates.rel ? rel0[t] : 1), 1.2).toFixed(2) });
        if (t) {
          const e = gates.aff ? aff0[t - 1] : 1, link = parts.links[t - 1];
          set(link, { "stroke-width": (0.9 + (lw - 0.9) * e).toFixed(2), opacity: (0.3 + 0.7 * e).toFixed(2) });
          link.classList.toggle("weak", e < 0.5);
        }
        parts.stack(parts.targets[t], out[t].q, colY, colH);
        const h = Math.max(out[t].weight * barH, 1.5);
        set(parts.bars[t], { y: (barY - h).toFixed(2), height: h.toFixed(2) });
        out[t].src.forEach(({ j, share }) => {
          const line = parts.fans[t][j - t + 1], on = t === focus;
          line.classList.toggle("on", on);
          set(line, { "stroke-width": (on ? 1.2 + 4.5 * share : 1).toFixed(2), opacity: (on ? 1 : 0.1 + 0.5 * share).toFixed(2) });
        });
      }
      if (gateChanged) {
        const changed = out.flatMap(({ q }, t) => q.some((v, i) =>
          Math.abs(v - parts.previous[t].q[i]) >= 0.05) ? parts.targets[t].concat(parts.bars[t]) : []);
        if (motion.matches) for (const el of changed) {
          el.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 600, easing: "ease-out" });
        }
      }
      parts.previous = out;
      const names = { "-1": "Left", 0: "Self", 1: "Right" };
      weights.textContent = out[focus].src.map(({ j, share }) =>
        `${names[j - focus]} ${Math.round(share * 100)}%`).join("  ·  ");
      readTarget(out[focus].q);
    };

    const build = () => {
      const W = figs.input.clientWidth;
      if (!W) return;
      const gl = 30, gr = W >= 520 ? 132 : 62, pitch = (W - gl - gr) / T;
      const cw = Math.max(pitch - (pitch > 14 ? 3 : 2), 3), end = W - gr, wide = gr > 100;
      const x = (t) => gl + t * pitch, mid = (t) => x(t) + cw / 2;
      const frame = (H, label) => svg("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": label });
      const guides = (root, y1, y2) => {
        for (const [s] of seg.slice(1)) {
          const gx = x(s) - (pitch - cw) / 2;
          root.append(svg("line", { class: "guide", x1: gx, x2: gx, y1, y2 }));
        }
      };
      const lane = (root, c, y0, lh) => {
        root.append(svg("rect", { class: `k${c}`, x: 0, y: y0 + lh - 11, width: 10, height: 10, rx: 3 }));
        root.append(svg("text", { x: 15, y: y0 + lh - 2 }, letters[c]));
        root.append(svg("line", { class: "base", x1: gl, x2: end - (pitch - cw), y1: y0 + lh + 0.5, y2: y0 + lh + 0.5 }));
      };
      const cap = (root, y, long, short) => root.append(svg("text", { class: "cap", x: end + 14, y }, wide ? long : short));

      // input: the signal and the bag label
      {
        const H = 62, root = frame(H, "A time series whose signal changes character twice, with the bag label A, B, C; class D does not occur");
        guides(root, 2, H);
        let d = "";
        for (let i = 0; i <= T * 10; i++) {
          const u = i / 10;
          d += `${i ? "L" : "M"}${(gl + u * pitch - (pitch - cw) / 2).toFixed(1)} ${(30 - 20 * wave(u)).toFixed(1)}`;
        }
        root.append(svg("path", { class: "wave", d }));
        root.append(svg("text", { class: "cap", x: end + 14, y: 13 }, "bag label"));
        present.forEach((c, i) => {
          const cx = end + 14 + i * (wide ? 36 : 15);
          root.append(svg("rect", { class: `k${c}`, x: cx, y: 20, width: 11, height: 11, rx: 3 }));
          if (wide) root.append(svg("text", { x: cx + 16, y: 30 }, letters[c]));
        });
        all.filter((c) => !present.includes(c)).forEach((c, i) => {      // a class that does not occur: hollow, struck out
          const cx = end + 14 + i * (wide ? 72 : 44), cy = 42;
          root.append(svg("rect", { class: `out k${c}`, x: cx + 0.75, y: cy + 0.75, width: 9.5, height: 9.5, rx: 2.5 }));
          root.append(svg("line", { class: "strike", x1: cx - 1.5, y1: cy + 12.5, x2: cx + 12.5, y2: cy - 1.5 }));
          root.append(svg("text", { class: "cap", x: cx + 17, y: cy + 10 }, wide ? `${letters[c]} absent` : `no ${letters[c]}`));
        });
        figs.input.replaceChildren(root);
      }

      // score and select: one lane of evidence per class
      const lanes = (select) => {
        const lh = 30, gap = 14, pad = select ? 18 : 4, H = pad + C * lh + (C - 1) * gap + (select ? 10 : 4);
        const root = frame(H, select
          ? "Each class keeps its three highest scores, at its own moments, and averages them into the bag prediction; class D is not in the bag label"
          : "A score for every timestep and every class, including class D, which does not occur in the bag");
        if (select) root.append(svg("text", { class: "cap", x: end + 14, y: 10 }, wide ? "bag prediction" : "bag"));
        for (let c = 0; c < C; c++) {
          const y0 = pad + c * (lh + gap);
          lane(root, c, y0, lh);
          for (const t of steps) {
            const h = Math.max(2, ev[c][t] * lh);
            const state = select ? (top[c].includes(t) ? " is-top" : " is-rest") : "";
            root.append(svg("rect", { class: `bar k${c}${state}`, x: x(t), y: y0 + lh - h, width: cw, height: h, rx: Math.min(2, cw / 3) }));
          }
          if (!select) continue;
          const yl = y0 + lh + 5, b = x(top[c][K - 1]) + cw;
          const mw = gr - (wide ? 40 : 26), mx = end + 14, score = top[c].reduce((sum, t) => sum + ev[c][t], 0) / K;
          const runs = top[c].reduce((acc, t) => {          // consecutive selected timesteps share one underline
            const last = acc[acc.length - 1];
            if (last && last[1] === t - 1) last[1] = t; else acc.push([t, t]);
            return acc;
          }, []);
          for (const [s, e] of runs) {
            root.append(svg("rect", { class: `pick k${c}`, x: x(s), y: yl - 1.5, width: x(e) + cw - x(s), height: 3, rx: 1.5 }));
          }
          root.append(svg("path", { class: "link", d: `M${b + 4} ${yl}H${mx - 10}V${y0 + lh - 6}H${mx - 3}` }));
          root.append(svg("rect", { class: "meter", x: mx, y: y0 + lh - 11, width: mw, height: 10, rx: 5 }));
          root.append(svg("rect", { class: `k${c}`, x: mx, y: y0 + lh - 11, width: mw * score, height: 10, rx: 5 }));
          if (!present.includes(c)) root.append(svg("text", { class: "cap", x: mx, y: y0 + lh - 16 }, wide ? "not in the label" : "absent"));
        }
        return root;
      };
      figs.score.replaceChildren(lanes(false));
      figs.select.replaceChildren(lanes(true));

      // Local Soft-Target Propagation: five lanes, one per part of the mechanism
      {
        const colH = 50, rmax = Math.min(cw / 2, 9), lw = Math.min(6, Math.max(3, cw * 0.36));
        const band = (root, y, h) => root.appendChild(svg("rect", { class: "band", y, height: h, rx: 4 }));
        const columns = (root, cls = present) => steps.map((t) => cls.map((c) =>
          root.appendChild(svg("rect", { class: `k${c} tw`, x: x(t), width: cw, rx: Math.min(2, cw / 4) }))));
        const stack = (rects, q, y0, h) => {              // one column: class A at the bottom, a 1px gap between classes
          let y = y0 + h;
          rects.forEach((rect, i) => {
            const hh = q[i] * h, vis = Math.max(hh - 1, 0);
            y -= hh;
            set(rect, { y: (y + (hh - vis) / 2).toFixed(2), height: vis.toFixed(2) });
          });
        };
        const wideBands = [], narrowBands = [];

        // above: the scores as shares over all classes; below: the target, with the absent class left out
        const allH = 18, initY = allH + 14, initH = initY + colH + 4;
        const init = frame(initH, "Above, the scores of every timestep as shares over all four classes. Below, the initial target: class D is left out and the shares are split among A, B and C");
        wideBands.push(band(init, 0, initH));
        guides(init, 0, initH);
        columns(init, all).forEach((rects, t) => stack(rects, qAll[t], 2, allH));
        columns(init).forEach((rects, t) => stack(rects, q0[t], initY, colH));
        cap(init, 15, "all four classes", "all");
        cap(init, initY + colH / 2 - (wide ? 3 : -4), "initial target", "initial");
        if (wide) cap(init, initY + colH / 2 + 12, "A, B, C only", "");
        figs.init.replaceChildren(init);

        const rel = frame(34, "Source reliability: a larger dot is a timestep more certain of one class");
        wideBands.push(band(rel, 0, 34));
        guides(rel, 0, 34);
        const dots = steps.map((t) => rel.appendChild(svg("circle", { class: "dot tw", cx: mid(t).toFixed(1), cy: 17 })));
        cap(rel, 21, "reliability", "source");
        figs.rel.replaceChildren(rel);

        const aff = frame(28, "Edge affinity: a thicker link joins neighbors with more similar features; the links across the two changes of state are thin");
        wideBands.push(band(aff, 0, 28));
        guides(aff, 0, 28);
        const links = steps.slice(1).map((t) => aff.appendChild(svg("line", { class: "edge tw", x1: mid(t - 1).toFixed(1), x2: mid(t).toFixed(1), y1: 14, y2: 14 })));
        for (const t of steps) aff.append(svg("circle", { class: "node", cx: mid(t).toFixed(1), cy: 14, r: Math.min(2.5, cw / 3) }));
        cap(aff, 18, "affinity", "link");
        figs.aff.replaceChildren(aff);

        const miniH = 10, fanY = miniH + 6, colY = 48;
        const spread = frame(colY + colH + 4, "Every timestep mixes its own initial target with those of its two neighbors, in proportion to both gates");
        guides(spread, 0, colY + colH + 4);
        wideBands.push(band(spread, 0, miniH + 4));
        narrowBands.push(band(spread, colY - 4, colH + 8));
        columns(spread).forEach((rects, t) => stack(rects, q0[t], 2, miniH));    // the initial targets again, as sources
        const fans = steps.map((t) => [t - 1, t, t + 1].map((j) => (j < 0 || j >= T ? null
          : spread.appendChild(svg("line", { class: "fan", x1: mid(j).toFixed(1), y1: fanY, x2: mid(t).toFixed(1), y2: colY - 7 })))));
        const tip = spread.appendChild(svg("path", { class: "arrow", d: "M-4 -5H4L0 0Z" }));
        const targets = columns(spread);
        cap(spread, 11, "initial", "");
        cap(spread, colY + colH / 2 + 4, "propagated target", "target");
        figs.spread.replaceChildren(spread);

        const barH = 30, barY = 34, weight = frame(38, "The weight of every target in the loss; split targets and targets with little support weigh less");
        narrowBands.push(band(weight, 0, 38));
        guides(weight, 0, 38);
        weight.append(svg("line", { class: "base", x1: gl, x2: end - (pitch - cw), y1: barY + 0.5, y2: barY + 0.5 }));
        const bars = steps.map((t) => weight.appendChild(svg("rect", { class: "wbar tw", x: x(t), width: cw, rx: Math.min(2, cw / 4) })));
        cap(weight, 26, "weight", "weight");
        figs.weight.replaceChildren(weight);

        parts = { x, mid, cw, gl, pitch, rmax, lw, colY, colH, barY, barH, stack,
                  wide: wideBands, narrow: narrowBands, dots, links, fans, tip, targets, bars };
        apply();
      }

      // output: the class at every timestep
      {
        const H = 30, root = frame(H, "The prediction: class A, then B, then C, with the times at which they change");
        guides(root, 0, H);
        seg.forEach(([s, e, c]) => {
          const hex = tok(SLOTS[c]);
          root.append(svg("rect", { class: `k${c}`, x: x(s), y: 4, width: x(e - 1) + cw - x(s), height: 22, rx: 4 }));
          root.append(svg("text", { class: "seglab", x: x(s) + 9, y: 19.5, fill: inkOn(hex) }, letters[c]));
        });
        figs.output.replaceChildren(root);
      }
    };

    // Play from the start on the first run. Pause preserves the current timestep.
    const pause = () => {
      clearTimeout(timer);
      walking = false;
      updateControls();
    };
    const follow = (t) => {
      const next = Math.max(0, Math.min(T - 1, t));
      if (next === focus) return;
      focus = next;
      apply();
    };
    const tick = () => {
      follow(focus + 1);
      if (focus === T - 1) pause();
      else timer = setTimeout(tick, 500);
    };
    play.onclick = () => {
      if (walking) return pause();
      if (!started || focus === T - 1) focus = 0;
      started = walking = true;
      apply();
      timer = setTimeout(tick, 500);
    };
    time.onpointerdown = pause;
    time.oninput = () => {
      const next = time.valueAsNumber - 1;
      started = true;
      if (walking) pause();
      follow(next);
    };
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) pause();
    });

    for (const fig of Object.values(figs)) {
      const pick = (event) => {
        if (!parts || (event.type === "pointermove" && (walking || event.pointerType === "touch" && !event.buttons))) return;
        const dx = event.clientX - fig.getBoundingClientRect().left - parts.gl;
        const t = Math.floor((dx + (parts.pitch - parts.cw) / 2) / parts.pitch);
        if (t < 0 || t >= T) return;
        if (walking) pause();
        started = true;
        follow(t);
      };
      fig.addEventListener("pointermove", pick);
      fig.addEventListener("pointerdown", pick);
    }
    how.addEventListener("keydown", (event) => {
      if (event.target === time) return; // native range keys already emit input
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      started = true;
      pause();
      follow(focus + step);
    });

    const setGate = (key, enabled) => {
      const btn = $(`#gate-${key}`), [on, off] = $(`#gate-${key}-text`).children;
      gates[key] = enabled;
      btn.setAttribute("aria-checked", String(enabled));
      btn.querySelector("span").textContent = enabled ? "on" : "off";
      on.classList.toggle("is-out", !enabled);
      off.classList.toggle("is-out", enabled);
    };
    for (const key of Object.keys(gates)) {
      $(`#gate-${key}`).onclick = () => {
        pause();
        started = true;
        // The two examples in the explanations are the ambiguous source and the first boundary.
        if (gates[key]) focus = key === "rel" ? 6 : seg[1][0];
        setGate(key, !gates[key]);
        apply(true);
      };
    }
    $("#lstp-reset").onclick = () => {
      pause();
      started = false;
      focus = TOY.focus;
      for (const key of Object.keys(gates)) setGate(key, true);
      apply(true);
    };

    let sig = "";
    const rebuild = () => {
      const now = `${figs.input.clientWidth}|${tok("--bg")}`;
      if (now === sig) return;
      sig = now;
      build();
    };
    rebuild();
    return rebuild;
  }

  /* ---------- citation ---------- */

  function initCopy() {
    const btn = $("#copy-bib");
    btn.onclick = async () => {
      const text = $("#bib").textContent;
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied";
      } catch (err) {
        const range = document.createRange();
        range.selectNodeContents($("#bib"));
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        btn.textContent = "Selected, press Ctrl+C";
      }
      setTimeout(() => { btn.textContent = "Copy"; }, 2200);
    };
  }

  /* ---------- architecture: what runs in training, and what remains at inference ---------- */

  function initArch() {
    const fig = $("#arch"), buttons = [...fig.querySelectorAll("button[data-phase]")];
    let timer = 0;
    const show = (phase) => {
      fig.classList.toggle("is-infer", phase === "infer");
      for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.phase === phase));
    };
    for (const b of buttons) b.onclick = () => { clearTimeout(timer); show(b.dataset.phase); };
    show("train");
    // The figure enters in the training view. Once half of it is inside the window it fades to the
    // inference view, after a pause that leaves the training view readable; scrolling back up restores it.
    const frame = fig.querySelector(".arch-frame");
    scrollSwitch(() => {
      const r = frame.getBoundingClientRect();
      return r.top + scrollY + r.height * 0.5 - innerHeight;
    }, () => Math.min(130, frame.offsetHeight * 0.35), (on) => {
      clearTimeout(timer);
      if (on) timer = setTimeout(() => show("infer"), 600);
      else show("train");
    });
  }

  /* ---------- start, and redraw on resize, font load and theme change ---------- */

  initNavigation();
  const rebuildChart = initResults();
  const rebuildMap = initMap();
  const rebuildHow = initHow();
  initArch();
  initSegs();
  keepCompounds($("main"));
  initCopy();
  initDemo();
  initExamples();

  let pending = 0;
  const redraw = () => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      tokens = {};
      for (const t of timelines) t.draw();
      for (const place of segPlaces) place();
      rebuildChart();
      rebuildMap();
      rebuildHow();
    });
  };
  new ResizeObserver(redraw).observe(document.body);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(redraw);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", redraw);
  new MutationObserver(redraw).observe(document.documentElement,
    { attributes: true, attributeFilter: ["data-theme"] });
})();
