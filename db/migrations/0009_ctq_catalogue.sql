-- ADR-026 (doc 02 v2.5 §3.4–§3.6, §4.2, §5.2, §8): the adidas CTQ / FTW catalogue in the existing master tables,
-- the legacy map D### → FTW, archive columns for the layered delete, the admin role, and the catalogue columns of the
-- reporting views. No submission or revision row is updated: findings get a nullable column and lose NOT NULL on
-- severity (DDL only), and the immutability triggers stay as they are.

-- §3.4, §3.5: both ID forms. Old ids are the forms the old catalogue and its import produced.
ALTER TABLE defects DROP CONSTRAINT defects_id_check;
ALTER TABLE defects ADD CONSTRAINT defects_id_check
  CHECK (id ~ '^D[0-9]{3}$' OR id ~ '^[0-9]{3,4}(\.[0-9]{2})?$');

ALTER TABLE areas DROP CONSTRAINT areas_id_check;
ALTER TABLE areas ADD CONSTRAINT areas_id_check
  CHECK (id ~ '^A(0[1-9]|1[0-2])$' OR id ~ '^[0-9]{3,4}$');

ALTER TABLE sub_areas ADD CONSTRAINT sub_areas_id_check
  CHECK (id ~ '^SA[0-9]{2}[A-Z]?$' OR id ~ '^[0-9]{3,4}$');

ALTER TABLE families ADD CONSTRAINT families_id_check
  CHECK (id ~ '^F[0-9]{2}$' OR id ~ '^[0-9]{2}\.[0-9]{1,2}$');

-- §3.4: description, and a category that only the FTW catalogue may leave empty (the three Other Defects).
ALTER TABLE defects ADD COLUMN description text;
ALTER TABLE defects ALTER COLUMN severity DROP NOT NULL;
ALTER TABLE defects ADD CONSTRAINT defects_legacy_severity_check
  CHECK (severity IS NOT NULL OR id !~ '^D[0-9]{3}$');

-- §5.2: archive columns. An archived row is never active; restore clears both and leaves it inactive.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['psi_users', 'factories', 'cells', 'pos', 'areas', 'sub_areas', 'families', 'defects',
                           'area_map']
  LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN archived_at timestamptz, ADD COLUMN archived_by text', t);
    EXECUTE format(
      'ALTER TABLE %I ADD CONSTRAINT %I CHECK ((archived_at IS NULL) = (archived_by IS NULL) '
      'AND (archived_at IS NULL OR NOT active))',
      t, t || '_archived_check');
  END LOOP;
END
$$;

-- §3.6: each old defect is reported as one FTW defect. Never read by the submission write.
CREATE TABLE legacy_defect_map (
  legacy_defect_id text        PRIMARY KEY REFERENCES defects (id) ON DELETE RESTRICT
                               CHECK (legacy_defect_id ~ '^D[0-9]{3}$'),
  defect_id        text        NOT NULL REFERENCES defects (id) ON DELETE RESTRICT
                               CHECK (defect_id !~ '^D[0-9]{3}$'),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  updated_by       text        NOT NULL
);

CREATE INDEX legacy_defect_map_defect_id_idx ON legacy_defect_map (defect_id);

-- §5.3: admin roles (ADR-026 decision 6).
ALTER TABLE admins ADD COLUMN role text NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'super_admin'));

-- §4.2: findings of the FTW catalogue may have no category and carry the description as a snapshot.
ALTER TABLE submission_findings ADD COLUMN defect_description text;
ALTER TABLE submission_findings ALTER COLUMN severity DROP NOT NULL;
ALTER TABLE submission_revision_findings ADD COLUMN defect_description text;
ALTER TABLE submission_revision_findings ALTER COLUMN severity DROP NOT NULL;

-- §8: the effective findings gain the description (a new last column, so the view is replaced in place).
CREATE OR REPLACE VIEW v_effective_findings AS
SELECT e.id AS submission_id, e.revision_no, f.id AS finding_id, f.inspection_type, f.area_id, f.sub_area_id,
       f.family_id, f.defect_id, f.defect_name, f.severity, f.qty, f.first_recorded_at, f.defect_description
  FROM v_effective_submissions e
  JOIN submission_findings f ON f.submission_id = e.id
 WHERE e.revision_id IS NULL
UNION ALL
SELECT e.id, e.revision_no, f.id, f.inspection_type, f.area_id, f.sub_area_id,
       f.family_id, f.defect_id, f.defect_name, f.severity, f.qty, f.first_recorded_at, f.defect_description
  FROM v_effective_submissions e
  JOIN submission_revision_findings f ON f.revision_id = e.revision_id;

-- The catalogue defect of every defect id: itself for the FTW catalogue, the mapped FTW defect for D###, null when an
-- old defect is not mapped. Area and sub-area come from the catalogue defect's map row (one per FTW defect).
CREATE VIEW v_catalog_defects AS
SELECT
  d.id AS defect_id,
  c.id AS catalog_defect_id,
  c.name AS catalog_defect_name,
  c.description AS catalog_description,
  c.severity AS catalog_category,
  m.family_id AS catalog_ctq_code,
  fam.name AS catalog_ctq_name,
  m.area_id AS catalog_area_id,
  a.name AS catalog_area_name,
  m.sub_area_id AS catalog_sub_area_id,
  sa.name AS catalog_sub_area_name
FROM defects d
LEFT JOIN legacy_defect_map l ON l.legacy_defect_id = d.id
LEFT JOIN defects c ON c.id = CASE WHEN d.id ~ '^D[0-9]{3}$' THEN l.defect_id ELSE d.id END
LEFT JOIN LATERAL (
  SELECT am.family_id, am.area_id, am.sub_area_id
    FROM area_map am
   WHERE am.defect_id = c.id
   ORDER BY am.active DESC, am.id
   LIMIT 1
) m ON true
LEFT JOIN families fam ON fam.id = m.family_id
LEFT JOIN areas a ON a.id = m.area_id
LEFT JOIN sub_areas sa ON sa.id = m.sub_area_id;

-- v_findings: the existing columns unchanged, then the description and the catalogue columns.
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
  cd.catalog_sub_area_name
FROM v_effective_findings f
JOIN v_effective_submissions e ON e.id = f.submission_id
JOIN areas a ON a.id = f.area_id
JOIN sub_areas sa ON sa.id = f.sub_area_id
JOIN families fam ON fam.id = f.family_id
LEFT JOIN v_catalog_defects cd ON cd.defect_id = f.defect_id;

-- v_defect_totals: categories rank CRITICAL > MAJOR > MINOR > none (ADR-026 decision 9); then as before. The
-- existing columns are unchanged; the description and the catalogue columns follow.
CREATE OR REPLACE VIEW v_defect_totals AS
WITH totals AS (
  SELECT
    f.submission_id,
    f.defect_id,
    min(f.defect_name) AS defect_name,
    min(f.severity) AS severity,
    sum(f.qty)::integer AS qty,
    min(f.first_recorded_at) AS first_recorded_at,
    min(f.defect_description) AS defect_description
  FROM v_effective_findings f
  GROUP BY f.submission_id, f.defect_id
)
SELECT
  t.submission_id,
  e.display_no,
  e.inspection_date,
  t.defect_id,
  t.defect_name,
  t.severity,
  t.qty,
  t.first_recorded_at AT TIME ZONE 'Asia/Jakarta' AS first_recorded_at,
  row_number() OVER (
    PARTITION BY t.submission_id
    ORDER BY
      t.qty DESC,
      CASE t.severity WHEN 'CRITICAL' THEN 0 WHEN 'MAJOR' THEN 1 WHEN 'MINOR' THEN 2 ELSE 3 END,
      t.first_recorded_at,
      t.defect_id
  )::integer AS rank_in_submission,
  EXISTS (
    SELECT 1 FROM v_effective_photos p WHERE p.submission_id = t.submission_id AND p.defect_id = t.defect_id
  ) AS has_photo,
  e.counting_rule,
  t.defect_description,
  cd.catalog_defect_id,
  cd.catalog_defect_name,
  cd.catalog_description,
  cd.catalog_category,
  cd.catalog_ctq_code,
  cd.catalog_ctq_name,
  cd.catalog_area_id,
  cd.catalog_area_name,
  cd.catalog_sub_area_id,
  cd.catalog_sub_area_name
FROM totals t
JOIN v_effective_submissions e ON e.id = t.submission_id
LEFT JOIN v_catalog_defects cd ON cd.defect_id = t.defect_id;

-- v_top5 was created as SELECT * of v_defect_totals, which fixed its columns then; it gets the new ones.
CREATE OR REPLACE VIEW v_top5 AS
SELECT *
FROM v_defect_totals
WHERE rank_in_submission <= 5;

-- Grants (0005 style). Master rows can now be deleted when unused (doc 02 §5.2); submission tables keep SELECT and
-- INSERT only. v_catalog_defects is internal to the views, like v_effective_*.
GRANT DELETE ON psi_users, factories, cells, pos, defects, areas, sub_areas, families, area_map TO m100_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON legacy_defect_map TO m100_app;
GRANT SELECT ON v_catalog_defects TO m100_app;
