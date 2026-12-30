import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOpeningClipboard,
  buildOpeningDimensionChoices,
  buildOpeningGroups,
  buildWallSectionClipboard,
  cutGapInWall,
  findCutCandidateWall,
  formatDecimalUpTo3,
  formatUnitDecimal,
  getOpeningDimensionSignature,
  instantiateOpeningClipboard,
  instantiateWallSectionClipboard,
  resolveOpeningGroupCodeMap,
  splitWallAtParameter,
} from './wallOpsAndGroups';
import type { OpeningPreset, WallOpening, WallSegment } from '../types/floorplan';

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
    thicknessMeters: kind === 'outer' ? 0.24 : 0.11,
    showDimension: true,
  };
}

function makeOpening(
  id: string,
  wallId: string,
  t: number,
  kind: 'door' | 'window',
  widthMeters: number,
  heightMeters?: number,
  sillHeightMeters?: number,
  doorVariant?: 'single' | 'double'
): WallOpening {
  return {
    id,
    wallId,
    t,
    kind,
    widthMeters,
    heightMeters,
    sillHeightMeters,
    swingSide: 1,
    doorVariant,
  };
}

test('splitWallAtParameter splits wall and re-hosts openings accurately', () => {
  const wall = makeWall('w1', 0, 0, 600, 0, 'outer');
  const dLeft = makeOpening('d1', 'w1', 0.2, 'door', 0.9, 2.1);
  const wRight = makeOpening('win1', 'w1', 0.8, 'window', 1.2, 1.2, 0.9);
  const other = makeOpening('other', 'w2', 0.5, 'door', 0.9, 2.1);

  const res = splitWallAtParameter(
    wall,
    [dLeft, wRight, other],
    0.5,
    'wa',
    'wb',
    100
  );

  assert.equal(res.segments.length, 2);
  assert.deepEqual(res.segments[0].end, { x: 300, y: 0 });
  assert.deepEqual(res.segments[1].start, { x: 300, y: 0 });
  assert.equal(res.removedOpenings, 0);

  const movedLeft = res.openings.find((o) => o.id === 'd1');
  const movedRight = res.openings.find((o) => o.id === 'win1');
  assert.equal(movedLeft?.wallId, 'wa');
  assert.ok(Math.abs((movedLeft?.t ?? 0) - 0.4) < 0.01);
  assert.equal(movedRight?.wallId, 'wb');
  assert.ok(Math.abs((movedRight?.t ?? 0) - 0.6) < 0.01);
  assert.equal(res.openings.find((o) => o.id === 'other')?.wallId, 'w2');
});

test('splitWallAtParameter removes opening when split slices directly through it', () => {
  const wall = makeWall('w1', 0, 0, 400, 0, 'inner');
  const door = makeOpening('d1', 'w1', 0.5, 'door', 0.9, 2.1);
  const res = splitWallAtParameter(wall, [door], 0.5, 'wa', 'wb', 100);
  assert.equal(res.segments.length, 2);
  assert.equal(res.removedOpenings, 1);
  assert.equal(res.openings.length, 0);
});

test('cutGapInWall removes center gap, drops intersected opening, and preserves outer openings', () => {
  const wall = makeWall('w1', 0, 0, 1000, 0, 'outer');
  const opLeft = makeOpening('opL', 'w1', 0.15, 'window', 0.9, 1.2, 0.9);
  const opMid = makeOpening('opM', 'w1', 0.5, 'door', 0.9, 2.1);
  const opRight = makeOpening('opR', 'w1', 0.85, 'window', 0.9, 1.2, 0.9);

  const res = cutGapInWall(wall, [opLeft, opMid, opRight], 0.4, 0.6, 'wl', 'wr', 100);
  assert.equal(res.segments.length, 2);
  assert.equal(res.segments[0].id, 'wl');
  assert.deepEqual(res.segments[0].end, { x: 400, y: 0 });
  assert.equal(res.segments[1].id, 'wr');
  assert.deepEqual(res.segments[1].start, { x: 600, y: 0 });
  assert.ok(Math.abs(res.gapMeters - 2.0) < 0.01);
  assert.equal(res.removedOpenings, 1);
  assert.equal(res.openings.length, 2);
  assert.equal(res.openings[0].wallId, 'wl');
  assert.equal(res.openings[1].wallId, 'wr');
});

test('findCutCandidateWall respects outer and inner wall filters', () => {
  const outer = makeWall('ow', 0, 0, 400, 0, 'outer');
  const inner = makeWall('iw', 0, 4, 400, 4, 'inner');
  assert.equal(findCutCandidateWall({ x: 200, y: 2 }, [outer, inner], 'inner', 20)?.wall.id, 'iw');
  assert.equal(findCutCandidateWall({ x: 200, y: 2 }, [outer, inner], 'outer', 20)?.wall.id, 'ow');
});

test('buildOpeningGroups auto-groups identical dimensions and respects custom code overrides', () => {
  const ops: WallOpening[] = [
    makeOpening('d1', 'w1', 0.2, 'door', 0.9, 2.1, 0, 'single'),
    makeOpening('d2', 'w1', 0.5, 'door', 0.9, 2.1, 0, 'single'),
    makeOpening('d3', 'w2', 0.3, 'door', 1.5, 2.1, 0, 'double'),
    makeOpening('win1', 'w3', 0.25, 'window', 1.2, 1.2, 0.9),
    makeOpening('win2', 'w3', 0.75, 'window', 1.2, 1.2, 0.9),
  ];

  const groups = buildOpeningGroups(ops);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].code, 'D1'); // wider double door 1.5m
  assert.equal(groups[0].count, 1);
  assert.equal(groups[1].code, 'D2'); // single door 0.9m
  assert.equal(groups[1].count, 2);
  assert.equal(groups[2].code, 'W1'); // window 1.2m
  assert.equal(groups[2].count, 2);

  const d2Sig = getOpeningDimensionSignature(ops[0]);
  const customized = buildOpeningGroups(ops, { [d2Sig]: 'MD' });
  assert.equal(customized[1].code, 'MD');
  assert.equal(customized[1].isCustomCode, true);

  const codeMap = resolveOpeningGroupCodeMap(ops, { [d2Sig]: 'MD' });
  assert.equal(codeMap.get('d1'), 'MD');
  assert.equal(codeMap.get('d2'), 'MD');
  assert.equal(codeMap.get('win1'), 'W1');
});

test('clipboard payloads copy and instantiate walls with hosted openings and opening templates cleanly', () => {
  const w1 = makeWall('w1', 100, 100, 500, 100, 'outer');
  const w2 = makeWall('w2', 500, 100, 500, 400, 'inner');
  const op1 = makeOpening('op1', 'w1', 0.5, 'window', 1.2, 1.2, 0.9);
  const op2 = makeOpening('op2', 'w2', 0.4, 'door', 0.9, 2.1, 0, 'single');

  const section = buildWallSectionClipboard([w1, w2], [op1, op2], ['w1', 'w2'], 'Ground Floor');
  assert.ok(section);
  assert.equal(section.walls.length, 2);
  assert.equal(section.openings.length, 2);

  let seq = 0;
  const makeId = (p: string) => `${p}-${++seq}`;
  const pasted = instantiateWallSectionClipboard(section, { x: 400, y: 350 }, makeId);
  assert.equal(pasted.walls.length, 2);
  assert.equal(pasted.openings.length, 2);
  assert.notEqual(pasted.walls[0].id, 'w1');
  assert.equal(pasted.openings[0].wallId, pasted.walls[0].id);
  assert.equal(pasted.openings[1].wallId, pasted.walls[1].id);
  assert.equal(pasted.openings[0].widthMeters, 1.2);
  assert.equal(pasted.openings[1].kind, 'door');

  const opClip = buildOpeningClipboard(op2, 'D1');
  const pastedOp = instantiateOpeningClipboard(opClip, 'new-wall', 0.65, makeId);
  assert.equal(pastedOp.wallId, 'new-wall');
  assert.equal(pastedOp.t, 0.65);
  assert.equal(pastedOp.widthMeters, 0.9);
  assert.equal(pastedOp.kind, 'door');
});

test('formatDecimalUpTo3 and formatUnitDecimal preserve up to 3 decimals without trailing zeros or -0', () => {
  assert.equal(formatDecimalUpTo3(1.275), '1.275');
  assert.equal(formatDecimalUpTo3(1.25), '1.25');
  assert.equal(formatDecimalUpTo3(0.9), '0.9');
  assert.equal(formatDecimalUpTo3(2.0), '2');
  assert.equal(formatDecimalUpTo3(-0), '0');
  assert.equal(formatDecimalUpTo3(1.2344), '1.234');
  assert.equal(formatUnitDecimal(0.925, 'cm'), '92.5');
  assert.equal(formatUnitDecimal(1.275, 'm'), '1.275');
  assert.equal(formatUnitDecimal(0.9, 'mm'), '900');
});

test('buildOpeningGroups merges manually assigned mixed-size openings and keeps unassigned auto-grouped', () => {
  const ops: WallOpening[] = [
    { ...makeOpening('w1', 'wall1', 0.2, 'window', 0.9, 1.2, 0.9), manualGroupCode: 'CW1' },
    { ...makeOpening('w2', 'wall1', 0.5, 'window', 1.275, 1.45, 0.85), manualGroupCode: 'CW1' },
    { ...makeOpening('w3', 'wall1', 0.8, 'window', 0.9, 1.2, 0.9), manualGroupCode: 'CW1' },
    makeOpening('w4', 'wall2', 0.3, 'window', 1.5, 1.2, 0.9),
    makeOpening('w5', 'wall2', 0.7, 'window', 1.5, 1.2, 0.9),
  ];

  const groups = buildOpeningGroups(ops);
  assert.equal(groups.length, 2);

  const manual = groups.find((g) => g.code === 'CW1');
  assert.ok(manual);
  assert.equal(manual.isManualGroup, true);
  assert.equal(manual.count, 3);
  assert.equal(manual.distinctSizes?.length, 2);
  assert.equal(manual.distinctSizes?.[0].widthMeters, 1.275);
  assert.equal(manual.distinctSizes?.[0].count, 1);
  assert.equal(manual.distinctSizes?.[1].widthMeters, 0.9);
  assert.equal(manual.distinctSizes?.[1].count, 2);

  const auto = groups.find((g) => !g.isManualGroup);
  assert.ok(auto);
  assert.equal(auto.code, 'W1');
  assert.equal(auto.count, 2);
  assert.equal(auto.widthMeters, 1.5);

  const codeMap = resolveOpeningGroupCodeMap(ops);
  assert.equal(codeMap.get('w1'), 'CW1');
  assert.equal(codeMap.get('w2'), 'CW1');
  assert.equal(codeMap.get('w4'), 'W1');
});

test('buildOpeningDimensionChoices expands presets and mixed-size manual groups for the requested kind only', () => {
  const ops: WallOpening[] = [
    { ...makeOpening('w1', 'wall1', 0.2, 'window', 0.925, 1.2, 0.9), manualGroupCode: 'FACADE' },
    { ...makeOpening('w2', 'wall1', 0.6, 'window', 1.65, 1.4, 0.8), manualGroupCode: 'FACADE' },
    makeOpening('d1', 'wall2', 0.5, 'door', 0.9, 2.1, 0, 'single'),
  ];
  const groups = buildOpeningGroups(ops);
  const presets: OpeningPreset[] = [
    {
      id: 'p1',
      code: 'WIN-STD',
      kind: 'window',
      widthMeters: 1.275,
      heightMeters: 1.35,
      sillHeightMeters: 0.9,
    },
    {
      id: 'p2',
      code: 'DR-MAIN',
      kind: 'door',
      widthMeters: 1.1,
      heightMeters: 2.2,
      sillHeightMeters: 0,
      doorVariant: 'double',
    },
  ];

  const windowChoices = buildOpeningDimensionChoices('window', groups, presets, 'm');
  assert.equal(windowChoices.length, 3);
  assert.ok(windowChoices.every((c) => c.kind === 'window'));
  assert.equal(windowChoices[0].source, 'preset');
  assert.equal(windowChoices[0].code, 'WIN-STD');
  assert.equal(windowChoices[0].widthMeters, 1.275);
  assert.ok(windowChoices.some((c) => c.source === 'group' && c.code === 'FACADE' && c.widthMeters === 0.925));
  assert.ok(windowChoices.some((c) => c.source === 'group' && c.code === 'FACADE' && c.widthMeters === 1.65));

  const doorChoices = buildOpeningDimensionChoices('door', groups, presets, 'm');
  assert.equal(doorChoices.length, 2);
  assert.ok(doorChoices.every((c) => c.kind === 'door'));
});

test('clipboard helpers preserve manualGroupCode on single openings and wall sections', () => {
  const wall = makeWall('w1', 0, 0, 600, 0, 'outer');
  const op: WallOpening = {
    ...makeOpening('op1', 'w1', 0.5, 'window', 1.275, 1.3, 0.9),
    manualGroupCode: 'BAY-A',
  };

  let seq = 0;
  const makeId = (p: string) => `${p}-${++seq}`;

  const opClip = buildOpeningClipboard(op, 'BAY-A');
  assert.equal(opClip.manualGroupCode, 'BAY-A');
  const pastedOp = instantiateOpeningClipboard(opClip, 'w2', 0.4, makeId);
  assert.equal(pastedOp.manualGroupCode, 'BAY-A');
  assert.equal(pastedOp.widthMeters, 1.275);

  const section = buildWallSectionClipboard([wall], [op], ['w1'], 'Level 1');
  assert.ok(section);
  assert.equal(section.openings[0].manualGroupCode, 'BAY-A');
  const pastedSection = instantiateWallSectionClipboard(section, { x: 300, y: 200 }, makeId);
  assert.equal(pastedSection.openings[0].manualGroupCode, 'BAY-A');
  assert.equal(pastedSection.openings[0].widthMeters, 1.275);
});

test('buildOpeningGroups keeps windows and doors strictly separate even when assigned the same manual code', () => {
  const ops: WallOpening[] = [
    { ...makeOpening('d1', 'w1', 0.2, 'door', 0.9, 2.1, 0, 'single'), manualGroupCode: 'G1' },
    { ...makeOpening('d2', 'w1', 0.5, 'door', 1.1, 2.1, 0, 'single'), manualGroupCode: 'G1' },
    { ...makeOpening('win1', 'w2', 0.3, 'window', 1.2, 1.2, 0.9), manualGroupCode: 'G1' },
    { ...makeOpening('win2', 'w2', 0.7, 'window', 1.5, 1.2, 0.9), manualGroupCode: 'G1' },
  ];

  const groups = buildOpeningGroups(ops);
  assert.equal(groups.length, 2);
  const doorGrp = groups.find((g) => g.kind === 'door');
  const winGrp = groups.find((g) => g.kind === 'window');
  assert.ok(doorGrp);
  assert.ok(winGrp);
  assert.equal(doorGrp.code, 'G1');
  assert.equal(doorGrp.count, 2);
  assert.deepEqual(doorGrp.openingIds, ['d1', 'd2']);
  assert.equal(winGrp.code, 'G1');
  assert.equal(winGrp.count, 2);
  assert.deepEqual(winGrp.openingIds, ['win1', 'win2']);
  assert.notEqual(doorGrp.signature, winGrp.signature);
});

