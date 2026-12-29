# Weekly planner · model and file formats

[English quick start](../README.md) · [中文](../README.zh-CN.md) · [Input](../examples/season.json) · [Planner](../src/season.js) · [Calendar reader](../src/weekly.js)

## Which weeks should move?

A team already meets at 09:00 New York time on Mondays. The next 38 dates run from March 1 to November 15, 2027. Each 45-minute meeting must fit the local availability of three groups.

- New York is available from 09:00 to 10:45.
- London is available from 14:00 to 15:45.
- Kathmandu is available from 18:30 to 20:30.

On March 1 the original start is 09:00 in New York, 14:00 in London and 19:45 in Kathmandu. Here are the local starts on March 15.

| City | Before | After |
| --- | ---: | ---: |
| New York | 09:00 | 10:00 |
| London | 13:00 | 14:00 |
| Kathmandu | 18:45 | 19:45 |

On March 15 London first becomes available at 14:00 UTC. Kathmandu closes at 14:45 UTC. A 45-minute meeting can start only at 14:00 UTC. The same holds on March 22 and November 1. No other Monday needs to move.

A **range** is one or more consecutive meetings with an identical, nonzero shift in host wall-clock minutes. A gap or a different shift starts a new range.

| Shift sequence | Moves | Ranges |
| --- | ---: | ---: |
| 0, +60, +60, 0 | 2 | 1 |
| 0, +60, 0, +60 | 2 | 2 |
| 0, +60, +30, 0 | 2 | 2 |

With just one range, all 34 Mondays from March 15 to November 1 must move together to resolve every conflict. The other 31 Mondays in that range permit either 09:00 or 10:00 in New York. Two ranges reach the lower bound of three changes. Pinning June 7 at the original time breaks the long range and forces the single-range solution to leave November 1 unresolved.

## Settings

Supply a UTF-8 JSON object up to 32 KiB. All fields are required. Use the [example](../examples/season.json) as a starting point. Additional fields, duplicate member names and a different time-zone release are rejected.

| Field | Meaning |
| --- | --- |
| `schema` | `rehearsal-delta/season-v1` |
| `tzdb` | `2026f` in this version |
| `first` | First host date, YYYY-MM-DD |
| `at` | Original local start, HH:MM from 00:00 to 23:59 |
| `weeks` | 1–104 weekly meetings. All host dates must be in 2020–2040 |
| `duration` | 1–480 whole minutes of elapsed time |
| `flex` | Maximum shift in either direction. A multiple of 15 from 0 through 240 |
| `fixed` | Distinct host dates in this series that must keep their original start |
| `windows` | 1–12 local windows, with the host first |
| `zone` | An exact IANA identifier such as `America/New_York` |
| `open`, `close` | Local 24-hour HH:MM strings, ending later on the same day. Only `close` can be 24:00 |
| `days` | Distinct local weekdays, 1 for Monday through 7 for Sunday |

Each row is a separate requirement. Two rows for one time zone mean **both** groups must be free. Split shifts, holidays, room availability, travel and existing appointments are outside this model. A pin keeps the original time even if that leaves a conflict. The browser saves settings without the range limit, which is a comparison control.

## Exact objective

For each host date, enumerate shifts `0, ±15, ±30, …` up to the configured limit. The date of the **start** must stay the same in the host zone. A start outside the host's available hours remains a candidate with a missed window. Pinned dates allow just zero. Resolve local times against all offsets in the bundled table. Skip ambiguous or missing replacement starts. An ambiguous or missing original start stops the calculation.

For every candidate, compute the UTC instant and add elapsed minutes. Convert the endpoints independently into each local zone. A window is missed if the start falls on an unavailable local weekday, the interval exceeds the window, it continues past local midnight, or its endpoints have different UTC offsets. Ending exactly at closing time or midnight is allowed if the offset is unchanged. For a clock transition exactly at the end we conservatively flag the meeting. Repeated local times outside the host zone are identified by UTC offset.

Minimize the following integer costs in order, stopping at the first difference.

1. Weeks in which at least one window is missed.
2. Total missed windows across all weeks.
3. Number of moved meetings.
4. Sum of absolute shifts in host wall-clock minutes.
5. Number of ranges.

The displayed early or late minutes describe a particular window. They are not used to break ties. A partially feasible plan can move a meeting while leaving some windows unmet. Exact ties keep the first path found in the fixed enumeration order, with candidate shifts visited from earliest to latest.

### Why the search is exact

After week `i` the capped dynamic program keeps the lowest-cost prefix ending at each pair `(last shift, ranges used)`. For a candidate shift `s`, add a range when `s ≠ 0` and `s ≠ last shift`. Start with a zero shift and zero ranges. Discard transitions beyond the cap.

Two prefixes in the same state have identical possible continuations. Appending the same continuation adds the same cost vector to either prefix, which preserves their ordering. Induction over weeks therefore permits dropping every other prefix in the state. The unrestricted run needs only the last shift because remaining range capacity cannot constrain it. The page shows every selectable cap from 0 to 6, up to the number of meetings, plus the unrestricted result.

With `N` meetings, `K` candidate shifts, `W` windows and maximum cap `R`, the state transitions cost `O(N (R+1) K²)` and reconstruction uses `O(N (R+1) K)` space. Precomputing the local windows takes `O(N K W)` time-zone lookups. Each lookup is a binary search in the selected zone's transitions. Here `K ≤ 33` and `R ≤ 6`.

The **fixed UTC reference** repeats the first start every 168 hours. It counts conflicts and differences from the original instants for comparison only. It can exceed the move limit, change a host date or violate pins. It cannot be exported as the selected plan.

## Calendar exchange

### Read a starting pattern

`node season.cjs --template examples/weekly.ics` emits editable settings. The web page does the same under **Open file**. It starts with a single host, all days, a full-day window and two hours of flexibility. Enter real availability before using it.

- Use one UTF-8 iCalendar 2.0 file up to 512 KiB, with exactly one weekly VEVENT and no other events. Only the template fields are interpreted. Full calendar validation and sync are outside its scope.
- Supply a whole-minute `DTSTART` in UTC with Z or an IANA TZID. Floating times, all-day values, local Windows zone names and unknown identifiers are unsupported. For `DTEND` use the same zone or UTC. A positive time-only `DURATION` using hours and minutes is also accepted.
- Use `FREQ=WEEKLY` with `COUNT` or an inclusive UTC `UNTIL`. Optional parts are `INTERVAL=1`, one `BYDAY` matching the start weekday, and `WKST`. A series with an ambiguous or missing host start is refused. Recurrence exceptions, additional dates and cancellations are refused.
- Embedded VTIMEZONE rules are ignored. Names and civil times are interpreted using the bundled database. If a vendor replaces a location with a UTC time, the missing location cannot be inferred. Verify the host, duration and date count in the editor. A template discards the old availability rows and pins only when you apply it.
- Titles, contact details, UIDs and alarms never become settings.

See [RFC 5545 recurrence rules](https://www.rfc-editor.org/rfc/rfc5545#section-3.3.10) for the broader interchange format.

### Pin a revised rehearsal schedule

Use the all-day comparator's `--no-topic` JSON report up to 128 KiB. Dates and anchors must be within 2020–2040. The planner verifies offsets, statuses, slot ordering and shared dates. It adds every non-null `after` date that matches a weekly host date to `fixed`. Existing pins remain. This includes unchanged and newly added slots, and excludes removed slots. With no matches it stops. No time-zone conversions apply to all-day dates. Choose this option only for dates whose original meeting start must stay fixed.

`examples/changes.json` comes from the two Review Calendar snapshots below. The report contains December 13, 19 and 20 in the revised calendar. The Sunday series matches only December 13 and 20.

```sh
python3 rehearsal_delta.py examples/before.ics examples/after.ics --no-topic > local-changes.json
node season.cjs examples/sundays.json --pin-review local-changes.json --counts --check
```

The second command prints two fixed weeks and two conflicts, then exits 1. In the browser apply `examples/sundays.json` before opening `examples/changes.json`. Review both pinned dates before applying again.

### Save a preview

The calendar writer emits one UTC event for each occurrence, including unchanged meetings. Events have generic summaries and `TRANSP:TRANSPARENT`. It includes no attendee, organizer, alarm or scheduling method. Import only into a **new preview calendar**. A fresh set of UIDs on each export means a second import can create duplicates. A preview cannot update the original series and is not a single-series template. Unresolved conflicts block export.

The Markdown checklist omits unchanged, conflict-free meetings. It includes dates and local clocks. Detailed JSON contains the full settings, shifts and all location results. Counts omit dates, clock times and zone identifiers. Diagnostics for invalid settings can mention a date. Keep files and logs private when necessary.

## Reproduce and maintain

Run with Node.js 22 or 24 and Python 3.9+.

```sh
node --test season.test.cjs
node build.cjs --check
python3 -B -m unittest test_rehearsal_delta.py
```

The tests include an independent enumeration of 157,500 candidate sequences across 60 small runs, clock folds and gaps, fractional offsets, malformed files, pins and CLI behavior. The optional `browser_test.py` uses Playwright and locally installed browsers. Set `ENGINE` to `chromium`, `firefox` or `webkit` and optionally set the matching executable path, such as `CHROMIUM_PATH`. It serves the HTML from memory.

The compact transition table is derived from the [IANA time zone database](https://www.iana.org/time-zones), release 2026f, using the [tzdata 2026.6](https://pypi.org/project/tzdata/2026.6/) distribution. The time-zone facts are public domain. The Python wheel itself is a build input and is not bundled. `Factory` is excluded because its location is unspecified.

To verify the pinned table in an isolated Python environment, install `tzdata==2026.6` and run `python3 tools/zones.py --check`. The generator reads the wheel's TZif files, inserts the explicit transition instants and scans days for changes implied by the recurrence footers. For this release, those footer transitions have no same-day pairs. A future update should recheck this assumption, update versioned fixtures, regenerate the table and use `node build.cjs` to rebuild the single file. Future time-zone laws can change. Recheck important dates with the relevant local authorities.
