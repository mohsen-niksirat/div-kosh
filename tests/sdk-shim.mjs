// Node loader hook: maps `sdk` and `sdk/db` to the local stub so backend modules
// can be imported in tests unchanged. Enable with:
//   node --import ./tests/sdk-shim.mjs tests/backend.test.mjs

import { register } from 'node:module';

let adapter = null;
export function setAdapter(a) {
  adapter = a;
}
globalThis.__sdkAdapter = () => adapter;

register('./sdk-loader.mjs', import.meta.url);
