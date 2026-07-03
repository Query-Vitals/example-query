import express from 'express';
import { requestContext } from './context.js';
import { getAdapter, DEFAULT_DB, SUPPORTED } from './db.js';

const app = express();

// Every endpoint accepts ?db=mysql|postgres|mongo (aliases: psql, pg,
// postgresql, mongodb) to pick which database it runs against; the default
// comes from the DB env var (falling back to mysql). Each request runs inside
// a fresh counting context, and reports how many queries it took (plus
// elapsed time) in the response payload + the console.
app.use((req, res, next) => {
  const name = req.query.db || DEFAULT_DB;
  const db = getAdapter(name);
  if (!db) {
    res.status(400).json({ error: `Unknown db "${name}"`, supported: SUPPORTED });
    return;
  }
  req.db = db;

  requestContext.run({ queryCount: 0 }, () => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ctx = requestContext.getStore();
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      console.log(
        `${req.method} ${req.path} [${db.name}] -> ${ctx.queryCount} queries in ${ms.toFixed(1)}ms`,
      );
    });
    next();
  });
});

// Expose the database used and the per-request query count on the JSON
// payload so the difference between endpoints is obvious without server logs.
function withMeta(req, payload) {
  const ctx = requestContext.getStore();
  return { db: req.db.name, queryCount: ctx ? ctx.queryCount : null, data: payload };
}

// ---------------------------------------------------------------------------
// BAD: the N+1 pattern.
// 1 query to load authors, then 1 query per author to load their posts.
// 50 authors => 51 queries. Identical shape on all three databases.
// ---------------------------------------------------------------------------
app.get('/samples/n-plus-1', async (req, res) => {
  const authors = await req.db.getAuthors();

  const result = [];
  for (const author of authors) {
    const posts = await req.db.getPostsByAuthorId(author.id);
    result.push({ ...author, posts });
  }

  res.json(withMeta(req, result));
});

// ---------------------------------------------------------------------------
// GOOD: fix #1 — one round trip that joins on the server.
// SQL: a single LEFT JOIN grouped in app code. Mongo: a single $lookup
// aggregation. 1 query total, regardless of the number of authors.
// ---------------------------------------------------------------------------
app.get('/samples/joined', async (req, res) => {
  const result = await req.db.getAuthorsWithPostsJoined();
  res.json(withMeta(req, result));
});

// ---------------------------------------------------------------------------
// GOOD: fix #2 — batched loading with a single IN (...) / $in query.
// 2 queries total: one for authors, one for all their posts.
// This mirrors how a DataLoader / "preload" solves N+1 in real apps.
// ---------------------------------------------------------------------------
app.get('/samples/batched', async (req, res) => {
  const authors = await req.db.getAuthors();
  const ids = authors.map((a) => a.id);
  const posts = await req.db.getPostsByAuthorIds(ids);

  const postsByAuthor = new Map();
  for (const post of posts) {
    if (!postsByAuthor.has(post.author_id)) postsByAuthor.set(post.author_id, []);
    postsByAuthor.get(post.author_id).push({ id: post.id, title: post.title });
  }

  const result = authors.map((a) => ({ ...a, posts: postsByAuthor.get(a.id) || [] }));
  res.json(withMeta(req, result));
});

// Attach the query count plus the execution plan so the cost of a missing
// index is as obvious as queryCount is for the N+1 endpoints. accessType per
// database: MySQL 'ALL' vs 'ref', Postgres 'Seq Scan' vs 'Index/Bitmap Scan',
// Mongo 'COLLSCAN' vs 'IXSCAN'/'FETCH'.
function withPlan(req, payload, plan, ms) {
  const ctx = requestContext.getStore();
  return {
    db: req.db.name,
    queryCount: ctx ? ctx.queryCount : null,
    accessType: plan.accessType,
    index: plan.key ?? null,
    rowsExamined: plan.rowsExamined,
    matched: payload.length,
    ms: Number(ms.toFixed(1)),
    data: payload,
  };
}

// ---------------------------------------------------------------------------
// BAD: a query with no usable index.
// `samples.lookup_key` is not indexed, so the database reads every row/
// document in the table (~100k examined) to find the ~100 matches.
// ---------------------------------------------------------------------------
app.get('/samples/no-index', async (req, res) => {
  const key = Number(req.query.key ?? 42);
  const { plan, rows, ms } = await req.db.lookup(key, false);
  res.json(withPlan(req, rows, plan, ms));
});

// ---------------------------------------------------------------------------
// GOOD: the same lookup, same data, against the indexed column/field.
// `samples.lookup_key_i` is indexed, so the database jumps straight to the
// matching rows (~100 examined).
// ---------------------------------------------------------------------------
app.get('/samples/indexed', async (req, res) => {
  const key = Number(req.query.key ?? 42);
  const { plan, rows, ms } = await req.db.lookup(key, true);
  res.json(withPlan(req, rows, plan, ms));
});

app.get('/', (req, res) => {
  res.json({
    message:
      'N+1 query demo. Compare queryCount across endpoints. ' +
      'Add ?db=mysql|postgres|mongo to any endpoint to switch databases.',
    defaultDb: DEFAULT_DB,
    databases: SUPPORTED,
    endpoints: {
      '/samples/n-plus-1': 'BAD — 1 + N queries (N = number of authors)',
      '/samples/joined': 'GOOD — single JOIN / $lookup, 1 query',
      '/samples/batched': 'GOOD — batched IN() / $in, 2 queries',
      '/samples/no-index': 'BAD — full scan, no index (~100k rows examined)',
      '/samples/indexed': 'GOOD — index lookup (~100 rows examined)',
    },
  });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  console.log(`N+1 demo listening on http://localhost:${port} (default db: ${DEFAULT_DB})`);
});
