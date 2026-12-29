"""Check simulator ground-only reference against an official NTIA ITM checkout.

Run on Linux from the simulator repository:
node scripts/ground_profiles.mjs | python scripts/compare_itm.py /path/to/itm
The local ITM source is compiled in a temporary directory with POSIX
include delimiters and the Windows DLL attribute omitted. No networking.
"""
import argparse
from collections import Counter
import csv
import ctypes as c
import json
from pathlib import Path
import subprocess
import sys
import tempfile

import numpy as np


def build(src, out):
    compile_sources = []
    for p in sorted(list(src.glob("src/*.cpp")) + list(src.glob("include/*.h"))):
        dest = out / p.relative_to(src)
        dest.parent.mkdir(exist_ok=True)
        text = p.read_text(encoding="utf-8-sig")
        lines = text.splitlines(True)
        dest.write_text("".join(s.replace(chr(92), "/") if s.startswith("#include") else s for s in lines))
        if dest.suffix == ".cpp":
            compile_sources.append(str(dest))
    binary = out / "itm.so"
    subprocess.run(["g++", "-std=c++17", "-D__declspec(x)=", "-O2", "-fPIC", "-shared",
                    *compile_sources, "-o", str(binary)], check=True)
    fn = c.CDLL(str(binary)).ITM_P2P_TLS
    d, i = c.c_double, c.c_int
    fn.restype = i
    fn.argtypes = [d, d, c.POINTER(d), i, d, d, i, d, d, i, d, d, d, c.POINTER(d), c.POINTER(c.c_long)]
    return fn


def predict(fn, args, profile):
    a, b, eps, sig, refr, mhz, pol, climate, t, loc, sit, mdvar = args
    vec = (c.c_double * len(profile))(*profile)
    value, warn = c.c_double(), c.c_long()
    status = fn(a, b, vec, int(climate), refr, mhz, int(pol), eps, sig, int(mdvar),
                t, loc, sit, c.byref(value), c.byref(warn))
    if status not in (0, 1):
        raise ValueError(status)
    return value.value, warn.value


def compare(src, fn):
    with (src / "p2p.csv").open() as vals, (src / "pfls.csv").open() as data:
        vals = csv.reader(vals)
        next(vals)
        errors = []
        for row, heights in zip(vals, csv.reader(data), strict=True):
            *args, expected = map(float, row)
            value, warn = predict(fn, args, list(map(float, heights)))
            errors.append(abs(value - expected))
    print("official cases", len(errors), "largest difference", max(errors), "dB")
    assert len(errors) == 5 and max(errors) < .01
    results = {"day": [], "night": []}
    for line in sys.stdin:
        scene, a, b, sim, profile = json.loads(line)
        assert profile[0] + 3 == len(profile) and profile[0]*profile[1] > 1000
        itm, warn = predict(fn, [a,b,15,.008,301,915,1,5,50,50,50,12], profile)
        results[scene].append((sim-itm, warn, a>=3 or b>=3))
    for scene, values in results.items():
        if not values: continue
        print(scene, "warnings", Counter(hex(w) for _,w,_ in values))
        for label, bucket in [("all", values), ("unflagged", [x for x in values if not x[1]]),
                              ("camp", [x for x in values if x[2]])]:
            if not bucket: continue
            delta = np.array([x[0] for x in bucket])
            print(scene, label, len(delta), "sim - ITM p05/50/95", np.round(np.percentile(delta, [5,50,95]), 2),
                  "median abs", round(np.median(abs(delta)),2), ">6 dB", (abs(delta)>6).sum())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    src = parser.parse_args().checkout
    with tempfile.TemporaryDirectory() as temp:
        compare(src, build(src, Path(temp)))
