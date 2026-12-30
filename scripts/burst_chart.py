"""Render the queue and message mix figures from the minute-level burst studies."""
import csv
from pathlib import Path

root = Path(__file__).resolve().parents[1]

def read(case):
    with (root / 'out/receivers' / f'burst-{case}.csv').open() as f:
        rows = list(csv.DictReader(f))
    assert [int(r['minute']) for r in rows] == list(range(1, 63))
    assert all(sum(int(r[k + '_requests']) for k in ('dm', 'public', 'group')) == 0 for r in rows[2:])
    return rows[1:]  # minute two is the instant of Stop

base = read('mixed')
x = lambda minute: 55 + 9 * minute
def y(top, amount, limit):
    return top + 137 * (1 - amount / limit)

def label(x, y, s, size=15, color='#c5dadd', align='start', weight=500):
    return (f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" '
            f'text-anchor="{align}" font-weight="{weight}">{s}</text>')

def axis(top, ticks):
    for tick in ticks:
        h = y(top, tick, ticks[-1])
        parts.append(f'<path d="M55 {h}H595" stroke="#32515b"/>')
        parts.append(label(46, h + 5, tick, align='end'))
    for minute in range(0, 61, 10):
        parts.append(label(x(minute), top + 157, 'Stop' if minute == 0 else '+' + str(minute), align='middle'))

def legend(left, top, name, color, style=''):
    parts.append(f'<path d="M{left} {top}h22" stroke="{color}" stroke-width="4" {style}/>')
    parts.append(label(left + 29, top + 5, name))

parts = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 624 526" font-family="Arial, sans-serif" role="img">',
         '<title>Sixty minutes after the text burst</title>',
         '<desc>Mean queue depth falls from 15 to 4 copies per radio. DM relays initially account for almost all starts. GPS reports later dominate.</desc>',
         '<rect width="624" height="526" rx="14" fill="#102731"/>',
         label(20, 31, 'Packets waiting per radio', 20, '#f7faff', weight=700),
         label(600, 30, '510 radios · limit 16', 15, align='end')]
axis(83, [0, 4, 8, 12, 16])
for case, left, name, color, style in [
        ('none', 436, 'No burst', '#a0bac7', 'stroke-dasharray="3 4"'),
        ('history128', 209, '128 IDs · trial', '#ffc169', 'stroke-dasharray="8 4"'),
        ('mixed', 21, '32 IDs · EF27', '#a6f08b', '')]:
    legend(left, 58, name, color, style)
    points = ' '.join(f'{x(i)},{y(83, float(r["per_radio"]), 16):.2f}' for i,r in enumerate(read(case)))
    parts.append(f'<polyline fill="none" stroke="{color}" stroke-width="2.6" {style} points="{points}"/>')
parts.append(label(20, 281, 'Transmissions per minute', 20, '#f7faff', weight=700))
parts.append(label(600, 280, 'EF27 · 32 IDs', 15, align='end'))
colors = ['#cd9efa', '#58d1e7', '#a0bac7']
for left, name, color in zip([21,209,436], ['DM relays', 'Positions', 'Other starts'], colors):
    legend(left, 307, name, color)
axis(330, [0, 800, 1600, 2400])
for minute, r in enumerate(base[1:]):
    total = int(r['tx'])
    assert total <= 2400
    dm, gps = int(r['dm_relays']), int(r['gps_tx'])
    h = 0
    for color, n in zip(colors, [dm, gps, total - dm - gps]):
        h += n
        if n:
            parts.append(f'<rect x="{x(minute)+1}" y="{y(330,h,2400):.2f}" width="7" height="{137*n/2400:.2f}" fill="{color}"/>')
parts.extend([label(312, 513, 'Simulated minutes after Stop', 16, align='middle'), '</svg>'])
(root / 'charts/burst-recovery.svg').write_text('\n'.join(parts) + '\n')
