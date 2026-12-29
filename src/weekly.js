"use strict";

/* A single-series settings extractor. Do not carry over calendar metadata.
 * Use IANA identifiers as templates, never treat this as a calendar sync. */
function createWeekly(P) {
  const MAX_BYTES = 512 * 1024;
  const days = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
  function error(code = "weekly") {
    const messages = {
      weekly: [
        "Use one weekly event with UTC or IANA times, a duration and COUNT or UNTIL.",
        "请使用一个每周事件，包含 UTC 或 IANA 时间、时长以及 COUNT 或 UNTIL。",
      ],
      date: [
        "Use unambiguous start and end times with whole minutes from 2020 to 2040.",
        "请使用 2020–2040 年间没有歧义、精确到分钟的起止时刻。",
      ],
      recurrence: [
        "Use one occurrence per week for 1–104 weeks, with no exceptions or cancellations.",
        "仅支持 1–104 周、每周一次的日程，不含例外或取消记录。",
      ],
      zone: [
        "Use UTC with Z or a known IANA TZID. Floating times are unsupported.",
        "请用带 Z 的 UTC 或已知 IANA TZID，无法使用浮动时间。",
      ],
      size: ["Use a UTF-8 .ics up to 512 KiB.", "请选择不超过 512 KiB 的 UTF-8 日历。"],
    };
    const [en, zh] = messages[code];
    throw Object.assign(new Error(en), { zh, code });
  }
  function unfold(text) {
    if (
      typeof text !== "string" ||
      text.length > MAX_BYTES ||
      new TextEncoder().encode(text).length > MAX_BYTES
    )
      error("size");
    if (/[\0-\x08\x0b\x0c\x0e-\x1f\x7f]|\r(?!\n)/.test(text)) error();
    const lines = text
      .replace(/^\uFEFF/, "")
      .replace(/\r?\n[ \t]/g, "")
      .split(/\r?\n/);
    if (lines.at(-1) === "") lines.pop();
    if (lines.length > 12000) error("size");
    return lines;
  }
  function collect(text) {
    const fields = new Map(),
      cal = new Map(),
      stack = [];
    let calendars = 0,
      events = 0,
      zones = 0;
    for (const line of unfold(text)) {
      const component = /^(BEGIN|END):([A-Z0-9-]+)$/i.exec(line);
      const here = stack.at(-1);
      if (component) {
        const name = component[2].toUpperCase();
        if (component[1].toUpperCase() === "BEGIN") {
          if (!stack.length && name === "VCALENDAR") calendars++;
          else if (here === "VCALENDAR" && name === "VEVENT") events++;
          else if (here === "VCALENDAR" && name === "VTIMEZONE") zones++;
          else if (
            !(here === "VEVENT" && name === "VALARM") &&
            !(here === "VTIMEZONE" && ["STANDARD", "DAYLIGHT"].includes(name))
          )
            error();
          stack.push(name);
        } else if (stack.pop() !== name) error();
        continue;
      }
      const match = /^([A-Z0-9-]+)(?:;[^:]*)?:/i.exec(line);
      if (!here || !match) error();
      const key = match[1].toUpperCase(),
        head = match[0].slice(0, -1),
        value = line.slice(match[0].length);
      if (key === "BEGIN" || key === "END") error();
      if (here === "VCALENDAR") {
        if (["VERSION", "CALSCALE", "METHOD"].includes(key)) {
          if (cal.has(key) || head.toUpperCase() !== key) error();
          cal.set(key, value.toUpperCase());
        }
      } else if (here === "VEVENT") {
        if (["RDATE", "EXDATE", "EXRULE", "RECURRENCE-ID"].includes(key)) error("recurrence");
        if (["STATUS", "DTSTART", "DTEND", "DURATION", "RRULE"].includes(key)) {
          if (fields.has(key) || !value) error();
          if (!["DTSTART", "DTEND"].includes(key) && head.toUpperCase() !== key) error();
          fields.set(key, { head, value });
        }
      }
    }
    if (stack.length || calendars !== 1 || events !== 1 || cal.get("VERSION") !== "2.0") error();
    if (cal.has("CALSCALE") && cal.get("CALSCALE") !== "GREGORIAN") error();
    if (cal.has("METHOD") && !["PUBLISH", "REQUEST"].includes(cal.get("METHOD")))
      error("recurrence");
    if (
      fields.has("STATUS") &&
      !["CONFIRMED", "TENTATIVE"].includes(fields.get("STATUS").value.toUpperCase())
    )
      error("recurrence");
    if (
      !fields.has("RRULE") ||
      !fields.has("DTSTART") ||
      fields.has("DTEND") === fields.has("DURATION")
    )
      error();
    return { fields, zones };
  }
  function stamp(field) {
    const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)00(Z?)$/.exec(field.value);
    if (!m) error("date");
    const date = m[1] + "-" + m[2] + "-" + m[3],
      at = m[4] + ":" + m[5];
    let zone = m[6] ? "UTC" : null,
      typed = false;
    for (const attr of field.head.split(";").slice(1)) {
      if (/^VALUE=DATE-TIME$/i.test(attr) && !typed) typed = true;
      else if (/^TZID=/i.test(attr) && zone === null)
        zone = attr.slice(5).replace(/^"([^"]+)"$/, "$1");
      else error("zone");
    }
    if (!P.zones.includes(zone)) error("zone");
    const choices = P.localTimes(zone, date, at);
    if (choices.length !== 1) error("date");
    return { date, at, zone, utc: Date.parse(choices[0]) / 60000 };
  }
  function duration(fields, start) {
    if (fields.has("DTEND")) {
      const end = stamp(fields.get("DTEND"));
      if (start.zone !== end.zone && end.zone !== "UTC") error("zone");
      return end.utc - start.utc;
    }
    const m = /^PT(?:(\d{1,3})H)?(?:(\d{1,4})M)?(?:0{1,2}S)?$/i.exec(fields.get("DURATION").value);
    if (!m) error("date");
    return Number(m[1] || 0) * 60 + Number(m[2] || 0);
  }
  function until(s) {
    const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)([0-5]\d)Z$/.exec(s);
    if (!m) error("recurrence");
    return P.day(m[1] + "-" + m[2] + "-" + m[3]) + P.time(m[4] + ":" + m[5]) + Number(m[6]) / 60;
  }
  function weeks(value, start) {
    const rule = new Map();
    for (const pair of value.toUpperCase().split(";")) {
      const props = pair.split("=");
      const [key, v] = props;
      if (
        props.length !== 2 ||
        !v ||
        rule.has(key) ||
        !["FREQ", "COUNT", "INTERVAL", "BYDAY", "UNTIL", "WKST"].includes(key)
      )
        error("recurrence");
      rule.set(key, v);
    }
    const d = P.day(start.date),
      dow = days[(d / 1440 + 3) % 7];
    if (
      rule.get("FREQ") !== "WEEKLY" ||
      rule.has("COUNT") === rule.has("UNTIL") ||
      (rule.has("INTERVAL") && rule.get("INTERVAL") !== "1") ||
      (rule.has("BYDAY") && rule.get("BYDAY") !== dow) ||
      (rule.has("WKST") && !days.includes(rule.get("WKST")))
    )
      error("recurrence");
    const count = rule.has("COUNT") ? Number(rule.get("COUNT")) : null;
    if (count !== null && (!/^[1-9]\d{0,2}$/.test(rule.get("COUNT")) || count > 104))
      error("recurrence");
    const stop = count === null ? until(rule.get("UNTIL")) : null;
    if (stop !== null && stop < start.utc) error("recurrence");
    let n = 0;
    while (n < (count ?? 105)) {
      const today = d + n * 10080;
      if (stop !== null && today - 1440 > stop) break;
      const instants = P.localTimes(start.zone, P.date(today), start.at);
      if (instants.length !== 1) error("date");
      if (stop !== null && Date.parse(instants[0]) / 60000 > stop) break;
      n++;
    }
    if (!n || n > 104) error("recurrence");
    return n;
  }
  function extract(text) {
    const { fields, zones } = collect(text);
    const start = stamp(fields.get("DTSTART"));
    const settings = P.validate({
      schema: P.SCHEMA,
      tzdb: P.tzdb,
      first: start.date,
      at: start.at,
      weeks: weeks(fields.get("RRULE").value, start),
      duration: duration(fields, start),
      flex: 120,
      fixed: [],
      windows: [{ zone: start.zone, open: "00:00", close: "24:00", days: [1, 2, 3, 4, 5, 6, 7] }],
    });
    return { settings, embeddedZones: zones };
  }
  return { MAX_BYTES, extract };
}
if (typeof module === "object" && module.exports)
  module.exports = createWeekly(require("./season.js"));
