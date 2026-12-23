"""FAKE set schedule for a 4-day festival (Thu-Sun), with nightly headliners.

Times are Unix seconds. Local time is EDT (UTC-4)."""
from __future__ import annotations

import random
from dataclasses import dataclass
from datetime import datetime, timezone

from .geo import STAGES

TZ_OFFSET = -4 * 3600                      # EDT
# Sim window: Thu 2027-06-24 12:00 EDT -> Mon 2027-06-28 12:00 EDT
START = int(datetime(2027, 6, 24, 16, 0, tzinfo=timezone.utc).timestamp())
DAYS = 4
END = START + DAYS * 86400


def local_hour(t: float) -> float:
    return ((t + TZ_OFFSET) % 86400) / 3600.0


def local_day(t: float) -> int:
    """0 = Thu, 1 = Fri, ... (day boundary at 06:00 local, so 01:00 Sat counts as Fri night)."""
    return int((t + TZ_OFFSET - 6 * 3600 - (START + TZ_OFFSET - 12 * 3600)) // 86400)


def at_local(day: int, hh: float) -> int:
    """Unix time of local hour hh (may be >= 24) on festival day `day` (0 = Thu)."""
    thu_midnight_local = START - 12 * 3600       # START is 12:00 local Thu
    return int(thu_midnight_local + day * 86400 + hh * 3600)


@dataclass
class Set:
    stage: int
    start: int
    end: int
    pop: float
    headliner: bool = False


def build(seed: int = 7) -> list[Set]:
    rng = random.Random(seed)
    sets: list[Set] = []
    for day in range(DAYS):
        for si, _s in enumerate(STAGES):
            if day == 0:
                if si > 2:
                    continue
                open_h, close_h = 17.0, 25.0
            else:
                open_h, close_h = 13.0, 26.0 if si < 4 else 24.0
            h = open_h + si * 0.25                    # stagger stages by 15 min
            while h + 1.25 <= close_h + 0.01:
                # later sets draw bigger crowds
                ramp = 0.4 + 0.6 * min(1.0, max(0.0, (h - 13.0) / 9.0))
                pop = rng.lognormvariate(0, 0.45) * ramp
                sets.append(Set(si, at_local(day, h), at_local(day, h + 1.25), pop))
                h += 1.5
        # headliners (fake): S1 nightly 22:30-24:00, S2 23:45-01:15, S3 sunset Fri/Sat 20:45-22:00
        sets = [x for x in sets if not (x.stage == 0 and x.start < at_local(day, 24.0) and x.end > at_local(day, 22.5))]
        sets.append(Set(0, at_local(day, 22.5), at_local(day, 24.0), 6.0 if day else 4.0, True))
        if day:
            sets = [x for x in sets if not (x.stage == 1 and x.start < at_local(day, 25.25) and x.end > at_local(day, 23.75))]
            sets.append(Set(1, at_local(day, 23.75), at_local(day, 25.25), 3.5, True))
        if day in (1, 2):
            sets = [x for x in sets if not (x.stage == 2 and x.start < at_local(day, 22.0) and x.end > at_local(day, 20.75))]
            sets.append(Set(2, at_local(day, 20.75), at_local(day, 22.0), 3.0, True))
    sets.sort(key=lambda x: x.start)
    return sets


class Timetable:
    def __init__(self, sets: list[Set]):
        self.sets = sets

    def active(self, t: float, lead: float = 0.0) -> dict[int, Set]:
        """Stage -> set playing at t (or starting within `lead` s; headliners pull 30 min early)."""
        out: dict[int, Set] = {}
        for s in self.sets:
            pre = 1800 if s.headliner else lead
            if s.start - pre <= t < s.end:
                cur = out.get(s.stage)
                if cur is None or s.pop > cur.pop:
                    out[s.stage] = s
        return out
