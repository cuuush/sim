"""Crowd model: node carriers moving between camps, stages and wander areas,
with batteries, arrivals, departures and dropouts. All parameters are guesses
for a synthetic test, not measurements."""
from __future__ import annotations

import math
import random
from dataclasses import dataclass, field

from . import geo
from .schedule import END, START, Timetable, local_hour

WALK_MPS = (0.9, 1.4)
SPILL_P = 0.15          # fraction of a stage crowd standing just outside the drawn area
SPILL_M = 40.0


@dataclass
class Params:
    n_nodes: int = 1200
    squad_frac: float = 0.65        # has an exact squad channel -> squad gets full position cadence
    proxy_frac: float = 0.20        # phone MQTT proxy enabled ("every node a gateway")
    proxy_online_p: float = 0.5     # share of hours the phone has data (EF cell coverage is spotty)
    optout_frac: float = 0.10       # OK-to-MQTT off
    charger_frac: float = 0.55      # recharges at camp during the day
    night_off_frac: float = 0.15    # switches the node off at camp overnight
    late_arrival_frac: float = 0.15
    early_leave_frac: float = 0.10
    lost_per_day: float = 0.03      # node lost/broken (permanent dropout) hazard
    seed: int = 1


@dataclass
class Person:
    idx: int
    node: int                 # Meshtastic node number
    camp: int
    affinity: list[float]
    squad: bool
    proxy: bool
    optout: bool
    charger: bool
    night_off: bool
    arrive: float
    leave: float
    lost_at: float
    cap_h: float
    batt_h: float
    x: float = 0.0
    y: float = 0.0
    tx: float = 0.0
    ty: float = 0.0
    area: tuple = ("camp", 0)
    next_decide: float = 0.0
    speed: float = 1.2
    on: bool = False
    dead_batt: bool = False
    present: bool = False
    db_cap: int = 120          # firmware node DB size (nRF52/ESP32 120; ESP32-S3 8 MB 200)


def _point_in(r: geo.Rect, rng: random.Random, spill: bool = False) -> tuple[float, float]:
    if spill:
        # a point in the ring 0..SPILL_M outside the rectangle
        while True:
            x = rng.uniform(-r.w / 2 - SPILL_M, r.w / 2 + SPILL_M)
            y = rng.uniform(-r.h / 2 - SPILL_M, r.h / 2 + SPILL_M)
            if abs(x) > r.w / 2 or abs(y) > r.h / 2:
                return r.cx + x, r.cy + y
    return r.cx + rng.uniform(-r.w / 2, r.w / 2), r.cy + rng.uniform(-r.h / 2, r.h / 2)


class Crowd:
    def __init__(self, p: Params, tt: Timetable):
        self.p = p
        self.tt = tt
        self.rng = random.Random(p.seed)
        rng = self.rng
        # camp sizes: a few big camps, many small
        w = [1.0 / (i + 1) ** 0.6 for i in range(len(geo.CAMPS))]
        rng.shuffle(w)
        self.people: list[Person] = []
        used = set()
        cap_rng = random.Random(p.seed + 404)
        for i in range(p.n_nodes):
            node = rng.getrandbits(32)
            while node in used or node < 16:
                node = rng.getrandbits(32)
            used.add(node)
            camp = rng.choices(range(len(geo.CAMPS)), weights=w)[0]
            late = rng.random() < p.late_arrival_frac
            arrive = START + (rng.uniform(22, 30) * 3600 if late else rng.uniform(0, 6 * 3600))
            early = rng.random() < p.early_leave_frac
            leave = (START + rng.uniform(3 * 86400 + 6 * 3600, 3 * 86400 + 18 * 3600)) if early else END + 1
            lost = START + rng.expovariate(p.lost_per_day / 86400.0) if p.lost_per_day else math.inf
            cap = min(120.0, max(12.0, rng.lognormvariate(math.log(36), 0.4)))
            pr = Person(i, node, camp, [rng.lognormvariate(0, 0.6) for _ in geo.STAGES],
                        rng.random() < p.squad_frac, rng.random() < p.proxy_frac,
                        rng.random() < p.optout_frac, rng.random() < p.charger_frac,
                        rng.random() < p.night_off_frac, arrive, leave, lost, cap, cap)
            c = geo.CAMPS[camp]
            pr.x, pr.y = _point_in(c, rng)
            pr.tx, pr.ty = pr.x, pr.y
            pr.area = ("camp", camp)
            pr.speed = rng.uniform(*WALK_MPS)
            pr.next_decide = arrive + rng.uniform(0, 900)
            pr.db_cap = 200 if cap_rng.random() < 0.4 else 120
            self.people.append(pr)

    # ------------------------------------------------------------ choices
    def _choose(self, pr: Person, t: float, active: dict) -> tuple:
        h = local_hour(t)
        if 3 <= h < 10:
            w_camp = 25.0
        elif 10 <= h < 13:
            w_camp = 4.0
        elif 13 <= h < 18:
            w_camp = 1.2
        elif 18 <= h or h < 1:
            w_camp = 0.5
        else:
            w_camp = 2.0
        opts = [("camp", pr.camp)]
        ws = [w_camp]
        c = geo.CAMPS[pr.camp]
        for si, st in active.items():
            s = geo.STAGES[si]
            d = math.hypot(s.cx - c.cx, s.cy - c.cy)
            opts.append(("stage", si))
            ws.append(3.0 * st.pop * geo.STAGE_CAPACITY[si] * pr.affinity[si] * math.exp(-d / 2500))
        night = h < 10 and h >= 2
        for wi in range(len(geo.WANDER)):
            opts.append(("wander", wi))
            ws.append(0.05 if night else 0.35)
        return self.rng.choices(opts, weights=ws)[0]

    def _stay_p(self, pr: Person, t: float, active: dict) -> float:
        kind, i = pr.area
        h = local_hour(t)
        if kind == "stage":
            st = active.get(i)
            if st is None:
                return 0.0
            return 0.92 if st.headliner else 0.8
        if kind == "camp":
            return 0.95 if (3 <= h < 10) else 0.55
        return 0.5

    def _go(self, pr: Person, area: tuple) -> None:
        kind, i = area
        rect = geo.STAGES[i] if kind == "stage" else geo.CAMPS[i] if kind == "camp" else geo.WANDER[i]
        spill = kind == "stage" and self.rng.random() < SPILL_P
        pr.tx, pr.ty = _point_in(rect, self.rng, spill)
        pr.area = area

    # --------------------------------------------------------------- step
    def warm_up(self, until: float, dt: float = 60.0) -> None:
        """Replay the same moves and battery use as a continuous run from Thursday."""
        t = START
        while t < until:
            self.step(t, min(dt, until - t))
            t += dt

    def step(self, t: float, dt: float) -> None:
        rng = self.rng
        active = self.tt.active(t)
        h = local_hour(t)
        for pr in self.people:
            pr.present = pr.arrive <= t < pr.leave
            if not pr.present:
                pr.on = False
                continue
            # decisions
            if t >= pr.next_decide:
                pr.next_decide = t + 900
                if rng.random() > self._stay_p(pr, t, active):
                    area = self._choose(pr, t, active)
                    if area != pr.area:
                        self._go(pr, area)
            # walk
            dx, dy = pr.tx - pr.x, pr.ty - pr.y
            d = math.hypot(dx, dy)
            step = pr.speed * dt
            if d > step:
                pr.x += dx / d * step
                pr.y += dy / d * step
            else:
                pr.x, pr.y = pr.tx, pr.ty
                # mill around a little (GPS jitter + shuffling)
                pr.x += rng.gauss(0, 4)
                pr.y += rng.gauss(0, 4)
                pr.tx, pr.ty = pr.x, pr.y
            # power
            at_camp = pr.area[0] == "camp" and d <= step
            if t >= pr.lost_at:
                pr.on = False
                continue
            if pr.night_off and at_camp and (2 <= h < 9):
                pr.on = False
            elif pr.dead_batt:
                pr.on = False
            else:
                pr.on = True
            if pr.on:
                pr.batt_h -= dt / 3600.0
                if pr.batt_h <= 0:
                    pr.batt_h = 0.0
                    pr.dead_batt = True
                    pr.on = False
            if pr.charger and at_camp and 9 <= h < 15 and pr.batt_h < pr.cap_h:
                pr.batt_h = min(pr.cap_h, pr.batt_h + pr.cap_h / 3.0 * dt / 3600.0)
                if pr.dead_batt and pr.batt_h > 0.2 * pr.cap_h:
                    pr.dead_batt = False

    def proxy_online(self, pr: Person, t: float) -> bool:
        if not (pr.proxy and pr.on):
            return False
        hr = int(t // 3600)
        # deterministic per (node, hour)
        return ((pr.node * 2654435761 + hr * 40503) & 0xFFFF) / 65536.0 < self.p.proxy_online_p
