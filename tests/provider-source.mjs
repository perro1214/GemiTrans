import { readFileSync } from 'node:fs';

// VM fixtures inject mocked fetch/timers. Integration tests import the real ESM graph.
export function providerSource(source) {
  const common = readFileSync(new URL('../utils/translation.js', import.meta.url), 'utf8');
  const prefix = source.includes('./translation.js') ? common : '';
  const code = source.replace(/^import .*;\n/gm, '');
  const imports = source.includes('as parseNumbered')
    ? prefix.replace('function parseBatchResponse(', 'function parseNumbered(') : prefix;
  return (imports + '\n' + code).replace(/export /g, '');
}
