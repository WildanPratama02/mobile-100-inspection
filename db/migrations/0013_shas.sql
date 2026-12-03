-- ADR-028 (doc 02 v2.7 §3.8): the SHAS of a PO. One document per customer Service Identifier, its PDF in the photo
-- store once uploaded, and the mapping PO -> Service Identifier. Not master data for the tablet (no master_version,
-- no active or archive columns) and never referenced by a submission; no existing table changes.

CREATE TABLE shas_documents (
  service_identifier text        PRIMARY KEY CHECK (service_identifier ~ '^[A-Za-z0-9._-]{1,40}$'),
  file_name          text        NOT NULL
    CHECK (file_name = btrim(file_name) AND file_name <> '' AND lower(file_name) LIKE '%.pdf'),
  -- The PDF, set together by an upload (doc 02 §5.2); all NULL until the first one.
  store_key          text,
  size_bytes         integer     CHECK (size_bytes BETWEEN 1 AND 20971520),
  sha256             bytea       CHECK (octet_length(sha256) = 32),
  uploaded_at        timestamptz,
  uploaded_by        text        CHECK (uploaded_by <> ''),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shas_documents_pdf_check CHECK (
    (store_key IS NULL AND size_bytes IS NULL AND sha256 IS NULL AND uploaded_at IS NULL AND uploaded_by IS NULL)
    OR (store_key IS NOT NULL AND size_bytes IS NOT NULL AND sha256 IS NOT NULL AND uploaded_at IS NOT NULL
        AND uploaded_by IS NOT NULL)
  ),
  -- Content-addressed key (doc 02 §7): a new version of the PDF always gets a new key.
  CONSTRAINT shas_documents_store_key_check
    CHECK (store_key = 'shas/' || service_identifier || '/' || encode(sha256, 'hex') || '.pdf')
);

-- The PO is kept exactly as in the list (AC-03.5) and is deliberately no foreign key to pos (ADR-028 decision 1).
CREATE TABLE po_shas_map (
  po                 text        PRIMARY KEY CHECK (po = btrim(po) AND po <> ''),
  service_identifier text        NOT NULL REFERENCES shas_documents (service_identifier) ON DELETE RESTRICT,
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX po_shas_map_service_identifier_idx ON po_shas_map (service_identifier);

-- Replaced as a whole by each import and deleted when unused, so DELETE is granted. Nothing for m100_report, which
-- reads the reporting views only (doc 03 §6).
GRANT SELECT, INSERT, UPDATE, DELETE ON shas_documents, po_shas_map TO m100_app;
