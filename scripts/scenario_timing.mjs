// node scripts/scenario_timing.mjs > out/receivers/scenarios.csv
// Add --current for the 2026 web defaults. Without it, preserve the reference study.
// Mirror the four primary cards on first launch. Keep queue and RF time separate.
import { grid, siteData } from './radio_audit.mjs';
import { interactiveDefaults, webDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { setup } from '../web/journeys.mjs';
import { storyConfig, scenarioMessage } from '../web/scenarios.mjs';
import { campLayout, restoreCamp } from '../web/settings.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { densityOf, modem } from '../web/rf.mjs';
import { simulate } from '../web/network.mjs';
import { recipients } from '../web/audience.mjs';
import { deliveryTiming } from '../web/replay.mjs';
import { deliveryBottleneck } from '../web/relay-wait.mjs';
import { probeSize } from '../web/frames.mjs';

const site = siteData();
site.tag = siteTag(site);
const defaults = process.argv.includes('--current')
  ? { ...webDefaults, scene: 'day', ...festivalScenarios.day }
  : interactiveDefaults;
const camp = campLayout(generate(defaults, site));
let header;
for (const key of ['stages', 'gate', 'day', 'lone']) {
  const { base, source, friend, dm, group, config } = setup(storyConfig(defaults), key, site);
  restoreCamp(base, site, camp);
  const c = {
    ...config,
    probeText: scenarioMessage(key, config),
    probeGroup: friend < 0 ? group : [],
    probeAt: 130,
    burstStart: 120,
  };
  const scan = snapshot(
    { ...site, density: densityOf(base.people) },
    c,
    base.nodes,
    null,
    unpackPaths(grid(c.scene === "day" ? "2026/afternoon" : "2026/paths")),
  );
  for (const preset of ['MediumFast', 'MediumTurbo'])
    for (const isolated of [false, true]) {
      c.preset = preset;
      const t = simulate(c, [scan], source, friend, dm, true, isolated).trials[0];
      const targets = recipients(c.users, source, friend >= 0 ? [friend] : group);
      const { arrivals, forwards } = deliveryTiming(t, targets, source);
      const bottleneck = deliveryBottleneck(t, targets);
      const tx = t.events.filter((e) => !e.reply && !e.receipt);
      const after = arrivals.length ? tx.filter((e) => e.t >= arrivals.at(-1)) : null;
      const depth = (h) => new Set(tx.filter((e) => e.wave === h).map((e) => e.from)).size;
      const row = {
        seed: c.seed,
        scenario: key,
        preset,
        activity: isolated ? 'isolated' : 'routine',
        targets: targets.length,
        delivered: arrivals.length,
        wait_s: tx[0]?.t,
        airtime_ms: 1000 * modem(c).air(probeSize(c, dm)),
        first_delivery_s: arrivals[0],
        last_delivery_s: arrivals.at(-1),
        ack_s: t.backward?.[source]?.at,
        last_tx_end_s: t.events.length ? Math.max(...t.events.map((e) => e.end)) : null,
        attempts: tx.filter((e) => e.from === source).length,
        direct_heard: tx.filter((e) => e.from === source).reduce((n, e) => n + e.received.length, 0),
        hop1_tx_radios: depth(1),
        hop2_tx_radios: depth(2),
        hop3_tx_radios: depth(3),
        distinct_forwarders: forwards.length,
        opaque_tx: tx.filter((e) => e.opaque).length,
        forward_tx: tx.length,
        reply_tx: t.events.length - tx.length,
        tx_started_after_last_delivery: after?.length,
        of_which_no_new_receivers: after?.filter((e) => !e.received.length).length,
        slowest_wait_on_last_path_s: bottleneck && bottleneck.waitMs / 1000,
        first_at_front_s: bottleneck && bottleneck.toHeadMs / 1000,
        initially_ahead: bottleneck?.ahead,
        overtaken: bottleneck?.overtaken,
        receive_restarts: bottleneck?.rxRestarts,
        busy_checks: bottleneck?.busyChecks,
        truncated: !!t.truncated,
      };
      if (!header) {
        header = Object.keys(row);
        console.log(header.join(','));
      }
      console.log(header.map((k) => (typeof row[k] === 'number' ? +row[k].toFixed(4) : row[k])).join(','));
    }
}
