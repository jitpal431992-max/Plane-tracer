import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alignWallToAxis,
  analyzeInnerPartitionHvac,
  buildRoomScheduleRows,
  clampPointInsidePolygon,
  computeAreaMeasurementMetrics,
  computeCalibration,
  computeCarpetPolygon,
  computeDimensionMetrics,
  computeMiteredWallPolygons,
  computeOpeningGeometry,
  computePlanCenter,
  computeScheduleSummary,
  computeWallGroupSnapDelta,
  computeWallOutwardNormal,
  containLabelBoxInPolygon,
  copyFloorElements,
  deleteSelectionGroup,
  detectClosedRooms,
  extractSvgTextHints,
  findWallForOpeningPlacement,
  formatDimension,
  getPartitionHvacBadgeLabel,
  getWallCompassDirection,
  moveAreaMeasurement,
  moveManualDimension,
  moveWallGroup,
  pickCloserWallEndpoint,
  pixelsToMeters,
  pointInPolygon,
  positionAreaVertex,
  positionDimensionEndpoint,
  positionWallPoint,
  rescaleAreaMeasurementsForCalibration,
  rescaleDimensionsForCalibration,
  rescaleGeometryForCalibration,
  resizeWallToLength,
  resolveRoomNameFromDrawing,
  selectItemsInMarqueeBox,
  snapPoint,
  snapWeldPoint,
  splitWallAtMidpoint,
  vectorToCompassDirection,
  weldMovedWallGroup,
  weldWallEndpoint,
} from './geometry';
import { buildDrawingSvg, buildPdfFromJpeg } from './exportDrawing';
import type {
  AreaMeasurement,
  CalibrationState,
  ManualDimension,
  PlanLabel,
  WallOpening,
  WallSegment,
} from '../types/floorplan';

const defaultCalibration: CalibrationState = {
  isCalibrated: false,
  pxPerMeter: 100,
  unit: 'm',
  locked: true,
};

test('computeCalibration sets accurate pxPerMeter from two points', () => {
  const cal = computeCalibration(
    { x: 100, y: 200 },
    { x: 900, y: 200 },
    10,
    'm',
    defaultCalibration
  );
  assert.equal(cal.isCalibrated, true);
  assert.equal(cal.pxPerMeter, 80);
  assert.equal(cal.unit, 'm');
  assert.equal(cal.referenceMeters, 10);
});

test('formatDimension preserves physical length across unit changes', () => {
  const pxPerMeter = 80;
  const wallPixels = 400; // 5.00 m
  assert.equal(formatDimension(wallPixels, pxPerMeter, 'm', true), '5.00 m');
  assert.equal(formatDimension(wallPixels, pxPerMeter, 'cm', true), '500 cm');
  assert.equal(formatDimension(wallPixels, pxPerMeter, 'mm', true), '5000 mm');
  assert.equal(formatDimension(wallPixels, pxPerMeter, 'ft', true), `16' 5"`);
});

test('rescaleGeometryForCalibration keeps exact same real-world dimensions after calibration change', () => {
  const walls: WallSegment[] = [
    {
      id: 'w1',
      start: { x: 100, y: 100 },
      end: { x: 500, y: 100 }, // 400 px -> 4.00 m at 100 px/m
      kind: 'outer',
      thicknessMeters: 0.24,
      showDimension: true,
    },
  ];
  const oldScale = 100;
  const newScale = 75;
  const rescaled = rescaleGeometryForCalibration(walls, oldScale, newScale);
  const newPixelLen = Math.hypot(
    rescaled[0].end.x - rescaled[0].start.x,
    rescaled[0].end.y - rescaled[0].start.y
  );
  const newMeters = pixelsToMeters(newPixelLen, newScale);
  assert.ok(Math.abs(newMeters - 4.0) < 1e-6);
});

test('resizeWallToLength adjusts wall to exact calibrated dimension', () => {
  const wall: WallSegment = {
    id: 'w1',
    start: { x: 100, y: 100 },
    end: { x: 300, y: 100 },
    kind: 'inner',
    thicknessMeters: 0.11,
    showDimension: true,
  };
  const updated = resizeWallToLength(wall, 450, 'cm', 80, 'start');
  const lenPx = Math.hypot(updated.end.x - updated.start.x, updated.end.y - updated.start.y);
  assert.ok(Math.abs(pixelsToMeters(lenPx, 80) - 4.5) < 1e-6);
});

test('snapPoint snaps both endpoints, midpoints, and axis extensions while excluding dragged wall', () => {
  const walls: WallSegment[] = [
    {
      id: 'w1',
      start: { x: 100, y: 100 },
      end: { x: 400, y: 100 },
      kind: 'outer',
      thicknessMeters: 0.24,
      showDimension: true,
    },
    {
      id: 'w2',
      start: { x: 100, y: 100 },
      end: { x: 100, y: 350 },
      kind: 'outer',
      thicknessMeters: 0.24,
      showDimension: true,
    },
  ];

  // Endpoint snap
  const endpointSnap = snapPoint(
    { x: 406, y: 104 },
    walls,
    {
      snapToEndpoints: true,
      snapToGrid: true,
      orthoLock: true,
      gridSizePx: 20,
      endpointTolerancePx: 12,
      anchorPoint: null,
    }
  );
  assert.equal(endpointSnap.snapType, 'endpoint');
  assert.deepEqual(endpointSnap.point, { x: 400, y: 100 });

  // Axis extension snap while ortho locked (aligns bottom wall's x with w1.end.x = 400)
  const axisSnap = snapPoint(
    { x: 396, y: 352 },
    walls,
    {
      snapToEndpoints: true,
      snapToGrid: false,
      orthoLock: true,
      gridSizePx: 20,
      endpointTolerancePx: 12,
      anchorPoint: { x: 100, y: 350 },
    }
  );
  assert.equal(axisSnap.snapType, 'axis');
  assert.equal(axisSnap.point.x, 400);
  assert.equal(axisSnap.point.y, 350);

  // Exclude dragged wall itself
  const excluded = snapPoint(
    { x: 402, y: 102 },
    walls,
    {
      snapToEndpoints: true,
      snapToGrid: false,
      orthoLock: false,
      gridSizePx: 20,
      endpointTolerancePx: 12,
      excludeWallId: 'w1',
    }
  );
  assert.notEqual(excluded.snappedWallId, 'w1');
});

test('detectClosedRooms, resolveRoomNameFromDrawing, and buildRoomScheduleRows pick drawing room names', () => {
  const pxPerMeter = 100;
  const walls: WallSegment[] = [
    { id: 'top', start: { x: 0, y: 0 }, end: { x: 1000, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'right', start: { x: 1000, y: 0 }, end: { x: 1000, y: 600 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'bottom', start: { x: 1000, y: 600 }, end: { x: 0, y: 600 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'left', start: { x: 0, y: 600 }, end: { x: 0, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'mid', start: { x: 600, y: 0 }, end: { x: 600, y: 600 }, kind: 'inner', thicknessMeters: 0.11, showDimension: true },
  ];

  const rooms = detectClosedRooms(walls, pxPerMeter);
  assert.equal(rooms.length, 2);

  const hints = [
    { text: 'Kitchen', position: { x: 800, y: 300 } },
    { text: 'Primary Suite', position: { x: 300, y: 300 } },
  ];
  const resolvedNames = rooms.map((r) => resolveRoomNameFromDrawing(r, hints, []));
  assert.ok(resolvedNames.includes('Kitchen'));
  assert.ok(resolvedNames.includes('Primary Suite'));

  const labels: PlanLabel[] = [
    { id: 'l1', position: { x: 300, y: 300 }, text: 'Studio Lounge', source: 'manual', kind: 'callout' },
  ];
  const rows = buildRoomScheduleRows(rooms, labels, 'm', hints);
  const loungeRow = rows.find((r) => r.label === 'Studio Lounge');
  const kitchenRow = rows.find((r) => r.label === 'Kitchen');
  assert.ok(loungeRow);
  assert.ok(kitchenRow);
  // Left room centerline is 6.00 x 6.00 m, bounded by three 0.24 m outer walls and one 0.11 m inner wall:
  // inner width = 6.00 - 0.12 - 0.055 = 5.825 m, inner height = 6.00 - 0.12 - 0.12 = 5.76 m => 33.552 m²
  assert.equal(loungeRow.areaFormatted, '33.6 m²');
  assert.equal(loungeRow.dimensionsFormatted, '5.83 × 5.76 m');
  assert.ok(Math.abs(loungeRow.room.centerlineAreaMetersSq - 36.0) < 1e-6);
});

test('alignWallToAxis and splitWallAtMidpoint adjust walls cleanly', () => {
  const wall: WallSegment = {
    id: 'w1',
    start: { x: 100, y: 100 },
    end: { x: 300, y: 110 },
    kind: 'inner',
    thicknessMeters: 0.11,
    showDimension: true,
  };
  const aligned = alignWallToAxis(wall, 'horizontal');
  assert.equal(aligned.start.y, aligned.end.y);
  assert.ok(Math.abs(Math.hypot(aligned.end.x - aligned.start.x, aligned.end.y - aligned.start.y) - Math.hypot(200, 10)) < 1e-6);

  const [partA, partB] = splitWallAtMidpoint(aligned, 'w1-a', 'w1-b');
  assert.deepEqual(partA.end, partB.start);
  assert.equal(partA.id, 'w1-a');
  assert.equal(partB.id, 'w1-b');
});

test('extractSvgTextHints extracts non-numeric room labels from SVG markup', () => {
  const svg = `<svg><text x="150" y="220">Master Bath</text><text x="50" y="50">4.20 m</text></svg>`;
  const hints = extractSvgTextHints(svg);
  assert.equal(hints.length, 1);
  assert.equal(hints[0].text, 'Master Bath');
  assert.deepEqual(hints[0].position, { x: 150, y: 220 });
});

test('findWallForOpeningPlacement snaps door/window openings cleanly onto walls', () => {
  const walls: WallSegment[] = [
    { id: 'w1', start: { x: 0, y: 100 }, end: { x: 500, y: 100 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
  ];
  const hit = findWallForOpeningPlacement({ x: 250, y: 112 }, walls, 0.9, 100, 20);
  assert.ok(hit);
  assert.equal(hit.wall.id, 'w1');
  assert.ok(Math.abs(hit.t - 0.5) < 1e-6);
  assert.equal(hit.point.y, 100);

  const miss = findWallForOpeningPlacement({ x: 250, y: 150 }, walls, 0.9, 100, 20);
  assert.equal(miss, null);
});

test('containLabelBoxInPolygon and clampPointInsidePolygon keep labels inside their room', () => {
  const roomPoly = [
    { x: 100, y: 100 },
    { x: 260, y: 100 },
    { x: 260, y: 200 },
    { x: 100, y: 200 },
  ];
  // Label box wider than the room and positioned near edge should clamp + scale inside
  const contained = containLabelBoxInPolygon({ x: 245, y: 110 }, 240, 48, roomPoly, 8);
  const hw = (240 * contained.scale) / 2;
  const hh = (48 * contained.scale) / 2;
  assert.ok(contained.scale < 1);
  assert.ok(pointInPolygon({ x: contained.center.x - hw, y: contained.center.y - hh }, roomPoly));
  assert.ok(pointInPolygon({ x: contained.center.x + hw, y: contained.center.y + hh }, roomPoly));

  const clamped = clampPointInsidePolygon({ x: 350, y: 150 }, roomPoly, 10);
  assert.ok(pointInPolygon(clamped, roomPoly));
});

test('computeOpeningGeometry supports single door, double door, and 90-degree rotation', () => {
  const wall: WallSegment = {
    id: 'w1',
    start: { x: 0, y: 100 },
    end: { x: 400, y: 100 },
    kind: 'inner',
    thicknessMeters: 0.11,
    showDimension: true,
  };

  const singleGeom = computeOpeningGeometry(
    { t: 0.5, widthMeters: 0.9, swingSide: 1, doorVariant: 'single', rotationDeg: 0 },
    wall,
    100
  );
  assert.ok(singleGeom);
  assert.equal(singleGeom.leaves.length, 1);
  assert.ok(Math.abs(singleGeom.leaves[0].radius - 90) < 1e-6);

  const doubleGeom = computeOpeningGeometry(
    { t: 0.5, widthMeters: 1.6, swingSide: 1, doorVariant: 'double', rotationDeg: 90 },
    wall,
    100
  );
  assert.ok(doubleGeom);
  assert.equal(doubleGeom.leaves.length, 2);
  assert.equal(doubleGeom.rotationDeg, 90);
  // At 90 deg rotation on a horizontal wall, ux=0, uy=1 (vertical opening frame)
  assert.ok(Math.abs(doubleGeom.ux) < 1e-6);
  assert.ok(Math.abs(doubleGeom.uy - 1) < 1e-6);
  assert.ok(Math.abs(doubleGeom.leaves[0].radius - 80) < 1e-6);
});

test('buildPdfFromJpeg produces valid PDF 1.4 output with landscape MediaBox and xref table', () => {
  const dummyJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const pdf = buildPdfFromJpeg(dummyJpeg, 2400, 1640, 'PlanTrace Studio - 92.5 m²');
  const text = new TextDecoder('latin1').decode(pdf);

  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.includes('/MediaBox [0 0 841.89 595.28]'));
  assert.ok(text.includes('/Filter /DCTDecode /Length 8'));
  assert.ok(text.includes('PlanTrace Studio - 92.5 m2'));
  assert.ok(text.includes('xref\n0 7\n'));
  assert.ok(text.endsWith('%%EOF'));

  // Verify startxref offset actually points to 'xref'
  const match = /startxref\n(\d+)\n%%EOF$/.exec(text);
  assert.ok(match);
  const xrefPos = Number(match[1]);
  assert.equal(text.slice(xrefPos, xrefPos + 4), 'xref');
});

test('moveWallGroup and computeWallGroupSnapDelta move selected walls collectively and snap cleanly', () => {
  const walls: WallSegment[] = [
    { id: 'w1', start: { x: 100, y: 100 }, end: { x: 300, y: 100 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'w2', start: { x: 300, y: 100 }, end: { x: 300, y: 250 }, kind: 'inner', thicknessMeters: 0.11, showDimension: true },
    { id: 'anchor', start: { x: 500, y: 100 }, end: { x: 500, y: 300 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
  ];

  const moved = moveWallGroup(walls, ['w1', 'w2'], 50, -20);
  assert.deepEqual(moved[0].start, { x: 150, y: 80 });
  assert.deepEqual(moved[0].end, { x: 350, y: 80 });
  assert.deepEqual(moved[1].end, { x: 350, y: 230 });
  assert.deepEqual(moved[2].start, { x: 500, y: 100 }); // anchor unchanged

  // Dragging (w1, w2) by dx=194, dy=4 puts w1.end at (494, 104), within 12px of anchor.start (500, 100)
  const snap = computeWallGroupSnapDelta(
    walls,
    [
      { id: 'w1', start: walls[0].start, end: walls[0].end },
      { id: 'w2', start: walls[1].start, end: walls[1].end },
    ],
    194,
    4,
    12
  );
  assert.equal(snap.dx, 200);
  assert.equal(snap.dy, 0);
  assert.deepEqual(snap.snappedPoint, { x: 500, y: 100 });
});

test('deleteSelectionGroup removes selected walls, hosted openings, and individually selected openings', () => {
  const walls: WallSegment[] = [
    { id: 'w1', start: { x: 0, y: 0 }, end: { x: 300, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'w2', start: { x: 300, y: 0 }, end: { x: 300, y: 300 }, kind: 'inner', thicknessMeters: 0.11, showDimension: true },
    { id: 'w3', start: { x: 0, y: 300 }, end: { x: 300, y: 300 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
  ];
  const openings: WallOpening[] = [
    { id: 'op1', wallId: 'w1', t: 0.5, kind: 'door', widthMeters: 0.9, swingSide: 1 },
    { id: 'op2', wallId: 'w3', t: 0.4, kind: 'window', widthMeters: 1.2, swingSide: 1 },
    { id: 'op3', wallId: 'w3', t: 0.8, kind: 'door', widthMeters: 0.9, swingSide: 1 },
  ];

  const result = deleteSelectionGroup(walls, openings, ['w1'], ['op2']);
  assert.deepEqual(result.walls.map((w) => w.id), ['w2', 'w3']);
  assert.deepEqual(result.openings.map((o) => o.id), ['op3']);
});

test('selectItemsInMarqueeBox captures intersecting walls and enclosed openings', () => {
  const walls: WallSegment[] = [
    { id: 'w1', start: { x: 50, y: 50 }, end: { x: 250, y: 50 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'w2', start: { x: 400, y: 400 }, end: { x: 600, y: 400 }, kind: 'inner', thicknessMeters: 0.11, showDimension: true },
  ];
  const openings: WallOpening[] = [
    { id: 'op1', wallId: 'w1', t: 0.5, kind: 'door', widthMeters: 0.9, swingSide: 1 }, // center at (150, 50)
    { id: 'op2', wallId: 'w2', t: 0.5, kind: 'window', widthMeters: 1.2, swingSide: 1 }, // center at (500, 400)
  ];

  const sel = selectItemsInMarqueeBox(walls, openings, { x: 100, y: 20 }, { x: 200, y: 80 });
  assert.deepEqual(sel.wallIds, ['w1']);
  assert.deepEqual(sel.openingIds, ['op1']);
});

test('pickCloserWallEndpoint and positionWallPoint control exact wall endpoint placement', () => {
  const walls: WallSegment[] = [
    { id: 'w1', start: { x: 100, y: 100 }, end: { x: 400, y: 100 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
  ];
  assert.equal(pickCloserWallEndpoint(walls[0], { x: 375, y: 120 }), 'end');
  assert.equal(pickCloserWallEndpoint(walls[0], { x: 120, y: 95 }), 'start');

  const updated = positionWallPoint(walls, 'w1', 'end', { x: 460, y: 145 });
  assert.deepEqual(updated[0].start, { x: 100, y: 100 });
  assert.deepEqual(updated[0].end, { x: 460, y: 145 });
});

test('computeDimensionMetrics calculates calibrated distance across arbitrary two points and units', () => {
  // 3-4-5 right triangle: 240px x 320px = 400px diagonal -> at 80 px/m = 5.00 m
  const start = { x: 100, y: 120 };
  const end = { x: 340, y: 440 };

  const calMeters: CalibrationState = {
    isCalibrated: true,
    pxPerMeter: 80,
    unit: 'm',
    locked: true,
  };
  const mMetrics = computeDimensionMetrics(start, end, calMeters);
  assert.equal(mMetrics.pxLength, 400);
  assert.ok(Math.abs(mMetrics.meters - 5.0) < 1e-6);
  assert.equal(mMetrics.formatted, '5.00 m');

  const calCm: CalibrationState = { ...calMeters, unit: 'cm' };
  assert.equal(computeDimensionMetrics(start, end, calCm).formatted, '500 cm');

  const calFt: CalibrationState = { ...calMeters, unit: 'ft' };
  assert.equal(computeDimensionMetrics(start, end, calFt).formatted, `16' 5"`);

  // Uncalibrated prefix
  const uncal: CalibrationState = { ...calMeters, isCalibrated: false };
  assert.equal(computeDimensionMetrics(start, end, uncal).formatted, '~5.00 m');
});

test('rescaleDimensionsForCalibration, moveManualDimension, and positionDimensionEndpoint work accurately', () => {
  const dims: ManualDimension[] = [
    { id: 'dim-1', start: { x: 80, y: 80 }, end: { x: 480, y: 80 }, label: 'Clearance' },
  ];

  // Recalibrating from 80 px/m to 160 px/m with locked dimensions preserves 5.00 m physical span
  const rescaled = rescaleDimensionsForCalibration(dims, 80, 160);
  const rescaledPx = Math.hypot(
    rescaled[0].end.x - rescaled[0].start.x,
    rescaled[0].end.y - rescaled[0].start.y
  );
  assert.ok(Math.abs(pixelsToMeters(rescaledPx, 160) - 5.0) < 1e-6);

  const moved = moveManualDimension(dims, 'dim-1', 20, -15);
  assert.deepEqual(moved[0].start, { x: 100, y: 65 });
  assert.deepEqual(moved[0].end, { x: 500, y: 65 });

  const adjusted = positionDimensionEndpoint(dims, 'dim-1', 'end', { x: 480, y: 200 });
  assert.deepEqual(adjusted[0].start, { x: 80, y: 80 });
  assert.deepEqual(adjusted[0].end, { x: 480, y: 200 });
});

test('snapPoint respects master snapEnabled toggle and snapWeldPoint / weldWallEndpoint weld close corners', () => {
  const walls: WallSegment[] = [
    { id: 'w1', start: { x: 100, y: 100 }, end: { x: 400, y: 100 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'w2', start: { x: 408, y: 106 }, end: { x: 408, y: 350 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
  ];

  // Master snapEnabled=false disables all snapping
  const noSnap = snapPoint(
    { x: 103, y: 104 },
    walls,
    {
      snapEnabled: false,
      snapToEndpoints: true,
      autoWeldCorners: true,
      snapToGrid: true,
      orthoLock: true,
      gridSizePx: 20,
      endpointTolerancePx: 15,
      anchorPoint: { x: 0, y: 0 },
    }
  );
  assert.equal(noSnap.snapType, 'none');
  assert.deepEqual(noSnap.point, { x: 103, y: 104 });

  // snapWeldPoint detects nearby endpoint within tolerance
  const weld = snapWeldPoint({ x: 408, y: 106 }, walls, 12, 'w2');
  assert.equal(weld.welded, true);
  assert.deepEqual(weld.point, { x: 400, y: 100 });

  // weldWallEndpoint updates moved endpoint to exact junction coordinates
  const weldedWalls = weldWallEndpoint(walls, 'w2', 'start', 12);
  assert.deepEqual(weldedWalls[1].start, { x: 400, y: 100 });
  assert.deepEqual(weldedWalls[1].end, { x: 408, y: 350 });

  // weldMovedWallGroup welds group endpoint landing near stationary wall endpoint
  const groupWalls: WallSegment[] = [
    { id: 'base', start: { x: 100, y: 100 }, end: { x: 400, y: 100 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'moved', start: { x: 404, y: 103 }, end: { x: 404, y: 300 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
  ];
  const weldedGroup = weldMovedWallGroup(groupWalls, ['moved'], 10);
  assert.deepEqual(weldedGroup[1].start, { x: 400, y: 100 });
});

test('computeMiteredWallPolygons produces flush mitered 90-deg and angled corners with acute miter clamping', () => {
  // 90-degree L-corner with 0.24 m outer walls at 100 px/m => 24 px thick (half = 12 px)
  const lWalls: WallSegment[] = [
    { id: 'h', start: { x: 100, y: 100 }, end: { x: 300, y: 100 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'v', start: { x: 300, y: 100 }, end: { x: 300, y: 300 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
  ];
  const mitered = computeMiteredWallPolygons(lWalls, {
    pxPerMeter: 100,
    showWallThickness: true,
  });
  assert.equal(mitered.length, 2);
  const hPoly = mitered[0].polygon;
  const vPoly = mitered[1].polygon;
  assert.equal(hPoly.length, 4);
  assert.equal(vPoly.length, 4);

  // Horizontal wall end-left (inner corner) should be (288, 112), end-right (outer corner) should be (312, 88)
  assert.ok(Math.abs(hPoly[1].x - 288) < 1e-4 && Math.abs(hPoly[1].y - 112) < 1e-4);
  assert.ok(Math.abs(hPoly[2].x - 312) < 1e-4 && Math.abs(hPoly[2].y - 88) < 1e-4);

  // Vertical wall start-left (inner corner) should be (288, 112), start-right (outer corner) should be (312, 88)
  assert.ok(Math.abs(vPoly[0].x - 288) < 1e-4 && Math.abs(vPoly[0].y - 112) < 1e-4);
  assert.ok(Math.abs(vPoly[3].x - 312) < 1e-4 && Math.abs(vPoly[3].y - 88) < 1e-4);

  // Outer core polygon should also exist and share mitered inner-core corners
  assert.ok(mitered[0].corePolygon && mitered[0].corePolygon.length === 4);
  assert.ok(mitered[1].corePolygon && mitered[1].corePolygon.length === 4);

  // 135-degree obtuse / 45-degree angled corner: walls share exact mitered outer & inner points
  const angledWalls: WallSegment[] = [
    { id: 's1', start: { x: 100, y: 200 }, end: { x: 300, y: 200 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 's2', start: { x: 300, y: 200 }, end: { x: 400, y: 300 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
  ];
  const angledMitered = computeMiteredWallPolygons(angledWalls, {
    pxPerMeter: 100,
    showWallThickness: true,
  });
  const s1EndLeft = angledMitered[0].polygon[1];
  const s1EndRight = angledMitered[0].polygon[2];
  const s2StartLeft = angledMitered[1].polygon[0];
  const s2StartRight = angledMitered[1].polygon[3];
  assert.ok(Math.hypot(s1EndLeft.x - s2StartLeft.x, s1EndLeft.y - s2StartLeft.y) < 1e-4);
  assert.ok(Math.hypot(s1EndRight.x - s2StartRight.x, s1EndRight.y - s2StartRight.y) < 1e-4);

  // Very acute 6-degree corner should be clamped by miterLimit rather than spiking to infinity
  const acuteWalls: WallSegment[] = [
    { id: 'a1', start: { x: 100, y: 100 }, end: { x: 300, y: 100 }, kind: 'inner', thicknessMeters: 0.20, showDimension: true },
    { id: 'a2', start: { x: 100, y: 100 }, end: { x: 300, y: 120 }, kind: 'inner', thicknessMeters: 0.20, showDimension: true },
  ];
  const acuteMitered = computeMiteredWallPolygons(acuteWalls, {
    pxPerMeter: 100,
    showWallThickness: true,
    miterLimit: 3.0,
  });
  for (const pt of acuteMitered[0].polygon) {
    assert.ok(Math.hypot(pt.x - 100, pt.y - 100) <= 250);
  }
  // Specifically at vertex (100, 100), clamped corners cannot exceed halfThick(10)*miterLimit(3) = 30px
  assert.ok(Math.hypot(acuteMitered[0].polygon[0].x - 100, acuteMitered[0].polygon[0].y - 100) <= 30.001);
  assert.ok(Math.hypot(acuteMitered[0].polygon[3].x - 100, acuteMitered[0].polygon[3].y - 100) <= 30.001);
});

test('detectClosedRooms computes inner-wall-to-inner-wall carpet area minus wall thickness', () => {
  // 4.00 m x 3.00 m centerline rectangle with 0.24 m outer walls at 100 px/m
  // Inner carpet dimensions: (4.00 - 0.24) x (3.00 - 0.24) = 3.76 m x 2.76 m = 10.3776 m²
  const walls: WallSegment[] = [
    { id: 't', start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'r', start: { x: 400, y: 0 }, end: { x: 400, y: 300 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'b', start: { x: 400, y: 300 }, end: { x: 0, y: 300 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'l', start: { x: 0, y: 300 }, end: { x: 0, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
  ];

  const rooms = detectClosedRooms(walls, 100);
  assert.equal(rooms.length, 1);
  assert.ok(Math.abs(rooms[0].centerlineAreaMetersSq - 12.0) < 1e-6);
  assert.ok(Math.abs(rooms[0].areaMetersSq - 3.76 * 2.76) < 1e-4);
  assert.ok(Math.abs(rooms[0].widthMeters - 3.76) < 1e-4);
  assert.ok(Math.abs(rooms[0].heightMeters - 2.76) < 1e-4);

  // Direct computeCarpetPolygon check on winding-agnostic poly
  const inset = computeCarpetPolygon(rooms[0].polygon, walls, 100);
  assert.equal(inset.length, 4);
});

test('computeAreaMeasurementMetrics, buildRoomScheduleRows overrides, standalone entries, and area helpers work accurately', () => {
  const pxPerMeter = 100;
  const walls: WallSegment[] = [
    { id: 't', start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'r', start: { x: 400, y: 0 }, end: { x: 400, y: 300 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'b', start: { x: 400, y: 300 }, end: { x: 0, y: 300 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'l', start: { x: 0, y: 300 }, end: { x: 0, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
  ];
  const rooms = detectClosedRooms(walls, pxPerMeter);

  const areaMeasures: AreaMeasurement[] = [
    {
      id: 'area-override',
      label: 'Net Living Carpet',
      targetRoomId: rooms[0].id,
      points: [
        { x: 12, y: 12 },
        { x: 312, y: 12 },
        { x: 312, y: 212 },
        { x: 12, y: 212 },
      ], // 3.00 m x 2.00 m = 6.00 m²
    },
    {
      id: 'area-standalone',
      label: 'Balcony',
      targetRoomId: null,
      points: [
        { x: 500, y: 0 },
        { x: 650, y: 0 },
        { x: 650, y: 200 },
        { x: 500, y: 200 },
      ], // 1.50 m x 2.00 m = 3.00 m²
    },
  ];

  const m = computeAreaMeasurementMetrics(areaMeasures[0].points, pxPerMeter, 'm', true);
  assert.ok(Math.abs(m.areaMetersSq - 6.0) < 1e-6);
  assert.equal(m.areaFormatted, '6.0 m²');
  assert.equal(m.dimensionsFormatted, '3.00 × 2.00 m');
  assert.ok(Math.abs(m.perimeterMeters - 10.0) < 1e-6);

  const rows = buildRoomScheduleRows(rooms, [], 'm', [], areaMeasures, pxPerMeter);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].label, 'Net Living Carpet');
  assert.equal(rows[0].areaFormatted, '6.0 m²');
  assert.equal(rows[0].isMeasuredOverride, true);
  assert.equal(rows[1].label, 'Balcony');
  assert.equal(rows[1].areaFormatted, '3.0 m²');
  assert.equal(rows[1].isStandaloneArea, true);

  // Move, vertex edit, and calibration rescaling
  const moved = moveAreaMeasurement(areaMeasures, 'area-standalone', 50, 20);
  assert.deepEqual(moved[1].points[0], { x: 550, y: 20 });
  const vertexEdited = positionAreaVertex(moved, 'area-standalone', 1, { x: 750, y: 20 });
  assert.deepEqual(vertexEdited[1].points[1], { x: 750, y: 20 });
  const rescaled = rescaleAreaMeasurementsForCalibration(areaMeasures, 100, 200);
  const rescaledM = computeAreaMeasurementMetrics(rescaled[0].points, 200, 'm', true);
  assert.ok(Math.abs(rescaledM.areaMetersSq - 6.0) < 1e-6);

  // Extra snap points allow snapping to inner wall miter corners
  const snapExtra = snapPoint(
    { x: 14, y: 15 },
    walls,
    {
      snapEnabled: true,
      snapToEndpoints: true,
      snapToGrid: false,
      orthoLock: false,
      gridSizePx: 20,
      endpointTolerancePx: 12,
      extraSnapPoints: [{ x: 12, y: 12 }],
    }
  );
  assert.equal(snapExtra.snapType, 'endpoint');
  assert.deepEqual(snapExtra.point, { x: 12, y: 12 });
});

test('vectorToCompassDirection and getWallCompassDirection resolve all 8 compass directions', () => {
  assert.equal(vectorToCompassDirection(0, -1), 'N');
  assert.equal(vectorToCompassDirection(1, -1), 'NE');
  assert.equal(vectorToCompassDirection(1, 0), 'E');
  assert.equal(vectorToCompassDirection(1, 1), 'SE');
  assert.equal(vectorToCompassDirection(0, 1), 'S');
  assert.equal(vectorToCompassDirection(-1, 1), 'SW');
  assert.equal(vectorToCompassDirection(-1, 0), 'W');
  assert.equal(vectorToCompassDirection(-1, -1), 'NW');

  // Rectangular room + diagonal wall check
  const walls: WallSegment[] = [
    { id: 'n', start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'e', start: { x: 400, y: 0 }, end: { x: 400, y: 300 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 's', start: { x: 400, y: 300 }, end: { x: 0, y: 300 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'w', start: { x: 0, y: 300 }, end: { x: 0, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
  ];
  const rooms = detectClosedRooms(walls, 100);
  const center = computePlanCenter(walls);
  assert.equal(getWallCompassDirection(walls[0], rooms, center), 'N');
  assert.equal(getWallCompassDirection(walls[1], rooms, center), 'E');
  assert.equal(getWallCompassDirection(walls[2], rooms, center), 'S');
  assert.equal(getWallCompassDirection(walls[3], rooms, center), 'W');

  const outN = computeWallOutwardNormal(walls[0], rooms, center);
  assert.ok(outN.y < -0.9);
});

test('computeScheduleSummary and buildRoomScheduleRows compute outer/inner wall areas, opening counts/areas, and directions', () => {
  const pxPerMeter = 100;
  // 6.00 m x 4.00 m outer shell (0.24 m thick) split into 2 rooms by a 4.00 m inner partition (0.11 m thick)
  const walls: WallSegment[] = [
    { id: 'top', start: { x: 0, y: 0 }, end: { x: 600, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'right', start: { x: 600, y: 0 }, end: { x: 600, y: 400 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'bottom', start: { x: 600, y: 400 }, end: { x: 0, y: 400 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'left', start: { x: 0, y: 400 }, end: { x: 0, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'part', start: { x: 300, y: 0 }, end: { x: 300, y: 400 }, kind: 'inner', thicknessMeters: 0.11, showDimension: true },
  ];
  const openings: WallOpening[] = [
    { id: 'win1', wallId: 'top', t: 0.25, kind: 'window', widthMeters: 1.5, heightMeters: 1.2, swingSide: 1 }, // 1.80 m² facing N in left room
    { id: 'win2', wallId: 'right', t: 0.5, kind: 'window', widthMeters: 1.0, heightMeters: 1.4, swingSide: 1 }, // 1.40 m² facing E in right room
    { id: 'door1', wallId: 'part', t: 0.5, kind: 'door', widthMeters: 0.9, heightMeters: 2.1, swingSide: 1 }, // 1.89 m² shared door
    { id: 'door2', wallId: 'bottom', t: 0.25, kind: 'door', widthMeters: 1.0, heightMeters: 2.1, swingSide: 1 }, // 2.10 m² in right room (x=450)
  ];

  const rooms = detectClosedRooms(walls, pxPerMeter);
  const summary = computeScheduleSummary(walls, openings, rooms, pxPerMeter);

  assert.equal(summary.outerWallCount, 4);
  assert.equal(summary.innerWallCount, 1);
  // Mitered outer shell footprint: (6*4 - 5.76*3.76) -> wait: centerline perimeter = 20m, outer footprint = 6.24*4.24 - 5.76*3.76 = 26.4576 - 21.6576 = 4.80 m²
  assert.ok(Math.abs(summary.outerWallAreaSqM - 4.8) < 1e-4);
  // Inner wall area: 4.00 m * 0.11 m = 0.44 m²
  assert.ok(Math.abs(summary.innerWallAreaSqM - 0.44) < 1e-4);
  assert.deepEqual(summary.outerWallDirections, ['N', 'E', 'S', 'W']);

  assert.equal(summary.windowCount, 2);
  assert.ok(Math.abs(summary.windowAreaSqM - 3.2) < 1e-6);
  assert.deepEqual(summary.windowDirections, ['N', 'E']);

  assert.equal(summary.doorCount, 2);
  assert.ok(Math.abs(summary.doorAreaSqM - 3.99) < 1e-6);

  const rows = buildRoomScheduleRows(rooms, [], 'm', [], [], pxPerMeter, walls, openings);
  assert.equal(rows.length, 2);
  // Left room should have win1 (N) and door1, and outer wall directions N, S, W
  const leftRoom = rows.find((r) => r.room.centroid.x < 300)!;
  const rightRoom = rows.find((r) => r.room.centroid.x > 300)!;
  assert.deepEqual(leftRoom.outerWallDirections, ['N', 'S', 'W']);
  assert.equal(leftRoom.windowSummary?.count, 1);
  assert.deepEqual(leftRoom.windowSummary?.directions, ['N']);
  assert.equal(leftRoom.doorSummary?.count, 1);

  assert.deepEqual(rightRoom.outerWallDirections, ['N', 'E', 'S']);
  assert.equal(rightRoom.windowSummary?.count, 1);
  assert.deepEqual(rightRoom.windowSummary?.directions, ['E']);
  assert.equal(rightRoom.doorSummary?.count, 2);

  // Separated direction-wise totals & breakdown
  assert.equal(summary.outerWallDirectionCounts.N, 1);
  assert.equal(summary.outerWallDirectionCounts.E, 1);
  assert.equal(summary.outerWallDirectionCounts.S, 1);
  assert.equal(summary.outerWallDirectionCounts.W, 1);
  assert.equal(summary.windowDirectionCounts.N, 1);
  assert.equal(summary.windowDirectionCounts.E, 1);
  assert.ok(Math.abs(summary.windowDirectionAreas.N - 1.8) < 1e-6);
  assert.ok(Math.abs(summary.windowDirectionAreas.E - 1.4) < 1e-6);
  const northEntry = summary.directionBreakdown.find((d) => d.direction === 'N');
  const southEntry = summary.directionBreakdown.find((d) => d.direction === 'S');
  assert.ok(northEntry);
  assert.ok(southEntry);
  assert.equal(northEntry.windowCount, 1);
  assert.ok(Math.abs(northEntry.windowAreaSqM - 1.8) < 1e-6);
  assert.equal(southEntry.windowCount, 0);
  assert.equal(southEntry.windowAreaSqM, 0);

  // Room-wise outer wall & window area breakdowns split shared top/bottom walls between left & right rooms
  assert.ok((leftRoom.outerWallAreaByDir?.N ?? 0) > 0.6);
  assert.ok((rightRoom.outerWallAreaByDir?.N ?? 0) > 0.6);
  const sumRoomOuterArea =
    (leftRoom.outerWallAreaSqM ?? 0) + (rightRoom.outerWallAreaSqM ?? 0);
  assert.ok(Math.abs(sumRoomOuterArea - summary.outerWallAreaSqM) < 0.05);
  assert.ok(Math.abs((leftRoom.windowSummary?.areaByDir?.N ?? 0) - 1.8) < 1e-6);
  assert.ok(Math.abs((rightRoom.windowSummary?.areaByDir?.E ?? 0) - 1.4) < 1e-6);
  assert.ok((leftRoom.innerWallAreaSqM ?? 0) > 0.4);
});

test('manual northAngleDeg rotates compass directions across vectors, schedule breakdown, room rows, and SVG export', () => {
  // With northAngleDeg = 90° (sheet right is North), top (0, -1) becomes West ('W'), right (1, 0) becomes North ('N')
  assert.equal(vectorToCompassDirection(0, -1, 90), 'W');
  assert.equal(vectorToCompassDirection(1, 0, 90), 'N');
  assert.equal(vectorToCompassDirection(0, 1, 90), 'E');
  assert.equal(vectorToCompassDirection(-1, 0, 90), 'S');
  assert.equal(vectorToCompassDirection(1, -1, 45), 'N');

  const pxPerMeter = 100;
  const walls: WallSegment[] = [
    { id: 'top', start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'right', start: { x: 400, y: 0 }, end: { x: 400, y: 300 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'bottom', start: { x: 400, y: 300 }, end: { x: 0, y: 300 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'left', start: { x: 0, y: 300 }, end: { x: 0, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
  ];
  const openings: WallOpening[] = [
    { id: 'win-top', wallId: 'top', t: 0.5, kind: 'window', widthMeters: 1.5, heightMeters: 1.2, swingSide: 1 },
  ];
  const rooms = detectClosedRooms(walls, pxPerMeter);
  const center = computePlanCenter(walls);

  // Rotating North by 90° makes top wall face West and window face West
  assert.equal(getWallCompassDirection(walls[0], rooms, center, 90), 'W');
  const summary90 = computeScheduleSummary(walls, openings, rooms, pxPerMeter, 90);
  assert.deepEqual(summary90.windowDirections, ['W']);
  assert.ok(Math.abs(summary90.windowDirectionAreas.W - 1.8) < 1e-6);
  assert.equal(summary90.windowDirectionAreas.N, 0);

  const rows90 = buildRoomScheduleRows(rooms, [], 'm', [], [], pxPerMeter, walls, openings, 90);
  assert.deepEqual(rows90[0].windowSummary?.directions, ['W']);
  assert.ok(Math.abs((rows90[0].windowSummary?.areaByDir?.W ?? 0) - 1.8) < 1e-6);

  const svg = buildDrawingSvg({
    width: 800,
    height: 600,
    walls,
    openings,
    labels: [],
    calibration: { isCalibrated: true, pxPerMeter, unit: 'm', locked: true },
    layers: {
      showUnderlay: false,
      underlayOpacity: 0.4,
      showGrid: false,
      showOuterWalls: true,
      showInnerWalls: true,
      showOpenings: true,
      showDimensions: true,
      showRoomLabels: true,
      showManualLabels: true,
      showWallThickness: true,
      snapEnabled: true,
      snapToGrid: false,
      snapToEndpoints: true,
      autoWeldCorners: true,
      orthoLock: true,
    },
    includeUnderlay: false,
    northAngleDeg: 90,
  });
  assert.ok(svg.includes('rotate(90.0)'));
  assert.ok(svg.includes('90°'));
  assert.ok(svg.includes('W·W'));
});

test('analyzeInnerPartitionHvac detects neighbor HVAC status on shared inner partitions', () => {
  const pxPerMeter = 100;
  // Two side-by-side rooms separated by inner partition at x=300
  const walls: WallSegment[] = [
    { id: 'n', start: { x: 0, y: 0 }, end: { x: 600, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'e', start: { x: 600, y: 0 }, end: { x: 600, y: 300 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 's', start: { x: 600, y: 300 }, end: { x: 0, y: 300 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'w', start: { x: 0, y: 300 }, end: { x: 0, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'part', start: { x: 300, y: 0 }, end: { x: 300, y: 300 }, kind: 'inner', thicknessMeters: 0.11, showDimension: true },
  ];
  const rooms = detectClosedRooms(walls, pxPerMeter);
  assert.equal(rooms.length, 2);
  const leftRoom = rooms.find((r) => r.centroid.x < 300)!;
  const rightRoom = rooms.find((r) => r.centroid.x > 300)!;

  // Case 1: Only left room tagged HVAC Yes -> right neighbor is Untagged
  const spans1 = analyzeInnerPartitionHvac(walls, rooms, { [leftRoom.id]: true }, pxPerMeter);
  assert.equal(spans1.length, 1);
  assert.equal(spans1[0].status, 'one-yes-one-untagged');
  assert.equal(spans1[0].hasTaggedSide, true);
  assert.equal(getPartitionHvacBadgeLabel(spans1[0]), 'HVAC: 1 Yes · 1 Untagged');
  assert.equal(getPartitionHvacBadgeLabel(spans1[0], leftRoom.id), 'Other: Untagged');
  assert.equal(getPartitionHvacBadgeLabel(spans1[0], rightRoom.id), 'Other: HVAC Yes');

  // Case 2: Both rooms tagged HVAC Yes
  const spans2 = analyzeInnerPartitionHvac(
    walls,
    rooms,
    { [leftRoom.id]: true, [rightRoom.id]: true },
    pxPerMeter
  );
  assert.equal(spans2[0].status, 'both-yes');
  assert.equal(getPartitionHvacBadgeLabel(spans2[0]), 'Both HVAC: Yes');
  assert.equal(getPartitionHvacBadgeLabel(spans2[0], leftRoom.id), 'Other: HVAC Yes');

  // Case 3: Left room HVAC Yes, Right room HVAC No
  const tags3 = { [leftRoom.id]: true, [rightRoom.id]: false };
  const spans3 = analyzeInnerPartitionHvac(walls, rooms, tags3, pxPerMeter);
  assert.equal(spans3[0].status, 'one-yes-one-no');
  assert.equal(getPartitionHvacBadgeLabel(spans3[0], leftRoom.id), 'Other: No HVAC');
  assert.equal(getPartitionHvacBadgeLabel(spans3[0], rightRoom.id), 'Other: HVAC Yes');

  // Schedule rows expose neighbor HVAC metadata
  const labels: PlanLabel[] = [
    { id: 'l1', position: leftRoom.centroid, text: 'Office', source: 'manual', kind: 'room' },
    { id: 'l2', position: rightRoom.centroid, text: 'Storage', source: 'manual', kind: 'room' },
  ];
  const rows = buildRoomScheduleRows(rooms, labels, 'm', [], [], pxPerMeter, walls, [], 0, tags3);
  const officeRow = rows.find((r) => r.label === 'Office')!;
  assert.equal(officeRow.hvac, true);
  assert.equal(officeRow.hvacNeighbors?.length, 1);
  assert.equal(officeRow.hvacNeighbors?.[0].neighborLabel, 'Storage');
  assert.equal(officeRow.hvacNeighbors?.[0].neighborHvac, false);

  // SVG export includes active floor name & HVAC badges
  const svg = buildDrawingSvg({
    width: 800,
    height: 600,
    walls,
    labels,
    calibration: { isCalibrated: true, pxPerMeter, unit: 'm', locked: true },
    layers: {
      showUnderlay: false,
      underlayOpacity: 0.4,
      showGrid: false,
      showOuterWalls: true,
      showInnerWalls: true,
      showOpenings: true,
      showDimensions: true,
      showRoomLabels: true,
      showManualLabels: true,
      showWallThickness: true,
      showHvacOverlay: true,
      snapEnabled: true,
      snapToGrid: false,
      snapToEndpoints: true,
      autoWeldCorners: true,
      orthoLock: true,
    },
    includeUnderlay: false,
    roomHvacTags: tags3,
    floorName: '1st Floor',
  });
  assert.ok(svg.includes('1st Floor'));
  assert.ok(svg.includes('stroke="#D97706"') || svg.includes('stroke="#EA580C"') || svg.includes('stroke="#059669"'));
  assert.ok(!svg.includes('HVAC: YES'));
  assert.ok(!svg.includes('HVAC: NO'));
  assert.ok(!svg.includes('HVAC: 1 Yes · 1 No'));
  assert.ok(!svg.includes('Untagged'));
});

test('analyzeInnerPartitionHvac splits long inner partitions at T-junctions', () => {
  const pxPerMeter = 100;
  // Left room spans full height; right side split into top & bottom rooms by horizontal partition
  const walls: WallSegment[] = [
    { id: 'n', start: { x: 0, y: 0 }, end: { x: 600, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'e', start: { x: 600, y: 0 }, end: { x: 600, y: 400 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 's', start: { x: 600, y: 400 }, end: { x: 0, y: 400 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'w', start: { x: 0, y: 400 }, end: { x: 0, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'vpart', start: { x: 300, y: 0 }, end: { x: 300, y: 400 }, kind: 'inner', thicknessMeters: 0.11, showDimension: true },
    { id: 'hpart', start: { x: 300, y: 200 }, end: { x: 600, y: 200 }, kind: 'inner', thicknessMeters: 0.11, showDimension: true },
  ];
  const rooms = detectClosedRooms(walls, pxPerMeter);
  assert.equal(rooms.length, 3);
  const left = rooms.find((r) => r.centroid.x < 300)!;
  const topRight = rooms.find((r) => r.centroid.x > 300 && r.centroid.y < 200)!;

  const spans = analyzeInnerPartitionHvac(
    walls,
    rooms,
    { [left.id]: true, [topRight.id]: true },
    pxPerMeter
  );
  const vSpans = spans.filter((s) => s.wallId === 'vpart');
  assert.equal(vSpans.length, 2);
  const statuses = new Set(vSpans.map((s) => s.status));
  assert.ok(statuses.has('both-yes'));
  assert.ok(statuses.has('one-yes-one-untagged'));
});

test('copyFloorElements clones walls and openings with independent IDs and remapped wallIds', () => {
  let seq = 0;
  const makeId = (prefix: string) => `${prefix}-copy-${++seq}`;
  const sourceWalls: WallSegment[] = [
    { id: 'w-out-1', start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 'w-in-1', start: { x: 200, y: 0 }, end: { x: 200, y: 300 }, kind: 'inner', thicknessMeters: 0.11, showDimension: true },
  ];
  const sourceOpenings: WallOpening[] = [
    { id: 'win-1', wallId: 'w-out-1', kind: 'window', t: 0.5, widthMeters: 1.5, heightMeters: 1.2, sillHeightMeters: 0.9, swingSide: 1 },
    { id: 'door-1', wallId: 'w-in-1', kind: 'door', t: 0.5, widthMeters: 0.9, heightMeters: 2.1, sillHeightMeters: 0, swingSide: 1, doorVariant: 'single' },
  ];

  const res = copyFloorElements(
    { walls: sourceWalls, openings: sourceOpenings },
    { walls: [], openings: [] },
    {
      includeOuterWalls: true,
      includeInnerWalls: true,
      includeDoors: true,
      includeWindows: true,
      mode: 'merge',
      makeId,
    }
  );

  assert.equal(res.copiedOuterWalls, 1);
  assert.equal(res.copiedInnerWalls, 1);
  assert.equal(res.copiedDoors, 1);
  assert.equal(res.copiedWindows, 1);
  assert.equal(res.skippedOpenings, 0);

  const copiedOuter = res.walls.find((w) => w.kind === 'outer')!;
  const copiedInner = res.walls.find((w) => w.kind === 'inner')!;
  assert.notEqual(copiedOuter.id, 'w-out-1');
  assert.notEqual(copiedInner.id, 'w-in-1');

  const copiedWin = res.openings.find((o) => o.kind === 'window')!;
  const copiedDoor = res.openings.find((o) => o.kind === 'door')!;
  assert.notEqual(copiedWin.id, 'win-1');
  assert.equal(copiedWin.wallId, copiedOuter.id);
  assert.notEqual(copiedDoor.id, 'door-1');
  assert.equal(copiedDoor.wallId, copiedInner.id);

  // Mutating copied wall geometry must not affect source floor
  copiedOuter.end.x = 650;
  copiedOuter.thicknessMeters = 0.3;
  assert.equal(sourceWalls[0].end.x, 400);
  assert.equal(sourceWalls[0].thicknessMeters, 0.24);
});

test('copyFloorElements supports selective element types and matches existing target walls for openings', () => {
  let seq = 0;
  const makeId = (prefix: string) => `${prefix}-sel-${++seq}`;
  const sourceWalls: WallSegment[] = [
    { id: 's-out', start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 's-in', start: { x: 200, y: 0 }, end: { x: 200, y: 300 }, kind: 'inner', thicknessMeters: 0.11, showDimension: true },
  ];
  const sourceOpenings: WallOpening[] = [
    { id: 's-win', wallId: 's-out', kind: 'window', t: 0.4, widthMeters: 1.4, heightMeters: 1.2, sillHeightMeters: 0.9, swingSide: 1 },
    { id: 's-door', wallId: 's-in', kind: 'door', t: 0.5, widthMeters: 0.9, heightMeters: 2.1, sillHeightMeters: 0, swingSide: 1, doorVariant: 'single' },
  ];
  const targetWalls: WallSegment[] = [
    { id: 't-out', start: { x: 0, y: 6 }, end: { x: 400, y: 6 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
  ];

  // Copy only openings onto target that already has a matching outer wall (no inner wall)
  const res = copyFloorElements(
    { walls: sourceWalls, openings: sourceOpenings },
    { walls: targetWalls, openings: [] },
    {
      includeOuterWalls: false,
      includeInnerWalls: false,
      includeDoors: true,
      includeWindows: true,
      mode: 'merge',
      makeId,
    }
  );

  assert.equal(res.copiedOuterWalls, 0);
  assert.equal(res.copiedInnerWalls, 0);
  assert.equal(res.copiedWindows, 1);
  assert.equal(res.copiedDoors, 0);
  assert.equal(res.skippedOpenings, 1);
  assert.equal(res.openings[0].wallId, 't-out');
});

test('copyFloorElements replace mode removes replaced types and orphaned openings while keeping other types', () => {
  let seq = 0;
  const makeId = (prefix: string) => `${prefix}-rep-${++seq}`;
  const sourceWalls: WallSegment[] = [
    { id: 's-in', start: { x: 250, y: 0 }, end: { x: 250, y: 300 }, kind: 'inner', thicknessMeters: 0.12, showDimension: true },
  ];
  const sourceOpenings: WallOpening[] = [
    { id: 's-door', wallId: 's-in', kind: 'door', t: 0.5, widthMeters: 0.9, heightMeters: 2.1, sillHeightMeters: 0, swingSide: 1, doorVariant: 'single' },
  ];
  const targetWalls: WallSegment[] = [
    { id: 't-out', start: { x: 0, y: 0 }, end: { x: 500, y: 0 }, kind: 'outer', thicknessMeters: 0.24, showDimension: true },
    { id: 't-in-old', start: { x: 200, y: 0 }, end: { x: 200, y: 300 }, kind: 'inner', thicknessMeters: 0.11, showDimension: true },
  ];
  const targetOpenings: WallOpening[] = [
    { id: 't-win-keep', wallId: 't-out', kind: 'window', t: 0.3, widthMeters: 1.5, heightMeters: 1.2, sillHeightMeters: 0.9, swingSide: 1 },
    { id: 't-win-orphan', wallId: 't-in-old', kind: 'window', t: 0.7, widthMeters: 0.6, heightMeters: 0.6, sillHeightMeters: 1.2, swingSide: 1 },
  ];

  const res = copyFloorElements(
    { walls: sourceWalls, openings: sourceOpenings },
    { walls: targetWalls, openings: targetOpenings },
    {
      includeOuterWalls: false,
      includeInnerWalls: true,
      includeDoors: true,
      includeWindows: false,
      mode: 'replace',
      makeId,
    }
  );

  assert.equal(res.walls.length, 2);
  assert.ok(res.walls.some((w) => w.id === 't-out'));
  assert.ok(!res.walls.some((w) => w.id === 't-in-old'));
  assert.ok(res.openings.some((o) => o.id === 't-win-keep'));
  assert.ok(!res.openings.some((o) => o.id === 't-win-orphan'));
  assert.equal(res.copiedDoors, 1);
  assert.equal(res.openings.length, 2);
});

