// Local adapter: executes the subset of sdk/db queries the backend uses, against
// a real SQLite file (node:sqlite). The table DSL/operators live in sdk-stub.mjs.

import { DatabaseSync } from 'node:sqlite';

const sqlType = { integer: 'INTEGER', text: 'TEXT', boolean: 'INTEGER', json: 'TEXT' };
const tableName = (t) => (typeof t === 'string' ? t : t?.__name || t?.name || String(t));
const colName = (c) => (c && (c.name || c.__col)) || String(c);

export function createSdk({ dbPath = ':memory:' } = {}) {
  const sqlite = new DatabaseSync(dbPath);

  function ensureTable(t) {
    const name = tableName(t);
    if (!t?.colList) return name;
    const colDefs = t.colList.map((c) => {
      let d = `${c.name} ${sqlType[c.type]}`;
      if (c._primary) d += ' PRIMARY KEY';
      if (c._auto) d += ' AUTOINCREMENT';
      if (c._notNull && !c._primary) d += ' NOT NULL';
      if (c._default !== undefined) d += ` DEFAULT ${typeof c._default === 'string' ? `'${c._default}'` : c._default}`;
      return d;
    });
    sqlite.exec(`CREATE TABLE IF NOT EXISTS ${name} (${colDefs.join(', ')})`);
    return name;
  }

  const toDb = (t, obj) => {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      const c = t.cols[k];
      if (!c) continue;
      out[c.name] = typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'object' && v !== null ? JSON.stringify(v) : v;
    }
    return out;
  };
  /** Map a raw SQLite row (db column names) back to the table's property names. */
  const fromDb = (t, row) => {
    if (!row || !t?.cols) return row;
    const out = {};
    for (const [k, c] of Object.entries(t.cols)) if (c.name in row) out[k] = row[c.name];
    for (const [k, v] of Object.entries(row)) if (!(k in out)) out[k] = v;
    return out;
  };

  // Build a SQL fragment (+params) from the operator objects produced by sdk-stub.
  function expr(x, params) {
    if (x == null) return null;
    if (typeof x !== 'object') return String(x);
    if (x.name || x.__col) return colName(x); // a column reference
    if (x.__raw) {
      params.push(...x.params);
      return x.sql;
    }
    if (x.__and) return `(${x.parts.map((p) => expr(p, params)).filter(Boolean).join(' AND ')})`;
    if (x.__cmp) {
      const r = expr(x.right, params);
      if (typeof x.right === 'object' && x.right && (x.right.name || x.right.__col)) return `${colName(x.left)} ${x.op} ${r}`;
      params.push(x.right);
      return `${colName(x.left)} ${x.op} ?`;
    }
    if (x.__col) return x.__col;
    return null;
  }

  class Query {
    constructor() {
      this.op = null;
      this.tbl = null;
      this.whereParts = [];
      this.order = null;
      this.limitN = null;
      this.groupCols = [];
      this.joins = [];
    }
    select(cols) {
      this.op = 'select';
      if (cols !== undefined) this.selectCols = cols;
      return this;
    }
    insert(t) {
      this.op = 'insert';
      this.tbl = t;
      return this;
    }
    update(t) {
      this.op = 'update';
      this.tbl = t;
      return this;
    }
    delete(t) {
      this.op = 'delete';
      this.tbl = t;
      return this;
    }
    from(t) {
      this.tbl = t;
      return this;
    }
    /** Build this query as a sub-select string (used by rankOf's derived table). */
    toSubquery(params) {
      const name = ensureTable(this.tbl);
      let selectExpr = '*';
      if (this.selectCols) {
        selectExpr = Object.entries(this.selectCols)
          .map(([alias, v]) => {
            const e = expr(v, params);
            return e ? `${e} AS ${v?.alias || alias}` : null;
          })
          .filter(Boolean)
          .join(', ');
      }
      const joins = this.joins.map((j) => {
        ensureTable(j.table);
        const c = expr(j.cond, params);
        return `LEFT JOIN ${tableName(j.table)} ON ${c}`;
      });
      const w = this.whereParts.map((p) => expr(p, params)).filter(Boolean).join(' AND ');
      const group = this.groupCols.map((g) => expr(g, params)).join(', ');
      let q = `SELECT ${selectExpr} FROM ${name}${joins.length ? ' ' + joins.join(' ') : ''}${w ? ` WHERE ${w}` : ''}`;
      if (group) q += ` GROUP BY ${group}`;
      return q;
    }
    leftJoin(t, cond) {
      this.joins.push({ table: t, cond });
      return this;
    }
    where(c) {
      if (c) this.whereParts.push(c);
      return this;
    }
    orderBy(o) {
      this.order = o;
      return this;
    }
    limit(n) {
      this.limitN = n;
      return this;
    }
    groupBy(g) {
      this.groupCols.push(g);
      return this;
    }
    values(v) {
      this.vals = v;
      return this;
    }
    set(v) {
      this.setVals = v;
      return this;
    }
    as(alias) {
      this.alias = alias;
      return this;
    }
    run() {
      return this.all();
    }
    async all() {
      const params = [];
      if (this.op === 'insert') {
        ensureTable(this.tbl);
        const d = toDb(this.tbl, this.vals);
        const cols = Object.keys(d);
        sqlite.prepare(`INSERT INTO ${tableName(this.tbl)} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...Object.values(d));
        return [];
      }
      if (this.op === 'update') {
        ensureTable(this.tbl);
        const d = toDb(this.tbl, this.setVals);
        const sets = Object.keys(d).map((k) => `${k} = ?`).join(', ');
        const params = [];
        const w = this.whereParts.map((p) => expr(p, params)).filter(Boolean).join(' AND ');
        sqlite.prepare(`UPDATE ${tableName(this.tbl)} SET ${sets}${w ? ` WHERE ${w}` : ''}`).run(...Object.values(d), ...params);
        return [];
      }
      if (this.op === 'delete') {
        ensureTable(this.tbl);
        const params = [];
        const w = this.whereParts.map((p) => expr(p, params)).filter(Boolean).join(' AND ');
        sqlite.prepare(`DELETE FROM ${tableName(this.tbl)}${w ? ` WHERE ${w}` : ''}`).run(...params);
        return [];
      }
      const fromObj = this.tbl;
      const isSub = fromObj instanceof Query;
      const subParams = [];
      const name = isSub ? `(${fromObj.toSubquery(subParams)}) ${fromObj.alias ? 'AS ' + fromObj.alias : ''}` : ensureTable(fromObj);
      params.unshift(...subParams);
      let selectExpr = '*';
      if (this.selectCols) {
        selectExpr = Object.entries(this.selectCols)
          .map(([alias, v]) => {
            const e = expr(v, params);
            return e && (v?.alias || alias) ? `${e} AS ${v?.alias || alias}` : e;
          })
          .join(', ');
      }
      const joins = this.joins.map((j) => {
        ensureTable(j.table);
        const c = expr(j.cond, params);
        return `LEFT JOIN ${tableName(j.table)} ON ${c}`;
      });
      const w = this.whereParts.map((p) => expr(p, params)).filter(Boolean).join(' AND ');
      const group = this.groupCols.map((g) => expr(g, params)).join(', ');
      const order = Array.isArray(this.order) ? this.order.map((o) => expr(o, params)).join(', ') : expr(this.order, params);
      let q = `SELECT ${selectExpr} FROM ${name}${joins.length ? ' ' + joins.join(' ') : ''}${w ? ` WHERE ${w}` : ''}`;
      if (group) q += ` GROUP BY ${group}`;
      if (order) q += ` ORDER BY ${order}`;
      if (this.limitN) q += ` LIMIT ${this.limitN}`;
      if (process.env.SQL_DEBUG) console.error('SQL:', q, JSON.stringify(params));
      const rows = sqlite.prepare(q).all(...params);
      if (this.selectCols) {
        // map each selected expression back to its property name (Drizzle semantics)
        const aliasToKey = {};
        for (const [key, v] of Object.entries(this.selectCols)) aliasToKey[v?.alias || key] = key;
        return rows.map((r) => {
          const out = {};
          for (const [k, v] of Object.entries(r)) out[aliasToKey[k] ?? k] = v;
          return out;
        });
      }
      return isSub || this.groupCols.length ? rows : rows.map((r) => fromDb(this.tbl, r));
    }
    async get() {
      const rows = await this.all();
      return rows[0] ?? null;
    }
  }

  const sent = [];
  const api = {
    async sendMessage(args) {
      sent.push({ method: 'sendMessage', args });
      return { message_id: sent.length };
    },
    async answerPreCheckoutQuery(args) {
      sent.push({ method: 'answerPreCheckoutQuery', args });
      return true;
    },
    async createInvoiceLink(args) {
      sent.push({ method: 'createInvoiceLink', args });
      return `https://t.me/$/invoice/test-${sent.length}`;
    },
  };

  return {
    sqlite,
    api,
    sent,
    db: { select: (c) => new Query().select(c), insert: (t) => new Query().insert(t), update: (t) => new Query().update(t), delete: (t) => new Query().delete(t) },
  };
}
