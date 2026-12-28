// The stub that `sdk*` resolves to under tests. It lazily reads the adapter set
// via globalThis.__sdkAdapter() so every test can create a fresh in-memory DB.

function a() {
  const s = globalThis.__sdkAdapter?.();
  if (!s) throw new Error('sdk adapter not set: call setAdapter(createSdk()) first');
  return s;
}

// ---- table DSL shared by sdk/db ----
export function table(name, cols, cb) {
  const t = { __name: name, cols: {}, colList: [], indexes: [] };
  for (const [k, c] of Object.entries(cols)) {
    c.table = name;
    t.cols[k] = c;
    t.colList.push(c);
    t[k] = c; // sdk/db exposes columns directly on the table object (users.tgId)
  }
  const idxMap = cb?.(t);
  if (idxMap && typeof idxMap === 'object') {
    t.indexes = Object.values(idxMap).filter((x) => x && x.__index);
  }
  return t;
}
class Col {
  constructor(tableName, name, type) {
    this.table = tableName;
    this.name = name;
    this.type = type;
    this._notNull = false;
    this._default = undefined;
    this._primary = false;
    this._auto = false;
  }
  notNull() {
    this._notNull = true;
    return this;
  }
  default(v) {
    this._default = v;
    return this;
  }
  primaryKey(o = {}) {
    this._primary = true;
    this._auto = !!o.autoIncrement;
    return this;
  }
}
const mk = (type) => (name) => new Col('', name, type);
export const integer = mk('integer');
export const text = mk('text');
export const boolean = mk('boolean');
export const json = mk('json');
const mkIndex = (unique) => (name) => ({
  __index: true,
  unique,
  name,
  cols: [],
  on(...cols) {
    this.cols = cols;
    return this;
  },
  where() {
    return this;
  },
});
export const index = mkIndex(false);
export const uniqueIndex = mkIndex(true);

// ---- operators ----
const colName = (x) => (x && x.__col) || (x && x.name) || x;
export const eq = (l, r) => ({ __cmp: true, left: colName(l), op: '=', right: r });
export const ne = (l, r) => ({ __cmp: true, left: colName(l), op: '!=', right: r });
export const gt = (l, r) => ({ __cmp: true, left: colName(l), op: '>', right: r });
export const gte = (l, r) => ({ __cmp: true, left: colName(l), op: '>=', right: r });
export const lt = (l, r) => ({ __cmp: true, left: colName(l), op: '<', right: r });
export const lte = (l, r) => ({ __cmp: true, left: colName(l), op: '<=', right: r });
export const desc = (x) => `${colName(x)} DESC`;
export const asc = (x) => `${colName(x)} ASC`;
export const and = (...parts) => ({ __and: true, parts });
export const sql = (strings, ...vals) => {
  let text = '';
  const params = [];
  strings.forEach((s, i) => {
    text += s;
    if (i < vals.length) {
      const v = vals[i];
      if (v && (v.__col || v.name)) text += v.__col || v.name;
      else if (v && v.__raw) {
        text += v.sql;
        params.push(...v.params);
      } else {
        text += '?';
        params.push(v);
      }
    }
  });
  return { __raw: true, sql: text, params, as(alias) { this.alias = alias; return this; } };
};
sql.raw = (s) => ({ __raw: true, sql: s, params: [], as(alias) { this.alias = alias; return this; } });

// ---- db / api re-exports ----
export const db = {
  select: (c) => a().db.select(c),
  insert: (t) => a().db.insert(t),
  update: (t) => a().db.update(t),
  delete: (t) => a().db.delete(t),
};
export const api = new Proxy(
  {},
  {
    get: (_, m) => (...args) => a().api[m](...args),
  },
);
export class EndpointError extends Error {
  constructor(message, params = {}) {
    super(message);
    this.parameters = params;
  }
}
export class BotApiError extends Error {}
export const fetch = (...args) => globalThis.fetch(...args);
export const InputFile = class {};
export default { db, api, fetch, InputFile, EndpointError, BotApiError };
