import mysqlAdapter from './adapters/mysql.js';
import postgresAdapter from './adapters/postgres.js';
import mongoAdapter from './adapters/mongo.js';

// Every adapter exposes the same interface, so endpoints are written once and
// run against whichever database is selected:
//   getAuthors()                 -> [{id, name}]
//   getPostsByAuthorId(id)       -> [{id, title}]
//   getAuthorsWithPostsJoined()  -> [{id, name, posts}]   (1 query/command)
//   getPostsByAuthorIds(ids)     -> [{id, author_id, title}]
//   lookup(key, indexed)         -> {plan, rows, ms}
const adapters = {
  mysql: mysqlAdapter,
  postgres: postgresAdapter,
  mongo: mongoAdapter,
};

const ALIASES = {
  mysql: 'mysql',
  postgres: 'postgres',
  postgresql: 'postgres',
  psql: 'postgres',
  pg: 'postgres',
  mongo: 'mongo',
  mongodb: 'mongo',
};

export const SUPPORTED = Object.keys(adapters);
export const DEFAULT_DB = ALIASES[(process.env.DB || 'mysql').toLowerCase()] || 'mysql';

export function getAdapter(name) {
  const key = ALIASES[String(name).toLowerCase()];
  return key ? adapters[key] : null;
}
