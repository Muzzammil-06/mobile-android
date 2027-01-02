/* Saved words, on the phone and on the desktop: the sentence on each card, going back to its place
   in the book, and reviewing a word in its own line. Loads after mobile-chapters.js. */
(function () {
  const $ = id => document.getElementById(id);
  document.documentElement.classList.add("rj-plus");

  /* ---------------- word cards: short sentence + go to passage ---------------- */
  const canGo = w => Number.isInteger(w.chapterIndex) && (Number.isInteger(w.charOffset) || !!w.contextSentence);
  /* cards measure as empty while off screen, so wait until each sentence has a size */
  const sizer = new ResizeObserver(list => list.forEach(({ target: q }) => {
    const more = q.nextElementSibling;
    if (q.clientHeight && !q.classList.contains("open")) more.hidden = q.scrollHeight <= q.clientHeight + 1;
  }));
  const baseWords = renderWords;
  renderWords = function (words) {
    baseWords(words);
    sizer.disconnect();
    $("words").querySelectorAll(".word-card").forEach(card => {
      const w = state.words.find(x => x.id === card.querySelector("[data-edit]").dataset.edit);
      if (!w) return;
      const box = card.querySelector(".context");
      if (box) {
        const pg = [...box.querySelectorAll(".pg")];
        box.innerHTML = `<span class="context-label">FROM YOUR READING</span>
          <div class="q">&ldquo;${esc(cleanQuote(w.contextSentence))}&rdquo;</div>
          <button type="button" class="q-more" hidden>Show more</button>`;
        if (pg[0]) pg[0].textContent = pg[0].textContent.replace(/^·\s*/, ""); /* it has its own line now */
        pg.forEach(p => box.append(p, " "));
        const q = box.querySelector(".q"), more = box.querySelector(".q-more");
        more.addEventListener("click", () => { more.textContent = q.classList.toggle("open") ? "Show less" : "Show more"; });
        sizer.observe(q);
      }
      if (canGo(w)) {
        const go = document.createElement("button");
        go.type = "button"; go.className = "plain go-passage"; go.textContent = "Go to passage";
        go.addEventListener("click", () => goToPassage(w));
        card.querySelector(".w-foot").before(go);
      }
    });
  };

  /* a visit to a passage does not move the reader's own place */
  let jumping = false;
  async function goToPassage(w) {
    const book = state.books.find(b => b.id === w.bookId);
    if (!book || !book.hasFile) return toast("Download or add this book's file again to open the passage");
    if (jumping) return;
    jumping = true;
    try { await openReader(book, { word: w }); } finally { jumping = false; }
  }

  /* ---------------- review: In the Line ---------------- */
  /* The word's own sentence with a gap, or whole for simply rereading.
     Words with no usable sentence keep the ordinary flip card. */
  /* kept in the journal: the desktop app starts with empty browser storage every time */
  const reviewMode = () => (state.reviewMode || localStorage.getItem("rjReviewMode")) === "reread" ? "reread" : "recall";
  /* split the sentence around the word (and simple endings); null if it isn't there */
  function splitLine(w) {
    const line = cleanQuote(w.contextSentence || "");
    const stem = String(w.word).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/['’]/g, "['’]");
    const re = new RegExp("(?<![\\p{L}\\p{N}])(" + stem + "(?:['’]s|es|s|ed|d|ing)?)(?![\\p{L}\\p{N}])", "giu");
    const parts = line.split(re); /* odd positions are the word */
    return parts.length > 1 ? parts : null;
  }
  /* The app closes a dialog on a tap outside its box. Review cards differ in height, so the box
     can shrink away from the finger before that check runs: keep inside taps from reaching it. */
  $("review-body").addEventListener("click", e => e.stopPropagation());
  const baseReview = renderReview;
  renderReview = function () {
    baseReview();
    const flip = $("flip"), w = flip && review.queue[review.index], parts = w && splitLine(w);
    if (!parts) return;
    const reread = reviewMode() === "reread";
    let shown = reread;
    const tabs = document.createElement("div");
    tabs.className = "line-modes";
    tabs.innerHTML = `<button type="button" data-mode="recall">Recall the word</button>
      <button type="button" data-mode="reread">Just reread</button>`;
    tabs.querySelectorAll("button").forEach(b => {
      b.setAttribute("aria-pressed", String(b.dataset.mode === reviewMode()));
      b.addEventListener("click", () => { state.reviewMode = b.dataset.mode; save(); renderReview(); });
    });
    const card = document.createElement("div");
    card.className = "line-card";
    const draw = () => {
      const sentence = parts.map((t, i) => i % 2 === 0 ? esc(t)
        : shown ? `<mark>${esc(t)}</mark>` : `<span class="gap" aria-label="missing word"></span>`).join("");
      card.innerHTML = `<p class="line">&ldquo;${sentence}&rdquo;</p>
        <div class="line-src">${esc(w.chapterLabel || "")}${w.page ? " · p. " + esc(w.page) : ""}</div>` +
        (!shown ? `<button type="button" class="plain line-reveal">Show the word</button>` : `
        <div class="line-answer">
          <div class="line-word"><b class="serif">${esc(w.word)}</b> <span class="phon">${esc(w.phonetic || "")}</span>
            <button type="button" class="speak" title="Hear it">&#128266;</button></div>
          ${w.partOfSpeech ? `<span class="badge">${esc(w.partOfSpeech)}</span>` : ""}
          <div class="definition">${esc(w.definition)}</div>
          ${w.note ? `<div class="note">${esc(w.note)}</div>` : ""}
          ${canGo(w) ? `<button type="button" class="plain line-go">Go to passage</button>` : ""}
        </div>`);
      const on = (sel, fn) => { const el = card.querySelector(sel); if (el) el.addEventListener("click", fn); };
      on(".speak", () => pronounce(w.word, w.audioUrl));
      on(".line-go", () => { $("review-dialog").close(); render(); goToPassage(w); });
    };
    /* tapping anywhere on the card reveals the word */
    const reveal = () => { if (!shown) { shown = true; draw(); } };
    card.addEventListener("click", e => { if (!e.target.closest(".speak")) reveal(); });
    card.reveal = reveal;
    draw();
    flip.replaceWith(tabs, card);
    if (reread) { /* move on without grading: nothing about the word's progress changes */
      const next = document.createElement("button");
      next.type = "button"; next.className = "plain line-next"; next.textContent = "Next, without marking";
      next.addEventListener("click", () => {
        const word = state.words.find(x => x.id === w.id);
        if (word && word.dueAt <= endOfToday()) { word.dueAt = Date.now() + DAY; save(); } /* not due again today */
        review.index++; renderReview();
      });
      $("review-body").append(next);
    }
  };

  /* Space shows the word, as it turns the ordinary card */
  document.addEventListener("keydown", e => {
    const card = e.code === "Space" && $("review-dialog").open && document.querySelector(".line-card");
    if (card && !e.target.closest("button")) { e.preventDefault(); card.reveal(); }
  });

  window.RJ = { goToPassage, canGo, splitLine }; /* used by mobile-lexicon.js */

  document.head.appendChild(Object.assign(document.createElement("style"), { textContent: `
html.rj-plus :is(.q-more,#mob-lex-btn,#plate-dialog label)[hidden]{display:none!important}
html.rj-plus .context .q{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
html.rj-plus .context .q.open{display:block}
html.rj-plus .q-more{display:block;background:none;border:0;padding:6px 0;min-height:32px;font:inherit;font-style:normal;color:var(--accent)}
html.rj-plus .go-passage{align-self:flex-start;min-height:40px}
::highlight(rj-passage){background-color:rgba(230,170,60,.45)}
html.rj-plus #review-body{max-height:calc(100dvh - 48px - var(--safe-t));overflow-y:auto;padding:20px 16px}
html.rj-plus .line-modes{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:-6px 0 12px}
html.rj-plus .line-modes button{min-height:40px;border-radius:12px;border:1px solid var(--line);background:none;color:var(--muted);font:inherit;font-size:13.5px}
html.rj-plus .line-modes button[aria-pressed="true"]{border-color:var(--accent);color:var(--ink);font-weight:600}
html.rj-plus .line-card{background:var(--panel2);border:1px solid var(--line);border-radius:18px;padding:22px 18px;min-height:220px;text-align:center}
html.rj-plus .line-card .line{font-family:Georgia,serif;font-size:20px;line-height:1.7;margin:0 0 8px}
html.rj-plus .line-card mark{background:color-mix(in srgb,var(--accent) 22%,transparent);color:inherit;border-radius:4px;padding:0 3px}
html.rj-plus .line-card .gap{display:inline-block;width:5.5em;border-bottom:2px solid var(--accent);vertical-align:baseline}
html.rj-plus .line-src{font-size:12px;color:var(--muted);margin-bottom:14px}
html.rj-plus .line-answer{display:flex;flex-direction:column;align-items:center;gap:8px;border-top:1px solid var(--line);padding-top:14px}
html.rj-plus .line-word{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:center}
html.rj-plus .line-word b{font-size:30px}
html.rj-plus .line-reveal,html.rj-plus .line-go{min-height:44px}
html.rj-plus .line-next{display:block;width:100%;min-height:44px;margin-top:10px}` }));

  if (hydrated) render();
})();
