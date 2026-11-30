import { createMappingIndex, type MappingData } from '@m100/shared';

/** Small catalogue covering the branching and single-option cases of ADR-026. */
export const catalogueData: MappingData = {
  areas: [
    {
      id: '100',
      name: 'PACKING AND LABELING',
      order: 1,
      subAreas: [{ id: '100', name: 'PACKING AND LABELING', order: 1 }],
    },
    {
      id: '300',
      name: 'UPPER',
      order: 3,
      subAreas: [
        { id: '320', name: 'UPPER STITCHING', order: 1 },
        { id: '360', name: 'OTHER DEFECTS', order: 2 },
      ],
    },
    {
      id: '1400',
      name: 'OTHER DEFECTS',
      order: 10,
      subAreas: [{ id: '1400', name: 'OTHER DEFECTS', order: 1 }],
    },
  ],
  families: [
    { id: '52.1', name: 'Outer carton' },
    { id: '52.2', name: 'Inner box / Polybag' },
    { id: '51.6', name: 'Stitch / Seam appearance' },
    { id: '51.14', name: 'Others' },
  ],
  defects: [
    {
      id: '100.01',
      name: 'OUTER CARTON',
      description: 'threshold',
      classification: 'MINOR',
      familyId: '52.1',
    },
    {
      id: '100.02',
      name: 'INNER BOX',
      description: '<2 dots, <2mm',
      classification: 'MINOR',
      familyId: '52.2',
    },
    {
      id: '100.03',
      name: 'INNER BOX',
      description: '>2 dots',
      classification: 'MAJOR',
      familyId: '52.2',
    },
    {
      id: '320.01',
      name: 'WRONG STITCH LENGTH',
      description: 'not 9-10 stitches/inch',
      classification: 'MINOR',
      familyId: '51.6',
    },
    {
      id: '320.02',
      name: 'WRONG ZIG-ZAG STITCH LENGTH',
      description: 'not 8 stitches/inch',
      classification: 'MINOR',
      familyId: '51.6',
    },
    { id: '320.03', name: 'OTHER STITCH', classification: 'MAJOR', familyId: '51.14' },
    { id: '360', name: 'OTHER DEFECTS', classification: null, familyId: '51.14' },
    { id: '1400', name: 'OTHER DEFECTS', classification: null, familyId: '51.14' },
  ],
  map: [
    ...['100.01', '100.02', '100.03'].map((id, i) => ({
      areaId: '100',
      subAreaId: '100',
      familyId: i === 0 ? '52.1' : '52.2',
      defectId: id,
    })),
    ...['320.01', '320.02', '320.03'].map((id, i) => ({
      areaId: '300',
      subAreaId: '320',
      familyId: i === 2 ? '51.14' : '51.6',
      defectId: id,
    })),
    { areaId: '300', subAreaId: '360', familyId: '51.14', defectId: '360' },
    { areaId: '1400', subAreaId: '1400', familyId: '51.14', defectId: '1400' },
  ],
};
export const catalogue = createMappingIndex(catalogueData);

/** ADR-027: the catalogue plus UPPER APPEARANCE with contamination and over cement and their soiling areas. */
export const soilingCatalogueData: MappingData = {
  ...catalogueData,
  areas: catalogueData.areas.map((a) =>
    a.id === '300'
      ? { ...a, subAreas: [...a.subAreas, { id: '340', name: 'UPPER APPEARANCE', order: 3 }] }
      : a,
  ),
  families: [
    ...catalogueData.families,
    { id: '51.4', name: 'Soiling' },
    { id: '51.5', name: 'Over Cementing / Priming / Buffing' },
  ],
  defects: [
    ...catalogueData.defects,
    {
      id: '340.01',
      name: 'UPPER APPEARANCE : CONTAMINATION (Stains, printing mark)',
      description: '<2 dots, <2mm',
      classification: 'MINOR',
      familyId: '51.4',
    },
    {
      id: '340.03',
      name: 'UPPER APPEARANCE : OVER CEMENTING OR PRIMING',
      description: '<4mm length, <2mm width',
      classification: 'MINOR',
      familyId: '51.5',
    },
  ],
  map: [
    ...catalogueData.map,
    { areaId: '300', subAreaId: '340', familyId: '51.4', defectId: '340.01' },
    { areaId: '300', subAreaId: '340', familyId: '51.5', defectId: '340.03' },
  ],
  soilingAreas: [
    { id: 'S05', name: 'TOE CAP', order: 5 },
    { id: 'S06', name: 'VAMP', order: 6 },
    { id: 'S10', name: 'COLLAR OUT', order: 10 },
  ],
  soilingMap: [
    { subAreaId: '340', familyId: '51.4', soilingAreaId: 'S05', order: 1 },
    { subAreaId: '340', familyId: '51.4', soilingAreaId: 'S06', order: 2 },
    { subAreaId: '340', familyId: '51.4', soilingAreaId: 'S10', order: 3 },
    { subAreaId: '340', familyId: '51.5', soilingAreaId: 'S05', order: 1 },
    { subAreaId: '340', familyId: '51.5', soilingAreaId: 'S06', order: 2 },
  ],
};
export const soilingCatalogue = createMappingIndex(soilingCatalogueData);
