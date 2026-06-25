-- Schema + seed data for the N+1 query demo.
-- Runs automatically the first time the MySQL container is created
-- (via /docker-entrypoint-initdb.d). To re-run, recreate the volume:
--   docker compose down -v && docker compose up -d

CREATE TABLE authors (
  id   INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL
);

CREATE TABLE posts (
  id        INT AUTO_INCREMENT PRIMARY KEY,
  author_id INT NOT NULL,
  title     VARCHAR(200) NOT NULL,
  CONSTRAINT fk_posts_author FOREIGN KEY (author_id) REFERENCES authors(id),
  INDEX idx_posts_author (author_id)
);

-- 50 authors.
INSERT INTO authors (name)
SELECT CONCAT('Author ', n)
FROM (
  SELECT a.N + b.N * 10 + 1 AS n
  FROM (SELECT 0 AS N UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4
        UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) a
  CROSS JOIN (SELECT 0 AS N UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4) b
) nums
ORDER BY n;

-- ~5 posts per author.
INSERT INTO posts (author_id, title)
SELECT a.id, CONCAT('Post ', p.N, ' by ', a.name)
FROM authors a
CROSS JOIN (SELECT 1 AS N UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5) p;

-- ---------------------------------------------------------------------------
-- Data for the "missing index" demo.
--
-- 100,000 rows with two identical columns: `lookup_key` is NOT indexed,
-- `lookup_key_i` IS. Looking a value up by each column runs the same query
-- against the same data; the only difference is whether an index exists, so
-- the cost of a full table scan vs an index lookup is isolated cleanly.
-- ---------------------------------------------------------------------------
CREATE TABLE samples (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  lookup_key   INT NOT NULL,            -- no index: forces a full table scan
  lookup_key_i INT NOT NULL,            -- indexed: enables a fast lookup
  payload      VARCHAR(60) NOT NULL,
  INDEX idx_samples_lookup_i (lookup_key_i)
);

-- 100,000 rows, each key value (0..999) appearing 100 times.
INSERT INTO samples (lookup_key, lookup_key_i, payload)
WITH digits AS (
  SELECT 0 AS N UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
  UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9
)
SELECT n % 1000, n % 1000, CONCAT('payload for row ', n)
FROM (
  SELECT d1.N + d2.N*10 + d3.N*100 + d4.N*1000 + d5.N*10000 AS n
  FROM digits d1
  CROSS JOIN digits d2
  CROSS JOIN digits d3
  CROSS JOIN digits d4
  CROSS JOIN digits d5
) nums;

-- Refresh optimizer statistics so EXPLAIN reflects the real row counts
-- immediately (InnoDB's estimates are stale right after a bulk insert, which
-- would otherwise make even the indexed lookup look like a full scan).
ANALYZE TABLE samples;
