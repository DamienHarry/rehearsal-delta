"use strict";

const el = (id) => document.getElementById(id);
const node = (tag, text, style) => {
  const out = document.createElement(tag);
  if (text !== null && text !== undefined) out.textContent = String(text);
  if (style) out.className = style;
  return out;
};
const btn = (label, action, style = "line") => {
  const b = node("button", label, style);
  b.type = "button";
  b.addEventListener("click", action);
  return b;
};
const set = (id, text) => {
  el(id).textContent = text;
};
const talk = (text) => set("live", text);
const aria = (item, text) => item.setAttribute("aria-label", text);
const pressed = (item, yes) => item.setAttribute("aria-pressed", String(yes));
const translate = [...document.querySelectorAll("[data-zh]")].map((tag) => [tag, tag.textContent]);
const fragment = location.hash.toLowerCase();
let zh =
  ["#zh", "#one-zh"].includes(fragment) ||
  (/^zh\b/i.test(navigator.language) && fragment !== "#en");
const t = (en, cn) => (zh ? cn : en);
const locale = () => (zh ? "zh-CN" : "en-GB");
const units = (n) => t(n + " min", n + " 分钟");
const number = (n, en, cn) => t(n + " " + en + (n === 1 ? "" : "s"), n + " " + cn);
const dayNames = () =>
  zh ? ["一", "二", "三", "四", "五", "六", "日"] : ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const fmt = (s, options) =>
  new Intl.DateTimeFormat(locale(), { timeZone: "UTC", ...options }).format(
    new Date(s + "T00:00:00Z"),
  );
const dayOf = (s) => fmt(s, { month: "short", day: "numeric" });
const shortDate = (s) => fmt(s, { year: "numeric", month: "short", day: "numeric" });
const cities = {
  "America/New_York": "纽约",
  "Europe/London": "伦敦",
  "Asia/Kathmandu": "加德满都",
  "Asia/Shanghai": "上海",
  "Asia/Tokyo": "东京",
  "Asia/Hong_Kong": "香港",
  "Asia/Singapore": "新加坡",
  "Asia/Kolkata": "加尔各答",
  "America/Los_Angeles": "洛杉矶",
  "America/Chicago": "芝加哥",
  "Europe/Berlin": "柏林",
  "Europe/Paris": "巴黎",
  "Australia/Sydney": "悉尼",
  "Pacific/Auckland": "奥克兰",
  "Asia/Taipei": "台北",
  "Africa/Casablanca": "卡萨布兰卡",
};
const city = (z) => (zh && cities[z] ? cities[z] : P.prettyZone(z));
const rangeText = (r) =>
  r.from === r.to
    ? shortDate(r.from)
    : shortDate(r.from) +
      " – " +
      (r.from.slice(0, 4) === r.to.slice(0, 4) ? dayOf(r.to) : shortDate(r.to));
const choose = (select, value, label) => {
  const o = node("option", label);
  o.value = value;
  select.append(o);
};
let engine = P.solve(demo),
  cap = null,
  plan = P.details(engine),
  example = true;
const targetIndex = (w) => w.findIndex((x) => x.originalMisses || x.misses || x.shift);
let index = Math.max(0, targetIndex(plan.weeks));
const basic = () => engine.settings;
function applyLocale() {
  document.documentElement.lang = zh ? "zh-CN" : "en";
  document.title = t("Rehearsal Delta · Weekly planner", "Rehearsal Delta · 跨时区周会");
  for (const [tag, label] of translate) tag.textContent = zh ? tag.dataset.zh : label;
  set("lang", t("中文", "English"));
  aria(el("guide"), t("Guide", "说明"));
  aria(el("lang"), t("中文", "English"));
  el("lang").lang = zh ? "en" : "zh-CN";
  aria(el("prev"), t("Previous week", "上一周"));
  aria(el("next"), t("Next week", "下一周"));
  set(
    "database",
    "IANA " +
      P.tzdb +
      " · " +
      P.zones.length +
      t(" zones & aliases · 2020–2040", " 个时区及别名 · 2020–2040"),
  );
}
function showHeader() {
  const s = plan.summary,
    c = basic(),
    title = el("title");
  set("source", example ? t("Example", "示例") : t("My schedule", "我的日程"));
  set("dates", shortDate(c.first) + " – " + shortDate(plan.weeks.at(-1).date));
  const strong = (text) => node("strong", text);
  if (s.conflicts) {
    title.replaceChildren(
      strong(number(s.conflicts, "week", "周")),
      t(s.conflicts === 1 ? " still has conflicts" : " still have conflicts", "仍有冲突"),
    );
  } else if (s.moves === 0)
    title.replaceChildren(
      t("Keep all ", "全部 "),
      strong(number(s.weeks, "meeting", "场")),
      t(" as planned", "均可照常进行"),
    );
  else if (zh)
    title.replaceChildren(
      node("span", s.weeks + " 场周会，"),
      cap === null ? "只需移动 " : "移动 ",
      strong(s.moves + " 场"),
    );
  else
    title.replaceChildren(
      cap === null ? "Move only " : "Move ",
      strong(String(s.moves)),
      " of " + s.weeks + (s.weeks === 1 ? " meeting" : " meetings"),
    );
  const host = city(c.windows[0].zone);
  set(
    "intro",
    [
      t("Every " + fmt(c.first, { weekday: "long" }), "每" + fmt(c.first, { weekday: "long" })) +
        " " +
        c.at +
        " " +
        host,
      units(c.duration),
      t("up to ±" + c.flex + " min", "可前后移动 " + c.flex + " 分钟"),
      number(c.windows.length, "window", "个时段"),
    ].join(" · "),
  );
}
function labels(n) {
  if (n === null) return t("Fewest moves", "最少移动");
  if (n === 0) return t("As planned", "按原计划");
  return t("≤ " + number(n, "range", "段"), "最多 " + n + " 段");
}
const laneInfo = (o) =>
  o.conflicts ? number(o.conflicts, "conflict", "周冲突") : o.moves + t(" moved", " 场移动");
function tiers() {
  const options = [0, 1];
  // Show the chosen intermediate cap, with unrestricted results always visible.
  if (cap !== null && cap > 1) options.push(cap);
  return [...options, null];
}
function renderTable() {
  const list = plan.weeks,
    table = el("timeline");
  const head = node("thead"),
    months = node("tr"),
    dates = node("tr");
  const caption = node(
    "caption",
    t(
      "Compare weeks. Choose any cell or use arrow keys to move across dates and plans.",
      "比较各周。请选择日期或使用方向键切换周次与方案。",
    ),
    "live",
  );
  const corner = node("th", t("Host date", "主持人日期"));
  corner.scope = "col";
  corner.rowSpan = 2;
  months.append(corner);
  let prev = "";
  for (const w of list) {
    const key = w.date.slice(0, 7);
    if (key === prev) months.lastChild.colSpan++;
    else {
      const th = node("th");
      th.scope = "colgroup";
      th.append(node("span", fmt(w.date, { month: "short" })));
      months.append(th);
      prev = key;
    }
    const cell = node("th", String(Number(w.date.slice(-2))), "date");
    cell.scope = "col";
    aria(cell, shortDate(w.date));
    dates.append(cell);
  }
  head.append(months, dates);
  const body = node("tbody");
  tiers().forEach((n, row) => {
    const pick = P.option(engine, n),
      tr = node("tr"),
      th = node("th");
    th.scope = "row";
    const name = labels(n);
    const toggle = btn("", () => switchCap(n, "label"), "lane");
    toggle.append(node("span", name), node("small", laneInfo(pick)));
    pressed(toggle, n === cap);
    th.append(toggle);
    tr.append(th);
    for (const [j, w] of list.entries()) {
      const c = engine.grid[j].candidates.find((c) => c.shift === pick.shifts[j]);
      const word = c.misses
        ? t("Conflict", "冲突")
        : c.shift
          ? t("Moved", "移动")
          : t("Kept", "照常");
      const text =
        name +
        " · " +
        shortDate(w.date) +
        " · " +
        word +
        (c.shift ? " " + P.signed(c.shift) + t(" min", " 分钟") : "") +
        (w.fixed ? t(" · Fixed", " · 已锁定") : "");
      const cell = node("td");
      const symbol = c.misses ? "!" : "";
      const item = btn(
        symbol,
        () => {
          index = j;
          switchCap(n, "cell");
        },
        "tile " +
          (c.misses
            ? "missed"
            : c.shift
              ? c.shift < 0
                ? "shifted earlier"
                : "shifted"
              : "steady") +
          (w.fixed ? " fixed" : ""),
      );
      item.title = text;
      aria(item, text);
      item.tabIndex = -1;
      item.addEventListener("keydown", (e) => {
        const count = list.length,
          levels = tiers();
        let z = row;
        switch (e.key) {
          case "ArrowLeft":
            index = Math.max(0, j - 1);
            break;
          case "ArrowRight":
            index = Math.min(count - 1, j + 1);
            break;
          case "Home":
            index = 0;
            break;
          case "End":
            index = count - 1;
            break;
          case "ArrowUp":
            z = Math.max(0, row - 1);
            break;
          case "ArrowDown":
            z = Math.min(levels.length - 1, row + 1);
            break;
          default:
            return;
        }
        e.preventDefault();
        switchCap(levels[z], "cell");
      });
      cell.append(item);
      tr.append(cell);
    }
    body.append(tr);
  });
  table.replaceChildren(caption, head, body);
  const marks = el("marks");
  marks.replaceChildren(...list.map((w) => node("i", null, w.originalMisses ? "red" : "")));
  el("seek").max = String(list.length);
  el("overview").hidden = el("scroll").scrollWidth <= el("scroll").clientWidth + 1;
}
function highlight(focus) {
  const table = el("timeline"),
    viewport = el("scroll");
  const active = tiers().indexOf(cap);
  el("seek").value = String(index + 1);
  const dateLabel = shortDate(plan.weeks[index].date);
  el("seek").setAttribute(
    "aria-valuetext",
    dateLabel + (plan.weeks[index].originalMisses ? t(" · conflict", " · 冲突") : ""),
  );
  set("seekLabel", dateLabel + " · " + (index + 1) + "/" + plan.weeks.length);
  [...table.tHead.rows[1].cells].forEach((c, i) => c.classList.toggle("selected", i === index));
  [...table.tBodies[0].rows].forEach((r, n) => {
    [...r.cells].slice(1).forEach((c, i) => {
      const chosen = n === active && i === index;
      c.classList.toggle("selected", i === index);
      pressed(c.firstChild, chosen);
      c.firstChild.tabIndex = chosen ? 0 : -1;
    });
  });
  const row = table.tBodies[0].rows[active],
    button = row.cells[index + 1].firstChild;
  const bound = viewport.getBoundingClientRect(),
    x = button.getBoundingClientRect();
  const left = row.cells[0].getBoundingClientRect().right + 3;
  if (x.left < left || x.right > bound.right - 3)
    viewport.scrollLeft += x.left - (left + bound.right - x.width) / 2;
  if (focus === "cell") button.focus({ preventScroll: true });
  if (focus === "label") row.cells[0].firstChild.focus({ preventScroll: true });
}
function showTrade() {
  const s = plan.summary,
    one = engine.capped[1],
    best = engine.best;
  const gap = one.moves - best.moves;
  let trade;
  if (s.conflicts > best.conflicts)
    trade = t(
      "The range limit leaves " +
        (s.conflicts - best.conflicts) +
        " more conflicting weeks than the unrestricted plan.",
      "调整段数限制使 " + (s.conflicts - best.conflicts) + " 周额外出现冲突。可改用最少移动方案。",
    );
  else if (s.conflicts)
    trade = t(
      "Even with unlimited ranges, some weeks have no shared start. Check fixed dates, weekdays and hours.",
      "即使不限段数，也有场次找不到共同时间。请核对锁定日期、星期与时段。",
    );
  else if (s.originallyClearMoved)
    trade = t(
      s.originallyClearMoved +
        " of these meetings already fit. They move to keep the changes in fewer ranges.",
      "其中 " + s.originallyClearMoved + " 场原本合适，为减少调整段数而连带移动。",
    );
  else if (gap > 0 && !one.conflicts)
    trade = t(
      "A single shift from " +
        dayOf(P.details(engine, 1).ranges[0].from) +
        " to " +
        dayOf(P.details(engine, 1).ranges[0].to) +
        " would move " +
        gap +
        " extra meetings.",
      "若从 " +
        dayOf(P.details(engine, 1).ranges[0].from) +
        " 到 " +
        dayOf(P.details(engine, 1).ranges[0].to) +
        " 连续调整，会多移动 " +
        gap +
        " 场。",
    );
  else if (one.conflicts > best.conflicts)
    trade = t(
      "A single range cannot clear all conflicts. Compare the best plan with the one-range limit.",
      "只调整一段无法消除全部冲突，可对比最少移动方案。",
    );
  else
    trade = t(
      "A range is a run of consecutive weeks with the same nonzero shift. Choose a square to inspect the local hours.",
      "连续几周移动相同的非零分钟数算作一段。选择方格可查看当地时间。",
    );
  set("trade", trade);
  const list = el("cap");
  list.replaceChildren();
  choose(list, "auto", t("Unlimited", "不限"));
  for (let i = 0; i <= Math.min(P.LIMIT, s.weeks); i++)
    choose(list, String(i), t(number(i, "range", "段"), i + " 段"));
  list.value = cap === null ? "auto" : String(cap);
}
function hourbar(w, old, now) {
  // The strip spans the local day. Text provides the exact accessible values.
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 1440 18");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("hourbar");
  function mark(a, b, y, h, style) {
    const r = document.createElementNS(ns, "rect");
    const left = Math.min(a, 1435);
    const attrs = { x: left, width: Math.max(5, Math.min(1440, b) - left), y, height: h, rx: 3 };
    for (const [k, v] of Object.entries(attrs)) r.setAttribute(k, v);
    r.classList.add(style);
    svg.append(r);
  }
  mark(0, 1440, 6, 6, "track");
  mark(P.time(w.open), P.time(w.close, true), 5, 8, "available");
  const duration = basic().duration;
  if (old.date === now.date && old.issue && old.time !== now.time)
    mark(P.time(old.time), P.time(old.time) + duration, 1, 6, "beforeLine");
  if (now.issue !== "clock")
    mark(
      P.time(now.time),
      P.time(now.time) + duration,
      3,
      13,
      now.issue ? "beforeLine" : "afterLine",
    );
  return svg;
}
function placeCard(w, p) {
  const pre = p.before,
    now = p.after;
  const li = node("li", null, "place"),
    heading = node("div", null, "row");
  const window = basic().windows[w];
  const cityName = node("h3", city(p.zone));
  heading.append(
    cityName,
    node("span", P.reason(now, zh), "badge " + (now.issue ? "missed" : "shifted")),
  );
  const line = node("div", null, "localtime");
  const shifted = pre.date !== now.date || pre.time !== now.time || pre.utcOffset !== now.utcOffset;
  if (shifted)
    line.append(
      node(
        "span",
        (pre.date === now.date ? "" : dayOf(pre.date) + " ") + pre.time,
        "from" + (pre.issue ? " miss" : ""),
      ),
      node("span", "→", "from"),
    );
  const end =
    now.endDate === now.date
      ? now.endTime
      : now.endTime === "00:00"
        ? "24:00"
        : dayOf(now.endDate) + " " + now.endTime;
  line.append(node("span", now.time + "–" + end, "to"));
  const zone = node(
    "p",
    (w === 0 ? t("Host · ", "主持人 · ") : "") + p.zone + " · " + P.utcLabel(now.utcOffset),
    "zone",
  );
  if (now.utcOffset !== now.endOffset) zone.append(" → " + P.utcLabel(now.endOffset));
  li.append(heading, zone, line);
  if (now.date !== plan.weeks[index].date) li.append(node("p", shortDate(now.date), "endnote"));
  const days =
    window.days.length === 7
      ? t("Daily", "每天")
      : window.days.map((n) => dayNames()[n - 1]).join(zh ? "、" : " ");
  li.append(
    hourbar(window, pre, now),
    node("p", window.open + "–" + window.close + " · " + days, "window"),
  );
  if (pre.issue && shifted)
    li.append(node("p", t("Before · ", "原时刻 · ") + P.reason(pre, zh), "endnote"));
  return li;
}
function relevant() {
  return plan.weeks
    .map((w, i) => (w.misses || w.originalMisses || w.shift ? i : -1))
    .filter((i) => i !== -1);
}
function showWeek() {
  const w = plan.weeks[index],
    total = plan.weeks.length;
  set("weekTitle", fmt(w.date, { weekday: "short", month: "short", day: "numeric" }));
  set(
    "weekIndex",
    t("Week " + (index + 1) + " / " + total, "第 " + (index + 1) + " / " + total + " 周"),
  );
  el("prev").disabled = index === 0;
  el("next").disabled = index === total - 1;
  el("jump").disabled = !relevant().some((i) => i !== index);
  set("jump", t("Next change or conflict", "下一处变动或冲突"));
  set("pin", w.fixed ? t("Unpin week", "解锁本周") : t("Pin original time", "锁定原时刻"));
  pressed(el("pin"), w.fixed);
  el("clocks").replaceChildren(...w.locations.map((p, i) => placeCard(i, p)));
  let text;
  const diff = units(Math.abs(w.shift));
  if (w.fixed)
    text = t("This week is pinned to the original host time.", "本周已锁定主持人的原定时间。");
  else if (!w.feasible.length)
    text = t(
      "No shared start in the allowed range. Check the hours, weekdays or maximum shift.",
      "移动范围内找不到共同时间，请核对当地时段、星期或移动上限。",
    );
  else if (w.misses)
    text = t(
      "Another start fits, but the current range limit leaves this week unresolved.",
      "存在合适的时刻，但当前段数限制下这周仍有冲突。",
    );
  else if (w.shift && !w.originalMisses)
    text = t(
      "The original time fits. This week moves to keep one continuous range.",
      "原定时间合适。本周为保持连续调整而移动。",
    );
  else if (w.shift)
    text =
      w.shift > 0
        ? t("Start " + diff + " later.", "推迟 " + diff + " 开始。")
        : t("Start " + diff + " earlier.", "提前 " + diff + " 开始。");
  else
    text = t(
      "All availability windows include the original time.",
      "原定时间符合所有人的可用时段。",
    );
  if (w.feasible.length === 1 && !w.fixed && basic().flex)
    text += t(" Only one start fits.", " 只有一个时刻可行。");
  set("fit", text);
  set("duration", t("Host date ", "主持人日期 ") + w.date + " · " + units(basic().duration));
}

function showPlan() {
  const c = basic(),
    s = plan.summary;
  const ranges = plan.ranges;
  const host = city(c.windows[0].zone);
  set(
    "totals",
    [host, number(s.ranges, "range", "段"), number(s.fixed, "pin", "场锁定")].join(" · "),
  );
  const list = el("changes");
  list.replaceChildren();
  for (const r of ranges) {
    const b = btn("", () => gotoDate(r.from), "change");
    b.append(
      node("span", rangeText(r)),
      node("span", number(r.count, "meeting", "场"), "weekday"),
      node("span", c.at + " → " + r.time),
    );
    list.append(b);
  }
  if (!ranges.length)
    list.append(node("p", t("No start times moved.", "没有移动任何场次。"), "window"));
  if (s.conflicts) {
    const w = plan.weeks.find((w) => w.misses);
    list.append(
      btn(
        t("Inspect unresolved weeks", "查看待解决的场次") + " · " + s.conflicts,
        () => gotoDate(w.date),
        "change warn",
      ),
    );
  }
  const utc = s.firstUtcReference;
  set(
    "alternative",
    t(
      "For comparison, repeating the first UTC start every week would change " +
        utc.moves +
        " starts and leave " +
        utc.conflicts +
        " conflicting weeks. This ignores pins and shift limits.",
      "若每周固定在第一场的 UTC 时刻，则有 " +
        utc.moves +
        " 场改期，" +
        utc.conflicts +
        " 周冲突。仅供比较，未考虑锁定和移动上限。",
    ),
  );
  el("calendar").disabled = !!s.conflicts;
  set(
    "privacy",
    s.conflicts
      ? t(
          "Calendar export is off until all conflicts are resolved. Files can reveal your schedule.",
          "请先解决所有冲突再导出日历。文件可能透露你的行程。",
        )
      : t(
          "Files stay on your device. Check dates and zones before sharing. Preview events are independent of your existing calendar.",
          "文件留在本机。分享前请核对日期和时区。预览事件独立于原日历。",
        ),
  );
}
function announceWeek() {
  talk([labels(cap), el("weekTitle").textContent, el("fit").textContent].join(" · "));
}
function render(focus) {
  plan = P.details(engine, cap);
  index = Math.min(plan.weeks.length - 1, Math.max(0, index));
  showHeader();
  renderTable();
  showTrade();
  showWeek();
  showPlan();
  highlight(focus);
}
function switchCap(n, focus) {
  if (n !== cap) {
    cap = n;
    render(focus);
  } else {
    highlight(focus);
    showWeek();
  }
  announceWeek();
}
function move(j) {
  index = j;
  highlight();
  showWeek();
  announceWeek();
}
function gotoDate(d) {
  move(plan.weeks.findIndex((w) => w.date === d));
  el("weekTitle").tabIndex = -1;
  el("weekTitle").focus({ preventScroll: true });
  el("schedule").scrollIntoView({ block: "center" });
}
function use(newEngine, isExample = false) {
  engine = newEngine;
  example = isExample;
  cap = null;
  index = Math.max(0, targetIndex(P.details(engine).weeks));
  el("scroll").scrollLeft = 0;
  render();
  el("title").focus();
  talk(el("title").textContent);
}
function pin() {
  const cfg = basic(),
    d = plan.weeks[index].date;
  const fixed = cfg.fixed.includes(d) ? cfg.fixed.filter((x) => x !== d) : [...cfg.fixed, d];
  engine = P.solve({ ...cfg, fixed });
  example = false;
  render();
  announceWeek();
}
function sheet(title, ...blocks) {
  set("sheetTitle", title);
  el("content").replaceChildren(...blocks);
  el("sheet").showModal();
  el("content").scrollTop = 0;
}
function guide() {
  const h = (a, b) => node("h3", t(a, b)),
    p = (a, b) => node("p", t(a, b));
  sheet(
    t("How to read the plan", "怎样看方案"),
    h("Start with your existing week", "先设置原有周会"),
    p(
      "Choose the host first, then add each local window. Every group must be free for the entire meeting. Day limits use each group’s local date.",
      "把主持人放在第一行，再添加各地时段。整场会议都须落在各自的当地可用时段内，星期也按当地日期计算。",
    ),
    h("Compare the cost of a simpler rule", "比较不同调整方式"),
    p(
      "A range is a continuous run of weeks moved by the same nonzero amount. A gap or a new shift starts another range. Pin a week to keep its original time.",
      "连续多周移动相同的非零分钟数为一段。中断或改变移动量会另开一段。锁定某周可保留当天的原时间。",
    ),
    p(
      "Within the chosen limit, minimize conflicting weeks, then missed windows, moved meetings, total absolute minutes shifted and finally ranges. The original time is always allowed, even if it conflicts.",
      "在段数限制内，依次减少冲突周数、未满足的时段数、移动场次、累计移动分钟数和调整段数。原定时间即使有冲突也可保留。",
    ),
    h("Select a week", "检查各周"),
    p(
      "Tap a square or use the arrow keys. The strip shows a local day, the available hours and the selected meeting. Orange marks a conflict. Local clock changes during a meeting and overnight spans count as conflicts.",
      "点选方格或按方向键。每条横线代表当地一天，显示可用时段与会议位置。橙色表示冲突。跨越调钟时刻或跨夜也算冲突。",
    ),
    h("Time zone data", "时区数据"),
    p(
      "IANA " +
        P.tzdb +
        " is bundled for 2020–2040. Future rules can change. Prefer city names such as Asia/Shanghai. In Etc/GMT+5, a plus sign means west of Greenwich.",
      "内置 IANA " +
        P.tzdb +
        " 的 2020–2040 时区数据。未来法规可能改变。推荐使用 Asia/Shanghai 等地区名。Etc/GMT+5 的正号代表格林尼治以西。",
    ),
    p(
      "Settings include local windows and pinned dates. Save a copy before closing. The range limit is a view option and resets to unlimited on load.",
      "设置包含当地可用时段和锁定日期。关闭页面前请自行保存一份。段数限制是预览选项，重新打开后默认不限。",
    ),
  );
}
function download(name, mime, text) {
  const url = URL.createObjectURL(new Blob([text], { type: mime + ";charset=utf-8" }));
  const link = node("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  talk(t("Download requested.", "已请求下载。"));
}
function calendar() {
  if (plan.summary.conflicts) return;
  const button = btn(
    t("Save preview .ics", "保存预览 .ics"),
    () => {
      const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      download("weekly-preview.ics", "text/calendar", P.calendar(engine, cap, id));
      el("sheet").close();
    },
    "solid",
  );
  sheet(
    t("Use a separate calendar", "请使用单独的日历"),
    node(
      "p",
      t(
        "Save all " +
          plan.weeks.length +
          " meetings as separate UTC events. They have generic titles, no participants or alarms, and are marked as free.",
        "共 " +
          plan.weeks.length +
          " 场，将保存为独立的 UTC 事件。使用通用标题，不带参与者或提醒，标记为空闲。",
      ),
    ),
    node(
      "p",
      t(
        "This file cannot edit the original series. Import it only into a new preview calendar. A second import may create duplicates.",
        "文件不会修改原系列。请仅导入新建的预览日历，重复导入可能产生重复事件。",
      ),
      "warn",
    ),
    button,
  );
}
let draftLocks = [];
function label(text, input) {
  const wrapper = node("label");
  wrapper.append(node("span", text), input);
  return wrapper;
}
function renderLocks() {
  const area = el("locks");
  area.replaceChildren();
  if (!draftLocks.length) return;
  area.append(
    node("h3", t("Fixed dates", "锁定日期")),
    node(
      "p",
      t("Remove dates that no longer belong to the series.", "请移除不再属于当前周会的日期。"),
      "help",
    ),
  );
  for (const d of draftLocks) {
    const b = btn(d + " ×", () => {
      draftLocks = draftLocks.filter((x) => x !== d);
      renderLocks();
      el("add").focus();
    });
    aria(b, t("Unpin ", "解锁 ") + d);
    area.append(b);
  }
}
function numberRows() {
  const rows = el("rows").children;
  [...rows].forEach((r, i) => {
    r.querySelector("legend").textContent = i
      ? t("Window ", "时段 ") + (i + 1)
      : t("Host", "主持人");
  });
  el("add").disabled = rows.length >= 12;
}
function addWindow(w, focus = false) {
  if (el("rows").childElementCount >= 12) return;
  const field = node("fieldset"),
    values = node("div", null, "region"),
    days = node("div", null, "days");
  field.append(node("legend"), values, days);
  for (const name of ["zone", "open", "close"]) {
    const input = node("input");
    input.type = "text";
    input.value = w[name];
    input.className = name;
    input.dir = "ltr";
    input.autocomplete = "off";
    input.spellcheck = false;
    if (name === "zone") {
      input.setAttribute("list", "zones");
      input.placeholder = "Asia/Shanghai";
      input.maxLength = 80;
      input.setAttribute("autocapitalize", "none");
    } else {
      input.maxLength = 5;
      input.placeholder = name === "open" ? "09:00" : "17:00";
    }
    values.append(
      label(
        name === "zone"
          ? t("IANA zone", "IANA 时区")
          : name === "open"
            ? t("From", "开始")
            : t("Until", "结束"),
        input,
      ),
    );
  }
  dayNames().forEach((text, i) => {
    const b = btn(text, () => pressed(b, b.getAttribute("aria-pressed") !== "true"), "weekday");
    pressed(b, w.days.includes(i + 1));
    b.dataset.day = i + 1;
    aria(b, text + " · " + fmt("2027-03-0" + (i + 1), { weekday: "long" }));
    days.append(b);
  });
  if (el("rows").childElementCount) {
    const remove = btn(
      t("Remove", "移除"),
      () => {
        const prev = field.previousElementSibling;
        field.remove();
        numberRows();
        prev.querySelector(".zone").focus();
      },
      "flat remove",
    );
    days.append(remove);
  }
  el("rows").append(field);
  numberRows();
  if (focus) field.querySelector(".zone").focus();
}
function edit(spec = basic(), note = "") {
  set("importNote", note);
  el("importNote").hidden = !note;
  el("error").hidden = true;
  for (const key of ["first", "at", "weeks"]) el(key).value = spec[key];
  el("minutes").value = spec.duration;
  el("flex").replaceChildren();
  for (let n = 0; n <= 240; n += 15) choose(el("flex"), String(n), "±" + units(n));
  el("flex").value = String(spec.flex);
  el("rows").replaceChildren();
  spec.windows.forEach((w) => addWindow(w));
  draftLocks = [...spec.fixed];
  renderLocks();
  el("editor").showModal();
  el("editor").querySelector(".dbody").scrollTop = 0;
}
function apply() {
  try {
    const windows = [...el("rows").children].map((row) => ({
      zone: row.querySelector(".zone").value.trim(),
      open: row.querySelector(".open").value.trim(),
      close: row.querySelector(".close").value.trim(),
      days: [...row.querySelectorAll("[data-day][aria-pressed=true]")].map((b) =>
        Number(b.dataset.day),
      ),
    }));
    const fresh = P.solve({
      schema: P.SCHEMA,
      tzdb: P.tzdb,
      first: el("first").value,
      at: el("at").value.trim(),
      duration: el("minutes").valueAsNumber,
      weeks: el("weeks").valueAsNumber,
      flex: Number(el("flex").value),
      fixed: draftLocks,
      windows,
    });
    el("editor").close();
    use(fresh);
  } catch (error) {
    if (!error.zh) throw error;
    el("error").hidden = false;
    set("error", zh ? error.zh : error.message);
  }
}
function openFile() {
  const input = node("input");
  input.type = "file";
  input.accept = ".ics,.json,text/calendar,application/json";
  input.id = "file";
  const invalid = node("p", null, "warn");
  invalid.setAttribute("role", "alert");
  aria(input, t("Choose settings or weekly calendar", "选择设置或每周日历"));
  input.addEventListener("change", async () => {
    const file = input.files[0];
    if (!file) return;
    input.disabled = true;
    try {
      const ics = /\.ics$/i.test(file.name),
        tree = /\.json$/i.test(file.name);
      if ((!ics && !tree) || file.size > (ics ? W.MAX_BYTES : P.MAX_REVIEW)) throw Error("input");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (!el("sheet").open || !input.isConnected) return;
      const data = ics ? W.extract(text) : P.loadDocument(text, basic());
      const notice = data.matched
        ? t(
            data.matched +
              " of " +
              data.revised +
              " revised dates match host dates. The matching meetings will stay at their original times.",
            data.revised +
              " 个新排练日期中有 " +
              data.matched +
              " 个与主持人的日期重合。这些周会将锁定原时刻。",
          )
        : ics
          ? t(
              "Weekly template only. Set host hours and add the other windows. Check the city against the source. ",
              "仅提取每周模板。请设置主持人时段，添加其他地点，并与原日历核对时区。",
            ) +
            (data.embeddedZones
              ? t("Embedded zone definitions were ignored.", "已忽略内嵌时区定义。")
              : "")
          : t("Review settings before replacing the current plan.", "请在替换当前安排前核对设置。");
      el("sheet").close();
      edit(data.settings, notice);
    } catch (e) {
      invalid.textContent = e.zh
        ? zh
          ? e.zh
          : e.message
        : t(
            "Choose UTF-8 settings (32 KiB), a review report (128 KiB) or .ics (512 KiB).",
            "请选择 UTF-8 编码的设置（32 KiB）、对比报告（128 KiB）或日历（512 KiB）。",
          );
    } finally {
      input.disabled = false;
      input.value = "";
    }
  });
  sheet(
    t("Open local file", "打开本地文件"),
    node(
      "p",
      t(
        "Choose saved settings (.json, 32 KiB) or a weekly calendar (.ics, 512 KiB). Use UTF-8.",
        "可读取已保存的设置（.json，32 KiB）或每周日历（.ics，512 KiB）。请使用 UTF-8。",
      ),
    ),
    input,
    invalid,
    node(
      "p",
      t(
        "To pin revised rehearsal dates, open a --no-topic comparison (.json, 128 KiB) after setting the weekly schedule.",
        "设置周会后，也可打开 --no-topic 对比报告（.json，128 KiB），锁定与新排练日期相同的场次。",
      ),
    ),
    node("h3", t("What a calendar can supply", "能从日历提取什么")),
    node(
      "p",
      t(
        "One weekly event, up to 104 meetings, with COUNT or UNTIL. Use UTC or an IANA zone. Exceptions and multiple events are unsupported.",
        "一条每周事件，最多 104 场，需有 COUNT 或 UNTIL。请用 UTC 或 IANA 时区。不支持例外日期与多事件。",
      ),
    ),
    node(
      "p",
      t(
        "Only the starting pattern and duration are used. Embedded time zone definitions, titles, attendees and alarms are ignored. Verify the template before using it.",
        "仅使用开始规律和时长，不读取嵌入的时区规则、标题、参与人或提醒。请核对后使用。",
      ),
    ),
  );
}
for (const z of P.zones) choose(el("zones"), z, "");
el("lang").onclick = () => {
  zh = !zh;
  applyLocale();
  render();
};
el("edit").onclick = () => edit();
el("cancel").onclick = () => el("editor").close();
el("apply").onclick = apply;
el("add").onclick = () =>
  addWindow({ zone: "", open: "09:00", close: "17:00", days: [1, 2, 3, 4, 5] }, true);
el("close").onclick = () => el("sheet").close();
el("guide").onclick = guide;
el("open").onclick = openFile;
el("save").onclick = () =>
  download("weekly-settings.json", "application/json", JSON.stringify(basic(), null, 2) + "\n");
el("list").onclick = () => download("weekly-review.md", "text/markdown", P.markdown(plan, zh));
el("calendar").onclick = calendar;
el("pin").onclick = pin;
el("cap").onchange = (e) => switchCap(e.target.value === "auto" ? null : Number(e.target.value));
el("seek").oninput = (e) => move(Number(e.target.value) - 1);
new ResizeObserver(() => {
  const view = el("scroll");
  el("overview").hidden = view.scrollWidth <= view.clientWidth + 1;
  highlight();
}).observe(el("scroll"));
el("prev").onclick = () => move(Math.max(0, index - 1));
el("next").onclick = () => move(Math.min(index + 1, plan.weeks.length - 1));
el("jump").onclick = () => {
  const list = relevant();
  if (list.length) move(list.find((i) => i > index) ?? list[0]);
};
el("reset").onclick = () =>
  sheet(
    t("Restore the example?", "还原示例？"),
    node(
      "p",
      t(
        "This replaces your current schedule and fixed dates. Save settings first if you want to return to them.",
        "当前日程和已锁定的日期将被替换。如需保留，请先保存设置。",
      ),
    ),
    btn(
      t("Restore example", "还原示例"),
      () => {
        el("sheet").close();
        use(P.solve(demo), true);
      },
      "solid",
    ),
  );
if (fragment === "#one" || fragment === "#one-zh") {
  cap = 1;
  index = plan.weeks.findIndex((w) => w.date === "2027-06-07");
}
applyLocale();
render();
