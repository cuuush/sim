import { referenceKey } from './reference-run.mjs';

export const standardCases = ['home', 'gate'].flatMap(page =>
  ['MediumTurbo', 'MediumFast'].flatMap(preset => ['ef27', 'stock'].map(firmware => ({
    page, preset, firmware,
    id: [page, firmware === 'ef27' ? 'ef' : 'stock', preset === 'MediumTurbo' ? 'turbo' : 'fast'].join('-'),
  }))));

export function standardId(page, c) {
  return standardCases.find(row => row.page === page && row.preset === c.preset && row.firmware === c.firmware)?.id;
}

// This small preflight avoids fetching a large file for an edited request.
// The worker separately checks the full signature, including the actual map.
export function requestKey(c, source, friend, dm) {
  return referenceKey(c, { nodes: [] }, source, friend, dm, '');
}

const requests = typeof __FOREST_REQUESTS__ === 'undefined' ? {} : __FOREST_REQUESTS__;
export function matchesRequest(id, c, source, friend, dm) {
  return Object.hasOwn(requests, id) && requests[id] === requestKey(c, source, friend, dm);
}
