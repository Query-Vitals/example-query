# n1query — the N+1 query problem, demonstrated

A tiny Express app that makes the **N+1 query problem** visible and shows two
standard fixes — against **MySQL**, **PostgreSQL**, and **MongoDB**, with the
exact same dataset in each. Every endpoint reports how many queries it ran
(`queryCount` in the response and in the server log), so the difference is
impossible to miss.

The dataset: 50 authors, ~5 posts each (identical across all three databases).

| Endpoint | Strategy | Queries |
| --- | --- | --- |
| `GET /samples/n-plus-1` | Load authors, then loop and load each author's posts | **51** (1 + N) |
| `GET /samples/joined` | One `LEFT JOIN` (SQL) / one `$lookup` (Mongo) | **1** |
| `GET /samples/batched` | Load authors, then all posts via one `IN (...)` / `$in` | **2** |

It also demonstrates the **missing-index** problem against a 100k-row table
(collection) with two identical columns — one indexed, one not — so the only
variable is the index. Each endpoint reports the execution plan's access type
and rows examined.

| Endpoint | Strategy | Plan |
| --- | --- | --- |
| `GET /samples/no-index` | Filter on a non-indexed column | full scan, ~100k rows examined |
| `GET /samples/indexed` | Filter on an indexed column | index lookup, ~100 rows examined |

The access type per database: MySQL `ALL` vs `ref`, Postgres `Seq Scan` vs
`Bitmap Index Scan`, Mongo `COLLSCAN` vs `IXSCAN`.

## Switching databases

Add `?db=` to any endpoint:

```
?db=mysql       (default)
?db=postgres    (aliases: psql, pg, postgresql)
?db=mongo       (alias: mongodb)
```

Or set the default for the whole process: `DB=postgres npm start`.

## Run it

```bash
npm install
npm run db:up      # start MySQL + Postgres + Mongo in Docker (seeds on first boot)
npm start          # start the API on http://localhost:3000
```

Then compare — same behavior on every database:

```bash
for db in mysql postgres mongo; do
  curl -s "localhost:3000/samples/n-plus-1?db=$db" | jq '{db, queryCount}'   # => 51
  curl -s "localhost:3000/samples/joined?db=$db"   | jq '{db, queryCount}'   # => 1
  curl -s "localhost:3000/samples/batched?db=$db"  | jq '{db, queryCount}'   # => 2

  curl -s "localhost:3000/samples/no-index?db=$db" | jq '{db, accessType, rowsExamined, ms}'  # full scan, ~100k
  curl -s "localhost:3000/samples/indexed?db=$db"  | jq '{db, accessType, rowsExamined, ms}'  # index, ~100
done
```

## Reset the databases

The seeds (`db/init.sql`, `db/init.pg.sql`, `db/init.mongo.js`) run only on
first container creation. To wipe and re-seed everything:

```bash
npm run db:reset   # docker compose down -v && up -d
```

## Connection

Defaults match `docker-compose.yml`; override via environment variables:

| Database | Env vars | Default |
| --- | --- | --- |
| MySQL | `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | `demo`/`demopw` @ `127.0.0.1:3307`, db `blog` |
| PostgreSQL | `PG_HOST`, `PG_PORT`, `PG_USER`, `PG_PASSWORD`, `PG_NAME` | `demo`/`demopw` @ `127.0.0.1:5433`, db `blog` |
| MongoDB | `MONGO_URL` | `mongodb://demo:demopw@127.0.0.1:27020/blog?authSource=admin` |

> Non-default host ports (**3307**, **5433**, **27020**) are used to avoid
> clashing with anything already listening locally. Inside Docker each server
> still listens on its standard port.
