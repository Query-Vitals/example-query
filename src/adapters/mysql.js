import mysql from 'mysql2/promise';
import { countQuery } from '../context.js';

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3307),
  user: process.env.DB_USER || 'demo',
  password: process.env.DB_PASSWORD || 'demopw',
  database: process.env.DB_NAME || 'blog',
  connectionLimit: 10,
});

async function query(sql, params) {
  countQuery();
  const [rows] = await pool.execute(sql, params);
  return rows;
}

// Ask MySQL how it plans to run a query, without counting the diagnostic
// against the request's query total. `accessType` is the EXPLAIN `type`:
// 'ALL' means a full table scan (no usable index), while 'ref'/'eq_ref'/
// 'range' mean an index is used. `rowsExamined` is MySQL's estimate of how
// many rows it must inspect — the headline cost a missing index inflates.
async function explain(sql, params) {
  // Use the text protocol (pool.query, not pool.execute) so the optimizer sees
  // the real constant and produces a representative plan. A prepared EXPLAIN
  // with a `?` placeholder yields a degenerate estimate (type=ALL, rows=1).
  const [rows] = await pool.query(`EXPLAIN ${sql}`, params);
  const plan = rows[0] || {};
  return { accessType: plan.type, key: plan.key, rowsExamined: plan.rows };
}

export default {
  name: 'mysql',

  getAuthors() {
    return query('SELECT id, name FROM authors');
  },

  getPostsByAuthorId(authorId) {
    return query('SELECT id, title FROM posts WHERE author_id = ?', [authorId]);
  },

  // Fix #1 — a single JOIN, stitched together in app code. 1 query total.
  async getAuthorsWithPostsJoined() {
    const rows = await query(
      `SELECT a.id   AS author_id,
              a.name AS author_name,
              p.id   AS post_id,
              p.title AS post_title
       FROM authors a
       LEFT JOIN posts p ON p.author_id = a.id
       ORDER BY a.id`,
    );

    const byAuthor = new Map();
    for (const row of rows) {
      if (!byAuthor.has(row.author_id)) {
        byAuthor.set(row.author_id, { id: row.author_id, name: row.author_name, posts: [] });
      }
      if (row.post_id !== null) {
        byAuthor.get(row.author_id).posts.push({ id: row.post_id, title: row.post_title });
      }
    }
    return [...byAuthor.values()];
  },

  // Fix #2 — batched loading with a single IN (...) query.
  getPostsByAuthorIds(ids) {
    if (!ids.length) return [];
    const placeholders = ids.map(() => '?').join(',');
    return query(
      `SELECT id, author_id, title FROM posts WHERE author_id IN (${placeholders})`,
      ids,
    );
  },

  // Same lookup against the same data; `indexed` only switches the column
  // (lookup_key vs lookup_key_i) so the cost of the index is isolated cleanly.
  async lookup(key, indexed) {
    const column = indexed ? 'lookup_key_i' : 'lookup_key';
    const sql = `SELECT id, payload FROM samples WHERE ${column} = ?`;
    const plan = await explain(sql, [key]);
    const start = process.hrtime.bigint();
    const rows = await query(sql, [key]);
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    return { plan, rows, ms };
  },
};
