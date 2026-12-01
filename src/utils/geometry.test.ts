import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alignWallToAxis,
  buildRoomScheduleRows,
  clampPointInsidePolygon,
  computeCalibration,
  computeDimensionMetrics,
  computeOpeningGeometry,
  computeWallGroupSnapDelta,
  containLabelBoxInPolygon,
  deleteSelectionGroup,
  detectClosedRooms,
  extractSvgTextHints,
  findWallForOpeningPlacement,
  formatDimension,
  moveManualDimension,
  moveWallGroup,
  pickCloserWallEndpoint,
  pixelsToMeters,
  pointInPolygon,
  positionDimensionEndpoint,
  positionWallPoint,
  rescaleDimensionsForCalibration,
  rescaleGeometryForCalibration,
  resizeWallToLength,
  resolveRoomNameFromDrawing,
  selectItemsInMarqueeBox,
  snapPoint,
  splitWallAtMidpoint,
} from './geometry';
import { buildPdfFromJpeg } from './exportDrawing';
import type {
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
  assert.equal(loungeRow.areaFormatted, '36.0 m²');
  assert.equal(loungeRow.dimensionsFormatted, '6.00 × 6.00 m');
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




