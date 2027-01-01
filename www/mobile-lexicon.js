/* The Lexicon (a typeset collection of one book's words) and
   Word Plate (a shareable picture of one word). Loads after mobile-words.js. */
(function () {
  const C = window.Capacitor, RJ = window.RJ;
  const native = !!(C && C.isNativePlatform && C.isNativePlatform());
  const { Filesystem, Share } = native ? C.Plugins : {};
  const $ = id => document.getElementById(id);
  const bookColor = b => validHexColor(b.color) || "#C15C3D";
  const make = (tag, props) => Object.assign(document.createElement(tag), props);

  /* ================= The Lexicon ================= */
  const lex = make("div", { id: "lexicon" });
  lex.innerHTML = `<div class="lx-bar"><button type="button" class="hbtn" id="lx-close" aria-label="Back to journal">&#8592;</button>
      <span class="serif">The Lexicon</span></div>
    <div class="lx-scroll">
      <div class="lx-title"></div>
      <div class="lx-tools">
        <input type="search" id="lx-search" placeholder="Search words, passages, notes" autocomplete="off">
        <div class="lx-filters">${[["all", "All"], ["learning", "Learning"], ["mastered", "Mastered"], ["notes", "With notes"]]
          .map(([k, t]) => `<button type="button" data-f="${k}">${t}</button>`).join("")}</div>
        <nav class="lx-az" aria-label="Jump to letter"></nav>
      </div>
      <div class="lx-body"></div>
    </div>`;
  document.body.appendChild(lex);
  const scroller = lex.querySelector(".lx-scroll"), tools = lex.querySelector(".lx-tools");
  let lexBook = null, lexFilter = "all";

  const letterOf = word => {
    const c = String(word).normalize("NFD").charAt(0).toUpperCase();
    return /\p{L}/u.test(c) ? c : "#";
  };
  const quote = w => {
    const parts = RJ.splitLine(w);
    return parts ? parts.map((t, i) => i % 2 ? `<mark>${esc(t)}</mark>` : esc(t)).join("") : esc(cleanQuote(w.contextSentence));
  };
  function entry(w) {
    return `<article class="lx-entry" data-id="${esc(w.id)}">
      <h3><span class="serif">${esc(w.word)}</span>
        ${w.phonetic ? `<span class="phon">${esc(w.phonetic)}</span>` : ""}
        <button type="button" class="speak" data-act="say" title="Hear it">&#128266;</button></h3>
      <p class="lx-def">${w.partOfSpeech ? `<i>${esc(w.partOfSpeech)}.</i> ` : ""}${esc(w.definition)}</p>
      ${w.contextSentence ? `<blockquote>&ldquo;${quote(w)}&rdquo;
          <cite>${esc(w.chapterLabel || "")}${w.page ? " · p. " + esc(w.page) : ""}</cite></blockquote>`
        : w.example ? `<p class="lx-eg">Example: ${esc(cleanQuote(w.example))}</p>` : ""}
      ${w.note ? `<p class="lx-note">${esc(w.note)}</p>` : ""}
      <div class="lx-acts">
        ${RJ.canGo(w) ? `<button type="button" data-act="go">Go to passage</button>` : ""}
        <button type="button" data-act="note">${w.note ? "Edit note" : "Add note"}</button>
        <button type="button" data-act="plate">Word Plate</button>
      </div>
    </article>`;
  }
  function draw() {
    const book = state.books.find(b => b.id === lexBook);
    if (!book) return close();
    const all = bookWords(book.id), q = $("lx-search").value.trim().toLowerCase();
    const list = all.filter(w =>
      (lexFilter === "all" || (lexFilter === "learning" && !w.isLearned) || (lexFilter === "mastered" && w.isLearned) ||
        (lexFilter === "notes" && w.note)) &&
      (!q || [w.word, w.definition, w.contextSentence, w.note].join(" ").toLowerCase().includes(q)))
      .sort((a, b) => a.word.localeCompare(b.word));
    lex.style.setProperty("--lx", bookColor(book));
    lex.querySelector(".lx-title").innerHTML = `
      ${book.cover ? `<img src="${esc(book.cover)}" alt="" onerror="this.remove()">` : ""}
      <div class="lx-kicker">A lexicon of</div>
      <h1 class="serif">${esc(book.title)}</h1>
      ${book.author ? `<div class="lx-by">${esc(book.author)}</div>` : ""}
      <div class="lx-count">${all.length} ${all.length === 1 ? "word" : "words"} gathered</div>`;
    lex.querySelectorAll("[data-f]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.f === lexFilter)));
    const groups = new Map();
    list.forEach(w => { const l = letterOf(w.word); if (!groups.has(l)) groups.set(l, []); groups.get(l).push(w); });
    lex.querySelector(".lx-az").innerHTML = [...groups.keys()].map(l => `<button type="button" data-l="${esc(l)}">${esc(l)}</button>`).join("");
    lex.querySelector(".lx-body").innerHTML = list.length
      ? [...groups].map(([l, ws]) => `<section data-l="${esc(l)}"><h2 class="serif">${esc(l)}</h2>${ws.map(entry).join("")}</section>`).join("")
      : `<p class="lx-empty">${all.length ? "No words match that view." : "No words gathered from this book yet."}</p>`;
  }
  function open(book) {
    lexBook = book.id; lexFilter = "all"; $("lx-search").value = "";
    lex.classList.add("open"); draw(); scroller.scrollTop = 0;
  }
  function close() {
    if (!lex.classList.contains("open")) return false;
    lex.classList.remove("open"); return true;
  }
  RJ.closeLexicon = close;
  $("lx-close").addEventListener("click", close);
  $("lx-search").addEventListener("input", draw);
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || document.querySelector("dialog[open]") || $("reader").classList.contains("open") || !close()) return;
    e.preventDefault(); e.stopPropagation(); /* Escape would also leave full screen */
  }, true);
  lex.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.f) { lexFilter = b.dataset.f; return draw(); }
    if (b.parentElement.classList.contains("lx-az")) {
      const s = lex.querySelector(`section[data-l="${CSS.escape(b.dataset.l)}"]`);
      /* measure from where the search and letter bar will sit once pinned, not where it is now */
      scroller.scrollTop += s.getBoundingClientRect().top - scroller.getBoundingClientRect().top - tools.offsetHeight;
      return;
    }
    const host = b.closest(".lx-entry"), w = host && state.words.find(x => x.id === host.dataset.id);
    if (!w) return;
    if (b.dataset.act === "say") pronounce(w.word, w.audioUrl);
    if (b.dataset.act === "go") RJ.goToPassage(w);
    if (b.dataset.act === "note") { openWordEditor(w.id); $("edit-note").focus(); }
    if (b.dataset.act === "plate") openPlate(w);
  });

  /* ================= Word Plate ================= */
  const plate = make("dialog", { id: "plate-dialog" });
  const TEMPLATES = {
    paper: { name: "Paper", bg: () => "#F4EEE1", ink: "#2A211C", soft: "#6E6057", accent: c => c },
    night: { name: "Night", bg: () => "#17161D", ink: "#F1EADB", soft: "#A9A294", accent: () => "#D3AE68" },
    binding: { name: "Binding", bg: c => shade(c, .42), ink: "#F6EFE0", soft: "#D5CABA", accent: () => "#E8C88A" }
  };
  const FORMATS = { post: { name: "Post", w: 1080, h: 1350 }, story: { name: "Story", w: 1080, h: 1920 } };
  plate.innerHTML = `<h3 class="serif">Word Plate</h3>
    <canvas id="plate-canvas"></canvas>
    <div class="pl-row" data-group="template">${Object.entries(TEMPLATES).map(([k, t]) => `<button type="button" data-v="${k}">${t.name}</button>`).join("")}</div>
    <div class="pl-row" data-group="format">${Object.entries(FORMATS).map(([k, f]) => `<button type="button" data-v="${k}">${f.name}</button>`).join("")}</div>
    <div class="pl-checks">${[["definition", "Definition"], ["sentence", "Sentence"], ["book", "Book and author"], ["note", "My note"], ["sign", "Signature"]]
      .map(([k, t]) => `<label><input type="checkbox" data-k="${k}"> ${t}</label>`).join("")}</div>
    <p class="sub">${native ? "Nothing leaves your phone until you choose where to share it." : "The picture is saved on this computer, in your Downloads folder."} Long sentences are shortened.</p>
    <div class="pl-actions"><button type="button" class="plain" id="plate-close">Close</button>
      <button type="button" class="save" id="plate-share">${native ? "Share" : "Save picture"}</button></div>`;
  document.body.appendChild(plate);
  const canvas = $("plate-canvas");
  let current = null, look = { template: "paper", format: "post" }, parts = {};
  try { Object.assign(look, JSON.parse(localStorage.getItem("rjPlate")) || {}); } catch (e) {} /* older versions */

  function shade(hex, k) {
    const n = parseInt(hex.slice(1).replace(/^(.)(.)(.)$/, "$1$1$2$2$3$3"), 16);
    return "rgb(" + [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v * k)).join(",") + ")";
  }
  /* a short quotation only: cut at word ends, keeping the saved word in view */
  function excerpt(text, max, word) {
    text = String(text || "").replace(/\s+/g, " ").trim();
    if (text.length <= max) return text;
    const at = word ? text.toLowerCase().indexOf(word.toLowerCase()) : 0;
    const from = Math.max(0, Math.min(at - max / 2, text.length - max));
    let cut = text.slice(from, from + max);
    if (from > 0) cut = "…" + cut.slice(cut.indexOf(" ") + 1);
    if (from + max < text.length) cut = cut.slice(0, cut.lastIndexOf(" ")) + "…";
    return cut;
  }
  function wrap(ctx, text, width) {
    const lines = []; let line = "";
    for (let word of text.split(/\s+/)) {
      while (ctx.measureText(word).width > width) { /* one very long word */
        let n = word.length - 1;
        while (n > 1 && ctx.measureText(word.slice(0, n)).width > width) n--;
        if (line) { lines.push(line); line = ""; }
        lines.push(word.slice(0, n)); word = word.slice(n);
      }
      const next = line ? line + " " + word : word;
      if (ctx.measureText(next).width > width && line) { lines.push(line); line = word; } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }
  async function paint() {
    const w = current, book = state.books.find(b => b.id === w.bookId) || {};
    const t = TEMPLATES[look.template] || TEMPLATES.paper, f = FORMATS[look.format] || FORMATS.post;
    await Promise.all(['600 80px "Playfair Display"', 'italic 40px "Playfair Display"', '36px "Inter"'].map(s => document.fonts.load(s).catch(() => {})));
    if (current !== w) return;
    canvas.width = f.w; canvas.height = f.h;
    const ctx = canvas.getContext("2d"), color = bookColor(book), accent = t.accent(color), width = f.w - 240;
    ctx.fillStyle = t.bg(color); ctx.fillRect(0, 0, f.w, f.h);
    ctx.strokeStyle = accent; ctx.globalAlpha = .55;
    ctx.lineWidth = 2; ctx.strokeRect(48, 48, f.w - 96, f.h - 96);
    ctx.lineWidth = 1; ctx.strokeRect(60, 60, f.w - 120, f.h - 120);
    ctx.globalAlpha = 1; ctx.textAlign = "center"; ctx.textBaseline = "top";
    const serif = '"Playfair Display", Georgia, serif', sans = 'Inter, sans-serif';
    const signed = parts.sign, foot = signed ? 110 : 40, room = f.h - 200 - foot;

    /* lay out the blocks, shrinking the type until everything fits */
    let blocks, total, k = 1;
    do {
      blocks = [];
      const add = (text, font, size, fill, gap, leading = 1.4) => {
        if (!text) return;
        const px = Math.round(size * k); ctx.font = font.replace("#", px + "px");
        blocks.push({ lines: wrap(ctx, text, width), font: ctx.font, fill, gap: gap * k, lh: px * leading });
      };
      let size = 128; ctx.font = `600 ${size * k}px ${serif}`;
      while (ctx.measureText(w.word).width > width && size > 60) { size -= 4; ctx.font = `600 ${size * k}px ${serif}`; }
      add(w.word, `600 # ${serif}`, size, t.ink, 0, 1.2);
      add([w.phonetic, w.partOfSpeech].filter(Boolean).join("   ·   "), `# ${sans}`, 30, t.soft, 14);
      if (parts.definition) add(excerpt(w.definition, 220), `# ${sans}`, 40, t.ink, 46, 1.45);
      if (parts.sentence && w.contextSentence)
        add("“" + excerpt(cleanQuote(w.contextSentence), 280, w.word) + "”", `italic # ${serif}`, 44, t.ink, 70, 1.5);
      if (parts.note && w.note) add(excerpt(w.note, 200), `# ${sans}`, 34, t.soft, 46);
      if (parts.book && book.title) {
        add(book.title, `600 # ${serif}`, 38, accent, 66);
        add(book.author || "", `# ${sans}`, 30, t.soft, 6);
      }
      total = blocks.reduce((sum, b) => sum + b.gap + b.lines.length * b.lh, 0);
      k -= .05;
    } while (total > room && k > .5);

    let y = 100 + Math.max(0, (room - total) / 2);
    for (const b of blocks) {
      y += b.gap; ctx.font = b.font; ctx.fillStyle = b.fill;
      for (const line of b.lines) { ctx.fillText(line, f.w / 2, y); y += b.lh; }
    }
    ctx.fillStyle = t.soft;
    /* dictionary text is from Wiktionary, whose licence asks for credit */
    if (parts.definition && (w.audioUrl || w.phonetic)) {
      ctx.font = `20px ${sans}`; ctx.fillText("Definition: Wiktionary, CC BY-SA", f.w / 2, f.h - (signed ? 110 : 100));
    }
    if (signed) { ctx.font = `italic 30px ${serif}`; ctx.fillText("Reading Journal", f.w / 2, f.h - 150); }
  }
  function sync() {
    plate.querySelectorAll(".pl-row").forEach(row => row.querySelectorAll("button").forEach(b =>
      b.setAttribute("aria-pressed", String(look[row.dataset.group] === b.dataset.v))));
    paint();
  }
  function openPlate(w) {
    current = w;
    Object.assign(look, state.plateLook);
    /* personal notes stay off unless ticked for this plate */
    parts = { definition: true, sentence: !!w.contextSentence, book: true, note: false, sign: true };
    plate.querySelectorAll("[data-k]").forEach(box => {
      const k = box.dataset.k;
      box.checked = parts[k];
      box.parentElement.hidden = (k === "note" && !w.note) || (k === "sentence" && !w.contextSentence);
    });
    plate.showModal(); sync();
  }
  plate.addEventListener("click", e => {
    e.stopPropagation();
    const b = e.target.closest(".pl-row button");
    if (!b) return;
    look[b.parentElement.dataset.group] = b.dataset.v;
    state.plateLook = { ...look }; save();
    sync();
  });
  plate.addEventListener("change", e => { if (e.target.dataset.k) { parts[e.target.dataset.k] = e.target.checked; paint(); } });
  $("plate-close").addEventListener("click", () => plate.close());
  $("plate-share").addEventListener("click", async () => {
    const button = $("plate-share");
    button.disabled = true;
    try {
      await paint();
      const word = current.word.replace(/[^\p{L}\p{N}-]+/gu, "-") || "word", name = "plates/" + word + ".png";
      if (!native) {
        const a = make("a", { href: URL.createObjectURL(await new Promise(r => canvas.toBlob(r, "image/png"))), download: "Word plate - " + word + ".png" });
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        return toast("Picture saved to your Downloads folder");
      }
      await Filesystem.rmdir({ path: "plates", directory: "CACHE", recursive: true }).catch(() => {});
      const { uri } = await Filesystem.writeFile({ path: name, directory: "CACHE", recursive: true,
        data: canvas.toDataURL("image/png").split(",")[1] });
      await Share.share({ files: [uri], dialogTitle: "Share word plate" });
    } catch (e) {
      if (!/cancel/i.test(e && e.message || "")) toast(native ? "Couldn't share the picture" : "Couldn't save the picture");
    } finally { button.disabled = false; }
  });

  /* ================= ways in ================= */
  const lexBtn = make("button", { className: "plain", id: "mob-lex-btn", textContent: "Lexicon" });
  $("edit-book-btn").before(lexBtn);
  lexBtn.addEventListener("click", () => { const b = activeBook(); if (b) open(b); });

  const baseWords = renderWords;
  renderWords = function (words) {
    baseWords(words);
    $("words").querySelectorAll(".word-card").forEach(card => {
      const w = state.words.find(x => x.id === card.querySelector("[data-edit]").dataset.edit);
      if (!w) return;
      const row = make("div", { className: "card-extra" });
      const go = card.querySelector(".go-passage"); if (go) row.append(go);
      const b = make("button", { type: "button", className: "plain plate-btn", textContent: "Word Plate" });
      b.addEventListener("click", () => openPlate(w));
      row.append(b);
      card.querySelector(".w-foot").before(row);
    });
  };
  const baseRender = render;
  render = function () {
    baseRender();
    const b = activeBook();
    lexBtn.hidden = !(b && bookWords(b.id).length);
    if (lex.classList.contains("open")) { const at = scroller.scrollTop; draw(); scroller.scrollTop = at; }
  };

  document.head.appendChild(make("style", { textContent: `
#lexicon{position:fixed;inset:0;z-index:70;background:var(--bg);color:var(--ink);display:none;flex-direction:column}
#lexicon.open{display:flex}
html:not(.rj-native) .lx-bar{padding:12px 20px}
html:not(.rj-native) .lx-scroll{padding:0 max(24px,calc((100vw - 760px)/2)) 60px}
html:not(.rj-native) .lx-filters{justify-content:center}
html:not(.rj-native) .lx-filters button{flex:0 1 130px}
html:not(.rj-native) #plate-canvas{max-height:36vh}
html:not(.rj-native) #plate-dialog{width:min(480px,92vw);max-height:94vh;padding:22px 24px;overflow-y:auto}
html.rj-native #toast{z-index:95}
.lx-bar{display:flex;align-items:center;gap:10px;padding:calc(var(--safe-t) + 6px) 8px 6px;border-bottom:1px solid var(--line);font-size:17px}
.lx-scroll{flex:1;overflow-y:auto;padding:0 20px calc(40px + var(--safe-b))}
.lx-title{text-align:center;padding:28px 0 18px;border-bottom:3px double var(--lx)}
.lx-title img{width:86px;border-radius:6px;box-shadow:0 8px 22px rgba(0,0,0,.25);margin-bottom:14px}
.lx-kicker,.lx-count{font-size:11.5px;letter-spacing:.16em;text-transform:uppercase;color:var(--muted)}
.lx-title h1{font-size:30px;line-height:1.2;margin:6px 0}
.lx-by{font-style:italic;font-family:Georgia,serif;margin-bottom:10px}
.lx-tools{position:sticky;top:0;z-index:2;background:var(--bg);padding:12px 0 8px}
#lx-search{width:100%;min-height:44px;box-sizing:border-box;border:1px solid var(--line);border-radius:12px;background:var(--panel);color:var(--ink);font:inherit;padding:0 14px}
.lx-filters,.lx-az{display:flex;gap:6px;overflow-x:auto;margin-top:8px}
.lx-filters button,.pl-row button{flex:1;min-height:40px;border:1px solid var(--line);border-radius:12px;background:none;color:var(--muted);font:inherit;font-size:13px;white-space:nowrap;padding:0 10px}
.lx-filters button[aria-pressed="true"],.pl-row button[aria-pressed="true"]{border-color:var(--accent);color:var(--ink);font-weight:600}
.lx-az button{min-width:40px;min-height:40px;border:0;background:none;color:var(--ink);font-family:"Playfair Display",Georgia,serif;font-size:18px}
.lx-body h2{text-align:center;color:color-mix(in srgb,var(--lx) 70%,var(--ink));font-size:34px;margin:28px 0 6px}
.lx-entry{padding:16px 0;border-bottom:1px solid var(--line)}
.lx-entry h3{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:0}
.lx-entry h3 .serif{font-size:25px}
.lx-entry h3 .phon{font-weight:400;font-size:13px;color:var(--muted)}
.lx-entry h3 .speak{margin-left:auto}
.lx-def{font-family:Georgia,serif;font-size:16px;line-height:1.65;margin:6px 0}
.lx-entry blockquote{margin:10px 0;padding:2px 0 2px 14px;border-left:2px solid var(--lx);font-family:Georgia,serif;font-style:italic;font-size:16px;line-height:1.7}
.lx-entry mark{background:none;color:inherit;font-weight:700}
.lx-entry cite{display:block;font-size:12px;color:var(--muted)}
.lx-eg,.lx-note{font-size:14px;color:var(--muted);margin:8px 0}
.lx-note{border:1px solid var(--line);border-radius:10px;padding:8px 12px;color:var(--ink)}
.lx-acts{display:flex;flex-wrap:wrap;gap:4px 18px}
.lx-acts button{min-height:40px;padding:0;border:0;background:none;color:var(--accent);font:inherit;font-size:13.5px}
.lx-empty{text-align:center;color:var(--muted);margin-top:40px}
.card-extra{display:flex;flex-wrap:wrap;gap:8px}
.card-extra button{min-height:40px}
html.rj-native #plate-dialog{padding:18px 16px;overflow-y:auto}
#plate-dialog h3{margin:0 0 10px}
#plate-canvas{display:block;margin:0 auto;max-width:100%;max-height:46vh;border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,.22)}
.pl-row{display:flex;gap:6px;margin-top:8px}
.pl-checks{display:grid;grid-template-columns:1fr 1fr;gap:2px 10px;margin-top:10px}
.pl-checks label{display:flex;align-items:center;gap:8px;min-height:36px;font-size:14px;margin:0;text-transform:none;letter-spacing:0}
.pl-checks input{width:auto}
.pl-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:10px}
.pl-actions button{min-height:44px}` }));

  if (hydrated) render();
})();
