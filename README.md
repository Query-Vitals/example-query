# n1query — the N+1 query problem, demonstrated

A tiny Express + MySQL app that makes the **N+1 query problem** visible and
shows two standard fixes. Every endpoint reports how many SQL queries it ran
(`queryCount` in the response and in the server log), so the difference is
impossible to miss.

The dataset: 50 authors, ~5 posts each.

| Endpoint | Strategy | Queries |
| --- | --- | --- |
| `GET /samples/n-plus-1` | Load authors, then loop and load each author's posts | **51** (1 + N) |
| `GET /samples/joined` | One `LEFT JOIN`, grouped in app code | **1** |
| `GET /samples/batched` | Load authors, then all posts via one `IN (...)` | **2** |

It also demonstrates the **missing-index** problem against a 100k-row table
with two identical columns — one indexed, one not — so the only variable is the
index. Each endpoint reports the `EXPLAIN` access type and rows examined.

| Endpoint | Strategy | EXPLAIN |
| --- | --- | --- |
| `GET /samples/no-index` | Filter on a non-indexed column | `type: ALL` — full scan, ~100k rows examined |
| `GET /samples/indexed` | Filter on an indexed column | `type: ref` — ~100 rows examined |

## Run it

```bash
npm install
npm run db:up      # start MySQL in Docker (seeds schema + data on first boot)
npm start          # start the API on http://localhost:3000
```

Then compare:

```bash
curl -s localhost:3000/samples/n-plus-1 | jq .queryCount   # => 51
curl -s localhost:3000/samples/joined   | jq .queryCount   # => 1
curl -s localhost:3000/samples/batched  | jq .queryCount   # => 2

curl -s localhost:3000/samples/no-index | jq '{accessType,rowsExamined,ms}'  # type=ALL, ~100k
curl -s localhost:3000/samples/indexed  | jq '{accessType,rowsExamined,ms}'  # type=ref, ~100
```

## Reset the database

The seed runs only on first container creation. To wipe and re-seed:

```bash
npm run db:reset   # docker compose down -v && up -d
```

## Connection

The app reads `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `PORT`
from the environment, defaulting to the Docker setup in `docker-compose.yml`
(`demo` / `demopw` @ `127.0.0.1:3307`, database `blog`).

> Host port **3307** is used (not the usual 3306) to avoid clashing with a
> local MySQL/MariaDB. Inside Docker the server still listens on 3306.
