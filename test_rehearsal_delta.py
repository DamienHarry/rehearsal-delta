"""Black-box tests for the local Review Calendar export comparison CLI."""

from datetime import date, timedelta
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


CLI = Path(__file__).with_name("rehearsal_delta.py").resolve()
PRODUCT = "PRODID:-//Review Calendar//EN"
TOPIC = "戲曲排練"


def fold(line):
    """Wrap at <= 75 UTF-8 octets, preserving all logical property text."""
    pieces = []
    current = ""
    for char in line:
        if len((current + char).encode("utf-8")) > 75:
            pieces.append(current)
            current = " "
        current += char
    return "\r\n".join([*pieces, current])


def calendar(anchor, offsets, topic=TOPIC, folded=False):
    anchor = date.fromisoformat(anchor)
    escaped = topic.replace("\\", "\\\\").replace("\n", "\\n").replace(",", "\\,").replace(";", "\\;")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", PRODUCT, "CALSCALE:GREGORIAN"]
    for offset in offsets:
        day = anchor + timedelta(days=offset)
        end = day + timedelta(days=1)
        lines += [
            "BEGIN:VEVENT",
            f"UID:{day}-{offset}-{topic.encode('utf-8').hex()}@review-calendar.local",
            "DTSTAMP:20261208T120000Z",
            f"DTSTART;VALUE=DATE:{day:%Y%m%d}",
            f"DTEND;VALUE=DATE:{end:%Y%m%d}",
            f"SUMMARY:{escaped} · Day {offset}",
            "END:VEVENT",
        ]
    lines += ["END:VCALENDAR"]
    return ("\r\n".join(fold(line) if folded else line for line in lines) + "\r\n").encode("utf-8")


def run_cli(before, after, *options):
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        paths = [root / "before.ics", root / "after.ics"]
        for path, content in zip(paths, (before, after)):
            path.write_bytes(content)
        return subprocess.run(
            [sys.executable, str(CLI), *map(str, paths), *options],
            cwd=root,
            capture_output=True,
            encoding="utf-8",
            check=False,
            timeout=15,
        )


def change(offset, status, before, after):
    return {"offset": offset, "status": status, "before": before, "after": after}


class RehearsalDeltaCliTests(unittest.TestCase):
    def compare(self, before, after):
        run = run_cli(before, after)
        self.assertEqual(run.returncode, 0, run.stderr)
        return json.loads(run.stdout)

    def assert_rejected(self, before, after):
        run = run_cli(before, after)
        self.assertEqual(run.returncode, 2, run.stderr)
        self.assertEqual(run.stdout.strip(), "")
        self.assertTrue(run.stderr.strip())
        self.assertNotIn("Traceback (most recent call last)", run.stderr)

    def test_three_moved_slots_and_cross_slot_date_overlap(self):
        report = self.compare(calendar("2026-12-19", [0, -7, -1]), calendar("2026-12-20", [-1, 0, -7]))
        self.assertEqual(report["topic"], TOPIC)
        self.assertEqual((report["before_anchor"], report["after_anchor"]), ("2026-12-19", "2026-12-20"))
        self.assertEqual(
            report["changes"],
            [
                change(-7, "moved", "2026-12-12", "2026-12-13"),
                change(-1, "moved", "2026-12-18", "2026-12-19"),
                change(0, "moved", "2026-12-19", "2026-12-20"),
            ],
        )
        self.assertEqual(report["shared_dates"], [{"date": "2026-12-19", "before_offset": 0, "after_offset": -1}])

    def test_leap_day_move_and_added_removed_slots(self):
        before = calendar("2024-03-01", [-1, 0])
        after = calendar("2024-03-02", [-2, 0])
        report = self.compare(before, after)
        self.assertEqual(
            report["changes"],
            [
                change(-2, "added", None, "2024-02-29"),
                change(-1, "removed", "2024-02-29", None),
                change(0, "moved", "2024-03-01", "2024-03-02"),
            ],
        )
        self.assertEqual(report["shared_dates"], [{"date": "2024-02-29", "before_offset": -1, "after_offset": -2}])

    def test_unchanged_slots_are_listed_but_not_reported_as_cross_slot_overlaps(self):
        anchor = "2024-02-29"
        report = self.compare(calendar(anchor, [-1, 0, 1]), calendar(anchor, [1, 0, -1]))
        self.assertEqual(
            report["changes"],
            [
                change(-1, "unchanged", "2024-02-28", "2024-02-28"),
                change(0, "unchanged", "2024-02-29", "2024-02-29"),
                change(1, "unchanged", "2024-03-01", "2024-03-01"),
            ],
        )
        self.assertEqual(report["shared_dates"], [])

    def test_utf8_folding_and_escaped_summary(self):
        topic = "戲曲排練，折子戲；" * 5 + "角色,生;旦\\註"
        before = calendar("2026-12-19", [0], topic, folded=True)
        after = calendar("2026-12-20", [0], topic, folded=True)
        self.assertGreater(before.count(b"\r\n "), 2)
        self.assertTrue(all(len(line) <= 75 for line in before.split(b"\r\n")))
        report = self.compare(before, after)
        self.assertEqual(report["topic"], topic)
        self.assertEqual(report["changes"], [change(0, "moved", "2026-12-19", "2026-12-20")])

    def test_unfolds_before_decoding_multibyte_utf8(self):
        before = calendar("2026-12-19", [0])
        after = calendar("2026-12-20", [0])
        split = after.index(b"SUMMARY:") + len(b"SUMMARY:") + 1
        # A tab is also a valid continuation marker; splitting inside the
        # first CJK character detects an accidental decode-before-unfold.
        after = after[:split] + b"\r\n\t" + after[split:]
        report = self.compare(before, after)
        self.assertEqual(report["topic"], TOPIC)
        self.assertEqual(report["changes"], [change(0, "moved", "2026-12-19", "2026-12-20")])

    def test_rejects_unsupported_timed_recurrence_product_or_topic(self):
        reference = calendar("2026-12-19", [0])
        for sample in (
            reference.replace(PRODUCT.encode(), b"PRODID:-//Other Calendar//EN"),
            reference.replace(b"DTSTART;VALUE=DATE:20261219", b"DTSTART:20261219T100000Z"),
            reference.replace(b"END:VEVENT", b"RRULE:FREQ=DAILY\r\nEND:VEVENT"),
            calendar("2026-12-20", [0], "不同主題"),
        ):
            with self.subTest(sample=sample):
                self.assert_rejected(reference, sample)

    def test_rejects_malformed_uid_dates_or_duplicate_slots_without_json_output(self):
        reference = calendar("2026-12-19", [0])
        for sample in (
            reference.replace(b"END:VCALENDAR\r\n", b""),
            reference.replace(b"@review-calendar.local", b"@other.local"),
            reference.replace(b"DTSTART;VALUE=DATE:20261219", b"DTSTART;VALUE=DATE:20261235"),
            reference.replace(b"DTSTART;VALUE=DATE:20261219", b"DTSTART;VALUE=DATE:20261218"),
            reference.replace(b"DTEND;VALUE=DATE:20261220", b"DTEND;VALUE=DATE:20261221"),
            reference.replace(b"DTEND;VALUE=DATE:20261220\r\n", b""),
            reference.replace(b"Day 0", b"Day 1"),
            calendar("2026-12-19", [0, 0]),
            reference.replace(b"SUMMARY:", b"SUMMARY:\xff"),
        ):
            with self.subTest(sample=sample):
                self.assert_rejected(reference, sample)


class HandoffTests(unittest.TestCase):
    def test_markdown_and_no_topic_never_expose_titles_or_uids(self):
        title = "SECRET_MARKER ](https://private.example/) | 待确认"
        before = calendar("2026-12-19", [-7, -1, 0], title)
        after = calendar("2026-12-20", [-7, -1, 0, 5], title)
        for options in (("--format", "markdown"), ("--no-topic",)):
            result = run_cli(before, after, *options)
            self.assertEqual(result.returncode, 0, result.stderr)
            for token in ("SECRET_MARKER", "private.example", title.encode().hex(), "UID:"):
                self.assertNotIn(token, result.stdout)
            if options[0] == "--no-topic":
                self.assertNotIn("topic", json.loads(result.stdout))
            else:
                self.assertIn("- [ ] 2026-12-19", result.stdout)
                self.assertIn("| +5 | added | — | 2026-12-25 |", result.stdout)
                self.assertIn("Changed slots 4 / 4", result.stdout)

    def test_check_status_preserves_report_and_uses_two_for_bad_input(self):
        before = calendar("2026-12-19", [-1, 0])
        after = calendar("2026-12-19", [-1, 0, 1])
        self.assertEqual(run_cli(before, before, "--check").returncode, 0)
        different = run_cli(before, after, "--check", "--no-topic")
        self.assertEqual(different.returncode, 1)
        self.assertEqual(json.loads(different.stdout)["changes"][2]["status"], "added")
        bad = run_cli(before, b"invalid", "--check", "--format", "markdown")
        self.assertEqual(bad.returncode, 2)
        self.assertFalse(bad.stdout)
        self.assertNotIn("after.ics", bad.stderr)

    def test_rejects_invalid_utc_stamp_version_or_uid_topic(self):
        reference = calendar("2026-12-19", [0])
        for old, new in [
            (b"20261208T120000Z", b"20261208T250000Z"),
            (b"20261208T120000Z", b"20260229T120000Z"),
            (b"20261208T120000Z", b"20261208T120000"),
            (b"DTSTAMP:20261208T120000Z\r\n", b""),
            (b"VERSION:2.0\r\n", b""),
        ]:
            run = run_cli(reference, reference.replace(old, new))
            self.assertEqual(run.returncode, 2, run.stdout)
        for title in ("x"*161, "a\x01b", "🌊"*81):
            raw = calendar("2026-12-19", [0], title)
            self.assertEqual(run_cli(raw, raw).returncode, 2)
        edge = calendar("2026-12-19", [0], "🌊"*80)
        self.assertEqual(run_cli(edge, edge).returncode, 0)


if __name__ == "__main__":
    unittest.main()
