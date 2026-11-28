/**
 * The `submission` part of `POST /submissions` (doc 04 §4.1, `SubmissionRequest` in `04-openapi.yaml`). The
 * tablet sends what happened, not totals: an unknown field, `totals` included, is refused (doc 03 §6).
 */
import type { SubmissionCounts } from '@m100/shared';
import { z } from 'zod';

/** Findings per submission (doc 04 §7). */
export const MAX_FINDINGS = 2000;

/** ISO 8601 with an offset; fractional seconds are accepted (doc 03 §4.6). */
const moment = z.iso.datetime({ offset: true });
/** A defect id: an FTW code (`320.04`, `1400`) or D001–D098 of the archived catalogue (ADR-026). */
const defectId = z
  .string()
  .regex(/^(D\d{3}|\d{3,4}(\.\d{2})?)$/)
  .transform((id) => id);
/** An area id: an area code (`100` … `1400`) or A01–A12 of the archived catalogue (ADR-026). */
const areaId = z
  .string()
  .regex(/^(A\d{2}|\d{3,4})$/)
  .transform((id) => id);
const count = z.int().min(0);
/** A soiling area id (ADR-027, `S01` …); optional, the API accepts a finding without it (doc 04 §4.1). */
export const soilingAreaId = z
  .string()
  .regex(/^S[0-9]{2,3}$/)
  .transform((id) => id);

const finding = z.strictObject({
  inspectionType: z.enum(['REWORK', 'B-GRADE']),
  areaId,
  subAreaId: z.string().min(1),
  // Optional in the contract; the API takes the family from the map row.
  familyId: z.string().min(1).optional(),
  defectId,
  qty: z.int().min(1),
  firstRecordedAt: moment,
  soilingAreaId: soilingAreaId.optional(),
});

export const submissionSchema = z.strictObject({
  submissionUuid: z.uuidv4(),
  sealedAt: moment,
  appVersion: z.string().min(1),
  user: z.strictObject({
    username: z.string().min(1),
    level: z.enum(['PSI lv.1', 'PSI lv.2']),
  }),
  factory: z.string().min(1),
  cell: z.string().min(1),
  po: z.string().min(1),
  partial: z
    .strictObject({ number: z.int().min(1).max(99), qty: z.int().min(1) })
    .nullable()
    .default(null),
  counts: z
    .strictObject({
      rework: count,
      bGrade: count,
      noDefect: count.optional(),
      // BR-11 (ADR-022): absent in payloads sealed before it; the limit against `rework` is in submission-checks.
      reworkApproved: z
        .int('REWORK AND APPROVED harus bilangan bulat 0 atau lebih.')
        .min(0, 'REWORK AND APPROVED harus bilangan bulat 0 atau lebih.')
        .optional(),
      qtyInspection: z
        .int('Qty Inspection minimal 1.')
        .min(1, 'Qty Inspection minimal 1.')
        .optional(),
    })
    .superRefine((counts, ctx) => {
      if ((counts.qtyInspection === undefined) === (counts.noDefect === undefined)) {
        ctx.addIssue({
          code: 'custom',
          path: ['qtyInspection'],
          message: 'Qty Inspection wajib diisi.',
        });
      }
    })
    .transform((counts): SubmissionCounts => {
      const base = {
        rework: counts.rework,
        bGrade: counts.bGrade,
        ...(counts.reworkApproved === undefined ? {} : { reworkApproved: counts.reworkApproved }),
      };
      return counts.noDefect === undefined
        ? { ...base, qtyInspection: counts.qtyInspection! }
        : { ...base, noDefect: counts.noDefect };
    }),
  // ADR-022: new PSI lv.2 payloads send ALL; absent selects the Top 5 rule (`storedPhotoRule`).
  photoRule: z.literal('ALL', 'photoRule hanya boleh ALL.').optional(),
  findings: z.array(finding).max(MAX_FINDINGS),
  photos: z
    .array(
      z.strictObject({
        defectId,
        part: z.string().min(1),
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
      }),
    )
    .max(MAX_FINDINGS)
    .default([]),
});

export type ParsedSubmission = z.output<typeof submissionSchema>;
export type ParsedFinding = ParsedSubmission['findings'][number];
