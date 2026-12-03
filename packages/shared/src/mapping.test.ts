import { describe, expect, it } from 'vitest';
import {
  bundledMapping,
  createMappingIndex,
  defaultMapping,
  fromMappingJson,
  type RawMapping,
} from './mapping';

const ids = (items: readonly { id: string }[]) => items.map((i) => i.id);
const range = (prefix: string, from: number, to: number, width: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => prefix + String(from + i).padStart(width, '0'));

describe('defaultMapping (reference/mapping/mapping.json)', () => {
  const m = defaultMapping();

  it('has the 12 areas A01–A12 in display order', () => {
    expect(ids(m.areas)).toEqual(range('A', 1, 12, 2));
    expect(m.areas.map((a) => a.order)).toEqual(range('', 1, 12, 1).map(Number));
  });

  it('has the 98 defects D001–D098', () => {
    expect(ids(m.defects)).toEqual(range('D', 1, 98, 3));
  });

  it('keeps D049 and D071 apart although they share a name (ADR-009)', () => {
    const d049 = m.defect('D049');
    const d071 = m.defect('D071');
    expect(d049?.name).toBe('POOR TOUCH UP/PAINTING, MARKING LINE');
    expect(d071?.name).toBe(d049?.name);
    expect(d049?.familyId).toBe('F05');
    expect(d071?.familyId).toBe('F11');
    expect(d049?.classification).toBe('MINOR');
    expect(d071?.classification).toBe('MINOR');
  });

  it('offers the same families and defects in Medial Quarter as in Lateral Quarter (AC-07.1)', () => {
    const offer = (subAreaId: string) =>
      m.familiesOf(subAreaId).map((f) => [f.id, ids(m.defectsOf(subAreaId, f.id))]);
    expect(offer('SA03L').length).toBeGreaterThan(0);
    expect(offer('SA03M')).toEqual(offer('SA03L'));
  });

  it('has 437 map entries that reference known families and defects, covering every defect', () => {
    expect(m.map).toHaveLength(437);
    for (const e of m.map) {
      expect(m.family(e.familyId)).toBeDefined();
      expect(m.defect(e.defectId)).toBeDefined();
    }
    expect(new Set(m.map.map((e) => e.defectId)).size).toBe(98);
  });

  it('maps classification codes to MINOR / MAJOR / CRITICAL', () => {
    expect(m.defect('D049')?.classification).toBe('MINOR');
    expect(m.defect('D035')?.classification).toBe('MAJOR');
    expect(m.defect('D005')?.classification).toBe('CRITICAL');
    const count = (c: string) => m.defects.filter((d) => d.classification === c).length;
    expect([count('MINOR'), count('MAJOR'), count('CRITICAL')]).toEqual([44, 44, 10]);
  });

  it('does not offer a sub-area without mapped defects (SA10T Midsole Top Line)', () => {
    expect(ids(m.subAreasOf('A10'))).toEqual(['SA10M']);
    expect(m.subArea('SA10T')).toBeUndefined();
  });

  it('lists sub-areas, families and defects in mapping order', () => {
    expect(ids(m.subAreasOf('A03'))).toEqual(['SA03L', 'SA03M']);
    expect(m.subArea('SA03L')?.order).toBe(3);
    expect(m.subArea('SA11O')?.order).toBe(26);
    expect(ids(m.familiesOf('SA01')).slice(0, 3)).toEqual(['F03', 'F01', 'F06']);
    expect(ids(m.defectsOf('SA11T', 'F03')).at(-1)).toBe('D072');
  });

  it('returns undefined or an empty list for unknown ids', () => {
    expect(m.area('A13')).toBeUndefined();
    expect(m.subArea('SA99')).toBeUndefined();
    expect(m.family('F99')).toBeUndefined();
    expect(m.defect('D099')).toBeUndefined();
    expect(m.subAreasOf('A13')).toEqual([]);
    expect(m.familiesOf('SA99')).toEqual([]);
    expect(m.defectsOf('SA03L', 'F99')).toEqual([]);
  });

  it('is built once', () => {
    expect(defaultMapping()).toBe(m);
  });
});

describe('fromMappingJson and createMappingIndex', () => {
  const raw = (): RawMapping => ({
    areas: [
      {
        id: 'A01',
        name: 'Toe Box',
        subs: [{ id: 'SA01', name: 'Toe Box', fams: [['F01', ['D001']]] }],
      },
    ],
    families: { F01: 'Material' },
    defects: { D001: { n: 'DEFECT ONE', c: 2, f: 'F01' } },
  });

  it('builds an index from a valid mapping', () => {
    const m = createMappingIndex(fromMappingJson(raw()));
    expect(ids(m.defectsOf('SA01', 'F01'))).toEqual(['D001']);
  });

  it('rejects an unknown classification code', () => {
    const r = raw();
    r.defects.D001 = { n: 'DEFECT ONE', c: 4, f: 'F01' };
    expect(() => fromMappingJson(r)).toThrow(/unknown classification code 4/);
  });

  it('rejects a map entry with an unknown defect', () => {
    const r = raw();
    r.areas[0]!.subs[0]!.fams = [['F01', ['D001', 'D002']]];
    expect(() => createMappingIndex(fromMappingJson(r))).toThrow(/unknown defect/);
  });

  it('rejects a map entry with an unknown family', () => {
    const r = raw();
    r.areas[0]!.subs[0]!.fams = [['F02', ['D001']]];
    expect(() => createMappingIndex(fromMappingJson(r))).toThrow(/unknown family/);
  });
});

describe('soiling areas of a sub-area and CTQ (ADR-027)', () => {
  const data = {
    areas: [
      {
        id: '300',
        name: 'UPPER',
        order: 1,
        subAreas: [{ id: '340', name: 'UPPER APPEARANCE', order: 1 }],
      },
    ],
    families: [
      { id: '51.4', name: 'Soiling' },
      { id: '51.5', name: 'Over Cementing / Priming / Buffing' },
    ],
    defects: [
      { id: '340.01', name: 'CONTAMINATION', classification: 'MINOR' as const, familyId: '51.4' },
      { id: '340.03', name: 'OVER CEMENTING', classification: 'MINOR' as const, familyId: '51.5' },
    ],
    map: [
      { areaId: '300', subAreaId: '340', familyId: '51.4', defectId: '340.01' },
      { areaId: '300', subAreaId: '340', familyId: '51.5', defectId: '340.03' },
    ],
    soilingAreas: [
      { id: 'S05', name: 'TOE CAP', order: 5 },
      { id: 'S06', name: 'VAMP', order: 6 },
      { id: 'S10', name: 'COLLAR OUT', order: 10 },
    ],
    soilingMap: [
      { subAreaId: '340', familyId: '51.4', soilingAreaId: 'S06', order: 2 },
      { subAreaId: '340', familyId: '51.4', soilingAreaId: 'S05', order: 1 },
      { subAreaId: '340', familyId: '51.4', soilingAreaId: 'S10', order: 3 },
      { subAreaId: '340', familyId: '51.5', soilingAreaId: 'S05', order: 1 },
      // A soiling area the document does not list is left out, not an error.
      { subAreaId: '340', familyId: '51.5', soilingAreaId: 'S99', order: 2 },
    ],
  };

  it('lists them in order, per CTQ; none for another CTQ or without a soiling list', () => {
    const index = createMappingIndex(data);
    expect(index.soilingAreasOf('340', '51.4').map((a) => a.name)).toEqual([
      'TOE CAP',
      'VAMP',
      'COLLAR OUT',
    ]);
    expect(index.soilingAreasOf('340', '51.5').map((a) => a.id)).toEqual(['S05']);
    expect(index.soilingAreasOf('320', '51.6')).toEqual([]);
    expect(index.soilingArea('S10')?.name).toBe('COLLAR OUT');
    expect(index.soilingArea('S99')).toBeUndefined();
  });

  it('the bundled mapping has none', () => {
    const bundled = defaultMapping();
    expect(bundled.soilingAreasOf('SA01', 'F01')).toEqual([]);
    expect(bundled.soilingArea('S05')).toBeUndefined();
  });
});

describe('bundledMapping (reference/mapping/catalogue.json, doc 03 §4.7)', () => {
  const m = bundledMapping();

  it('offers the adidas catalogue: 10 areas, 34 CTQ, 109 defects, one map row each', () => {
    expect(ids(m.areas)).toEqual([
      '100',
      '200',
      '300',
      '400',
      '500',
      '600',
      '1100',
      '1200',
      '1300',
      '1400',
    ]);
    expect(m.families).toHaveLength(34);
    expect(m.defects).toHaveLength(109);
    expect(m.map).toHaveLength(109);
    expect(ids(m.subAreasOf('300'))).toEqual(['310', '320', '330', '340', '350', '360']);
  });

  it('names the defect that blanked the tablets: 340.03 with its description, CTQ 51.5 and category', () => {
    expect(m.defect('340.03')).toEqual({
      id: '340.03',
      name: 'UPPER APPEARANCE : OVER CEMENTING OR PRIMING',
      description: '<4mm length, <2mm width',
      classification: 'MINOR',
      familyId: '51.5',
    });
    expect(m.family('51.5')?.name).toBe('Over Cementing / Priming / Buffing');
    expect(m.defectsOf('340', '51.5').map((d) => d.id)).toContain('340.03');
  });

  it('keeps a defect without category (Other Defects) and defects that share a name apart', () => {
    expect(m.defect('1400')?.classification).toBeNull();
    expect(m.defect('200.01')?.name).toBe(m.defect('200.02')?.name);
    expect(m.defect('200.01')?.description).not.toBe(m.defect('200.02')?.description);
  });

  it('offers soiling areas per sub-area and CTQ (ADR-027), and still names the retired ones', () => {
    expect(m.soilingAreasOf('340', '51.4').map((a) => a.name)).toContain('TOE CAP');
    expect(m.soilingAreasOf('340', '51.5').map((a) => a.name)).not.toContain('LACE');
    expect(m.soilingAreasOf('400', '51.4').map((a) => a.id)).not.toContain('S16');
    expect(m.soilingArea('S16')?.name).toBe('IP');
    expect(m.soilingArea('S05')?.name).toBe('TOE CAP');
  });

  it('falls back to the archived D001-D098 catalogue for a lookup, without offering it', () => {
    const old = defaultMapping();
    expect(m.defect('D035')).toEqual(old.defect('D035'));
    expect(m.area('A03')).toEqual(old.area('A03'));
    expect(m.subArea('SA03M')).toEqual(old.subArea('SA03M'));
    expect(m.family('F03')).toEqual(old.family('F03'));
    expect(m.areas.some((a) => a.id === 'A03')).toBe(false);
    expect(m.defects.some((d) => d.id === 'D035')).toBe(false);
    expect(m.defect('999.99')).toBeUndefined();
  });

  it('is built once', () => {
    expect(bundledMapping()).toBe(m);
  });
});
