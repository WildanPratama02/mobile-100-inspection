-- ADR-027 (doc 02 v2.6 §3.7, §4.2, §8): soiling areas of contamination and over-cement findings. Schema only: the
-- first load of the soiling areas and their map comes with the catalogue import (sheet `Soiling Areas`, doc 02 §5.1a),
-- because its map rows refer to catalogue sub-areas and CTQ classifications that a fresh or not yet switched
-- database does not hold. No submission or revision row is updated: the finding tables get nullable columns and a
-- wider unique key (DDL only), and the immutability triggers stay as they are.

-- §3.7
CREATE TABLE soiling_areas (
  id          text        PRIMARY KEY CHECK (id ~ '^S[0-9]{2,3}$'),
  name        text        NOT NULL UNIQUE CHECK (name = upper(name) AND name = btrim(name) AND name <> ''),
  sort        integer     NOT NULL DEFAULT 0,
  active      boolean     NOT NULL DEFAULT true,
  archived_at timestamptz,
  archived_by text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT soiling_areas_archived_check
    CHECK ((archived_at IS NULL) = (archived_by IS NULL) AND (archived_at IS NULL OR NOT active))
);

-- Which soiling areas a defect of a sub-area and CTQ may have (ADR-027 decision 2).
CREATE TABLE soiling_area_map (
  id              integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sub_area_id     text        NOT NULL REFERENCES sub_areas (id) ON DELETE RESTRICT,
  family_id       text        NOT NULL REFERENCES families (id) ON DELETE RESTRICT,
  soiling_area_id text        NOT NULL REFERENCES soiling_areas (id) ON DELETE RESTRICT,
  sort            integer     NOT NULL DEFAULT 0,
  active          boolean     NOT NULL DEFAULT true,
  archived_at     timestamptz,
  archived_by     text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sub_area_id, family_id, soiling_area_id),
  CONSTRAINT soiling_area_map_archived_check
    CHECK ((archived_at IS NULL) = (archived_by IS NULL) AND (archived_at IS NULL OR NOT active))
);

CREATE INDEX soiling_area_map_soiling_area_id_idx ON soiling_area_map (soiling_area_id);

-- §4.2: the soiling area of a finding and a snapshot of its name.
ALTER TABLE submission_findings
  ADD COLUMN soiling_area_id text REFERENCES soiling_areas (id) ON DELETE RESTRICT,
  ADD COLUMN soiling_area_name text;
ALTER TABLE submission_revision_findings
  ADD COLUMN soiling_area_id text REFERENCES soiling_areas (id) ON DELETE RESTRICT,
  ADD COLUMN soiling_area_name text;

-- The unique key of a finding gains the soiling area; a missing one counts as one value (NULLS NOT DISTINCT), so
-- two findings of a defect without soiling area are still refused. The old constraints have generated names: they
-- are found by their columns.
DO $$
DECLARE
  t text;
  key_column text;
  found text;
BEGIN
  FOR t, key_column IN VALUES ('submission_findings', 'submission_id'), ('submission_revision_findings', 'revision_id')
  LOOP
    SELECT c.conname INTO found
      FROM pg_constraint c
     WHERE c.conrelid = t::regclass
       AND c.contype = 'u'
       AND (SELECT array_agg(a.attname::text ORDER BY a.attname)
              FROM unnest(c.conkey) k JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k)
           = (SELECT array_agg(x ORDER BY x)
                FROM unnest(ARRAY[key_column, 'inspection_type', 'area_id', 'sub_area_id', 'defect_id']) x);
    IF found IS NULL THEN
      RAISE EXCEPTION 'unique key of % not found', t;
    END IF;
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', t, found);
    EXECUTE format(
      'ALTER TABLE %I ADD CONSTRAINT %I UNIQUE NULLS NOT DISTINCT '
      '(%I, inspection_type, area_id, sub_area_id, defect_id, soiling_area_id)',
      t, t || '_finding_key', key_column);
  END LOOP;
END
$$;

-- §8: the effective findings and v_findings gain the soiling columns (new last columns, replaced in place).
CREATE OR REPLACE VIEW v_effective_findings AS
SELECT e.id AS submission_id, e.revision_no, f.id AS finding_id, f.inspection_type, f.area_id, f.sub_area_id,
       f.family_id, f.defect_id, f.defect_name, f.severity, f.qty, f.first_recorded_at, f.defect_description,
       f.soiling_area_id, f.soiling_area_name
  FROM v_effective_submissions e
  JOIN submission_findings f ON f.submission_id = e.id
 WHERE e.revision_id IS NULL
UNION ALL
SELECT e.id, e.revision_no, f.id, f.inspection_type, f.area_id, f.sub_area_id,
       f.family_id, f.defect_id, f.defect_name, f.severity, f.qty, f.first_recorded_at, f.defect_description,
       f.soiling_area_id, f.soiling_area_name
  FROM v_effective_submissions e
  JOIN submission_revision_findings f ON f.revision_id = e.revision_id;

CREATE OR REPLACE VIEW v_findings AS
SELECT
  f.submission_id,
  e.display_no,
  e.inspection_date,
  e.username,
  e.level,
  e.factory,
  e.cell,
  e.po,
  f.inspection_type,
  f.area_id,
  a.name AS area_name,
  f.sub_area_id,
  sa.name AS sub_area_name,
  f.family_id,
  fam.name AS family_name,
  f.defect_id,
  f.defect_name,
  f.severity,
  f.qty,
  f.first_recorded_at AT TIME ZONE 'Asia/Jakarta' AS first_recorded_at,
  e.counting_rule,
  f.defect_description,
  cd.catalog_defect_id,
  cd.catalog_defect_name,
  cd.catalog_description,
  cd.catalog_category,
  cd.catalog_ctq_code,
  cd.catalog_ctq_name,
  cd.catalog_area_id,
  cd.catalog_area_name,
  cd.catalog_sub_area_id,
  cd.catalog_sub_area_name,
  f.soiling_area_id,
  f.soiling_area_name
FROM v_effective_findings f
JOIN v_effective_submissions e ON e.id = f.submission_id
JOIN areas a ON a.id = f.area_id
JOIN sub_areas sa ON sa.id = f.sub_area_id
JOIN families fam ON fam.id = f.family_id
LEFT JOIN v_catalog_defects cd ON cd.defect_id = f.defect_id;

-- Grants (0005 style): master data, deleted when unused (ADR-026 decision 5).
GRANT SELECT, INSERT, UPDATE, DELETE ON soiling_areas, soiling_area_map TO m100_app;
