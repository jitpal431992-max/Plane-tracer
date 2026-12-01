import type { WallKind, WallSegment } from '../types/floorplan';
import { distance } from './geometry';

export interface RasterBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

interface RawSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness: number;
  orientation: 'h' | 'v';
}

/**
 * Pure deterministic floor-plan vectorization from RGBA image data.
 * Scans horizontal and vertical dark structural wall runs, merges adjacent parallel spans
 * into centerline segments, and classifies thicker / outer-hull walls as 'outer' and interior
 * thinner partitions as 'inner'.
 */
export function traceWallsFromImageData(
  imageData: RasterBuffer,
  options?: {
    luminanceThreshold?: number;
    minWallLengthPx?: number;
    outerWallThicknessMeters?: number;
    innerWallThicknessMeters?: number;
  }
): WallSegment[] {
  const { width, height, data } = imageData;
  if (width < 16 || height < 16) return [];

  const lumThresh = options?.luminanceThreshold ?? 145;
  const minLen = options?.minWallLengthPx ?? Math.max(24, Math.round(Math.min(width, height) * 0.04));
  const outerThicknessM = options?.outerWallThicknessMeters ?? 0.24;
  const innerThicknessM = options?.innerWallThicknessMeters ?? 0.11;

  // Build binary dark mask (1 = dark ink pixel, 0 = background)
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    const alpha = data[idx + 3];
    if (alpha < 64) {
      mask[i] = 0;
      continue;
    }
    const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    mask[i] = lum < lumThresh ? 1 : 0;
  }

  // Extract horizontal spans per row
  const hSpans: Array<{ row: number; x1: number; x2: number }> = [];
  for (let y = 0; y < height; y++) {
    let runStart = -1;
    let gap = 0;
    for (let x = 0; x < width; x++) {
      const dark = mask[y * width + x] === 1;
      if (dark) {
        if (runStart === -1) runStart = x;
        gap = 0;
      } else if (runStart !== -1) {
        gap++;
        if (gap > 2) {
          const x2 = x - gap;
          if (x2 - runStart >= minLen) {
            hSpans.push({ row: y, x1: runStart, x2 });
          }
          runStart = -1;
          gap = 0;
        }
      }
    }
    if (runStart !== -1 && width - 1 - runStart >= minLen) {
      hSpans.push({ row: y, x1: runStart, x2: width - 1 });
    }
  }

  // Extract vertical spans per column
  const vSpans: Array<{ col: number; y1: number; y2: number }> = [];
  for (let x = 0; x < width; x++) {
    let runStart = -1;
    let gap = 0;
    for (let y = 0; y < height; y++) {
      const dark = mask[y * width + x] === 1;
      if (dark) {
        if (runStart === -1) runStart = y;
        gap = 0;
      } else if (runStart !== -1) {
        gap++;
        if (gap > 2) {
          const y2 = y - gap;
          if (y2 - runStart >= minLen) {
            vSpans.push({ col: x, y1: runStart, y2 });
          }
          runStart = -1;
          gap = 0;
        }
      }
    }
    if (runStart !== -1 && height - 1 - runStart >= minLen) {
      vSpans.push({ col: x, y1: runStart, y2: height - 1 });
    }
  }

  // Cluster adjacent horizontal spans into solid horizontal wall bands
  const rawWalls: RawSegment[] = [];
  const mergeHorizontalBands = () => {
    const used = new Uint8Array(hSpans.length);
    for (let i = 0; i < hSpans.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      let minRow = hSpans[i].row;
      let maxRow = hSpans[i].row;
      let minX = hSpans[i].x1;
      let maxX = hSpans[i].x2;

      let expanded = true;
      while (expanded) {
        expanded = false;
        for (let j = i + 1; j < hSpans.length; j++) {
          if (used[j]) continue;
          const s = hSpans[j];
          const overlap = Math.min(maxX, s.x2) - Math.max(minX, s.x1);
          if (s.row <= maxRow + 2 && s.row >= minRow - 2 && overlap >= minLen * 0.6) {
            used[j] = 1;
            minRow = Math.min(minRow, s.row);
            maxRow = Math.max(maxRow, s.row);
            minX = Math.min(minX, s.x1);
            maxX = Math.max(maxX, s.x2);
            expanded = true;
          }
        }
      }

      const thickness = maxRow - minRow + 1;
      // Ignore giant dark filled blocks (e.g. thick title blocks or photos)
      if (thickness <= Math.max(24, height * 0.05) && maxX - minX >= minLen) {
        const cy = (minRow + maxRow) / 2;
        rawWalls.push({
          x1: minX,
          y1: cy,
          x2: maxX,
          y2: cy,
          thickness,
          orientation: 'h',
        });
      }
    }
  };

  const mergeVerticalBands = () => {
    const used = new Uint8Array(vSpans.length);
    for (let i = 0; i < vSpans.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      let minCol = vSpans[i].col;
      let maxCol = vSpans[i].col;
      let minY = vSpans[i].y1;
      let maxY = vSpans[i].y2;

      let expanded = true;
      while (expanded) {
        expanded = false;
        for (let j = i + 1; j < vSpans.length; j++) {
          if (used[j]) continue;
          const s = vSpans[j];
          const overlap = Math.min(maxY, s.y2) - Math.max(minY, s.y1);
          if (s.col <= maxCol + 2 && s.col >= minCol - 2 && overlap >= minLen * 0.6) {
            used[j] = 1;
            minCol = Math.min(minCol, s.col);
            maxCol = Math.max(maxCol, s.col);
            minY = Math.min(minY, s.y1);
            maxY = Math.max(maxY, s.y2);
            expanded = true;
          }
        }
      }

      const thickness = maxCol - minCol + 1;
      if (thickness <= Math.max(24, width * 0.05) && maxY - minY >= minLen) {
        const cx = (minCol + maxCol) / 2;
        rawWalls.push({
          x1: cx,
          y1: minY,
          x2: cx,
          y2: maxY,
          thickness,
          orientation: 'v',
        });
      }
    }
  };

  mergeHorizontalBands();
  mergeVerticalBands();

  if (rawWalls.length === 0) return [];

  // Filter out very thin graphic lines (e.g. 1-2px scale bars or grid borders) when structural walls exist
  const maxRawThickness = Math.max(...rawWalls.map((w) => w.thickness));
  const structuralWalls =
    maxRawThickness >= 5
      ? rawWalls.filter((w) => w.thickness >= 3)
      : rawWalls;

  const activeWalls = structuralWalls.length > 0 ? structuralWalls : rawWalls;

  // Determine overall bounding box & thickness distribution to distinguish outer walls vs inner partitions
  let planMinX = Infinity;
  let planMaxX = -Infinity;
  let planMinY = Infinity;
  let planMaxY = -Infinity;
  const thicknesses = activeWalls.map((w) => w.thickness).sort((a, b) => a - b);
  const medianThickness = thicknesses[Math.floor(thicknesses.length * 0.5)] || 4;
  const maxThickness = thicknesses[thicknesses.length - 1] || medianThickness;

  for (const w of activeWalls) {
    planMinX = Math.min(planMinX, w.x1, w.x2);
    planMaxX = Math.max(planMaxX, w.x1, w.x2);
    planMinY = Math.min(planMinY, w.y1, w.y2);
    planMaxY = Math.max(planMaxY, w.y1, w.y2);
  }

  const hullMargin = Math.max(18, Math.min(width, height) * 0.03);

  // Snap endpoints & T-junctions cleanly so traced walls form closed rooms
  const snapEndpoints = (segments: RawSegment[]): WallSegment[] => {
    const result: WallSegment[] = segments.map((s, idx) => {
      const nearTop = s.orientation === 'h' && Math.abs(s.y1 - planMinY) <= hullMargin;
      const nearBottom = s.orientation === 'h' && Math.abs(s.y1 - planMaxY) <= hullMargin;
      const nearLeft = s.orientation === 'v' && Math.abs(s.x1 - planMinX) <= hullMargin;
      const nearRight = s.orientation === 'v' && Math.abs(s.x1 - planMaxX) <= hullMargin;

      const onPerimeter = nearTop || nearBottom || nearLeft || nearRight;
      const distinctlyThick =
        maxThickness > medianThickness * 1.35 && s.thickness >= (medianThickness + maxThickness) * 0.5;

      const kind: WallKind = onPerimeter || distinctlyThick ? 'outer' : 'inner';

      return {
        id: `auto-wall-${idx + 1}`,
        start: { x: s.x1, y: s.y1 },
        end: { x: s.x2, y: s.y2 },
        kind,
        thicknessMeters: kind === 'outer' ? outerThicknessM : innerThicknessM,
        showDimension: true,
      };
    });

    // Snap endpoints to nearby perpendicular wall centerlines (T-junctions and L-corners)
    const junctionTol = 20;
    for (let i = 0; i < result.length; i++) {
      const a = result[i];
      const aHoriz = Math.abs(a.start.y - a.end.y) < 1;
      for (let j = 0; j < result.length; j++) {
        if (i === j) continue;
        const b = result[j];
        const bHoriz = Math.abs(b.start.y - b.end.y) < 1;
        if (aHoriz === bHoriz) continue;

        if (aHoriz) {
          // a is horizontal at y = a.start.y; b is vertical at x = b.start.x
          const bx = b.start.x;
          const byMin = Math.min(b.start.y, b.end.y) - junctionTol;
          const byMax = Math.max(b.start.y, b.end.y) + junctionTol;
          if (a.start.y >= byMin && a.start.y <= byMax) {
            if (Math.abs(a.start.x - bx) <= junctionTol) a.start.x = bx;
            if (Math.abs(a.end.x - bx) <= junctionTol) a.end.x = bx;
          }
        } else {
          // a is vertical at x = a.start.x; b is horizontal at y = b.start.y
          const by = b.start.y;
          const bxMin = Math.min(b.start.x, b.end.x) - junctionTol;
          const bxMax = Math.max(b.start.x, b.end.x) + junctionTol;
          if (a.start.x >= bxMin && a.start.x <= bxMax) {
            if (Math.abs(a.start.y - by) <= junctionTol) a.start.y = by;
            if (Math.abs(a.end.y - by) <= junctionTol) a.end.y = by;
          }
        }
      }
    }

    // Also snap matching corners directly
    const cornerSnap = 14;
    for (let i = 0; i < result.length; i++) {
      for (let j = 0; j < result.length; j++) {
        if (i === j) continue;
        const a = result[i];
        const b = result[j];
        if (distance(a.start, b.start) <= cornerSnap) {
          const mx = (a.start.x + b.start.x) / 2;
          const my = (a.start.y + b.start.y) / 2;
          a.start = { x: mx, y: my };
          b.start = { x: mx, y: my };
        }
        if (distance(a.start, b.end) <= cornerSnap) {
          const mx = (a.start.x + b.end.x) / 2;
          const my = (a.start.y + b.end.y) / 2;
          a.start = { x: mx, y: my };
          b.end = { x: mx, y: my };
        }
        if (distance(a.end, b.end) <= cornerSnap) {
          const mx = (a.end.x + b.end.x) / 2;
          const my = (a.end.y + b.end.y) / 2;
          a.end = { x: mx, y: my };
          b.end = { x: mx, y: my };
        }
      }
    }

    return result;
  };

  return snapEndpoints(activeWalls);
}
