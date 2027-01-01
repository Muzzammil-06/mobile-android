/* Reader extras: full screen on a tap (phone only), the three-dot menu, bookmarks with notes,
   and the Contents / Bookmarks panel. Loads after mobile-chapters.js and mobile-reader.js. */
(function () {
  const $ = id => document.getElementById(id);
  const reader = $("reader"), body = $("reader-body"), bar = $("reader-bar"), drawer = $("toc-drawer");
  const SystemBars = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.SystemBars;
  const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const marks = () => (readerState && readerState.book.bookmarks) || [];

  /* ---------------- full screen ---------------- */
  const phoneBars = on => { if (SystemBars) SystemBars[on ? "show" : "hide"]().catch(() => {}); };
  function setBars(on) {
    reader.classList.toggle("bars-off", !on);
    phoneBars(on);
    drawRibbon();
  }
  /* The bars slide over the page. Their sizes are fixed when a book opens, because the phone's
     own margins change as its clock and buttons hide, and that would make the text jump. */
  function measure() {
    if (!reader.classList.contains("open") || reader.classList.contains("bars-off")) return;
    const css = getComputedStyle(document.documentElement);
    reader.style.setProperty("--cut", css.getPropertyValue("--safe-t").trim() || "0px");
    reader.style.setProperty("--base", css.getPropertyValue("--safe-b").trim() || "0px");
    reader.style.setProperty("--bar-h", bar.offsetHeight + "px");
    reader.style.setProperty("--foot-h", ($("reader-foot") || bar).offsetHeight + "px");
  }
  new MutationObserver(list => {
    const open = reader.classList.contains("open"), was = / open( |$)|^open/.test(" " + (list[0].oldValue || ""));
    if (open === was) return;
    if (open) measure();
    else { closePopups(); hideSnack(); reader.classList.remove("bars-off"); phoneBars(true); }
  }).observe(reader, { attributes: true, attributeFilter: ["class"], attributeOldValue: true });
  window.addEventListener("resize", measure);
  /* Android brings its bars back after switching apps */
  document.addEventListener("visibilitychange", () => { if (!document.hidden && reader.classList.contains("bars-off")) phoneBars(false); });

  /* ---------------- pop-ups ---------------- */
  const more = make("button", { className: "hbtn", id: "reader-more", type: "button", textContent: "⋮" });
  more.setAttribute("aria-label", "Bookmark and note");
  const aa = [...bar.querySelectorAll("button")].find(b => b.textContent === "Aa");
  aa.after(more);
  const menu = make("div", { id: "rj-menu" });
  reader.append(menu);
  const toc = $("reader-toc");
  toc.setAttribute("aria-label", "Contents and bookmarks");

  function closePopups(keepWord) {
    const open = [$("aa-pop"), drawer, menu].filter(e => e.classList.contains("open"));
    open.forEach(e => e.classList.remove("open"));
    const word = $("reader-def");
    if (!keepWord && word.classList.contains("open")) { word.className = readerMode(); return true; }
    return open.length > 0;
  }
  more.addEventListener("click", e => {
    e.stopPropagation();
    const show = !menu.classList.contains("open");
    closePopups();
    if (show) { fillMenu(); menu.classList.add("open"); }
  });
  toc.addEventListener("click", e => {
    e.stopPropagation();
    const show = !drawer.classList.contains("open");
    closePopups();
    if (show) { fillDrawer("contents"); drawer.classList.add("open"); }
  });
  document.addEventListener("click", () => menu.classList.remove("open"));
  [menu, drawer].forEach(e => e.addEventListener("click", ev => ev.stopPropagation()));

  /* ---------------- bookmarks ---------------- */
  /* bookmarks whose line is on the screen now */
  function marksHere() {
    if (!marks().length || !RJBook.isOpen()) return [];
    const foot = $("reader-foot"), end = reader.classList.contains("bars-off") || !foot ? innerHeight : foot.getBoundingClientRect().top;
    const from = RJBook.here(), to = RJBook.placeAtY(end - 12);
    return marks().filter(m => RJBook.cmp(m, from) >= 0 && RJBook.cmp(m, to) < 0);
  }
  const ribbon = make("div", { id: "rj-ribbon" });
  ribbon.setAttribute("aria-hidden", "true");
  reader.append(ribbon);
  const drawRibbon = () => ribbon.classList.toggle("on", marksHere().length > 0);
  reader.addEventListener("rj:place", () => {
    drawRibbon();
    back.classList.toggle("on", !!(readerState.visit && readerState.visit.pill));
  });

  function addMark(place, note) {
    const book = readerState.book;
    const m = { id: uid("mark"), f: place.f, o: place.o, label: RJBook.labelAt(place), text: RJBook.snippet(place), note: note || "", at: Date.now() };
    (book.bookmarks = book.bookmarks || []).push(m);
    save(); drawRibbon();
    return m;
  }
  function removeMark(m) {
    if (m.note && !confirm("Remove this bookmark and its note?")) return false;
    const book = readerState.book;
    book.bookmarks = marks().filter(x => x !== m);
    save(); drawRibbon();
    return true;
  }
  function fillMenu() {
    const here = marksHere()[0];
    const item = (label, run) => { const b = make("button", { type: "button", textContent: label }); b.addEventListener("click", () => { menu.classList.remove("open"); run(); }); return b; };
    menu.replaceChildren(...(here
      ? [item(here.note ? "Edit note" : "Add a note", () => editNote(here)), item("Remove bookmark", () => { if (removeMark(here)) snack("Bookmark removed"); })]
      : [item("Bookmark this page", () => { const m = addMark(RJBook.here()); snack("Page bookmarked", "Add note", () => editNote(m)); }),
         item("Add a note", () => editNote(null, RJBook.here()))]));
  }

  /* note editor: an existing bookmark, or a new one at a place */
  const box = make("dialog", { id: "rj-note" });
  reader.append(box);
  function editNote(mark, place) {
    const field = make("textarea", { rows: 5, maxLength: 4000, value: mark ? mark.note : "", placeholder: "Write a note…" });
    field.setAttribute("aria-label", "Note");
    const button = (label, cls, run) => { const b = make("button", { type: "button", className: cls, textContent: label }); b.addEventListener("click", run); return b; };
    const quote = mark ? mark.text : RJBook.snippet(place);
    const actions = make("div", { className: "note-acts" },
      button("Cancel", "plain", () => box.close()),
      button("Save", "save", () => {
        const note = field.value.trim();
        if (mark) { mark.note = note; save(); } else addMark(place, note);
        box.close(); snack(note ? "Note saved" : mark ? "Note cleared" : "Page bookmarked");
        if (drawer.classList.contains("open")) fillDrawer("bookmarks");
      }));
    if (mark) actions.prepend(button("Remove", "plain", () => {
      if (!removeMark(mark)) return;
      box.close(); if (drawer.classList.contains("open")) fillDrawer("bookmarks");
    }));
    box.replaceChildren(make("b", { className: "serif", textContent: mark && mark.note ? "Edit note" : "Add a note" }),
      make("p", { className: "note-quote", textContent: quote ? "“" + quote + "…”" : "" }), field, actions);
    box.showModal();
    field.focus();
  }

  /* ---------------- small messages ---------------- */
  const strip = make("div", { id: "rj-snack" });
  strip.setAttribute("role", "status");
  reader.append(strip);
  let timer = null;
  const hideSnack = () => { clearTimeout(timer); strip.classList.remove("on"); };
  function snack(text, action, run) {
    strip.replaceChildren(make("span", { textContent: text }));
    if (action) { const b = make("button", { type: "button", textContent: action }); b.addEventListener("click", () => { hideSnack(); run(); }); strip.append(b); }
    strip.classList.add("on");
    clearTimeout(timer); timer = setTimeout(hideSnack, action ? 6000 : 2500);
  }
  const back = make("button", { id: "rj-back", type: "button", textContent: "↩ Back to where you were" });
  reader.append(back);
  back.addEventListener("click", () => {
    const home = readerState.visit && readerState.visit.home;
    readerState.visit = null; back.classList.remove("on");
    if (home) RJBook.goTo(home);
  });

  async function openMark(m) {
    closePopups();
    const home = (readerState.visit && readerState.visit.home) || readerState.book.place;
    await RJBook.goTo(RJBook.findMark(m), { visitFrom: home }); /* your own place stays as it was */
  }

  /* ---------------- Contents | Bookmarks ---------------- */
  function fillDrawer(tab) {
    const pick = (name, label) => {
      const b = make("button", { type: "button", textContent: label });
      b.setAttribute("role", "tab"); b.setAttribute("aria-selected", tab === name);
      b.addEventListener("click", () => fillDrawer(name));
      return b;
    };
    const tabs = make("div", { className: "toc-tabs" }, pick("contents", "Contents"), pick("bookmarks", "Bookmarks" + (marks().length ? " (" + marks().length + ")" : "")));
    tabs.setAttribute("role", "tablist");
    const list = make("div", { id: "toc-list" });
    drawer.replaceChildren(tabs, list);
    if (tab === "contents") {
      const rows = RJBook.rows(), now = rows.length ? RJBook.rowAt(RJBook.here()) : null;
      if (!rows.length) list.append(make("p", { className: "toc-empty", textContent: "This book runs as one piece, without chapters. The reading bar still shows how much you have read." }));
      rows.forEach(r => {
        const b = make("button", { type: "button", className: "toc-row", textContent: r.title });
        b.style.paddingLeft = 14 + Math.min(r.depth, 4) * 16 + "px";
        if (r === now) b.setAttribute("aria-current", "true");
        b.addEventListener("click", () => {
          list.querySelectorAll("[aria-current]").forEach(x => x.removeAttribute("aria-current"));
          b.setAttribute("aria-current", "true");
          drawer.classList.remove("open");
          RJBook.openRow(r);
        });
        list.append(b);
      });
      const current = list.querySelector("[aria-current]");
      if (current) drawer.scrollTop = current.offsetTop - drawer.clientHeight / 2;
    } else {
      if (!marks().length) list.append(make("p", { className: "toc-empty", textContent: "No bookmarks yet. Use ⋮ while reading to add one." }));
      [...marks()].sort(RJBook.cmp).forEach(m => {
        const open = make("button", { type: "button", className: "mark-open" },
          make("b", { textContent: m.label || "Bookmark" }), make("span", { className: "mark-text", textContent: m.text ? "“" + m.text + "…”" : "" }));
        if (m.note) open.append(make("span", { className: "mark-note", textContent: m.note }));
        open.append(make("small", { textContent: new Date(m.at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) }));
        open.addEventListener("click", () => openMark(m));
        const edit = make("button", { type: "button", className: "mark-edit", textContent: "✎" });
        edit.setAttribute("aria-label", "Edit note or remove bookmark");
        edit.addEventListener("click", () => editNote(m));
        list.append(make("div", { className: "mark-row" }, open, edit));
      });
      drawer.scrollTop = 0;
    }
  }

  document.head.append(make("style", { textContent: `
html.rj-native #reader-bar{position:absolute;top:0;left:0;right:0;z-index:84;padding:calc(var(--cut,var(--safe-t)) + 6px) 8px 6px;transition:transform .22s ease,visibility .22s}
html.rj-native #reader-foot{position:absolute;bottom:0;left:0;right:0;z-index:84;padding-bottom:calc(6px + var(--base,var(--safe-b)));transition:transform .22s ease,visibility .22s}
html.rj-native #reader.bars-off #reader-bar{transform:translateY(-102%);visibility:hidden}
html.rj-native #reader.bars-off #reader-foot{transform:translateY(102%);visibility:hidden}
/* the page itself never changes size; only a thin strip at the top stays clear of the camera */
html.rj-native #reader-body{position:absolute;top:var(--cut,0px);left:0;right:0;bottom:0;width:auto;
  padding:calc(var(--bar-h,90px) - var(--cut,0px) + 22px) 22px calc(var(--foot-h,80px) + 40px)!important;overflow-anchor:none}
html.rj-native #reader-pos{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;line-height:1.35}
#reader-pos .pos-name{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink);font-size:13.5px}
#reader-foot .hbtn:disabled{opacity:.35}
html #reader .rj-next{display:block;margin:44px auto 0;min-height:48px;max-width:100%;font-family:Inter,"Segoe UI",sans-serif;font-size:15px;line-height:1.35;padding:10px 20px;background:var(--panel2);color:var(--ink)}
/* desktop: one bar across the top */
html:not(.rj-native) #reader-pos{display:flex;align-items:baseline;gap:12px;min-width:0;max-width:32vw;font-size:13px;color:var(--muted);white-space:nowrap}
html:not(.rj-native) #rj-ribbon{right:26px}
html:not(.rj-native) #rj-menu button:hover{background:var(--inset)}
html:not(.rj-native) #rj-note{width:min(480px,92vw);padding:24px;color:var(--ink);background:var(--pop)}
html:not(.rj-native) #reader #toc-drawer{width:360px;padding:0 12px 24px;background:var(--pop)}
html:not(.rj-native) #toc-drawer .toc-tabs{padding-top:16px}
#reader-more{min-width:44px;font-size:20px;line-height:1;justify-content:center}
#rj-menu{display:none;position:absolute;top:calc(var(--bar-h,90px) + 6px);right:10px;z-index:91;min-width:210px;padding:6px;border-radius:16px;
  background:var(--pop);color:var(--ink);border:1px solid var(--line);box-shadow:0 14px 38px rgba(0,0,0,.2)}
#rj-menu.open{display:block}
#rj-menu button{display:block;width:100%;min-height:48px;padding:0 14px;text-align:left;border:0;border-radius:11px;background:none;color:var(--ink);font:inherit;font-size:15px}
#rj-menu button:active{background:var(--inset)}
#rj-ribbon{position:absolute;right:6px;top:var(--bar-h,90px);width:13px;height:0;z-index:83;background:var(--accent);clip-path:polygon(0 0,100% 0,100% 100%,50% 76%,0 100%);transition:height .2s,top .22s;pointer-events:none}
#rj-ribbon.on{height:25px}
#reader.bars-off #rj-ribbon{top:var(--cut,0px)}
#rj-snack,#rj-back{position:absolute;left:50%;z-index:86;bottom:calc(var(--foot-h,80px) + 14px);transform:translate(-50%,12px);opacity:0;visibility:hidden;transition:opacity .2s,transform .2s,visibility .2s;
  display:flex;align-items:center;gap:14px;white-space:nowrap;min-height:46px;padding:0 18px;border:0;border-radius:999px;background:var(--ink);color:var(--bg);font-family:Inter,"Segoe UI",sans-serif;font-size:14.5px}
#rj-snack{z-index:87}
#rj-snack.on,#rj-back.on{opacity:1;visibility:visible;transform:translate(-50%,0)}
#reader.bars-off #rj-snack,#reader.bars-off #rj-back{bottom:calc(var(--base,0px) + 22px)}
#rj-snack button{min-height:46px;padding:0 4px;border:0;background:none;color:inherit;font:inherit;font-weight:700;text-decoration:underline;text-underline-offset:3px}
html.rj-native #rj-note{margin:calc(var(--cut,0px) + 56px) auto auto;padding:20px;color:var(--ink);border-radius:20px}
#rj-note .serif{font-size:20px}
#rj-note .note-quote{margin:8px 0 12px;color:var(--muted);font:italic 14px/1.5 Georgia,serif}
#rj-note textarea{width:100%;box-sizing:border-box;padding:12px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:16px/1.5 Inter,"Segoe UI",sans-serif;resize:vertical}
#rj-note .note-acts{display:flex;gap:10px;justify-content:flex-end;margin-top:14px}
#rj-note .note-acts button{min-height:44px}
#rj-note .note-acts .plain{background:var(--inset);border-color:var(--line)}
html.rj-native #reader #toc-drawer{padding:0 12px calc(24px + var(--base,var(--safe-b)));background:var(--pop);border-color:var(--line)}
#toc-drawer .toc-tabs{position:sticky;top:0;z-index:2;display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:0 -12px 8px;padding:calc(var(--cut,var(--safe-t)) + 12px) 12px 10px;background:var(--pop);border-bottom:1px solid var(--line)}
#toc-drawer .toc-tabs button{text-align:center;color:var(--muted);min-height:44px}
#toc-drawer .toc-tabs button[aria-selected="true"]{background:var(--inset);color:var(--ink);font-weight:600}
#toc-drawer .toc-row{min-height:46px;font-size:15px;line-height:1.35}
/* the chapter being read, in the page's own colours */
#toc-drawer .toc-row[aria-current]{background:color-mix(in srgb,var(--accent) 15%,var(--pop));box-shadow:inset 3px 0 0 var(--accent);color:var(--ink);font-weight:650}
#toc-drawer .toc-empty{padding:14px;color:var(--muted);font-size:14.5px;line-height:1.55}
.mark-row{display:flex;align-items:flex-start;border-bottom:1px solid var(--line)}
#toc-drawer .mark-open{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px;padding:14px 4px 14px 8px;font-size:15px}
.mark-open .mark-text{font:italic 14px/1.5 Georgia,serif;color:var(--muted)}
.mark-open .mark-note{line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere;padding-left:10px;border-left:2px solid var(--accent)}
.mark-open small{font-size:12px;color:var(--muted)}
#toc-drawer .mark-edit{flex:none;width:44px;min-height:48px;padding:0;text-align:center;font-size:17px;color:var(--muted)}
@media (prefers-reduced-motion:reduce){#reader-bar,#reader-foot,#rj-ribbon,#rj-snack,#rj-back{transition:none!important}}
` }));

  window.RJPages = { toggleBars: () => setBars(reader.classList.contains("bars-off")), closePopups };
})();
