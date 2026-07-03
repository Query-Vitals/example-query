-- Schema + seed data for the N+1 query demo (PostgreSQL).
-- Runs automatically the first time the postgres container is created
-- (via /docker-entrypoint-initdb.d). To re-run, recreate the volume.
-- Mirrors db/init.sql (MySQL) exactly: same tables, same data.

-- Query statistics (the Postgres counterpart of MySQL's performance schema).
-- Requires shared_preload_libraries=pg_stat_statements, set in
-- docker-compose.yml. Inspect with: SELECT * FROM pg_stat_statements;
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

CREATE TABLE authors (
  id   SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL
);

CREATE TABLE posts (
  id        SERIAL PRIMARY KEY,
  author_id INT NOT NULL REFERENCES authors(id),
  title     VARCHAR(200) NOT NULL
);
CREATE INDEX idx_posts_author ON posts (author_id);

-- 50 authors.
INSERT INTO authors (name)
SELECT 'Author ' || n FROM generate_series(1, 50) AS n;

-- ~5 posts per author.
INSERT INTO posts (author_id, title)
SELECT a.id, 'Post ' || p || ' by ' || a.name
FROM authors a CROSS JOIN generate_series(1, 5) AS p;

-- ---------------------------------------------------------------------------
-- Data for the "missing index" demo.
--
-- 100,000 rows with two identical columns: `lookup_key` is NOT indexed,
-- `lookup_key_i` IS. Looking a value up by each column runs the same query
-- against the same data; the only difference is whether an index exists.
-- ---------------------------------------------------------------------------
CREATE TABLE samples (
  id           SERIAL PRIMARY KEY,
  lookup_key   INT NOT NULL,            -- no index: forces a sequential scan
  lookup_key_i INT NOT NULL,            -- indexed: enables a fast lookup
  payload      VARCHAR(60) NOT NULL
);

-- 100,000 rows, each key value (0..999) appearing 100 times.
INSERT INTO samples (lookup_key, lookup_key_i, payload)
SELECT n % 1000, n % 1000, 'payload for row ' || n
FROM generate_series(0, 99999) AS n;

CREATE INDEX idx_samples_lookup_i ON samples (lookup_key_i);

-- Refresh planner statistics so EXPLAIN reflects real row counts immediately.
ANALYZE samples;
