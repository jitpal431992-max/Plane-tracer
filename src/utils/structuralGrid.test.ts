import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addGridLine,
  applyGridAlignmentToFloor,
  buildAdjacentFloorGhostLayers,
  computeGridAlignmentTransform,
  computeRoomGridAddress,
  enrichRoomScheduleWithCrossFloorLinks,
  flipGridAxisOrder,
  generateGridFromOuterWalls,
  generateStructuralGrid,
  indexToGridLetter,
  moveGridLine,
  removeGridLine,
  resolveReferenceFloor,
  setGridBaySpacing,
  setGridUniformSpacing,
  syncAllFloorsToReference,
  syncFloorToReference,
  transformPointByAlignment,
} from './structuralGrid';
import { buildDrawingSvg, getExportSheetDimensions } from './exportDrawing';
import { buildRoomScheduleRows, detectClosedRooms } from './geometry';
import type {
  CalibrationState,
  FloorPlanLevel,
  LayerSettings,
  WallSegment,
} from '../types/floorplan';

function makeWall(
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  kind: 'outer' | 'inner' = 'outer'
): WallSegment {
  return {
    id,
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    kind,
    thicknessMeters: kind === 'outer' ? 0.23 : 0.12,
    showDimension: true,
  };
}

const DEFAULT_CALIBRATION: CalibrationState = {
  isCalibrated: true,
  pxPerMeter: 50,
  unit: 'm',
  locked: false,
};

const DEFAULT_LAYERS: LayerSettings = {
  showUnderlay: true,
  underlayOpacity: 0.35,
  showGrid: true,
  showOuterWalls: true,
  showInnerWalls: true,
  showOpenings: true,
  showDimensions: true,
  showRoomLabels: true,
  showManualLabels: true,
  showWallThickness: true,
  showHvacOverlay: true,
  showStructuralGrid: true,
  snapToStructuralGrid: true,
  snapEnabled: true,
  snapToGrid: true,
  snapToEndpoints: true,
  autoWeldCorners: true,
  orthoLock: true,
};

test('indexToGridLetter handles A..Z and AA..AB rollover', () => {
  assert.equal(indexToGridLetter(0), 'A');
  assert.equal(indexToGridLetter(1), 'B');
  assert.equal(indexToGridLetter(25), 'Z');
  assert.equal(indexToGridLetter(26), 'AA');
  assert.equal(indexToGridLetter(27), 'AB');
});

test('generateStructuralGrid frames wall bounds and labels numbers on top, letters on side', () => {
  const walls: WallSegment[] = [
    makeWall('w1', 100, 100, 700, 100, 'outer'),
    makeWall('w2', 700, 100, 700, 400, 'outer'),
    makeWall('w3', 700, 400, 100, 400, 'outer'),
    makeWall('w4', 100, 400, 100, 100, 'outer'),
  ];
  let seq = 0;
  const grid = generateStructuralGrid(
    walls,
    { width: 800, height: 500 },
    50,
    3,
    (p) => `${p}-${++seq}`
  );
  assert.equal(grid.enabled, true);
  assert.ok(grid.verticalLines.length >= 2);
  assert.ok(grid.horizontalLines.length >= 2);
  assert.deepEqual(
    grid.verticalLines.map((l) => l.label),
    grid.verticalLines.map((_, idx) => String(idx + 1))
  );
  assert.deepEqual(
    grid.horizontalLines.map((l) => l.label),
    grid.horizontalLines.map((_, idx) => indexToGridLetter(idx))
  );
  assert.equal(grid.verticalLines[0].positionPx, 100);
  assert.equal(grid.horizontalLines[0].positionPx, 100);
  assert.equal(grid.verticalLines[grid.verticalLines.length - 1].positionPx, 700);
  assert.equal(grid.horizontalLines[grid.horizontalLines.length - 1].positionPx, 400);

  // Small trailing remainder (e.g. 3.20m room at 3.00m spacing) snaps last row instead of adding a sliver row C
  const tightGrid = generateStructuralGrid(
    [makeWall('wt1', 100, 90, 700, 90), makeWall('wt2', 100, 410, 700, 410)],
    { width: 800, height: 500 },
    100,
    3,
    (p) => `${p}-${++seq}`
  );
  assert.deepEqual(
    tightGrid.horizontalLines.map((l) => ({ label: l.label, y: l.positionPx })),
    [
      { label: 'A', y: 90 },
      { label: 'B', y: 410 },
    ]
  );
});

test('generateStructuralGrid falls back to sheet bounds when no walls exist', () => {
  const grid = generateStructuralGrid([], { width: 800, height: 500 }, 50, 4);
  assert.equal(grid.enabled, true);
  assert.ok(grid.verticalLines.length >= 2);
  assert.ok(grid.horizontalLines.length >= 2);
  assert.equal(grid.verticalLines[0].label, '1');
  assert.equal(grid.horizontalLines[0].label, 'A');
});

test('generateGridFromOuterWalls clusters distinct axis-aligned wall centerlines', () => {
  const walls: WallSegment[] = [
    makeWall('w1', 100, 100, 700, 100, 'outer'),
    makeWall('w2', 700, 100, 700, 400, 'outer'),
    makeWall('w3', 700, 400, 100, 400, 'outer'),
    makeWall('w4', 100, 400, 100, 100, 'outer'),
    makeWall('wi', 380, 100, 380, 400, 'inner'),
  ];
  const grid = generateGridFromOuterWalls(walls, { width: 800, height: 500 }, 50);
  assert.deepEqual(
    grid.verticalLines.map((l) => l.positionPx),
    [100, 380, 700]
  );
  assert.deepEqual(
    grid.verticalLines.map((l) => l.label),
    ['1', '2', '3']
  );
  assert.deepEqual(
    grid.horizontalLines.map((l) => l.positionPx),
    [100, 400]
  );
  assert.deepEqual(
    grid.horizontalLines.map((l) => l.label),
    ['A', 'B']
  );
});

test('add, move, remove, bay spacing, and uniform spacing update lines deterministically', () => {
  let seq = 0;
  let grid = generateStructuralGrid(
    [makeWall('w1', 100, 100, 500, 100)],
    { width: 800, height: 500 },
    50,
    4,
    (p) => `${p}-${++seq}`
  );
  const initialCols = grid.verticalLines.length;
  grid = addGridLine(grid, 'vertical', 50, { width: 800, height: 500 }, (p) => `${p}-${++seq}`);
  assert.equal(grid.verticalLines.length, initialCols + 1);
  assert.equal(grid.verticalLines[grid.verticalLines.length - 1].label, String(initialCols + 1));

  // Move middle line and remove it with reindexing
  const secondId = grid.verticalLines[1].id;
  grid = moveGridLine(grid, 'vertical', secondId, 260, { width: 800, height: 500 });
  assert.equal(grid.verticalLines[1].positionPx, 260);

  grid = removeGridLine(grid, 'vertical', secondId, true);
  assert.equal(grid.verticalLines.length, initialCols);
  assert.deepEqual(
    grid.verticalLines.map((l) => l.label),
    grid.verticalLines.map((_, idx) => String(idx + 1))
  );

  // Set bay 0 spacing to 3m (150px at 50 px/m)
  grid = setGridBaySpacing(grid, 'vertical', 0, 3, 50, { width: 800, height: 500 });
  assert.equal(grid.verticalLines[1].positionPx - grid.verticalLines[0].positionPx, 150);

  // Uniform spacing 2m (100px at 50 px/m)
  grid = setGridUniformSpacing(grid, 'vertical', 2, 50, { width: 800, height: 500 });
  assert.equal(grid.verticalLines[1].positionPx - grid.verticalLines[0].positionPx, 100);
});

test('computeGridAlignmentTransform supports none, uniform, and independent scaling', () => {
  const refGrid = {
    enabled: true,
    defaultSpacingMeters: 3,
    verticalLines: [
      { id: 'rc1', label: '1', positionPx: 100 },
      { id: 'rc2', label: '2', positionPx: 400 },
    ],
    horizontalLines: [
      { id: 'rr1', label: 'A', positionPx: 100 },
      { id: 'rr2', label: 'B', positionPx: 300 },
    ],
  };
  const srcGrid = {
    enabled: true,
    defaultSpacingMeters: 3,
    verticalLines: [
      { id: 'sc1', label: '1', positionPx: 150 },
      { id: 'sc2', label: '2', positionPx: 300 },
    ],
    horizontalLines: [
      { id: 'sr1', label: 'A', positionPx: 120 },
      { id: 'sr2', label: 'B', positionPx: 320 },
    ],
  };

  // Shift only
  const shiftOnly = computeGridAlignmentTransform({
    sourceGrid: srcGrid,
    referenceGrid: refGrid,
    anchorColSourceId: 'sc1',
    anchorColRefId: 'rc1',
    anchorRowSourceId: 'sr1',
    anchorRowRefId: 'rr1',
    spanColSourceId: 'sc2',
    spanColRefId: 'rc2',
    spanRowSourceId: 'sr2',
    spanRowRefId: 'rr2',
    scaleMode: 'none',
  });
  assert.equal(shiftOnly.valid, true);
  assert.equal(shiftOnly.offsetX, -50);
  assert.equal(shiftOnly.offsetY, -20);
  assert.equal(shiftOnly.scaleX, 1);
  assert.equal(shiftOnly.scaleY, 1);

  // Uniform scale: rawScaleX = 300/150 = 2, rawScaleY = 200/200 = 1 -> avg = 1.5
  const uniform = computeGridAlignmentTransform({
    sourceGrid: srcGrid,
    referenceGrid: refGrid,
    anchorColSourceId: 'sc1',
    anchorColRefId: 'rc1',
    anchorRowSourceId: 'sr1',
    anchorRowRefId: 'rr1',
    spanColSourceId: 'sc2',
    spanColRefId: 'rc2',
    spanRowSourceId: 'sr2',
    spanRowRefId: 'rr2',
    scaleMode: 'uniform',
  });
  assert.equal(uniform.valid, true);
  assert.equal(uniform.scaleX, 1.5);
  assert.equal(uniform.scaleY, 1.5);

  // Independent stretch: scaleX = 2, scaleY = 1
  const stretched = computeGridAlignmentTransform({
    sourceGrid: srcGrid,
    referenceGrid: refGrid,
    anchorColSourceId: 'sc1',
    anchorColRefId: 'rc1',
    anchorRowSourceId: 'sr1',
    anchorRowRefId: 'rr1',
    spanColSourceId: 'sc2',
    spanColRefId: 'rc2',
    spanRowSourceId: 'sr2',
    spanRowRefId: 'rr2',
    scaleMode: 'independent',
  });
  assert.equal(stretched.valid, true);
  assert.equal(stretched.scaleX, 2);
  assert.equal(stretched.scaleY, 1);
  assert.deepEqual(transformPointByAlignment({ x: 300, y: 320 }, stretched), {
    x: 400,
    y: 300,
  });

  // Invalid missing anchor
  const invalid = computeGridAlignmentTransform({
    sourceGrid: srcGrid,
    referenceGrid: refGrid,
    anchorColSourceId: 'missing',
    anchorColRefId: 'rc1',
    anchorRowSourceId: 'sr1',
    anchorRowRefId: 'rr1',
    scaleMode: 'uniform',
  });
  assert.equal(invalid.valid, false);
});

test('applyGridAlignmentToFloor transforms geometry, grid, and syncs reference calibration without mutating inputs', () => {
  const refGrid = {
    enabled: true,
    defaultSpacingMeters: 3,
    verticalLines: [
      { id: 'rc1', label: '1', positionPx: 100 },
      { id: 'rc2', label: '2', positionPx: 400 },
    ],
    horizontalLines: [
      { id: 'rr1', label: 'A', positionPx: 100 },
      { id: 'rr2', label: 'B', positionPx: 300 },
    ],
  };
  const srcGrid = {
    enabled: true,
    defaultSpacingMeters: 3,
    verticalLines: [
      { id: 'sc1', label: '1', positionPx: 150 },
      { id: 'sc2', label: '2', positionPx: 300 },
    ],
    horizontalLines: [
      { id: 'sr1', label: 'A', positionPx: 120 },
      { id: 'sr2', label: 'B', positionPx: 220 },
    ],
  };
  const transform = computeGridAlignmentTransform({
    sourceGrid: srcGrid,
    referenceGrid: refGrid,
    anchorColSourceId: 'sc1',
    anchorColRefId: 'rc1',
    anchorRowSourceId: 'sr1',
    anchorRowRefId: 'rr1',
    spanColSourceId: 'sc2',
    spanColRefId: 'rc2',
    spanRowSourceId: 'sr2',
    spanRowRefId: 'rr2',
    scaleMode: 'uniform',
  });
  assert.equal(transform.scaleX, 2);

  const wall = makeWall('w1', 150, 120, 300, 220, 'outer');
  const target = {
    walls: [wall],
    openings: [],
    dimensions: [{ id: 'd1', start: { x: 150, y: 120 }, end: { x: 300, y: 120 } }],
    areaMeasurements: [
      {
        id: 'a1',
        points: [
          { x: 150, y: 120 },
          { x: 300, y: 120 },
          { x: 300, y: 220 },
        ],
      },
    ],
    labels: [
      {
        id: 'l1',
        text: 'Room 1',
        position: { x: 225, y: 170 },
        source: 'manual' as const,
        kind: 'room' as const,
      },
    ],
    structuralGrid: srcGrid,
    calibration: { ...DEFAULT_CALIBRATION, pxPerMeter: 25 },
  };

  const refCalibration = { ...DEFAULT_CALIBRATION, pxPerMeter: 50 };
  const aligned = applyGridAlignmentToFloor(target, transform, {
    transformWalls: true,
    transformDimensionsAndAreas: true,
    transformLabels: true,
    syncReferenceCalibration: true,
    referenceCalibration: refCalibration,
    referenceGrid: refGrid,
  });

  // Original wall untouched
  assert.deepEqual(wall.start, { x: 150, y: 120 });
  assert.deepEqual(aligned.walls[0].start, { x: 100, y: 100 });
  assert.deepEqual(aligned.walls[0].end, { x: 400, y: 300 });
  assert.deepEqual(aligned.dimensions[0].end, { x: 400, y: 100 });
  assert.deepEqual(aligned.areaMeasurements[0].points[2], { x: 400, y: 300 });
  assert.deepEqual(aligned.labels[0].position, { x: 250, y: 200 });
  assert.equal(aligned.structuralGrid.verticalLines[0].positionPx, 100);
  assert.equal(aligned.structuralGrid.verticalLines[1].positionPx, 400);
  assert.equal(aligned.calibration.pxPerMeter, 50);
});

test('buildDrawingSvg expands viewBox and renders structural grid only when opted in', () => {
  const walls = [makeWall('w1', 100, 100, 700, 100)];
  const grid = {
    enabled: true,
    defaultSpacingMeters: 3,
    verticalLines: [
      { id: 'c1', label: '1', positionPx: 100 },
      { id: 'c2', label: '2', positionPx: 700 },
    ],
    horizontalLines: [
      { id: 'r1', label: 'A', positionPx: 100 },
      { id: 'r2', label: 'B', positionPx: 400 },
    ],
  };

  const dimsWithout = getExportSheetDimensions(800, 500, grid, false);
  const dimsWith = getExportSheetDimensions(800, 500, grid, true);
  assert.deepEqual(dimsWithout, { width: 800, height: 500, offsetX: 0, offsetY: 0 });
  assert.ok(dimsWith.width > 800 && dimsWith.height > 500);

  const svgWithout = buildDrawingSvg({
    width: 800,
    height: 500,
    walls,
    labels: [],
    calibration: DEFAULT_CALIBRATION,
    layers: DEFAULT_LAYERS,
    includeUnderlay: false,
    structuralGrid: grid,
    includeStructuralGrid: false,
  });
  assert.ok(svgWithout.includes('viewBox="0 0 800 500"'));
  assert.ok(!svgWithout.includes('id="structural-grid"'));

  const svgWith = buildDrawingSvg({
    width: 800,
    height: 500,
    walls,
    labels: [],
    calibration: DEFAULT_CALIBRATION,
    layers: DEFAULT_LAYERS,
    includeUnderlay: false,
    structuralGrid: grid,
    includeStructuralGrid: true,
  });
  assert.ok(svgWith.includes(`viewBox="0 0 ${dimsWith.width} ${dimsWith.height}"`));
  assert.ok(svgWith.includes('id="structural-grid"'));
  assert.ok(svgWith.includes('>1</text>'));
  assert.ok(svgWith.includes('>A</text>'));
});

test('computeRoomGridAddress resolves exact column/row span labels', () => {
  const grid = {
    enabled: true,
    defaultSpacingMeters: 3,
    verticalLines: [
      { id: 'c1', label: '1', positionPx: 100 },
      { id: 'c2', label: '2', positionPx: 400 },
      { id: 'c3', label: '3', positionPx: 700 },
    ],
    horizontalLines: [
      { id: 'r1', label: 'A', positionPx: 100 },
      { id: 'r2', label: 'B', positionPx: 400 },
    ],
  };

  const leftRoom = computeRoomGridAddress(
    [
      { x: 100, y: 100 },
      { x: 400, y: 100 },
      { x: 400, y: 400 },
      { x: 100, y: 400 },
    ],
    grid
  );
  assert.equal(leftRoom.address, '1–2 / A–B');

  const rightRoom = computeRoomGridAddress(
    [
      { x: 400, y: 100 },
      { x: 700, y: 100 },
      { x: 700, y: 400 },
      { x: 400, y: 400 },
    ],
    grid
  );
  assert.equal(rightRoom.address, '2–3 / A–B');

  const empty = computeRoomGridAddress([{ x: 100, y: 100 }], null);
  assert.equal(empty.address, '');
});

test('resolveReferenceFloor, syncFloorToReference, and syncAllFloorsToReference propagate datum without losing target walls', () => {
  const refGrid = {
    enabled: true,
    defaultSpacingMeters: 3,
    verticalLines: [
      { id: 'c1', label: '1', positionPx: 100 },
      { id: 'c2', label: '2', positionPx: 400 },
    ],
    horizontalLines: [
      { id: 'r1', label: 'A', positionPx: 100 },
      { id: 'r2', label: 'B', positionPx: 300 },
    ],
  };

  const ground: FloorPlanLevel = {
    id: 'gf',
    name: 'Ground Floor',
    walls: [makeWall('gw1', 100, 100, 400, 100)],
    openings: [],
    dimensions: [],
    areaMeasurements: [],
    labels: [],
    calibration: { isCalibrated: true, pxPerMeter: 50, unit: 'm', locked: true },
    underlayDataUrl: null,
    underlaySize: { width: 800, height: 500 },
    drawingTextHints: [],
    roomHvacTags: {},
    structuralGrid: refGrid,
    pdfMeta: null,
  };
  const first: FloorPlanLevel = {
    ...ground,
    id: '1f',
    name: '1st Floor',
    walls: [makeWall('fw1', 120, 120, 380, 120)],
    calibration: { isCalibrated: false, pxPerMeter: 100, unit: 'ft', locked: false },
    underlaySize: { width: 1200, height: 820 },
    structuralGrid: { enabled: false, defaultSpacingMeters: 2, verticalLines: [], horizontalLines: [] },
  };
  const second: FloorPlanLevel = {
    ...first,
    id: '2f',
    name: '2nd Floor',
    walls: [makeWall('sw1', 100, 100, 300, 100)],
  };

  assert.equal(resolveReferenceFloor([ground, first, second], 'missing')?.id, 'gf');
  assert.equal(resolveReferenceFloor([ground, first, second], '1f')?.id, '1f');

  const syncedSingle = syncFloorToReference(first, ground);
  assert.equal(syncedSingle.calibration.pxPerMeter, 50);
  assert.equal(syncedSingle.calibration.unit, 'm');
  assert.deepEqual(syncedSingle.underlaySize, { width: 800, height: 500 });
  assert.equal(syncedSingle.structuralGrid?.verticalLines.length, 2);
  assert.equal(syncedSingle.walls[0].id, 'fw1');

  const syncedAll = syncAllFloorsToReference([ground, first, second], 'gf');
  assert.equal(syncedAll[1].calibration.pxPerMeter, 50);
  assert.equal(syncedAll[2].calibration.pxPerMeter, 50);
  assert.deepEqual(syncedAll[2].underlaySize, { width: 800, height: 500 });
  assert.equal(syncedAll[2].structuralGrid?.horizontalLines.length, 2);
  assert.equal(syncedAll[2].walls[0].id, 'sw1');
});

test('enrichRoomScheduleWithCrossFloorLinks links rooms above and below matching grid addresses', () => {
  const grid = {
    enabled: true,
    defaultSpacingMeters: 3,
    verticalLines: [
      { id: 'c1', label: '1', positionPx: 100 },
      { id: 'c2', label: '2', positionPx: 400 },
      { id: 'c3', label: '3', positionPx: 700 },
    ],
    horizontalLines: [
      { id: 'r1', label: 'A', positionPx: 100 },
      { id: 'r2', label: 'B', positionPx: 400 },
    ],
  };
  const sharedWalls = [
    makeWall('w1', 100, 100, 700, 100, 'outer'),
    makeWall('w2', 700, 100, 700, 400, 'outer'),
    makeWall('w3', 700, 400, 100, 400, 'outer'),
    makeWall('w4', 100, 400, 100, 100, 'outer'),
    makeWall('wi', 400, 100, 400, 400, 'inner'),
  ];

  const gf: FloorPlanLevel = {
    id: 'gf',
    name: 'Ground Floor',
    walls: sharedWalls,
    openings: [],
    dimensions: [],
    areaMeasurements: [],
    labels: [
      { id: 'gl1', position: { x: 250, y: 250 }, text: 'Living Room', source: 'manual', kind: 'room' },
      { id: 'gl2', position: { x: 550, y: 250 }, text: 'Kitchen', source: 'manual', kind: 'room' },
    ],
    calibration: DEFAULT_CALIBRATION,
    underlayDataUrl: null,
    underlaySize: { width: 800, height: 500 },
    drawingTextHints: [],
    roomHvacTags: {},
    structuralGrid: grid,
    pdfMeta: null,
  };
  const f1: FloorPlanLevel = {
    ...gf,
    id: '1f',
    name: '1st Floor',
    labels: [
      { id: 'fl1', position: { x: 250, y: 250 }, text: 'Master Bedroom', source: 'manual', kind: 'room' },
      { id: 'fl2', position: { x: 550, y: 250 }, text: 'Study', source: 'manual', kind: 'room' },
    ],
  };
  const f1Rooms = detectClosedRooms(f1.walls, f1.calibration.pxPerMeter);
  f1.roomHvacTags = { [f1Rooms[0].id]: true };

  const gfRooms = detectClosedRooms(gf.walls, gf.calibration.pxPerMeter);
  const gfBaseRows = buildRoomScheduleRows(
    gfRooms,
    gf.labels,
    gf.calibration.unit,
    [],
    [],
    gf.calibration.pxPerMeter,
    gf.walls,
    gf.openings,
    0,
    gf.roomHvacTags
  );
  const gfEnriched = enrichRoomScheduleWithCrossFloorLinks(gfBaseRows, gf, [gf, f1], 'gf');
  const livingRow = gfEnriched.find((r) => r.label === 'Living Room');
  assert.ok(livingRow);
  assert.equal(livingRow.gridAddress, '1–2 / A–B');
  assert.equal(livingRow.aboveRooms?.length, 1);
  assert.equal(livingRow.aboveRooms?.[0].roomLabel, 'Master Bedroom');
  assert.equal(livingRow.aboveRooms?.[0].floorName, '1st Floor');
  assert.equal(livingRow.aboveRooms?.[0].gridAddress, '1–2 / A–B');
  assert.equal(livingRow.belowRooms?.length, 0);

  const f1BaseRows = buildRoomScheduleRows(
    f1Rooms,
    f1.labels,
    f1.calibration.unit,
    [],
    [],
    f1.calibration.pxPerMeter,
    f1.walls,
    f1.openings,
    0,
    f1.roomHvacTags
  );
  const f1Enriched = enrichRoomScheduleWithCrossFloorLinks(f1BaseRows, f1, [gf, f1], 'gf');
  const studyRow = f1Enriched.find((r) => r.label === 'Study');
  assert.ok(studyRow);
  assert.equal(studyRow.gridAddress, '2–3 / A–B');
  assert.equal(studyRow.belowRooms?.length, 1);
  assert.equal(studyRow.belowRooms?.[0].roomLabel, 'Kitchen');
  assert.equal(studyRow.belowRooms?.[0].floorId, 'gf');
  assert.equal(studyRow.aboveRooms?.length, 0);
});

test('buildAdjacentFloorGhostLayers returns only immediate neighbors with room labels, grid addresses, and HVAC tags', () => {
  const grid = {
    enabled: true,
    defaultSpacingMeters: 3,
    verticalLines: [
      { id: 'c1', label: '1', positionPx: 100 },
      { id: 'c2', label: '2', positionPx: 400 },
    ],
    horizontalLines: [
      { id: 'r1', label: 'A', positionPx: 100 },
      { id: 'r2', label: 'B', positionPx: 400 },
    ],
  };
  const boxWalls = [
    makeWall('w1', 100, 100, 400, 100, 'outer'),
    makeWall('w2', 400, 100, 400, 400, 'outer'),
    makeWall('w3', 400, 400, 100, 400, 'outer'),
    makeWall('w4', 100, 400, 100, 100, 'outer'),
  ];
  const baseFloor = (id: string, name: string, roomName: string, hvac?: boolean): FloorPlanLevel => {
    const rooms = detectClosedRooms(boxWalls, DEFAULT_CALIBRATION.pxPerMeter);
    return {
      id,
      name,
      walls: boxWalls,
      openings: [],
      dimensions: [],
      areaMeasurements: [],
      labels: [{ id: `l-${id}`, position: { x: 250, y: 250 }, text: roomName, source: 'manual', kind: 'room' }],
      calibration: DEFAULT_CALIBRATION,
      underlayDataUrl: null,
      underlaySize: { width: 800, height: 500 },
      drawingTextHints: [],
      roomHvacTags: hvac === undefined ? {} : { [rooms[0].id]: hvac },
      structuralGrid: grid,
      pdfMeta: null,
    };
  };

  const gf = baseFloor('gf', 'Ground Floor', 'Lobby', true);
  const f1 = baseFloor('1f', '1st Floor', 'Office', false);
  const f2 = baseFloor('2f', '2nd Floor', 'Studio', undefined);
  const f3 = baseFloor('3f', '3rd Floor', 'Penthouse', true);

  const stack = [gf, f1, f2, f3];
  const both = buildAdjacentFloorGhostLayers(f1, stack, 'gf', 'both');
  assert.equal(both.length, 2);
  assert.equal(both[0].direction, 'below');
  assert.equal(both[0].floorId, 'gf');
  assert.equal(both[0].rooms[0].label, 'Lobby');
  assert.equal(both[0].rooms[0].gridAddress, '1–2 / A–B');
  assert.equal(both[0].rooms[0].hvac, true);
  assert.equal(both[1].direction, 'above');
  assert.equal(both[1].floorId, '2f');
  assert.equal(both[1].rooms[0].label, 'Studio');
  assert.equal(both[1].rooms[0].hvac, undefined);

  const belowOnly = buildAdjacentFloorGhostLayers(f1, stack, 'gf', 'below');
  assert.equal(belowOnly.length, 1);
  assert.equal(belowOnly[0].direction, 'below');

  const aboveOnly = buildAdjacentFloorGhostLayers(f1, stack, 'gf', 'above');
  assert.equal(aboveOnly.length, 1);
  assert.equal(aboveOnly[0].direction, 'above');

  // Bottom floor has no below neighbor
  assert.equal(buildAdjacentFloorGhostLayers(gf, stack, 'gf', 'below').length, 0);
  // Top floor has no above neighbor
  assert.equal(buildAdjacentFloorGhostLayers(f3, stack, 'gf', 'above').length, 0);
});

test('generateStructuralGrid and addGridLine are uncapped past 16 columns and 26 rows (Z -> AA -> AB)', () => {
  let seq = 0;
  const makeId = (p: string) => `${p}-${++seq}`;
  // 4000x3000 sheet at 50 px/m with 2m bays -> ~40 cols, ~30 rows
  let grid = generateStructuralGrid(
    [
      makeWall('w1', 0, 0, 4000, 0, 'outer'),
      makeWall('w2', 4000, 0, 4000, 3000, 'outer'),
      makeWall('w3', 4000, 3000, 0, 3000, 'outer'),
      makeWall('w4', 0, 3000, 0, 0, 'outer'),
    ],
    { width: 4200, height: 3200 },
    50,
    2,
    makeId
  );

  assert.ok(grid.verticalLines.length > 20, `expected >20 cols, got ${grid.verticalLines.length}`);
  assert.ok(grid.horizontalLines.length > 26, `expected >26 rows, got ${grid.horizontalLines.length}`);
  assert.equal(grid.verticalLines[16].label, '17');
  assert.equal(grid.horizontalLines[25].label, 'Z');
  assert.equal(grid.horizontalLines[26].label, 'AA');
  assert.equal(grid.horizontalLines[27].label, 'AB');

  const colsBefore = grid.verticalLines.length;
  const rowsBefore = grid.horizontalLines.length;
  grid = addGridLine(grid, 'vertical', 50, { width: 4200, height: 3200 }, makeId);
  grid = addGridLine(grid, 'horizontal', 50, { width: 4200, height: 3200 }, makeId);
  assert.equal(grid.verticalLines.length, colsBefore + 1);
  assert.equal(grid.horizontalLines.length, rowsBefore + 1);
  assert.equal(grid.verticalLines[grid.verticalLines.length - 1].label, String(colsBefore + 1));
  assert.equal(grid.horizontalLines[grid.horizontalLines.length - 1].label, indexToGridLetter(rowsBefore));
});

test('buildDrawingSvg renders dynamic capsule rect bubbles for multi-character grid labels', () => {
  const grid = {
    enabled: true,
    defaultSpacingMeters: 3,
    verticalLines: [
      { id: 'c1', label: '1', positionPx: 100 },
      { id: 'c17', label: '17', positionPx: 400 },
    ],
    horizontalLines: [
      { id: 'r1', label: 'A', positionPx: 100 },
      { id: 'r27', label: 'AA', positionPx: 300 },
    ],
  };

  const svg = buildDrawingSvg({
    width: 600,
    height: 450,
    walls: [makeWall('w1', 100, 100, 400, 100)],
    labels: [],
    calibration: DEFAULT_CALIBRATION,
    layers: DEFAULT_LAYERS,
    includeUnderlay: false,
    structuralGrid: grid,
    includeStructuralGrid: true,
  });

  assert.ok(svg.includes('<rect '));
  assert.ok(svg.includes('rx="13"'));
  assert.ok(svg.includes('>17</text>'));
  assert.ok(svg.includes('>AA</text>'));
});

test('flipGridAxisOrder reverses L-R/R-L and T-B/B-T labels and stays consistent across add, remove, and room addressing', () => {
  let seq = 0;
  const makeId = (p: string) => `${p}-${++seq}`;
  let grid = generateStructuralGrid(
    [
      makeWall('w1', 100, 100, 500, 100, 'outer'),
      makeWall('w2', 500, 100, 500, 400, 'outer'),
      makeWall('w3', 500, 400, 100, 400, 'outer'),
      makeWall('w4', 100, 400, 100, 100, 'outer'),
    ],
    { width: 800, height: 600 },
    100,
    2,
    makeId
  );

  // Baseline left-to-right (1, 2, 3) and top-to-bottom (A, B, C)
  assert.deepEqual(grid.verticalLines.map((l) => l.label), ['1', '2', '3']);
  assert.deepEqual(grid.horizontalLines.map((l) => l.label), ['A', 'B', 'C']);

  // Flip columns right-to-left
  grid = flipGridAxisOrder(grid, 'vertical');
  assert.equal(grid.reverseVertical, true);
  assert.deepEqual(grid.verticalLines.map((l) => l.label), ['3', '2', '1']);

  // Adding a column keeps reversed ordering (4, 3, 2, 1)
  grid = addGridLine(grid, 'vertical', 100, { width: 900, height: 600 }, makeId);
  assert.deepEqual(grid.verticalLines.map((l) => l.label), ['4', '3', '2', '1']);

  // Removing a column keeps reversed ordering (3, 2, 1)
  grid = removeGridLine(grid, 'vertical', grid.verticalLines[1].id, true);
  assert.deepEqual(grid.verticalLines.map((l) => l.label), ['3', '2', '1']);

  // Flip rows bottom-to-top
  grid = flipGridAxisOrder(grid, 'horizontal');
  assert.equal(grid.reverseHorizontal, true);
  assert.deepEqual(grid.horizontalLines.map((l) => l.label), ['C', 'B', 'A']);

  // Room near bottom-right corner reads canonical 1–2 / A–B when both axes are flipped
  const lastCol = grid.verticalLines[grid.verticalLines.length - 1].positionPx;
  const prevCol = grid.verticalLines[grid.verticalLines.length - 2].positionPx;
  const lastRow = grid.horizontalLines[grid.horizontalLines.length - 1].positionPx;
  const prevRow = grid.horizontalLines[grid.horizontalLines.length - 2].positionPx;
  const addr = computeRoomGridAddress(
    [
      { x: prevCol, y: prevRow },
      { x: lastCol, y: prevRow },
      { x: lastCol, y: lastRow },
      { x: prevCol, y: lastRow },
    ],
    grid
  );
  assert.equal(addr.address, '1–2 / A–B');

  // Flipping back restores normal order
  grid = flipGridAxisOrder(grid, 'vertical');
  grid = flipGridAxisOrder(grid, 'horizontal');
  assert.equal(grid.reverseVertical, undefined);
  assert.equal(grid.reverseHorizontal, undefined);
  assert.deepEqual(grid.verticalLines.map((l) => l.label), ['1', '2', '3']);
  assert.deepEqual(grid.horizontalLines.map((l) => l.label), ['A', 'B', 'C']);
});


