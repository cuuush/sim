"""Optional offline report. Build from the archived results using Pandoc."""
import base64
import csv
import html
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "out"
SOURCE = "https://github.com/cuuush/sim/blob/d39fe16/"


def rows(name):
    with (OUT / name).open() as stream:
        return {r["case"]: r for r in csv.DictReader(stream)}


def inline_download(match):
    target = match[1]
    if target.startswith(("https://", "http://", "#")):
        return match[0]
    if not target.startswith(("out/radio-", "scripts/radio_", "scripts/RADIO-")):
        return 'href="' + SOURCE + target + '"'
    file = ROOT / target
    blob = base64.b64encode(file.read_bytes()).decode()
    return 'download="' + file.name + '" href="data:application/octet-stream;base64,' + blob + '"'


def document():
    text = (ROOT / "RADIO-AUDIT.md").read_text()
    body = subprocess.run(["pandoc", "-f", "gfm", "-t", "html5", "--wrap=none"],
                          input=text, text=True, check=True, capture_output=True).stdout
    body = re.sub(r'href="([^"]+)"', inline_download, body)
    # Keep the numeric tables available on narrow screens and without scripts.
    body = body.replace("<table", '<div class="wide" tabindex="0" role="region" aria-label="Scrollable results table"><table')
    body = body.replace("</table>", "</table></div>")
    heads = re.findall('<h2 id="([^"]+)">', body)
    assert len(heads) == 5 and "<!-- AUDIT_CHART -->" in body
    links = "".join(f'<a href="#{anchor}">{html.escape(label)}</a>' for anchor, label in
                    zip(heads, ["Placement", "Propagation", "Traffic", "Field tests", "Methods"]))
    return body.replace("<!-- AUDIT_CHART -->", CHART), links


def data():
    published, replay = rows("radio-summary.csv"), rows("radio-opaque-summary.csv")
    order = ["none-MediumFast-3", "back40-2.4-MediumFast-3", "back40-3-MediumFast-3",
             "back40-5-MediumFast-3", "kilowatt-3-MediumFast-3", "back40-3-MediumFast-2",
             "back40-3-MediumTurbo-3", "none-MediumFast-2", "none-MediumTurbo-3"]
    assert published.keys() == replay.keys() == set(order)
    def metrics(case):
        return [int(case["heard"]), int(case["ack"]), float(case["mean_tx_sec_per_send"])]
    return [[name, metrics(published[name]), metrics(replay[name])] for name in order]


CHART = """
<section id="compare" hidden aria-labelledby="chart-title">
 <div class="eyebrow">30 layouts · 240 requests per configuration</div>
 <h3 id="chart-title">Compare forwarding rules</h3>
 <div class="switch" role="group" aria-label="Metric">
  <button aria-pressed="true">Delivery</button>
  <button aria-pressed="false">ACKs</button>
  <button aria-pressed="false">Airtime</button>
 </div>
 <div id="context" aria-live="polite"></div>
 <div class="key"><span>Published</span><span>Encrypted DM test</span></div>
 <div id="bars"></div>
 <details><summary>Two more baseline configurations</summary><div id="more"></div></details>
</section>
"""
STYLE = """
*{box-sizing:border-box}html{scroll-padding-top:1rem}
body{margin:0;color:#193932;background:#f7f8f3;font:17px/1.64 system-ui,sans-serif}
main,header>div,footer{max-width:920px;margin:auto;padding:0 30px}
header{background:#113d34;color:#f2faef;border-bottom:4px solid #bdd57e}
header>div{display:flex;gap:12px;align-items:center;padding-block:19px}
header strong{letter-spacing:.02em;font-weight:730}
header small{margin-left:auto;font-size:.74rem;color:#c1dbd0;letter-spacing:.08em;text-transform:uppercase}
nav{display:flex;flex-wrap:wrap;gap:6px 22px;margin:22px 0 37px;font-size:.92rem}
nav a{font-weight:600}a{color:#146756;text-decoration-thickness:1px;text-underline-offset:3px}
h1,h2,h3{color:#113c33;line-height:1.16;text-wrap:balance;letter-spacing:-.03em}
h1{font-size:clamp(2.12rem,5vw,3.6rem);margin:0 0 27px;max-width:21ch}
h1+p{font-size:1.22rem}
h2{font-size:clamp(1.7rem,3vw,2.26rem);padding-top:38px;border-top:1px solid #b2c7bd;margin:50px 0 22px}
h3{font-size:1.38rem;margin:34px 0 11px}
p,ul,ol{margin:0 0 18px}li{margin-bottom:11px;padding-left:3px}
ol,ul{padding-left:1.3rem}li::marker{color:#117363;font-weight:bold}
strong{font-weight:700}.wide{overflow:auto;margin:18px 0 23px;border:1px solid #cfddd3;border-radius:10px}
table{border-collapse:collapse;width:100%;min-width:530px;background:#fff;font-size:.93rem;line-height:1.42;font-variant-numeric:tabular-nums}
th{background:#e1ece5;color:#184d41;vertical-align:bottom}td,th{padding:11px 13px;border-bottom:1px solid #dce6df}
td:first-child{min-width:150px}tr:last-child td{border:0}tbody tr:hover{background:#edf5f0}
#compare{background:#102f2b;border-radius:18px;padding:26px 30px;color:#f6fbf0;margin:28px 0}
#compare h3{color:white;font-size:1.57rem;margin:6px 0 17px}
.eyebrow{font-size:.76rem;font-weight:670;color:#bad6c7;text-transform:uppercase;letter-spacing:.09em}
.switch{display:flex;gap:5px;border-radius:12px;background:#21453e;padding:4px;max-width:420px}
button{font:inherit;font-size:.93rem;color:#ddf3e7;border:0;background:none;border-radius:8px;min-height:43px;flex:1;cursor:pointer;font-weight:640}
button[aria-pressed=true]{background:#fff;color:#102f2b}
button:focus-visible,summary:focus-visible{outline:3px solid #f4c675;outline-offset:3px}
#context{font-size:.95rem;color:#d6ebe3;line-height:1.4;margin:14px 0 12px}
.key{display:flex;flex-wrap:wrap;gap:6px 16px;margin-bottom:12px;font-size:.86rem}
.key span:before{display:inline-block;content:"";height:10px;width:10px;margin-right:8px;border-radius:3px}
.key span:first-child:before,.published b{background:#61daca}.key span:last-child:before,.test b{background:#f1c377}
.case{display:grid;grid-template-columns:210px 1fr;align-items:center;gap:14px;padding:11px 0;border-top:1px solid #385550}
.case .label{font-weight:640;font-size:.99rem;line-height:1.3}
.case small{display:block;color:#c3d9d1;font-size:.8rem;font-weight:450}
.line{display:flex;gap:8px;align-items:center;font-size:.9rem;font-variant-numeric:tabular-nums;line-height:1.5;font-weight:600}
.line i{display:block;flex:1;background:#2c4b45;border-radius:5px;height:8px}
.line b{display:block;height:100%;border-radius:5px}
.line span{min-width:64px;text-align:right}
summary{cursor:pointer;color:#d0e0dc;padding:9px 0;font-size:.92rem}
footer{color:#53716a;padding-block:25px 46px;font-size:.87rem}
@media(max-width:670px){
 main,header>div,footer{padding-inline:18px}body{font-size:16px}nav{gap:6px 15px;font-size:.83rem;margin:16px 0 29px}
 header small{font-size:.65rem}h1+p{font-size:1.1rem}#compare{padding:20px 15px;margin-inline:-6px}
 #compare h3{font-size:1.32rem}.eyebrow{font-size:.63rem}.case{grid-template-columns:1fr;gap:6px}
 .case .label{display:flex;align-items:baseline;gap:5px;justify-content:space-between;flex-wrap:wrap;font-size:.94rem}
 .case small{font-size:.76rem}.line i{height:7px}.line{line-height:1.38}.key{font-size:.8rem}
 .wide:before{content:"Swipe table for all columns →";display:block;padding:6px 10px;font-size:.75rem;color:#45645b;background:white}
 table{font-size:.85rem}th,td{padding:9px}
}
@media print{nav,header,#compare,footer{display:none}body{font-size:10pt;background:#fff;color:black}
 main{max-width:none;padding:0}.wide{overflow:visible;break-inside:avoid}
 table{min-width:0;font-size:9pt}h1{font-size:25pt}h2{font-size:17pt;margin-top:20px;padding-top:10px}
 h3{font-size:14pt}h2,h3{break-after:avoid}a{color:inherit}}
"""
SCRIPT = """
const cases=__DATA__;
const panel=document.getElementById('compare');
const buttons=panel.querySelectorAll('button');
const descriptions=['Messages received by the friend, out of 240 requests.',
 'Acknowledgments returned to the sender, out of 240 requests.',
 'Total transmitter seconds per request across all radios, including overlapping relays and replies. Lower costs less airtime.'];
function draw(metric) {
  buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===metric)));
  document.getElementById('context').textContent=descriptions[metric];
  for(const id of ['bars','more']) document.getElementById(id).replaceChildren();
  cases.forEach(([key,base,alternative],i)=>{
    const parts=key.split('-');
    const title=parts[0]==='none'?'No extra radio':(parts[0]==='back40'?'Back 40':'Kilowatt')+' · '+parts[1]+' m';
    const subtitle=parts.at(-2)+' · '+parts.at(-1)+' hops';
    const row=document.createElement('div');
    row.className='case';
    const label=document.createElement('div');
    label.className='label';
    label.textContent=title;
    const sub=document.createElement('small');
    sub.textContent=subtitle;
    label.append(sub);
    const bars=document.createElement('div');
    row.append(label,bars);
    const limit=metric===2?80:240;
    for(const [k,v] of [base[metric],alternative[metric]].entries()){
      const bar=document.createElement('div');
      bar.className='line '+(k?'test':'published');
      const track=document.createElement('i'), fill=document.createElement('b'),value=document.createElement('span');
      fill.style.width=(100*v/limit)+'%';
      value.textContent=metric===2?v.toFixed(2)+' s':(100*v/240).toFixed(1)+'%';
      const info=(k?'Encrypted DM test':'Published')+' · '+(metric===2?value.textContent:v+' of 240');
      bar.setAttribute('aria-label',info);
      bar.title=info;
      track.append(fill);
      bar.append(track,value);
      bars.append(bar);
    }
    document.getElementById(i<7?'bars':'more').append(row);
  });
}
buttons.forEach((b,i)=>b.addEventListener('click',()=>draw(i)));
draw(0);
panel.hidden=false;
"""
if __name__ == "__main__":
    content, links = document()
    report = f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Forest Mesh | Radio realism audit</title><style>{STYLE}</style>
<header><div><svg width="32" height="28" viewBox="0 0 32 28" fill="none" aria-hidden="true">
<path d="M4 23 16 5l12 18H4Z" stroke="#a5d4bd" stroke-width="1.8"/>
<g fill="#daeb97"><circle cx="4" cy="23" r="3.6"/><circle cx="16" cy="5" r="3.6"/><circle cx="28" cy="23" r="3.6"/></g></svg>
<strong>Forest Mesh</strong><small>Radio audit · d39fe16</small></div></header>
<main><nav aria-label="Sections">{links}</nav>{content}</main>
<footer>Offline research report · Simulation outputs only · 915 MHz reference</footer>
<script>{SCRIPT.replace("__DATA__",json.dumps(data()))}</script></html>"""
    (OUT / "radio-report.html").write_text(report)
