/* Today's words: one short review a day across every book, and the daily reminder for it.
   Shared by the phone and the desktop. Loads after mobile-words.js, whose review cards it uses.
   Which answers count as mastered, and when a word returns, is decided in index.html as before. */
(function () {
  const $ = id => document.getElementById(id);
  const C = window.Capacitor, native = !!(C && C.isNativePlatform && C.isNativePlatform());
  const Notes = native ? C.Plugins.LocalNotifications : null;
  const PER_DAY = 10, FRESH = 4; /* at most this many never-reviewed words while older ones are waiting */
  const DAYS_AHEAD = 7, FIRST_ID = 7001; /* reminders stop by themselves a week after the last visit */
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  const count = (n, word) => n + " " + word + (n === 1 ? "" : "s");
  const dayKey = (d = new Date()) => d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();

  /* ---------------- choosing the words ---------------- */
  const today = () => state.daily && state.daily.day === dayKey() ? state.daily : { day: dayKey(), done: [], fresh: 0 };
  function waiting(until) {
    /* a word finished today is out for today only: it may well be back tomorrow */
    const books = new Set(state.books.map(b => b.id)), done = new Set(until > endOfToday() ? [] : today().done);
    return state.words.filter(w => books.has(w.bookId) && !done.has(w.id) && (w.dueAt || 0) <= until);
  }
  /* most overdue for its gap first; then the words take turns by book */
  function pick() {
    const t = today(), room = Math.max(0, PER_DAY - t.done.length), now = Date.now();
    const late = w => (now - w.dueAt) / (Math.max(1, w.intervalDays || 0) * DAY);
    const due = waiting(endOfToday());
    const old = due.filter(w => w.reviewCount).sort((a, b) => late(b) - late(a));
    const fresh = due.filter(w => !w.reviewCount).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const freshRoom = Math.min(fresh.length, Math.max(Math.min(room, FRESH - t.fresh), room - old.length, 0));
    const chosen = [...old.slice(0, room - freshRoom), ...fresh.slice(0, freshRoom)];
    const byBook = new Map();
    chosen.forEach(w => byBook.set(w.bookId, [...(byBook.get(w.bookId) || []), w]));
    const mixed = [];
    for (let i = 0; mixed.length < chosen.length; i++) byBook.forEach(list => { if (list[i]) mixed.push(list[i]); });
    return mixed;
  }

  /* ---------------- the line on the main screen ---------------- */
  const card = make("section", { id: "daily-card", className: "card-panel", hidden: true });
  card.innerHTML = `<div class="dy-text"><h3>Today's words</h3><p class="sub"></p></div>
    <button type="button" class="primary" id="daily-go"></button>
    <button type="button" class="dy-link" id="daily-bell"></button>`;
  $("book-head").before(card);
  $("daily-go").addEventListener("click", start);
  $("daily-bell").addEventListener("click", openReminder);
  function drawCard() {
    card.hidden = !hydrated || !state.words.length;
    if (card.hidden) return;
    const list = pick(), done = today().done.length, books = new Set(list.map(w => w.bookId)).size;
    card.querySelector(".sub").textContent = list.length
      ? (done ? count(list.length, "word") + " left" : count(list.length, "word") + " from " + count(books, "book"))
      : done ? "Done for today. More when they're ready." : "Nothing to review today.";
    $("daily-go").hidden = !list.length;
    $("daily-go").textContent = done ? "Continue" : "Begin";
    $("daily-bell").textContent = !reminder().on ? "Daily reminder is off"
      : allowed === false ? "Turn on the daily reminder" : "Daily reminder at " + clock(reminder().time);
  }

  /* ---------------- the review ---------------- */
  function start() {
    const queue = pick();
    if (!queue.length || $("review-dialog").open) return;
    review = { queue, index: 0, flipped: false, known: 0, dueCount: queue.length,
      daily: { size: queue.length, at: 0, seen: queue[0].reviewCount || 0, graded: 0, missed: [], again: false } };
    $("review-dialog").showModal();
    renderReview();
    if (Notes) Notes.removeAllDeliveredNotifications().catch(() => {});
  }
  const baseReview = renderReview;
  renderReview = function () {
    const r = review, d = r && r.daily;
    if (!d) return baseReview();
    const find = i => state.words.find(w => w.id === r.queue[i].id);
    if (r.index > d.at) { /* a card was just left behind */
      const w = find(d.at);
      if (w && d.at < d.size) {
        const graded = (w.reviewCount || 0) > d.seen, t = today();
        if (graded) { d.graded++; if (!w.isLearned) d.missed.push(w); }
        state.daily = { day: t.day, done: [...t.done, w.id], fresh: t.fresh + (d.seen ? 0 : 1) };
        save();
      }
      d.at = r.index;
    }
    if (r.index === d.size && !d.again) { d.again = true; r.queue.push(...d.missed); } /* missed words once more, as practice */
    if (r.index >= r.queue.length) return finish(d);
    const word = find(r.index);
    if (!word) { r.index++; d.at = r.index; return renderReview(); } /* deleted meanwhile */
    d.seen = word.reviewCount || 0;
    baseReview();
    const body = $("review-body"), practice = r.index >= d.size, book = state.books.find(b => b.id === word.bookId);
    body.querySelector(".rev-top h3").textContent = practice ? "Once more" : "Today's words";
    body.querySelectorAll(".rev-due,#rev-all-top").forEach(e => e.remove());
    body.querySelector(".rev-count").textContent = practice
      ? (r.index - d.size + 1) + " of " + d.missed.length : (r.index + 1) + " of " + d.size;
    body.querySelector(".rev-bar").after(make("div", { className: "dy-book", textContent: book ? book.title : "" }));
    if (practice) {
      const next = make("button", { type: "button", className: "dy-next", textContent: "Next" });
      next.addEventListener("click", () => { r.index++; r.flipped = false; renderReview(); });
      body.querySelector(".rev-actions").replaceChildren(next);
      body.querySelectorAll(".line-next").forEach(e => e.remove());
    }
  };
  function finish(d) {
    const back = d.graded - review.known;
    $("review-body").innerHTML = `<div class="rev-done"><div class="big">${pick().length ? "Finished" : "Done for today"}</div>
      <p>${d.graded ? `You marked ${review.known} of ${count(d.graded, "word")} as mastered.${back ? `<br>${back === 1 ? "The other one returns" : "The others return"} tomorrow.` : ""}`
        : `You reread ${count(d.size, "word")}.`}</p>
      <div class="d-actions" style="justify-content:center"><button type="button" class="save" id="daily-close">Back to reading</button></div></div>`;
    $("daily-close").addEventListener("click", () => $("review-dialog").close());
    render();
  }
  $("review-dialog").addEventListener("close", () => {
    const daily = review && review.daily;
    render();
    if (daily && !reminder().asked) askOnce(); /* Android asks about notifications after a first review, not before */
  });

  /* ---------------- the reminder ---------------- */
  const desktop = !native && !window.RJM;
  const can = !!Notes || desktop;
  const reminder = () => Object.assign({ on: true, time: "20:00", asked: false }, state.reminder);
  const at = (time, day = 0) => { const d = new Date(), [h, m] = time.split(":"); d.setDate(d.getDate() + day); d.setHours(+h, +m, 0, 0); return d; };
  const clock = time => at(time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  let allowed = Notes ? null : true; /* null until the phone has answered */
  function keep(change) { state.reminder = Object.assign(reminder(), change); save(); }
  async function permission(ask) {
    if (!Notes) return true;
    try {
      let p = (await Notes.checkPermissions()).display;
      if (ask && p !== "granted") p = (await Notes.requestPermissions()).display;
      allowed = p === "granted";
    } catch (e) { allowed = false; }
    return allowed;
  }
  async function askOnce() {
    if (!Notes || !reminder().on) return;
    keep({ asked: true });
    await permission(true); drawCard(); plan();
  }

  /* Phone: Android shows these even when the app is closed. Each day gets its own message, so a day
     with nothing to review stays quiet, and today's is dropped once today's words are done. */
  let planned = "", timer = 0, chain = Promise.resolve();
  function messages() {
    const r = reminder(), list = [];
    if (!r.on || !allowed) return list;
    for (let day = 0; day < DAYS_AHEAD; day++) {
      const when = at(r.time, day), end = new Date(when);
      end.setHours(23, 59, 59, 999);
      const n = day ? Math.min(PER_DAY, waiting(end.getTime()).length) : pick().length;
      if (n && when > Date.now() + 30000) list.push({ id: FIRST_ID + day, title: "Today's words",
        body: count(n, "word") + (n === 1 ? " is" : " are") + " ready to review.",
        smallIcon: "ic_stat_book", iconColor: "#8C5A44", autoCancel: true, isExactNotification: false,
        schedule: { at: when, allowWhileIdle: true } });
    }
    return list;
  }
  function plan() {
    if (!Notes || !hydrated) return;
    clearTimeout(timer);
    timer = setTimeout(() => { chain = chain.then(async () => {
      if (allowed === null) { await permission(false); drawCard(); }
      const list = messages(), key = JSON.stringify(list);
      if (key === planned) return;
      await Notes.cancel({ notifications: Array.from({ length: DAYS_AHEAD }, (_, i) => ({ id: FIRST_ID + i })) });
      if (list.length) await Notes.schedule({ notifications: list });
      planned = key;
    }).catch(() => {}); }, 400);
  }
  if (Notes) {
    Notes.addListener("localNotificationActionPerformed", async () => {
      for (let i = 0; i < 50 && !hydrated; i++) await new Promise(r => setTimeout(r, 100));
      start();
    });
    document.addEventListener("visibilitychange", async () => {
      if (!hydrated) return;
      if (document.hidden) return plan();
      await permission(false); drawCard(); plan(); /* a new day, or a changed phone setting */
    });
  }

  /* Desktop: nothing runs while the app is closed, so it reminds only while open. Opened after the
     time, the line on the main screen is the reminder. */
  if (desktop) {
    let shown = null, day = dayKey();
    setInterval(() => {
      if (!hydrated) return;
      if (day !== dayKey()) { day = dayKey(); drawCard(); }
      const r = reminder(), past = Date.now() >= at(r.time).getTime();
      if (shown === null || !past) { shown = past ? dayKey() : ""; return; }
      if (!r.on || shown === dayKey()) return;
      shown = dayKey();
      const n = pick().length;
      if (!n || $("review-dialog").open) return;
      const text = count(n, "word") + (n === 1 ? " is" : " are") + " ready to review.";
      Promise.resolve().then(() => Neutralino.os.showNotification("Today's words", text)).catch(() => toast("Today's words: " + text));
    }, 15000);
  }

  const box = make("dialog", { id: "reminder-dialog" });
  box.innerHTML = `<h3 class="serif">Daily reminder</h3>
    <label class="dy-row"><input type="checkbox" id="rem-on"> Remind me about today's words</label>
    <label class="dy-row">Time <input type="time" id="rem-time"></label>
    <p class="sub" id="rem-note"></p>
    <div class="d-actions"><button type="button" class="save" id="rem-done">Done</button></div>`;
  document.body.appendChild(box);
  function note() {
    $("rem-note").textContent = Notes && reminder().on && allowed === false
      ? "Notifications are blocked. Allow them for Reading Journal in your phone's Settings."
      : Notes ? "Only on days when words are waiting. To save battery, your phone may show it up to an hour later. Nothing leaves your phone."
        : "Only on days when words are waiting, and only while Reading Journal is open on this computer.";
  }
  async function openReminder() {
    const r = reminder();
    $("rem-on").checked = r.on && allowed !== false; $("rem-time").value = r.time;
    note(); box.showModal();
  }
  $("rem-on").addEventListener("change", async e => {
    keep({ on: e.target.checked, asked: true });
    if (e.target.checked && !(await permission(true))) e.target.checked = false;
    note(); drawCard(); plan();
  });
  $("rem-time").addEventListener("change", e => { if (e.target.value) { keep({ time: e.target.value }); drawCard(); plan(); } });
  $("rem-done").addEventListener("click", () => box.close());
  $("daily-bell").hidden = !can;

  const baseRender = render;
  render = function () { baseRender(); drawCard(); plan(); };

  document.head.appendChild(make("style", { textContent: `
#daily-card[hidden],#daily-card [hidden]{display:none!important}
#daily-card{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;margin:0 0 18px!important;padding:16px 20px!important}
#daily-card .dy-text{flex:1;min-width:150px}
#daily-card .sub{margin:2px 0 0;display:block!important}
#daily-go{flex:none;min-height:44px;width:auto!important;padding:0 24px!important}
#daily-card .dy-link{flex-basis:100%;text-align:left;background:none;border:0;padding:6px 0;min-height:32px;font:inherit;font-size:13px;color:var(--accent);cursor:pointer}
.dy-book{text-align:center;font-family:"Playfair Display",Georgia,serif;color:var(--muted);font-size:14.5px;margin:-8px 0 12px}
.rev-actions .dy-next{grid-column:1/-1;min-height:48px}
#reminder-dialog{width:min(400px,calc(100vw - 24px))}
#reminder-dialog .dy-row{display:flex;align-items:center;gap:10px;min-height:44px;font-size:15px;color:var(--ink);font-weight:500;text-transform:none;letter-spacing:0;margin:4px 0}
#reminder-dialog input[type=checkbox]{width:20px;height:20px;accent-color:var(--accent);flex:none}
#reminder-dialog input[type=time]{min-height:44px;padding:0 12px;font:inherit;color:var(--ink);background:var(--input);border:1px solid var(--line);border-radius:11px}` }));

  if (hydrated) render();
})();
