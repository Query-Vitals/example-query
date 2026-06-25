import mysql from 'mysql2/promise';
import { AsyncLocalStorage } from 'node:async_hooks';

// Per-request query counter. Each incoming request runs inside a context that
// holds a counter; every query executed during that request increments it.
// This is what makes the N+1 problem *visible* in the demo output.
export const requestContext = new AsyncLocalStorage();

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3307),
  user: process.env.DB_USER || 'demo',
  password: process.env.DB_PASSWORD || 'demopw',
  database: process.env.DB_NAME || 'blog',
  connectionLimit: 10,
});

// Wrapper that counts every query against the current request's context.
export async function query(sql, params) {
  const ctx = requestContext.getStore();
  if (ctx) ctx.queryCount += 1;
  const [rows] = await pool.execute(sql, params);
  return rows;
}

// Ask MySQL how it plans to run a query, without counting the diagnostic
// against the request's query total. `accessType` is the EXPLAIN `type`:
// 'ALL' means a full table scan (no usable index), while 'ref'/'eq_ref'/
// 'range' mean an index is used. `rowsExamined` is MySQL's estimate of how
// many rows it must inspect — the headline cost a missing index inflates.
export async function explain(sql, params) {
  // Use the text protocol (pool.query, not pool.execute) so the optimizer sees
  // the real constant and produces a representative plan. A prepared EXPLAIN
  // with a `?` placeholder yields a degenerate estimate (type=ALL, rows=1).
  const [rows] = await pool.query(`EXPLAIN ${sql}`, params);
  const plan = rows[0] || {};
  return { accessType: plan.type, key: plan.key, rowsExamined: plan.rows };
}

export default pool;
