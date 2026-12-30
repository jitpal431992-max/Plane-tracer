import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActiveWallPoint,
  AdjacentFloorGhostLayer,
  AreaMeasurement,
  CalibrationState,
  DetectedRoom,
  DoorVariant,
  LayerSettings,
  ManualDimension,
  OpeningDefaults,
  OpeningKind,
  PartitionHvacSpan,
  PlanLabel,
  Point,
  SnapResult,
  ToolMode,
  StructuralGrid,
  WallLineWeights,
  WallOpening,
  WallSegment,
} from '../types/floorplan';
import {
  clampPointInsidePolygon,
  closestPointOnSegment,
  computeAreaMeasurementMetrics,
  computeMiteredWallPolygons,
  computeOpeningGeometry,
  computePlanCenter,
  computeWallGroupSnapDelta,
  computeWallOutwardNormal,
  containLabelBoxInPolygon,
  distance,
  findWallForOpeningPlacement,
  formatDimension,
  getPartitionHvacPalette,
  getWallCompassDirection,
  metersToPixels,
  midpoint,
  normalizeNorthAngle,
  pickCloserWallEndpoint,
  pointInPolygon,
  selectItemsInMarqueeBox,
  snapPoint,
  vectorToCompassDirection,
} from '../utils/geometry';
import {
  getStructuralGridSnapPoints,
  moveGridLine,
  sortAndOptionallyReindex,
} from '../utils/structuralGrid';

interface DraftingCanvasProps {
  underlayImage: HTMLImageElement | null;
  underlayWidth: number;
  underlayHeight: number;
  walls: WallSegment[];
  openings: WallOpening[];
  dimensions: ManualDimension[];
  areaMeasurements: AreaMeasurement[];
  labels: PlanLabel[];
  detectedRooms: DetectedRoom[];
  hoveredRoomId: string | null;
  onHoverRoom: (roomId: string | null) => void;
  selectedRoomId: string | null;
  onSelectRoom: (roomId: string | null) => void;
  focusRoomNonce: number;
  calibration: CalibrationState;
  layers: LayerSettings;
  onUpdateLayers: (patch: Partial<LayerSettings>) => void;
  activeTool: ToolMode;
  wallLineWeights: WallLineWeights;
  defaultDoorVariant: DoorVariant;
  openingDefaults: OpeningDefaults;
  zoom: number;
  pan: Point;
  onChangeZoom: (zoom: number) => void;
  onChangePan: (pan: Point) => void;
  selectedWallIds: string[];
  selectedOpeningIds: string[];
  selectedLabelId: string | null;
  selectedDimensionId: string | null;
  selectedAreaId: string | null;
  activeWallPoint: ActiveWallPoint | null;
  onSelectGroup: (wallIds: string[], openingIds: string[]) => void;
  onToggleSelectWall: (id: string) => void;
  onToggleSelectOpening: (id: string) => void;
  onSelectLabel: (id: string | null) => void;
  onSelectDimension: (id: string | null) => void;
  onSelectArea: (id: string | null) => void;
  onSetActiveWallPoint: (pt: ActiveWallPoint | null) => void;
  onAddWall: (start: Point, end: Point, kind: 'outer' | 'inner') => void;
  onAddOpening: (wallId: string, t: number, kind: OpeningKind) => void;
  onAddDimension: (start: Point, end: Point) => void;
  onAddAreaMeasurement: (points: Point[]) => void;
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
  onMoveAreaVertex: (
    id: string,
    vertexIndex: number,
    newPoint: Point,
    commit: boolean
  ) => void;
  onMoveAreaBody: (
    id: string,
    origPoints: Point[],
    dx: number,
    dy: number,
    commit: boolean
  ) => void;
  onMoveLabel: (id: string, newPos: Point, commit: boolean) => void;
  onAddManualLabel: (pos: Point, text: string, subtext?: string) => void;
  onUpdateLabelText: (id: string, text: string) => void;
  onCompleteCalibrationSpan: (pointA: Point, pointB: Point) => void;
  northAngleDeg: number;
  onChangeNorthAngle: (deg: number) => void;
  roomHvacTags: Record<string, boolean>;
  partitionHvacSpans: PartitionHvacSpan[];
  structuralGrid?: StructuralGrid;
  onChangeStructuralGrid?: (next: StructuralGrid, commit: boolean) => void;
  onQuickGenerateStructuralGrid?: () => void;
  referenceOverlay?: {
    floorName: string;
    walls: WallSegment[];
    structuralGrid?: StructuralGrid;
    refAnchor?: Point | null;
  } | null;
  adjacentFloorGhosts?: AdjacentFloorGhostLayer[];
  fitNonce: number;
}

export const DraftingCanvas: React.FC<DraftingCanvasProps> = ({
  underlayImage,
  underlayWidth,
  underlayHeight,
  walls,
  openings,
  dimensions,
  areaMeasurements,
  labels,
  detectedRooms,
  hoveredRoomId,
  onHoverRoom,
  selectedRoomId,
  onSelectRoom,
  focusRoomNonce,
  calibration,
  layers,
  onUpdateLayers,
  activeTool,
  wallLineWeights,
  defaultDoorVariant,
  openingDefaults,
  zoom,
  pan,
  onChangeZoom,
  onChangePan,
  selectedWallIds,
  selectedOpeningIds,
  selectedLabelId,
  selectedDimensionId,
  selectedAreaId,
  activeWallPoint,
  onSelectGroup,
  onToggleSelectWall,
  onToggleSelectOpening,
  onSelectLabel,
  onSelectDimension,
  onSelectArea,
  onSetActiveWallPoint,
  onAddWall,
  onAddOpening,
  onAddDimension,
  onAddAreaMeasurement,
  onMoveOpening,
  onMoveWallEndpoint,
  onMoveWallGroup,
  onMoveDimensionEndpoint,
  onMoveDimensionBody,
  onMoveAreaVertex,
  onMoveAreaBody,
  onMoveLabel,
  onAddManualLabel,
  onUpdateLabelText,
  onCompleteCalibrationSpan,
  northAngleDeg,
  onChangeNorthAngle,
  roomHvacTags,
  partitionHvacSpans,
  structuralGrid,
  onChangeStructuralGrid,
  onQuickGenerateStructuralGrid,
  referenceOverlay,
  adjacentFloorGhosts,
  fitNonce,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Active interaction states
  const [drawStart, setDrawStart] = useState<Point | null>(null);
  const [dimStart, setDimStart] = useState<Point | null>(null);
  const dimDownPointRef = useRef<Point | null>(null);
  const [areaPoints, setAreaPoints] = useState<Point[]>([]);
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
  const [draggingAreaVertex, setDraggingAreaVertex] = useState<{
    areaId: string;
    vertexIndex: number;
    downWorld: Point;
    moved: boolean;
  } | null>(null);
  const [draggingAreaBody, setDraggingAreaBody] = useState<{
    areaId: string;
    origPoints: Point[];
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
  const [draggingCompass, setDraggingCompass] = useState(false);
  const [compassHovered, setCompassHovered] = useState(false);
  const [draggingGridLine, setDraggingGridLine] = useState<{
    axis: 'vertical' | 'horizontal';
    lineId: string;
  } | null>(null);
  const [hoveredGridLine, setHoveredGridLine] = useState<{
    axis: 'vertical' | 'horizontal';
    lineId: string;
  } | null>(null);

  // Inline manual label creation / edit popover
  const [labelPrompt, setLabelPrompt] = useState<{
    worldPos: Point;
    screenPos: Point;
    editingId?: string;
    initialText: string;
  } | null>(null);
  const [labelDraftText, setLabelDraftText] = useState('');
  const [pulsePhase, setPulsePhase] = useState<number | null>(null);
  const lastHandledFocusNonceRef = useRef(0);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.round(entry.contentRect.width);
      const h = Math.round(entry.contentRect.height);
      setViewportSize((prev) =>
        prev.width === w && prev.height === h ? prev : { width: w, height: h }
      );
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset in-progress drawing/calibration when switching tools
  useEffect(() => {
    setDrawStart(null);
    setDimStart(null);
    dimDownPointRef.current = null;
    setAreaPoints([]);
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

  // Point out room when selected from the Room Schedule table (auto-pan if offscreen + subtle beacon pulse)
  useEffect(() => {
    if (!selectedRoomId || focusRoomNonce <= 0) return;
    if (focusRoomNonce === lastHandledFocusNonceRef.current) return;
    lastHandledFocusNonceRef.current = focusRoomNonce;

    const room = detectedRooms.find((r) => r.id === selectedRoomId);
    if (!room) return;

    const container = containerRef.current;
    if (container) {
      const rect = container.getBoundingClientRect();
      const sx = room.centroid.x * zoom + pan.x;
      const sy = room.centroid.y * zoom + pan.y;
      const marginX = Math.min(120, rect.width * 0.2);
      const marginY = Math.min(100, rect.height * 0.2);
      if (
        sx < marginX ||
        sx > rect.width - marginX ||
        sy < marginY ||
        sy > rect.height - marginY
      ) {
        onChangePan({
          x: rect.width / 2 - room.centroid.x * zoom,
          y: rect.height / 2 - room.centroid.y * zoom,
        });
      }
    }

    let rafId = 0;
    const duration = 1100;
    const startTime = performance.now();
    const tick = (now: number) => {
      const t = (now - startTime) / duration;
      if (t >= 1) {
        setPulsePhase(null);
        return;
      }
      setPulsePhase(t);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [detectedRooms, focusRoomNonce, onChangePan, pan.x, pan.y, selectedRoomId, zoom]);

  // Keyboard shortcuts for Space pan, Enter close polygon & Esc cancel
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !labelPrompt && document.activeElement?.tagName !== 'INPUT') {
        setSpacePressed(true);
      } else if (e.key === 'Escape') {
        setDrawStart(null);
        setDimStart(null);
        dimDownPointRef.current = null;
        setAreaPoints([]);
        setCalPointA(null);
        setLabelPrompt(null);
      } else if (
        e.key === 'Enter' &&
        activeTool === 'area' &&
        areaPoints.length >= 3 &&
        document.activeElement?.tagName !== 'INPUT'
      ) {
        e.preventDefault();
        onAddAreaMeasurement(areaPoints);
        setAreaPoints([]);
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
  }, [activeTool, areaPoints, labelPrompt, onAddAreaMeasurement]);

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

  const innerWallSnapPoints = useMemo(() => {
    const pts: Point[] = [];
    if (walls.length === 0) return pts;
    const visibleWalls = walls.filter((w) =>
      w.kind === 'outer' ? layers.showOuterWalls : layers.showInnerWalls
    );
    const mitered = computeMiteredWallPolygons(visibleWalls, {
      pxPerMeter: calibration.pxPerMeter,
      showWallThickness: layers.showWallThickness,
      includeOuterCore: false,
      weldEpsilonPx: 1.5,
    });
    for (const m of mitered) {
      for (const p of m.polygon) {
        pts.push(p);
      }
    }
    return pts;
  }, [calibration.pxPerMeter, layers.showInnerWalls, layers.showOuterWalls, layers.showWallThickness, walls]);

  const computeSnappedWorld = useCallback(
    (
      rawWorld: Point,
      anchor: Point | null,
      excludeWallId?: string | null,
      bypassAxisLock = false,
      includeInnerWallCorners = false,
      extraPts: Point[] = []
    ): SnapResult => {
      const gridPx = Math.max(8, calibration.pxPerMeter * 0.25); // 25cm drafting grid
      const structExtras: Point[] = [];
      if (layers.snapToStructuralGrid && structuralGrid?.enabled && !bypassAxisLock) {
        const sSnap = getStructuralGridSnapPoints(structuralGrid);
        for (const p of sSnap.intersections) {
          structExtras.push(p);
        }
        // Also project perpendicular onto any single vertical or horizontal axis
        for (const gx of sSnap.xs) {
          structExtras.push({ x: gx, y: rawWorld.y });
        }
        for (const gy of sSnap.ys) {
          structExtras.push({ x: rawWorld.x, y: gy });
        }
      }
      const combinedExtras = includeInnerWallCorners
        ? [...innerWallSnapPoints, ...structExtras, ...extraPts]
        : [...structExtras, ...extraPts];
      return snapPoint(rawWorld, walls, {
        snapEnabled: layers.snapEnabled,
        snapToEndpoints: layers.snapToEndpoints,
        autoWeldCorners: layers.autoWeldCorners,
        snapToGrid: bypassAxisLock ? false : layers.snapToGrid,
        orthoLock: bypassAxisLock ? false : layers.orthoLock,
        gridSizePx: gridPx,
        endpointTolerancePx: 20 / zoom,
        anchorPoint: anchor,
        excludeWallId,
        extraSnapPoints: combinedExtras.length > 0 ? combinedExtras : undefined,
      });
    },
    [
      calibration.pxPerMeter,
      innerWallSnapPoints,
      layers.autoWeldCorners,
      layers.orthoLock,
      layers.snapEnabled,
      layers.snapToEndpoints,
      layers.snapToGrid,
      layers.snapToStructuralGrid,
      structuralGrid,
      walls,
      zoom,
    ]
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

    // Interactive rotatable architectural North compass indicator (top-right of sheet)
    {
      const cx = underlayWidth - 38;
      const cy = 38;
      const r = 18;
      const normNorth = normalizeNorthAngle(northAngleDeg);
      const rad = (normNorth * Math.PI) / 180;

      ctx.save();
      ctx.fillStyle =
        draggingCompass || compassHovered
          ? 'rgba(239, 246, 255, 0.98)'
          : 'rgba(255, 255, 255, 0.94)';
      ctx.strokeStyle = draggingCompass || compassHovered ? '#2563EB' : '#CBD5E1';
      ctx.lineWidth = (draggingCompass || compassHovered ? 1.5 : 1) / zoom;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Cardinal tick marks around rim
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1 / zoom;
      for (let a = 0; a < 4; a++) {
        const ang = (a * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.sin(ang) * (r - 3.5), cy - Math.cos(ang) * (r - 3.5));
        ctx.lineTo(cx + Math.sin(ang) * (r - 0.5), cy - Math.cos(ang) * (r - 0.5));
        ctx.stroke();
      }

      // Rotated needle
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rad);

      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.moveTo(0, -13);
      ctx.lineTo(-3.5, 0);
      ctx.lineTo(0, -2);
      ctx.lineTo(3.5, 0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#94A3B8';
      ctx.beginPath();
      ctx.moveTo(0, 12);
      ctx.lineTo(-3, 0);
      ctx.lineTo(0, 2);
      ctx.lineTo(3, 0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#0F172A';
      ctx.font = '700 7.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('N', 0, -7);
      ctx.restore();

      if (Math.round(normNorth) !== 0) {
        ctx.fillStyle = '#0F172A';
        ctx.font = '600 8px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(`${Math.round(normNorth)}°`, cx, cy + r + 3);
      }
      ctx.restore();
    }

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

    // Optional reference floor ghost overlay while mapping grids across floors
    if (referenceOverlay) {
      ctx.save();
      if (referenceOverlay.walls.length > 0) {
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.28)';
        ctx.lineWidth = Math.max(1.5 / zoom, 3);
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (const rw of referenceOverlay.walls) {
          ctx.moveTo(rw.start.x, rw.start.y);
          ctx.lineTo(rw.end.x, rw.end.y);
        }
        ctx.stroke();
      }
      if (referenceOverlay.structuralGrid) {
        const refCols = referenceOverlay.structuralGrid.verticalLines;
        const refRows = referenceOverlay.structuralGrid.horizontalLines;
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.35)';
        ctx.lineWidth = 1.25 / zoom;
        ctx.setLineDash([6 / zoom, 4 / zoom]);
        ctx.beginPath();
        for (const col of refCols) {
          ctx.moveTo(col.positionPx, -12 / zoom);
          ctx.lineTo(col.positionPx, underlayHeight + 12 / zoom);
        }
        for (const row of refRows) {
          ctx.moveTo(-12 / zoom, row.positionPx);
          ctx.lineTo(underlayWidth + 12 / zoom, row.positionPx);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (referenceOverlay.refAnchor) {
        const ar = 10 / zoom;
        ctx.strokeStyle = '#2563EB';
        ctx.lineWidth = 2 / zoom;
        ctx.beginPath();
        ctx.arc(referenceOverlay.refAnchor.x, referenceOverlay.refAnchor.y, ar, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(referenceOverlay.refAnchor.x - ar * 1.4, referenceOverlay.refAnchor.y);
        ctx.lineTo(referenceOverlay.refAnchor.x + ar * 1.4, referenceOverlay.refAnchor.y);
        ctx.moveTo(referenceOverlay.refAnchor.x, referenceOverlay.refAnchor.y - ar * 1.4);
        ctx.lineTo(referenceOverlay.refAnchor.x, referenceOverlay.refAnchor.y + ar * 1.4);
        ctx.stroke();
      }
      ctx.restore();
    } else if (
      layers.showAdjacentFloorGhost &&
      adjacentFloorGhosts &&
      adjacentFloorGhosts.length > 0
    ) {
      // Optional click-through ghost overlay of the immediate floor below (teal) and/or above (indigo)
      ctx.save();
      for (const ghost of adjacentFloorGhosts) {
        const isAbove = ghost.direction === 'above';
        const strokeColor = isAbove
          ? 'rgba(67, 56, 202, 0.36)'
          : 'rgba(15, 118, 110, 0.36)';
        const fillColor = isAbove
          ? 'rgba(67, 56, 202, 0.055)'
          : 'rgba(15, 118, 110, 0.055)';
        const labelColor = isAbove
          ? 'rgba(55, 48, 163, 0.78)'
          : 'rgba(17, 94, 89, 0.78)';
        const arrow = isAbove ? '↑' : '↓';

        // Translucent room footprints
        ctx.fillStyle = fillColor;
        for (const gr of ghost.rooms) {
          if (gr.polygon.length < 3) continue;
          ctx.beginPath();
          ctx.moveTo(gr.polygon[0].x, gr.polygon[0].y);
          for (let i = 1; i < gr.polygon.length; i++) {
            ctx.lineTo(gr.polygon[i].x, gr.polygon[i].y);
          }
          ctx.closePath();
          ctx.fill();
        }

        // Dashed wall outlines
        if (ghost.walls.length > 0) {
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = Math.max(1.2 / zoom, 2);
          ctx.lineCap = 'round';
          ctx.setLineDash(isAbove ? [8 / zoom, 5 / zoom] : [3 / zoom, 4 / zoom]);
          ctx.beginPath();
          for (const gw of ghost.walls) {
            ctx.moveTo(gw.start.x, gw.start.y);
            ctx.lineTo(gw.end.x, gw.end.y);
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Subtle centered ghost room tags when zoomed legibly
        if (zoom >= 0.4 && ghost.rooms.length > 0) {
          const fontSize = Math.max(9.5, Math.min(11.5, 10.5)) / zoom;
          ctx.font = `500 ${fontSize}px "JetBrains Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const yOffset =
            adjacentFloorGhosts.length > 1
              ? (isAbove ? -1 : 1) * (18 / zoom)
              : 0;
          ctx.fillStyle = labelColor;
          for (const gr of ghost.rooms) {
            const hvacText =
              gr.hvac === true ? 'HVAC Yes' : gr.hvac === false ? 'No HVAC' : 'Untagged';
            const parts = [`${arrow} ${gr.label}`];
            if (gr.gridAddress) parts.push(`Grid ${gr.gridAddress}`);
            parts.push(hvacText);
            const tag = parts.join(' · ');
            const tx = gr.centroid.x;
            const ty = gr.centroid.y + yOffset;
            ctx.fillText(tag, tx, ty);
          }
        }
      }
      ctx.restore();
    }

    // Structural grid lines with numbered bubbles on top (1, 2, 3...) and lettered bubbles on left (A, B, C...)
    if (
      layers.showStructuralGrid !== false &&
      structuralGrid?.enabled &&
      (structuralGrid.verticalLines.length > 0 || structuralGrid.horizontalLines.length > 0)
    ) {
      const bubbleOffset = 32 / zoom;
      const bubbleR = 13 / zoom;
      const extTail = 12 / zoom;
      const sortedCols = sortAndOptionallyReindex(structuralGrid.verticalLines, 'vertical', false);
      const sortedRows = sortAndOptionallyReindex(structuralGrid.horizontalLines, 'horizontal', false);

      ctx.save();
      // Vertical numbered columns
      for (let i = 0; i < sortedCols.length; i++) {
        const col = sortedCols[i];
        const isActive =
          (draggingGridLine?.axis === 'vertical' && draggingGridLine.lineId === col.id) ||
          (hoveredGridLine?.axis === 'vertical' && hoveredGridLine.lineId === col.id);

        ctx.strokeStyle = isActive ? '#2563EB' : 'rgba(100, 116, 139, 0.52)';
        ctx.lineWidth = (isActive ? 1.6 : 1) / zoom;
        ctx.setLineDash([7 / zoom, 4 / zoom, 1.5 / zoom, 4 / zoom]);
        ctx.beginPath();
        ctx.moveTo(col.positionPx, -(bubbleOffset - bubbleR));
        ctx.lineTo(col.positionPx, underlayHeight + extTail);
        ctx.stroke();
        ctx.setLineDash([]);

        // Top callout bubble
        const by = -bubbleOffset;
        ctx.fillStyle = isActive ? '#2563EB' : '#FFFFFF';
        ctx.strokeStyle = isActive ? '#1D4ED8' : '#475569';
        ctx.lineWidth = 1.4 / zoom;
        ctx.beginPath();
        ctx.arc(col.positionPx, by, bubbleR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = isActive ? '#FFFFFF' : '#0F172A';
        ctx.font = `600 ${Math.max(8, 10.5) / zoom}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(col.label, col.positionPx, by + 0.5 / zoom);

        // Live bay spacing readout when dragging this column
        if (draggingGridLine?.axis === 'vertical' && draggingGridLine.lineId === col.id) {
          const drawBayTag = (x1: number, x2: number) => {
            const gapPx = Math.abs(x2 - x1);
            if (gapPx < 16 / zoom) return;
            const txt = formatDimension(
              gapPx,
              calibration.pxPerMeter,
              calibration.unit,
              calibration.isCalibrated
            );
            const mx = (x1 + x2) / 2;
            const my = by;
            ctx.save();
            ctx.font = `600 ${10 / zoom}px "JetBrains Mono", monospace`;
            const tw = ctx.measureText(txt).width + 8 / zoom;
            const th = 16 / zoom;
            ctx.fillStyle = '#0F172A';
            ctx.fillRect(mx - tw / 2, my - th / 2, tw, th);
            ctx.fillStyle = '#FFFFFF';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(txt, mx, my + 0.5 / zoom);
            ctx.restore();
          };
          if (i > 0) drawBayTag(sortedCols[i - 1].positionPx, col.positionPx);
          if (i < sortedCols.length - 1) drawBayTag(col.positionPx, sortedCols[i + 1].positionPx);
        }
      }

      // Horizontal lettered rows
      for (let i = 0; i < sortedRows.length; i++) {
        const row = sortedRows[i];
        const isActive =
          (draggingGridLine?.axis === 'horizontal' && draggingGridLine.lineId === row.id) ||
          (hoveredGridLine?.axis === 'horizontal' && hoveredGridLine.lineId === row.id);

        ctx.strokeStyle = isActive ? '#2563EB' : 'rgba(100, 116, 139, 0.52)';
        ctx.lineWidth = (isActive ? 1.6 : 1) / zoom;
        ctx.setLineDash([7 / zoom, 4 / zoom, 1.5 / zoom, 4 / zoom]);
        ctx.beginPath();
        ctx.moveTo(-(bubbleOffset - bubbleR), row.positionPx);
        ctx.lineTo(underlayWidth + extTail, row.positionPx);
        ctx.stroke();
        ctx.setLineDash([]);

        // Left callout bubble
        const bx = -bubbleOffset;
        ctx.fillStyle = isActive ? '#2563EB' : '#FFFFFF';
        ctx.strokeStyle = isActive ? '#1D4ED8' : '#475569';
        ctx.lineWidth = 1.4 / zoom;
        ctx.beginPath();
        ctx.arc(bx, row.positionPx, bubbleR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = isActive ? '#FFFFFF' : '#0F172A';
        ctx.font = `600 ${Math.max(8, 10.5) / zoom}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(row.label, bx, row.positionPx + 0.5 / zoom);

        if (draggingGridLine?.axis === 'horizontal' && draggingGridLine.lineId === row.id) {
          const drawBayTag = (y1: number, y2: number) => {
            const gapPx = Math.abs(y2 - y1);
            if (gapPx < 16 / zoom) return;
            const txt = formatDimension(
              gapPx,
              calibration.pxPerMeter,
              calibration.unit,
              calibration.isCalibrated
            );
            const mx = bx;
            const my = (y1 + y2) / 2;
            ctx.save();
            ctx.font = `600 ${10 / zoom}px "JetBrains Mono", monospace`;
            const tw = ctx.measureText(txt).width + 8 / zoom;
            const th = 16 / zoom;
            ctx.fillStyle = '#0F172A';
            ctx.fillRect(mx - tw / 2, my - th / 2, tw, th);
            ctx.fillStyle = '#FFFFFF';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(txt, mx, my + 0.5 / zoom);
            ctx.restore();
          };
          if (i > 0) drawBayTag(sortedRows[i - 1].positionPx, row.positionPx);
          if (i < sortedRows.length - 1) drawBayTag(row.positionPx, sortedRows[i + 1].positionPx);
        }
      }
      ctx.restore();
    }

    // Subtle HVAC room zone tints (Yes = emerald, No = amber)
    if (layers.showHvacOverlay !== false && detectedRooms.length > 0) {
      for (const room of detectedRooms) {
        if (!Object.prototype.hasOwnProperty.call(roomHvacTags, room.id)) continue;
        const isHvac = roomHvacTags[room.id];
        const poly =
          room.carpetPolygon.length >= 3 ? room.carpetPolygon : room.polygon;
        if (poly.length < 3) continue;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(poly[0].x, poly[0].y);
        for (let i = 1; i < poly.length; i++) {
          ctx.lineTo(poly[i].x, poly[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = isHvac
          ? 'rgba(16, 185, 129, 0.08)'
          : 'rgba(217, 119, 6, 0.07)';
        ctx.fill();
        ctx.restore();
      }
    }

    // Highlight hovered closed room carpet zone (inner wall to inner wall, synced with Room Schedule)
    const hoveredRoom = hoveredRoomId
      ? detectedRooms.find((r) => r.id === hoveredRoomId) ?? null
      : null;
    const hoveredPoly = hoveredRoom
      ? hoveredRoom.carpetPolygon.length >= 3
        ? hoveredRoom.carpetPolygon
        : hoveredRoom.polygon
      : null;
    if (hoveredPoly && hoveredPoly.length >= 3 && hoveredRoom?.id !== selectedRoomId) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(hoveredPoly[0].x, hoveredPoly[0].y);
      for (let i = 1; i < hoveredPoly.length; i++) {
        ctx.lineTo(hoveredPoly[i].x, hoveredPoly[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(37, 99, 235, 0.1)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.65)';
      ctx.lineWidth = 1.75 / zoom;
      ctx.stroke();
      ctx.restore();
    }

    // Highlight selected closed room (bidirectional click sync: table <-> drawing)
    const selectedRoom = selectedRoomId
      ? detectedRooms.find((r) => r.id === selectedRoomId) ?? null
      : null;
    const selectedPoly = selectedRoom
      ? selectedRoom.carpetPolygon.length >= 3
        ? selectedRoom.carpetPolygon
        : selectedRoom.polygon
      : null;
    if (selectedPoly && selectedPoly.length >= 3) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(selectedPoly[0].x, selectedPoly[0].y);
      for (let i = 1; i < selectedPoly.length; i++) {
        ctx.lineTo(selectedPoly[i].x, selectedPoly[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(37, 99, 235, 0.16)';
      ctx.fill();
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 2.6 / zoom;
      ctx.stroke();
      ctx.restore();
    }

    // Crisp pointer beacon ring beneath walls/labels when a room is selected from the table
    if (selectedRoom && pulsePhase !== null) {
      const c = selectedRoom.centroid;
      ctx.save();
      const ringR = (18 + pulsePhase * 52) / zoom;
      const alpha = Math.max(0, 1 - pulsePhase) * 0.72;
      ctx.strokeStyle = `rgba(37, 99, 235, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 3 / zoom;
      ctx.beginPath();
      ctx.arc(c.x, c.y, ringR, 0, Math.PI * 2);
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

    const selectedWallSet = new Set(selectedWallIds);
    const selectedOpeningSet = new Set(selectedOpeningIds);
    const singleSelectedWallId =
      selectedWallIds.length === 1 && selectedOpeningIds.length === 0
        ? selectedWallIds[0]
        : null;

    // Render walls using automatically mitered polygons for flush architectural CAD corners
    const visibleWalls = walls.filter((w) =>
      w.kind === 'outer' ? layers.showOuterWalls : layers.showInnerWalls
    );
    const miteredWalls = computeMiteredWallPolygons(visibleWalls, {
      pxPerMeter: calibration.pxPerMeter,
      showWallThickness: layers.showWallThickness,
      minOuterPx: 5 / zoom,
      minInnerPx: 2 / zoom,
      minCorePx: 1.5 / zoom,
      includeOuterCore: true,
      weldEpsilonPx: 1.5,
    });

    const tracePoly = (pts: Point[]) => {
      if (pts.length < 3) return;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.closePath();
    };

    const drawMiteredWallList = (kind: 'inner' | 'outer') => {
      // Selection halos beneath walls of this kind
      for (const geom of miteredWalls) {
        if (geom.kind !== kind || geom.polygon.length < 3) continue;
        if (!selectedWallSet.has(geom.wallId)) continue;
        ctx.save();
        tracePoly(geom.polygon);
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.28)';
        ctx.lineWidth = 8 / zoom;
        ctx.lineJoin = 'miter';
        ctx.stroke();
        ctx.restore();
      }

      // Main wall bodies
      for (const geom of miteredWalls) {
        if (geom.kind !== kind || geom.polygon.length < 3) continue;
        const isSelected = selectedWallSet.has(geom.wallId);
        ctx.save();
        tracePoly(geom.polygon);
        ctx.fillStyle =
          kind === 'outer'
            ? isSelected
              ? '#1D4ED8'
              : '#0F172A'
            : isSelected
            ? '#2563EB'
            : '#475569';
        ctx.fill();
        ctx.restore();
      }

      // Continuous mitered inner core channel for outer walls
      if (kind === 'outer') {
        for (const geom of miteredWalls) {
          if (
            geom.kind !== 'outer' ||
            geom.thicknessPx * zoom < 6 ||
            !geom.corePolygon ||
            geom.corePolygon.length < 3
          ) {
            continue;
          }
          const isSelected = selectedWallSet.has(geom.wallId);
          ctx.save();
          tracePoly(geom.corePolygon);
          ctx.fillStyle = isSelected ? '#DBEAFE' : '#E2E8F0';
          ctx.fill();
          ctx.restore();
        }
      }
    };

    if (layers.showInnerWalls) {
      drawMiteredWallList('inner');
    }
    if (layers.showOuterWalls) {
      drawMiteredWallList('outer');
    }

    // Highlight inner partition HVAC neighbor tagging status directly along each partition span
    if (
      layers.showHvacOverlay !== false &&
      layers.showInnerWalls &&
      partitionHvacSpans.length > 0
    ) {
      for (const span of partitionHvacSpans) {
        if (!span.hasTaggedSide) continue;
        const palette = getPartitionHvacPalette(span.status);
        const spanLen = distance(span.start, span.end);
        if (spanLen < 4) continue;

        ctx.save();
        ctx.strokeStyle = palette.stroke;
        ctx.lineWidth = 3.5 / zoom;
        if (palette.dashed) {
          ctx.setLineDash([7 / zoom, 4 / zoom]);
        }
        ctx.beginPath();
        ctx.moveTo(span.start.x, span.start.y);
        ctx.lineTo(span.end.x, span.end.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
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

        // Window compass facing badge on exterior side
        if (!isPreview) {
          const outN = computeWallOutwardNormal(wall, detectedRooms, planCenter);
          const dir = vectorToCompassDirection(outN.x, outN.y, northAngleDeg);
          const tagOffset = wallPx * 0.5 + 10 / zoom;
          const bx = geom.center.x + outN.x * tagOffset;
          const by = geom.center.y + outN.y * tagOffset;
          const badge = `W·${dir}`;
          ctx.font = `700 ${9.5 / zoom}px "JetBrains Mono", monospace`;
          const bw = ctx.measureText(badge).width + 8 / zoom;
          const bh = 13 / zoom;
          ctx.fillStyle = 'rgba(240, 249, 255, 0.96)';
          ctx.strokeStyle = isSelected ? '#2563EB' : '#0284C7';
          ctx.lineWidth = 1 / zoom;
          ctx.beginPath();
          ctx.roundRect(bx - bw / 2, by - bh / 2, bw, bh, 2.5 / zoom);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = isSelected ? '#1D4ED8' : '#0369A1';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badge, bx, by + 0.5 / zoom);
        }
      }

      ctx.restore();
    };

    const planCenter = computePlanCenter(walls);

    if (layers.showOpenings) {
      for (const op of openings) {
        drawOpening(op, selectedOpeningSet.has(op.id));
      }
    }

    // Live Door / Window placement preview on hover
    if ((activeTool === 'door' || activeTool === 'window') && cursorWorld) {
      const defWidth =
        activeTool === 'door'
          ? openingDefaults.doorWidthMeters
          : openingDefaults.windowWidthMeters;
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

    // Draw automatic dimension callout labels & outer wall compass directions
    if (walls.length > 0) {
      for (const wall of walls) {
        if (wall.kind === 'outer' && !layers.showOuterWalls) continue;
        if (wall.kind === 'inner' && !layers.showInnerWalls) continue;

        const lenPx = distance(wall.start, wall.end);
        const showDimCallout =
          layers.showDimensions && wall.showDimension && lenPx * zoom >= 28;
        const showOuterDirTag =
          wall.kind === 'outer' && !showDimCallout && lenPx * zoom >= 24;

        if (!showDimCallout && !showOuterDirTag) continue;

        const mid = midpoint(wall.start, wall.end);
        const dx = wall.end.x - wall.start.x;
        const dy = wall.end.y - wall.start.y;
        const angle = Math.atan2(dy, dx);
        let nx = -Math.sin(angle);
        let ny = Math.cos(angle);
        let outerDir: string | null = null;

        if (wall.kind === 'outer') {
          const outN = computeWallOutwardNormal(wall, detectedRooms, planCenter);
          nx = outN.x;
          ny = outN.y;
          outerDir = getWallCompassDirection(
            wall,
            detectedRooms,
            planCenter,
            northAngleDeg
          );
        }

        const hasCenterWindow =
          wall.kind === 'outer' &&
          layers.showOpenings &&
          openings.some(
            (op) =>
              op.wallId === wall.id &&
              op.kind === 'window' &&
              Math.abs(op.t - 0.5) < 0.22
          );

        const wallPx = layers.showWallThickness
          ? Math.max(
              wall.kind === 'outer' ? 5 / zoom : 2 / zoom,
              metersToPixels(wall.thicknessMeters, calibration.pxPerMeter)
            )
          : wall.kind === 'outer'
          ? 6 / zoom
          : 2.5 / zoom;

        const baseOuterOffset = hasCenterWindow
          ? Math.max(36 / zoom, wallPx * 0.5 + 28 / zoom)
          : Math.max(24 / zoom, wallPx * 0.5 + 14 / zoom);
        const offset = wall.kind === 'outer' ? baseOuterOffset : 15 / zoom;
        const lx = mid.x + nx * offset;
        const ly = mid.y + ny * offset;

        const dimText = formatDimension(
          lenPx,
          calibration.pxPerMeter,
          calibration.unit,
          calibration.isCalibrated
        );
        const fullText = showDimCallout
          ? wall.customLabel
            ? outerDir
              ? `${wall.customLabel} · ${outerDir} · ${dimText}`
              : `${wall.customLabel} · ${dimText}`
            : outerDir
            ? `${outerDir} · ${dimText}`
            : dimText
          : outerDir ?? '';

        if (!fullText) continue;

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
      const isRoomSelected =
        Boolean(selectedRoom) &&
        (containingRoom
          ? containingRoom.id === selectedRoom!.id
          : pointInPolygon(lbl.position, selectedRoom!.polygon));
      const isHighlighted = isSelected || isRoomHovered || isRoomSelected;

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

      ctx.fillStyle = isHighlighted
        ? 'rgba(219, 234, 254, 0.96)'
        : 'rgba(255, 255, 255, 0.9)';
      ctx.strokeStyle = isHighlighted ? '#2563EB' : 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = (isHighlighted ? 1.8 : 1) / zoom;
      ctx.beginPath();
      ctx.roundRect(drawCenter.x - boxW / 2, topY, boxW, boxH, (4 * scale) / zoom);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isRoomHovered || isRoomSelected ? '#1E3A8A' : '#0F172A';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(
        lbl.text,
        drawCenter.x,
        lbl.subtext ? drawCenter.y - (7 * scale) / zoom : drawCenter.y
      );

      if (lbl.subtext) {
        ctx.fillStyle = isRoomHovered || isRoomSelected ? '#1D4ED8' : '#475569';
        ctx.font = `500 ${subSize}px "JetBrains Mono", monospace`;
        ctx.fillText(lbl.subtext, drawCenter.x, drawCenter.y + (8 * scale) / zoom);
      }

      ctx.restore();
    }

    // Subtle centroid anchor pin inside the selected room when no visible room label exists
    if (selectedRoom) {
      const hasVisibleLabel = labels.some(
        (l) =>
          ((l.source === 'auto' && layers.showRoomLabels) ||
            (l.source === 'manual' && layers.showManualLabels)) &&
          pointInPolygon(l.position, selectedRoom.polygon)
      );
      if (!hasVisibleLabel) {
        const c = selectedRoom.centroid;
        ctx.save();
        ctx.fillStyle = 'rgba(37, 99, 235, 0.2)';
        ctx.beginPath();
        ctx.arc(c.x, c.y, 13 / zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2563EB';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2 / zoom;
        ctx.beginPath();
        ctx.arc(c.x, c.y, 5.5 / zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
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

    // Persisted Area Measurements (carpet / custom polygon zones synced with Room Schedule)
    for (const area of areaMeasurements) {
      if (area.points.length < 3) continue;
      const isSelected = area.id === selectedAreaId;
      const metrics = computeAreaMeasurementMetrics(
        area.points,
        calibration.pxPerMeter,
        calibration.unit,
        calibration.isCalibrated
      );

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(area.points[0].x, area.points[0].y);
      for (let i = 1; i < area.points.length; i++) {
        ctx.lineTo(area.points[i].x, area.points[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = isSelected
        ? 'rgba(124, 58, 237, 0.18)'
        : 'rgba(13, 148, 136, 0.12)';
      ctx.fill();

      ctx.strokeStyle = isSelected ? '#6D28D9' : '#0D9488';
      ctx.lineWidth = (isSelected ? 2.2 : 1.6) / zoom;
      if (!isSelected) {
        ctx.setLineDash([6 / zoom, 4 / zoom]);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Vertex handles when selected
      if (isSelected) {
        for (const pt of area.points) {
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = '#6D28D9';
          ctx.lineWidth = 2 / zoom;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 5 / zoom, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // Centered area badge
      const badgeTitle = area.label?.trim()
        ? `${area.label.trim()} · ${metrics.areaFormatted}`
        : metrics.areaFormatted;
      ctx.font = `600 ${11 / zoom}px "JetBrains Mono", monospace`;
      const tw = ctx.measureText(badgeTitle).width + 14 / zoom;
      const th = 20 / zoom;
      ctx.fillStyle = isSelected ? '#5B21B6' : '#0F766E';
      ctx.beginPath();
      ctx.roundRect(
        metrics.centroid.x - tw / 2,
        metrics.centroid.y - th / 2,
        tw,
        th,
        4 / zoom
      );
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeTitle, metrics.centroid.x, metrics.centroid.y + 0.5 / zoom);
      ctx.restore();
    }

    // Live Measure Area polygon preview
    if (activeTool === 'area' && areaPoints.length > 0) {
      const target = snapState ? snapState.point : cursorWorld ?? areaPoints[areaPoints.length - 1];
      const previewPts = [...areaPoints, target];
      const canCloseToStart =
        areaPoints.length >= 3 && distance(target, areaPoints[0]) <= 14 / zoom;

      ctx.save();
      if (previewPts.length >= 3) {
        ctx.beginPath();
        ctx.moveTo(previewPts[0].x, previewPts[0].y);
        for (let i = 1; i < previewPts.length; i++) {
          ctx.lineTo(previewPts[i].x, previewPts[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = 'rgba(124, 58, 237, 0.14)';
        ctx.fill();
      }

      // Solid traced edges
      ctx.strokeStyle = '#6D28D9';
      ctx.lineWidth = 2 / zoom;
      ctx.beginPath();
      ctx.moveTo(areaPoints[0].x, areaPoints[0].y);
      for (let i = 1; i < areaPoints.length; i++) {
        ctx.lineTo(areaPoints[i].x, areaPoints[i].y);
      }
      ctx.lineTo(target.x, target.y);
      ctx.stroke();

      // Dashed closing edge back to vertex 0
      if (areaPoints.length >= 2) {
        ctx.strokeStyle = 'rgba(109, 40, 217, 0.65)';
        ctx.lineWidth = 1.4 / zoom;
        ctx.setLineDash([5 / zoom, 4 / zoom]);
        ctx.beginPath();
        ctx.moveTo(target.x, target.y);
        ctx.lineTo(areaPoints[0].x, areaPoints[0].y);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Vertex dots (highlight start vertex when closable)
      areaPoints.forEach((pt, idx) => {
        const isCloseTarget = idx === 0 && canCloseToStart;
        ctx.fillStyle = isCloseTarget ? '#10B981' : '#FFFFFF';
        ctx.strokeStyle = isCloseTarget ? '#047857' : '#6D28D9';
        ctx.lineWidth = 2 / zoom;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, (isCloseTarget ? 7 : 4.5) / zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });

      // Live carpet area readout when >= 3 vertices
      const areaPoly = canCloseToStart ? areaPoints : previewPts;
      if (areaPoly.length >= 3) {
        const m = computeAreaMeasurementMetrics(
          areaPoly,
          calibration.pxPerMeter,
          calibration.unit,
          calibration.isCalibrated
        );
        if (m.areaPx > 25) {
          const badge = `${m.areaFormatted} · ${m.dimensionsFormatted}`;
          ctx.font = `600 ${11 / zoom}px "JetBrains Mono", monospace`;
          const tw = ctx.measureText(badge).width + 14 / zoom;
          const th = 20 / zoom;
          ctx.fillStyle = '#5B21B6';
          ctx.beginPath();
          ctx.roundRect(m.centroid.x - tw / 2, m.centroid.y - th / 2, tw, th, 4 / zoom);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badge, m.centroid.x, m.centroid.y + 0.5 / zoom);
        }
      }
      ctx.restore();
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
        activeTool === 'area' ||
        activeTool === 'calibrate' ||
        Boolean(draggingEndpoint) ||
        Boolean(draggingDimEndpoint) ||
        Boolean(draggingAreaVertex) ||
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
        snapState.snapType === 'endpoint' && snapState.welded
          ? '#059669'
          : snapState.snapType === 'endpoint' || snapState.snapType === 'midpoint'
          ? '#2563EB'
          : '#0EA5E9';
      ctx.fillStyle =
        snapState.snapType === 'endpoint' && snapState.welded
          ? 'rgba(5, 150, 105, 0.22)'
          : 'rgba(37, 99, 235, 0.18)';
      ctx.lineWidth = 1.6 / zoom;
      const r = 6 / zoom;
      if (snapState.snapType === 'endpoint') {
        ctx.strokeRect(snapState.point.x - r, snapState.point.y - r, r * 2, r * 2);
        ctx.fillRect(snapState.point.x - r, snapState.point.y - r, r * 2, r * 2);
        if (snapState.welded) {
          ctx.beginPath();
          ctx.arc(snapState.point.x, snapState.point.y, r * 1.75, 0, Math.PI * 2);
          ctx.stroke();
        }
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
    areaMeasurements,
    areaPoints,
    calPointA,
    calibration,
    cursorWorld,
    defaultDoorVariant,
    detectedRooms,
    dimStart,
    dimensions,
    draggingAreaVertex,
    draggingDimEndpoint,
    draggingEndpoint,
    drawStart,
    hoveredRoomId,
    labels,
    layers,
    marqueeBox,
    openingDefaults,
    openings,
    pan,
    selectedAreaId,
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
    northAngleDeg,
    draggingCompass,
    compassHovered,
    roomHvacTags,
    partitionHvacSpans,
    selectedRoomId,
    pulsePhase,
    viewportSize,
    structuralGrid,
    draggingGridLine,
    hoveredGridLine,
    referenceOverlay,
    adjacentFloorGhosts,
  ]);

  const hitTestGridBubble = (
    worldPt: Point
  ): { axis: 'vertical' | 'horizontal'; lineId: string } | null => {
    if (layers.showStructuralGrid === false || !structuralGrid?.enabled) return null;
    const bubbleOffset = 32 / zoom;
    const hitR = 16 / zoom;
    for (const col of structuralGrid.verticalLines) {
      if (distance(worldPt, { x: col.positionPx, y: -bubbleOffset }) <= hitR) {
        return { axis: 'vertical', lineId: col.id };
      }
    }
    for (const row of structuralGrid.horizontalLines) {
      if (distance(worldPt, { x: -bubbleOffset, y: row.positionPx }) <= hitR) {
        return { axis: 'horizontal', lineId: row.id };
      }
    }
    return null;
  };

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

  const hitTestArea = (worldPt: Point): AreaMeasurement | null => {
    const edgeTol = 10 / zoom;
    for (let i = areaMeasurements.length - 1; i >= 0; i--) {
      const area = areaMeasurements[i];
      if (area.points.length < 3) continue;
      if (pointInPolygon(worldPt, area.points)) return area;
      for (let j = 0; j < area.points.length; j++) {
        const a = area.points[j];
        const b = area.points[(j + 1) % area.points.length];
        if (closestPointOnSegment(worldPt, a, b).dist <= edgeTol) {
          return area;
        }
      }
    }
    return null;
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (labelPrompt) return;

    // Right click ends current wall polyline chain, manual dimension line, or area polygon
    if (e.button === 2) {
      setDrawStart(null);
      setDimStart(null);
      dimDownPointRef.current = null;
      setAreaPoints([]);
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

    // Interactive compass rose hit test (drag or click to rotate North direction)
    {
      const compassCenter = { x: underlayWidth - 38, y: 38 };
      if (distance(rawWorld, compassCenter) <= Math.max(22, 22 / zoom)) {
        setDraggingCompass(true);
        const dx = rawWorld.x - compassCenter.x;
        const dy = rawWorld.y - compassCenter.y;
        if (Math.hypot(dx, dy) > 2) {
          const rawDeg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
          const step = e.shiftKey ? 1 : 5;
          onChangeNorthAngle(Math.round(rawDeg / step) * step);
        }
        return;
      }
    }

    // Draggable structural grid bubble hit test (top numbers / left letters)
    if (
      onChangeStructuralGrid &&
      activeTool !== 'dimension' &&
      activeTool !== 'area' &&
      activeTool !== 'calibrate'
    ) {
      const hitGrid = hitTestGridBubble(rawWorld);
      if (hitGrid) {
        setDraggingGridLine(hitGrid);
        return;
      }
    }

    if (activeTool === 'dimension') {
      const snapped = computeSnappedWorld(rawWorld, dimStart, null, e.ctrlKey, true);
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

    if (activeTool === 'area') {
      const anchor = areaPoints.length > 0 ? areaPoints[areaPoints.length - 1] : null;
      const snapped = computeSnappedWorld(
        rawWorld,
        anchor,
        null,
        e.ctrlKey,
        true,
        areaPoints
      );
      if (areaPoints.length >= 3 && distance(snapped.point, areaPoints[0]) <= 14 / zoom) {
        onAddAreaMeasurement(areaPoints);
        setAreaPoints([]);
        return;
      }
      if (
        areaPoints.length > 0 &&
        distance(snapped.point, areaPoints[areaPoints.length - 1]) <= 2 / zoom
      ) {
        return;
      }
      setAreaPoints((prev) => [...prev, snapped.point]);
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
          ? openingDefaults.doorWidthMeters
          : openingDefaults.windowWidthMeters;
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

      // 1c. Check vertex handles of selected area measurement
      if (!e.shiftKey && selectedAreaId) {
        const selArea = areaMeasurements.find((a) => a.id === selectedAreaId);
        if (selArea) {
          const handleTol = 11 / zoom;
          for (let vi = 0; vi < selArea.points.length; vi++) {
            if (distance(rawWorld, selArea.points[vi]) <= handleTol) {
              setDraggingAreaVertex({
                areaId: selArea.id,
                vertexIndex: vi,
                downWorld: rawWorld,
                moved: false,
              });
              return;
            }
          }
        }
      }

      // 2. Check openings (doors/windows)
      const hitOp = hitTestOpening(rawWorld);
      if (hitOp) {
        onSelectRoom(null);
        onSelectDimension(null);
        onSelectArea(null);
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
          onSelectRoom(null);
          onSelectDimension(hitDim.id);
          onSelectArea(null);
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
          const room =
            detectedRooms.find((r) => pointInPolygon(hitLbl.position, r.polygon)) ??
            (hitLbl.kind === 'room' && detectedRooms.length > 0
              ? detectedRooms.reduce((best, r) =>
                  distance(hitLbl.position, r.centroid) <
                  distance(hitLbl.position, best.centroid)
                    ? r
                    : best
                )
              : undefined);
          onSelectRoom(room ? room.id : null);
          onSelectLabel(hitLbl.id);
          onSelectDimension(null);
          onSelectArea(null);
          onSelectGroup([], []);
          setDraggingLabelId(hitLbl.id);
          setDraggingLabelRoomId(room ? room.id : null);
          return;
        }
      }

      // 4. Check walls (Shift+Click toggles multi-selection; dragging selected wall moves entire selected wall group)
      const hitW = hitTestWall(rawWorld);
      if (hitW) {
        onSelectRoom(null);
        onSelectDimension(null);
        onSelectArea(null);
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

      // 4b. Check measured area polygons (in Select & Edit mode)
      if (!e.shiftKey && activeTool === 'select') {
        const hitArea = hitTestArea(rawWorld);
        if (hitArea) {
          const matchedRoom =
            (hitArea.targetRoomId
              ? detectedRooms.find((r) => r.id === hitArea.targetRoomId)
              : undefined) ??
            detectedRooms.find((r) => pointInPolygon(rawWorld, r.polygon));
          onSelectRoom(matchedRoom ? matchedRoom.id : null);
          onSelectArea(hitArea.id);
          onSelectDimension(null);
          onSelectGroup([], []);
          onSelectLabel(null);
          setDraggingAreaBody({
            areaId: hitArea.id,
            origPoints: hitArea.points.map((p) => ({ ...p })),
            downWorld: rawWorld,
            moved: false,
          });
          return;
        }
      }

      // 4c. Clicking inside a closed room selects & points out that room row in the Room Schedule table
      if (!e.shiftKey && activeTool === 'select' && detectedRooms.length > 0) {
        const hitRoom = detectedRooms.find((r) => pointInPolygon(rawWorld, r.polygon));
        if (hitRoom) {
          onSelectRoom(hitRoom.id);
          onSelectGroup([], []);
          onSelectLabel(null);
          onSelectDimension(null);
          onSelectArea(null);
          return;
        }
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
        onSelectRoom(null);
        onSelectGroup([], []);
        onSelectLabel(null);
        onSelectDimension(null);
        onSelectArea(null);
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

    if (draggingCompass) {
      const compassCenter = { x: underlayWidth - 38, y: 38 };
      const dx = rawWorld.x - compassCenter.x;
      const dy = rawWorld.y - compassCenter.y;
      if (Math.hypot(dx, dy) > 2) {
        const rawDeg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
        const step = e.shiftKey ? 1 : 5;
        onChangeNorthAngle(Math.round(rawDeg / step) * step);
      }
      return;
    }

    if (draggingGridLine && structuralGrid && onChangeStructuralGrid) {
      const rawPos = draggingGridLine.axis === 'vertical' ? rawWorld.x : rawWorld.y;
      const nextGrid = moveGridLine(
        structuralGrid,
        draggingGridLine.axis,
        draggingGridLine.lineId,
        rawPos,
        { width: underlayWidth, height: underlayHeight }
      );
      onChangeStructuralGrid(nextGrid, false);
      return;
    }

    const hitGridHover = hitTestGridBubble(rawWorld);
    if (
      hitGridHover?.axis !== hoveredGridLine?.axis ||
      hitGridHover?.lineId !== hoveredGridLine?.lineId
    ) {
      setHoveredGridLine(hitGridHover);
    }

    const nearCompass =
      distance(rawWorld, { x: underlayWidth - 38, y: 38 }) <= Math.max(22, 22 / zoom);
    if (nearCompass !== compassHovered) {
      setCompassHovered(nearCompass);
    }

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
      if (layers.snapEnabled && (layers.snapToEndpoints || layers.autoWeldCorners)) {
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

    if (draggingAreaVertex) {
      if (
        !draggingAreaVertex.moved &&
        distance(rawWorld, draggingAreaVertex.downWorld) < 3 / zoom
      ) {
        return;
      }
      if (!draggingAreaVertex.moved) {
        setDraggingAreaVertex((prev) => (prev ? { ...prev, moved: true } : null));
      }
      const area = areaMeasurements.find((a) => a.id === draggingAreaVertex.areaId);
      const anchor =
        area && area.points.length > 1
          ? area.points[
              (draggingAreaVertex.vertexIndex - 1 + area.points.length) % area.points.length
            ]
          : null;
      const snapped = computeSnappedWorld(rawWorld, anchor, null, e.ctrlKey, true);
      setSnapState(snapped);
      onMoveAreaVertex(
        draggingAreaVertex.areaId,
        draggingAreaVertex.vertexIndex,
        snapped.point,
        false
      );
      return;
    }

    if (draggingAreaBody) {
      const dx = rawWorld.x - draggingAreaBody.downWorld.x;
      const dy = rawWorld.y - draggingAreaBody.downWorld.y;
      if (!draggingAreaBody.moved && Math.hypot(dx, dy) < 3 / zoom) {
        return;
      }
      if (!draggingAreaBody.moved) {
        setDraggingAreaBody((prev) => (prev ? { ...prev, moved: true } : null));
      }
      onMoveAreaBody(
        draggingAreaBody.areaId,
        draggingAreaBody.origPoints,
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
      activeTool === 'area' ||
      activeTool === 'calibrate'
    ) {
      const anchor =
        activeTool === 'calibrate'
          ? calPointA
          : activeTool === 'dimension'
          ? dimStart
          : activeTool === 'area'
          ? areaPoints.length > 0
            ? areaPoints[areaPoints.length - 1]
            : null
          : drawStart;
      setSnapState(
        computeSnappedWorld(
          rawWorld,
          anchor,
          null,
          e.ctrlKey && activeTool !== 'calibrate',
          activeTool === 'area' || activeTool === 'dimension',
          activeTool === 'area' ? areaPoints : []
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
    if (draggingGridLine && structuralGrid && onChangeStructuralGrid) {
      onChangeStructuralGrid(structuralGrid, true);
      setDraggingGridLine(null);
      return;
    }
    if (draggingCompass) {
      setDraggingCompass(false);
      return;
    }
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
        if (layers.snapEnabled && (layers.snapToEndpoints || layers.autoWeldCorners)) {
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
    if (draggingAreaVertex) {
      if (draggingAreaVertex.moved) {
        const rawWorld = screenToWorld(e.clientX, e.clientY);
        const area = areaMeasurements.find((a) => a.id === draggingAreaVertex.areaId);
        const anchor =
          area && area.points.length > 1
            ? area.points[
                (draggingAreaVertex.vertexIndex - 1 + area.points.length) % area.points.length
              ]
            : null;
        const snapped = computeSnappedWorld(rawWorld, anchor, null, e.ctrlKey, true);
        onMoveAreaVertex(
          draggingAreaVertex.areaId,
          draggingAreaVertex.vertexIndex,
          snapped.point,
          true
        );
      }
      setDraggingAreaVertex(null);
    }
    if (draggingAreaBody) {
      if (draggingAreaBody.moved) {
        const rawWorld = screenToWorld(e.clientX, e.clientY);
        const dx = rawWorld.x - draggingAreaBody.downWorld.x;
        const dy = rawWorld.y - draggingAreaBody.downWorld.y;
        onMoveAreaBody(
          draggingAreaBody.areaId,
          draggingAreaBody.origPoints,
          dx,
          dy,
          true
        );
      }
      setDraggingAreaBody(null);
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
    if (activeTool === 'area') {
      if (areaPoints.length >= 3) {
        onAddAreaMeasurement(areaPoints);
        setAreaPoints([]);
      }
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
    draggingGridLine?.axis === 'vertical' || hoveredGridLine?.axis === 'vertical'
      ? 'cursor-ew-resize'
      : draggingGridLine?.axis === 'horizontal' || hoveredGridLine?.axis === 'horizontal'
      ? 'cursor-ns-resize'
      : draggingCompass || compassHovered
      ? 'cursor-pointer'
      : isPanning || activeTool === 'pan' || spacePressed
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
      : activeTool === 'area'
      ? areaPoints.length >= 3
        ? `${areaPoints.length} corners placed · Click start corner, double-click, or press Enter to close & update Room Schedule`
        : areaPoints.length > 0
        ? `${areaPoints.length} corner${areaPoints.length === 1 ? '' : 's'} placed · Keep clicking inner wall corners (Esc to cancel)`
        : 'Click inner wall corners to trace a carpet area polygon and update the Room Schedule'
      : activeTool === 'calibrate'
      ? calPointA
        ? 'Click second reference point to set real-world scale'
        : 'Click first reference point on a known wall or scale bar'
      : activeTool === 'label'
      ? 'Click anywhere on the plan to place a manual label'
      : activeTool === 'pan'
      ? 'Drag canvas to pan · Scroll to zoom'
      : 'Click room to sync with table · Shift+Click multi-select · Ctrl+Click move point';

  return (
    <div
      ref={containerRef}
      data-testid="drafting-canvas"
      data-tool={activeTool}
      data-wall-count={walls.length}
      data-opening-count={openings.length}
      data-dimension-count={dimensions.length}
      data-area-count={areaMeasurements.length}
      data-label-count={labels.length}
      data-selected-walls={selectedWallIds.length}
      data-selected-openings={selectedOpeningIds.length}
      data-selected-dimension={selectedDimensionId ?? ''}
      data-selected-area={selectedAreaId ?? ''}
      data-selected-room={selectedRoomId ?? ''}
      data-active-point={activeWallPoint ? `${activeWallPoint.wallId}:${activeWallPoint.endpoint}` : ''}
      data-calibrated={calibration.isCalibrated ? 'true' : 'false'}
      data-hvac-tagged-rooms={Object.keys(roomHvacTags).length}
      data-hvac-partition-spans={partitionHvacSpans.filter((s) => s.hasTaggedSide).length}
      data-grid-cols={structuralGrid?.verticalLines.length ?? 0}
      data-grid-rows={structuralGrid?.horizontalLines.length ?? 0}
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

      {/* Floating Snap On/Off Quick Bar */}
      <div
        role="toolbar"
        aria-label="Snapping controls"
        className="absolute top-3 left-3 z-20 flex items-center gap-1 bg-white/95 border border-slate-200 rounded-md px-1.5 py-1 shadow-xs"
      >
        <button
          type="button"
          data-testid="snap-master-toggle"
          aria-pressed={layers.snapEnabled}
          onClick={() => onUpdateLayers({ snapEnabled: !layers.snapEnabled })}
          data-tooltip="Toggle all drawing and endpoint snapping on or off"
          data-shortcut="S"
          className={`px-2 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            layers.snapEnabled
              ? 'bg-slate-900 text-white'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
          }`}
        >
          Snap {layers.snapEnabled ? 'ON' : 'OFF'}
        </button>

        <span className="h-4 w-px bg-slate-200 mx-0.5 shrink-0" />

        <button
          type="button"
          data-testid="snap-weld-toggle"
          aria-pressed={layers.autoWeldCorners}
          onClick={() =>
            onUpdateLayers({ autoWeldCorners: !layers.autoWeldCorners })
          }
          data-tooltip="Automatically snap-weld nearby wall endpoints and miter corners flush"
          className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            !layers.snapEnabled
              ? 'opacity-45 text-slate-500 hover:bg-slate-100'
              : layers.autoWeldCorners
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Weld
        </button>

        <button
          type="button"
          data-testid="snap-endpoints-toggle"
          aria-pressed={layers.snapToEndpoints}
          onClick={() =>
            onUpdateLayers({ snapToEndpoints: !layers.snapToEndpoints })
          }
          data-tooltip="Snap cursor to wall endpoints, midpoints, and T-junctions"
          className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            !layers.snapEnabled
              ? 'opacity-45 text-slate-500 hover:bg-slate-100'
              : layers.snapToEndpoints
              ? 'bg-blue-50 text-blue-700 border border-blue-200'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Endpoint
        </button>

        <button
          type="button"
          data-testid="snap-grid-toggle"
          aria-pressed={layers.snapToGrid}
          onClick={() => onUpdateLayers({ snapToGrid: !layers.snapToGrid })}
          data-tooltip="Snap wall and measurement points to the 25 cm drafting grid"
          className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            !layers.snapEnabled
              ? 'opacity-45 text-slate-500 hover:bg-slate-100'
              : layers.snapToGrid
              ? 'bg-blue-50 text-blue-700 border border-blue-200'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Grid
        </button>

        <button
          type="button"
          data-testid="snap-ortho-toggle"
          aria-pressed={layers.orthoLock}
          onClick={() => onUpdateLayers({ orthoLock: !layers.orthoLock })}
          data-tooltip="Lock drawing angles to clean 45-degree and 90-degree increments"
          className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            !layers.snapEnabled
              ? 'opacity-45 text-slate-500 hover:bg-slate-100'
              : layers.orthoLock
              ? 'bg-blue-50 text-blue-700 border border-blue-200'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Ortho
        </button>

        <span className="h-4 w-px bg-slate-200 mx-0.5 shrink-0" />

        <button
          type="button"
          data-testid="toggle-structural-grid-toolbar"
          aria-pressed={Boolean(
            layers.showStructuralGrid !== false &&
              structuralGrid?.enabled &&
              (structuralGrid.verticalLines.length > 0 || structuralGrid.horizontalLines.length > 0)
          )}
          onClick={() => {
            const hasLines =
              structuralGrid &&
              (structuralGrid.verticalLines.length > 0 || structuralGrid.horizontalLines.length > 0);
            if (!hasLines && onQuickGenerateStructuralGrid) {
              onQuickGenerateStructuralGrid();
              return;
            }
            const currentlyOn =
              layers.showStructuralGrid !== false && Boolean(structuralGrid?.enabled);
            onUpdateLayers({ showStructuralGrid: !currentlyOn });
          }}
          data-tooltip="Show or hide numbered (1, 2, 3) and lettered (A, B, C) structural grid lines"
          className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            layers.showStructuralGrid !== false &&
            structuralGrid?.enabled &&
            (structuralGrid.verticalLines.length > 0 || structuralGrid.horizontalLines.length > 0)
              ? 'bg-blue-50 text-blue-700 border border-blue-200'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Axes 1/A
        </button>
      </div>

      {/* Contextual drafting hint bar */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex items-center justify-between gap-4">
        <div className="bg-white/95 border border-slate-200 rounded-md px-3 py-1.5 text-xs text-slate-700 shadow-xs">
          {statusText}
        </div>
        {cursorWorld && (
          <div className="bg-white/95 border border-slate-200 rounded-md px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-600 shadow-xs whitespace-nowrap shrink-0">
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
            data-tooltip="Save this manual label onto the floor plan"
            className="px-2.5 py-1 text-xs font-medium text-white bg-blue-600 rounded hover:bg-blue-700 cursor-pointer"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => setLabelPrompt(null)}
            data-tooltip="Cancel placing or editing this label"
            className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            Cancel
          </button>
        </form>
      )}
    </div>
  );
};
