import type { DrawingTextHint } from '../types/floorplan';

export interface SampleFloorPlanSpec {
  id: string;
  name: string;
  width: number;
  height: number;
  /** True scale of the generated sample image in px per meter */
  truePxPerMeter: number;
  /** Reference scale bar coordinates on the image */
  scaleBar: {
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    meters: number;
  };
}

export const SAMPLE_FLOOR_PLAN_SPEC: SampleFloorPlanSpec = {
  id: 'sample-apartment-01',
  name: 'Two-Bedroom Residence (Sample Plan)',
  width: 1200,
  height: 820,
  truePxPerMeter: 80, // 10m = 800px
  scaleBar: {
    startX: 200,
    startY: 755,
    endX: 1000,
    endY: 755,
    meters: 10,
  },
};

export const SAMPLE_FLOOR_PLAN_TEXT_HINTS: DrawingTextHint[] = [
  { text: 'Primary Bedroom', position: { x: 360, y: 235 } },
  { text: 'Study / Bedroom 2', position: { x: 840, y: 165 } },
  { text: 'Kitchen', position: { x: 840, y: 340 } },
  { text: 'Living & Dining', position: { x: 440, y: 560 } },
  { text: 'Bath / Entry', position: { x: 920, y: 560 } },
];

/**
 * Generates a crisp architectural blueprint raster image (PNG data URL) with known
 * real-world scale (80 px = 1.00 m) so users can trace, calibrate, auto-trace,
 * and auto-label immediately without needing to upload a file first.
 */
export function generateSampleFloorPlanDataUrl(): string {
  const { width, height, scaleBar } = SAMPLE_FLOOR_PLAN_SPEC;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Clean drafting paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural blueprint reference grid
  ctx.strokeStyle = '#F1F5F9';
  ctx.lineWidth = 1;
  for (let x = 0; x <= width; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Outer perimeter (12.0 m x 8.0 m => 960 x 640 px) from (120, 70) to (1080, 710)
  // Using thick dark structural walls (14px)
  const ox1 = 120;
  const oy1 = 70;
  const ox2 = 1080;
  const oy2 = 710;
  const outerW = 14;

  ctx.fillStyle = '#1E293B';
  // Top outer wall
  ctx.fillRect(ox1, oy1, ox2 - ox1, outerW);
  // Bottom outer wall
  ctx.fillRect(ox1, oy2 - outerW, ox2 - ox1, outerW);
  // Left outer wall
  ctx.fillRect(ox1, oy1, outerW, oy2 - oy1);
  // Right outer wall
  ctx.fillRect(ox2 - outerW, oy1, outerW, oy2 - oy1);

  // Inner partitions (7px thick) forming 5 distinct enclosed rooms
  const innerW = 7;
  ctx.fillStyle = '#334155';

  // Vertical spine partition at x = 600 (6.0 m from left) from top outer wall to y = 410
  ctx.fillRect(600 - innerW / 2, oy1 + outerW - 2, innerW, 410 - (oy1 + outerW) + 2);
  // Vertical partition separating bathroom & entry on bottom right at x = 760
  ctx.fillRect(760 - innerW / 2, 410 - 2, innerW, oy2 - outerW - 410 + 4);
  // Horizontal partition separating top bedrooms/kitchen from bottom living/bath at y = 410
  ctx.fillRect(ox1 + outerW - 2, 410 - innerW / 2, ox2 - ox1 - outerW * 2 + 4, innerW);
  // Study / Kitchen horizontal divider on right wing at y = 260
  ctx.fillRect(600 - 2, 260 - innerW / 2, ox2 - outerW - 600 + 4, innerW);

  // Architectural door swings (light dashed arc overlays)
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
  const drawDoorArc = (cx: number, cy: number, r: number, startA: number, endA: number) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, startA, endA);
    ctx.stroke();
  };
  drawDoorArc(540, 410, 44, 0, Math.PI / 2);
  drawDoorArc(760, 520, 44, Math.PI / 2, Math.PI);
  drawDoorArc(600, 330, 40, -Math.PI / 2, 0);
  ctx.setLineDash([]);

  // Subtle architectural room hints on the underlay image
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 15px "DM Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PRIMARY BEDROOM', 360, 235);
  ctx.fillText('STUDY / BEDROOM 2', 840, 165);
  ctx.fillText('KITCHEN', 840, 340);
  ctx.fillText('LIVING & DINING', 440, 560);
  ctx.fillText('BATH / ENTRY', 920, 560);

  // Calibrated Scale Bar at bottom (10.00 m = 800 px) drawn in light drafting ink (1.5px dashed)
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([12, 8]);
  ctx.beginPath();
  ctx.moveTo(scaleBar.startX, scaleBar.startY);
  ctx.lineTo(scaleBar.endX, scaleBar.endY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.moveTo(scaleBar.startX, scaleBar.startY - 8);
  ctx.lineTo(scaleBar.startX, scaleBar.startY + 8);
  ctx.moveTo(scaleBar.endX, scaleBar.endY - 8);
  ctx.lineTo(scaleBar.endX, scaleBar.endY + 8);
  const midX = (scaleBar.startX + scaleBar.endX) / 2;
  ctx.moveTo(midX, scaleBar.startY - 5);
  ctx.lineTo(midX, scaleBar.startY + 5);
  ctx.stroke();

  ctx.fillStyle = '#475569';
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.fillText('SCALE BAR: 10.00 m (5.00 m @ mid)', midX, scaleBar.startY + 24);
  ctx.font = '500 11px "JetBrains Mono", monospace';
  ctx.fillText('0 m', scaleBar.startX, scaleBar.startY - 13);
  ctx.fillText('10.00 m', scaleBar.endX, scaleBar.endY - 13);

  return canvas.toDataURL('image/png');
}
