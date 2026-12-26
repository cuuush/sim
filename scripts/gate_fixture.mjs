// One fixed map and four friends for matched packet studies.
import { grid, siteData } from './radio_audit.mjs';
import { interactiveDefaults as defaults, generate } from '../web/scene.mjs';
import { setup } from '../web/journeys.mjs';
import { storyConfig, scenarioMessage } from '../web/scenarios.mjs';
import { campLayout, restoreCamp } from '../web/settings.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { densityOf } from '../web/rf.mjs';

const site = siteData();
site.tag = siteTag(site);
const { base, source, friend, dm, group, config } = setup(storyConfig(defaults), 'gate', site);
restoreCamp(base, site, campLayout(generate(defaults, site)));
const scenario = {
  ...config, probeText: scenarioMessage('gate', config), probeGroup: group, probeAt: 130, burstStart: 120,
};
const scan = snapshot(
  { ...site, density: densityOf(base.people) }, scenario, base.nodes, null,
  unpackPaths(grid(config.scene === 'day' ? '2026/afternoon' : '2026/paths')),
);
export { scenario, scan, source, friend, dm, group };
