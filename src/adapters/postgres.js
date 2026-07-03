import pg from 'pg';
import { countQuery } from '../context.js';

const pool = new pg.Pool({
  host: process.env.PG_HOST || '127.0.0.1',
  port: Number(process.env.PG_PORT || 5433),
  user: process.env.PG_USER || 'demo',
  password: process.env.PG_PASSWORD || 'demopw',
  database: process.env.PG_NAME || 'blog',
  max: 10,
});

async function query(sql, params) {
  countQuery();
  const { rows } = await pool.query(sql, params);
  return rows;
}

// Ask Postgres how it ran a query, without counting the diagnostic against
// the request's query total. EXPLAIN ANALYZE executes the query and reports
// the scan node actually used: 'Seq Scan' means a full table scan (no usable
// index), while 'Index Scan'/'Bitmap Index Scan' mean an index was used.
// `rowsExamined` = rows the scan produced + rows it read and threw away.
async function explain(sql, params) {
  const { rows } = await pool.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${sql}`, params);
  const root = rows[0]['QUERY PLAN'][0].Plan;

  // Walk the plan tree to the node that touches the table or an index.
  let scan = root;
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (node['Relation Name'] || node['Index Name']) scan = node;
    if (node.Plans) stack.push(...node.Plans);
  }

  const examined =
    (scan['Actual Rows'] ?? 0) +
    (scan['Rows Removed by Filter'] ?? 0) +
    (scan['Rows Removed by Index Recheck'] ?? 0);
  return {
    accessType: scan['Node Type'],
    key: scan['Index Name'] || null,
    rowsExamined: examined,
  };
}

export default {
  name: 'postgres',

  getAuthors() {
    return query('SELECT id, name FROM authors ORDER BY id');
  },

  getPostsByAuthorId(authorId) {
    return query('SELECT id, title FROM posts WHERE author_id = $1', [authorId]);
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

  // Fix #2 — batched loading with a single ANY($1) query.
  getPostsByAuthorIds(ids) {
    if (!ids.length) return [];
    return query(
      'SELECT id, author_id, title FROM posts WHERE author_id = ANY($1)',
      [ids],
    );
  },

  // Same lookup against the same data; `indexed` only switches the column
  // (lookup_key vs lookup_key_i) so the cost of the index is isolated cleanly.
  async lookup(key, indexed) {
    const column = indexed ? 'lookup_key_i' : 'lookup_key';
    const sql = `SELECT id, payload FROM samples WHERE ${column} = $1`;
    const plan = await explain(sql, [key]);
    const start = process.hrtime.bigint();
    const rows = await query(sql, [key]);
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    return { plan, rows, ms };
  },
};
