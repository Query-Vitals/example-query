import { MongoClient } from 'mongodb';
import { countQuery } from '../context.js';

const url =
  process.env.MONGO_URL ||
  'mongodb://demo:demopw@127.0.0.1:27020/blog?authSource=admin';

const client = new MongoClient(url);
let dbPromise;
function getDb() {
  dbPromise ??= client.connect().then((c) => c.db());
  return dbPromise;
}
async function coll(name) {
  return (await getDb()).collection(name);
}

// Ask MongoDB how it ran a query, without counting the diagnostic against the
// request's query total. The winning plan's scan stage is the tell: 'COLLSCAN'
// means every document was read (no usable index), 'IXSCAN' means an index
// was used. `rowsExamined` is executionStats.totalDocsExamined.
async function explainFind(collection, filter) {
  const result = await collection.find(filter).explain('executionStats');

  let stage = result.queryPlanner.winningPlan;
  let scan = stage;
  let indexName = null;
  while (stage) {
    scan = stage;
    if (stage.indexName) indexName = stage.indexName;
    stage = stage.inputStage;
  }

  return {
    accessType: scan.stage,
    key: indexName,
    rowsExamined: result.executionStats.totalDocsExamined,
  };
}

export default {
  name: 'mongo',

  async getAuthors() {
    countQuery();
    const authors = await coll('authors');
    const docs = await authors.find({}).sort({ _id: 1 }).toArray();
    return docs.map((d) => ({ id: d._id, name: d.name }));
  },

  async getPostsByAuthorId(authorId) {
    countQuery();
    const posts = await coll('posts');
    const docs = await posts.find({ author_id: authorId }).toArray();
    return docs.map((d) => ({ id: d._id, title: d.title }));
  },

  // Fix #1 — a single $lookup aggregation (Mongo's JOIN). 1 command total.
  async getAuthorsWithPostsJoined() {
    countQuery();
    const authors = await coll('authors');
    const docs = await authors
      .aggregate([
        {
          $lookup: {
            from: 'posts',
            localField: '_id',
            foreignField: 'author_id',
            as: 'posts',
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray();
    return docs.map((d) => ({
      id: d._id,
      name: d.name,
      posts: d.posts.map((p) => ({ id: p._id, title: p.title })),
    }));
  },

  // Fix #2 — batched loading with a single $in query.
  async getPostsByAuthorIds(ids) {
    if (!ids.length) return [];
    countQuery();
    const posts = await coll('posts');
    const docs = await posts.find({ author_id: { $in: ids } }).toArray();
    return docs.map((d) => ({ id: d._id, author_id: d.author_id, title: d.title }));
  },

  // Same lookup against the same data; `indexed` only switches the field
  // (lookup_key vs lookup_key_i) so the cost of the index is isolated cleanly.
  async lookup(key, indexed) {
    const field = indexed ? 'lookup_key_i' : 'lookup_key';
    const filter = { [field]: key };
    const samples = await coll('samples');
    const plan = await explainFind(samples, filter);
    const start = process.hrtime.bigint();
    countQuery();
    const docs = await samples.find(filter).toArray();
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const rows = docs.map((d) => ({ id: d._id, payload: d.payload }));
    return { plan, rows, ms };
  },
};
