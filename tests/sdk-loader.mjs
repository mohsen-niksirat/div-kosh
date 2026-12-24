// Node loader hook: maps `sdk`, `sdk/db`, `sdk/api` to the local stub so backend
// modules can be imported in tests unchanged. Enable with:
//   node --import ./tests/sdk-shim.mjs tests/backend.test.mjs
// Everything else is left to the default resolver (relative imports included).

const STUB = new URL('./sdk-stub.mjs', import.meta.url).href;

export async function resolve(specifier, context, next) {
  if (specifier === 'sdk' || specifier === 'sdk/db' || specifier === 'sdk/api') {
    return { url: STUB, shortCircuit: true };
  }
  return next(specifier, context);
}
