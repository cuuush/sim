"""Build the standalone phone-sized evidence page from the verified CSVs."""
from csv import DictReader
from html import escape
from pathlib import Path
from statistics import mean

from festival_summary import load, total

site = Path(__file__).resolve().parents[1] / "web"


def private_example():
    with (site.parent / "out/receivers/scenarios.csv").open() as data:
        rows = [r for r in DictReader(data) if r["scenario"] == "gate" and r["activity"] == "routine"]
    assert len(rows) == 2
    lines = []
    for r in rows:
        result = f"{r['delivered']}/{r['targets']}" + ("*" if r["truncated"] == "true" else "")
        lines.append(f"""<tr><th>{r['preset'].removeprefix("Medium")}</th><td>{result}</td>
        <td>{float(r['wait_s']):.2f} s</td><td>{float(r['last_delivery_s']):.2f} s</td>
        <td>{r['distinct_forwarders']}</td></tr>""")
    return '<table><thead><tr><th>Medium</th><th>Friends</th><th>Wait</th><th>Last delivery</th><th>Relays</th></tr></thead><tbody>' + ''.join(lines) + '</tbody></table>'


def bar(label, value, tone="good", note=""):
    return (f'<div class="pair"><span>{escape(label)}</span><b>{value:.1f}%</b></div>'
            f'<div class="track"><i class="{tone}" style="width:{value:.2f}%"></i></div>'
            f'<small>{escape(note)}</small>')


def settings(scenario):
    rows = [r for r in load("summary") if r["scenario"] == scenario
            and r["users"] == "500" and r["group_size"] == "5"]
    cells = []
    for r in sorted(rows, key=lambda r:(r["preset"],r["hops"])):
        cells.append(f"""<tr><th>{r['preset'].removeprefix('Medium')} · {r['hops']}</th>
          <td>{float(r['mean_pct']):.1f}%</td><td>{r['all_received']}</td>
          <td>{float(r['median_wait95_s']):.1f}s</td><td>{float(r['mean_busy_pct']):.1f}%</td></tr>""")
    return """<table><thead><tr><th>Modem<br>· hops</th><th>Member<br>delivery</th>
    <th>All 4<br>/625</th><th>P95<br>wait</th><th>Busy</th></tr></thead>
    <tbody>""" + "".join(cells) + "</tbody></table>"


def rows_for_plans():
    return [r for r in load("holdout") if r["scene"] == "night"]


def timing():
    """Separate matched timer comparisons from the one-layout client trial."""
    checks = [r for r in load("receiver") if r["scenario"] == "spread"]
    cells = []
    for mode in ("MediumFast", "MediumTurbo"):
        for hops in ("2", "3"):
            sample = [r for r in checks if r["preset"] == mode and r["hops"] == hops]
            rates = []
            for policy in ("stock", "restart"):
                rows = [r for r in sample if r["policy"] == policy]
                assert sorted(int(r["seed"]) for r in rows) == list(range(42, 47))
                rates.append(100 * total(rows, "delivered") / (500 * len(rows)))
            cells.append(f'<tr><th>{mode.removeprefix("Medium")} · {hops}</th>'
                         f'<td>{rates[0]:.1f}%</td><td>{rates[1]:.1f}%</td></tr>')
    return ('<table><thead><tr><th>Modem · hops</th><th>Current</th>'
            '<th>Restart wait</th></tr></thead><tbody>' + ''.join(cells) + '</tbody></table>')


def phone():
    checks = [r for r in load("phone") if r["scenario"] == "spread" and r["chat_size"] == "5"
              and r["hops"] == "2" and r["preset"] == "MediumTurbo" and r["seed"] == "42"]
    baseline, retry = (next(r for r in checks if r["policy"] == policy)
                       for policy in ("stock", "retry"))
    return (f'With MediumTurbo at two hops in one layout, phone retries changed delivery from '
            f'{baseline["delivered"]} to {retry["delivered"]} of 500 intended copies. '
            f'Originating text transmissions, including background channel texts, rose from '
            f'{baseline["text_origins"]} to {retry["text_origins"]}. Other layouts can differ.')


def placement():
    result = []
    for plan, label in [('canopy','5 at 2.4 m'), ('stock','5 at 3 m'), ('random','6 random, 3 m'),
                        ('tall','5 at 5 m'), ('sherwood','5 + Sherwood, 3 m')]:
        rows = [r for r in held if r["plan"] == plan and r["area"] == "All cards"]
        cards = total(rows, 'cards')
        up = total(rows, 'can_uplink')
        down = total(rows, 'can_hear')
        result.append(bar(label,100*up/cards,'good' if plan == 'sherwood' else 'blue',
                          f'{up:,} of {cards:,} can reach camp · {down:,} can hear camp'))
    return "".join(result)


def places():
    rows = []
    for name in dict.fromkeys(r["area"] for r in held if r["area"] != 'All cards'):
        area = [r for r in held if r["area"] == name]
        numbers = []
        for plan in ("stock","sherwood"):
            sample = [r for r in area if r["plan"] == plan]
            count = total(sample,'cards')
            numbers.append(total(sample,'can_uplink'))
        rows.append(f'<tr><th>{escape(name)}</th><td>{count:,}</td>'
                    f'<td>{100*numbers[0]/count:.1f}%</td><td>{100*numbers[1]/count:.1f}%</td></tr>')
    return ('<table><thead><tr><th>Area</th><th>Cards</th><th>5 sites</th><th>+1 east</th></tr></thead><tbody>'
            + ''.join(rows) + '</tbody></table>')


def pressure():
    result = []
    for plan,label in [('stock','5 beacons'),('sherwood','5 + Sherwood')]:
        rows = [r for r in load("delivery") if r["plan"] == plan and r["area"]=="All cards"]
        hits=total(rows,'delivered')
        targets=total(rows,'targets')
        result.append(bar(label,100*hits/targets,'gold',
                          f'{hits:,} of {targets:,} copies · {mean(float(x["busy_median_pct"]) for x in rows):.1f}% busy'))
    return ''.join(result)


held = rows_for_plans()
page = """<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0d1519">
<link rel="icon" href="./mark.svg"><title>Field planning · Forest Mesh</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;background:#0d1519;color:#edf4f2;max-width:680px;
font:16px/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums;padding:22px clamp(14px,4vw,32px) 50px}
nav,.pair{display:flex;justify-content:space-between;gap:10px;align-items:center}
nav{font-size:14px}a{color:#84e3fe;text-underline-offset:4px}h1,h2{line-height:1.15;letter-spacing:-.03em}
h1{font-size:clamp(32px,7vw,44px);margin:30px 0 12px}h2{margin:6px 0 12px;font-size:26px}
p{color:#c4d3d7;margin:12px 0 18px}b,strong{color:#f5fffb}
section{padding:24px 0 12px;border-top:1px solid #2b3d46}
.kicker{color:#b6ff91;font-weight:700;font-size:12px;letter-spacing:.11em;text-transform:uppercase}
small{display:block;color:#a5b8c0;font-size:13px}details{margin:14px 0}
summary{cursor:pointer;color:#90e3ff;padding:9px 0;font-weight:600}
.track{margin:5px 0;background:#22333b;overflow:hidden;border-radius:2px}
i{display:block;height:9px}.blue{background:#70cde8}.good{background:#b6ff91}.gold{background:#ffbf57}
.pair{font-size:15px;margin-top:16px}
table{width:100%;border-collapse:collapse;font-size:clamp(11px,3.4vw,15px);line-height:1.3}
th,td{text-align:right;padding:10px 1px;border-bottom:1px solid #344852}
thead th{font-weight:500;color:#adc1c8}th:first-child{text-align:left}
td:first-of-type{color:#b6ff91;font-weight:600}
strong{font-weight:670}footer{padding-top:20px;border-top:1px solid #33464c}
</style></head>
<body>
<nav><a href="./">← Forest Mesh</a><span>Electric Forest · Simulation</span></nav>
<main><h1>Can the group get the message?</h1>
<p>Five friends, one encrypted broadcast, four intended recipients. A relay can repeat the message without anyone else in the group receiving it.</p>
<section><span class="kicker">Five-camp study · One send</span><h2>Texting from the gate</h2>
<p>Four friends, three relay hops and routine traffic. This layout has 250 T1000-E cards, 250 X1s and five camp radios. Wait and last delivery are measured from the request.</p>
""" + private_example() + """
<p>Relays count distinct radios that forwarded this message, including encrypted copies. A late relay can send after every friend has received it.</p>
<p><a href="./?scenario=gate">Try the ten-camp scenario →</a> · <a href="https://github.com/cuuush/sim/blob/main/out/receivers/scenarios.csv">Timing data ↗</a></p>
<p>This single simulated send cannot establish a better preset. The studies below used an earlier receiver model with one sensitivity per modem and pairwise collision checks.</p></section>
<section><span class="kicker">01 · Earlier stage change study</span><h2>Compare airtime and delivery</h2>
<p>Across five simulated layouts, 125 of 500 radio users text over one minute as stage crowds move. Each layout has 50,000 people and five 3 m camp beacons. Each sender makes one attempt per channel text. Other radios can relay it.</p>
""" + settings('spread') + """
<p><strong>Try MediumTurbo with two and three hops.</strong> Two delivered more copies to individual friends. Three reached all four friends on more messages in this test.</p>
<details id="timing"><summary>Does radio timing change the result?</summary>
<p>The radio driver can restart a queued transmit timer after receiving a packet. Compare member delivery in the same five layouts with a new wait after every clean receive. This tests one possible behavior of the driver under load.</p>
""" + timing() + """
<p>In <strong>Network load → Results</strong>, run the timing check for your own layout. Real radios may handle damaged frames and closely spaced notifications differently.</p>
<p><strong>Phone app retries</strong> are a separate choice in Network load settings. The sender can try again if it hears no relay echo. """ + phone() + """</p>
<a href="https://cuuush.github.io/sim/wiki/receiver.html">Receiver audit and matched tests ↗</a></details>
<details><summary>What if all 125 press send at once?</summary>""" + settings('surge') + """
<p>Timing changes the outcome. Simultaneous requests enter separate radio queues. A collision can suppress later relays, so a sharper burst can sometimes score better in this model.</p></details>
<small>Fast and Turbo mean MediumFast and MediumTurbo. All 4 counts complete messages out of 625. P95 shows the median across runs of the 95th percentile wait to start for requests that transmitted. Busy is mean handheld median RF occupancy.</small></section>
<section><span class="kicker">02 · Camp placement</span><h2>Which radios can reach camp?</h2>
<p>Direct MediumFast uplinks at night across 20 additional layouts. Each bar counts cards that could reach at least one beacon before traffic or relays.</p>
""" + placement() + """
<details><summary>Check all seven stages and camp</summary>""" + places() + """</details>
<p>Test the east side near Sherwood Tent Only, subject to permission. Check Ranch Arena separately. The extra site still left nearly one in three Ranch cards without a direct uplink.</p></section>
<section><span class="kicker">03 · Loaded network</span><h2>Did a sixth site help chat?</h2>
<p>With stationary night crowds, the same 125 people text over a minute on MediumFast at three hops in each of five layouts.</p>
""" + pressure() + """
<p>The extra site improved the direct path into camp. Under heavy load, group delivery stayed near one in four. Check traffic before adding more relays.</p></section>
<section><span class="kicker">04 · Receipts</span><h2>What can the sender tell?</h2>
<p>A direct message can get an acknowledgment from the recipient’s radio. A group broadcast has no individual receipts. Ask for an “OK” and follow up by DM if the meetup matters.</p>
<p>Choose <strong>Direct</strong>, tap a receiver and reopen Direct to compare automatic next-hop learning with a cold start or a traceroute. In Delivery, look for the difference between a relay echo and a recipient ACK. <a href="https://cuuush.github.io/sim/wiki/faq.html#sending-messages">Messaging FAQ →</a></p></section></main>
<footer><strong>Simulated estimates</strong><p>Card fit, body loss, forest, vehicles, timing and crowds still need field measurements. Use the locally agreed radio preset at the festival.</p>
<nav><a href="./">Open simulator</a><a href="https://cuuush.github.io/sim/wiki/festival.html">Methods and data ↗</a></nav></footer>
</body></html>
"""
(site / 'study.html').write_text(page, encoding='utf-8')
