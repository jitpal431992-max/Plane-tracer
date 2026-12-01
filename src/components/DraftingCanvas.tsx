import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ActiveWallPoint,
  CalibrationState,
  DetectedRoom,
  DoorVariant,
  LayerSettings,
  ManualDimension,
  OpeningKind,
  PlanLabel,
  Point,
  SnapResult,
  ToolMode,
  WallLineWeights,
  WallOpening,
  WallSegment,
} from '../types/floorplan';
import {
  clampPointInsidePolygon,
  closestPointOnSegment,
  computeOpeningGeometry,
  computeWallGroupSnapDelta,
  containLabelBoxInPolygon,
  distance,
  findWallForOpeningPlacement,
  formatDimension,
  metersToPixels,
  midpoint,
  pickCloserWallEndpoint,
  pointInPolygon,
  selectItemsInMarqueeBox,
  snapPoint,
} from '../utils/geometry';

interface DraftingCanvasProps {
  underlayImage: HTMLImageElement | null;
  underlayWidth: number;
  underlayHeight: number;
  walls: WallSegment[];
  openings: WallOpening[];
  dimensions: ManualDimension[];
  labels: PlanLabel[];
  detectedRooms: DetectedRoom[];
  hoveredRoomId: string | null;
  onHoverRoom: (roomId: string | null) => void;
  calibration: CalibrationState;
  layers: LayerSettings;
  activeTool: ToolMode;
  wallLineWeights: WallLineWeights;
  defaultDoorVariant: DoorVariant;
  zoom: number;
  pan: Point;
  onChangeZoom: (zoom: number) => void;
  onChangePan: (pan: Point) => void;
  selectedWallIds: string[];
  selectedOpeningIds: string[];
  selectedLabelId: string | null;
  selectedDimensionId: string | null;
  activeWallPoint: ActiveWallPoint | null;
  onSelectGroup: (wallIds: string[], openingIds: string[]) => void;
  onToggleSelectWall: (id: string) => void;
  onToggleSelectOpening: (id: string) => void;
  onSelectLabel: (id: string | null) => void;
  onSelectDimension: (id: string | null) => void;
  onSetActiveWallPoint: (pt: ActiveWallPoint | null) => void;
  onAddWall: (start: Point, end: Point, kind: 'outer' | 'inner') => void;
  onAddOpening: (wallId: string, t: number, kind: OpeningKind) => void;
  onAddDimension: (start: Point, end: Point) => void;
  onMoveOpening: (id: string, newT: number, commit: boolean) => void;
  onMoveWallEndpoint: (
    id: string,
    endpoint: 'start' | 'end',
    newPoint: Point,
    commit: boolean
  ) => void;
  onMoveWallGroup: (
    origWalls: Array<{ id: string; start: Point; end: Point }>,
    dx: number,
    dy: number,
    commit: boolean
  ) => void;
  onMoveDimensionEndpoint: (
    id: string,
    endpoint: 'start' | 'end',
    newPoint: Point,
    commit: boolean
  ) => void;
  onMoveDimensionBody: (
    id: string,
    origStart: Point,
    origEnd: Point,
    dx: number,
    dy: number,
    commit: boolean
  ) => void;
  onMoveLabel: (id: string, newPos: Point, commit: boolean) => void;
  onAddManualLabel: (pos: Point, text: string, subtext?: string) => void;
  onUpdateLabelText: (id: string, text: string) => void;
  onCompleteCalibrationSpan: (pointA: Point, pointB: Point) => void;
  fitNonce: number;
}

export const DraftingCanvas: React.FC<DraftingCanvasProps> = ({
  underlayImage,
  underlayWidth,
  underlayHeight,
  walls,
  openings,
  dimensions,
  labels,
  detectedRooms,
  hoveredRoomId,
  onHoverRoom,
  calibration,
  layers,
  activeTool,
  wallLineWeights,
  defaultDoorVariant,
  zoom,
  pan,
  onChangeZoom,
  onChangePan,
  selectedWallIds,
  selectedOpeningIds,
  selectedLabelId,
  selectedDimensionId,
  activeWallPoint,
  onSelectGroup,
  onToggleSelectWall,
  onToggleSelectOpening,
  onSelectLabel,
  onSelectDimension,
  onSetActiveWallPoint,
  onAddWall,
  onAddOpening,
  onAddDimension,
  onMoveOpening,
  onMoveWallEndpoint,
  onMoveWallGroup,
  onMoveDimensionEndpoint,
  onMoveDimensionBody,
  onMoveLabel,
  onAddManualLabel,
  onUpdateLabelText,
  onCompleteCalibrationSpan,
  fitNonce,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Active interaction states
  const [drawStart, setDrawStart] = useState<Point | null>(null);
  const [dimStart, setDimStart] = useState<Point | null>(null);
  const dimDownPointRef = useRef<Point | null>(null);
  const [calPointA, setCalPointA] = useState<Point | null>(null);
  const [cursorWorld, setCursorWorld] = useState<Point | null>(null);
  const [snapState, setSnapState] = useState<SnapResult | null>(null);

  // Dragging state
  const [isPanning, setIsPanning] = useState(false);
  const panOriginRef = useRef<{ mouseX: number; mouseY: number; panX: number; panY: number } | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);

  const [draggingEndpoint, setDraggingEndpoint] = useState<{
    wallId: string;
    endpoint: 'start' | 'end';
    downWorld: Point;
    moved: boolean;
    keepArmedOnTap?: boolean;
  } | null>(null);
  const [draggingDimEndpoint, setDraggingDimEndpoint] = useState<{
    dimId: string;
    endpoint: 'start' | 'end';
    downWorld: Point;
    moved: boolean;
  } | null>(null);
  const [draggingDimBody, setDraggingDimBody] = useState<{
    dimId: string;
    origStart: Point;
    origEnd: Point;
    downWorld: Point;
    moved: boolean;
  } | null>(null);
  const [draggingWallGroup, setDraggingWallGroup] = useState<{
    origWalls: Array<{ id: string; start: Point; end: Point }>;
    downWorld: Point;
    moved: boolean;
  } | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<{
    start: Point;
    current: Point;
    additive: boolean;
  } | null>(null);
  const [draggingOpeningId, setDraggingOpeningId] = useState<string | null>(null);
  const [draggingLabelId, setDraggingLabelId] = useState<string | null>(null);
  const [draggingLabelRoomId, setDraggingLabelRoomId] = useState<string | null>(null);

  // Inline manual label creation / edit popover
  const [labelPrompt, setLabelPrompt] = useState<{
    worldPos: Point;
    screenPos: Point;
    editingId?: string;
    initialText: string;
  } | null>(null);
  const [labelDraftText, setLabelDraftText] = useState('');

  // Reset in-progress drawing/calibration when switching tools
  useEffect(() => {
    setDrawStart(null);
    setDimStart(null);
    dimDownPointRef.current = null;
    setCalPointA(null);
    setSnapState(null);
    setMarqueeBox(null);
  }, [activeTool]);

  // Fit plan cleanly inside viewport on mount or reset
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width < 50 || rect.height < 50) return;

    const pad = 48;
    const scaleX = (rect.width - pad * 2) / underlayWidth;
    const scaleY = (rect.height - pad * 2) / underlayHeight;
    const nextZoom = Math.max(0.25, Math.min(1.5, Math.min(scaleX, scaleY)));
    const nextPanX = (rect.width - underlayWidth * nextZoom) / 2;
    const nextPanY = (rect.height - underlayHeight * nextZoom) / 2;

    onChangeZoom(nextZoom);
    onChangePan({ x: nextPanX, y: nextPanY });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitNonce, underlayWidth, underlayHeight]);

  // Keyboard shortcuts for Space pan & Esc cancel
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !labelPrompt && document.activeElement?.tagName !== 'INPUT') {
        setSpacePressed(true);
      } else if (e.key === 'Escape') {
        setDrawStart(null);
        setDimStart(null);
        dimDownPointRef.current = null;
        setCalPointA(null);
        setLabelPrompt(null);
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
        setIsPanning(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [labelPrompt]);

  const screenToWorld = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      return {
        x: (sx - pan.x) / zoom,
        y: (sy - pan.y) / zoom,
      };
    },
    [pan, zoom]
  );

  const worldToScreen = useCallback(
    (pt: Point): Point => ({
      x: pt.x * zoom + pan.x,
      y: pt.y * zoom + pan.y,
    }),
    [pan, zoom]
  );

  const computeSnappedWorld = useCallback(
    (
      rawWorld: Point,
      anchor: Point | null,
      excludeWallId?: string | null,
      bypassAxisLock = false
    ): SnapResult => {
      const gridPx = Math.max(8, calibration.pxPerMeter * 0.25); // 25cm drafting grid
      return snapPoint(rawWorld, walls, {
        snapToEndpoints: layers.snapToEndpoints,
        snapToGrid: bypassAxisLock ? false : layers.snapToGrid,
        orthoLock: bypassAxisLock ? false : layers.orthoLock,
        gridSizePx: gridPx,
        endpointTolerancePx: 20 / zoom,
        anchorPoint: anchor,
        excludeWallId,
      });
    },
    [calibration.pxPerMeter, layers.orthoLock, layers.snapToEndpoints, layers.snapToGrid, walls, zoom]
  );

  // Main HiDPI Canvas Render
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = container.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));

    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Drafting surround background
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(0, 0, w, h);

    // Apply world transform
    ctx.save();
    ctx.translate(pan.x, pan.y);
    ctx.scale(zoom, zoom);

    // Paper sheet surface
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(15, 23, 42, 0.08)';
    ctx.shadowBlur = 18 / zoom;
    ctx.fillRect(0, 0, underlayWidth, underlayHeight);
    ctx.shadowBlur = 0;

    // Sheet hairline border
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1 / zoom;
    ctx.strokeRect(0, 0, underlayWidth, underlayHeight);

    // Floor plan underlay image
    if (layers.showUnderlay && underlayImage) {
      ctx.save();
      ctx.globalAlpha = layers.underlayOpacity;
      ctx.drawImage(underlayImage, 0, 0, underlayWidth, underlayHeight);
      ctx.restore();
    }

    // Scaled drafting grid (1m major, 0.5m minor)
    if (layers.showGrid) {
      const meterPx = Math.max(20, calibration.pxPerMeter);
      const minorPx = meterPx / 2;
      ctx.lineWidth = 1 / zoom;

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.beginPath();
      for (let x = minorPx; x < underlayWidth; x += minorPx) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, underlayHeight);
      }
      for (let y = minorPx; y < underlayHeight; y += minorPx) {
        ctx.moveTo(0, y);
        ctx.lineTo(underlayWidth, y);
      }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(100, 116, 139, 0.22)';
      ctx.beginPath();
      for (let x = meterPx; x < underlayWidth; x += meterPx) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, underlayHeight);
      }
      for (let y = meterPx; y < underlayHeight; y += meterPx) {
        ctx.moveTo(0, y);
        ctx.lineTo(underlayWidth, y);
      }
      ctx.stroke();
    }

    // Highlight hovered closed room polygon (synced with Room Schedule table)
    const hoveredRoom = hoveredRoomId
      ? detectedRooms.find((r) => r.id === hoveredRoomId) ?? null
      : null;
    if (hoveredRoom && hoveredRoom.polygon.length >= 3) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(hoveredRoom.polygon[0].x, hoveredRoom.polygon[0].y);
      for (let i = 1; i < hoveredRoom.polygon.length; i++) {
        ctx.lineTo(hoveredRoom.polygon[i].x, hoveredRoom.polygon[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(37, 99, 235, 0.12)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.75)';
      ctx.lineWidth = 2.5 / zoom;
      ctx.stroke();
      ctx.restore();
    }

    // Calibration reference line indicator (if calibrated)
    if (calibration.isCalibrated && calibration.referenceStart && calibration.referenceEnd) {
      const a = calibration.referenceStart;
      const b = calibration.referenceEnd;
      ctx.save();
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.45)';
      ctx.lineWidth = 1.5 / zoom;
      ctx.setLineDash([6 / zoom, 4 / zoom]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Helper to draw a wall segment with crisp architectural CAD style
    const drawWall = (wall: WallSegment, isSelected: boolean) => {
      const wallWidthPx = layers.showWallThickness
        ? Math.max(
            wall.kind === 'outer' ? 5 / zoom : 2 / zoom,
            metersToPixels(wall.thicknessMeters, calibration.pxPerMeter)
          )
        : wall.kind === 'outer'
        ? 6 / zoom
        : 2.5 / zoom;

      ctx.save();
      ctx.lineCap = 'square';
      ctx.lineJoin = 'miter';

      if (isSelected) {
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.28)';
        ctx.lineWidth = wallWidthPx + 8 / zoom;
        ctx.beginPath();
        ctx.moveTo(wall.start.x, wall.start.y);
        ctx.lineTo(wall.end.x, wall.end.y);
        ctx.stroke();
      }

      if (wall.kind === 'outer') {
        // Outer wall: crisp dark outer casing + architectural dark core
        ctx.strokeStyle = isSelected ? '#1D4ED8' : '#0F172A';
        ctx.lineWidth = wallWidthPx;
        ctx.beginPath();
        ctx.moveTo(wall.start.x, wall.start.y);
        ctx.lineTo(wall.end.x, wall.end.y);
        ctx.stroke();

        // Subtle inner double-line core highlight when zoomed or thick enough
        if (wallWidthPx * zoom >= 6) {
          ctx.strokeStyle = isSelected ? '#DBEAFE' : '#E2E8F0';
          ctx.lineWidth = Math.max(1.5 / zoom, wallWidthPx * 0.28);
          ctx.beginPath();
          ctx.moveTo(wall.start.x, wall.start.y);
          ctx.lineTo(wall.end.x, wall.end.y);
          ctx.stroke();
        }
      } else {
        // Inner partition wall: clean medium-weight slate line
        ctx.strokeStyle = isSelected ? '#2563EB' : '#475569';
        ctx.lineWidth = wallWidthPx;
        ctx.beginPath();
        ctx.moveTo(wall.start.x, wall.start.y);
        ctx.lineTo(wall.end.x, wall.end.y);
        ctx.stroke();
      }

      ctx.restore();
    };

    const selectedWallSet = new Set(selectedWallIds);
    const selectedOpeningSet = new Set(selectedOpeningIds);
    const singleSelectedWallId =
      selectedWallIds.length === 1 && selectedOpeningIds.length === 0
        ? selectedWallIds[0]
        : null;

    // Draw inner walls first, then outer walls on top for clean structural junctions
    if (layers.showInnerWalls) {
      for (const w of walls) {
        if (w.kind === 'inner') drawWall(w, selectedWallSet.has(w.id));
      }
    }
    if (layers.showOuterWalls) {
      for (const w of walls) {
        if (w.kind === 'outer') drawWall(w, selectedWallSet.has(w.id));
      }
    }

    // Draw endpoint drag handles for single selected wall (or armed point)
    if (singleSelectedWallId) {
      const sel = walls.find((w) => w.id === singleSelectedWallId);
      if (sel) {
        (['start', 'end'] as const).forEach((ep) => {
          const pt = ep === 'start' ? sel.start : sel.end;
          const isArmed =
            activeWallPoint?.wallId === sel.id && activeWallPoint.endpoint === ep;
          ctx.save();
          if (isArmed) {
            ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 11 / zoom, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#D97706';
            ctx.lineWidth = 2.5 / zoom;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 6.5 / zoom, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#2563EB';
            ctx.lineWidth = 2 / zoom;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 5.5 / zoom, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        });
      }
    } else if (activeWallPoint) {
      const armedWall = walls.find((w) => w.id === activeWallPoint.wallId);
      if (armedWall) {
        const pt =
          activeWallPoint.endpoint === 'start' ? armedWall.start : armedWall.end;
        ctx.save();
        ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 11 / zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#D97706';
        ctx.lineWidth = 2.5 / zoom;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 6.5 / zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Helper to draw a Door or Window opening on a wall
    const drawOpening = (
      op: Pick<
        WallOpening,
        | 'wallId'
        | 't'
        | 'kind'
        | 'widthMeters'
        | 'swingSide'
        | 'doorVariant'
        | 'hingeEnd'
        | 'rotationDeg'
      >,
      isSelected: boolean,
      isPreview = false
    ) => {
      const wall = walls.find((w) => w.id === op.wallId);
      if (!wall) return;
      if (wall.kind === 'outer' && !layers.showOuterWalls) return;
      if (wall.kind === 'inner' && !layers.showInnerWalls) return;

      const geom = computeOpeningGeometry(op, wall, calibration.pxPerMeter);
      if (!geom) return;

      const wallPx = layers.showWallThickness
        ? Math.max(
            wall.kind === 'outer' ? 5 / zoom : 2 / zoom,
            metersToPixels(wall.thicknessMeters, calibration.pxPerMeter)
          )
        : wall.kind === 'outer'
        ? 6 / zoom
        : 2.5 / zoom;

      ctx.save();
      if (isPreview) ctx.globalAlpha = 0.72;

      // Selection halo
      if (isSelected) {
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.35)';
        ctx.lineWidth = wallPx + 10 / zoom;
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.moveTo(geom.p1.x, geom.p1.y);
        ctx.lineTo(geom.p2.x, geom.p2.y);
        ctx.stroke();
      }

      // Clear wall opening gap along the wall axis
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = wallPx + 2.5 / zoom;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(geom.gapP1.x, geom.gapP1.y);
      ctx.lineTo(geom.gapP2.x, geom.gapP2.y);
      ctx.stroke();

      if (op.kind === 'door') {
        // Door jamb ticks
        ctx.strokeStyle = isSelected ? '#2563EB' : '#0F172A';
        ctx.lineWidth = 2 / zoom;
        const jambHalf = wallPx * 0.55;
        for (const pt of [geom.p1, geom.p2]) {
          ctx.beginPath();
          ctx.moveTo(pt.x - geom.uy * jambHalf, pt.y + geom.ux * jambHalf);
          ctx.lineTo(pt.x + geom.uy * jambHalf, pt.y - geom.ux * jambHalf);
          ctx.stroke();
        }

        // Render single or double door leaves & 90-deg swing arcs
        for (const leaf of geom.leaves) {
          ctx.strokeStyle = isSelected ? '#2563EB' : '#0F172A';
          ctx.lineWidth = 2.2 / zoom;
          ctx.beginPath();
          ctx.moveTo(leaf.hinge.x, leaf.hinge.y);
          ctx.lineTo(leaf.leafEnd.x, leaf.leafEnd.y);
          ctx.stroke();

          ctx.strokeStyle = isSelected ? '#3B82F6' : '#64748B';
          ctx.lineWidth = 1.25 / zoom;
          ctx.setLineDash([4 / zoom, 3 / zoom]);
          ctx.beginPath();
          ctx.arc(
            leaf.hinge.x,
            leaf.hinge.y,
            leaf.radius,
            leaf.startAngle,
            leaf.endAngle,
            leaf.anticlockwise
          );
          ctx.stroke();
          ctx.setLineDash([]);
        }
      } else {
        // Window sill outer lines + center glazing line
        const perpX = -geom.uy * (wallPx * 0.45);
        const perpY = geom.ux * (wallPx * 0.45);
        ctx.strokeStyle = isSelected ? '#2563EB' : '#0284C7';
        ctx.lineWidth = 1.6 / zoom;
        ctx.beginPath();
        ctx.moveTo(geom.p1.x + perpX, geom.p1.y + perpY);
        ctx.lineTo(geom.p2.x + perpX, geom.p2.y + perpY);
        ctx.moveTo(geom.p1.x - perpX, geom.p1.y - perpY);
        ctx.lineTo(geom.p2.x - perpX, geom.p2.y - perpY);
        ctx.stroke();

        // End mullions
        for (const pt of [geom.p1, geom.p2]) {
          ctx.beginPath();
          ctx.moveTo(pt.x + perpX, pt.y + perpY);
          ctx.lineTo(pt.x - perpX, pt.y - perpY);
          ctx.stroke();
        }

        // Glazing centerline
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 1.4 / zoom;
        ctx.beginPath();
        ctx.moveTo(geom.p1.x, geom.p1.y);
        ctx.lineTo(geom.p2.x, geom.p2.y);
        ctx.stroke();
      }

      ctx.restore();
    };

    if (layers.showOpenings) {
      for (const op of openings) {
        drawOpening(op, selectedOpeningSet.has(op.id));
      }
    }

    // Live Door / Window placement preview on hover
    if ((activeTool === 'door' || activeTool === 'window') && cursorWorld) {
      const defWidth =
        activeTool === 'door'
          ? defaultDoorVariant === 'double'
            ? 1.5
            : 0.9
          : 1.2;
      const placement = findWallForOpeningPlacement(
        cursorWorld,
        walls,
        defWidth,
        calibration.pxPerMeter,
        28 / zoom
      );
      if (placement) {
        drawOpening(
          {
            wallId: placement.wall.id,
            t: placement.t,
            kind: activeTool,
            widthMeters: defWidth,
            swingSide: 1,
            doorVariant: activeTool === 'door' ? defaultDoorVariant : undefined,
          },
          false,
          true
        );
      }
    }

    // Draw automatic dimension callout labels along walls
    if (layers.showDimensions && walls.length > 0) {
      let minPxX = Infinity;
      let maxPxX = -Infinity;
      let minPxY = Infinity;
      let maxPxY = -Infinity;
      for (const w of walls) {
        minPxX = Math.min(minPxX, w.start.x, w.end.x);
        maxPxX = Math.max(maxPxX, w.start.x, w.end.x);
        minPxY = Math.min(minPxY, w.start.y, w.end.y);
        maxPxY = Math.max(maxPxY, w.start.y, w.end.y);
      }
      const planCenter = {
        x: (minPxX + maxPxX) / 2,
        y: (minPxY + maxPxY) / 2,
      };

      for (const wall of walls) {
        if (wall.kind === 'outer' && !layers.showOuterWalls) continue;
        if (wall.kind === 'inner' && !layers.showInnerWalls) continue;
        if (!wall.showDimension) continue;

        const lenPx = distance(wall.start, wall.end);
        if (lenPx * zoom < 28) continue;

        const mid = midpoint(wall.start, wall.end);
        const dx = wall.end.x - wall.start.x;
        const dy = wall.end.y - wall.start.y;
        const angle = Math.atan2(dy, dx);
        let nx = -Math.sin(angle);
        let ny = Math.cos(angle);

        // Push outer wall dimension labels outward away from plan center
        if (wall.kind === 'outer') {
          const toOutX = mid.x - planCenter.x;
          const toOutY = mid.y - planCenter.y;
          if (nx * toOutX + ny * toOutY < 0) {
            nx = -nx;
            ny = -ny;
          }
        }

        const offset = (wall.kind === 'outer' ? 24 : 15) / zoom;
        const lx = mid.x + nx * offset;
        const ly = mid.y + ny * offset;

        const dimText = formatDimension(
          lenPx,
          calibration.pxPerMeter,
          calibration.unit,
          calibration.isCalibrated
        );
        const fullText = wall.customLabel ? `${wall.customLabel} · ${dimText}` : dimText;

        ctx.save();
        ctx.font = `600 ${11 / zoom}px "JetBrains Mono", monospace`;
        const metrics = ctx.measureText(fullText);
        const padX = 5 / zoom;
        const boxW = metrics.width + padX * 2;
        const boxH = 16 / zoom;

        ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
        ctx.strokeStyle = selectedWallSet.has(wall.id) ? '#2563EB' : '#CBD5E1';
        ctx.lineWidth = 1 / zoom;
        ctx.beginPath();
        ctx.roundRect(lx - boxW / 2, ly - boxH / 2, boxW, boxH, 3 / zoom);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = selectedWallSet.has(wall.id) ? '#1D4ED8' : '#0F172A';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(fullText, lx, ly + 0.5 / zoom);
        ctx.restore();
      }
    }

    // Draw Room & Manual Labels (contained strictly within their enclosing room)
    for (const lbl of labels) {
      if (lbl.source === 'auto' && !layers.showRoomLabels) continue;
      if (lbl.source === 'manual' && !layers.showManualLabels) continue;

      const containingRoom =
        detectedRooms.find((r) => pointInPolygon(lbl.position, r.polygon)) ??
        (lbl.kind === 'room' && detectedRooms.length > 0
          ? detectedRooms.reduce((best, r) =>
              distance(lbl.position, r.centroid) <
              distance(lbl.position, best.centroid)
                ? r
                : best
            )
          : undefined);

      const isSelected = lbl.id === selectedLabelId;
      const isRoomHovered =
        Boolean(hoveredRoom) &&
        (containingRoom
          ? containingRoom.id === hoveredRoom!.id
          : pointInPolygon(lbl.position, hoveredRoom!.polygon));

      const baseFontSize = (lbl.fontSize ?? 13) / zoom;
      const baseSubSize = 10.5 / zoom;

      ctx.save();
      ctx.font = `700 ${baseFontSize}px "Plus Jakarta Sans", sans-serif`;
      const rawTitleW = ctx.measureText(lbl.text).width;
      ctx.font = `500 ${baseSubSize}px "JetBrains Mono", monospace`;
      const rawSubW = lbl.subtext ? ctx.measureText(lbl.subtext).width : 0;

      const rawBoxW = Math.max(rawTitleW, rawSubW) + 16 / zoom;
      const rawBoxH = (lbl.subtext ? 34 : 22) / zoom;

      let drawCenter = lbl.position;
      let scale = 1;
      if (containingRoom) {
        const contained = containLabelBoxInPolygon(
          lbl.position,
          rawBoxW,
          rawBoxH,
          containingRoom.polygon,
          6 / zoom
        );
        drawCenter = contained.center;
        scale = contained.scale;
      }

      const fontSize = baseFontSize * scale;
      const subSize = baseSubSize * scale;
      const boxW = rawBoxW * scale;
      const boxH = rawBoxH * scale;
      const topY = drawCenter.y - boxH / 2;

      if (containingRoom) {
        ctx.beginPath();
        containingRoom.polygon.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.closePath();
        ctx.clip();
      }

      ctx.fillStyle =
        isSelected || isRoomHovered
          ? 'rgba(219, 234, 254, 0.96)'
          : 'rgba(255, 255, 255, 0.9)';
      ctx.strokeStyle =
        isSelected || isRoomHovered ? '#2563EB' : 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = (isSelected || isRoomHovered ? 1.8 : 1) / zoom;
      ctx.beginPath();
      ctx.roundRect(drawCenter.x - boxW / 2, topY, boxW, boxH, (4 * scale) / zoom);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isRoomHovered ? '#1E3A8A' : '#0F172A';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(
        lbl.text,
        drawCenter.x,
        lbl.subtext ? drawCenter.y - (7 * scale) / zoom : drawCenter.y
      );

      if (lbl.subtext) {
        ctx.fillStyle = isRoomHovered ? '#1D4ED8' : '#475569';
        ctx.font = `500 ${subSize}px "JetBrains Mono", monospace`;
        ctx.fillText(lbl.subtext, drawCenter.x, drawCenter.y + (8 * scale) / zoom);
      }

      ctx.restore();
    }

    // Live wall rubber-band preview
    if (
      (activeTool === 'outer-wall' || activeTool === 'inner-wall') &&
      drawStart &&
      cursorWorld
    ) {
      const target = snapState ? snapState.point : cursorWorld;
      const isOuter = activeTool === 'outer-wall';
      const thicknessM = isOuter
        ? wallLineWeights.outerMm / 1000
        : wallLineWeights.innerMm / 1000;
      const previewWidth = layers.showWallThickness
        ? metersToPixels(thicknessM, calibration.pxPerMeter)
        : isOuter
        ? 6 / zoom
        : 2.5 / zoom;

      ctx.save();
      ctx.strokeStyle = isOuter ? 'rgba(15, 23, 42, 0.75)' : 'rgba(37, 99, 235, 0.8)';
      ctx.lineWidth = Math.max(2 / zoom, previewWidth);
      ctx.lineCap = 'square';
      ctx.beginPath();
      ctx.moveTo(drawStart.x, drawStart.y);
      ctx.lineTo(target.x, target.y);
      ctx.stroke();

      // Live calibrated length readout near cursor
      const lenPx = distance(drawStart, target);
      if (lenPx > 4) {
        const mid = midpoint(drawStart, target);
        const dim = formatDimension(
          lenPx,
          calibration.pxPerMeter,
          calibration.unit,
          calibration.isCalibrated
        );
        const angleDeg = Math.round(
          ((Math.atan2(target.y - drawStart.y, target.x - drawStart.x) * 180) / Math.PI + 360) %
            360
        );
        const readout = `${dim} · ${angleDeg}°`;
        ctx.font = `600 ${11 / zoom}px "JetBrains Mono", monospace`;
        const tw = ctx.measureText(readout).width + 12 / zoom;
        const th = 20 / zoom;
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.roundRect(mid.x - tw / 2, mid.y - 24 / zoom, tw, th, 4 / zoom);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(readout, mid.x, mid.y - 14 / zoom);
      }
      ctx.restore();
    }

    // Live readout while dragging an existing wall endpoint
    if (draggingEndpoint) {
      const draggedWall = walls.find((w) => w.id === draggingEndpoint.wallId);
      if (draggedWall) {
        const lenPx = distance(draggedWall.start, draggedWall.end);
        const mid = midpoint(draggedWall.start, draggedWall.end);
        const dim = formatDimension(
          lenPx,
          calibration.pxPerMeter,
          calibration.unit,
          calibration.isCalibrated
        );
        const angleDeg = Math.round(
          ((Math.atan2(
            draggedWall.end.y - draggedWall.start.y,
            draggedWall.end.x - draggedWall.start.x
          ) *
            180) /
            Math.PI +
            360) %
            360
        );
        const readout = `${dim} · ${angleDeg}°`;
        ctx.save();
        ctx.font = `600 ${11 / zoom}px "JetBrains Mono", monospace`;
        const tw = ctx.measureText(readout).width + 12 / zoom;
        const th = 20 / zoom;
        ctx.fillStyle = '#1D4ED8';
        ctx.beginPath();
        ctx.roundRect(mid.x - tw / 2, mid.y - 26 / zoom, tw, th, 4 / zoom);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(readout, mid.x, mid.y - 16 / zoom);
        ctx.restore();
      }
    }

    // Live calibration ruler preview
    if (activeTool === 'calibrate' && calPointA) {
      const target = cursorWorld ?? calPointA;
      ctx.save();
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 2 / zoom;
      ctx.beginPath();
      ctx.moveTo(calPointA.x, calPointA.y);
      ctx.lineTo(target.x, target.y);
      ctx.stroke();

      for (const p of [calPointA, target]) {
        ctx.fillStyle = '#2563EB';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.5 / zoom, 0, Math.PI * 2);
        ctx.fill();
      }

      const pxLen = distance(calPointA, target);
      const mid = midpoint(calPointA, target);
      const txt = `${pxLen.toFixed(1)} px`;
      ctx.font = `600 ${11 / zoom}px "JetBrains Mono", monospace`;
      const tw = ctx.measureText(txt).width + 12 / zoom;
      ctx.fillStyle = '#2563EB';
      ctx.beginPath();
      ctx.roundRect(mid.x - tw / 2, mid.y - 24 / zoom, tw, 18 / zoom, 4 / zoom);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, mid.x, mid.y - 15 / zoom);
      ctx.restore();
    }

    // Persisted manual dimension lines
    const drawManualDimension = (
      start: Point,
      end: Point,
      options: { isSelected?: boolean; isPreview?: boolean; label?: string } = {}
    ) => {
      const lenPx = distance(start, end);
      if (lenPx < 2) return;
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const ux = dx / lenPx;
      const uy = dy / lenPx;
      const nx = -uy;
      const ny = ux;
      const tickHalf = 8 / zoom;
      const slashHalf = 5 / zoom;

      const color = options.isSelected ? '#2563EB' : '#0F766E';
      const fillColor = options.isSelected ? '#1D4ED8' : '#0F766E';

      ctx.save();
      if (options.isPreview) ctx.globalAlpha = 0.88;

      if (options.isSelected) {
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.28)';
        ctx.lineWidth = 7 / zoom;
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
      }

      // Main measurement line
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.8 / zoom;
      if (options.isPreview) {
        ctx.setLineDash([5 / zoom, 3 / zoom]);
      }
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Architectural perpendicular witness ticks & 45-degree tick marks at both ends
      ctx.lineWidth = 1.8 / zoom;
      for (const pt of [start, end]) {
        ctx.beginPath();
        ctx.moveTo(pt.x - nx * tickHalf, pt.y - ny * tickHalf);
        ctx.lineTo(pt.x + nx * tickHalf, pt.y + ny * tickHalf);
        ctx.stroke();

        // 45-deg architectural slash tick
        const sx = (ux + nx) * 0.7071 * slashHalf;
        const sy = (uy + ny) * 0.7071 * slashHalf;
        ctx.beginPath();
        ctx.moveTo(pt.x - sx, pt.y - sy);
        ctx.lineTo(pt.x + sx, pt.y + sy);
        ctx.stroke();

        ctx.fillStyle = options.isSelected ? '#FFFFFF' : fillColor;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, (options.isSelected ? 5 : 3) / zoom, 0, Math.PI * 2);
        ctx.fill();
        if (options.isSelected) {
          ctx.strokeStyle = '#2563EB';
          ctx.lineWidth = 2 / zoom;
          ctx.stroke();
        }
      }

      // Centered calibrated real-world distance badge
      const mid = midpoint(start, end);
      const distText = formatDimension(
        lenPx,
        calibration.pxPerMeter,
        calibration.unit,
        calibration.isCalibrated
      );
      let badgeText = options.label ? `${options.label}: ${distText}` : distText;
      if (options.isPreview) {
        const angleDeg = Math.round(
          ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360
        );
        badgeText = `${distText} · ${angleDeg}°`;
      }

      ctx.font = `600 ${11 / zoom}px "JetBrains Mono", monospace`;
      const tw = ctx.measureText(badgeText).width + 12 / zoom;
      const th = 19 / zoom;

      ctx.fillStyle = fillColor;
      ctx.beginPath();
      ctx.roundRect(mid.x - tw / 2, mid.y - th / 2, tw, th, 4 / zoom);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, mid.x, mid.y + 0.5 / zoom);
      ctx.restore();
    };

    for (const dim of dimensions) {
      drawManualDimension(dim.start, dim.end, {
        isSelected: dim.id === selectedDimensionId,
        label: dim.label,
      });
    }

    // Live manual dimensioning preview
    if (activeTool === 'dimension' && dimStart) {
      const target = snapState ? snapState.point : cursorWorld ?? dimStart;
      if (distance(dimStart, target) <= 2) {
        ctx.save();
        ctx.fillStyle = '#0F766E';
        ctx.beginPath();
        ctx.arc(dimStart.x, dimStart.y, 4.5 / zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        drawManualDimension(dimStart, target, { isPreview: true });
      }
    }

    // Multi-selection group bounding box
    if (selectedWallIds.length + selectedOpeningIds.length > 1) {
      let minGX = Infinity;
      let maxGX = -Infinity;
      let minGY = Infinity;
      let maxGY = -Infinity;
      for (const wid of selectedWallIds) {
        const w = walls.find((item) => item.id === wid);
        if (!w) continue;
        minGX = Math.min(minGX, w.start.x, w.end.x);
        maxGX = Math.max(maxGX, w.start.x, w.end.x);
        minGY = Math.min(minGY, w.start.y, w.end.y);
        maxGY = Math.max(maxGY, w.start.y, w.end.y);
      }
      for (const oid of selectedOpeningIds) {
        const op = openings.find((item) => item.id === oid);
        const w = op ? walls.find((item) => item.id === op.wallId) : undefined;
        if (!op || !w) continue;
        const cx = w.start.x + (w.end.x - w.start.x) * op.t;
        const cy = w.start.y + (w.end.y - w.start.y) * op.t;
        const halfW = metersToPixels(op.widthMeters, calibration.pxPerMeter) / 2;
        minGX = Math.min(minGX, cx - halfW);
        maxGX = Math.max(maxGX, cx + halfW);
        minGY = Math.min(minGY, cy - halfW);
        maxGY = Math.max(maxGY, cy + halfW);
      }
      if (Number.isFinite(minGX)) {
        const pad = 14 / zoom;
        ctx.save();
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.7)';
        ctx.fillStyle = 'rgba(37, 99, 235, 0.04)';
        ctx.lineWidth = 1.5 / zoom;
        ctx.setLineDash([6 / zoom, 4 / zoom]);
        ctx.fillRect(minGX - pad, minGY - pad, maxGX - minGX + pad * 2, maxGY - minGY + pad * 2);
        ctx.strokeRect(minGX - pad, minGY - pad, maxGX - minGX + pad * 2, maxGY - minGY + pad * 2);
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // Marquee selection rectangle in Multi-Select mode
    if (marqueeBox) {
      const rx = Math.min(marqueeBox.start.x, marqueeBox.current.x);
      const ry = Math.min(marqueeBox.start.y, marqueeBox.current.y);
      const rw = Math.abs(marqueeBox.current.x - marqueeBox.start.x);
      const rh = Math.abs(marqueeBox.current.y - marqueeBox.start.y);
      ctx.save();
      ctx.fillStyle = 'rgba(37, 99, 235, 0.1)';
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 1.5 / zoom;
      ctx.setLineDash([5 / zoom, 3 / zoom]);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Live preview for armed Wall Point (Ctrl+Click target guide)
    if (activeWallPoint && !draggingEndpoint && cursorWorld) {
      const armedWall = walls.find((w) => w.id === activeWallPoint.wallId);
      if (armedWall) {
        const armedPt =
          activeWallPoint.endpoint === 'start' ? armedWall.start : armedWall.end;
        const target = snapState ? snapState.point : cursorWorld;
        ctx.save();
        ctx.strokeStyle = '#D97706';
        ctx.lineWidth = 1.6 / zoom;
        ctx.setLineDash([5 / zoom, 4 / zoom]);
        ctx.beginPath();
        ctx.moveTo(armedPt.x, armedPt.y);
        ctx.lineTo(target.x, target.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
        ctx.beginPath();
        ctx.arc(target.x, target.y, 5 / zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Snap alignment guide lines + snap indicator
    if (
      snapState &&
      snapState.snapType !== 'none' &&
      (activeTool === 'outer-wall' ||
        activeTool === 'inner-wall' ||
        activeTool === 'dimension' ||
        activeTool === 'calibrate' ||
        Boolean(draggingEndpoint) ||
        Boolean(draggingDimEndpoint) ||
        Boolean(activeWallPoint))
    ) {
      ctx.save();
      if (snapState.guideLines) {
        ctx.strokeStyle = 'rgba(14, 165, 233, 0.75)';
        ctx.lineWidth = 1.25 / zoom;
        ctx.setLineDash([5 / zoom, 4 / zoom]);
        for (const g of snapState.guideLines) {
          ctx.beginPath();
          ctx.moveTo(g.from.x, g.from.y);
          ctx.lineTo(g.to.x, g.to.y);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      ctx.strokeStyle =
        snapState.snapType === 'endpoint' || snapState.snapType === 'midpoint'
          ? '#2563EB'
          : '#0EA5E9';
      ctx.fillStyle = 'rgba(37, 99, 235, 0.18)';
      ctx.lineWidth = 1.6 / zoom;
      const r = 6 / zoom;
      if (snapState.snapType === 'endpoint') {
        ctx.strokeRect(snapState.point.x - r, snapState.point.y - r, r * 2, r * 2);
        ctx.fillRect(snapState.point.x - r, snapState.point.y - r, r * 2, r * 2);
      } else if (snapState.snapType === 'midpoint') {
        ctx.beginPath();
        ctx.moveTo(snapState.point.x, snapState.point.y - r * 1.15);
        ctx.lineTo(snapState.point.x + r * 1.15, snapState.point.y);
        ctx.lineTo(snapState.point.x, snapState.point.y + r * 1.15);
        ctx.lineTo(snapState.point.x - r * 1.15, snapState.point.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(snapState.point.x, snapState.point.y, r * 0.85, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
    ctx.restore();
  }, [
    activeTool,
    activeWallPoint,
    calPointA,
    calibration,
    cursorWorld,
    defaultDoorVariant,
    detectedRooms,
    dimStart,
    dimensions,
    draggingDimEndpoint,
    draggingEndpoint,
    drawStart,
    hoveredRoomId,
    labels,
    layers,
    marqueeBox,
    openings,
    pan,
    selectedDimensionId,
    selectedLabelId,
    selectedOpeningIds,
    selectedWallIds,
    snapState,
    underlayHeight,
    underlayImage,
    underlayWidth,
    wallLineWeights,
    walls,
    zoom,
  ]);

  const hitTestOpening = (worldPt: Point): WallOpening | null => {
    if (!layers.showOpenings) return null;
    const tol = 14 / zoom;
    for (let i = openings.length - 1; i >= 0; i--) {
      const op = openings[i];
      const wall = walls.find((w) => w.id === op.wallId);
      if (!wall) continue;
      if (wall.kind === 'outer' && !layers.showOuterWalls) continue;
      if (wall.kind === 'inner' && !layers.showInnerWalls) continue;

      const geom = computeOpeningGeometry(op, wall, calibration.pxPerMeter);
      if (geom) {
        if (closestPointOnSegment(worldPt, geom.p1, geom.p2).dist <= tol) {
          return op;
        }
        if (op.kind === 'door') {
          for (const leaf of geom.leaves) {
            if (closestPointOnSegment(worldPt, leaf.hinge, leaf.leafEnd).dist <= tol) {
              return op;
            }
          }
        }
      } else {
        const cx = wall.start.x + (wall.end.x - wall.start.x) * op.t;
        const cy = wall.start.y + (wall.end.y - wall.start.y) * op.t;
        const halfW = metersToPixels(op.widthMeters, calibration.pxPerMeter) / 2;
        if (distance(worldPt, { x: cx, y: cy }) <= Math.max(halfW + 6 / zoom, tol)) {
          return op;
        }
      }
    }
    return null;
  };

  const hitTestLabel = (worldPt: Point): PlanLabel | null => {
    for (let i = labels.length - 1; i >= 0; i--) {
      const lbl = labels[i];
      if (lbl.source === 'auto' && !layers.showRoomLabels) continue;
      if (lbl.source === 'manual' && !layers.showManualLabels) continue;
      const containingRoom = detectedRooms.find((r) =>
        pointInPolygon(lbl.position, r.polygon)
      );
      const rawBoxW = Math.max(80, lbl.text.length * 9) / zoom;
      const rawBoxH = (lbl.subtext ? 34 : 22) / zoom;
      const contained = containingRoom
        ? containLabelBoxInPolygon(
            lbl.position,
            rawBoxW,
            rawBoxH,
            containingRoom.polygon,
            6 / zoom
          )
        : { center: lbl.position, scale: 1 };
      const halfW = (rawBoxW * contained.scale) / 2;
      const halfH = (rawBoxH * contained.scale) / 2;
      if (
        Math.abs(worldPt.x - contained.center.x) <= halfW &&
        Math.abs(worldPt.y - contained.center.y) <= halfH
      ) {
        return lbl;
      }
    }
    return null;
  };

  const hitTestWall = (worldPt: Point): WallSegment | null => {
    const tol = 10 / zoom;
    let best: WallSegment | null = null;
    let bestDist = tol;
    for (const w of walls) {
      if (w.kind === 'outer' && !layers.showOuterWalls) continue;
      if (w.kind === 'inner' && !layers.showInnerWalls) continue;
      const proj = closestPointOnSegment(worldPt, w.start, w.end);
      if (proj.dist <= bestDist) {
        bestDist = proj.dist;
        best = w;
      }
    }
    return best;
  };

  const findWallEndpointNear = (
    worldPt: Point,
    tolPx: number
  ): { wall: WallSegment; endpoint: 'start' | 'end' } | null => {
    let best: { wall: WallSegment; endpoint: 'start' | 'end'; dist: number } | null = null;
    for (const w of walls) {
      if (w.kind === 'outer' && !layers.showOuterWalls) continue;
      if (w.kind === 'inner' && !layers.showInnerWalls) continue;
      const ds = distance(worldPt, w.start);
      if (ds <= tolPx && (!best || ds < best.dist)) {
        best = { wall: w, endpoint: 'start', dist: ds };
      }
      const de = distance(worldPt, w.end);
      if (de <= tolPx && (!best || de < best.dist)) {
        best = { wall: w, endpoint: 'end', dist: de };
      }
    }
    return best ? { wall: best.wall, endpoint: best.endpoint } : null;
  };

  const hitTestDimension = (worldPt: Point): ManualDimension | null => {
    const tol = 11 / zoom;
    for (let i = dimensions.length - 1; i >= 0; i--) {
      const dim = dimensions[i];
      if (closestPointOnSegment(worldPt, dim.start, dim.end).dist <= tol) {
        return dim;
      }
      const mid = midpoint(dim.start, dim.end);
      if (
        Math.abs(worldPt.x - mid.x) <= 36 / zoom &&
        Math.abs(worldPt.y - mid.y) <= 13 / zoom
      ) {
        return dim;
      }
    }
    return null;
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (labelPrompt) return;

    // Right click ends current wall polyline chain or manual dimension line
    if (e.button === 2) {
      setDrawStart(null);
      setDimStart(null);
      dimDownPointRef.current = null;
      onSetActiveWallPoint(null);
      return;
    }

    // Middle click or Pan tool or Space+click starts panning
    if (e.button === 1 || activeTool === 'pan' || spacePressed) {
      setIsPanning(true);
      panOriginRef.current = {
        mouseX: e.clientX,
        mouseY: e.clientY,
        panX: pan.x,
        panY: pan.y,
      };
      return;
    }

    if (e.button !== 0) return;

    const rawWorld = screenToWorld(e.clientX, e.clientY);

    if (activeTool === 'dimension') {
      const snapped = computeSnappedWorld(rawWorld, dimStart, null, e.ctrlKey);
      if (!dimStart) {
        setDimStart(snapped.point);
        dimDownPointRef.current = snapped.point;
      } else {
        if (distance(dimStart, snapped.point) > 3) {
          onAddDimension(dimStart, snapped.point);
          setDimStart(null);
          dimDownPointRef.current = null;
        }
      }
      return;
    }

    if (activeTool === 'calibrate') {
      const snapped = computeSnappedWorld(rawWorld, calPointA);
      if (!calPointA) {
        setCalPointA(snapped.point);
      } else {
        if (distance(calPointA, snapped.point) > 4) {
          onCompleteCalibrationSpan(calPointA, snapped.point);
          setCalPointA(null);
        }
      }
      return;
    }

    if (activeTool === 'label') {
      const rect = canvasRef.current?.getBoundingClientRect();
      const sx = rect ? e.clientX - rect.left : 200;
      const sy = rect ? e.clientY - rect.top : 200;
      setLabelDraftText('');
      setLabelPrompt({
        worldPos: rawWorld,
        screenPos: { x: sx, y: sy },
        initialText: '',
      });
      return;
    }

    if (activeTool === 'door' || activeTool === 'window') {
      const defWidth =
        activeTool === 'door'
          ? defaultDoorVariant === 'double'
            ? 1.5
            : 0.9
          : 1.2;
      const placement = findWallForOpeningPlacement(
        rawWorld,
        walls,
        defWidth,
        calibration.pxPerMeter,
        28 / zoom
      );
      if (placement) {
        onAddOpening(placement.wall.id, placement.t, activeTool);
      }
      return;
    }

    if (activeTool === 'outer-wall' || activeTool === 'inner-wall') {
      const snapped = computeSnappedWorld(rawWorld, drawStart, null, e.ctrlKey);
      if (!drawStart) {
        setDrawStart(snapped.point);
      } else {
        if (distance(drawStart, snapped.point) > 3) {
          onAddWall(
            drawStart,
            snapped.point,
            activeTool === 'outer-wall' ? 'outer' : 'inner'
          );
          setDrawStart(snapped.point);
        }
      }
      return;
    }

    // Select & Edit / Multi-Select modes
    if (activeTool === 'select' || activeTool === 'multi-select') {
      // Ctrl+Click controls wall point positioning
      if (e.ctrlKey) {
        // 1. If a wall point is already armed, Ctrl+Click positions it to the clicked target
        if (activeWallPoint) {
          const armedWall = walls.find((w) => w.id === activeWallPoint.wallId);
          if (armedWall) {
            const otherEndpoint =
              activeWallPoint.endpoint === 'start' ? armedWall.end : armedWall.start;
            const snapped = computeSnappedWorld(
              rawWorld,
              otherEndpoint,
              armedWall.id
            );
            onMoveWallEndpoint(
              armedWall.id,
              activeWallPoint.endpoint,
              snapped.point,
              true
            );
            onSetActiveWallPoint(null);
            return;
          }
        }

        // 2. Otherwise, check if Ctrl+Click hits near any wall endpoint -> arm & allow immediate drag
        const epHit = findWallEndpointNear(rawWorld, 16 / zoom);
        if (epHit) {
          onSelectGroup([epHit.wall.id], []);
          onSelectLabel(null);
          onSetActiveWallPoint({ wallId: epHit.wall.id, endpoint: epHit.endpoint });
          setDraggingEndpoint({
            wallId: epHit.wall.id,
            endpoint: epHit.endpoint,
            downWorld: rawWorld,
            moved: false,
            keepArmedOnTap: true,
          });
          return;
        }

        // 3. If a single wall is already selected and Ctrl+Click is away from endpoints -> move closer endpoint here
        if (selectedWallIds.length === 1 && selectedOpeningIds.length === 0) {
          const sel = walls.find((w) => w.id === selectedWallIds[0]);
          if (sel) {
            const ep = pickCloserWallEndpoint(sel, rawWorld);
            const other = ep === 'start' ? sel.end : sel.start;
            const snapped = computeSnappedWorld(rawWorld, other, sel.id);
            onMoveWallEndpoint(sel.id, ep, snapped.point, true);
            onSetActiveWallPoint({ wallId: sel.id, endpoint: ep });
            return;
          }
        }

        // 4. Ctrl+Click on an unselected wall segment -> select it and arm its closer endpoint
        const hitW = hitTestWall(rawWorld);
        if (hitW) {
          const ep = pickCloserWallEndpoint(hitW, rawWorld);
          onSelectGroup([hitW.id], []);
          onSelectLabel(null);
          onSetActiveWallPoint({ wallId: hitW.id, endpoint: ep });
          return;
        }

        return;
      }

      // Non-Ctrl interactions: clear armed point if clicking normally elsewhere
      if (activeWallPoint) {
        onSetActiveWallPoint(null);
      }

      // 1. Check endpoint handles of single selected wall (plain drag without Shift)
      if (!e.shiftKey && selectedWallIds.length === 1 && selectedOpeningIds.length === 0) {
        const sel = walls.find((w) => w.id === selectedWallIds[0]);
        if (sel) {
          const handleTol = 11 / zoom;
          if (distance(rawWorld, sel.start) <= handleTol) {
            setDraggingEndpoint({
              wallId: sel.id,
              endpoint: 'start',
              downWorld: rawWorld,
              moved: false,
            });
            return;
          }
          if (distance(rawWorld, sel.end) <= handleTol) {
            setDraggingEndpoint({
              wallId: sel.id,
              endpoint: 'end',
              downWorld: rawWorld,
              moved: false,
            });
            return;
          }
        }
      }

      // 1b. Check endpoint handles of selected manual dimension line
      if (!e.shiftKey && selectedDimensionId) {
        const selDim = dimensions.find((d) => d.id === selectedDimensionId);
        if (selDim) {
          const handleTol = 11 / zoom;
          if (distance(rawWorld, selDim.start) <= handleTol) {
            setDraggingDimEndpoint({
              dimId: selDim.id,
              endpoint: 'start',
              downWorld: rawWorld,
              moved: false,
            });
            return;
          }
          if (distance(rawWorld, selDim.end) <= handleTol) {
            setDraggingDimEndpoint({
              dimId: selDim.id,
              endpoint: 'end',
              downWorld: rawWorld,
              moved: false,
            });
            return;
          }
        }
      }

      // 2. Check openings (doors/windows)
      const hitOp = hitTestOpening(rawWorld);
      if (hitOp) {
        onSelectDimension(null);
        if (e.shiftKey) {
          onToggleSelectOpening(hitOp.id);
          onSelectLabel(null);
          return;
        }
        const alreadySelected = selectedOpeningIds.includes(hitOp.id);
        if (alreadySelected && selectedWallIds.length > 0) {
          // Clicking an opening that belongs to a multi-selected group drags the whole wall group
          const origWalls = walls
            .filter((w) => selectedWallIds.includes(w.id))
            .map((w) => ({ id: w.id, start: { ...w.start }, end: { ...w.end } }));
          if (origWalls.length > 0) {
            setDraggingWallGroup({ origWalls, downWorld: rawWorld, moved: false });
            return;
          }
        }
        if (activeTool === 'multi-select' && !alreadySelected) {
          onToggleSelectOpening(hitOp.id);
          onSelectLabel(null);
          return;
        }
        onSelectGroup([], [hitOp.id]);
        onSelectLabel(null);
        setDraggingOpeningId(hitOp.id);
        return;
      }

      // 2b. Check manual dimension lines (in Select & Edit mode)
      if (!e.shiftKey && activeTool === 'select') {
        const hitDim = hitTestDimension(rawWorld);
        if (hitDim) {
          onSelectDimension(hitDim.id);
          onSelectGroup([], []);
          onSelectLabel(null);
          setDraggingDimBody({
            dimId: hitDim.id,
            origStart: { ...hitDim.start },
            origEnd: { ...hitDim.end },
            downWorld: rawWorld,
            moved: false,
          });
          return;
        }
      }

      // 3. Check labels (when not Shift+Selecting)
      if (!e.shiftKey && activeTool === 'select') {
        const hitLbl = hitTestLabel(rawWorld);
        if (hitLbl) {
          onSelectLabel(hitLbl.id);
          onSelectDimension(null);
          onSelectGroup([], []);
          setDraggingLabelId(hitLbl.id);
          const room = detectedRooms.find((r) =>
            pointInPolygon(hitLbl.position, r.polygon)
          );
          setDraggingLabelRoomId(room ? room.id : null);
          return;
        }
      }

      // 4. Check walls (Shift+Click toggles multi-selection; dragging selected wall moves entire selected wall group)
      const hitW = hitTestWall(rawWorld);
      if (hitW) {
        onSelectDimension(null);
        if (e.shiftKey) {
          onToggleSelectWall(hitW.id);
          onSelectLabel(null);
          return;
        }
        const alreadySelected = selectedWallIds.includes(hitW.id);
        if (alreadySelected && selectedWallIds.length >= 1) {
          const origWalls = walls
            .filter((w) => selectedWallIds.includes(w.id))
            .map((w) => ({ id: w.id, start: { ...w.start }, end: { ...w.end } }));
          setDraggingWallGroup({ origWalls, downWorld: rawWorld, moved: false });
          return;
        }
        if (activeTool === 'multi-select') {
          const nextWallIds = [...selectedWallIds, hitW.id];
          onToggleSelectWall(hitW.id);
          onSelectLabel(null);
          const origWalls = walls
            .filter((w) => nextWallIds.includes(w.id))
            .map((w) => ({ id: w.id, start: { ...w.start }, end: { ...w.end } }));
          setDraggingWallGroup({ origWalls, downWorld: rawWorld, moved: false });
          return;
        }
        onSelectGroup([hitW.id], []);
        onSelectLabel(null);
        setDraggingWallGroup({
          origWalls: [{ id: hitW.id, start: { ...hitW.start }, end: { ...hitW.end } }],
          downWorld: rawWorld,
          moved: false,
        });
        return;
      }

      // Empty canvas click: start marquee in Multi-Select mode, or clear selection
      if (activeTool === 'multi-select') {
        setMarqueeBox({
          start: rawWorld,
          current: rawWorld,
          additive: e.shiftKey,
        });
        return;
      }

      if (!e.shiftKey) {
        onSelectGroup([], []);
        onSelectLabel(null);
        onSelectDimension(null);
      }
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isPanning && panOriginRef.current) {
      const dx = e.clientX - panOriginRef.current.mouseX;
      const dy = e.clientY - panOriginRef.current.mouseY;
      onChangePan({
        x: panOriginRef.current.panX + dx,
        y: panOriginRef.current.panY + dy,
      });
      return;
    }

    const rawWorld = screenToWorld(e.clientX, e.clientY);
    setCursorWorld(rawWorld);

    if (marqueeBox) {
      setMarqueeBox((prev) => (prev ? { ...prev, current: rawWorld } : null));
      return;
    }

    if (draggingOpeningId) {
      const op = openings.find((o) => o.id === draggingOpeningId);
      const wall = op ? walls.find((w) => w.id === op.wallId) : undefined;
      if (op && wall) {
        const wallLen = distance(wall.start, wall.end);
        const proj = closestPointOnSegment(rawWorld, wall.start, wall.end);
        const halfOp = metersToPixels(op.widthMeters, calibration.pxPerMeter) / 2;
        const minT = Math.min(0.45, halfOp / Math.max(1, wallLen));
        const maxT = Math.max(0.55, 1 - minT);
        const clampedT = Math.max(minT, Math.min(maxT, proj.t));
        onMoveOpening(op.id, clampedT, false);
      }
      return;
    }

    if (draggingEndpoint) {
      if (
        !draggingEndpoint.moved &&
        distance(rawWorld, draggingEndpoint.downWorld) < 3 / zoom
      ) {
        return;
      }
      if (!draggingEndpoint.moved) {
        setDraggingEndpoint((prev) => (prev ? { ...prev, moved: true } : null));
      }
      const wall = walls.find((w) => w.id === draggingEndpoint.wallId);
      const anchor = wall
        ? draggingEndpoint.endpoint === 'start'
          ? wall.end
          : wall.start
        : null;
      const snapped = computeSnappedWorld(
        rawWorld,
        anchor,
        draggingEndpoint.wallId
      );
      setSnapState(snapped);
      onMoveWallEndpoint(
        draggingEndpoint.wallId,
        draggingEndpoint.endpoint,
        snapped.point,
        false
      );
      return;
    }

    if (draggingWallGroup) {
      const rawDx = rawWorld.x - draggingWallGroup.downWorld.x;
      const rawDy = rawWorld.y - draggingWallGroup.downWorld.y;
      if (!draggingWallGroup.moved && Math.hypot(rawDx, rawDy) < 3 / zoom) {
        return;
      }
      if (!draggingWallGroup.moved) {
        setDraggingWallGroup((prev) => (prev ? { ...prev, moved: true } : null));
      }
      let dx = rawDx;
      let dy = rawDy;
      if (layers.snapToEndpoints) {
        const snap = computeWallGroupSnapDelta(
          walls,
          draggingWallGroup.origWalls,
          rawDx,
          rawDy,
          16 / zoom
        );
        dx = snap.dx;
        dy = snap.dy;
      }
      onMoveWallGroup(draggingWallGroup.origWalls, dx, dy, false);
      return;
    }

    if (draggingDimEndpoint) {
      if (
        !draggingDimEndpoint.moved &&
        distance(rawWorld, draggingDimEndpoint.downWorld) < 3 / zoom
      ) {
        return;
      }
      if (!draggingDimEndpoint.moved) {
        setDraggingDimEndpoint((prev) => (prev ? { ...prev, moved: true } : null));
      }
      const dim = dimensions.find((d) => d.id === draggingDimEndpoint.dimId);
      const anchor = dim
        ? draggingDimEndpoint.endpoint === 'start'
          ? dim.end
          : dim.start
        : null;
      const snapped = computeSnappedWorld(rawWorld, anchor, null, e.ctrlKey);
      setSnapState(snapped);
      onMoveDimensionEndpoint(
        draggingDimEndpoint.dimId,
        draggingDimEndpoint.endpoint,
        snapped.point,
        false
      );
      return;
    }

    if (draggingDimBody) {
      const dx = rawWorld.x - draggingDimBody.downWorld.x;
      const dy = rawWorld.y - draggingDimBody.downWorld.y;
      if (!draggingDimBody.moved && Math.hypot(dx, dy) < 3 / zoom) {
        return;
      }
      if (!draggingDimBody.moved) {
        setDraggingDimBody((prev) => (prev ? { ...prev, moved: true } : null));
      }
      onMoveDimensionBody(
        draggingDimBody.dimId,
        draggingDimBody.origStart,
        draggingDimBody.origEnd,
        dx,
        dy,
        false
      );
      return;
    }

    if (draggingLabelId) {
      const room = draggingLabelRoomId
        ? detectedRooms.find((r) => r.id === draggingLabelRoomId)
        : undefined;
      const nextPos = room
        ? clampPointInsidePolygon(rawWorld, room.polygon, 12 / zoom)
        : rawWorld;
      onMoveLabel(draggingLabelId, nextPos, false);
      return;
    }

    // Update hovered room for bidirectional highlight (table <-> drawing)
    if (detectedRooms.length > 0) {
      const hitLbl = hitTestLabel(rawWorld);
      const checkPt = hitLbl ? hitLbl.position : rawWorld;
      const matchedRoom = detectedRooms.find((r) => pointInPolygon(checkPt, r.polygon));
      const nextRoomId = matchedRoom ? matchedRoom.id : null;
      if (nextRoomId !== hoveredRoomId) {
        onHoverRoom(nextRoomId);
      }
    } else if (hoveredRoomId !== null) {
      onHoverRoom(null);
    }

    if (
      activeTool === 'outer-wall' ||
      activeTool === 'inner-wall' ||
      activeTool === 'dimension' ||
      activeTool === 'calibrate'
    ) {
      const anchor =
        activeTool === 'calibrate'
          ? calPointA
          : activeTool === 'dimension'
          ? dimStart
          : drawStart;
      setSnapState(
        computeSnappedWorld(
          rawWorld,
          anchor,
          null,
          e.ctrlKey && activeTool !== 'calibrate'
        )
      );
    } else if (activeWallPoint) {
      const armedWall = walls.find((w) => w.id === activeWallPoint.wallId);
      const anchor = armedWall
        ? activeWallPoint.endpoint === 'start'
          ? armedWall.end
          : armedWall.start
        : null;
      setSnapState(computeSnappedWorld(rawWorld, anchor, activeWallPoint.wallId));
    } else {
      setSnapState(null);
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isPanning) {
      setIsPanning(false);
      panOriginRef.current = null;
    }
    if (marqueeBox) {
      const boxDist = distance(marqueeBox.start, marqueeBox.current);
      if (boxDist > 5 / zoom) {
        const matched = selectItemsInMarqueeBox(
          walls,
          openings,
          marqueeBox.start,
          marqueeBox.current,
          {
            showOuterWalls: layers.showOuterWalls,
            showInnerWalls: layers.showInnerWalls,
            showOpenings: layers.showOpenings,
          }
        );
        if (marqueeBox.additive) {
          const nextWalls = Array.from(new Set([...selectedWallIds, ...matched.wallIds]));
          const nextOpenings = Array.from(
            new Set([...selectedOpeningIds, ...matched.openingIds])
          );
          onSelectGroup(nextWalls, nextOpenings);
        } else {
          onSelectGroup(matched.wallIds, matched.openingIds);
        }
        onSelectLabel(null);
      } else if (!marqueeBox.additive) {
        onSelectGroup([], []);
        onSelectLabel(null);
      }
      setMarqueeBox(null);
    }
    if (draggingOpeningId) {
      const rawWorld = screenToWorld(e.clientX, e.clientY);
      const op = openings.find((o) => o.id === draggingOpeningId);
      const wall = op ? walls.find((w) => w.id === op.wallId) : undefined;
      if (op && wall) {
        const wallLen = distance(wall.start, wall.end);
        const proj = closestPointOnSegment(rawWorld, wall.start, wall.end);
        const halfOp = metersToPixels(op.widthMeters, calibration.pxPerMeter) / 2;
        const minT = Math.min(0.45, halfOp / Math.max(1, wallLen));
        const maxT = Math.max(0.55, 1 - minT);
        const clampedT = Math.max(minT, Math.min(maxT, proj.t));
        onMoveOpening(op.id, clampedT, true);
      }
      setDraggingOpeningId(null);
    }
    if (draggingEndpoint) {
      if (draggingEndpoint.moved) {
        const rawWorld = screenToWorld(e.clientX, e.clientY);
        const wall = walls.find((w) => w.id === draggingEndpoint.wallId);
        const anchor = wall
          ? draggingEndpoint.endpoint === 'start'
            ? wall.end
            : wall.start
          : null;
        const snapped = computeSnappedWorld(rawWorld, anchor, draggingEndpoint.wallId);
        onMoveWallEndpoint(
          draggingEndpoint.wallId,
          draggingEndpoint.endpoint,
          snapped.point,
          true
        );
        if (draggingEndpoint.keepArmedOnTap) {
          onSetActiveWallPoint(null);
        }
      }
      setDraggingEndpoint(null);
    }
    if (draggingWallGroup) {
      if (draggingWallGroup.moved) {
        const rawWorld = screenToWorld(e.clientX, e.clientY);
        let dx = rawWorld.x - draggingWallGroup.downWorld.x;
        let dy = rawWorld.y - draggingWallGroup.downWorld.y;
        if (layers.snapToEndpoints) {
          const snap = computeWallGroupSnapDelta(
            walls,
            draggingWallGroup.origWalls,
            dx,
            dy,
            16 / zoom
          );
          dx = snap.dx;
          dy = snap.dy;
        }
        onMoveWallGroup(draggingWallGroup.origWalls, dx, dy, true);
      }
      setDraggingWallGroup(null);
    }
    if (activeTool === 'dimension' && dimStart && dimDownPointRef.current) {
      const rawWorld = screenToWorld(e.clientX, e.clientY);
      const snapped = computeSnappedWorld(rawWorld, dimStart, null, e.ctrlKey);
      if (distance(dimDownPointRef.current, snapped.point) > 10 / zoom) {
        onAddDimension(dimStart, snapped.point);
        setDimStart(null);
      }
      dimDownPointRef.current = null;
      return;
    }
    if (draggingDimEndpoint) {
      if (draggingDimEndpoint.moved) {
        const rawWorld = screenToWorld(e.clientX, e.clientY);
        const dim = dimensions.find((d) => d.id === draggingDimEndpoint.dimId);
        const anchor = dim
          ? draggingDimEndpoint.endpoint === 'start'
            ? dim.end
            : dim.start
          : null;
        const snapped = computeSnappedWorld(rawWorld, anchor, null, e.ctrlKey);
        onMoveDimensionEndpoint(
          draggingDimEndpoint.dimId,
          draggingDimEndpoint.endpoint,
          snapped.point,
          true
        );
      }
      setDraggingDimEndpoint(null);
    }
    if (draggingDimBody) {
      if (draggingDimBody.moved) {
        const rawWorld = screenToWorld(e.clientX, e.clientY);
        const dx = rawWorld.x - draggingDimBody.downWorld.x;
        const dy = rawWorld.y - draggingDimBody.downWorld.y;
        onMoveDimensionBody(
          draggingDimBody.dimId,
          draggingDimBody.origStart,
          draggingDimBody.origEnd,
          dx,
          dy,
          true
        );
      }
      setDraggingDimBody(null);
    }
    if (draggingLabelId) {
      const rawWorld = screenToWorld(e.clientX, e.clientY);
      const room = draggingLabelRoomId
        ? detectedRooms.find((r) => r.id === draggingLabelRoomId)
        : undefined;
      const nextPos = room
        ? clampPointInsidePolygon(rawWorld, room.polygon, 12 / zoom)
        : rawWorld;
      onMoveLabel(draggingLabelId, nextPos, true);
      setDraggingLabelId(null);
      setDraggingLabelRoomId(null);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (activeTool === 'outer-wall' || activeTool === 'inner-wall') {
      setDrawStart(null);
      return;
    }
    if (activeTool === 'select') {
      const rawWorld = screenToWorld(e.clientX, e.clientY);
      const hitLbl = hitTestLabel(rawWorld);
      if (hitLbl) {
        const screenPos = worldToScreen(hitLbl.position);
        setLabelDraftText(hitLbl.text);
        setLabelPrompt({
          worldPos: hitLbl.position,
          screenPos,
          editingId: hitLbl.id,
          initialText: hitLbl.text,
        });
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const nextZoom = Math.max(0.2, Math.min(4.0, zoom * factor));
    const scaleChange = nextZoom / zoom;
    const nextPanX = mx - (mx - pan.x) * scaleChange;
    const nextPanY = my - (my - pan.y) * scaleChange;

    onChangeZoom(nextZoom);
    onChangePan({ x: nextPanX, y: nextPanY });
  };

  const handleSubmitLabelPrompt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!labelPrompt) return;
    const trimmed = labelDraftText.trim();
    if (trimmed) {
      if (labelPrompt.editingId) {
        onUpdateLabelText(labelPrompt.editingId, trimmed);
      } else {
        onAddManualLabel(labelPrompt.worldPos, trimmed);
      }
    }
    setLabelPrompt(null);
    setLabelDraftText('');
  };

  const cursorClass =
    isPanning || activeTool === 'pan' || spacePressed
      ? 'cursor-grab active:cursor-grabbing'
      : activeWallPoint
      ? 'cursor-crosshair'
      : activeTool === 'select' || activeTool === 'multi-select'
      ? 'cursor-default'
      : 'cursor-crosshair';

  const statusText =
    activeWallPoint
      ? `Wall Point armed (${activeWallPoint.endpoint}) · Ctrl+Click destination to position · Esc to cancel`
      : activeTool === 'multi-select'
      ? 'Shift+Click or drag box to select multiple walls & openings · Drag group to move · Delete to remove'
      : activeTool === 'outer-wall'
      ? drawStart
        ? 'Click next corner to chain Outer Wall · Hold Ctrl for free point · Double-click or Esc to finish'
        : 'Click start point to trace Outer Wall'
      : activeTool === 'inner-wall'
      ? drawStart
        ? 'Click next corner to chain Inner Partition · Hold Ctrl for free point · Double-click or Esc to finish'
        : 'Click start point to draw Inner Partition'
      : activeTool === 'door'
      ? 'Hover over any wall and click to place a calibrated Door swing'
      : activeTool === 'window'
      ? 'Hover over any wall and click to place a calibrated Window frame'
      : activeTool === 'dimension'
      ? dimStart
        ? `Click or release at second point (${calibration.isCalibrated ? `${calibration.pxPerMeter.toFixed(1)} px/m` : 'Uncalibrated ~100 px/m'}) · Esc to cancel`
        : `Click or drag two points to measure (${calibration.isCalibrated ? `Scale ${calibration.pxPerMeter.toFixed(1)} px/m` : 'Uncalibrated ~100 px/m — Calibrate for exact scale'})`
      : activeTool === 'calibrate'
      ? calPointA
        ? 'Click second reference point to set real-world scale'
        : 'Click first reference point on a known wall or scale bar'
      : activeTool === 'label'
      ? 'Click anywhere on the plan to place a manual label'
      : activeTool === 'pan'
      ? 'Drag canvas to pan · Scroll to zoom'
      : 'Click to select · Shift+Click to multi-select walls/openings · Ctrl+Click to position wall points';

  return (
    <div
      ref={containerRef}
      data-testid="drafting-canvas"
      data-tool={activeTool}
      data-wall-count={walls.length}
      data-opening-count={openings.length}
      data-dimension-count={dimensions.length}
      data-label-count={labels.length}
      data-selected-walls={selectedWallIds.length}
      data-selected-openings={selectedOpeningIds.length}
      data-selected-dimension={selectedDimensionId ?? ''}
      data-active-point={activeWallPoint ? `${activeWallPoint.wallId}:${activeWallPoint.endpoint}` : ''}
      data-calibrated={calibration.isCalibrated ? 'true' : 'false'}
      className="relative flex-1 h-full overflow-hidden bg-slate-100 select-none"
    >
      <canvas
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          setCursorWorld(null);
          onHoverRoom(null);
        }}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        className={`w-full h-full block ${cursorClass}`}
      />

      {/* Contextual drafting hint bar */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex items-center justify-between gap-4">
        <div className="bg-white/95 border border-slate-200 rounded-md px-3 py-1.5 text-xs text-slate-700 shadow-xs">
          {statusText}
        </div>
        {cursorWorld && (
          <div className="bg-white/95 border border-slate-200 rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-600 shadow-xs">
            {(cursorWorld.x / calibration.pxPerMeter).toFixed(2)}m,{' '}
            {(cursorWorld.y / calibration.pxPerMeter).toFixed(2)}m
          </div>
        )}
      </div>

      {/* Inline Manual Label Popover */}
      {labelPrompt && (
        <form
          onSubmit={handleSubmitLabelPrompt}
          style={{
            left: `${Math.min(Math.max(16, labelPrompt.screenPos.x - 110), (containerRef.current?.clientWidth ?? 600) - 240)}px`,
            top: `${Math.min(Math.max(16, labelPrompt.screenPos.y - 24), (containerRef.current?.clientHeight ?? 500) - 90)}px`,
          }}
          className="absolute z-30 bg-white border border-slate-300 rounded-md shadow-md p-2 flex items-center gap-1.5"
        >
          <input
            type="text"
            autoFocus
            value={labelDraftText}
            onChange={(e) => setLabelDraftText(e.target.value)}
            placeholder="Room or wall label..."
            aria-label="Manual label text"
            className="w-44 px-2 py-1 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="submit"
            className="px-2.5 py-1 text-xs font-medium text-white bg-blue-600 rounded hover:bg-blue-700 cursor-pointer"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => setLabelPrompt(null)}
            className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            Cancel
          </button>
        </form>
      )}
    </div>
  );
};
