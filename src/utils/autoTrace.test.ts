import test from 'node:test';
import assert from 'node:assert/strict';
import { traceWallsFromImageData } from './autoTrace';

function createBlankBuffer(width: number, height: number) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = 255;
    data[i * 4 + 1] = 255;
    data[i * 4 + 2] = 255;
    data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}

function drawRectWall(
  buf: { width: number; height: number; data: Uint8ClampedArray },
  x1: number,
  y1: number,
  x2: number,
  y2: number
) {
  for (let y = Math.max(0, y1); y <= Math.min(buf.height - 1, y2); y++) {
    for (let x = Math.max(0, x1); x <= Math.min(buf.width - 1, x2); x++) {
      const idx = (y * buf.width + x) * 4;
      buf.data[idx] = 20;
      buf.data[idx + 1] = 20;
      buf.data[idx + 2] = 20;
      buf.data[idx + 3] = 255;
    }
  }
}

test('traceWallsFromImageData extracts outer perimeter walls and inner partition', () => {
  const buf = createBlankBuffer(300, 200);
  // Thick outer box (8px walls)
  drawRectWall(buf, 20, 20, 279, 27); // top
  drawRectWall(buf, 20, 172, 279, 179); // bottom
  drawRectWall(buf, 20, 20, 27, 179); // left
  drawRectWall(buf, 272, 20, 279, 179); // right
  // Thin inner partition (3px wall)
  drawRectWall(buf, 148, 28, 150, 171);

  const walls = traceWallsFromImageData(buf, { minWallLengthPx: 30 });
  const outer = walls.filter((w) => w.kind === 'outer');
  const inner = walls.filter((w) => w.kind === 'inner');

  assert.ok(outer.length >= 4, `Expected at least 4 outer walls, got ${outer.length}`);
  assert.ok(inner.length >= 1, `Expected at least 1 inner partition, got ${inner.length}`);
});
