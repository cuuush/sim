// Each moving run has up to five 1,020 × 1,020 Int8 display matrices.
// A pretty-printed copy can exceed 90 MB before allocating the download.
// Stream their numbers into the Blob in bounded pieces. Keep the same JSON
// fields, including numeric arrays, for existing analysis tools.
export function scenarioBlob(scenario) {
  const parts = [];
  const traffic = scenario.traffic;
  const load = traffic?.load;
  const numeric = (_, value) => (ArrayBuffer.isView(value) ? Array.from(value) : value);
  function write(value) {
    if (value && (value === scenario || value === traffic || value === load)) {
      parts.push('{');
      let separator = '';
      for (const [key, v] of Object.entries(value)) {
        if (v === undefined) continue;
        parts.push(separator, JSON.stringify(key), ':');
        write(v);
        separator = ',';
      }
      parts.push('}');
    } else if (load && value === load.margins && Array.isArray(value)) {
      parts.push('[');
      for (const [i, matrix] of value.entries()) {
        if (i) parts.push(',');
        parts.push('[');
        for (let k = 0; k < matrix.length; k += 16384) {
          if (k) parts.push(',');
          parts.push(matrix.subarray(k, k + 16384).join(','));
        }
        parts.push(']');
      }
      parts.push(']');
    } else {
      parts.push(JSON.stringify(value, numeric));
    }
  }
  write(scenario);
  return new Blob(parts, { type: 'application/json' });
}
