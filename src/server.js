import express from 'express';
import { query, explain, requestContext } from './db.js';

const app = express();

// Run every request inside a fresh counting context, and report how many
// queries it took (plus elapsed time) in a response header + the console.
app.use((req, res, next) => {
  requestContext.run({ queryCount: 0 }, () => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ctx = requestContext.getStore();
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      console.log(
        `${req.method} ${req.path} -> ${ctx.queryCount} queries in ${ms.toFixed(1)}ms`,
      );
    });
    next();
  });
});

// Expose the per-request query count on the JSON payload so the difference
// between the two endpoints is obvious without reading server logs.
function withMeta(payload) {
  const ctx = requestContext.getStore();
  return { queryCount: ctx ? ctx.queryCount : null, data: payload };
}

// ---------------------------------------------------------------------------
// BAD: the N+1 pattern.
// 1 query to load authors, then 1 query per author to load their posts.
// 50 authors => 51 queries.
// ---------------------------------------------------------------------------
app.get('/samples/n-plus-1', async (req, res) => {
  const authors = await query('SELECT id, name FROM authors');

  const result = [];
  for (const author of authors) {
    const posts = await query(
      'SELECT id, title FROM posts WHERE author_id = ?',
      [author.id],
    );
    result.push({ ...author, posts });
  }

  res.json(withMeta(result));
});

// ---------------------------------------------------------------------------
// GOOD: fix #1 — a single JOIN, stitched together in app code.
// 1 query total, regardless of the number of authors.
// ---------------------------------------------------------------------------
app.get('/samples/joined', async (req, res) => {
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

  res.json(withMeta([...byAuthor.values()]));
});

// ---------------------------------------------------------------------------
// GOOD: fix #2 — batched loading with a single IN (...) query.
// 2 queries total: one for authors, one for all their posts.
// This mirrors how a DataLoader / "preload" solves N+1 in real apps.
// ---------------------------------------------------------------------------
app.get('/samples/batched', async (req, res) => {
  const authors = await query('SELECT id, name FROM authors');
  const ids = authors.map((a) => a.id);

  let posts = [];
  if (ids.length) {
    const placeholders = ids.map(() => '?').join(',');
    posts = await query(
      `SELECT id, author_id, title FROM posts WHERE author_id IN (${placeholders})`,
      ids,
    );
  }

  const postsByAuthor = new Map();
  for (const post of posts) {
    if (!postsByAuthor.has(post.author_id)) postsByAuthor.set(post.author_id, []);
    postsByAuthor.get(post.author_id).push({ id: post.id, title: post.title });
  }

  const result = authors.map((a) => ({ ...a, posts: postsByAuthor.get(a.id) || [] }));
  res.json(withMeta(result));
});

// Attach the query count plus the EXPLAIN plan so the cost of a missing index
// is as obvious as queryCount is for the N+1 endpoints.
function withPlan(payload, plan, ms) {
  const ctx = requestContext.getStore();
  return {
    queryCount: ctx ? ctx.queryCount : null,
    accessType: plan.accessType, // 'ALL' = full table scan, 'ref' = index lookup
    rowsExamined: plan.rowsExamined,
    matched: payload.length,
    ms: Number(ms.toFixed(1)),
    data: payload,
  };
}

// ---------------------------------------------------------------------------
// BAD: a query with no usable index.
// `samples.lookup_key` is not indexed, so MySQL scans every row in the table
// (EXPLAIN type = ALL, rowsExamined ~= the whole table) to find matches.
// ---------------------------------------------------------------------------
app.get('/samples/no-index', async (req, res) => {
  const key = Number(req.query.key ?? 42);
  const sql = 'SELECT id, payload FROM samples WHERE lookup_key = ?';
  const plan = await explain(sql, [key]);
  const start = process.hrtime.bigint();
  const data = await query(sql, [key]);
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  res.json(withPlan(data, plan, ms));
});

// ---------------------------------------------------------------------------
// GOOD: the same lookup, same data, against the indexed column.
// `samples.lookup_key_i` is indexed, so MySQL jumps straight to the matching
// rows (EXPLAIN type = ref, rowsExamined ~= the number of matches).
// ---------------------------------------------------------------------------
app.get('/samples/indexed', async (req, res) => {
  const key = Number(req.query.key ?? 42);
  const sql = 'SELECT id, payload FROM samples WHERE lookup_key_i = ?';
  const plan = await explain(sql, [key]);
  const start = process.hrtime.bigint();
  const data = await query(sql, [key]);
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  res.json(withPlan(data, plan, ms));
});

app.get('/', (req, res) => {
  res.json({
    message: 'N+1 query demo. Compare the queryCount across these endpoints:',
    endpoints: {
      '/samples/n-plus-1': 'BAD — 1 + N queries (N = number of authors)',
      '/samples/joined': 'GOOD — single JOIN, 1 query',
      '/samples/batched': 'GOOD — batched IN(), 2 queries',
      '/samples/no-index': 'BAD — full table scan, no index (EXPLAIN type=ALL)',
      '/samples/indexed': 'GOOD — index lookup (EXPLAIN type=ref)',
    },
  });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  console.log(`N+1 demo listening on http://localhost:${port}`);
});
