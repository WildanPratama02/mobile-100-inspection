import { bundledMapping, defaultMapping } from '@m100/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixtureMasterData } from '../data/fixtures/fixtureSources';
import { mappingOf } from './mapping';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('mappingOf (AC-13.1, doc 03 §4.1)', () => {
  it('is the bundled mapping until master data is cached', () => {
    expect(mappingOf(null)).toBe(bundledMapping());
  });

  it('offers what the document lists', () => {
    const doc = fixtureMasterData();
    // Defect D001 deactivated: the API leaves it and its map rows out.
    doc.defects = doc.defects.filter((d) => d.id !== 'D001');
    doc.map = doc.map.filter((m) => m.defectId !== 'D001');
    const mapping = mappingOf(doc);
    expect(mapping.defects.some((d) => d.id === 'D001')).toBe(false);
    const where = defaultMapping().map.find((m) => m.defectId === 'D001')!;
    expect(mapping.defectsOf(where.subAreaId, where.familyId).map((d) => d.id)).not.toContain(
      'D001',
    );
  });

  it('still names a defect tapped before it was deactivated (doc 04 §4.2 rule 4)', () => {
    const doc = fixtureMasterData();
    doc.defects = doc.defects.filter((d) => d.id !== 'D001');
    doc.map = doc.map.filter((m) => m.defectId !== 'D001');
    expect(mappingOf(doc).defect('D001')).toEqual(defaultMapping().defect('D001'));
  });

  it('falls back to the bundled mapping when the document does not hold together', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const doc = fixtureMasterData();
    doc.defects = [];
    expect(mappingOf(doc)).toBe(bundledMapping());
  });
});

describe('mappingOf with a catalogue the cached document no longer lists (the blank tablets of 2 Dec 2026)', () => {
  it('names a finding of an adidas defect the document dropped, such as 340.03', () => {
    const doc = fixtureMasterData();
    const mapping = mappingOf(doc);
    expect(doc.defects.some((d) => d.id === '340.03')).toBe(false);
    expect(mapping.defect('340.03')).toMatchObject({
      name: 'UPPER APPEARANCE : OVER CEMENTING OR PRIMING',
      classification: 'MINOR',
    });
    expect(mapping.family('51.5')?.name).toBe('Over Cementing / Priming / Buffing');
    expect(mapping.area('300')?.name).toBe('UPPER');
    expect(mapping.subArea('340')?.name).toBe('UPPER APPEARANCE');
    expect(mapping.soilingArea('S05')?.name).toBe('TOE CAP');
  });

  it('what it offers still comes from the document, not from the bundle', () => {
    const doc = fixtureMasterData();
    const mapping = mappingOf(doc);
    expect(mapping.defects.map((d) => d.id)).toEqual(doc.defects.map((d) => d.id));
    expect(mapping.defects.some((d) => d.id === '340.03')).toBe(false);
  });
});
