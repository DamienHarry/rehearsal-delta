#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const { randomBytes } = require("node:crypto");
const P = require("./src/season.js"),
  W = require("./src/weekly.js");

const HELP = [
  "Usage",
  "  node season.cjs SETTINGS.json [options]",
  "  node season.cjs --template WEEKLY.ics",
  "",
  "  --limit 0..6     At most this many shifted ranges. Default is unrestricted.",
  "  --pin-review F   Pin host dates matching revised slots in --no-topic JSON.",
  "  --counts         Counts only. Omit dates, zones and times.",
  "  --details        Local JSON including every date and availability window.",
  "  --markdown       Change checklist for local review. Contains dates and zones.",
  "  --calendar FILE  New .ics file for a separate preview calendar. No overwrites.",
  "  --check          Exit 1 if any weeks still conflict after planning.",
  "  --zh             Use Chinese for messages and Markdown.",
  "",
  "  --template       Extract a single weekly series as JSON settings on stdout.",
  "                   Assumes the bundled IANA rules, even for embedded zones.",
  "                   Set the host hours and add other windows before planning.",
  "",
  "Exit 0 on success, 1 for a failed check or blocked calendar, 2 on errors.",
].join("\n");

function fail(code) {
  const errors = {
    usage: ["Use --help to see the supported options.", "请用 --help 查看用法。"],
    input: [
      "Cannot read input. Choose a regular UTF-8 file within the size limit.",
      "无法读取输入。请选择大小符合要求的 UTF-8 普通文件。",
    ],
    output: [
      "Cannot create calendar. Choose a writable location and an unused .ics name.",
      "无法创建日历。请选择可写位置并使用未占用的 .ics 文件名。",
    ],
  };
  throw Object.assign(new Error(errors[code][0]), { zh: errors[code][1], code });
}
function parse(args) {
  let input = null,
    single = false;
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!single && arg === "--") {
      single = true;
      continue;
    }
    if (single || !arg.startsWith("-")) {
      if (input || !arg) fail("usage");
      input = arg;
      continue;
    }
    if (!/^--(limit|pin-review|counts|details|markdown|calendar|check|zh|template)$/.test(arg))
      fail("usage");
    const key = arg.slice(2);
    if (Object.hasOwn(options, key)) fail("usage");
    if (key === "limit" || key === "calendar" || key === "pin-review") {
      const value = args[++i];
      if (!value || value.startsWith("-")) fail("usage");
      if (key === "limit" ? !/^[0-6]$/.test(value) : key === "calendar" && !/\.ics$/i.test(value))
        fail("usage");
      options[key] = key === "limit" ? Number(value) : value;
    } else options[key] = true;
  }
  if (!input || [options.counts, options.details, options.markdown].filter(Boolean).length > 1)
    fail("usage");
  if (options.template && Object.keys(options).some((k) => k !== "template" && k !== "zh"))
    fail("usage");
  return { input, limit: null, ...options };
}
function read(name, maximum) {
  let fd;
  try {
    const stat = fs.statSync(name);
    if (!stat.isFile() || stat.size > maximum) fail("input");
    fd = fs.openSync(name, "r");
    const buffer = Buffer.alloc(maximum + 1);
    let n = 0;
    while (n < buffer.length) {
      const r = fs.readSync(fd, buffer, n, buffer.length - n, null);
      if (!r) break;
      n += r;
    }
    if (n > maximum) fail("input");
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, n));
  } catch {
    fail("input");
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
function main(args) {
  if (args.length === 1 && args[0] === "--help") {
    console.log(HELP);
    return 0;
  }
  const opts = parse(args),
    say = (en, zh) => (opts.zh ? zh : en);
  if (opts.template) {
    const sample = W.extract(read(opts.input, W.MAX_BYTES));
    console.error(
      say(
        "Template only. Verify the IANA zone and add availability.",
        "仅生成模板。请核对 IANA 时区并填写可用时段。",
      ),
    );
    if (sample.embeddedZones)
      console.error(say("Embedded zone definitions ignored.", "未使用嵌入的时区定义。"));
    console.log(JSON.stringify(sample.settings, null, 2));
    return 0;
  }
  let settings = P.readSettings(read(opts.input, P.MAX_BYTES));
  if (opts["pin-review"]) {
    const lock = P.protectReview(settings, read(opts["pin-review"], P.MAX_REVIEW));
    settings = lock.settings;
    console.error(
      say("Revised dates matching host meetings", "与主持人日期重合的新排练日") +
        "  " +
        lock.matched +
        " / " +
        lock.revised,
    );
  }
  const engine = P.solve(settings);
  const summary = P.counts(engine, opts.limit);
  const { conflicts, originalConflicts, moves, weeks, ranges } = summary;
  if (opts.calendar) {
    if (conflicts)
      console.error(
        say("Calendar blocked by remaining conflicts.", "存在未解决的冲突，已暂停导出日历。"),
      );
    else {
      const text = P.calendar(engine, opts.limit, randomBytes(16).toString("hex"));
      try {
        fs.writeFileSync(opts.calendar, text, { flag: "wx", mode: 0o600 });
      } catch {
        fail("output");
      }
      console.error(
        say(
          "New events. Use a separate preview calendar. Re-importing can duplicate them.",
          "已生成独立事件。请用单独的预览日历，重复导入可能产生重复事件。",
        ),
      );
    }
  }
  if (opts.counts) console.log(JSON.stringify(summary, null, 2));
  else if (opts.details) console.log(JSON.stringify(P.details(engine, opts.limit), null, 2));
  else if (opts.markdown) process.stdout.write(P.markdown(P.details(engine, opts.limit), opts.zh));
  else {
    console.log(
      say("Conflicting weeks", "冲突周数") + "  " + originalConflicts + " → " + conflicts,
    );
    console.log(
      say("Moved", "移动场次") +
        "  " +
        moves +
        " / " +
        weeks +
        " · " +
        say("Ranges", "调整段数") +
        "  " +
        ranges,
    );
    console.log(
      say("Previously clear meetings moved", "原本合适但需移动的场次") +
        "  " +
        summary.originallyClearMoved,
    );
  }
  return (opts.check || opts.calendar) && conflicts ? 1 : 0;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  try {
    process.exitCode = main(args);
  } catch (e) {
    const zh = args.includes("--zh");
    console.error(
      e.zh
        ? zh
          ? e.zh
          : e.message
        : zh
          ? "无法完成，请检查输入和存储空间。"
          : "Cannot finish. Check the inputs and storage.",
    );
    process.exitCode = 2;
  }
}
module.exports = { parse, main };
