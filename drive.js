/* The driving screen: only the next stop. The planning screen is behind "תכנון" (#plan).
   Also: the fixed bar of the planning screen, and sun mode. */

const hasRoute = () => !!(route.ends && !route.review && route.stops.length);

// Which of the two screens shows. Settings and map have their own addresses.
function showView() {
  const drive = hasRoute() && !["#plan", "#settings"].includes(location.hash);
  if (location.hash !== "#map") document.body.classList.toggle("drive", drive);
  else if (!hasRoute()) document.body.classList.remove("drive");
  $("toDrive").hidden = $("orderTitle").hidden = !hasRoute();
  $("toDrive").textContent = route.stops.some(s => s.done) ? "המשך בנסיעה" : "התחל נסיעה";
  const box = $("planBox"), folds = hasRoute();
  if (folds && box.classList.contains("bare")) box.open = false;   // a route appeared: fold the form
  if (!folds) box.open = true;
  box.classList.toggle("bare", !folds);
}

let planFromDrive = false;
$("toPlan").onclick = () => { planFromDrive = true; location.hash = "plan"; scrollTo(0, 0); };
$("toDrive").onclick = () => {
  if (planFromDrive) { planFromDrive = false; history.back(); }
  else { history.replaceState(null, "", location.pathname); showView(); }
  scrollTo(0, 0);
};
addEventListener("hashchange", showView);
addEventListener("popstate", showView);

// Bring the ordered list (or the message above it) to the top, after the hours were filled in.
const showOrder = id => setTimeout(() => $(id).scrollIntoView(), 150);

let lastTap = 0;

function paintDrive(plan) {
  showView();
  if (!hasRoute()) return;
  const total = route.stops.length, done = route.stops.filter(s => s.done);
  $("driveTop").textContent = `${done.length} מתוך ${total}` + (plan ? `, סיום משוער ${when(plan.end)}` : "");
  const box = $("driveCard");
  box.textContent = "";
  const add = (parent, tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; parent.append(e); return e; };
  const open = route.stops.filter(s => !s.done && s.point), lost = route.stops.filter(s => !s.done && !s.point).length;
  const s = open[0];
  const planButton = (text, id) => button(text, () => {
    if (id) openCards.add(id);
    $("toPlan").onclick();
    renderRoute();
    if (id) requestAnimationFrame(() => document.querySelector(`.stop[data-id="${id}"]`)?.scrollIntoView({ block: "center" }));
  }, "second");

  if (s) {
    const top = add(box, "div", `nexthead ${s.fixed ? "fixed" : s.kind}`);
    add(top, "span", "plate", stopNumbers().get(s.id));
    add(top, "b", "", "העצירה הבאה");
    if (isRough(s)) add(top, "span", "tag", "מקורב");
    add(box, "div", "address", addressText(s.street, s.num, s.city));
    box.append(recipient(s));
    if (s.estimatedFrom) add(box, "p", "warnline", "⚠ אין דרך בנתוני הניתוב לקטע הזה. הזמן והמרחק הם הערכה בלבד.");
    const row = plan?.rows.get(s.id);
    if (row) {
      const facts = add(box, "div", "facts");
      const a = add(facts, "div", "");
      add(a, "small", "", "הגעה משוערת");
      add(a, "b", "", hour(row.arrive));
      const b = add(facts, "div", "");
      add(b, "small", "", row.fromStart ? "מנקודת היציאה" : "מהעצירה הקודמת");
      add(b, "b", "", row.m < 950 ? `${Math.round(row.m / 10) * 10} מ׳` : `${(row.m / 1000).toFixed(1)} ק״מ`);
      add(b, "small", "", `${row.sec < 60 ? "פחות מדקה" : minutes(row.sec)} נסיעה${row.rough ? " (הערכה)" : ""}`);
    }
    const { main } = stopLinks(s);
    if (main) { main.classList.add("big"); box.append(main); }
    box.append(button("נמסר", () => {
      if (Date.now() - lastTap < 800) return;   // a double tap must not mark two doors
      lastTap = Date.now();
      setDone(s, true);
      scrollTo(0, 0);
    }, "big given"));
    const more = add(box, "div", "row");
    more.append(...phoneLinks(s), planButton("פרטים", s.id), button("מפה", () => { location.hash = "map"; }, "second"));
    if (open[1]) add(box, "p", "", `אחריה: ${addressText(open[1].street, open[1].num, open[1].city)}`);
    box.append(button("סדר המסלול", () => { $("toPlan").onclick(); showOrder("orderTitle"); }, "second"));
  } else {
    add(box, "div", "address", lost ? "כל העצירות שאותרו נמסרו" : "כל העצירות נמסרו");
  }
  if (lost) {
    add(box, "p", "warnline", lost === 1 ? "כתובת אחת לא אותרה ואינה במסלול." : `${lost} כתובות לא אותרו ואינן במסלול.`);
    box.append(planButton("הצג אותן", route.stops.find(x => !x.done && !x.point).id));
  }
  const last = done.filter(x => x.doneAt).sort((a, b) => a.doneAt - b.doneAt).pop();
  if (last) box.append(button(`בטל ״נמסר״: ${addressText(last.street, last.num, last.city)}`, () => setDone(last, false), "second small"));
}

/* ---------- the fixed bar ---------- */

for (const [btn, sheet, other] of [["dockDeep", "deepBox", "single"], ["dockSingle", "single", "deepBox"]])
  $(btn).onclick = () => { $(other).open = false; $(sheet).open = !$(sheet).open; };

/* ---------- sun mode ---------- */

for (const btn of document.querySelectorAll(".sunbtn")) btn.onclick = () => {
  const on = document.documentElement.classList.toggle("sun");
  try { localStorage.setItem("sun", on ? "1" : "0"); } catch (e) {}
};

if (route.stops.length) showTimes(); else showView();
