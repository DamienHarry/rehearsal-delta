"use strict";

/* Everything is an integer number of minutes. Civil values use a UTC-shaped
 * number line to do date arithmetic, never the machine's local timezone. */
function createPlanner(db) {
  const DAY = 1440,
    WEEK = 7 * DAY,
    STEP = 15,
    LIMIT = 6;
  const SCHEMA = "rehearsal-delta/season-v1",
    MAX_BYTES = 32 * 1024;
  const firstDate = "2020-01-01",
    lastDate = "2040-12-31";
  const zones = Object.keys(db.zones);
  const choices = db.series.map((a) => [...new Set(a.filter((v, i) => i % 2 === 0))]);
  const pad = (x) => String(x).padStart(2, "0");
  const iso = (t) => new Date(t * 60000).toISOString();
  const date = (t) => iso(t).slice(0, 10);
  const clock = (m) => pad(Math.floor(m / 60)) + ":" + pad(m % 60);
  const tod = (t) => clock(t % DAY);
  const signed = (v) => (v > 0 ? "+" + v : String(v));
  const utcLabel = (off) => "UTC" + (off < 0 ? "-" : "+") + clock(Math.abs(off));
  const daysOrder = (n) => ((n + 3) % 7) + 1;
  const prettyZone = (name) => name.split("/").at(-1).replaceAll("_", " ");
  const integer = (n, a, b) => Number.isInteger(n) && n >= a && n <= b;

  function fail(code, en, zh) {
    throw Object.assign(new Error(en), { code, zh });
  }
  function shape(x, fields) {
    if (
      !x ||
      typeof x !== "object" ||
      Array.isArray(x) ||
      Object.keys(x).length !== fields.length ||
      !fields.every((k) => Object.hasOwn(x, k))
    )
      fail(
        "schema",
        "Use only the fields shown in the example settings.",
        "请按示例设置填写全部字段，不要添加额外字段。",
      );
  }
  function time(s, closing = false) {
    if (closing && s === "24:00") return DAY;
    if (typeof s !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s))
      fail("time", "Use a 24-hour clock in HH:MM format.", "请使用 24 小时制的 HH:MM 格式。");
    return 60 * Number(s.slice(0, 2)) + Number(s.slice(3));
  }
  function day(s) {
    if (typeof s !== "string" || !/^\d{4}-\d\d-\d\d$/.test(s) || s < firstDate || s > lastDate)
      fail("date", "Choose a date from 2020 through 2040.", "请选择 2020 年至 2040 年间的日期。");
    const d = Date.parse(s + "T00:00:00Z") / 60000;
    if (!Number.isFinite(d) || date(d) !== s)
      fail("date", "Choose a real date in YYYY-MM-DD format.", "请按 YYYY-MM-DD 填写有效日期。");
    return d;
  }
  function zoneKey(name) {
    if (typeof name !== "string" || !Object.hasOwn(db.zones, name))
      fail(
        "zone",
        "Choose a zone from the IANA list. Case matters.",
        "请从 IANA 时区列表中选择，注意大小写。",
      );
    return db.zones[name];
  }
  function validate(spec) {
    shape(spec, ["schema", "tzdb", "first", "at", "weeks", "duration", "flex", "fixed", "windows"]);
    if (spec.schema !== SCHEMA || spec.tzdb !== db.tzdb)
      fail(
        "version",
        "Use season-v1 settings with IANA " + db.tzdb + ".",
        "请使用对应 IANA " + db.tzdb + " 的 season-v1 设置。",
      );
    const start = day(spec.first);
    time(spec.at);
    if (!integer(spec.weeks, 1, 104) || date(start + (spec.weeks - 1) * WEEK) > lastDate)
      fail(
        "weeks",
        "Choose 1–104 weeks ending by December 2040.",
        "请选择 1–104 周，最后一场须在 2040 年底前。",
      );
    if (!integer(spec.duration, 1, 480))
      fail("duration", "Choose a duration of 1–480 whole minutes.", "时长须为 1–480 分钟的整数。");
    if (!integer(spec.flex, 0, 240) || spec.flex % STEP)
      fail(
        "flex",
        "Choose a multiple of 15 from 0 to 240 minutes.",
        "移动上限须为 0–240 分钟内的 15 的倍数。",
      );
    if (
      !Array.isArray(spec.fixed) ||
      spec.fixed.length > spec.weeks ||
      new Set(spec.fixed).size !== spec.fixed.length
    )
      fail("fixed", "Use each fixed date only once.", "每个锁定日期只能填写一次。");
    for (const s of spec.fixed) {
      const w = (day(s) - start) / WEEK;
      if (!integer(w, 0, spec.weeks - 1))
        fail(
          "fixed",
          "All fixed dates must match occurrences in the host zone.",
          "锁定日期必须与主持人时区内的场次日期对应。",
        );
    }
    if (!Array.isArray(spec.windows) || !integer(spec.windows.length, 1, 12))
      fail(
        "windows",
        "Use 1–12 availability windows, host first.",
        "请提供 1–12 个可用时段，第一行为主持人。",
      );
    for (const [i, w] of spec.windows.entries()) {
      try {
        shape(w, ["zone", "open", "close", "days"]);
        zoneKey(w.zone);
        if (time(w.open) >= time(w.close, true))
          fail(
            "window",
            "The window must end later on the same day. Use 24:00 for midnight.",
            "结束须晚于开始且在同一天，午夜可填 24:00。",
          );
        if (
          !Array.isArray(w.days) ||
          !integer(w.days.length, 1, 7) ||
          new Set(w.days).size !== w.days.length ||
          !w.days.every((n) => integer(n, 1, 7))
        )
          fail("days", "Select one or more local weekdays.", "请至少选一个当地星期。");
      } catch (e) {
        if (e.zh)
          fail(e.code, "Row " + (i + 1) + " · " + e.message, "第 " + (i + 1) + " 行 · " + e.zh);
        throw e;
      }
    }
    return {
      schema: SCHEMA,
      tzdb: db.tzdb,
      first: spec.first,
      at: spec.at,
      weeks: spec.weeks,
      duration: spec.duration,
      flex: spec.flex,
      fixed: [...spec.fixed].sort(),
      windows: spec.windows.map(({ zone, open, close, days }) => ({
        zone,
        open,
        close,
        days: [...days].sort((a, b) => a - b),
      })),
    };
  }
  const MAX_REVIEW = 128 * 1024;
  function readJSON(input, max) {
    if (
      typeof input !== "string" ||
      input.length > max ||
      new TextEncoder().encode(input).length > max
    )
      fail(
        "size",
        "The JSON file is too large for this input.",
        "JSON 文件超过当前输入的大小上限。",
      );
    const raw = input.replace(/^\uFEFF/, "");
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      fail("parse", "Choose a valid JSON file.", "请选择有效的 JSON 文件。");
    }
    // JSON.parse retains only the last copy of a duplicate member. Detect
    // duplicates in each object, including escaped spellings of the same key.
    const stack = [];
    for (const m of raw.matchAll(/[{}]|"(?:[^"\\]|\\.)*"\s*:?/g)) {
      if (m[0] === "{") stack.push(new Set());
      else if (m[0] === "}") stack.pop();
      else if (m[0].endsWith(":")) {
        const key = JSON.parse(m[0].slice(0, -1));
        if (stack.at(-1).has(key))
          fail("duplicate", "Remove duplicate JSON fields.", "请移除 JSON 中的重复字段。");
        stack.at(-1).add(key);
      }
    }
    return value;
  }
  function readSettings(input) {
    return validate(readJSON(input, MAX_BYTES));
  }
  function protectReview(spec, input) {
    const settings = validate(spec),
      x = readJSON(input, MAX_REVIEW);
    const invalid = () =>
      fail(
        "review",
        "Use an unmodified --no-topic JSON comparison with dates in 2020–2040.",
        "请使用未经改动的 --no-topic JSON 对比结果，日期须在 2020–2040 年内。",
      );
    if (!x || typeof x !== "object" || Object.hasOwn(x, "topic")) invalid();
    shape(x, ["before_anchor", "after_anchor", "changes", "shared_dates"]);
    const a = day(x.before_anchor),
      b = day(x.after_anchor),
      before = new Map(),
      after = new Map();
    if (
      !Array.isArray(x.changes) ||
      !integer(x.changes.length, 1, 300) ||
      !Array.isArray(x.shared_dates)
    )
      invalid();
    let prior = -3651;
    for (const r of x.changes) {
      shape(r, ["offset", "status", "before", "after"]);
      if (!integer(r.offset, prior + 1, 3650) || (r.before === null && r.after === null)) invalid();
      prior = r.offset;
      if (r.before !== null) {
        if (day(r.before) !== a + r.offset * DAY) invalid();
        before.set(r.before, r.offset);
      }
      if (r.after !== null) {
        if (day(r.after) !== b + r.offset * DAY) invalid();
        after.set(r.after, r.offset);
      }
      const status =
        r.before === null
          ? "added"
          : r.after === null
            ? "removed"
            : r.before === r.after
              ? "unchanged"
              : "moved";
      if (r.status !== status) invalid();
    }
    if (!integer(before.size, 1, 150) || !integer(after.size, 1, 150)) invalid();
    const shared = [...before.keys()].filter((d) => after.has(d) && before.get(d) !== after.get(d));
    if (shared.length !== x.shared_dates.length) invalid();
    x.shared_dates.forEach((r, i) => {
      shape(r, ["date", "before_offset", "after_offset"]);
      if (
        r.date !== shared[i] ||
        r.before_offset !== before.get(r.date) ||
        r.after_offset !== after.get(r.date)
      )
        invalid();
    });
    const start = day(settings.first);
    const matches = [...after.keys()].filter((d) =>
      integer((day(d) - start) / WEEK, 0, settings.weeks - 1),
    );
    if (!matches.length)
      fail(
        "overlap",
        "No revised date matches a host meeting. Open your weekly settings first.",
        "新排练日期没有与当前主持人日期重合。请先打开每周日程设置。",
      );
    const fixed = [...new Set([...settings.fixed, ...matches])].sort();
    return { settings: { ...settings, fixed }, matched: matches.length, revised: after.size };
  }
  function loadDocument(input, current) {
    const value = readJSON(input, MAX_REVIEW);
    return value && typeof value === "object" && Object.hasOwn(value, "changes")
      ? protectReview(current, input)
      : { settings: readSettings(input) };
  }
  function offset(id, t) {
    if (!integer(t, db.start, db.end - 1))
      fail("range", "Outside the bundled time range.", "时间超出内置时区表的范围。");
    const a = db.series[id];
    let lo = 0,
      hi = (a.length + 1) / 2;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (a[mid * 2 - 1] <= t) lo = mid;
      else hi = mid;
    }
    return a[2 * lo];
  }
  function resolve(id, local) {
    const list = [];
    for (const minutes of choices[id]) {
      const t = local - minutes;
      if (offset(id, t) === minutes) list.push(t);
    }
    return list.sort((a, b) => a - b);
  }
  function localTimes(zone, s, h) {
    return resolve(zoneKey(zone), day(s) + time(h)).map(iso);
  }
  function compile(w) {
    return { ...w, id: zoneKey(w.zone), left: time(w.open), right: time(w.close, true) };
  }
  function inspect(w, t, duration) {
    const before = offset(w.id, t),
      after = offset(w.id, t + duration);
    const a = t + before,
      b = t + duration + after;
    const d = Math.floor(a / DAY),
      weekday = daysOrder(d),
      next = (d + 1) * DAY;
    let issue = null,
      minutes = 0;
    if (before !== after) issue = "clock";
    else if (b > next) issue = "midnight";
    else if (!w.days.includes(weekday)) issue = "closed";
    else {
      const early = Math.max(0, w.left - (a % DAY)),
        late = Math.max(0, b - d * DAY - w.right);
      if (early || late) {
        issue = early && late ? "both" : early ? "early" : "late";
        minutes = early + late;
      }
    }
    return { start: a, end: b, offset: before, endOffset: after, weekday, issue, minutes };
  }
  function place(w, t, duration) {
    const p = inspect(w, t, duration);
    return {
      date: date(p.start),
      time: tod(p.start),
      endDate: date(p.end),
      endTime: tod(p.end),
      utcOffset: p.offset,
      endOffset: p.endOffset,
      weekday: p.weekday,
      issue: p.issue,
      minutes: p.minutes,
    };
  }
  // The host day stays fixed. A missing or repeated local clock value has no unique UTC start.
  function slots(setup, windows, i) {
    const d = day(setup.first) + WEEK * i,
      label = date(d),
      base = time(setup.at);
    const fixed = setup.fixed.includes(label),
      max = fixed ? 0 : setup.flex;
    const candidates = [];
    for (let shift = 0 - max; shift <= max; shift += STEP) {
      if (base + shift < 0 || base + shift >= DAY) continue;
      const times = resolve(windows[0].id, d + base + shift);
      if (times.length !== 1) {
        if (shift !== 0) continue;
        if (times.length === 0)
          fail(
            "gap",
            label + " · The original host time does not exist. Choose another start.",
            label + " · 主持人原定时刻因调钟跳过，请改用其他时刻。",
          );
        fail(
          "fold",
          label + " · The original host time occurs twice. Choose another start.",
          label + " · 主持人原定时刻因调钟出现两次，请改用其他时刻。",
        );
      }
      const utc = times[0];
      const misses = windows.reduce(
        (n, w) => n + Number(inspect(w, utc, setup.duration).issue !== null),
        0,
      );
      candidates.push({ shift, utc, misses });
    }
    return { date: label, fixed, candidates, original: candidates.find((c) => c.shift === 0) };
  }

  const criteria = ["conflicts", "misses", "moves", "minutes", "ranges"];
  function wins(a, b) {
    if (!b) return true;
    for (const k of criteria) if (a[k] !== b[k]) return a[k] < b[k];
    return false;
  }
  // For the capped problem, a prefix only needs its last shift and number
  // of ranges. For the unrestricted problem the last shift alone suffices.
  function optimize(grid, cap) {
    const zero = {
      conflicts: 0,
      misses: 0,
      moves: 0,
      minutes: 0,
      ranges: 0,
      shift: 0,
      parent: null,
    };
    let last = [zero];
    for (const week of grid) {
      const next = new Map();
      for (const entry of week.candidates) {
        const { shift, misses } = entry,
          moved = Number(shift !== 0);
        for (const prior of last) {
          const ranges = prior.ranges + Number(moved && prior.shift !== shift);
          if (cap !== null && ranges > cap) continue;
          // Shifts are in [-240,240]. Each range count gets a disjoint interval.
          const key = cap === null ? shift : shift + 512 * ranges;
          const state = {
            conflicts: prior.conflicts + Number(misses > 0),
            misses: prior.misses + misses,
            moves: prior.moves + moved,
            minutes: prior.minutes + Math.abs(shift),
            ranges,
            shift,
            parent: prior,
          };
          if (wins(state, next.get(key))) next.set(key, state);
        }
      }
      last = [...next.values()];
    }
    function atMost(limit) {
      let best = null;
      for (const state of last)
        if ((limit === null || state.ranges <= limit) && wins(state, best)) best = state;
      const shifts = [];
      for (let p = best; p.parent; p = p.parent) shifts.push(p.shift);
      return {
        limit,
        ...Object.fromEntries(criteria.map((k) => [k, best[k]])),
        shifts: shifts.reverse(),
      };
    }
    return cap === null ? atMost(null) : Array.from({ length: cap + 1 }, (_, j) => atMost(j));
  }
  function fixedUtc(grid, windows, duration) {
    let conflicts = 0,
      misses = 0,
      moves = 0;
    // Reference only. Ignore caps, pins, flex and day constraints on the move.
    for (const [i, week] of grid.entries()) {
      const t = grid[0].original.utc + i * WEEK;
      const bad = windows.filter((w) => inspect(w, t, duration).issue !== null).length;
      conflicts += Number(bad > 0);
      misses += bad;
      moves += Number(t !== week.original.utc);
    }
    return { moves, conflicts, misses };
  }
  function solve(spec) {
    const settings = validate(spec);
    const windows = settings.windows.map(compile);
    const grid = Array.from({ length: settings.weeks }, (_, i) => slots(settings, windows, i));
    const best = optimize(grid, null);
    const capped = optimize(grid, Math.min(LIMIT, settings.weeks));
    const reference = fixedUtc(grid, windows, settings.duration);
    return { settings, grid, windows, best, capped, reference };
  }
  function option(engine, limit = null) {
    if (limit === null) return engine.best;
    if (!integer(limit, 0, LIMIT))
      fail("limit", "Use a limit of 0–6 or auto.", "调整段数上限可选 0–6 或自动。");
    return engine.capped[Math.min(limit, engine.capped.length - 1)];
  }
  function counts(engine, limit = null) {
    const { settings, capped, reference } = engine;
    const base = capped[0],
      pick = option(engine, limit);
    return {
      schema: "rehearsal-delta/counts-v1",
      tzdb: db.tzdb,
      weeks: settings.weeks,
      windows: settings.windows.length,
      fixed: settings.fixed.length,
      originalConflicts: base.conflicts,
      originalMisses: base.misses,
      limit,
      ...Object.fromEntries(criteria.map((k) => [k, pick[k]])),
      originallyClearMoved: engine.grid.filter((w, i) => !w.original.misses && pick.shifts[i] !== 0)
        .length,
      unavoidableConflicts: engine.best.conflicts,
      firstUtcReference: { ...reference },
    };
  }
  function details(engine, limit = null) {
    const { settings, windows, grid } = engine;
    const pick = option(engine, limit);
    const ranges = [];
    const weeks = grid.map((w, i) => {
      const shift = pick.shifts[i],
        entry = w.candidates.find((c) => c.shift === shift);
      if (shift !== 0) {
        if (i > 0 && pick.shifts[i - 1] === shift) {
          ranges.at(-1).to = w.date;
          ranges.at(-1).count++;
        } else
          ranges.push({
            from: w.date,
            to: w.date,
            count: 1,
            shift,
            time: tod(time(settings.at) + shift),
          });
      }
      const locations = windows.map((loc) => ({
        zone: loc.zone,
        before: place(loc, w.original.utc, settings.duration),
        after: place(loc, entry.utc, settings.duration),
      }));
      return {
        index: i + 1,
        date: w.date,
        fixed: w.fixed,
        shift,
        misses: entry.misses,
        originalMisses: w.original.misses,
        feasible: w.candidates.filter((c) => !c.misses).map((c) => c.shift),
        beforeUtc: iso(w.original.utc),
        startUtc: iso(entry.utc),
        endUtc: iso(entry.utc + settings.duration),
        locations,
      };
    });
    return {
      schema: "rehearsal-delta/plan-v1",
      settings,
      summary: counts(engine, limit),
      ranges,
      weeks,
    };
  }
  const reasons = {
    early: ["Starts too early", "开始太早"],
    late: ["Ends too late", "结束太晚"],
    both: ["Needs a wider window", "时段过短"],
    midnight: ["Spans two dates", "跨过午夜"],
    closed: ["Day off", "当天不可用"],
    clock: ["Clock changes", "跨越调钟时刻"],
  };
  function reason(p, zh = false) {
    if (!p.issue) return zh ? "合适" : "Fits";
    return (
      reasons[p.issue][Number(zh)] + (p.minutes ? " · " + p.minutes + (zh ? " 分钟" : " min") : "")
    );
  }
  function interval(p, base) {
    const dayNote = base === p.date ? "" : p.date + " ";
    const end =
      p.endDate === p.date
        ? p.endTime
        : p.endTime === "00:00"
          ? "24:00"
          : p.endDate + " " + p.endTime;
    if (p.utcOffset !== p.endOffset)
      return (
        dayNote +
        p.time +
        " " +
        utcLabel(p.utcOffset) +
        " → " +
        p.endDate +
        " " +
        p.endTime +
        " " +
        utcLabel(p.endOffset)
      );
    return dayNote + p.time + "–" + end + " " + utcLabel(p.utcOffset);
  }
  function markdown(plan, zh = false) {
    const { summary: s, settings, weeks } = plan;
    const say = (a, b) => (zh ? b : a);
    const lines = [
      say("# Weekly schedule review", "# 每周日程核对"),
      "",
      settings.windows[0].zone +
        " · " +
        settings.first +
        " → " +
        weeks.at(-1).date +
        " · " +
        settings.at +
        " · " +
        settings.duration +
        say(" min", " 分钟"),
      "",
      say("Conflicting weeks", "有冲突的周数") + " " + s.originalConflicts + " → " + s.conflicts,
      "",
      say("Moved", "移动") +
        " " +
        s.moves +
        " / " +
        s.weeks +
        " · " +
        say("Ranges", "调整段数") +
        " " +
        s.ranges +
        " · " +
        "IANA" +
        " " +
        s.tzdb,
      "",
    ];
    if (s.conflicts)
      lines.push(
        say("**Unresolved conflicts. Do not import this plan.**", "**仍有冲突，请勿导入。**"),
        "",
      );
    if (!s.moves && !s.conflicts)
      lines.push(say("Keep all starts unchanged.", "所有场次可照常进行。"), "");
    for (const w of weeks) {
      if (!w.shift && !w.misses) continue;
      const pin = w.fixed ? say(" · Fixed", " · 已锁定") : "";
      const status = w.misses ? say(" · Conflict", " · 冲突") : "";
      lines.push("- [ ] " + w.date + " · " + signed(w.shift) + say(" min", " 分钟") + pin + status);
      for (const row of w.locations) {
        lines.push(
          "  - " +
            row.zone +
            " · " +
            interval(row.before, w.date) +
            (w.shift ? " → " + interval(row.after, w.date) : "") +
            " · " +
            reason(row.after, zh),
        );
      }
    }
    lines.push(
      "",
      say(
        "Review locally. Dates and zones can identify your schedule.",
        "请先在本地核对。日期与时区可能透露行程。",
      ),
      "",
    );
    return lines.join("\n");
  }
  function calendar(engine, limit, nonce, stamp = new Date()) {
    const plan = details(engine, limit);
    if (plan.summary.conflicts)
      fail(
        "unresolved",
        "Resolve all conflicts before saving a calendar.",
        "请先解决全部冲突再保存日历。",
      );
    if (
      typeof nonce !== "string" ||
      !/^[a-f0-9]{32}$/.test(nonce) ||
      !(stamp instanceof Date) ||
      !Number.isFinite(+stamp) ||
      !integer(stamp.getUTCFullYear(), 1, 9999)
    )
      fail("id", "Cannot make a stamp or unique ID.", "无法生成时间戳或唯一标识。");
    const compact = (x) => x.replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Rehearsal Delta//Schedule preview 1//EN",
      "CALSCALE:GREGORIAN",
    ];
    for (const w of plan.weeks) {
      lines.push(
        "BEGIN:VEVENT",
        "UID:" + nonce + "-" + w.index + "@rehearsal-delta.invalid",
        "DTSTAMP:" + compact(stamp.toISOString()),
        "DTSTART:" + compact(w.startUtc),
        "DTEND:" + compact(w.endUtc),
        "SUMMARY:Schedule preview" + (w.shift ? " (moved)" : ""),
        "TRANSP:TRANSPARENT",
        "END:VEVENT",
      );
    }
    lines.push("END:VCALENDAR", "");
    return lines.join("\r\n");
  }
  return {
    SCHEMA,
    MAX_BYTES,
    MAX_REVIEW,
    protectReview,
    loadDocument,
    tzdb: db.tzdb,
    zones,
    STEP,
    LIMIT,
    firstDate,
    lastDate,
    readSettings,
    validate,
    localTimes,
    solve,
    counts,
    details,
    reason,
    interval,
    signed,
    clock,
    utcLabel,
    prettyZone,
    calendar,
    markdown,
    option,
    day,
    date,
    time,
    offsetAt: (name, utcMinute) => offset(zoneKey(name), utcMinute),
  };
}
if (typeof module === "object" && module.exports)
  module.exports = createPlanner(require("./zones.json"));
