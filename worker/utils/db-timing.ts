import { AsyncLocalStorage } from "node:async_hooks";

const timings = new AsyncLocalStorage<{ trips: number; statements: number; schema: number; duration: number }>();
const timedDatabases = new WeakMap<D1Database, D1Database>();
const prepared = new WeakMap<D1PreparedStatement, { statement: D1PreparedStatement; sql: string }>();

async function measure<T>(queries: string[], execute: () => Promise<T>): Promise<T> {
  const timing = timings.getStore();
  if (!timing) return execute();
  timing.trips++;
  timing.statements += queries.length;
  timing.schema += queries.filter((sql) => /pragma_table_info/i.test(sql)).length;
  const start = performance.now();
  try {
    return await execute();
  } finally {
    timing.duration += performance.now() - start;
  }
}

function wrapStatement(statement: D1PreparedStatement, sql: string): D1PreparedStatement {
  const wrapped = new Proxy(statement, {
    get(target, key) {
      if (key === "bind") return (...args: unknown[]) => wrapStatement(target.bind(...args), sql);
      const method = Reflect.get(target, key);
      if (key === "first" || key === "all" || key === "run" || key === "raw") {
        return (...args: unknown[]) => measure([sql], () => method.apply(target, args));
      }
      return method;
    },
  });
  prepared.set(wrapped, { statement, sql });
  return wrapped;
}

export function timedDatabase(db: D1Database): D1Database {
  const existing = timedDatabases.get(db);
  if (existing) return existing;
  const wrapped = new Proxy(db, {
    get(target, key) {
      if (key === "prepare") return (sql: string) => {
        const statement = target.prepare(sql);
        return timings.getStore() ? wrapStatement(statement, sql) : statement;
      };
      if (key === "batch") return (statements: D1PreparedStatement[]) => {
        const entries = statements.map((statement) => prepared.get(statement));
        return measure(entries.map((entry) => entry?.sql ?? ""), () =>
          target.batch(statements.map((statement, index) => entries[index]?.statement ?? statement)));
      };
      if (key === "exec") return (sql: string) => measure([sql], () => target.exec(sql));
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  timedDatabases.set(db, wrapped);
  return wrapped;
}

export async function withDbTiming(run: () => Promise<Response>) {
  const timing = { trips: 0, statements: 0, schema: 0, duration: 0 };
  const response = await timings.run(timing, run);
  const headers = new Headers(response.headers);
  headers.append("server-timing",
    `db;dur=${timing.duration.toFixed(2)}, d1-trips;desc="${timing.trips}", d1-statements;desc="${timing.statements}", d1-schema;desc="${timing.schema}"`);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
