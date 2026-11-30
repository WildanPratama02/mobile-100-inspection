-- Update the installed soiling catalogue. Fresh installations receive these choices from the workbook.
-- Keep retired IDs and map rows for historical findings and submissions queued on a tablet.
WITH new_options (sub_area_id, family_id, area_id, name, area_sort, map_sort) AS (
  VALUES
    ('340', '51.4', 'S19', 'OVERLAY', 16, 10),
    ('340', '51.4', 'S20', 'MUDGUARD', 17, 11),
    ('400', '51.4', 'S21', 'MIDSOLE', 18, 3),
    ('400', '51.4', 'S22', 'OUTSOLE', 19, 4),
    ('400', '51.5', 'S21', 'MIDSOLE', 18, 2),
    ('400', '51.5', 'S22', 'OUTSOLE', 19, 3)
), installed_options AS (
  SELECT o.*
    FROM new_options o
   WHERE EXISTS (
     SELECT 1 FROM soiling_area_map m
      WHERE m.sub_area_id = o.sub_area_id AND m.family_id = o.family_id AND m.active
   )
), inserted_areas AS (
  INSERT INTO soiling_areas (id, name, sort)
  SELECT DISTINCT o.area_id, o.name, o.area_sort
    FROM installed_options o
   WHERE NOT EXISTS (SELECT 1 FROM soiling_areas a WHERE a.id = o.area_id AND a.name = o.name)
  RETURNING id
), inserted_mappings AS (
  INSERT INTO soiling_area_map (sub_area_id, family_id, soiling_area_id, sort)
  SELECT sub_area_id, family_id, area_id, map_sort FROM installed_options
  ON CONFLICT (sub_area_id, family_id, soiling_area_id) DO NOTHING
  RETURNING id
), renamed_areas AS (
  UPDATE soiling_areas a
     SET name = r.new_name, updated_at = now()
    FROM (VALUES ('S10', 'COLLAR OUT', 'COLLAR'), ('S12', 'QUARTER OUT', 'QUARTER'))
      AS r (id, old_name, new_name)
   WHERE a.id = r.id AND a.name = r.old_name
  RETURNING a.id
), retired_areas AS (
  SELECT a.id
    FROM soiling_areas a
    JOIN (VALUES ('S16', 'IP'), ('S17', 'RUBBER'), ('S18', 'CAPSOLE')) AS r (id, name)
      ON a.id = r.id AND a.name = r.name
), archived_mappings AS (
  UPDATE soiling_area_map m
     SET active = false, archived_at = now(), archived_by = 'migration:0011', updated_at = now()
   WHERE m.sub_area_id = '400' AND m.archived_at IS NULL
     AND m.soiling_area_id IN (SELECT id FROM retired_areas)
  RETURNING m.id
), archived_areas AS (
  UPDATE soiling_areas a
     SET active = false, archived_at = now(), archived_by = 'migration:0011', updated_at = now()
   WHERE a.archived_at IS NULL AND a.id IN (SELECT id FROM retired_areas)
     AND NOT EXISTS (
       SELECT 1 FROM soiling_area_map m
        WHERE m.soiling_area_id = a.id AND m.sub_area_id <> '400' AND m.archived_at IS NULL
     )
  RETURNING a.id
)
UPDATE settings
   SET value = (value::bigint + 1)::text
 WHERE key = 'master_version'
   AND (EXISTS (SELECT 1 FROM inserted_areas)
     OR EXISTS (SELECT 1 FROM inserted_mappings)
     OR EXISTS (SELECT 1 FROM renamed_areas)
     OR EXISTS (SELECT 1 FROM archived_mappings)
     OR EXISTS (SELECT 1 FROM archived_areas));
