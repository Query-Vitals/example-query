// Schema + seed data for the N+1 query demo (MongoDB).
// Runs automatically (via mongosh) the first time the mongo container is
// created, against $MONGO_INITDB_DATABASE (blog). To re-run, recreate the
// volume. Mirrors db/init.sql (MySQL) exactly: same shape, same data.

// 50 authors.
const authors = [];
for (let i = 1; i <= 50; i++) {
  authors.push({ _id: i, name: `Author ${i}` });
}
db.authors.insertMany(authors);

// ~5 posts per author. posts.author_id is indexed (like idx_posts_author).
const posts = [];
let postId = 1;
for (const a of authors) {
  for (let p = 1; p <= 5; p++) {
    posts.push({ _id: postId++, author_id: a._id, title: `Post ${p} by ${a.name}` });
  }
}
db.posts.insertMany(posts);
db.posts.createIndex({ author_id: 1 });

// ---------------------------------------------------------------------------
// Data for the "missing index" demo.
//
// 100,000 documents with two identical fields: `lookup_key` is NOT indexed
// (forces a COLLSCAN), `lookup_key_i` IS (enables an IXSCAN). Each key value
// (0..999) appears 100 times.
// ---------------------------------------------------------------------------
const BATCH = 10000;
let docs = [];
for (let n = 0; n < 100000; n++) {
  docs.push({
    _id: n + 1,
    lookup_key: n % 1000,
    lookup_key_i: n % 1000,
    payload: `payload for row ${n}`,
  });
  if (docs.length === BATCH) {
    db.samples.insertMany(docs);
    docs = [];
  }
}
if (docs.length) db.samples.insertMany(docs);
db.samples.createIndex({ lookup_key_i: 1 });
