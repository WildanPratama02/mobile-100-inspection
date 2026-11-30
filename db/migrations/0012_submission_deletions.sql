-- Keep the original inspection, photos and revisions immutable. An admin removal records a separate marker.
CREATE TABLE submission_deletions (
  submission_id uuid PRIMARY KEY REFERENCES submissions (id) ON DELETE RESTRICT,
  deleted_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON submission_deletions TO m100_app;

CREATE VIEW v_active_submissions AS
SELECT s.*
  FROM submissions s
 WHERE NOT EXISTS (SELECT 1 FROM submission_deletions d WHERE d.submission_id = s.id);

GRANT SELECT ON v_active_submissions TO m100_app;

-- The dependent reporting views inherit this filter, including effective findings and photos.
CREATE OR REPLACE VIEW v_effective_submissions AS
SELECT
  s.id,
  s.display_no,
  s.payload_sha256,
  s.received_at,
  s.app_version,
  s.device_id,
  s.level,
  s.counting_rule,
  s.photo_rule,
  s.username AS original_username,
  COALESCE(r.revision_no, 0) AS revision_no,
  r.id AS revision_id,
  r.created_at AS corrected_at,
  r.admin_username AS corrected_by,
  r.reason AS correction_reason,
  CASE WHEN r.id IS NULL THEN s.sealed_at ELSE r.sealed_at END AS sealed_at,
  CASE WHEN r.id IS NULL THEN s.inspection_date ELSE r.inspection_date END AS inspection_date,
  CASE WHEN r.id IS NULL THEN s.username ELSE r.username END AS username,
  CASE WHEN r.id IS NULL THEN s.factory ELSE r.factory END AS factory,
  CASE WHEN r.id IS NULL THEN s.cell ELSE r.cell END AS cell,
  CASE WHEN r.id IS NULL THEN s.po ELSE r.po END AS po,
  CASE WHEN r.id IS NULL THEN s.article ELSE r.article END AS article,
  CASE WHEN r.id IS NULL THEN s.model ELSE r.model END AS model,
  CASE WHEN r.id IS NULL THEN s.destination ELSE r.destination END AS destination,
  CASE WHEN r.id IS NULL THEN s.order_qty ELSE r.order_qty END AS order_qty,
  CASE WHEN r.id IS NULL THEN s.podd ELSE r.podd END AS podd,
  CASE WHEN r.id IS NULL THEN s.crd ELSE r.crd END AS crd,
  CASE WHEN r.id IS NULL THEN s.partial_no ELSE r.partial_no END AS partial_no,
  CASE WHEN r.id IS NULL THEN s.partial_qty ELSE r.partial_qty END AS partial_qty,
  CASE WHEN r.id IS NULL THEN s.qty_rework ELSE r.qty_rework END AS qty_rework,
  CASE WHEN r.id IS NULL THEN s.qty_bgrade_inspections ELSE r.qty_bgrade_inspections END AS qty_bgrade_inspections,
  CASE WHEN r.id IS NULL THEN s.qty_rework_approved ELSE r.qty_rework_approved END AS qty_rework_approved,
  CASE WHEN r.id IS NULL THEN s.qty_no_defect ELSE r.qty_no_defect END AS qty_no_defect,
  CASE WHEN r.id IS NULL THEN s.qty_inspection ELSE r.qty_inspection END AS qty_inspection,
  CASE WHEN r.id IS NULL THEN s.qty_a_grade ELSE r.qty_a_grade END AS qty_a_grade,
  CASE WHEN r.id IS NULL THEN s.qty_b_grade ELSE r.qty_b_grade END AS qty_b_grade,
  CASE WHEN r.id IS NULL THEN s.qty_defect ELSE r.qty_defect END AS qty_defect,
  CASE WHEN r.id IS NULL THEN s.rft ELSE r.rft END AS rft,
  CASE WHEN r.id IS NULL THEN s.defect_rate ELSE r.defect_rate END AS defect_rate,
  CASE WHEN r.id IS NULL THEN s.photo_count ELSE r.photo_count END AS photo_count
FROM v_active_submissions s
LEFT JOIN LATERAL (
  SELECT * FROM submission_revisions x
   WHERE x.submission_id = s.id
   ORDER BY x.revision_no DESC
   LIMIT 1
) r ON true;
