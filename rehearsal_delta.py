#!/usr/bin/env python3
"""Compare two offline Review Calendar iCalendar exports without changing either."""

import argparse
from dataclasses import dataclass
from datetime import date, time
import json
from pathlib import Path
import re
import sys
from typing import Dict


MAX_BYTES = 2 * 1024 * 1024
MAX_EVENTS = 150
MAX_OFFSET = 3650
PRODID = "-//Review Calendar//EN"
UID = re.compile(
    r"([0-9]{4}-[0-9]{2}-[0-9]{2})-(-?(?:0|[1-9][0-9]{0,3}))"
    r"-((?:[0-9a-fA-F]{2}){1,640})@review-calendar\.local"
)
COMPACT_DATE = re.compile(r"[0-9]{8}")
CALENDAR_FIELDS = {"VERSION", "PRODID", "CALSCALE"}
EVENT_FIELDS = {"UID", "DTSTAMP", "DTSTART;VALUE=DATE", "DTEND;VALUE=DATE", "SUMMARY"}


class InputError(ValueError):
    """Invalid or unsupported snapshot."""


@dataclass(frozen=True)
class Snapshot:
    topic: str
    anchor: date
    slots: Dict[int, date]


def unfold(raw: bytes) -> list[str]:
    """Remove RFC-style newline plus one continuation whitespace byte."""
    if len(raw) > MAX_BYTES:
        raise InputError(f"file exceeds the {MAX_BYTES}-byte limit")
    if raw.startswith(b"\xef\xbb\xbf"):
        raw = raw[3:]
    physical = raw.split(b"\n")
    if physical[-1] == b"":
        physical.pop()
    logical, fragments = [], []
    for index, line in enumerate(physical):
        # A carriage return is valid only when followed by LF.
        if line.endswith(b"\r") and (index < len(physical) - 1 or raw.endswith(b"\n")):
            line = line[:-1]
        if b"\r" in line or b"\x00" in line or not line:
            raise InputError("unsupported line endings or empty calendar line")
        if line.startswith((b" ", b"\t")):
            if not fragments:
                raise InputError("calendar starts with a continuation line")
            fragments.append(line[1:])
        else:
            if fragments:
                logical.append(b"".join(fragments))
            fragments = [line]
    if fragments:
        logical.append(b"".join(fragments))
    try:
        return [line.decode("utf-8") for line in logical]
    except UnicodeDecodeError as exc:
        raise InputError("calendar must be UTF-8") from exc


def _calendar_date(value: str, name: str) -> date:
    if not COMPACT_DATE.fullmatch(value):
        raise InputError(f"{name} must be an all-day YYYYMMDD date")
    try:
        return date(int(value[:4]), int(value[4:6]), int(value[6:]))
    except ValueError as exc:
        raise InputError(f"{name} contains an invalid calendar date") from exc


def _check_stamp(value: str) -> None:
    """Review Calendar always writes a UTC DTSTAMP to second precision."""
    if not re.fullmatch(r"[0-9]{8}T[0-9]{6}Z", value):
        raise InputError("expected a UTC DTSTAMP")
    _calendar_date(value[:8], "DTSTAMP")
    try:
        time(int(value[9:11]), int(value[11:13]), int(value[13:15]))
    except ValueError as exc:
        raise InputError("invalid DTSTAMP time") from exc


def _slot(fields: dict) -> tuple[str, str, int, date, date]:
    _check_stamp(fields.get("DTSTAMP", ""))
    uid = fields.get("UID", "")
    match = UID.fullmatch(uid)
    if not match:
        raise InputError("event UID is not a Review Calendar slot")
    slot_date = _calendar_date(fields.get("DTSTART;VALUE=DATE", ""), "DTSTART")
    end_date = _calendar_date(fields.get("DTEND;VALUE=DATE", ""), "DTEND")
    if end_date.toordinal() != slot_date.toordinal() + 1:
        raise InputError("exclusive DTEND must be the day after DTSTART")
    if match[1] != slot_date.isoformat():
        raise InputError("UID date does not match DTSTART")
    offset = int(match[2])
    if abs(offset) > MAX_OFFSET or match[2] == "-0":
        raise InputError(f"UID offset must be a signed whole day within ±{MAX_OFFSET}")
    try:
        topic = bytes.fromhex(match[3]).decode("utf-8")
    except UnicodeDecodeError as exc:
        raise InputError("UID topic is not valid UTF-8 hex") from exc
    if not topic.strip() or len(topic.encode("utf-16-le")) > 320:
        raise InputError("UID topic length is outside the exporter range")
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in topic):
        raise InputError("UID topic contains a control character")
    summary = fields.get("SUMMARY")
    if summary is not None:
        expected = (topic + f" · Day {offset}").replace("\\", "\\\\")
        expected = re.sub(r"\r\n?|\n", lambda _: r"\n", expected)
        expected = expected.replace(",", r"\,").replace(";", r"\;")
        if summary != expected:
            raise InputError("SUMMARY disagrees with UID topic or offset")
    try:
        anchor = date.fromordinal(slot_date.toordinal() - offset)
    except ValueError as exc:
        raise InputError("UID offset puts anchor outside the supported calendar") from exc
    return uid, topic, offset, slot_date, anchor


def parse_snapshot(raw: bytes) -> Snapshot:
    """Parse the limited Review Calendar dialect from bytes."""
    lines = unfold(raw)
    if len(lines) < 3 or lines[0].upper() != "BEGIN:VCALENDAR" or lines[-1].upper() != "END:VCALENDAR":
        raise InputError("expected exactly one VCALENDAR")
    calendar = {}
    event = None
    topic, anchor = None, None
    slots: Dict[int, date] = {}
    seen_uids = set()
    for line in lines[1:-1]:
        upper = line.upper()
        if upper == "BEGIN:VEVENT":
            if event is not None:
                raise InputError("nested VEVENT is not supported")
            event = {}
            continue
        if upper == "END:VEVENT":
            if event is None:
                raise InputError("unexpected END:VEVENT")
            if len(slots) >= MAX_EVENTS:
                raise InputError(f"more than {MAX_EVENTS} events")
            uid, event_topic, offset, slot_date, event_anchor = _slot(event)
            if uid in seen_uids or offset in slots:
                raise InputError("duplicate event UID or slot offset")
            if topic is not None and event_topic != topic:
                raise InputError("all events must have the same exact UID topic")
            if anchor is not None and event_anchor != anchor:
                raise InputError("event offsets do not imply one common anchor date")
            topic, anchor = event_topic, event_anchor
            seen_uids.add(uid)
            slots[offset] = slot_date
            event = None
            continue
        raw_key, separator, value = line.partition(":")
        key = raw_key.upper()
        if event is not None:
            fields, allowed = event, EVENT_FIELDS
        else:
            fields, allowed = calendar, CALENDAR_FIELDS
        if not separator or key not in allowed:
            raise InputError(f"unsupported calendar property: {raw_key[:64]!r}")
        if key in fields:
            raise InputError(f"duplicate calendar property: {key}")
        fields[key] = value
    if event is not None:
        raise InputError("unclosed VEVENT")
    if calendar.get("PRODID") != PRODID:
        raise InputError("PRODID must identify Review Calendar")
    if calendar.get("VERSION") != "2.0" or calendar.get("CALSCALE", "GREGORIAN").upper() != "GREGORIAN":
        raise InputError("only iCalendar version 2.0 with Gregorian dates is supported")
    if not slots or topic is None or anchor is None:
        raise InputError("no Review Calendar slots to identify a topic and anchor")
    return Snapshot(topic, anchor, slots)


def compare(before: Snapshot, after: Snapshot) -> dict:
    """Compute slot changes and cross-slot shared dates for two snapshots."""
    if before.topic != after.topic:
        raise InputError("before and after topics must match exactly")
    changes = []
    for offset in sorted(before.slots.keys() | after.slots.keys()):
        earlier, later = before.slots.get(offset), after.slots.get(offset)
        if earlier is None:
            status = "added"
        elif later is None:
            status = "removed"
        elif earlier == later:
            status = "unchanged"
        else:
            status = "moved"
        changes.append({
            "offset": offset,
            "status": status,
            "before": earlier.isoformat() if earlier is not None else None,
            "after": later.isoformat() if later is not None else None,
        })
    before_by_date = {day: offset for offset, day in before.slots.items()}
    after_by_date = {day: offset for offset, day in after.slots.items()}
    shared_dates = [
        {"date": day.isoformat(), "before_offset": before_by_date[day], "after_offset": after_by_date[day]}
        for day in sorted(before_by_date.keys() & after_by_date.keys())
        if before_by_date[day] != after_by_date[day]
    ]
    return {
        "topic": before.topic,
        "before_anchor": before.anchor.isoformat(),
        "after_anchor": after.anchor.isoformat(),
        "changes": changes,
        "shared_dates": shared_dates,
    }


def read_snapshot(path: Path) -> Snapshot:
    try:
        with path.open("rb") as stream:
            raw = stream.read(MAX_BYTES + 1)
        return parse_snapshot(raw)
    except (OSError, InputError) as exc:
        raise InputError(f"{str(path)!r}: {exc}") from exc


def markdown(report: dict) -> str:
    """A structural handoff with no topic, filenames, UIDs or other event text."""
    changed = [s for s in report["changes"] if s["status"] != "unchanged"]
    lines = [
        "# Schedule changes", "",
        f'Reference date {report["before_anchor"]} → {report["after_anchor"]}', "",
        f'Changed slots {len(changed)} / {len(report["changes"])} · '
        f'Dates reused by another slot {len(report["shared_dates"])}', "",
    ]
    if changed:
        lines.extend(["| Day offset | Change | Before | After |", "| ---: | --- | --- | --- |"])
        for row in changed:
            offset = row["offset"]
            label = f"+{offset}" if offset > 0 else str(offset)
            lines.append(f'| {label} | {row["status"]} | {row["before"] or "—"} | {row["after"] or "—"} |')
    if report["shared_dates"]:
        lines.extend(["", "## Check before importing", ""])
        for entry in report["shared_dates"]:
            lines.append(
                f'- [ ] {entry["date"]} · old offset {entry["before_offset"]}, '
                f'new offset {entry["after_offset"]}'
            )
    lines.extend(["", "Only the two exported snapshots were compared. Review dates before sharing."])
    return "\n".join(lines) + "\n"


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", metavar="BEFORE.ics", type=Path)
    parser.add_argument("after", metavar="AFTER.ics", type=Path)
    parser.add_argument("--format", choices=("json", "markdown"), default="json",
                        help="write full JSON or a topic-free Markdown summary")
    parser.add_argument("--no-topic", action="store_true", help="omit the topic from JSON")
    parser.add_argument("--check", action="store_true",
                        help="exit 1 on changes, 0 when equal and 2 on input errors")
    args = parser.parse_args(argv)
    try:
        report = compare(read_snapshot(args.before), read_snapshot(args.after))
    except InputError as exc:
        message = str(exc)
        if args.no_topic or args.format == "markdown":
            message = "cannot compare these snapshots. Check the paths, format and matching topics."
        parser.exit(2, f"{parser.prog}: error: {message}\n")
    if args.format == "markdown":
        # Keep the redirected file UTF-8 on Windows too.
        sys.stdout.buffer.write(markdown(report).encode("utf-8"))
    else:
        if args.no_topic:
            report.pop("topic")
        json.dump(report, sys.stdout, indent=2, ensure_ascii=True)
        sys.stdout.write("\n")
    changed = any(row["status"] != "unchanged" for row in report["changes"])
    return int(args.check and changed)


if __name__ == "__main__":
    raise SystemExit(main())
