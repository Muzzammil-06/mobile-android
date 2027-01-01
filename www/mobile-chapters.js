/* Chapters for the reader.
   An EPUB is a bundle of files that often don't match its chapters. This reads the book's own
   contents list and shows one whole chapter at a time, joined across files when needed.

   A place in a book is {f, o}: the file's number and how many characters into that file's text.
   Saved words already use the same pair (chapterIndex, charOffset). Places don't depend on
   text size, font or screen, so reading position, words and bookmarks all survive those changes. */
(function () {
  const $ = id => document.getElementById(id);
  const reader = $("reader"), body = $("reader-body"), bar = $("reader-bar");
  const HEADS = "h1,h2,h3,h4";
  const cmp = (a, b) => a.f - b.f || a.o - b.o;
  const isOpen = () => reader.classList.contains("open") && !!readerState;
  const M = () => readerState.epub.map;

  /* ---------------- titles ---------------- */
  const ROMAN = /^(?=[IVXLCDM])M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;
  const SMALL = new Set(["a", "an", "and", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to", "with"]);
  const CAPTIONED = /[.!?…:”"’')\]]\s*(chapter\s*(?:[ivxlcdm]+|\d+)\b.*)$/i; /* "He rode a black horse. CHAPTER III." */
  function tidyTitle(raw) {
    let t = raw.replace(/\s+/g, " ").trim();
    const m = CAPTIONED.exec(t);
    if (m) t = m[1];
    t = t.replace(/^(chapter)([ivxlcdm]+|\d+)\b/i, "$1 $2");
    if (/[A-Z]{2}/.test(t) && t === t.toUpperCase())
      t = t.split(/([ —–-])/).map((w, i, all) => {
        if (i % 2) return w;
        if (ROMAN.test(w.replace(/[^A-Z]/g, ""))) return w;
        const low = w.toLowerCase();
        return i && !/[.:;]$/.test(all[i - 2]) && !/[—–]/.test(all[i - 1]) && SMALL.has(low) ? low : low.replace(/\p{L}/u, c => c.toUpperCase());
      }).join("");
    t = t.replace(/^(CHAPTER|BOOK|PART|VOLUME|LETTER)\b/, w => w[0] + w.slice(1).toLowerCase()).replace(/([^.])\.$/, "$1");
    return { title: t || "Untitled", captioned: !!m };
  }

  /* ---------------- reading the book's contents list ---------------- */
  const plainText = html => new DOMParser().parseFromString(html, "text/html").body.textContent.replace(/\s+/g, " ").trim();
  const dirOf = p => p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "";

  async function rowsFromToc(epub, files) {
    const fileNo = new Map();
    epub.spine.forEach((p, i) => { const k = p.toLowerCase(); if (!fileNo.has(k)) fileNo.set(k, i); });
    const add = (rows, label, href, depth, base) => {
      if (!href || !label.trim()) return;
      const f = fileNo.get(resolvePath(base, href).toLowerCase());
      if (f === undefined) return;
      let id = href.includes("#") ? href.slice(href.indexOf("#") + 1) : "";
      try { id = decodeURIComponent(id); } catch (e) {}
      const pos = id && files[f].ids.has(id) ? files[f].ids.get(id) : 0;
      rows.push({ ...tidyTitle(label), depth, f, id: pos ? id : "", pos });
    };
    const found = [];
    if (epub.nav) {
      const html = await entryText(epub.entries, epub.nav), rows = [];
      if (html) {
        const doc = new DOMParser().parseFromString(html, "text/html"), navs = [...doc.querySelectorAll("nav")];
        const nav = navs.find(n => /\btoc\b/.test(n.getAttribute("epub:type") || "") || n.getAttribute("role") === "doc-toc") || navs[0];
        const walk = (list, depth) => [...list.children].forEach(li => {
          const a = [...li.children].find(c => c.matches("a[href]")) || li.querySelector(":scope > :not(ol,ul) a[href]");
          if (a) add(rows, a.textContent, a.getAttribute("href"), depth, dirOf(epub.nav));
          [...li.children].filter(c => c.matches("ol,ul")).forEach(c => walk(c, depth + 1));
        });
        const top = nav && nav.querySelector("ol,ul");
        if (top) walk(top, 0);
      }
      found.push(rows);
    }
    if (epub.ncx) {
      const xml = await entryText(epub.entries, epub.ncx), rows = [];
      if (xml) {
        const doc = new DOMParser().parseFromString(xml.replace(/&(?!(?:amp|lt|gt|quot|apos|#\w+);)\w*;?/g, " "), "application/xml");
        const kids = (n, name) => [...n.children].filter(c => c.localName === name);
        const walk = (n, depth) => kids(n, "navPoint").forEach(p => {
          const label = kids(p, "navLabel")[0], src = kids(p, "content")[0];
          if (label && src) add(rows, label.textContent, src.getAttribute("src"), depth, dirOf(epub.ncx));
          walk(p, depth + 1);
        });
        const map = doc.getElementsByTagNameNS("*", "navMap")[0];
        if (map) walk(map, 0);
      }
      found.push(rows);
    }
    return found.sort((a, b) => b.length - a.length)[0] || [];
  }

  /* no usable list: use the headings printed in the text */
  function rowsFromHeadings(files, bookTitle) {
    const rows = [], seen = {};
    files.forEach((file, f) => {
      let n = 0;
      for (const m of file.html.matchAll(/<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi)) {
        const label = plainText(m[2]), h = n++;
        if (!label || label.length > 90) continue;
        seen[label] = (seen[label] || 0) + 1;
        rows.push({ ...tidyTitle(label), raw: label, depth: +m[1] - 1, f, h, pos: m.index });
      }
    });
    /* a book title repeated at the top of every file is not a chapter */
    const keep = rows.filter(r => seen[r.raw] < 3 || /^(chapter|[ivxlcdm\d]+\b)/i.test(r.raw));
    const least = Math.min(...keep.map(r => r.depth));
    keep.forEach(r => { r.depth -= least; });
    return keep;
  }

  /* <title/> and <a id="x"/> are fine in a book file, but a browser would leave them open */
  const VOID = "area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr|image|path|use|rect|circle|line|g|svg";
  const SELF_CLOSED = new RegExp("<(?!(?:" + VOID + ")\\b)([a-z][\\w:-]*)\\b([^<>]*)/>", "gi");

  async function prepare(epub) {
    if (epub.map) return;
    const files = [];
    for (let i = 0; i < epub.spine.length; i += 4)
      files.push(...await Promise.all(epub.spine.slice(i, i + 4).map(async p => {
        const html = (await entryText(epub.entries, p).catch(() => "") || "").replace(SELF_CLOSED, "<$1$2></$1>");
        const ids = new Map();
        for (const m of html.matchAll(/\s(?:id|name)\s*=\s*["']([^"']+)["']/g)) if (!ids.has(m[1])) ids.set(m[1], m.index);
        return { html, ids };
      })));
    let total = 0;
    files.forEach(f => { f.start = total; total += f.html.length; });
    const at = r => files[r.f].start + r.pos;
    /* how much is printed between two points; only small amounts matter, so stop early */
    const between = (a, b) => {
      if (at(b) - at(a) > 60000) return Infinity;
      let html = "";
      for (let f = a.f; f <= b.f; f++) html += files[f].html.slice(f === a.f ? a.pos : 0, f === b.f ? b.pos : undefined) + " ";
      const cut = html.replace(/^[^<]*>/, "").replace(/<[^>]*$/, "");
      return plainText(cut.replace(/<head[\s\S]*?<\/head>/gi, "")).length;
    };

    let rows = await rowsFromToc(epub, files);
    if (rows.length < 2 || total / rows.length > 150000) {
      const heads = rowsFromHeadings(files, epub.title);
      if (heads.length > Math.max(rows.length, 1)) rows = heads;
    }
    let plain = false;
    if (rows.length < 2) { /* no titles anywhere */
      const full = files.map((f, i) => ({ f: i, size: plainText(f.html).length })).filter(x => x.size > 40);
      plain = full.length < 2;
      rows = plain ? [] : full.map((x, i) => ({ title: "Section " + (i + 1), depth: 0, f: x.f, id: "", pos: 0 }));
    }
    rows.forEach((r, i) => { r.n = i; });

    /* Which level of the list is "a chapter"? Go one level deeper while the pieces are still
       very long ("Book One"), or when the next level says "Chapter". */
    let level = 0;
    const deepest = Math.max(0, ...rows.map(r => r.depth));
    while (level < deepest) {
      const next = rows.filter(r => r.depth === level + 1), now = rows.filter(r => r.depth <= level).length;
      const named = next.filter(r => /^chapter\b/i.test(r.title)).length;
      /* "I: Down the Rabbit-Hole" under the book's own title; but not "1", "2" inside Chapter One */
      const counted = next.filter(r => /^([IVXLCDM]+|\d+)\s*([.:—–-]|$)/.test(r.title)).length;
      const inside = rows.some(r => r.depth <= level && /^chapter\b/i.test(r.title));
      if (next.length && !(total / Math.max(1, now) > 45000 || named >= next.length / 2 || (!inside && counted >= next.length / 2))) break;
      level++;
    }

    const chapters = [];
    for (const r of rows.filter(r => r.depth <= level).sort((a, b) => at(a) - at(b) || a.n - b.n)) {
      const last = chapters[chapters.length - 1];
      /* "Part One" directly above "Chapter 1" opens the same page, and so does a lone title */
      if (last && (at(last) === at(r) || between(last, r) < (r.depth > last.depth ? 300 : last.title.length + 30))) { last.title = r.title; last.depth = r.depth; continue; }
      chapters.push({ title: r.title, depth: r.depth, f: r.f, id: r.id, h: r.h, pos: r.pos });
    }
    if (!chapters.length) chapters.push({ title: "", f: 0, id: "", pos: 0 });
    else if (at(chapters[0]) > 0) {
      const size = between({ f: 0, pos: 0 }, chapters[0]);
      const image = files.slice(0, chapters[0].f + 1).some((f, i) => /<(img|image)\b/i.test(i === chapters[0].f ? f.html.slice(0, chapters[0].pos) : f.html));
      if (size < 40 && !image) Object.assign(chapters[0], { f: 0, id: "", h: undefined, pos: 0 }); /* just a title line */
      else {
        const front = { title: size < 40 ? "Cover" : "Opening pages", depth: 0, f: 0, id: "", pos: 0 };
        chapters.unshift(front);
        rows.unshift({ ...front });
      }
    }
    chapters.forEach((c, i) => { c.at = files[c.f].start + c.pos; c.end = i + 1 < chapters.length ? files[chapters[i + 1].f].start + chapters[i + 1].pos : total; });
    rows.forEach((r, i) => {
      r.n = i; r.chapter = 0;
      chapters.forEach((c, k) => { if (c.at <= at(r)) r.chapter = k; });
    });
    epub.map = { files, rows, chapters, total, plain, docs: [] };
  }

  /* ---------------- one file, made safe to show ---------------- */
  function fileDoc(f) {
    const map = M();
    if (map.docs[f]) return map.docs[f];
    const doc = new DOMParser().parseFromString(map.files[f].html, "text/html");
    doc.querySelectorAll("script,style,link,source,iframe,object,embed,video,audio,meta,base,template").forEach(e => e.remove());
    const dir = dirOf(readerState.epub.spine[f]);
    for (const img of doc.querySelectorAll("img,image")) {
      let src = img.getAttribute("src") || img.getAttribute("xlink:href") || img.getAttribute("href") || "";
      const set = img.getAttribute("srcset") || "";
      if (set && !set.trimStart().startsWith("data:")) { /* the sharpest copy */
        let best = -1;
        for (const part of set.split(",")) {
          const [url, size] = part.trim().split(/\s+/);
          if (url && (parseFloat(size) || 1) > best) { best = parseFloat(size) || 1; src = url; }
        }
      }
      /* No remote images: opening a book must not contact outside sites. */
      if (!src || /^(https?:)?\/\//i.test(src)) { img.remove(); continue; }
      const out = doc.createElement("img");
      out.alt = img.getAttribute("alt") || "";
      if (src.startsWith("data:")) out.src = src; else out.dataset.src = resolvePath(dir, src);
      const svg = img.localName === "image" && img.closest("svg");
      (svg || img).replaceWith(out);
    }
    for (const el of doc.body.querySelectorAll("*")) for (const a of [...el.attributes])
      if (/^on/i.test(a.name) || a.name === "background" || (a.name === "style" && /url\s*\(/i.test(a.value))) el.removeAttribute(a.name);
    return map.docs[f] = doc;
  }

  const before = (doc, el) => { const r = doc.createRange(); r.setStart(doc.body, 0); r.setEndBefore(el); return r.toString().length; };
  const shows = n => n.nodeType === 3 ? n.data.trim() : n.nodeType === 1 && (n.textContent.trim() || n.matches("img,hr") || n.querySelector("img"));
  /* the element an entry in the list points at; null = the start of the file */
  function startEl(a) {
    if (!a.id && a.h === undefined) return null;
    const doc = fileDoc(a.f);
    let el = a.id ? doc.getElementById(a.id) || doc.getElementsByName(a.id)[0] : doc.querySelectorAll(HEADS)[a.h];
    if (!el || el === doc.body || !doc.body.contains(el)) return null;
    el = el.closest("h1,h2,h3,h4,h5,h6") || el;
    /* begin with the whole block, not halfway into it */
    for (let p = el.parentElement; p && p !== doc.body; p = el.parentElement) {
      let s = el.previousSibling;
      while (s && !shows(s)) s = s.previousSibling;
      if (s) break;
      el = p;
    }
    return el;
  }
  const startOf = a => { const el = startEl(a); return { f: a.f, o: el ? before(fileDoc(a.f), el) : 0 }; };

  /* the heading's own words, past any picture or caption printed above them */
  function headingOf(row) {
    const doc = fileDoc(row.f), at = startOf(row).o;
    const heads = [...doc.querySelectorAll(HEADS)].map(h => ({ h, o: before(doc, h) }));
    const hit = heads.find(x => x.o + x.h.textContent.length > at && x.o - at < 200);
    if (!hit) return { f: row.f, o: at };
    const text = hit.h.textContent, m = row.captioned && /chapter\s*(?:[ivxlcdm]+|\d+)\b/i.exec(text);
    return { f: row.f, o: hit.o + (m ? m.index : Math.max(0, text.search(/\S/))) };
  }

  function chapterAt(p) {
    const list = M().chapters;
    let best = 0;
    for (let i = 0; i < list.length; i++)
      if (list[i].f < p.f || (list[i].f === p.f && startOf(list[i]).o <= p.o)) best = i;
    return best;
  }
  /* the entry in the contents list a place belongs to */
  function rowAt(p) {
    const ch = chapterAt(p);
    let best = null;
    for (const r of M().rows) if (r.chapter === ch && (!best || cmp(startOf(r), startOf(best)) >= 0) && cmp(startOf(r), p) <= 0) best = r;
    return best || M().rows.find(r => r.chapter === ch) || null;
  }
  const labelAt = p => { const r = rowAt(p); return r ? r.title : ""; };

  /* ---------------- drawing a chapter ---------------- */
  let turn = 0, urls = [], drawing = false;
  async function draw(from, to) { /* to = the next chapter, or null for the end of the book */
    const mine = ++turn, box = document.createDocumentFragment();
    drawing = true;
    for (let f = from.f; f <= (to ? to.f : M().files.length - 1); f++) {
      const doc = fileDoc(f), range = doc.createRange();
      range.selectNodeContents(doc.body);
      let o = 0;
      if (f === from.f) { const el = startEl(from); if (el) { range.setStartBefore(el); o = before(doc, el); } }
      if (to && f === to.f) { const el = startEl(to); if (!el) break; range.setEndBefore(el); }
      const part = document.createElement("div");
      part.className = "rj-part"; part.dataset.f = f; part.dataset.o = o;
      part.append(range.cloneContents());
      if (!shows(part)) continue;
      /* ids in a book must not clash with the app's own */
      part.querySelectorAll("[id],[name]").forEach(e => { e.removeAttribute("id"); e.removeAttribute("name"); });
      box.append(part);
    }
    const fresh = [];
    const pictures = Promise.all([...box.querySelectorAll("img")].map(async img => {
      const path = img.dataset.src;
      if (path) {
        const ext = (path.split(".").pop() || "").toLowerCase();
        const bytes = IMG_MIME[ext] && await entryBytes(readerState.epub.entries, path).catch(() => null);
        if (!bytes) return img.remove();
        img.src = URL.createObjectURL(new Blob([bytes], { type: IMG_MIME[ext] }));
        fresh.push(img.src); img.removeAttribute("data-src");
      }
      await img.decode().catch(() => {}); /* pictures move the text, so wait for their size */
    }));
    await Promise.race([pictures, new Promise(r => setTimeout(r, 4000))]);
    if (mine !== turn || !readerState) { fresh.forEach(u => URL.revokeObjectURL(u)); return false; }
    urls.forEach(u => URL.revokeObjectURL(u)); urls = fresh;
    if (CSS.highlights) CSS.highlights.delete("rj-passage");
    body.replaceChildren(box);
    underlineSavedWords(body, readerState.book);
    drawing = false;
    return true;
  }
  async function drawChapter(i) {
    const list = M().chapters;
    i = Math.max(0, Math.min(i, list.length - 1));
    if (!await draw(list[i], list[i + 1] || null)) return false;
    readerState.chapter = i;
    if (i < list.length - 1) {
      const next = document.createElement("button");
      next.type = "button"; next.className = "plain rj-next";
      next.textContent = "Next: " + list[i + 1].title + " ›";
      body.append(next);
    }
    $("reader-title").textContent = readerState.book.title;
    $("reader-prev").disabled = i === 0;
    $("reader-next").disabled = i === list.length - 1;
    return true;
  }

  /* ---------------- places on the screen ---------------- */
  /* the line where readable text begins: under the top bar, or the screen's edge when it is hidden */
  const topY = () => body.getBoundingClientRect().top + (reader.classList.contains("bars-off") || !bar.offsetHeight ? 0 : Math.max(0, bar.offsetHeight - body.offsetTop));
  function nodesOf(part) {
    const list = [], walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
    let o = +part.dataset.o, n;
    while ((n = walker.nextNode())) { list.push({ n, f: +part.dataset.f, o }); o += n.length; }
    return list;
  }
  const allNodes = () => [...body.querySelectorAll(".rj-part")].flatMap(nodesOf);
  function rangeAt(p, length) {
    const part = body.querySelector(`.rj-part[data-f="${p.f}"]`);
    if (!part) return null;
    const list = nodesOf(part), range = document.createRange();
    let started = false;
    for (const { n, o } of list) {
      if (!started && p.o < o + n.length) { range.setStart(n, Math.max(0, p.o - o)); started = true; }
      if (started && p.o + length <= o + n.length) { range.setEnd(n, Math.max(range.startContainer === n ? range.startOffset : 0, p.o + length - o)); return range; }
    }
    return null;
  }
  const rangeBox = (n, a, b) => { const r = document.createRange(); r.setStart(n, a); r.setEnd(n, b); return r.getBoundingClientRect(); };
  /* the first printed character at a place or after it: the blank space that starts a file has no position */
  function boxFrom(p) {
    for (const { n, f, o } of allNodes()) {
      if (f < p.f || (f === p.f && o + n.length <= p.o)) continue;
      for (let i = f === p.f ? Math.max(0, p.o - o) : 0; i < n.length; i++) {
        if (/\s/.test(n.data[i])) continue;
        const b = rangeBox(n, i, i + 1);
        if (b.height) return b;
      }
    }
    return null;
  }
  /* the first character still visible below a given height */
  function placeAtY(y) {
    const list = allNodes().filter(x => x.n.data.trim());
    if (!list.length) { const p = body.querySelector(".rj-part"); return p ? { f: +p.dataset.f, o: +p.dataset.o } : { f: 0, o: 0 }; }
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = lo + hi >> 1; if (rangeBox(list[mid].n, 0, list[mid].n.length).bottom > y + 3) hi = mid; else lo = mid + 1; }
    if (lo === list.length) { const last = list[lo - 1]; return { f: last.f, o: last.o + last.n.length - 1 }; }
    const { n, f, o } = list[lo];
    const below = i => { /* collapsed spaces have no box: look at the next letter that does */
      while (i < n.length) { const b = rangeBox(n, i, i + 1); if (b.height) return b.bottom > y + 3; i++; }
      return true;
    };
    let a = 0, b = n.length - 1;
    while (a < b) { const mid = a + b >> 1; if (below(mid)) b = mid; else a = mid + 1; }
    while (a < n.length - 1 && /\s/.test(n.data[a])) a++;
    return { f, o: o + a };
  }
  /* where a pressed or clicked word sits, and its sentence. Underlines and italics split the text
     into pieces, so the sentence comes from the whole paragraph. */
  function spotAt(node, offset) {
    const part = node.nodeType === 3 && node.parentElement.closest(".rj-part");
    if (!part) return null;
    const block = node.parentElement.closest("p,li,blockquote,h1,h2,h3,h4,div");
    const upTo = from => { const r = document.createRange(); r.setStart(from, 0); r.setEnd(node, offset); return r.toString().length; };
    return { place: { f: +part.dataset.f, o: +part.dataset.o + upTo(part) },
      sentence: extractSentence(block.textContent, upTo(block) + 1).replace(/\s+/g, " ") };
  }
  function here() {
    const first = body.querySelector(".rj-part");
    if (first && body.scrollTop < 5) return { f: +first.dataset.f, o: +first.dataset.o };
    return placeAtY(topY());
  }
  function scrollTo(p, middle) {
    const first = allNodes().find(x => x.n.data.trim());
    /* at or before the first word: show the chapter from its very top, picture included */
    if (!middle && (!first || cmp(p, { f: first.f, o: first.o + first.n.data.search(/\S/) }) <= 0)) { body.scrollTop = 0; return; }
    const box = boxFrom(p);
    if (!box) { body.scrollTop = 0; return; }
    const view = body.getBoundingClientRect();
    body.scrollTop += box.top - (middle ? view.top + view.height / 3 : topY() + 6);
  }

  /* ---------------- remembering where you are ---------------- */
  const tell = () => reader.dispatchEvent(new CustomEvent("rj:place"));
  function showProgress() {
    const c = M().chapters[readerState.chapter], max = body.scrollHeight - body.clientHeight;
    const last = readerState.chapter === M().chapters.length - 1;
    const part = max > 4 ? Math.min(1, body.scrollTop / max) : last ? 1 : 0;
    const pct = Math.round((c.at + (c.end - c.at) * part) / Math.max(1, M().total) * 100);
    const pos = $("reader-pos"), name = document.createElement("span"), read = document.createElement("span");
    name.className = "pos-name"; name.textContent = M().plain ? "" : labelAt(readerState.place);
    read.textContent = pct + "% read";
    pos.replaceChildren(...(name.textContent ? [name, read] : [read]));
  }
  function settle() {
    if (!isOpen() || drawing) return;
    /* only scrolling moves your place; hiding the bars shows two more lines above it */
    const { book, visit, seen } = readerState, top = body.scrollTop;
    if (!seen || seen.top !== top || seen.chapter !== readerState.chapter) readerState.place = here();
    readerState.seen = { top, chapter: readerState.chapter };
    const p = readerState.place;
    /* looking at a bookmark or a saved word doesn't move your own place until you read on */
    if (visit && (visit.chapter !== readerState.chapter || Math.abs(body.scrollTop - visit.top) > body.clientHeight * 2)) readerState.visit = null;
    if (!readerState.visit && (!book.place || cmp(book.place, p))) {
      book.place = { f: p.f, o: p.o }; book.readChapter = p.f; book.readScrollTop = 0;
      save();
    }
    showProgress(); tell();
  }
  let timer = null;
  body.addEventListener("scroll", () => { clearTimeout(timer); timer = setTimeout(settle, 350); }, { passive: true });
  document.addEventListener("visibilitychange", () => { if (document.hidden) settle(); });

  async function goTo(p, opts = {}) {
    const i = chapterAt(p);
    if (i !== readerState.chapter || !body.querySelector(".rj-part")) { if (!await drawChapter(i)) return; }
    scrollTo(p);
    if (opts.visitFrom) visitFrom(opts.visitFrom);
    settle();
  }
  async function openRow(row) {
    readerState.visit = null;
    if (row.chapter !== readerState.chapter && !await drawChapter(row.chapter)) return;
    const range = rangeAt(headingOf(row), 1);
    body.scrollTop = range ? body.scrollTop + range.getBoundingClientRect().top - topY() - 18 : 0;
    if (body.scrollTop < 70) body.scrollTop = 0; /* nothing but a little space above it */
    settle();
  }
  async function openChapter(i) {
    i = Math.max(0, Math.min(i, M().chapters.length - 1));
    const c = M().chapters[i], rows = M().rows.filter(r => r.chapter === i);
    if (i === readerState.chapter) return;
    await openRow({ ...c, captioned: rows.some(r => r.captioned), chapter: i });
  }
  showChapter = openChapter; /* Prev, Next and the arrow keys */

  /* older versions remembered a file and a scroll distance: find the same line once */
  async function oldPlace(book) {
    const f = Math.min(Number(book.readChapter) || 0, M().files.length - 1);
    await draw({ f, id: "", pos: 0 }, f + 1 < M().files.length ? { f: f + 1, id: "", pos: 0 } : null);
    body.scrollTop = Number(book.readScrollTop) || 0;
    return here();
  }
  /* called once the reader is on screen. target: nothing, or {word} to visit that word's passage */
  async function start(target) {
    const { book } = readerState;
    readerState.chapter = -1;
    let home = book.place && Number.isInteger(book.place.f) ? { f: Math.min(book.place.f, M().files.length - 1), o: book.place.o || 0 } : null;
    if (!home && (book.readChapter || book.readScrollTop)) home = await oldPlace(book);
    const spot = target && target.word ? findWord(target.word) : null;
    if (target && target.word) {
      await drawChapter(chapterAt(spot || { f: target.word.chapterIndex, o: 0 }));
      visitFrom(home, false);
      if (!spot) { body.scrollTop = 0; toast("Opened the chapter; the exact line wasn't found"); }
      else { scrollTo(spot, true); glow(spot); }
      readerState.visit.top = body.scrollTop;
      settle();
    } else await goTo(home || { f: 0, o: 0 });
    setTimeout(nameWords, 600);
  }
  function visitFrom(home, pill = true) { readerState.visit = { home, pill, chapter: readerState.chapter, top: body.scrollTop }; }

  let fade = null;
  function glow(spot) {
    const range = rangeAt(spot, spot.length);
    if (!range || !window.Highlight || !CSS.highlights) return;
    CSS.highlights.set("rj-passage", new Highlight(range));
    clearTimeout(fade); fade = setTimeout(() => CSS.highlights.delete("rj-passage"), 4000);
  }

  /* ---------------- finding saved words and bookmarks ---------------- */
  const plain = s => s.toLowerCase().replace(/’/g, "'");
  const loose = s => s.split(/\s+/).filter(Boolean).map(p => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  /* saved position first, then the word's sentence, allowing for different spacing */
  function findWord(w) {
    if (!Number.isInteger(w.chapterIndex) || w.chapterIndex >= M().files.length) return null;
    const f = w.chapterIndex, text = fileDoc(f).body.textContent, word = plain(w.word), at = w.charOffset;
    if (Number.isInteger(at) && plain(text.slice(at, at + word.length)) === word) return { f, o: at, length: word.length };
    const sentence = loose(cleanQuote(w.contextSentence)), hit = sentence && new RegExp(sentence, "i").exec(text);
    if (!hit) return null;
    const inside = plain(hit[0]).indexOf(word);
    return inside < 0 ? { f, o: hit.index, length: hit[0].length } : { f, o: hit.index + inside, length: word.length };
  }
  const snippet = p => fileDoc(p.f).body.textContent.slice(p.o, p.o + 400).replace(/\s+/g, " ").trim().slice(0, 110);
  /* a replaced book file can shift the text: trust the words over the number */
  function findMark(m) {
    const f = Math.min(m.f, M().files.length - 1), p = { f, o: m.o };
    if (!m.text || snippet(p).slice(0, 40) === m.text.slice(0, 40)) return p;
    const hit = new RegExp(loose(m.text.slice(0, 60))).exec(fileDoc(f).body.textContent);
    return hit ? { f, o: hit.index } : p;
  }
  /* words saved before chapters existed say "Section 5": give them their chapter's name */
  function nameWords() {
    if (!isOpen() || M().plain) return;
    let changed = false;
    for (const w of state.words) {
      if (w.bookId !== readerState.book.id || !/^Section \d+$/.test(w.chapterLabel || "")) continue;
      const spot = findWord(w), label = spot && labelAt(spot);
      if (label && label !== w.chapterLabel) { w.chapterLabel = label; changed = true; }
    }
    if (changed) save();
  }

  /* text size, font and saved-word style keep the same line in view */
  let hold = null, holdTimer = null;
  function keepPlace(change) {
    if (!isOpen() || drawing) return change();
    hold = hold || here();
    change();
    scrollTo(hold);
    clearTimeout(holdTimer); holdTimer = setTimeout(() => { hold = null; }, 1200);
  }
  async function refresh() { const p = here(); if (await drawChapter(readerState.chapter)) { scrollTo(p); settle(); } }

  window.RJBook = { prepare, start, goTo, openRow, openChapter, refresh, keepPlace, settle, here, placeAtY, spotAt, topY, rowAt, labelAt,
    findMark, snippet, cmp, isOpen, rows: () => M().rows, plain: () => M().plain,
    close: () => { clearTimeout(timer); settle(); turn++; drawing = false; } };
})();
