# Rehearsal Delta

**When the clocks change, which three meetings actually need to move?**

[Try the 38-week example](https://damienharry.github.io/DamienHarry/demos/rehearsal-delta/) · [See the cost of one range](https://damienharry.github.io/DamienHarry/demos/rehearsal-delta/#one) · [中文](./README.zh-CN.md) · [Offline HTML](./index.html) · [Example checklist](./examples/checklist.md)

[![Original weekly meeting with three conflicts, a single 34-week shift, and three individual moves covering two ranges](./docs/season.png)](https://damienharry.github.io/DamienHarry/demos/rehearsal-delta/)

A studio meets at 09:00 every Monday in New York. London needs a 14:00 start or later. Kathmandu needs to finish by 20:30. Moving the whole series to a fixed UTC start would change **34 of 38 meetings**. Two short exceptions keep **35 meetings unchanged**.

| New York plan | Meetings moved | Weeks with conflicts |
| --- | ---: | ---: |
| Keep 09:00 | 0 | 3 |
| Move to 10:00 from March 15 through November 1 | 34 | 0 |
| Move to 10:00 on March 15, March 22 and November 1 | 3 | 0 |

## Plan your week

Save [index.html](./index.html) and open it offline in a modern browser. No sign-in or installation. All calculations use the same built-in IANA 2026f table for 2020–2040. Future clock rules can change.

1. Select **March 15**. At the original start it is 13:00 in London. Starting one hour later brings London into range and finishes exactly at closing time in Kathmandu.
2. Select **≤ 1 range**, then **June 7**. This meeting already fits. A single continuous shift moves it anyway. Pin its original time to see which conflict comes back.
3. Choose **Edit schedule** to enter your own host time, duration, local hours and weekdays. Or open a [weekly .ics template](./examples/weekly.ics) and add availability.
4. Download the checklist and review every change. **Preview calendar** creates separate, transparent events for *all* weeks. Use a new calendar. Repeated imports can create duplicates. No invitations are sent.

A range is a run of consecutive meetings shifted by the same amount. A gap or a different shift starts a new range. Within your limit the planner first reduces conflicting weeks and missed windows. Then it minimizes moved meetings, total minutes moved and number of ranges. Read the [model, limits and proof](./docs/season.md).

## Use the planner in a script

Node.js 22 or 24, no packages. Run from the repository root.

```sh
node season.cjs examples/season.json --counts --check
node season.cjs examples/season.json --limit 1 --markdown
node season.cjs examples/season.json --calendar preview.ics
node season.cjs --template examples/weekly.ics
```

- Compare with [sample counts](./examples/counts.json). `--counts` omits dates, zones and times. `--details` includes the complete plan. `--zh` selects Chinese messages.
- `--limit 0` shows the original schedule. Limits from 1 to 6 cap the number of ranges. Omit the switch to allow as many ranges as needed.
- `--check` exits 1 when conflicts remain. A blocked calendar also exits 1. Input and file errors return 2. The calendar destination must be new.
- Template import supports a single weekly series with an IANA zone or UTC, a duration and COUNT or UNTIL. It rejects exceptions and cancellations. Embedded zone rules are ignored. Confirm the host zone and enter local hours before use. A calendar export is a set of independent UTC events.

## Compare all-day rehearsal calendars

The original Python command compares two [Review Calendar](https://github.com/DamienHarry/review-calendar-ics) snapshots by signed offset from opening night. It lists moves, additions, removals and dates occupied by different slots across versions. You can use the revised dates to keep specific weekly rehearsals fixed.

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

## Pin the revised dates in a weekly plan

```sh
python3 rehearsal_delta.py examples/before.ics examples/after.ics --no-topic > local-changes.json
node season.cjs examples/sundays.json --pin-review local-changes.json --counts --check
```

The [revised dates](./examples/changes.json) include two Sundays and a Saturday. Only the Sundays match this weekly plan. Those two rehearsals must stay put, so two conflicts remain and the second command exits 1. In the browser open [the Sunday settings](./examples/sundays.json), apply them, then open the JSON comparison and check the two pinned dates.

## All-day comparator scope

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

## Verify

```sh
python3 -B -m unittest test_rehearsal_delta.py
node --test season.test.cjs
node build.cjs --check
```

[Maintenance and time-zone data](./docs/season.md#reproduce-and-maintain) · [MIT](LICENSE)
