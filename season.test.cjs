"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const P = require("./src/season.js");
const W = require("./src/weekly.js");
const cli = require("./season.cjs");
const example = require("./examples/season.json");
const read = (f) => fs.readFileSync(path.join(__dirname, f), "utf8").replaceAll("\r\n", "\n");
const template = read("examples/weekly.ics");
const base = P.solve(example);
const all = [1, 2, 3, 4, 5, 6, 7];
const win = (zone, open = "00:00", close = "24:00", days = all) => ({ zone, open, close, days });
const spec = (fields = {}) => ({ ...example, weeks: 1, windows: [win("UTC")], ...fields });
const id = "a8".repeat(16),
  stamp = new Date("2026-12-01T12:30:00Z");
const code = (s) => (e) => e.code === s && typeof e.zh === "string";
const costs = (r) => [r.conflicts, r.misses, r.moves, r.minutes, r.ranges];

test("Across two clock-change gaps the original series misses three Mondays", () => {
  assert.deepEqual(costs(base.capped[0]), [3, 3, 0, 0, 0]);
  assert.deepEqual(
    base.grid.filter((w) => w.original.misses).map((w) => w.date),
    ["2027-03-15", "2027-03-22", "2027-11-01"],
  );
  assert.deepEqual(base.reference, { conflicts: 0, misses: 0, moves: 34 });
});
test("Unrestricted moves only the three weeks that need it", () => {
  const r = P.details(base);
  assert.deepEqual(costs(r.summary), [0, 0, 3, 180, 2]);
  assert.deepEqual(r.weeks[2].feasible, [60]);
  assert.equal(r.weeks[2].locations[1].before.issue, "early");
  assert.equal(r.weeks[2].locations[1].after.time, "14:00");
  assert.equal(r.weeks[2].locations[2].after.endTime, "20:30");
  assert.deepEqual(
    r.ranges.map((x) => [x.from, x.to, x.count, x.shift]),
    [
      ["2027-03-15", "2027-03-22", 2, 60],
      ["2027-11-01", "2027-11-01", 1, 60],
    ],
  );
  assert.deepEqual(costs(base.best), costs(base.capped[2]));
});
test("A single range has to bridge 31 otherwise clear meetings", () => {
  const r = P.details(base, 1);
  assert.deepEqual(costs(r.summary), [0, 0, 34, 2040, 1]);
  assert.equal(r.summary.originallyClearMoved, 31);
  assert.deepEqual(r.ranges, [
    { from: "2027-03-15", to: "2027-11-01", shift: 60, count: 34, time: "10:00" },
  ]);
  assert.equal(new Set(r.weeks.map((w) => w.startUtc.slice(11))).size, 1);
});
test("An unchanged week ends a range, including an intervening pin", () => {
  const s = P.solve({ ...example, fixed: ["2027-06-07"] });
  assert.deepEqual(costs(P.counts(s, 1)), [1, 1, 2, 120, 1]);
  assert.equal(P.counts(s).moves, 3);
  assert.equal(P.counts(s, 1).unavoidableConflicts, 0);
  assert.equal(P.details(s, 1).weeks[35].misses, 1);
});
test("A pin cannot be relaxed to hide an impossible date", () => {
  const s = P.solve({ ...example, fixed: ["2027-03-15"] });
  assert.equal(P.counts(s).unavoidableConflicts, 1);
  assert.deepEqual(costs(P.counts(s)), [1, 1, 2, 120, 2]);
  assert.equal(P.details(s).weeks[2].shift, 0);
  assert.throws(() => P.calendar(s, null, id, stamp), code("unresolved"));
});
test("Use the time database bundled in this source tree", () => {
  assert.equal(P.tzdb, "2026f");
  assert.equal(P.zones.length, 597);
  for (const z of [
    "Factory",
    "__proto__",
    "toString",
    "Asia/Shanghai ",
    "america/New_York",
    null,
    {},
  ])
    assert.throws(() => P.localTimes(z, "2027-03-01", "09:00"), code("zone"));
  assert.deepEqual(P.localTimes("Asia/Kathmandu", "2027-03-01", "19:45"), [
    "2027-03-01T14:00:00.000Z",
  ]);
  assert.deepEqual(P.localTimes("Pacific/Chatham", "2027-02-01", "14:00"), [
    "2027-02-01T00:15:00.000Z",
  ]);
  assert.equal(P.utcLabel(-210), "UTC-03:30");
  assert.equal(P.utcLabel(345), "UTC+05:45");
});
test("The New York spring jump is a gap and November is a fold", () => {
  const zone = "America/New_York";
  assert.deepEqual(P.localTimes(zone, "2027-03-14", "02:30"), []);
  assert.deepEqual(P.localTimes(zone, "2027-11-07", "01:30"), [
    "2027-11-07T05:30:00.000Z",
    "2027-11-07T06:30:00.000Z",
  ]);
  for (const [first, at, error] of [
    ["2027-03-14", "02:00", "gap"],
    ["2027-11-07", "01:45", "fold"],
  ]) {
    assert.throws(() => P.solve(spec({ first, at, windows: [win(zone)] })), code(error));
  }
});
test("Sub-hour gaps and folds in Lord Howe", () => {
  const z = "Australia/Lord_Howe";
  assert.deepEqual(P.localTimes(z, "2027-10-03", "02:10"), []);
  assert.deepEqual(P.localTimes(z, "2027-04-04", "01:45"), [
    "2027-04-03T14:45:00.000Z",
    "2027-04-03T15:15:00.000Z",
  ]);
});
test("Temporary clock changes apply even with equal offsets at both ends of a season", () => {
  const a = P.details(
    P.solve(
      spec({
        first: "2025-02-03",
        weeks: 12,
        windows: [win("UTC"), win("Africa/Casablanca", "10:00", "12:00")],
      }),
    ),
  );
  assert.deepEqual(
    a.weeks.map((w) => w.locations[1].before.utcOffset),
    [60, 60, 60, 0, 0, 0, 0, 0, 0, 60, 60, 60],
  );
  assert.equal(a.summary.moves, 6);
});
test("Windows use each attendee's local day on opposite sides of midnight", () => {
  const r = P.details(
    P.solve(
      spec({
        first: "2027-03-01",
        at: "00:15",
        windows: [win("Asia/Tokyo"), win("America/Los_Angeles", "06:00", "09:00", [7])],
      }),
    ),
  );
  assert.equal(r.summary.conflicts, 0);
  assert.equal(r.weeks[0].locations[1].before.date, "2027-02-28");
  assert.equal(r.weeks[0].locations[1].before.weekday, 7);
  assert.match(P.markdown({ ...r, weeks: [{ ...r.weeks[0], shift: 15 }] }), /2027-02-28/);
});
test("Local days off remain conflicts even with matching clocks", () => {
  const r = P.details(
    P.solve(spec({ windows: [win("UTC"), win("Etc/UTC", "00:00", "24:00", [2])] })),
  );
  assert.equal(r.weeks[0].locations[1].after.issue, "closed");
  assert.equal(r.summary.moves, 0);
});
test("Meeting may end exactly at midnight. Later is a conflict", () => {
  const a = P.details(P.solve(spec({ at: "23:15", flex: 0 })));
  assert.equal(a.summary.conflicts, 0);
  assert.match(P.interval(a.weeks[0].locations[0].after, a.weeks[0].date), /24:00/);
  const b = P.details(P.solve(spec({ at: "23:16", flex: 0 })));
  assert.equal(b.weeks[0].locations[0].after.issue, "midnight");
  assert.equal(b.weeks[0].locations[0].after.endTime, "00:01");
});
test("Day-changing moves and non-unique replacement clocks are excluded", () => {
  const a = P.solve(spec({ at: "00:15", flex: 240 }));
  assert.equal(a.grid[0].candidates[0].shift, -15);
  const b = P.solve(spec({ at: "01:45", first: "2027-03-14", windows: [win("America/New_York")] }));
  assert.equal(
    b.grid[0].candidates.some((c) => c.shift >= 15 && c.shift < 75),
    false,
  );
  assert.equal(b.grid[0].original.misses, 1);
});
test("Elapsed duration crossing any clock change is a conflict", () => {
  const a = P.details(
    P.solve(
      spec({
        first: "2027-03-14",
        at: "06:30",
        flex: 0,
        windows: [win("UTC"), win("America/New_York")],
      }),
    ),
  );
  const w = a.weeks[0].locations[1].after;
  assert.equal(w.issue, "clock");
  assert.equal(w.endTime, "03:15");
  assert.equal(w.endOffset - w.utcOffset, 60);
  assert.match(P.interval(w, w.date), /UTC-05:00 → .*UTC-04:00/);
});
test("Shifts are relative to the original host minute, including odd starts", () => {
  const r = P.details(P.solve(spec({ at: "09:07", windows: [win("UTC", "09:15", "10:15")] })));
  assert.equal(r.ranges[0].time, "09:22");
  assert.equal(r.weeks[0].shift, 15);
  const q = P.details(P.solve(spec({ at: "09:44", windows: [win("UTC", "09:00", "10:00")] })));
  assert.equal(q.ranges[0].time, "09:14");
  assert.equal(q.weeks[0].shift, -30);
});
test("Minimize unmet windows before total moves when no start satisfies all", () => {
  const r = P.details(
    P.solve(
      spec({
        windows: [
          win("UTC", "09:00", "09:45"),
          win("UTC", "09:15", "10:00"),
          win("UTC", "09:15", "10:00"),
        ],
      }),
    ),
  );
  assert.deepEqual(costs(r.summary), [1, 1, 1, 15, 1]);
  assert.equal(r.weeks[0].locations[0].after.issue, "late");
  assert.equal(P.reason(r.weeks[0].locations[0].after), "Ends too late · 15 min");
});
test("Window short on both sides reports the required extensions", () => {
  const cfg = spec({ flex: 0, windows: [win("UTC", "09:15", "09:30")] });
  const w = P.details(P.solve(cfg)).weeks[0].locations[0].after;
  assert.equal(w.issue, "both");
  assert.equal(w.minutes, 30);
  assert.match(P.reason(w, true), /30 分钟/);
});
test("Model is independent from the mutable input. Fixed dates canonicalize", () => {
  const local = structuredClone(example);
  local.fixed = ["2027-03-22", "2027-03-08"];
  const saved = P.solve(local);
  local.windows[0].days.length = 0;
  local.fixed[0] = null;
  assert.deepEqual(saved.settings.fixed, ["2027-03-08", "2027-03-22"]);
  assert.deepEqual(saved.settings.windows[0].days, [1, 2, 3, 4, 5]);
  assert.deepEqual(P.readSettings("\uFEFF" + JSON.stringify(saved.settings)), saved.settings);
});
test("Dates, counts, clock spellings, shape and IANA release are strict", () => {
  for (const fields of [
    { first: "2027-02-29" },
    { first: "2020-00-27" },
    { first: "2019-12-31" },
    { first: "2040-12-25" },
    { schema: "v1" },
    { tzdb: "other" },
    { at: "9:00" },
    { at: "09:60" },
    { at: "24:00" },
    { at: 9 },
    { duration: 0 },
    { duration: 481 },
    { duration: 30.25 },
    { weeks: 0 },
    { weeks: "1" },
    { weeks: 105 },
    { flex: -15 },
    { flex: 7 },
    { flex: 255 },
    { extra: true },
    { fixed: ["2027-03-02"] },
    { fixed: ["2027-03-01", "2027-03-01"] },
    { fixed: ["2027-11-22"] },
    { windows: [] },
    { windows: [win("UTC", "23:00", "00:00")] },
    { windows: [win("UTC", "24:00")] },
    { windows: [win("UTC", "00:00", "24:00", [1, 1])] },
    { windows: [win("UTC", "00:00", "24:00", [])] },
    { windows: [win("UTC", "00:00", "24:00", [0])] },
    { windows: new Array(13).fill(win("UTC")) },
  ])
    assert.throws(
      () => P.solve({ ...example, ...fields }),
      (e) => !!e.zh,
    );
  for (const n of [-1, 7, "2", NaN, 1.5]) assert.throws(() => P.counts(base, n), code("limit"));
  assert.throws(() => P.readSettings("{bad}"), code("parse"));
  assert.throws(() => P.readSettings("漢".repeat(12000)), code("size"));
  assert.equal(
    P.solve(
      spec({ first: "2040-12-31", at: "23:59", duration: 1, windows: [win("Pacific/Pago_Pago")] }),
    ).best.conflicts,
    0,
  );
});
test("Counts omit zone names and calendar dates", () => {
  const text = JSON.stringify(P.counts(base));
  for (const bad of ["2027", "New_York", "London", "Kathmandu", "09:00", "UTC+"])
    assert.equal(text.includes(bad), false);
});
test("Checklist lists changed weeks only, with both clocks", () => {
  const text = P.markdown(P.details(base));
  assert.equal(text.match(/- \[ \]/g).length, 3);
  assert.doesNotMatch(text, /2027-05-17/);
  assert.match(text, /13:00–13:45 UTC\+00:00 → 14:00–14:45 UTC\+00:00/);
  assert.match(P.markdown(P.details(base, 0), true), /仍有冲突/);
});
test("Finite preview contains no invitation, original metadata, local ID or recurrence rule", () => {
  const text = P.calendar(base, null, id, stamp);
  const lines = text.split("\r\n");
  assert.ok(lines.every((s) => Buffer.byteLength(s) <= 75 && !/[\n\r]/.test(s)));
  assert.equal(lines.pop(), "");
  for (const f of ["BEGIN:VEVENT", "END:VEVENT", "TRANSP:TRANSPARENT", "DTSTAMP:20261201T123000Z"])
    assert.equal(lines.filter((s) => s === f).length, 38);
  assert.equal(new Set(lines.filter((s) => s.startsWith("UID:"))).size, 38);
  assert.equal(lines.filter((s) => s.includes("(moved)")).length, 3);
  assert.ok(lines.includes("DTSTART:20270315T140000Z"));
  assert.ok(lines.includes("DTEND:20270315T144500Z"));
  assert.doesNotMatch(text, /METHOD|RRULE|ATTENDEE|ORGANIZER|ALARM|TZID|London/);
  assert.throws(() => P.calendar(base, 0, id, stamp), code("unresolved"));
  assert.throws(() => P.calendar(base, null, id + "\r\n", stamp), code("id"));
  assert.throws(() => P.calendar(base, null, id, new Date(NaN)), code("id"));
});

test("A private weekly series yields only a host, starting pattern and duration", () => {
  const source = template
    .replace("SUMMARY:", "ATTENDEE:mailto:private@example.invalid\nSUMMARY:Private")
    .replace(
      "END:VEVENT",
      "BEGIN:VALARM\nACTION:DISPLAY\nTRIGGER:-PT15M\nDESCRIPTION:Private\nEND:VALARM\nEND:VEVENT",
    );
  const d = W.extract("\uFEFF" + source);
  assert.deepEqual(d.settings, { ...example, windows: [win("America/New_York")] });
  assert.equal(d.embeddedZones, 0);
  assert.doesNotMatch(JSON.stringify(d), /example\.invalid|Private|Studio|VALARM/);
  const zone = source.replace(
    "BEGIN:VEVENT",
    "BEGIN:VTIMEZONE\nTZID:America/New_York\nBEGIN:DAYLIGHT\nRRULE:FREQ=YEARLY\nEND:DAYLIGHT\nEND:VTIMEZONE\nBEGIN:VEVENT",
  );
  assert.equal(W.extract(zone).embeddedZones, 1);
});
test("Quoted IANA zones, line folds and a duration form equivalent templates", () => {
  const s = template
    .replace("DTEND;TZID=America/New_York:20270301T094500", "DURATION:PT45M")
    .replace("TZID=America/New_York", 'VALUE=DATE-TIME;TZID="America/New_York"')
    .replace("COUNT=38", "INTERVAL=1;\n\tWKST=SU;COUNT=38");
  assert.deepEqual(W.extract(s.replaceAll("\n", "\r\n")), W.extract(template));
});
test("UTC UNTIL is inclusive across clock changes", () => {
  const t = (s) => W.extract(template.replace("COUNT=38", "UNTIL=" + s)).settings.weeks;
  assert.equal(t("20270315T125959Z"), 2);
  assert.equal(t("20270315T130000Z"), 3);
  assert.equal(t("20271115T140000Z"), 38);
  assert.throws(() => t("20270301T135959Z"), code("recurrence"));
});
test("UTC template accepts a leap day and an end on the next day", () => {
  const x = template
    .replace(";TZID=America/New_York:20270301T090000", ":20280229T234500Z")
    .replace(";TZID=America/New_York:20270301T094500", ":20280301T003000Z")
    .replace("MO;COUNT", "TU;COUNT");
  const s = W.extract(x).settings;
  assert.equal(s.first, "2028-02-29");
  assert.equal(s.duration, 45);
  assert.equal(s.windows[0].zone, "UTC");
});
test("Unsupported recurrences, floating times, extra fields and malformed input fail closed", () => {
  for (const [a, b] of [
    ["COUNT=38", "COUNT=0"],
    ["COUNT=38", "COUNT=105"],
    ["COUNT=38", "INTERVAL=2;COUNT=38"],
    ["COUNT=38", "COUNT=3;UNTIL=20270405T150000Z"],
    ["COUNT=38", "UNTIL=20270405"],
    ["COUNT=38", "WKST=MO"],
    ["COUNT=38", "COUNT=1;COUNT=3"],
    ["FREQ=WEEKLY", "FREQ=MONTHLY"],
    ["BYDAY=MO", "BYDAY=TU"],
    ["BYDAY=MO", "BYDAY=MO,TU"],
    ["BEGIN:VEVENT", "METHOD:CANCEL\nBEGIN:VEVENT"],
    ["BEGIN:VEVENT", "BEGIN:VEVENT\nSTATUS:CANCELLED"],
    ["BEGIN:VEVENT", "BEGIN:VEVENT\nEXDATE:20270308T140000Z"],
    ["BEGIN:VEVENT", "BEGIN:VEVENT\nRDATE:20270308T140000Z"],
    ["BEGIN:VEVENT", "BEGIN:VEVENT\nRECURRENCE-ID:20270308T140000Z"],
    ["RRULE:", "RRULE:COUNT=1\nRRULE:"],
    [";TZID=America/New_York", ""],
    [";TZID=America/New_York", ";TZID=Private/Zone"],
    ["T090000", "T090001"],
    ["T090000", "T090000Z"],
    ["T094500", "T094500\nDURATION:PT45M"],
    ["T094500", "T085900"],
    ["END:VEVENT", "END:VEVENT\nBEGIN:VEVENT\nEND:VEVENT"],
    ["END:VCALENDAR", ""],
    ["VERSION:2.0", "VERSION:1.0"],
    ["SUMMARY:", "SUMMARY:\u0000"],
    ["SUMMARY:", "SUMMARY:\rBad"],
    ["CALSCALE:GREGORIAN", "CALSCALE:LUNAR"],
  ])
    assert.throws(
      () => W.extract(template.replace(a, b)),
      (e) => !!e.zh,
      a + " / " + b,
    );
  assert.throws(() => W.extract(template + template), code("weekly"));
  assert.throws(() => W.extract("A".repeat(W.MAX_BYTES + 1)), code("size"));
});
test("An occurrence in a gap is refused even when the first one exists", () => {
  const text = template
    .replace("20270301T090000", "20270307T023000")
    .replace("20270301T094500", "20270307T031500")
    .replace("BYDAY=MO", "BYDAY=SU");
  assert.throws(() => W.extract(text), code("date"));
});
test("Exhaustive enumeration agrees in every small week-by-week search", () => {
  let seed = 20110719;
  const rnd = (n) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
  const better = (x, y) => {
    if (!y) return true;
    for (let k = 0; k < 5; k++) if (x[k] !== y[k]) return x[k] < y[k];
    return false;
  };
  let paths = 0;
  for (let i = 0; i < 60; i++) {
    const first = i % 2 ? "2027-03-01" : "2027-10-18";
    const days = [1, 2, 3, 4, 5];
    const windows = [
      win("America/New_York"),
      win("Europe/London", P.clock(13 * 60 + 15 * rnd(7)), P.clock(15 * 60 + 15 * rnd(4)), days),
      win("Asia/Kathmandu", P.clock(18 * 60 + 15 * rnd(6)), P.clock(20 * 60 + 15 * rnd(5)), days),
    ];
    const e = P.solve({
      ...example,
      first,
      weeks: 5,
      flex: 30,
      duration: 15 * (1 + rnd(4)),
      windows,
      fixed: i % 5 === 0 ? [P.date(P.day(first) + 20160)] : [],
    });
    const optima = new Array(6);
    function walk(w, prior, cost) {
      if (w === 5) {
        paths++;
        for (let j = cost[4]; j <= 5; j++) if (better(cost, optima[j])) optima[j] = cost;
        return;
      }
      for (const { shift, misses } of e.grid[w].candidates) {
        walk(w + 1, shift, [
          cost[0] + Number(misses > 0),
          cost[1] + misses,
          cost[2] + Number(shift !== 0),
          cost[3] + Math.abs(shift),
          cost[4] + Number(shift !== 0 && prior !== shift),
        ]);
      }
    }
    walk(0, 0, [0, 0, 0, 0, 0]);
    assert.deepEqual(costs(e.best), optima[5]);
    for (let j = 0; j <= 5; j++) assert.deepEqual(costs(e.capped[j]), optima[j]);
  }
  assert.equal(paths, 157500);
});
test("CLI validates mutually exclusive or dangerous file options", () => {
  for (const argv of [
    [],
    ["-x"],
    ["a", "b"],
    ["--limit", "7", "a"],
    ["--limit", "-2", "a"],
    ["--limit", "a"],
    ["a", "--calendar", "a.json"],
    ["a", "--template", "--counts"],
    ["a", "--details", "--markdown"],
    ["a", "--counts", "--counts"],
    ["a", "--calendar", "--help.ics"],
  ])
    assert.throws(() => cli.parse(argv), code("usage"));
  assert.equal(cli.parse(["--limit", "0", "--", "-schedule.json"]).limit, 0);
});
const run = (...args) =>
  spawnSync(process.execPath, ["season.cjs", ...args], { cwd: __dirname, encoding: "utf8" });
test("CLI prints valid JSON even when a check fails", () => {
  const r = run("examples/season.json", "--limit", "0", "--check", "--counts");
  assert.equal(r.status, 1);
  assert.deepEqual(JSON.parse(r.stdout), P.counts(base, 0));
  const v = run("examples/season.json", "--details", "--limit", "1", "--check");
  assert.equal(v.status, 0);
  assert.deepEqual(JSON.parse(v.stdout), P.details(base, 1));
  const j = run("examples/weekly.ics", "--template");
  assert.equal(j.status, 0);
  assert.deepEqual(JSON.parse(j.stdout), W.extract(template).settings);
  assert.doesNotMatch(j.stderr, /Studio|weekly\.ics/);
  const md = run("examples/season.json", "--markdown", "--zh");
  assert.equal(md.status, 0);
  assert.equal(md.stdout, P.markdown(P.details(base), true));
});
test("CLI never overwrites existing calendars or exposes raw input errors", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "weekly-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filename = path.join(dir, "PRIVATE.ics");
  const argv = ["examples/season.json", "--calendar", filename];
  assert.equal(run(...argv, "--limit", "0").status, 1);
  assert.ok(!fs.existsSync(filename));
  const ok = run(...argv);
  assert.equal(ok.status, 0);
  const copy = fs.readFileSync(filename, "utf8");
  const again = run(...argv);
  assert.equal(again.status, 2);
  assert.doesNotMatch(again.stderr, /PRIVATE/);
  assert.equal(fs.readFileSync(filename, "utf8"), copy);
  const bad = path.join(dir, "PRIVATE.json");
  for (const data of ['{"secret":', Buffer.from([0xff, 0x01]), "x".repeat(P.MAX_BYTES + 1)]) {
    fs.writeFileSync(bad, data);
    const r = run(bad, "--counts");
    assert.equal(r.status, 2);
    assert.doesNotMatch(r.stderr, /PRIVATE|secret|stack/);
    assert.equal(r.stdout, "");
  }
});
test("Browser bundle is reproducible with a hash-pinned script and style", () => {
  const html = require("./build.cjs")();
  assert.equal(html, read("index.html"));
  for (const tag of ["style", "script"]) {
    const body = html.split("<" + tag + ">")[1].split("</" + tag + ">")[0];
    const hash = createHash("sha256").update(body).digest("base64");
    assert.ok(html.includes(tag + "-src 'sha256-" + hash + "'"));
  }
  assert.match(html, /connect-src 'none'/);
  assert.doesNotMatch(html, /unsafe-inline|unsafe-eval|<script src=/);
});

test("A title-free Review Calendar comparison protects only revised dates on the host weekday", () => {
  const raw = read("examples/changes.json"),
    sundays = require("./examples/sundays.json");
  const lock = P.protectReview(sundays, raw);
  assert.deepEqual(lock, P.loadDocument(raw, sundays));
  assert.equal(lock.matched, 2);
  assert.equal(lock.revised, 3);
  assert.deepEqual(lock.settings.fixed, ["2026-12-13", "2026-12-20"]);
  assert.deepEqual(costs(P.solve(lock.settings).best), [2, 2, 2, 120, 2]);
  const again = P.protectReview({ ...lock.settings, fixed: ["2026-12-06", "2026-12-20"] }, raw);
  assert.deepEqual(again.settings.fixed, ["2026-12-06", "2026-12-13", "2026-12-20"]);
  assert.throws(() => P.protectReview(example, raw), code("overlap"));
  assert.deepEqual(P.loadDocument(read("examples/season.json"), sundays).settings, example);
});
test("Added and unchanged dates can be protected. Removed slots never create a pin", () => {
  const input = JSON.stringify({
    before_anchor: example.first,
    after_anchor: example.first,
    shared_dates: [],
    changes: [
      { offset: 0, status: "removed", before: example.first, after: null },
      { offset: 7, status: "unchanged", before: "2027-03-08", after: "2027-03-08" },
      { offset: 14, status: "added", before: null, after: "2027-03-15" },
    ],
  });
  assert.deepEqual(P.protectReview(example, input).settings.fixed, ["2027-03-08", "2027-03-15"]);
});
test("Refuse malformed or titled reports instead of silently pinning the wrong dates", () => {
  const source = require("./examples/changes.json"),
    sundays = require("./examples/sundays.json");
  for (const change of [
    (r) => (r.topic = "private"),
    (r) => (r.shared_dates = []),
    (r) => (r.shared_dates[0].before_offset = -1),
    (r) => (r.before_anchor = r.after_anchor),
    (r) => r.changes.reverse(),
    (r) => (r.changes[0].status = "added"),
    (r) => (r.changes[0].after = "2026-12-12"),
    (r) => (r.changes[1].offset = 3651),
    (r) => (r.changes[0].offset = -1),
    (r) => (r.changes[0].before = r.changes[0].after = null),
  ]) {
    const value = structuredClone(source);
    change(value);
    assert.throws(() => P.protectReview(sundays, JSON.stringify(value)), code("review"));
  }
  assert.throws(() => P.protectReview(sundays, " ".repeat(P.MAX_REVIEW + 1)), code("size"));
});
test("Ambiguous JSON members are rejected even when names are escaped", () => {
  assert.throws(() => P.readSettings('{"weeks":1,"wee\\u006bs":2}'), code("duplicate"));
  assert.throws(() => P.readSettings('{"x":{"a":[1],"a":[]}}'), code("duplicate"));
  assert.throws(() => P.readSettings('{"x":"}{ \\" :", "a":"v"}'), code("schema"));
});
test("CLI warning and exit status retain the two protected conflicts", () => {
  const r = run(
    "examples/sundays.json",
    "--pin-review",
    "examples/changes.json",
    "--counts",
    "--check",
  );
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).fixed, 2);
  assert.match(r.stderr, /2 \/ 3/);
  assert.doesNotMatch(r.stdout + r.stderr, /2026-12|New_York|London/);
});
