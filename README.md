# Rehearsal Delta

**See what moves before importing a revised rehearsal calendar.**

Compare two exported [Review Calendar](https://github.com/DamienHarry/review-calendar-ics)
snapshots of the same plan. Rehearsal Delta matches slots by their signed offset
from opening night, lists moves/additions/removals, and flags dates occupied by
different slots across the two versions. It reads local files and prints JSON.
It never signs into, updates, or imports events into a calendar.

## Try a one-day reschedule

Requires Python 3.9+ and no third-party packages.

```sh
python3 rehearsal_delta.py examples/before.ics examples/after.ics
```

The invented 曲笺排练 plan moves opening night from December 19 to 20, 2026:

| Slot | Before | After |
| --- | --- | --- |
| 7 days before | Dec 12 | Dec 13 |
| 1 day before | Dec 18 | Dec 19 |
| Opening night | Dec 19 | Dec 20 |

December 19 appears in `shared_dates` because the old opening night and the
new final rehearsal occupy the same date. Review Calendar emits **different
event UIDs** for those entries. This report compares files, not live calendars;
it does not assert whether importing both will create duplicates in a
particular client. A shared all-day date is not proof of a timed conflict.

## Share a change checklist

```sh
python3 rehearsal_delta.py examples/before.ics examples/after.ics --format markdown
python3 rehearsal_delta.py examples/before.ics examples/after.ics --no-topic --check
```

Markdown lists changed slots and gives each date used by different slots a checkbox. Titles, filenames, UIDs and unchanged rows are excluded. Use `--no-topic` for the original JSON structure without the topic field. Both modes suppress input details in error messages. Dates and offsets can still identify a schedule. Review the report before sharing.

With `--check`, exit 0 means no changes, 1 means a slot moved, appeared or disappeared, and 2 means an input or usage error. A changed plan still prints the full requested report. The second example exits 1. Without this switch, a successful comparison continues to exit 0.

**分享改期清单**　用 `--format markdown` 导出只列日期和变动的勾选清单，或用 `--no-topic` 从 JSON 中省略主题。日期本身仍可能透露行程。需要自动检查时，`--check` 遇到变化会以 1 退出，输入错误为 2。

## Scope

- Give the CLI two versions of one Review Calendar export with the same exact
  topic. Choose the same plan yourself; a matching title is not proof of identity.
- It checks the version, UTC timestamp and topic length, then reads the exporter’s single-day, all-day events and signed day-offset
  UIDs. It does not infer offsets from arbitrary event titles. Unsupported
  inputs, such as recurring or timed calendar files, are rejected rather than
  guessed. `DTEND` is exclusive, as in [RFC 5545](https://datatracker.ietf.org/doc/html/rfc5545#section-3.6.1).
- `changes` includes `moved`, `added`, `removed`, and `unchanged` slots. Date
  values are ISO calendar dates; the absent side of an addition or removal is
  null. `shared_dates` contains dates occupied by different offsets across
  versions, not unchanged events.
- The example snapshots were produced by the public Review Calendar exporter,
  from original fictional rehearsal input. No real event or upstream code is
  included. The pinned reference is the
  [exporter at commit 80ff535](https://github.com/DamienHarry/review-calendar-ics/blob/80ff53580d9af8ba9106ebcbf6a7b4d7503b30ef/index.html).

**中文速览**　 把改期前后的两个 ICS 文件放在一起比对。演出推迟一天时，旧演出和新彩排可能落在同一天。工具会指出需要核对的日期，不会修改你的日历。

Run `python3 -m unittest -v`. [MIT](LICENSE).
