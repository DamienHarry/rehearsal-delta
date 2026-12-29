"""Generate the small, offline IANA offset table used by the planner.

Maintainers only. Install tzdata==2026.6 in an isolated Python environment.
Read the wheel's own TZif files even on systems with a global time zone database.
"""

import argparse
import json
import struct
from datetime import datetime, timezone
from functools import cache
from io import BytesIO
from pathlib import Path
from zoneinfo import ZoneInfo

import tzdata

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = Path(tzdata.__file__).resolve().parent
VERSION = "2026f"
START = int(datetime(2019, 12, 28, tzinfo=timezone.utc).timestamp()) // 60
END = int(datetime(2041, 1, 5, tzinfo=timezone.utc).timestamp()) // 60


def transitions(raw):
    """Explicit UTC transition instants, including any close pairs."""
    pos = 0
    for width, code in [(4, "i"), (8, "q")]:
        magic, version, gmt, std, leaps, count, types, chars = struct.unpack_from(
            ">4sc15x6I", raw, pos
        )
        if magic != b"TZif":
            raise ValueError("Not a TZif file")
        pos += 44
        if version == b"\0" or width == 8:
            return struct.unpack_from(f">{count}{code}", raw, pos)
        pos += count * (width + 1) + types * 6 + chars + leaps * (width + 4) + std + gmt


@cache
def timeline(raw):
    zone = ZoneInfo.from_file(BytesIO(raw))

    def offset(minute):
        seconds = int(
            datetime.fromtimestamp(minute * 60, zone).utcoffset().total_seconds()
        )
        if seconds % 60:
            raise ValueError("Sub-minute zone offset")
        return seconds // 60

    # The POSIX recurrence footers in this release have no same-day pairs.
    # Probe each day to include their transitions after the explicit records.
    probes = set(range(START, END, 24 * 60))
    probes.add(END - 1)
    for second in transitions(raw):
        if START * 60 <= second < END * 60:
            if second % 60:
                raise ValueError("Sub-minute boundary")
            probes.add(second // 60)
    left = START
    values = [offset(left)]
    for right in sorted(probes):
        value = offset(right)
        if value != values[-1]:
            lo, hi = left, right
            while lo + 1 < hi:
                mid = (lo + hi) // 2
                if offset(mid) == value:
                    hi = mid
                else:
                    lo = mid
            if offset(hi - 1) != values[-1] or offset(hi) != value:
                raise ValueError("Unresolved transition")
            values.extend((hi, value))
        left = right
    return tuple(values)


def build():
    if tzdata.IANA_VERSION != VERSION:
        raise ValueError(f"This version expects IANA {VERSION}")
    zones = {}
    series = {}
    for key in sorted((PACKAGE / "zones").read_text(encoding="utf8").splitlines()):
        if (
            key == "Factory"
        ):  # This means an unspecified zone, despite its offset of zero.
            continue
        data = timeline((PACKAGE / "zoneinfo" / key).read_bytes())
        zones[key] = series.setdefault(data, len(series))
    result = {
        "tzdb": VERSION,
        "start": START,
        "end": END,
        "zones": zones,
        "series": list(series),
    }
    return json.dumps(result, separators=(",", ":")) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    target = ROOT / "src/zones.json"
    output = build()
    if args.check:
        if output != target.read_text(encoding="utf8"):
            raise SystemExit("Stale zones.json. Run tools/zones.py to rebuild.")
    else:
        target.write_bytes(output.encode("utf8"))
    print(f"Verified IANA {VERSION}, {len(output)} bytes.")
