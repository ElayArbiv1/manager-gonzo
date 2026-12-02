(() => {
  const OWNERS = ["shared", "elay", "haim"];
  const LABEL = { shared: "משותף", elay: "איליי", haim: "חיים" };
  const nis = new Intl.NumberFormat("he-IL", { style: "currency", currency: "ILS", maximumFractionDigits: 2 });
  const money = (n) => nis.format(Math.round((Number(n) || 0) * 100) / 100);
  const $ = (id) => document.getElementById(id);
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, "");
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  }
  const nextOwner = (o) => OWNERS[(OWNERS.indexOf(o) + 1) % OWNERS.length];
  const ownerOf = (o) => (OWNERS.includes(o) ? o : "shared");
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };

  // ---------- state ----------
  let state = { items: {}, trips: {}, rev: 0 };
  let items = [], trips = [];
  let loaded = false;
  let filter = "all";
  let addOwner = "shared", addQty = 1;
  let armedDelete = null;
  let passcode = store.get("passcode") || "";

  function setState(s) {
    state = s && typeof s === "object" ? { items: s.items || {}, trips: s.trips || {}, rev: s.rev || 0 } : state;
    items = Object.entries(state.items).map(([id, v]) => ({ id, ...v }));
    trips = Object.entries(state.trips).map(([id, v]) => ({ id, ...v }));
    loaded = true;
    buildPriceIndex();
    renderList();
    renderSum();
    if (sheetItem) renderSheet();
  }

  // ---------- learned prices ----------
  // Every saved receipt line teaches a unit price at a store. Lines are indexed under
  // the shopping-list name they were matched to and under the receipt's own name, so
  // the next time "חלב" is on the list we know what it cost and where.
  const norm = (s) => String(s || "").toLowerCase().replace(/["'״׳`.,:;()\[\]\/\\\-–—_+*!?%]/g, " ").replace(/\s+/g, " ").trim();
  let priceIndex = new Map(); // norm name -> [{store, unit, date, createdAt, name}]
  function buildPriceIndex() {
    priceIndex = new Map();
    for (const t of trips) {
      const storeName = (t.store || "").trim() || "קנייה";
      for (const l of t.lines || []) {
        const qty = Math.max(1, Number(l.qty) || 1);
        const unit = (Number(l.price) || 0) / qty;
        if (!(unit > 0)) continue;
        const listName = l.listName || (l.itemId && state.items[l.itemId] ? state.items[l.itemId].name : "");
        const entry = { store: storeName, unit, date: t.date || "", createdAt: t.createdAt || 0, name: l.name };
        for (const key of new Set([norm(listName), norm(l.name)])) {
          if (!key) continue;
          if (!priceIndex.has(key)) priceIndex.set(key, []);
          priceIndex.get(key).push(entry);
        }
      }
    }
  }
  const newer = (a, b) => String(b.date).localeCompare(String(a.date)) || b.createdAt - a.createdAt;
  /** Per-store summary for a list item: latest unit price, lowest ever, how many purchases. Cheapest-latest first. */
  function pricesFor(name) {
    const entries = priceIndex.get(norm(name));
    if (!entries || !entries.length) return null;
    const byStore = new Map();
    for (const e of [...entries].sort(newer)) {
      const s = byStore.get(e.store);
      if (!s) byStore.set(e.store, { store: e.store, latest: e.unit, date: e.date, min: e.unit, count: 1, name: e.name });
      else { s.min = Math.min(s.min, e.unit); s.count++; }
    }
    const stores = [...byStore.values()].sort((a, b) => a.latest - b.latest);
    const last = [...entries].sort(newer)[0];
    return { stores, last, cheapest: stores[0] };
  }
  const shortDate = (d) => (d ? new Date(d + "T12:00:00").toLocaleDateString("he-IL", { day: "numeric", month: "numeric", year: "2-digit" }) : "");

  // Bottom panel listing what one item cost at each store.
  let sheetItem = null;
  function openSheet(id) { sheetItem = id; renderSheet(); $("sheet").hidden = false; $("sheet-close").focus(); }
  function closeSheet() { sheetItem = null; $("sheet").hidden = true; }
  $("sheet").addEventListener("click", (e) => { if (e.target.id === "sheet") closeSheet(); });
  $("sheet-close").onclick = closeSheet;
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && sheetItem) closeSheet(); });
  function renderSheet() {
    const it = state.items[sheetItem];
    if (!it) return closeSheet();
    const p = pricesFor(it.name);
    const qty = it.qty || 1;
    $("sheet-title").textContent = it.name;
    const body = $("sheet-body"); body.replaceChildren();
    if (!p) { body.append(h("p", { class: "empty" }, "עוד אין מחירים לפריט הזה. אחרי שתסרקו קבלה שהוא מופיע בה, המחיר יישמר כאן לפי חנות.")); return; }
    body.append(h("p", { class: "trip-meta", style: "margin:0 0 8px" }, qty > 1 ? `מחיר ליחידה, ובסוגריים ל-${qty} יחידות כמו ברשימה` : "מחיר ליחידה לפי הקנייה האחרונה בכל חנות"));
    p.stores.forEach((s, i) => {
      body.append(h("div", { class: "pstore" + (i === 0 && p.stores.length > 1 ? " best" : "") },
        h("div", { class: "pstore-main" },
          h("b", {}, s.store),
          i === 0 && p.stores.length > 1 ? h("span", { class: "badge" }, "הכי זול") : null,
          h("div", { class: "trip-meta" }, [`עודכן ${shortDate(s.date)}`, s.count > 1 ? `${s.count} קניות · הכי נמוך ${money(s.min)}` : "", s.name && norm(s.name) !== norm(it.name) ? `בקבלה: ${s.name}` : ""].filter(Boolean).join(" · "))),
        h("div", { class: "pstore-price" }, money(s.latest), qty > 1 ? h("small", {}, `(${money(s.latest * qty)})`) : null)));
    });
  }

  // Same rules as the server, so edits show up instantly before the server answers.
  function applyLocal(ops) {
    const s = structuredClone(state);
    for (const op of ops) {
      if (op.type === "addItem") s.items[op.id] = { ...op.data };
      else if (op.type === "updateItem" && s.items[op.id]) Object.assign(s.items[op.id], op.data);
      else if (op.type === "deleteItem") delete s.items[op.id];
      else if (op.type === "addTrip") s.trips[op.id] = { ...op.data };
      else if (op.type === "updateTrip" && s.trips[op.id]) Object.assign(s.trips[op.id], op.data);
      else if (op.type === "deleteTrip") delete s.trips[op.id];
    }
    setState(s);
  }

  // ---------- server ----------
  class AuthError extends Error {}
  async function api(path, opts = {}) {
    const res = await fetch(path, { ...opts, headers: { "content-type": "application/json", "x-passcode": passcode, ...(opts.headers || {}) } });
    if (res.status === 401) throw new AuthError("bad passcode");
    const text = await res.text();
    let body = null;
    try { body = text.trim() ? JSON.parse(text) : null; } catch {}
    if (!res.ok) {
      const err = new Error((body && body.error) || "http_" + res.status);
      err.code = body && body.error;
      throw err;
    }
    return body;
  }

  let pending = 0;
  let queue = Promise.resolve();
  function send(ops) {
    applyLocal(ops);
    pending++;
    const run = queue.then(async () => {
      try {
        const s = await api("/api/state", { method: "POST", body: JSON.stringify({ ops }) });
        if (pending === 1) setState(s);
      } catch (err) {
        handleError(err);
        await refresh();
      } finally {
        pending--;
      }
    });
    queue = run.catch(() => {});
    return run;
  }

  async function refresh() {
    if (!passcode) return showGate();
    try {
      const s = await api("/api/state");
      if (pending === 0) setState(s);
      notice("");
    } catch (err) {
      handleError(err);
    }
  }

  function handleError(err) {
    if (err instanceof AuthError) return showGate("הקוד לא נכון. נסו שוב.");
    if (err && err.code === "server_not_configured") return notice("האתר עוד לא מוגדר: צריך להגדיר APP_PASSCODE ב-Netlify.");
    notice(navigator.onLine === false ? "אין חיבור לאינטרנט. השינויים יופיעו כשהחיבור יחזור." : "לא הצלחתי להתחבר לשרת. מנסה שוב…");
  }

  // ---------- passcode gate ----------
  function showGate(error) {
    $("gate").hidden = false;
    $("gate-error").hidden = !error;
    $("gate-error").textContent = error || "";
    $("gate-code").focus();
  }
  $("gate-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    passcode = $("gate-code").value.trim();
    if (!passcode) return;
    try {
      setState(await api("/api/state"));
      store.set("passcode", passcode);
      $("gate").hidden = true;
      $("gate-code").value = "";
      startPolling();
    } catch (err) {
      store.del("passcode");
      if (err instanceof AuthError) showGate("הקוד לא נכון. נסו שוב.");
      else { $("gate").hidden = true; handleError(err); }
    }
  });

  // Poll every few seconds while the page is visible, so the other phone's changes show up.
  let pollTimer = null;
  function startPolling() {
    clearInterval(pollTimer);
    pollTimer = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 4000);
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && passcode) refresh(); });

  // ---------- toast / notice ----------
  let toastTimer;
  function toast(msg) {
    const t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 2600);
  }
  function notice(msg) { const n = $("notice"); n.textContent = msg || ""; n.hidden = !msg; }

  // ---------- tabs ----------
  function setTab(t) {
    for (const k of ["list", "scan", "sum"]) {
      $("tab-" + k).setAttribute("aria-selected", String(k === t));
      $("view-" + k).hidden = k !== t;
    }
    $("add-bar").hidden = t !== "list";
    store.set("tab", t);
  }
  $("tab-list").onclick = () => setTab("list");
  $("tab-scan").onclick = () => setTab("scan");
  $("tab-sum").onclick = () => setTab("sum");

  // ---------- add bar ----------
  function renderAddOwner() {
    const box = $("add-owner"); box.replaceChildren();
    for (const o of OWNERS) box.append(h("button", { type: "button", class: "owner " + o, "aria-pressed": String(o === addOwner), onclick: () => { addOwner = o; renderAddOwner(); } }, LABEL[o]));
  }
  $("add-minus").onclick = () => { addQty = Math.max(1, addQty - 1); $("add-qty").textContent = addQty; };
  $("add-plus").onclick = () => { addQty = Math.min(99, addQty + 1); $("add-qty").textContent = addQty; };
  $("add-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("add-name").value.trim();
    if (!name) return;
    send([{ type: "addItem", id: newId(), data: { name, qty: addQty, owner: addOwner, done: false, price: null, tripId: null, createdAt: Date.now() } }]);
    $("add-name").value = ""; addQty = 1; $("add-qty").textContent = "1"; addOwner = "shared"; renderAddOwner();
    $("add-name").focus();
  });
  const updateItem = (id, data) => send([{ type: "updateItem", id, data }]);

  // ---------- list view ----------
  function renderFilters() {
    const box = $("filters"); box.replaceChildren();
    const opts = [["all", "הכל"], ...OWNERS.map((o) => [o, LABEL[o]])];
    for (const [k, l] of opts) box.append(h("button", { class: "chip", "aria-pressed": String(filter === k), onclick: () => { filter = k; renderList(); } }, l));
  }
  function itemRow(it) {
    const owner = ownerOf(it.owner);
    const armed = armedDelete === it.id;
    return h("div", { class: "row" + (it.done ? " done" : "") },
      h("button", { class: "check", role: "checkbox", "aria-checked": String(!!it.done), "aria-label": (it.done ? "החזרה לרשימה: " : "סימון כנקנה: ") + it.name,
        onclick: () => updateItem(it.id, { done: !it.done }) }, it.done ? "✓" : ""),
      nameCell(it),
      it.price != null ? h("span", { class: "price" }, money(it.price)) : null,
      it.done ? h("span", { class: "price" }, "×" + (it.qty || 1)) :
        h("div", { class: "qty" },
          h("button", { "aria-label": "פחות", onclick: () => (it.qty || 1) > 1 && updateItem(it.id, { qty: (it.qty || 1) - 1 }) }, "−"),
          h("span", {}, String(it.qty || 1)),
          h("button", { "aria-label": "יותר", onclick: () => updateItem(it.id, { qty: Math.min(99, (it.qty || 1) + 1) }) }, "+")),
      h("button", { class: "owner " + owner, title: "החלפת שיוך", onclick: () => updateItem(it.id, { owner: nextOwner(owner) }) }, LABEL[owner]),
      h("button", { class: "del" + (armed ? " arm" : ""), "aria-label": "מחיקה",
        onclick: () => {
          if (!armed) { armedDelete = it.id; renderList(); setTimeout(() => { if (armedDelete === it.id) { armedDelete = null; renderList(); } }, 3000); return; }
          armedDelete = null;
          send([{ type: "deleteItem", id: it.id }]);
        } }, armed ? "למחוק?" : "×"));
  }
  // Item name, plus (when we've seen it on a receipt) a tappable line with the expected price and cheapest store.
  function nameCell(it) {
    const p = pricesFor(it.name);
    if (!p) return h("span", { class: "name" }, it.name);
    const qty = it.qty || 1;
    const many = p.stores.length > 1 ? ` · ${p.stores.length} חנויות` : "";
    const hint = it.done ? `מחירים${many || " ב" + p.cheapest.store} ‹` : `~${money(p.cheapest.latest * qty)} ב${p.cheapest.store}${many} ‹`;
    return h("span", { class: "name" }, it.name,
      h("button", { class: "phint", "aria-label": "מחירים לפי חנות: " + it.name, onclick: () => openSheet(it.id) }, hint));
  }
  function estimateOpen(list) {
    let sum = 0, known = 0;
    for (const it of list) { const p = pricesFor(it.name); if (p) { sum += p.cheapest.latest * (it.qty || 1); known++; } }
    return { sum, known };
  }

  function renderList() {
    renderFilters();
    const shown = items.filter((i) => filter === "all" || ownerOf(i.owner) === filter);
    const open = shown.filter((i) => !i.done).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const done = shown.filter((i) => i.done).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const est = estimateOpen(open);
    $("open-count").textContent = open.length ? open.length + " פריטים" + (est.known ? ` · הערכה ~${money(est.sum)}` + (est.known < open.length ? ` ל-${est.known} מהם` : "") : "") : "";
    $("done-count").textContent = done.length ? done.length + " פריטים" : "";
    const ol = $("open-list"), dl = $("done-list");
    ol.replaceChildren(); dl.replaceChildren();
    if (!loaded) ol.append(h("div", { class: "empty" }, h("strong", {}, "טוען את הרשימה…"), "הרשימה המשותפת תופיע כאן."));
    else if (!open.length) ol.append(h("div", { class: "empty" }, h("strong", {}, filter === "all" ? "הרשימה ריקה" : "אין פריטים ל" + LABEL[filter]), "הוסיפו פריט בשורה למטה, למשל ״סבון כלים״ או ״מנורת לילה״."));
    else open.forEach((i) => ol.append(itemRow(i)));
    if (loaded && !done.length) dl.append(h("div", { class: "empty" }, "פריטים שסימנתם או שנסרקו מקבלה יופיעו כאן."));
    else done.forEach((i) => dl.append(itemRow(i)));
    const openAll = items.filter((i) => !i.done).length;
    $("sub").textContent = loaded ? `איליי וחיים · ${openAll} פריטים לקנות` : "איליי וחיים · רשימה משותפת";
  }

  // ---------- receipt scanning ----------
  let scanCtl = null;
  let draft = null; // {store,date,total,paidBy,lines:[{name,qty,price,owner,itemId}]}

  // Downsizes the photo to a JPEG (smaller upload, and converts formats the API doesn't take).
  async function toJpegBase64(file) {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85).split(",")[1];
  }

  const SCAN_ERRORS = {
    no_api_key: "סריקה לא מוגדרת: צריך להגדיר ANTHROPIC_API_KEY ב-Netlify.",
    bad_api_key: "מפתח ה-API של Claude לא תקין. בדקו את ANTHROPIC_API_KEY ב-Netlify.",
    rate_limited: "יותר מדי בקשות כרגע. נסו שוב בעוד כמה דקות.",
    refused: "לא הצלחתי לקרוא את התמונה הזו. נסו תמונה אחרת.",
    unreadable: "לא הצלחתי לקרוא את הקבלה. נסו לצלם שוב, ישר ובאור טוב.",
    too_long: "הקבלה ארוכה מדי לסריקה אחת. צלמו אותה בשני חלקים.",
    bad_image: "התמונה לא נפתחה. נסו תמונה בפורמט JPG או PNG.",
  };

  $("receipt-input").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const work = $("scan-work");
    $("scan-start").hidden = true; work.hidden = false;
    const url = URL.createObjectURL(file);
    scanCtl = new AbortController();
    work.replaceChildren(
      h("img", { class: "preview", src: url, alt: "הקבלה שצולמה" }),
      h("div", { class: "card status" }, h("div", { class: "spinner" }), h("span", {}, "קורא את הקבלה… זה לוקח בדרך כלל עד דקה.")),
      h("button", { class: "btn ghost", onclick: () => scanCtl && scanCtl.abort() }, "ביטול"));
    const candidates = items.filter((i) => i.price == null && !i.tripId).map((i) => ({ id: i.id, name: i.name, qty: i.qty || 1 }));
    try {
      let image;
      try { image = await toJpegBase64(file); } catch { throw Object.assign(new Error("bad_image"), { code: "bad_image" }); }
      const res = await api("/api/scan", { method: "POST", body: JSON.stringify({ image, mediaType: "image/jpeg", items: candidates }), signal: scanCtl.signal });
      if (!res || res.error) throw Object.assign(new Error(res ? res.error : "empty"), { code: res && res.error });
      const r = res.result;
      if (!r || !Array.isArray(r.lines)) throw Object.assign(new Error("unreadable"), { code: "unreadable" });
      const byId = new Map(items.map((i) => [i.id, i]));
      const used = new Set();
      draft = {
        store: typeof r.store === "string" ? r.store.slice(0, 60) : "",
        date: /^\d{4}-\d{2}-\d{2}$/.test(r.date || "") ? r.date : new Date().toISOString().slice(0, 10),
        total: typeof r.total === "number" && Number.isFinite(r.total) ? r.total : null,
        paidBy: store.get("paidBy") === "haim" ? "haim" : "elay",
        lines: r.lines.map((l) => {
          const itemId = typeof l.itemId === "string" && byId.has(l.itemId) && !used.has(l.itemId) ? l.itemId : null;
          if (itemId) used.add(itemId);
          const it = itemId ? byId.get(itemId) : null;
          return { name: String(l.name || "").slice(0, 80) || "פריט", qty: Math.max(1, Math.round(Number(l.qty) || 1)), price: Math.round((Number(l.price) || 0) * 100) / 100, itemId, owner: it ? ownerOf(it.owner) : "shared" };
        }),
      };
      URL.revokeObjectURL(url);
      renderDraft();
    } catch (err) {
      URL.revokeObjectURL(url);
      if (err && err.name === "AbortError") return resetScan();
      if (err instanceof AuthError) { resetScan(); return showGate("הקוד לא נכון. נסו שוב."); }
      const msg = SCAN_ERRORS[err && err.code] || "משהו השתבש בקריאת הקבלה. נסו שוב.";
      $("scan-work").replaceChildren(h("div", { class: "card" }, h("p", { class: "warn", style: "margin:0 0 10px" }, msg), h("button", { class: "btn", onclick: resetScan }, "חזרה")));
    }
  });

  function resetScan() {
    draft = null; scanCtl = null;
    $("scan-work").hidden = true; $("scan-work").replaceChildren();
    $("scan-start").hidden = false;
  }

  const draftSum = () => draft.lines.reduce((s, l) => s + (Number(l.price) || 0), 0);
  function updateDraftSum() {
    const el = $("draft-sum"); if (!el) return;
    const sum = draftSum();
    el.textContent = money(sum);
    const w = $("draft-warn");
    if (draft.total != null && Math.abs(draft.total - sum) > 0.5) { w.hidden = false; w.textContent = `סכום השורות שונה מהסכום בקבלה (${money(draft.total)}). בדקו את המחירים.`; }
    else w.hidden = true;
    const by = splitOf(draft.lines);
    $("draft-split").textContent = `איליי ${money(by.elay)} · חיים ${money(by.haim)} · משותף ${money(by.shared)}`;
  }

  function renderDraft() {
    const byId = new Map(items.map((i) => [i.id, i]));
    const work = $("scan-work"); work.replaceChildren();
    const paid = h("div", { class: "owner-pick" });
    const renderPaid = () => { paid.replaceChildren(); for (const o of ["elay", "haim"]) paid.append(h("button", { type: "button", class: "owner " + o, "aria-pressed": String(draft.paidBy === o), onclick: () => { draft.paidBy = o; store.set("paidBy", o); renderPaid(); } }, LABEL[o])); };
    renderPaid();
    work.append(h("div", { class: "card stack" },
      h("div", { class: "fields" },
        h("div", { class: "field" }, h("label", { for: "d-store" }, "חנות"), h("input", { id: "d-store", value: draft.store, oninput: (e) => (draft.store = e.target.value) })),
        h("div", { class: "field" }, h("label", { for: "d-date" }, "תאריך"), h("input", { id: "d-date", type: "date", value: draft.date, oninput: (e) => (draft.date = e.target.value) }))),
      h("div", { class: "field" }, h("label", {}, "מי שילם?"), paid)));

    const linesCard = h("div", { class: "card" }, h("div", { class: "section-title", style: "margin-top:0" }, h("span", {}, `${draft.lines.length} שורות בקבלה`), h("span", {}, "לחצו על השיוך כדי לשנות")));
    draft.lines.forEach((l, idx) => {
      const it = l.itemId ? byId.get(l.itemId) : null;
      const ownerBtn = h("button", { type: "button", class: "owner " + l.owner, onclick: () => { l.owner = nextOwner(l.owner); ownerBtn.className = "owner " + l.owner; ownerBtn.textContent = LABEL[l.owner]; updateDraftSum(); } }, LABEL[l.owner]);
      linesCard.append(h("div", { class: "rline" },
        h("input", { id: "dl-name-" + idx, value: l.name, "aria-label": "שם", oninput: (e) => (l.name = e.target.value) }),
        h("input", { id: "dl-price-" + idx, class: "num", inputmode: "decimal", value: String(l.price), "aria-label": "מחיר", oninput: (e) => { l.price = Number(String(e.target.value).replace(",", ".")) || 0; updateDraftSum(); } }),
        h("div", { class: "meta" },
          h("span", { class: "match" + (it ? " hit" : "") }, it ? "✓ מהרשימה: " + it.name : "חדש · יתווסף לרשימה כנקנה", l.qty > 1 ? ` · ×${l.qty}` : ""),
          h("span", { style: "display:flex;gap:6px;align-items:center" }, ownerBtn,
            h("button", { class: "del", "aria-label": "הסרת שורה", onclick: () => { draft.lines.splice(idx, 1); renderDraft(); } }, "×")))));
    });
    linesCard.append(
      h("div", { class: "sumline" }, h("span", {}, "סה״כ"), h("span", { id: "draft-sum" })),
      h("div", { class: "trip-meta", id: "draft-split", style: "margin-top:4px" }),
      h("p", { class: "warn", id: "draft-warn", hidden: true }));
    work.append(linesCard);
    work.append(h("div", { style: "display:flex;gap:8px" },
      h("button", { class: "btn", id: "save-trip", style: "flex:1", onclick: saveDraft }, "שמירת הקנייה"),
      h("button", { class: "btn ghost", onclick: resetScan }, "ביטול")));
    updateDraftSum();
  }

  async function saveDraft() {
    if (!draft) return;
    if (!draft.lines.length) return toast("אין שורות לשמור");
    const tripId = newId();
    const ops = [];
    const lines = draft.lines.map((l) => {
      const price = Math.round((Number(l.price) || 0) * 100) / 100;
      const name = (l.name || "").trim() || "פריט";
      let itemId = l.itemId && state.items[l.itemId] ? l.itemId : null;
      const listName = itemId ? state.items[itemId].name : name;
      if (itemId) ops.push({ type: "updateItem", id: itemId, data: { done: true, price, owner: l.owner, tripId } });
      else {
        itemId = newId();
        ops.push({ type: "addItem", id: itemId, data: { name, qty: l.qty || 1, owner: l.owner, done: true, price, tripId, createdAt: Date.now() } });
      }
      return { name, qty: l.qty || 1, price, owner: l.owner, itemId, listName };
    });
    ops.push({ type: "addTrip", id: tripId, data: { store: (draft.store || "").trim() || "קנייה", date: draft.date, total: draft.total, paidBy: draft.paidBy, lines, createdAt: Date.now() } });
    resetScan();
    setTab("sum");
    await send(ops);
    toast("הקנייה נשמרה");
  }

  // ---------- summary ----------
  function splitOf(lines) {
    const by = { elay: 0, haim: 0, shared: 0 };
    for (const l of lines || []) by[ownerOf(l.owner)] += Number(l.price) || 0;
    return by;
  }
  const sharesOf = (by) => ({ elay: by.elay + by.shared / 2, haim: by.haim + by.shared / 2 });

  function renderSum() {
    const body = $("sum-body"); body.replaceChildren();
    if (!loaded) { body.append(h("div", { class: "card empty" }, h("strong", {}, "טוען קניות…"))); return; }
    if (!trips.length) {
      body.append(h("div", { class: "card empty" }, h("strong", {}, "עוד אין קניות"), "סרקו קבלה בלשונית ״סריקת קבלה״ וכאן תראו כמה עלתה כל קנייה ומה החלק של כל אחד."),
        h("button", { class: "btn", onclick: () => setTab("scan") }, "לסריקת קבלה"));
      return;
    }
    const all = { elay: 0, haim: 0, shared: 0 };
    let haimOwesElay = 0;
    for (const t of trips) {
      const by = splitOf(t.lines); const sh = sharesOf(by);
      all.elay += by.elay; all.haim += by.haim; all.shared += by.shared;
      if (t.paidBy === "elay") haimOwesElay += sh.haim;
      else if (t.paidBy === "haim") haimOwesElay -= sh.elay;
    }
    const allSh = sharesOf(all);
    const bal = Math.round(haimOwesElay * 100) / 100;
    body.append(h("div", { class: "card" },
      h("div", { class: "trip-head" }, h("h3", {}, "כל הקניות"), h("span", { class: "amt" }, money(all.elay + all.haim + all.shared))),
      h("div", { class: "trip-meta", style: "margin-bottom:10px" }, `${trips.length} קניות · המשותף מתחלק חצי-חצי`),
      h("div", { class: "totals" },
        h("div", { class: "tot elay" }, h("small", {}, "איליי סה״כ"), h("b", {}, money(allSh.elay))),
        h("div", { class: "tot haim" }, h("small", {}, "חיים סה״כ"), h("b", {}, money(allSh.haim))),
        h("div", { class: "tot shared" }, h("small", {}, "מזה משותף"), h("b", {}, money(all.shared)))),
      h("div", { class: "balance" }, Math.abs(bal) < 0.01 ? "אתם מאוזנים" : bal > 0 ? `חיים חייב לאיליי ${money(bal)}` : `איליי חייב לחיים ${money(-bal)}`)));

    const sorted = [...trips].sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.createdAt || 0) - (a.createdAt || 0));
    for (const t of sorted) body.append(tripCard(t));
  }

  function tripCard(t) {
    const by = splitOf(t.lines); const sh = sharesOf(by);
    const sum = by.elay + by.haim + by.shared;
    const pct = (v) => (sum > 0 ? (v / sum) * 100 : 0) + "%";
    const dateTxt = t.date ? new Date(t.date + "T12:00:00").toLocaleDateString("he-IL", { day: "numeric", month: "long", year: "numeric" }) : "";
    const lines = h("div", {});
    (t.lines || []).forEach((l, idx) => {
      const o = ownerOf(l.owner);
      lines.append(h("div", { class: "tline" },
        h("span", { class: "name" }, l.name, l.qty > 1 ? ` ×${l.qty}` : ""),
        h("span", { class: "p" }, money(l.price)),
        h("button", { class: "owner " + o, title: "החלפת שיוך", onclick: () => changeLineOwner(t, idx) }, LABEL[o])));
    });
    let armed = false;
    const delBtn = h("button", { class: "del", onclick: () => {
      if (!armed) { armed = true; delBtn.textContent = "למחוק את הקנייה?"; delBtn.className = "del arm"; return; }
      send([{ type: "deleteTrip", id: t.id }]);
      toast("הקנייה נמחקה");
    } }, "מחיקת קנייה");
    const open = openTrips.has(t.id);
    const details = h("details", { open, ontoggle: (e) => (e.target.open ? openTrips.add(t.id) : openTrips.delete(t.id)) },
      h("summary", {}, `פירוט ${(t.lines || []).length} פריטים`), lines, h("div", { style: "margin-top:8px" }, delBtn));
    return h("div", { class: "card" },
      h("div", { class: "trip-head" }, h("h3", {}, t.store || "קנייה"), h("span", { class: "amt" }, money(sum))),
      h("div", { class: "trip-meta" }, [dateTxt, t.paidBy ? "שילם: " + LABEL[t.paidBy] : ""].filter(Boolean).join(" · ")),
      h("div", { class: "split", "aria-hidden": "true" }, h("i", { class: "elay", style: "width:" + pct(by.elay) }), h("i", { class: "haim", style: "width:" + pct(by.haim) }), h("i", { class: "shared", style: "width:" + pct(by.shared) })),
      h("div", { class: "legend" },
        h("span", { class: "elay" }, "איליי ", h("b", {}, money(by.elay))),
        h("span", { class: "haim" }, "חיים ", h("b", {}, money(by.haim))),
        h("span", { class: "shared" }, "משותף ", h("b", {}, money(by.shared)))),
      h("div", { class: "share" }, `החלק של כל אחד (כולל חצי מהמשותף): איליי ${money(sh.elay)} · חיים ${money(sh.haim)}`),
      t.total != null && Math.abs(t.total - sum) > 0.5 ? h("div", { class: "warn", style: "margin-top:6px" }, `בקבלה כתוב ${money(t.total)}`) : null,
      details);
  }
  const openTrips = new Set();

  function changeLineOwner(t, idx) {
    const lines = (t.lines || []).map((l) => ({ ...l }));
    const l = lines[idx]; l.owner = nextOwner(ownerOf(l.owner));
    const ops = [{ type: "updateTrip", id: t.id, data: { lines } }];
    if (l.itemId && state.items[l.itemId]) ops.push({ type: "updateItem", id: l.itemId, data: { owner: l.owner } });
    send(ops);
  }

  // ---------- boot ----------
  const savedTab = store.get("tab");
  setTab(["list", "scan", "sum"].includes(savedTab) ? savedTab : "list");
  renderAddOwner(); renderList(); renderSum();
  if (passcode) { refresh(); startPolling(); } else showGate();
})();
