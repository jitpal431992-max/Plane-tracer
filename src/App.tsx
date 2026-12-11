import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalibrationModal } from './components/CalibrationModal';
import { DraftingCanvas } from './components/DraftingCanvas';
import { ExportModal } from './components/ExportModal';
import { InspectorPanel } from './components/InspectorPanel';
import { ToolRail } from './components/ToolRail';
import { ButtonTooltipLayer } from './components/TooltipHelper';
import { TopBar } from './components/TopBar';
import type {
  ActiveWallPoint,
  AreaMeasurement,
  CalibrationState,
  DoorVariant,
  DrawingTextHint,
  LabelMode,
  LayerSettings,
  ManualDimension,
  OpeningDefaults,
  OpeningKind,
  PlanLabel,
  Point,
  RoomScheduleRow,
  ToolMode,
  UnitType,
  WallKind,
  WallLineWeights,
  WallOpening,
  WallSegment,
} from './types/floorplan';
import { traceWallsFromImageData } from './utils/autoTrace';
import {
  buildDrawingSvg,
  buildPdfFromJpeg,
  renderSvgToRasterBlob,
  triggerFileDownload,
} from './utils/exportDrawing';
import {
  alignWallToAxis,
  buildRoomScheduleRows,
  computeAreaMeasurementMetrics,
  computeCalibration,
  computeDimensionMetrics,
  computeScheduleSummary,
  deleteSelectionGroup,
  detectClosedRooms,
  distance,
  extractSvgTextHints,
  formatArea,
  metersToUnit,
  moveAreaMeasurement,
  moveManualDimension,
  moveWallGroup,
  normalizeNorthAngle,
  pointInPolygon,
  positionAreaVertex,
  positionDimensionEndpoint,
  positionWallPoint,
  rescaleAreaMeasurementsForCalibration,
  rescaleDimensionsForCalibration,
  rescaleGeometryForCalibration,
  resizeWallToLength,
  resolveRoomNameFromDrawing,
  snapWeldPoint,
  splitWallAtMidpoint,
  weldMovedWallGroup,
  weldWallEndpoint,
} from './utils/geometry';

const STORAGE_KEY = 'plantrace-studio-state-v1';
const DEFAULT_SHEET_SIZE = { width: 1200, height: 820 };

interface SnapshotState {
  walls: WallSegment[];
  openings: WallOpening[];
  labels: PlanLabel[];
  dimensions: ManualDimension[];
  areaMeasurements: AreaMeasurement[];
}

const DEFAULT_CALIBRATION: CalibrationState = {
  isCalibrated: false,
  pxPerMeter: 100,
  unit: 'm',
  locked: true,
};

const DEFAULT_LAYERS: LayerSettings = {
  showUnderlay: true,
  underlayOpacity: 0.45,
  showGrid: true,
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
};

const DEFAULT_OPENING_DEFAULTS: OpeningDefaults = {
  doorWidthMeters: 0.9,
  doorHeightMeters: 2.1,
  windowWidthMeters: 1.2,
  windowHeightMeters: 1.2,
  windowSillMeters: 0.9,
};

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  const [underlayDataUrl, setUnderlayDataUrl] = useState<string | null>(null);
  const [underlayImage, setUnderlayImage] = useState<HTMLImageElement | null>(null);
  const [underlaySize, setUnderlaySize] = useState(DEFAULT_SHEET_SIZE);

  const [walls, setWalls] = useState<WallSegment[]>([]);
  const [openings, setOpenings] = useState<WallOpening[]>([]);
  const [dimensions, setDimensions] = useState<ManualDimension[]>([]);
  const [areaMeasurements, setAreaMeasurements] = useState<AreaMeasurement[]>([]);
  const [labels, setLabels] = useState<PlanLabel[]>([]);
  const [calibration, setCalibration] = useState<CalibrationState>(DEFAULT_CALIBRATION);
  const [labelMode, setLabelMode] = useState<LabelMode>('both');
  const [layers, setLayers] = useState<LayerSettings>(DEFAULT_LAYERS);

  const [activeTool, setActiveTool] = useState<ToolMode>('outer-wall');
  const [selectedWallIds, setSelectedWallIds] = useState<string[]>([]);
  const [selectedOpeningIds, setSelectedOpeningIds] = useState<string[]>([]);
  const [selectedLabelId, setSelectedLabelId] = useState<string | null>(null);
  const [selectedDimensionId, setSelectedDimensionId] = useState<string | null>(null);
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);
  const [activeWallPoint, setActiveWallPoint] = useState<ActiveWallPoint | null>(null);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);
  const [wallLineWeights, setWallLineWeights] = useState<WallLineWeights>({
    outerMm: 240,
    innerMm: 110,
  });
  const [defaultDoorVariant, setDefaultDoorVariant] =
    useState<DoorVariant>('single');
  const [openingDefaults, setOpeningDefaults] = useState<OpeningDefaults>(
    DEFAULT_OPENING_DEFAULTS
  );
  const [drawingTextHints, setDrawingTextHints] = useState<DrawingTextHint[]>([]);
  const [northAngleDeg, setNorthAngleDeg] = useState<number>(0);

  const [zoom, setZoom] = useState(0.85);
  const [pan, setPan] = useState<Point>({ x: 40, y: 40 });
  const [fitNonce, setFitNonce] = useState(0);

  // Undo / Redo stacks
  const [past, setPast] = useState<SnapshotState[]>([]);
  const [future, setFuture] = useState<SnapshotState[]>([]);

  // Modal states
  const [pendingCalibrationSpan, setPendingCalibrationSpan] = useState<{
    pointA: Point;
    pointB: Point;
  } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  // Toast feedback banner
  const [notice, setNotice] = useState<string | null>(null);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3200);
    return () => clearTimeout(t);
  }, [notice]);

  // Load image element whenever underlayDataUrl changes
  useEffect(() => {
    if (!underlayDataUrl) {
      setUnderlayImage(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      setUnderlayImage(img);
      setUnderlaySize({
        width: img.naturalWidth || DEFAULT_SHEET_SIZE.width,
        height: img.naturalHeight || DEFAULT_SHEET_SIZE.height,
      });
    };
    img.src = underlayDataUrl;
  }, [underlayDataUrl]);

  // Initialize from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.walls)) setWalls(parsed.walls);
        if (Array.isArray(parsed.openings)) setOpenings(parsed.openings);
        if (Array.isArray(parsed.dimensions)) setDimensions(parsed.dimensions);
        if (Array.isArray(parsed.areaMeasurements)) setAreaMeasurements(parsed.areaMeasurements);
        if (Array.isArray(parsed.labels)) setLabels(parsed.labels);
        if (parsed.calibration) setCalibration(parsed.calibration);
        if (parsed.labelMode) setLabelMode(parsed.labelMode);
        if (parsed.layers) setLayers((prev) => ({ ...prev, ...parsed.layers }));
        if (parsed.wallLineWeights) {
          setWallLineWeights((prev) => ({ ...prev, ...parsed.wallLineWeights }));
        }
        if (parsed.defaultDoorVariant === 'single' || parsed.defaultDoorVariant === 'double') {
          setDefaultDoorVariant(parsed.defaultDoorVariant);
        }
        if (parsed.openingDefaults) {
          setOpeningDefaults((prev) => ({ ...prev, ...parsed.openingDefaults }));
        }
        if (Array.isArray(parsed.drawingTextHints)) {
          setDrawingTextHints(parsed.drawingTextHints);
        }
        if (parsed.underlayDataUrl) {
          setUnderlayDataUrl(parsed.underlayDataUrl);
        }
        if (typeof parsed.northAngleDeg === 'number') {
          setNorthAngleDeg(normalizeNorthAngle(parsed.northAngleDeg));
        }
      }
    } catch {
      // Ignore corrupted localStorage
    }
  }, []);

  // Persist project state cleanly
  useEffect(() => {
    try {
      const payload = {
        walls,
        openings,
        dimensions,
        areaMeasurements,
        labels,
        calibration,
        labelMode,
        layers,
        wallLineWeights,
        defaultDoorVariant,
        openingDefaults,
        underlayDataUrl,
        drawingTextHints,
        northAngleDeg,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [
    walls,
    openings,
    dimensions,
    areaMeasurements,
    labels,
    calibration,
    labelMode,
    layers,
    wallLineWeights,
    defaultDoorVariant,
    openingDefaults,
    underlayDataUrl,
    drawingTextHints,
    northAngleDeg,
  ]);

  const commitHistory = useCallback(
    (
      nextWalls: WallSegment[],
      nextLabels: PlanLabel[],
      nextOpenings: WallOpening[] = openings,
      nextDimensions: ManualDimension[] = dimensions,
      nextAreaMeasurements: AreaMeasurement[] = areaMeasurements
    ) => {
      setPast((prev) => [
        ...prev.slice(-39),
        { walls, openings, labels, dimensions, areaMeasurements },
      ]);
      setFuture([]);
      setWalls(nextWalls);
      setOpenings(nextOpenings);
      setLabels(nextLabels);
      setDimensions(nextDimensions);
      setAreaMeasurements(nextAreaMeasurements);
    },
    [walls, openings, labels, dimensions, areaMeasurements]
  );

  const clearAllSelections = useCallback(() => {
    setSelectedWallIds([]);
    setSelectedOpeningIds([]);
    setSelectedLabelId(null);
    setSelectedDimensionId(null);
    setSelectedAreaId(null);
    setActiveWallPoint(null);
  }, []);

  const handleUndo = useCallback(() => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setFuture((f) => [
      { walls, openings, labels, dimensions, areaMeasurements },
      ...f,
    ]);
    setPast((p) => p.slice(0, -1));
    setWalls(prev.walls);
    setOpenings(prev.openings);
    setLabels(prev.labels);
    setDimensions(prev.dimensions ?? []);
    setAreaMeasurements(prev.areaMeasurements ?? []);
    clearAllSelections();
  }, [past, walls, openings, labels, dimensions, areaMeasurements, clearAllSelections]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setPast((p) => [
      ...p,
      { walls, openings, labels, dimensions, areaMeasurements },
    ]);
    setFuture((f) => f.slice(1));
    setWalls(next.walls);
    setOpenings(next.openings);
    setLabels(next.labels);
    setDimensions(next.dimensions ?? []);
    setAreaMeasurements(next.areaMeasurements ?? []);
    clearAllSelections();
  }, [future, walls, openings, labels, dimensions, areaMeasurements, clearAllSelections]);

  // Real-time closed room detection (carpet area) & room-wise schedule
  const detectedRooms = useMemo(
    () => detectClosedRooms(walls, calibration.pxPerMeter),
    [walls, calibration.pxPerMeter]
  );

  const roomScheduleRows = useMemo(
    () =>
      buildRoomScheduleRows(
        detectedRooms,
        labels,
        calibration.unit,
        drawingTextHints,
        areaMeasurements,
        calibration.pxPerMeter,
        walls,
        openings,
        northAngleDeg
      ),
    [
      detectedRooms,
      labels,
      calibration.unit,
      drawingTextHints,
      areaMeasurements,
      calibration.pxPerMeter,
      walls,
      openings,
      northAngleDeg,
    ]
  );

  const scheduleSummary = useMemo(
    () =>
      computeScheduleSummary(
        walls,
        openings,
        detectedRooms,
        calibration.pxPerMeter,
        northAngleDeg
      ),
    [walls, openings, detectedRooms, calibration.pxPerMeter, northAngleDeg]
  );

  const totalRoomAreaSqM = useMemo(
    () => roomScheduleRows.reduce((sum, r) => sum + r.areaMetersSq, 0),
    [roomScheduleRows]
  );

  const handleSelectTool = useCallback(
    (tool: ToolMode) => {
      setActiveTool(tool);
      if (tool !== 'select' && tool !== 'multi-select') {
        clearAllSelections();
      }
    },
    [clearAllSelections]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if (e.key === 'Escape') {
        setActiveWallPoint(null);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedWallIds.length > 0 || selectedOpeningIds.length > 0) {
          e.preventDefault();
          const res = deleteSelectionGroup(
            walls,
            openings,
            selectedWallIds,
            selectedOpeningIds
          );
          const count = selectedWallIds.length + selectedOpeningIds.length;
          commitHistory(res.walls, labels, res.openings);
          setSelectedWallIds([]);
          setSelectedOpeningIds([]);
          setActiveWallPoint(null);
          if (count > 1) {
            showNotice(`Deleted ${count} selected items`);
          }
        } else if (selectedAreaId) {
          e.preventDefault();
          commitHistory(
            walls,
            labels,
            openings,
            dimensions,
            areaMeasurements.filter((a) => a.id !== selectedAreaId)
          );
          setSelectedAreaId(null);
        } else if (selectedDimensionId) {
          e.preventDefault();
          commitHistory(
            walls,
            labels,
            openings,
            dimensions.filter((d) => d.id !== selectedDimensionId)
          );
          setSelectedDimensionId(null);
        } else if (selectedLabelId) {
          e.preventDefault();
          commitHistory(
            walls,
            labels.filter((l) => l.id !== selectedLabelId),
            openings
          );
          setSelectedLabelId(null);
        }
        return;
      }

      if (
        (selectedWallIds.length > 0 || selectedDimensionId || selectedAreaId) &&
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown')
      ) {
        e.preventDefault();
        const stepPx = (e.shiftKey ? 0.1 : 0.02) * calibration.pxPerMeter;
        const dx =
          e.key === 'ArrowLeft' ? -stepPx : e.key === 'ArrowRight' ? stepPx : 0;
        const dy =
          e.key === 'ArrowUp' ? -stepPx : e.key === 'ArrowDown' ? stepPx : 0;
        if (selectedWallIds.length > 0) {
          const updated = moveWallGroup(walls, selectedWallIds, dx, dy);
          commitHistory(updated, labels, openings);
        } else if (selectedAreaId) {
          const updatedAreas = moveAreaMeasurement(areaMeasurements, selectedAreaId, dx, dy);
          commitHistory(walls, labels, openings, dimensions, updatedAreas);
        } else if (selectedDimensionId) {
          const updatedDims = moveManualDimension(dimensions, selectedDimensionId, dx, dy);
          commitHistory(walls, labels, openings, updatedDims);
        }
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'r' && selectedOpeningIds.length === 1 && selectedWallIds.length === 0) {
        const selOp = openings.find((o) => o.id === selectedOpeningIds[0]);
        if (selOp && selOp.kind === 'door') {
          e.preventDefault();
          const nextRot = ((selOp.rotationDeg ?? 0) + 90) % 360;
          commitHistory(
            walls,
            labels,
            openings.map((o) =>
              o.id === selOp.id ? { ...o, rotationDeg: nextRot } : o
            )
          );
          return;
        }
      }
      if (e.ctrlKey || e.metaKey) return;
      if (key === 'v') handleSelectTool('select');
      else if (key === 'm') handleSelectTool('multi-select');
      else if (key === 'o') handleSelectTool('outer-wall');
      else if (key === 'i') handleSelectTool('inner-wall');
      else if (key === 'd') handleSelectTool('door');
      else if (key === 'w') handleSelectTool('window');
      else if (key === 'n') handleSelectTool('dimension');
      else if (key === 'a') handleSelectTool('area');
      else if (key === 'c') handleSelectTool('calibrate');
      else if (key === 'l') handleSelectTool('label');
      else if (key === 'h') handleSelectTool('pan');
      else if (key === 's') {
        setLayers((prev) => {
          const nextSnap = !prev.snapEnabled;
          showNotice(nextSnap ? 'Snapping ON' : 'Snapping OFF');
          return { ...prev, snapEnabled: nextSnap };
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    areaMeasurements,
    calibration.pxPerMeter,
    commitHistory,
    dimensions,
    handleRedo,
    handleSelectTool,
    handleUndo,
    labels,
    openings,
    selectedAreaId,
    selectedDimensionId,
    selectedLabelId,
    selectedOpeningIds,
    selectedWallIds,
    showNotice,
    walls,
  ]);

  // Handlers
  const handleUploadImage = (file: File) => {
    const isSvg =
      file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');

    if (isSvg) {
      const textReader = new FileReader();
      textReader.onload = () => {
        if (typeof textReader.result === 'string') {
          setDrawingTextHints(extractSvgTextHints(textReader.result));
        }
      };
      textReader.readAsText(file);
    } else {
      setDrawingTextHints([]);
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUnderlayDataUrl(reader.result);
        setLayers((prev) => ({ ...prev, showUnderlay: true }));
        setFitNonce((n) => n + 1);
        showNotice(`Loaded floor plan: ${file.name}`);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUpdateWallLineWeights = (patch: Partial<WallLineWeights>) => {
    const next = { ...wallLineWeights, ...patch };
    setWallLineWeights(next);
    if (walls.length > 0) {
      const updated = walls.map((w) => {
        if (w.kind === 'outer' && patch.outerMm !== undefined) {
          return { ...w, thicknessMeters: patch.outerMm / 1000 };
        }
        if (w.kind === 'inner' && patch.innerMm !== undefined) {
          return { ...w, thicknessMeters: patch.innerMm / 1000 };
        }
        return w;
      });
      setWalls(updated);
    }
  };

  const handleChangeDefaultDoorVariant = (variant: DoorVariant) => {
    setDefaultDoorVariant(variant);
    setOpeningDefaults((prev) => {
      if (variant === 'double' && Math.abs(prev.doorWidthMeters - 0.9) < 0.05) {
        return { ...prev, doorWidthMeters: 1.5 };
      }
      if (variant === 'single' && Math.abs(prev.doorWidthMeters - 1.5) < 0.05) {
        return { ...prev, doorWidthMeters: 0.9 };
      }
      return prev;
    });
  };

  const handleUpdateOpeningDefaults = (patch: Partial<OpeningDefaults>) => {
    setOpeningDefaults((prev) => ({ ...prev, ...patch }));
  };

  const handleAddWall = (start: Point, end: Point, kind: WallKind) => {
    const weldTolPx = 18 / zoom;
    const canWeld = layers.snapEnabled && layers.autoWeldCorners;
    const weldedStart = canWeld
      ? snapWeldPoint(start, walls, weldTolPx).point
      : start;
    const weldedEnd = canWeld
      ? snapWeldPoint(end, walls, weldTolPx).point
      : end;
    if (distance(weldedStart, weldedEnd) < 2) return;

    const newWall: WallSegment = {
      id: makeId('wall'),
      start: weldedStart,
      end: weldedEnd,
      kind,
      thicknessMeters:
        kind === 'outer'
          ? wallLineWeights.outerMm / 1000
          : wallLineWeights.innerMm / 1000,
      showDimension: true,
    };
    commitHistory([...walls, newWall], labels, openings);
    setSelectedWallIds([newWall.id]);
    setSelectedOpeningIds([]);
    setSelectedLabelId(null);
    setActiveWallPoint(null);
  };

  const handleAddOpening = (wallId: string, t: number, kind: OpeningKind) => {
    const newOpening: WallOpening = {
      id: makeId(kind),
      wallId,
      t,
      kind,
      widthMeters:
        kind === 'door'
          ? openingDefaults.doorWidthMeters
          : openingDefaults.windowWidthMeters,
      heightMeters:
        kind === 'door'
          ? openingDefaults.doorHeightMeters
          : openingDefaults.windowHeightMeters,
      sillHeightMeters:
        kind === 'window' ? openingDefaults.windowSillMeters : undefined,
      swingSide: 1,
      doorVariant: kind === 'door' ? defaultDoorVariant : undefined,
      hingeEnd: kind === 'door' ? 'start' : undefined,
      rotationDeg: kind === 'door' ? 0 : undefined,
    };
    commitHistory(walls, labels, [...openings, newOpening]);
    setSelectedOpeningIds([newOpening.id]);
    setSelectedWallIds([]);
    setSelectedLabelId(null);
    setActiveWallPoint(null);
  };

  const handleSelectGroup = (wallIds: string[], openingIds: string[]) => {
    setSelectedWallIds(wallIds);
    setSelectedOpeningIds(openingIds);
    if (activeWallPoint && !wallIds.includes(activeWallPoint.wallId)) {
      setActiveWallPoint(null);
    }
  };

  const handleToggleSelectWall = (id: string) => {
    setSelectedWallIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    setActiveWallPoint(null);
  };

  const handleToggleSelectOpening = (id: string) => {
    setSelectedOpeningIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    setActiveWallPoint(null);
  };

  const handleMoveOpening = (id: string, newT: number, commit: boolean) => {
    const updated = openings.map((o) => (o.id === id ? { ...o, t: newT } : o));
    if (commit) {
      commitHistory(walls, labels, updated);
    } else {
      setOpenings(updated);
    }
  };

  const handleUpdateOpening = (id: string, patch: Partial<WallOpening>) => {
    commitHistory(
      walls,
      labels,
      openings.map((o) => (o.id === id ? { ...o, ...patch } : o))
    );
  };

  const handleDeleteOpening = (id: string) => {
    commitHistory(
      walls,
      labels,
      openings.filter((o) => o.id !== id)
    );
    setSelectedOpeningIds((prev) => prev.filter((item) => item !== id));
  };

  const handleMoveWallEndpoint = (
    id: string,
    endpoint: 'start' | 'end',
    newPoint: Point,
    commit: boolean
  ) => {
    const weldTolPx = 18 / zoom;
    const canWeld = layers.snapEnabled && layers.autoWeldCorners;
    const targetPoint = canWeld
      ? snapWeldPoint(newPoint, walls, weldTolPx, id).point
      : newPoint;
    let updated = positionWallPoint(walls, id, endpoint, targetPoint);
    if (commit) {
      if (canWeld) {
        updated = weldWallEndpoint(updated, id, endpoint, weldTolPx);
      }
      commitHistory(updated, labels, openings);
    } else {
      setWalls(updated);
    }
  };

  const handleMoveWallGroup = (
    origWalls: Array<{ id: string; start: Point; end: Point }>,
    dx: number,
    dy: number,
    commit: boolean
  ) => {
    const origMap = new Map(origWalls.map((w) => [w.id, w]));
    let updated = walls.map((w) => {
      const orig = origMap.get(w.id);
      if (!orig) return w;
      return {
        ...w,
        start: { x: orig.start.x + dx, y: orig.start.y + dy },
        end: { x: orig.end.x + dx, y: orig.end.y + dy },
      };
    });
    if (commit) {
      if (layers.snapEnabled && layers.autoWeldCorners) {
        updated = weldMovedWallGroup(
          updated,
          origWalls.map((w) => w.id),
          18 / zoom
        );
      }
      commitHistory(updated, labels, openings);
    } else {
      setWalls(updated);
    }
  };

  const handleNudgeSelectedGroup = (dxMeters: number, dyMeters: number) => {
    if (selectedWallIds.length === 0) return;
    const dx = dxMeters * calibration.pxPerMeter;
    const dy = dyMeters * calibration.pxPerMeter;
    const updated = moveWallGroup(walls, selectedWallIds, dx, dy);
    commitHistory(updated, labels, openings);
  };

  const handleBatchSetSelectedWallsKind = (kind: WallKind) => {
    if (selectedWallIds.length === 0) return;
    const idSet = new Set(selectedWallIds);
    const thicknessMeters =
      kind === 'outer'
        ? wallLineWeights.outerMm / 1000
        : wallLineWeights.innerMm / 1000;
    const updated = walls.map((w) =>
      idSet.has(w.id) ? { ...w, kind, thicknessMeters } : w
    );
    commitHistory(updated, labels, openings);
    showNotice(
      `Updated ${selectedWallIds.length} wall${
        selectedWallIds.length === 1 ? '' : 's'
      } to ${kind === 'outer' ? 'Outer Wall' : 'Inner Partition'}`
    );
  };

  const handleDeleteSelectedGroup = () => {
    if (selectedWallIds.length === 0 && selectedOpeningIds.length === 0) return;
    const count = selectedWallIds.length + selectedOpeningIds.length;
    const res = deleteSelectionGroup(
      walls,
      openings,
      selectedWallIds,
      selectedOpeningIds
    );
    commitHistory(res.walls, labels, res.openings);
    clearAllSelections();
    showNotice(`Deleted ${count} selected item${count === 1 ? '' : 's'}`);
  };

  const handleUpdateWall = (id: string, patch: Partial<WallSegment>) => {
    const updated = walls.map((w) => (w.id === id ? { ...w, ...patch } : w));
    commitHistory(updated, labels, openings);
  };

  const handleResizeWallLength = (id: string, targetLengthInUnit: number) => {
    const updated = walls.map((w) =>
      w.id === id
        ? resizeWallToLength(w, targetLengthInUnit, calibration.unit, calibration.pxPerMeter, 'start')
        : w
    );
    commitHistory(updated, labels, openings);
    showNotice(`Wall resized to ${targetLengthInUnit} ${calibration.unit}`);
  };

  const handleAlignWall = (id: string, axis: 'horizontal' | 'vertical') => {
    const updated = walls.map((w) =>
      w.id === id ? alignWallToAxis(w, axis) : w
    );
    commitHistory(updated, labels, openings);
    showNotice(
      axis === 'horizontal'
        ? 'Wall aligned horizontally (0°)'
        : 'Wall aligned vertically (90°)'
    );
  };

  const handleSplitWall = (id: string) => {
    const target = walls.find((w) => w.id === id);
    if (!target) return;
    const idA = makeId('wall');
    const idB = makeId('wall');
    const [segA, segB] = splitWallAtMidpoint(target, idA, idB);
    const updatedWalls = walls.flatMap((w) => (w.id === id ? [segA, segB] : [w]));
    const updatedOpenings = openings.map((o) => {
      if (o.wallId !== id) return o;
      if (o.t <= 0.5) {
        return { ...o, wallId: idA, t: Math.min(0.95, o.t * 2) };
      }
      return { ...o, wallId: idB, t: Math.max(0.05, (o.t - 0.5) * 2) };
    });
    commitHistory(updatedWalls, labels, updatedOpenings);
    setSelectedWallIds([idA]);
    setSelectedOpeningIds([]);
    setActiveWallPoint(null);
    showNotice('Split wall at midpoint');
  };

  const handleDeleteWall = (id: string) => {
    commitHistory(
      walls.filter((w) => w.id !== id),
      labels,
      openings.filter((o) => o.wallId !== id)
    );
    setSelectedWallIds((prev) => prev.filter((item) => item !== id));
    if (activeWallPoint?.wallId === id) setActiveWallPoint(null);
  };

  const handleAddManualLabel = (pos: Point, text: string, subtext?: string) => {
    const lbl: PlanLabel = {
      id: makeId('lbl'),
      position: pos,
      text,
      subtext,
      source: 'manual',
      kind: 'callout',
      fontSize: 13,
    };
    commitHistory(walls, [...labels, lbl], openings);
    setSelectedLabelId(lbl.id);
    setSelectedWallIds([]);
    setSelectedOpeningIds([]);
    setActiveWallPoint(null);
  };

  const handleUpdateLabelText = (id: string, text: string) => {
    commitHistory(
      walls,
      labels.map((l) => (l.id === id ? { ...l, text } : l)),
      openings
    );
  };

  const handleUpdateLabel = (id: string, patch: Partial<PlanLabel>) => {
    commitHistory(
      walls,
      labels.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      openings
    );
  };

  const handleMoveLabel = (id: string, newPos: Point, commit: boolean) => {
    const updated = labels.map((l) => (l.id === id ? { ...l, position: newPos } : l));
    if (commit) {
      commitHistory(walls, updated, openings);
    } else {
      setLabels(updated);
    }
  };

  const handleAddDimension = (start: Point, end: Point) => {
    const newDim: ManualDimension = {
      id: makeId('dim'),
      start,
      end,
    };
    commitHistory(walls, labels, openings, [...dimensions, newDim]);
    setSelectedDimensionId(newDim.id);
    setSelectedWallIds([]);
    setSelectedOpeningIds([]);
    setSelectedLabelId(null);
    setActiveWallPoint(null);
    const metrics = computeDimensionMetrics(start, end, calibration);
    showNotice(`Measured distance: ${metrics.formatted}`);
  };

  const handleMoveDimensionEndpoint = (
    id: string,
    endpoint: 'start' | 'end',
    newPoint: Point,
    commit: boolean
  ) => {
    const updated = positionDimensionEndpoint(dimensions, id, endpoint, newPoint);
    if (commit) {
      commitHistory(walls, labels, openings, updated);
    } else {
      setDimensions(updated);
    }
  };

  const handleMoveDimensionBody = (
    id: string,
    origStart: Point,
    origEnd: Point,
    dx: number,
    dy: number,
    commit: boolean
  ) => {
    const updated = dimensions.map((d) =>
      d.id === id
        ? {
            ...d,
            start: { x: origStart.x + dx, y: origStart.y + dy },
            end: { x: origEnd.x + dx, y: origEnd.y + dy },
          }
        : d
    );
    if (commit) {
      commitHistory(walls, labels, openings, updated);
    } else {
      setDimensions(updated);
    }
  };

  const handleUpdateDimension = (id: string, patch: Partial<ManualDimension>) => {
    commitHistory(
      walls,
      labels,
      openings,
      dimensions.map((d) => (d.id === id ? { ...d, ...patch } : d))
    );
  };

  const handleDeleteDimension = (id: string) => {
    commitHistory(
      walls,
      labels,
      openings,
      dimensions.filter((d) => d.id !== id)
    );
    if (selectedDimensionId === id) setSelectedDimensionId(null);
  };

  const handleAddAreaMeasurement = useCallback(
    (points: Point[]) => {
      if (points.length < 3) return;
      const metrics = computeAreaMeasurementMetrics(
        points,
        calibration.pxPerMeter,
        calibration.unit,
        calibration.isCalibrated
      );
      if (metrics.areaPx < 25) return;

      const enclosingRoom = detectedRooms.find((r) =>
        pointInPolygon(metrics.centroid, r.polygon)
      );
      const newArea: AreaMeasurement = {
        id: makeId('area'),
        points: points.map((p) => ({ ...p })),
        targetRoomId: enclosingRoom ? enclosingRoom.id : null,
      };
      commitHistory(walls, labels, openings, dimensions, [...areaMeasurements, newArea]);
      setSelectedAreaId(newArea.id);
      setSelectedDimensionId(null);
      setSelectedWallIds([]);
      setSelectedOpeningIds([]);
      setSelectedLabelId(null);
      setActiveWallPoint(null);
      setActiveTool('select');

      if (enclosingRoom) {
        const roomName = resolveRoomNameFromDrawing(
          enclosingRoom,
          drawingTextHints,
          labels.filter((l) => l.source === 'manual')
        );
        showNotice(`Updated ${roomName} carpet area: ${metrics.areaFormatted}`);
      } else {
        showNotice(`Measured area ${metrics.areaFormatted} added to Room Schedule`);
      }
    },
    [
      areaMeasurements,
      calibration.isCalibrated,
      calibration.pxPerMeter,
      calibration.unit,
      commitHistory,
      detectedRooms,
      dimensions,
      drawingTextHints,
      labels,
      openings,
      showNotice,
      walls,
    ]
  );

  const handleMoveAreaVertex = (
    id: string,
    vertexIndex: number,
    newPoint: Point,
    commit: boolean
  ) => {
    const updated = positionAreaVertex(areaMeasurements, id, vertexIndex, newPoint);
    if (commit) {
      commitHistory(walls, labels, openings, dimensions, updated);
    } else {
      setAreaMeasurements(updated);
    }
  };

  const handleMoveAreaBody = (
    id: string,
    origPoints: Point[],
    dx: number,
    dy: number,
    commit: boolean
  ) => {
    const updated = areaMeasurements.map((a) =>
      a.id === id
        ? {
            ...a,
            points: origPoints.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })),
          }
        : a
    );
    if (commit) {
      commitHistory(walls, labels, openings, dimensions, updated);
    } else {
      setAreaMeasurements(updated);
    }
  };

  const handleUpdateAreaMeasurement = (id: string, patch: Partial<AreaMeasurement>) => {
    commitHistory(
      walls,
      labels,
      openings,
      dimensions,
      areaMeasurements.map((a) => (a.id === id ? { ...a, ...patch } : a))
    );
  };

  const handleDeleteAreaMeasurement = (id: string) => {
    commitHistory(
      walls,
      labels,
      openings,
      dimensions,
      areaMeasurements.filter((a) => a.id !== id)
    );
    if (selectedAreaId === id) setSelectedAreaId(null);
  };

  const handleDeleteLabel = (id: string) => {
    commitHistory(
      walls,
      labels.filter((l) => l.id !== id),
      openings
    );
    if (selectedLabelId === id) setSelectedLabelId(null);
  };

  const handleSelectRoomRow = (row: RoomScheduleRow) => {
    if (row.areaMeasurementId) {
      setSelectedAreaId(row.areaMeasurementId);
      setSelectedDimensionId(null);
      setSelectedLabelId(null);
      setSelectedWallIds([]);
      setSelectedOpeningIds([]);
      setActiveWallPoint(null);
      setActiveTool('select');
      return;
    }
    if (row.matchedLabelId) {
      setSelectedLabelId(row.matchedLabelId);
      setSelectedAreaId(null);
      setSelectedWallIds([]);
      setSelectedOpeningIds([]);
      setActiveWallPoint(null);
      setActiveTool('select');
      return;
    }
    const lbl: PlanLabel = {
      id: makeId('room'),
      position: row.room.centroid,
      text: row.label,
      subtext: row.areaFormatted,
      source: 'auto',
      kind: 'room',
      fontSize: 13,
    };
    commitHistory(walls, [...labels, lbl], openings);
    setSelectedLabelId(lbl.id);
    setSelectedAreaId(null);
    setSelectedWallIds([]);
    setSelectedOpeningIds([]);
    setActiveWallPoint(null);
    setActiveTool('select');
  };

  const runAutoLabelRooms = useCallback(
    (targetWalls: WallSegment[], cal: CalibrationState) => {
      const rooms = detectClosedRooms(targetWalls, cal.pxPerMeter);
      const manualLabels = labels.filter((l) => l.source === 'manual');
      const autoRoomLabels: PlanLabel[] = rooms.map((room) => {
        const wStr = metersToUnit(room.widthMeters, cal.unit);
        const hStr = metersToUnit(room.heightMeters, cal.unit);
        const dimPair =
          cal.unit === 'm'
            ? `${wStr.toFixed(1)}×${hStr.toFixed(1)} m`
            : cal.unit === 'ft'
            ? `${wStr.toFixed(1)}×${hStr.toFixed(1)} ft`
            : `${Math.round(wStr)}×${Math.round(hStr)} ${cal.unit}`;
        return {
          id: makeId('room'),
          position: room.centroid,
          text: resolveRoomNameFromDrawing(room, drawingTextHints, manualLabels),
          subtext: `${formatArea(room.areaMetersSq, cal.unit)} · ${dimPair}`,
          source: 'auto' as const,
          kind: 'room' as const,
          fontSize: 13,
        };
      });
      commitHistory(targetWalls, [...manualLabels, ...autoRoomLabels], openings);
      setLayers((prev) => ({
        ...prev,
        showDimensions: true,
        showRoomLabels: true,
      }));
      showNotice(
        rooms.length > 0
          ? `Detected and labeled ${rooms.length} enclosed room${rooms.length === 1 ? '' : 's'}`
          : 'No closed rooms found yet. Connect outer walls into a closed loop to auto-label rooms.'
      );
    },
    [commitHistory, drawingTextHints, labels, openings, showNotice]
  );

  const handleAutoTrace = () => {
    if (!underlayImage) return;
    const offscreen = document.createElement('canvas');
    offscreen.width = underlaySize.width;
    offscreen.height = underlaySize.height;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(underlayImage, 0, 0, underlaySize.width, underlaySize.height);
    const imgData = ctx.getImageData(0, 0, underlaySize.width, underlaySize.height);

    const traced = traceWallsFromImageData(
      {
        width: imgData.width,
        height: imgData.height,
        data: imgData.data,
      },
      {
        outerWallThicknessMeters: wallLineWeights.outerMm / 1000,
        innerWallThicknessMeters: wallLineWeights.innerMm / 1000,
      }
    );

    if (traced.length === 0) {
      showNotice('No clear dark wall lines detected. Adjust image or trace manually.');
      return;
    }

    const nextWalls = traced;
    if (labelMode === 'auto' || labelMode === 'both') {
      const rooms = detectClosedRooms(nextWalls, calibration.pxPerMeter);
      const manualLabels = labels.filter((l) => l.source === 'manual');
      const autoRoomLabels: PlanLabel[] = rooms.map((room) => ({
        id: makeId('room'),
        position: room.centroid,
        text: resolveRoomNameFromDrawing(room, drawingTextHints, manualLabels),
        subtext: formatArea(room.areaMetersSq, calibration.unit),
        source: 'auto' as const,
        kind: 'room' as const,
        fontSize: 13,
      }));
      commitHistory(nextWalls, [...manualLabels, ...autoRoomLabels], []);
      showNotice(
        `Traced ${traced.filter((w) => w.kind === 'outer').length} outer walls & ${
          traced.filter((w) => w.kind === 'inner').length
        } inner partitions`
      );
    } else {
      commitHistory(nextWalls, labels, []);
      showNotice(`Traced ${traced.length} wall segments over floor plan`);
    }
    setActiveTool('select');
  };

  const handleConfirmCalibration = (
    realDistance: number,
    unit: UnitType,
    preserveExistingDimensions: boolean
  ) => {
    if (!pendingCalibrationSpan) return;
    const oldPxPerMeter = calibration.pxPerMeter;
    const nextCal = computeCalibration(
      pendingCalibrationSpan.pointA,
      pendingCalibrationSpan.pointB,
      realDistance,
      unit,
      calibration
    );

    let nextWalls = walls;
    let nextLabels = labels;
    let nextDimensions = dimensions;
    let nextAreaMeasurements = areaMeasurements;

    if (
      preserveExistingDimensions &&
      (walls.length > 0 || dimensions.length > 0 || areaMeasurements.length > 0)
    ) {
      const factor = nextCal.pxPerMeter / oldPxPerMeter;
      nextWalls = rescaleGeometryForCalibration(walls, oldPxPerMeter, nextCal.pxPerMeter, {
        x: 0,
        y: 0,
      });
      nextDimensions = rescaleDimensionsForCalibration(dimensions, oldPxPerMeter, nextCal.pxPerMeter, {
        x: 0,
        y: 0,
      });
      nextAreaMeasurements = rescaleAreaMeasurementsForCalibration(
        areaMeasurements,
        oldPxPerMeter,
        nextCal.pxPerMeter,
        { x: 0, y: 0 }
      );
      nextLabels = labels.map((l) => ({
        ...l,
        position: { x: l.position.x * factor, y: l.position.y * factor },
      }));
    } else {
      const rooms = detectClosedRooms(nextWalls, nextCal.pxPerMeter);
      const manualOnly = labels.filter((l) => l.source === 'manual');
      const existingAuto = labels.filter((l) => l.source === 'auto');
      if (existingAuto.length > 0 && rooms.length > 0) {
        nextLabels = [
          ...manualOnly,
          ...rooms.map((room) => ({
            id: makeId('room'),
            position: room.centroid,
            text: resolveRoomNameFromDrawing(room, drawingTextHints, manualOnly),
            subtext: formatArea(room.areaMetersSq, nextCal.unit),
            source: 'auto' as const,
            kind: 'room' as const,
            fontSize: 13,
          })),
        ];
      }
    }

    setCalibration(nextCal);
    if (
      nextWalls !== walls ||
      nextLabels !== labels ||
      nextDimensions !== dimensions ||
      nextAreaMeasurements !== areaMeasurements
    ) {
      commitHistory(nextWalls, nextLabels, openings, nextDimensions, nextAreaMeasurements);
    }
    setPendingCalibrationSpan(null);
    setActiveTool(
      areaMeasurements.length > 0 && walls.length === 0
        ? 'area'
        : dimensions.length > 0 && walls.length === 0
        ? 'dimension'
        : 'outer-wall'
    );
    showNotice(
      `Calibrated at ${nextCal.pxPerMeter.toFixed(1)} px/m (${realDistance} ${unit})${
        preserveExistingDimensions && walls.length > 0 ? ' · Wall dimensions preserved' : ''
      }`
    );
  };

  const handleChangeUnit = (unit: UnitType) => {
    setCalibration((prev) => ({ ...prev, unit }));
    const existingAuto = labels.filter((l) => l.source === 'auto');
    if (existingAuto.length > 0 && walls.length >= 3) {
      const rooms = detectClosedRooms(walls, calibration.pxPerMeter);
      const manualOnly = labels.filter((l) => l.source === 'manual');
      setLabels([
        ...manualOnly,
        ...rooms.map((room) => ({
          id: makeId('room'),
          position: room.centroid,
          text: resolveRoomNameFromDrawing(room, drawingTextHints, manualOnly),
          subtext: formatArea(room.areaMetersSq, unit),
          source: 'auto' as const,
          kind: 'room' as const,
          fontSize: 13,
        })),
      ]);
    }
  };

  const handleChangeLabelMode = (mode: LabelMode) => {
    setLabelMode(mode);
    if (mode === 'auto') {
      setLayers((prev) => ({
        ...prev,
        showDimensions: true,
        showRoomLabels: true,
        showManualLabels: false,
      }));
      if (walls.length >= 3 && labels.filter((l) => l.source === 'auto').length === 0) {
        runAutoLabelRooms(walls, calibration);
      }
    } else if (mode === 'manual') {
      setLayers((prev) => ({
        ...prev,
        showRoomLabels: false,
        showManualLabels: true,
      }));
    } else {
      setLayers((prev) => ({
        ...prev,
        showDimensions: true,
        showRoomLabels: true,
        showManualLabels: true,
      }));
    }
  };

  const handleClearAll = () => {
    if (
      walls.length === 0 &&
      labels.length === 0 &&
      openings.length === 0 &&
      dimensions.length === 0 &&
      areaMeasurements.length === 0
    ) {
      return;
    }
    commitHistory([], [], [], [], []);
    clearAllSelections();
    showNotice('Cleared traced walls, openings, dimensions, areas, and labels');
  };

  const handleChangeNorthAngle = useCallback((deg: number) => {
    setNorthAngleDeg(normalizeNorthAngle(deg));
  }, []);

  const buildExportSvgMarkup = (includeUnderlay: boolean) =>
    buildDrawingSvg({
      width: underlaySize.width,
      height: underlaySize.height,
      walls,
      openings,
      dimensions,
      areaMeasurements,
      labels,
      calibration,
      layers,
      underlayDataUrl,
      includeUnderlay,
      northAngleDeg,
    });

  const handleExportSvg = (includeUnderlay: boolean) => {
    const svg = buildExportSvgMarkup(includeUnderlay);
    triggerFileDownload('floor-plan-traced.svg', svg, 'image/svg+xml');
    setExportOpen(false);
    showNotice('Downloaded SVG vector line drawing');
  };

  const handleExportPng = async (includeUnderlay: boolean) => {
    const svg = buildExportSvgMarkup(includeUnderlay);
    const pngBlob = await renderSvgToRasterBlob(
      svg,
      underlaySize.width,
      underlaySize.height,
      'image/png'
    );
    if (pngBlob) {
      triggerFileDownload('floor-plan-traced.png', pngBlob, 'image/png');
      showNotice('Downloaded high-resolution PNG sheet');
    }
    setExportOpen(false);
  };

  const handleExportJpeg = async (includeUnderlay: boolean) => {
    const svg = buildExportSvgMarkup(includeUnderlay);
    const jpgBlob = await renderSvgToRasterBlob(
      svg,
      underlaySize.width,
      underlaySize.height,
      'image/jpeg',
      0.95
    );
    if (jpgBlob) {
      triggerFileDownload('floor-plan-traced.jpg', jpgBlob, 'image/jpeg');
      showNotice('Downloaded high-resolution JPEG drawing');
    }
    setExportOpen(false);
  };

  const handleExportPdf = async (includeUnderlay: boolean) => {
    const svg = buildExportSvgMarkup(includeUnderlay);
    const jpgBlob = await renderSvgToRasterBlob(
      svg,
      underlaySize.width,
      underlaySize.height,
      'image/jpeg',
      0.95
    );
    if (jpgBlob) {
      const jpegBytes = new Uint8Array(await jpgBlob.arrayBuffer());
      const scaleNote = calibration.isCalibrated
        ? `Scale ${calibration.pxPerMeter.toFixed(1)} px/m`
        : 'Uncalibrated';
      const footer = `PlanTrace Studio - ${scaleNote} - ${detectedRooms.length} rooms (${formatArea(
        totalRoomAreaSqM,
        calibration.unit
      )}) - ${walls.length} walls, ${openings.length} openings`;
      const pdfBytes = buildPdfFromJpeg(
        jpegBytes,
        underlaySize.width * 2,
        underlaySize.height * 2,
        footer
      );
      triggerFileDownload('floor-plan-traced.pdf', pdfBytes, 'application/pdf');
      showNotice('Downloaded PDF architectural sheet');
    }
    setExportOpen(false);
  };

  const singleSelectedWallId =
    selectedWallIds.length === 1 && selectedOpeningIds.length === 0
      ? selectedWallIds[0]
      : null;
  const singleSelectedOpeningId =
    selectedOpeningIds.length === 1 && selectedWallIds.length === 0
      ? selectedOpeningIds[0]
      : null;
  const selectedWall = singleSelectedWallId
    ? walls.find((w) => w.id === singleSelectedWallId) ?? null
    : null;
  const selectedOpening = singleSelectedOpeningId
    ? openings.find((o) => o.id === singleSelectedOpeningId) ?? null
    : null;
  const selectedLabel = labels.find((l) => l.id === selectedLabelId) ?? null;
  const selectedDimension =
    dimensions.find((d) => d.id === selectedDimensionId) ?? null;
  const selectedArea =
    areaMeasurements.find((a) => a.id === selectedAreaId) ?? null;

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-50 text-slate-900 overflow-hidden">
      <TopBar
        onUploadImage={handleUploadImage}
        onAutoTrace={handleAutoTrace}
        onAutoLabel={() => runAutoLabelRooms(walls, calibration)}
        onClearAll={handleClearAll}
        onOpenExport={() => setExportOpen(true)}
        hasUnderlay={Boolean(underlayImage)}
        wallCount={walls.length}
      />

      <main className="flex-1 flex min-h-0 overflow-hidden">
        <ToolRail
          activeTool={activeTool}
          onSelectTool={handleSelectTool}
          canUndo={past.length > 0}
          canRedo={future.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          zoom={zoom}
          onZoomIn={() => setZoom((z) => Math.min(4, z * 1.2))}
          onZoomOut={() => setZoom((z) => Math.max(0.2, z / 1.2))}
          onResetView={() => setFitNonce((n) => n + 1)}
          wallLineWeights={wallLineWeights}
          onUpdateWallLineWeights={handleUpdateWallLineWeights}
        />

        <div className="relative flex-1 flex min-w-0 min-h-0">
          <DraftingCanvas
            underlayImage={underlayImage}
            underlayWidth={underlaySize.width}
            underlayHeight={underlaySize.height}
            walls={walls}
            openings={openings}
            dimensions={dimensions}
            areaMeasurements={areaMeasurements}
            labels={labels}
            detectedRooms={detectedRooms}
            hoveredRoomId={hoveredRoomId}
            onHoverRoom={setHoveredRoomId}
            calibration={calibration}
            layers={layers}
            onUpdateLayers={(patch) => setLayers((prev) => ({ ...prev, ...patch }))}
            activeTool={activeTool}
            wallLineWeights={wallLineWeights}
            defaultDoorVariant={defaultDoorVariant}
            openingDefaults={openingDefaults}
            zoom={zoom}
            pan={pan}
            onChangeZoom={setZoom}
            onChangePan={setPan}
            selectedWallIds={selectedWallIds}
            selectedOpeningIds={selectedOpeningIds}
            selectedLabelId={selectedLabelId}
            selectedDimensionId={selectedDimensionId}
            selectedAreaId={selectedAreaId}
            activeWallPoint={activeWallPoint}
            onSelectGroup={handleSelectGroup}
            onToggleSelectWall={handleToggleSelectWall}
            onToggleSelectOpening={handleToggleSelectOpening}
            onSelectLabel={setSelectedLabelId}
            onSelectDimension={setSelectedDimensionId}
            onSelectArea={setSelectedAreaId}
            onSetActiveWallPoint={setActiveWallPoint}
            onAddWall={handleAddWall}
            onAddOpening={handleAddOpening}
            onAddDimension={handleAddDimension}
            onAddAreaMeasurement={handleAddAreaMeasurement}
            onMoveOpening={handleMoveOpening}
            onMoveWallEndpoint={handleMoveWallEndpoint}
            onMoveWallGroup={handleMoveWallGroup}
            onMoveDimensionEndpoint={handleMoveDimensionEndpoint}
            onMoveDimensionBody={handleMoveDimensionBody}
            onMoveAreaVertex={handleMoveAreaVertex}
            onMoveAreaBody={handleMoveAreaBody}
            onMoveLabel={handleMoveLabel}
            onAddManualLabel={handleAddManualLabel}
            onUpdateLabelText={handleUpdateLabelText}
            onCompleteCalibrationSpan={(pointA, pointB) =>
              setPendingCalibrationSpan({ pointA, pointB })
            }
            northAngleDeg={northAngleDeg}
            onChangeNorthAngle={handleChangeNorthAngle}
            fitNonce={fitNonce}
          />

          {notice && (
            <div
              role="status"
              aria-live="polite"
              className="absolute top-3 left-1/2 -translate-x-1/2 z-30 bg-slate-900 text-white text-xs font-medium px-3.5 py-2 rounded-md shadow-md whitespace-nowrap"
            >
              {notice}
            </div>
          )}
        </div>

        <InspectorPanel
          calibration={calibration}
          onChangeUnit={handleChangeUnit}
          onToggleCalibrationLock={() =>
            setCalibration((c) => ({ ...c, locked: !c.locked }))
          }
          onStartCalibrate={() => setActiveTool('calibrate')}
          labelMode={labelMode}
          onChangeLabelMode={handleChangeLabelMode}
          onAutoLabelRooms={() => runAutoLabelRooms(walls, calibration)}
          onSwitchToManualLabelTool={() => setActiveTool('label')}
          layers={layers}
          onUpdateLayers={(patch) => setLayers((prev) => ({ ...prev, ...patch }))}
          walls={walls}
          openings={openings}
          selectedWallIds={selectedWallIds}
          selectedOpeningIds={selectedOpeningIds}
          selectedWall={selectedWall}
          activeWallPoint={activeWallPoint}
          onSetActiveWallPoint={setActiveWallPoint}
          onPositionWallPoint={handleMoveWallEndpoint}
          onNudgeSelectedGroup={handleNudgeSelectedGroup}
          onBatchSetSelectedWallsKind={handleBatchSetSelectedWallsKind}
          onDeleteSelectedGroup={handleDeleteSelectedGroup}
          onClearSelection={clearAllSelections}
          onUpdateWall={handleUpdateWall}
          onResizeWallLength={handleResizeWallLength}
          onAlignWall={handleAlignWall}
          onSplitWall={handleSplitWall}
          onDeleteWall={handleDeleteWall}
          selectedOpening={selectedOpening}
          onUpdateOpening={handleUpdateOpening}
          onDeleteOpening={handleDeleteOpening}
          activeTool={activeTool}
          defaultDoorVariant={defaultDoorVariant}
          onChangeDefaultDoorVariant={handleChangeDefaultDoorVariant}
          openingDefaults={openingDefaults}
          onUpdateOpeningDefaults={handleUpdateOpeningDefaults}
          selectedLabel={selectedLabel}
          onUpdateLabel={handleUpdateLabel}
          onDeleteLabel={handleDeleteLabel}
          selectedDimension={selectedDimension}
          dimensionsCount={dimensions.length}
          onUpdateDimension={handleUpdateDimension}
          onDeleteDimension={handleDeleteDimension}
          onCalibrateFromDimension={(dim) =>
            setPendingCalibrationSpan({ pointA: dim.start, pointB: dim.end })
          }
          detectedRooms={detectedRooms}
          selectedArea={selectedArea}
          areaMeasurementsCount={areaMeasurements.length}
          onUpdateAreaMeasurement={handleUpdateAreaMeasurement}
          onDeleteAreaMeasurement={handleDeleteAreaMeasurement}
          roomScheduleRows={roomScheduleRows}
          scheduleSummary={scheduleSummary}
          totalRoomAreaSqM={totalRoomAreaSqM}
          hoveredRoomId={hoveredRoomId}
          onHoverRoom={setHoveredRoomId}
          onSelectRoomRow={handleSelectRoomRow}
          northAngleDeg={northAngleDeg}
          onChangeNorthAngle={handleChangeNorthAngle}
        />
      </main>

      {pendingCalibrationSpan && (
        <CalibrationModal
          pointA={pendingCalibrationSpan.pointA}
          pointB={pendingCalibrationSpan.pointB}
          currentUnit={calibration.unit}
          isAlreadyCalibrated={calibration.isCalibrated}
          existingWallCount={walls.length}
          existingDimensionCount={dimensions.length}
          defaultPreserveDimensions={calibration.locked}
          onConfirm={handleConfirmCalibration}
          onCancel={() => setPendingCalibrationSpan(null)}
        />
      )}

      {exportOpen && (
        <ExportModal
          hasUnderlay={Boolean(underlayImage)}
          wallCount={walls.length}
          openingCount={openings.length}
          labelCount={labels.length}
          onExportSvg={handleExportSvg}
          onExportPng={handleExportPng}
          onExportJpeg={handleExportJpeg}
          onExportPdf={handleExportPdf}
          onClose={() => setExportOpen(false)}
        />
      )}

      <ButtonTooltipLayer />
    </div>
  );
}
