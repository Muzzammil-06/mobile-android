/* Android/iOS reader + free classics. Runs only inside the native app and loads
   after the main script, replacing the desktop-only storage and download parts. */
(function () {
  const C = window.Capacitor;
  if (!C || !C.isNativePlatform || !C.isNativePlatform()) return;
  const { Filesystem, FileTransfer, App } = C.Plugins;
  const DIR = "DATA"; /* app-private: no permission needed, removed on uninstall */
  /* Project Gutenberg's own mirror. The main site is for human visitors only. */
  const MIRROR = "https://gutenberg.pglaf.org/cache/epub/";
  const $ = id => document.getElementById(id);
  document.documentElement.classList.add("rj-native");

  /* ---------------- book files ---------------- */
  const path = key => "books/" + String(key).replace(/[^\w-]/g, "_") + ".epub";
  const mkdir = () => Filesystem.mkdir({ path: "books", directory: DIR, recursive: true }).catch(() => {});
  const remove = p => Filesystem.deleteFile({ path: p, directory: DIR }).catch(() => {});
  async function promote(from, to) {
    await remove(to);
    await Filesystem.rename({ from, to, directory: DIR, toDirectory: DIR });
  }
  idbPut = async function (key, buf) {
    await mkdir();
    const tmp = path(key) + ".part", CH = 512 * 1024;
    await Filesystem.writeFile({ path: tmp, directory: DIR, data: bufToB64(buf.slice(0, CH)) });
    for (let i = CH; i < buf.byteLength; i += CH)
      await Filesystem.appendFile({ path: tmp, directory: DIR, data: bufToB64(buf.slice(i, i + CH)) });
    await promote(tmp, path(key));
  };
  idbGet = async function (key) {
    try { return b64ToBuf((await Filesystem.readFile({ path: path(key), directory: DIR })).data); }
    catch (e) { return null; }
  };
  idbDelete = async function (key) { await remove(path(key)); };
  $("book-epub-file").setAttribute("accept", ".epub,application/epub+zip");

  /* ---------------- free classics ---------------- */
  const coverUrl = id => MIRROR + id + "/pg" + id + ".cover.medium.jpg";
  catalogCard = function (b) {
    const id = Number(b.id), have = state.books.some(x => x.gutenbergId === id && x.hasFile);
    return `<div class="cat-card"><img src="${coverUrl(id)}" alt="" loading="lazy" onerror="this.style.display='none'">
      <b>${esc(b.title)}</b><span class="sub">${esc(b.author)}</span>
      <button class="save" data-cat-add="${id}" data-cat-title="${esc(b.title)}" data-cat-author="${esc(b.author)}"
        data-cat-summary="${esc(b.summary || "")}">${have ? "Read" : "Download"}</button></div>`;
  };
  let downloading = false;
  addCatalogBook = async function (btn) {
    const id = Number(btn.dataset.catAdd);
    let book = state.books.find(x => x.gutenbergId === id);
    const done = () => {
      $("catalog-dialog").close();
      document.body.classList.remove("drawer-open");
      state.activeBookId = book.id; save(); render(); openReader(book);
    };
    if (book && book.hasFile) return done();
    if (downloading) return toast("One book is already downloading");
    downloading = true;
    const key = book ? book.id : uid("book"), tmp = path(key) + ".part", status = $("catalog-status");
    let listener = null;
    btn.disabled = true; btn.textContent = "Downloading…"; status.textContent = "";
    try {
      await mkdir();
      const { uri } = await Filesystem.getUri({ path: tmp, directory: DIR });
      const url = MIRROR + id + "/pg" + id + ".epub";
      listener = await FileTransfer.addListener("progress", p => {
        if (p.url !== url) return;
        btn.textContent = p.lengthComputable
          ? Math.min(100, Math.round(p.bytes / p.contentLength * 100)) + "%"
          : Math.round(p.bytes / 1024) + " KB";
      });
      await FileTransfer.downloadFile({ url, path: uri, progress: true, connectTimeout: 20000, readTimeout: 30000 });
      /* never keep an error page or a half file */
      const data = (await Filesystem.readFile({ path: tmp, directory: DIR })).data;
      await parseEpub(b64ToBuf(data));
      await promote(tmp, path(key));
      if (!book) {
        book = { id: key, title: btn.dataset.catTitle, author: btn.dataset.catAuthor, genre: "Classic",
          color: "#C15C3D", theme: "auto", accent: "", sectionColors: {}, cover: coverUrl(id),
          summary: btn.dataset.catSummary || "", totalPages: null, currentPage: null,
          createdAt: Date.now(), readChapter: 0, gutenbergId: id };
        state.books.push(book);
      }
      book.hasFile = true;
      done();
      toast('"' + book.title + '" is ready to read offline');
    } catch (e) {
      console.warn("classic download failed", e && (e.message || e.code));
      await remove(tmp);
      btn.textContent = "Try again";
      status.textContent = "That download didn't finish. Check your connection and try again.";
    } finally {
      btn.disabled = false; downloading = false;
      if (listener) listener.remove();
    }
  };
  const note = document.querySelector("#catalog-dialog .sub");
  note.textContent = "Public-domain books (US) from a Project Gutenberg mirror. Downloading tells the mirror which book you chose; searching may send your words to gutendex.com.";

  /* ---------------- opening books ---------------- */
  const readBtn = document.createElement("button");
  readBtn.className = "plain"; readBtn.id = "mob-read-btn"; readBtn.textContent = "Read";
  $("edit-book-btn").before(readBtn);
  readBtn.addEventListener("click", () => { const b = activeBook(); if (b) openReader(b); });
  const syncReadBtn = () => { const b = activeBook(); readBtn.hidden = !(b && b.hasFile); };
  const baseRender = render;
  render = function () { baseRender(); syncReadBtn(); };
  syncReadBtn();

  const baseOpen = openReader;
  openReader = async function (book, target) {
    await baseOpen(book, target);
    if (!$("reader").classList.contains("open")) { document.body.classList.remove("reader-open"); render(); return; }
    if (!localStorage.getItem("rjHoldHint")) {
      localStorage.setItem("rjHoldHint", "1");
      toast("Press and hold a word to look it up");
    }
  };

  /* remove a downloaded file but keep the book and its words */
  const removeBtn = document.createElement("button");
  removeBtn.type = "button"; removeBtn.className = "plain"; removeBtn.textContent = "Remove file";
  $("book-epub-btn").after(removeBtn);
  new MutationObserver(() => {
    const b = state.books.find(x => x.id === editingBookId);
    removeBtn.hidden = !(b && b.hasFile);
  }).observe($("book-dialog"), { attributes: true, attributeFilter: ["open"] });
  removeBtn.addEventListener("click", async () => {
    const b = state.books.find(x => x.id === editingBookId);
    if (!b || !confirm("Remove the book file from this phone? Your words stay.")) return;
    await idbDelete(b.id);
    b.hasFile = false; save(); render();
    removeBtn.hidden = true; $("book-epub-status").textContent = "File removed";
  });

  /* ---------------- phone reader layout ---------------- */
  readerMode = () => "card"; /* a side panel does not fit a phone */
  const reader = $("reader"), body = $("reader-body");
  const foot = document.createElement("div"); foot.id = "reader-foot";
  foot.append($("reader-progress"), $("reader-prev"), $("reader-pos"), $("reader-next"));
  body.after(foot);
  $("reader-close").innerHTML = "&#8592;";
  $("reader-close").setAttribute("aria-label", "Back to journal");
  $("reader-bar").querySelectorAll("button").forEach(b => { if (b.textContent.includes("Contents")) b.textContent = "☰"; });

  const css = document.createElement("style");
  css.textContent = `
html.rj-mobile.rj-native #catalog-btn{display:block!important;margin-top:10px}
html.rj-native [hidden]{display:none!important}
html.rj-native #reader-bar{padding:calc(var(--safe-t) + 6px) 8px 6px;min-height:0;gap:6px}
html.rj-native #reader-title{font-size:16px;min-width:0}
html.rj-native #reader-mode,html.rj-native #aa-w{display:none}
html.rj-native #reader-body{padding:22px 22px 40px!important;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;overflow-wrap:break-word}
html.rj-native #reader-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;position:relative;padding:6px 10px calc(6px + var(--safe-b));border-top:1px solid var(--line);background:var(--panel)}
html.rj-native #reader-foot .hbtn{min-height:44px}
html.rj-native #reader-pos{font-size:12.5px;color:var(--muted)}
html.rj-native #reader-progress{top:-1px;bottom:auto}
html.rj-native #reader-def.card{bottom:calc(10px + var(--safe-b));width:calc(100vw - 20px);max-height:62%;overflow:auto;padding:18px}
html.rj-native #aa-pop{top:calc(var(--safe-t) + 58px);right:10px;max-width:calc(100vw - 20px)}
html.rj-native #toc-drawer{padding-top:calc(var(--safe-t) + 14px)}
html.rj-native #toc-drawer button{min-height:44px}`;
  document.head.appendChild(css);
  const width = $("aa-w");
  if (width) { width.hidden = true; if (width.previousElementSibling) width.previousElementSibling.style.display = "none"; }

  /* ---------------- press and hold to look up ---------------- */
  let timer = null, start = null, held = false;
  const cancel = () => { clearTimeout(timer); timer = null; };
  body.addEventListener("pointerdown", e => {
    cancel(); held = false; start = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => { held = lookUpAt(start.x, start.y); }, 450);
  });
  body.addEventListener("pointermove", e => {
    if (timer && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancel();
  });
  ["pointerup", "pointercancel", "scroll"].forEach(t => body.addEventListener(t, cancel, { passive: true }));
  body.addEventListener("contextmenu", e => e.preventDefault());
  /* capture on the parent so the desktop tap-to-define handler never fires */
  reader.addEventListener("click", e => {
    if (!body.contains(e.target)) return;
    e.stopPropagation(); e.preventDefault();
    const next = e.target.closest(".rj-next");
    /* the first tap only puts away whatever is open; otherwise a tap hides or shows the bars */
    const busy = window.RJPages.closePopups(held);
    if (next) showChapter(readerState.chapter + 1);
    else if (!held && !busy) window.RJPages.toggleBars();
    held = false;
  }, true);

  function lookUpAt(x, y) {
    const at = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y);
    if (!at || at.startContainer.nodeType !== 3 || !body.contains(at.startContainer)) return false;
    const node = at.startContainer, text = node.textContent, letter = /[\p{L}\p{M}'’-]/u;
    let a = at.startOffset, b = a;
    while (a > 0 && letter.test(text[a - 1])) a--;
    while (b < text.length && letter.test(text[b])) b++;
    const word = text.slice(a, b).replace(/’/g, "'").replace(/^['-]+|['-]+$/g, "").toLowerCase();
    if (word.length < 2 || word.length > 60) return false;
    const range = document.createRange(); range.setStart(node, a); range.setEnd(node, b);
    const box = range.getBoundingClientRect(); /* ignore presses in blank space */
    if (x < box.left - 12 || x > box.right + 12 || y < box.top - 12 || y > box.bottom + 12) return false;
    const spot = RJBook.spotAt(node, a);
    if (!spot) return false;
    readerState.sentence = spot.sentence; readerState.sourceRange = range; readerState.sourcePlace = spot.place;
    if (navigator.vibrate) navigator.vibrate(12);
    showReaderDef(word, spot.sentence);
    return true;
  }

  /* ---------------- Android Back button ---------------- */
  if (App) App.addListener("backButton", () => {
    const dialogs = document.querySelectorAll("dialog[open]");
    if (dialogs.length) { dialogs[dialogs.length - 1].close(); applyBookTheme(activeBook()); render(); return; }
    if (reader.classList.contains("open")) {
      if (!window.RJPages.closePopups()) $("reader-close").click();
      return;
    }
    if (window.RJ.closeLexicon && window.RJ.closeLexicon()) return;
    if (document.body.classList.contains("drawer-open")) { document.body.classList.remove("drawer-open"); return; }
    App.exitApp();
  });

  /* redraw only if the journal is already loaded; otherwise the app's own first draw
     will use the new code, and drawing now would flash an empty library */
  if (hydrated) render();
})();
