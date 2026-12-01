import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalibrationModal } from './components/CalibrationModal';
import { DraftingCanvas } from './components/DraftingCanvas';
import { ExportModal } from './components/ExportModal';
import { InspectorPanel } from './components/InspectorPanel';
import { ToolRail } from './components/ToolRail';
import { TopBar } from './components/TopBar';
import type {
  ActiveWallPoint,
  CalibrationState,
  DoorVariant,
  DrawingTextHint,
  LabelMode,
  LayerSettings,
  ManualDimension,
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
  computeCalibration,
  computeDimensionMetrics,
  deleteSelectionGroup,
  detectClosedRooms,
  extractSvgTextHints,
  formatArea,
  metersToUnit,
  moveManualDimension,
  moveWallGroup,
  positionDimensionEndpoint,
  positionWallPoint,
  rescaleGeometryForCalibration,
  resizeWallToLength,
  resolveRoomNameFromDrawing,
  splitWallAtMidpoint,
} from './utils/geometry';
import {
  SAMPLE_FLOOR_PLAN_SPEC,
  SAMPLE_FLOOR_PLAN_TEXT_HINTS,
  generateSampleFloorPlanDataUrl,
} from './utils/samplePlan';

const STORAGE_KEY = 'plantrace-studio-state-v1';

interface SnapshotState {
  walls: WallSegment[];
  openings: WallOpening[];
  labels: PlanLabel[];
  dimensions: ManualDimension[];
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
  snapToGrid: false,
  snapToEndpoints: true,
  orthoLock: true,
};

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  const [underlayDataUrl, setUnderlayDataUrl] = useState<string | null>(null);
  const [underlayImage, setUnderlayImage] = useState<HTMLImageElement | null>(null);
  const [underlaySize, setUnderlaySize] = useState({
    width: SAMPLE_FLOOR_PLAN_SPEC.width,
    height: SAMPLE_FLOOR_PLAN_SPEC.height,
  });
  const [isSamplePlan, setIsSamplePlan] = useState(true);

  const [walls, setWalls] = useState<WallSegment[]>([]);
  const [openings, setOpenings] = useState<WallOpening[]>([]);
  const [dimensions, setDimensions] = useState<ManualDimension[]>([]);
  const [labels, setLabels] = useState<PlanLabel[]>([]);
  const [calibration, setCalibration] = useState<CalibrationState>(DEFAULT_CALIBRATION);
  const [labelMode, setLabelMode] = useState<LabelMode>('both');
  const [layers, setLayers] = useState<LayerSettings>(DEFAULT_LAYERS);

  const [activeTool, setActiveTool] = useState<ToolMode>('outer-wall');
  const [selectedWallIds, setSelectedWallIds] = useState<string[]>([]);
  const [selectedOpeningIds, setSelectedOpeningIds] = useState<string[]>([]);
  const [selectedLabelId, setSelectedLabelId] = useState<string | null>(null);
  const [selectedDimensionId, setSelectedDimensionId] = useState<string | null>(null);
  const [activeWallPoint, setActiveWallPoint] = useState<ActiveWallPoint | null>(null);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);
  const [wallLineWeights, setWallLineWeights] = useState<WallLineWeights>({
    outerMm: 240,
    innerMm: 110,
  });
  const [defaultDoorVariant, setDefaultDoorVariant] =
    useState<DoorVariant>('single');
  const [drawingTextHints, setDrawingTextHints] = useState<DrawingTextHint[]>(
    SAMPLE_FLOOR_PLAN_TEXT_HINTS
  );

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
        width: img.naturalWidth || SAMPLE_FLOOR_PLAN_SPEC.width,
        height: img.naturalHeight || SAMPLE_FLOOR_PLAN_SPEC.height,
      });
    };
    img.src = underlayDataUrl;
  }, [underlayDataUrl]);

  // Initialize from localStorage or sample floor plan
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.walls)) setWalls(parsed.walls);
        if (Array.isArray(parsed.openings)) setOpenings(parsed.openings);
        if (Array.isArray(parsed.dimensions)) setDimensions(parsed.dimensions);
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
        if (Array.isArray(parsed.drawingTextHints)) {
          setDrawingTextHints(parsed.drawingTextHints);
        } else if (parsed.isSamplePlan !== false) {
          setDrawingTextHints(SAMPLE_FLOOR_PLAN_TEXT_HINTS);
        }
        if (parsed.underlayDataUrl) {
          setUnderlayDataUrl(parsed.underlayDataUrl);
          setIsSamplePlan(Boolean(parsed.isSamplePlan));
          if (!Array.isArray(parsed.drawingTextHints)) {
            setDrawingTextHints(
              parsed.isSamplePlan ? SAMPLE_FLOOR_PLAN_TEXT_HINTS : []
            );
          }
          return;
        }
      }
    } catch {
      // Ignore corrupted localStorage
    }
    const sampleUrl = generateSampleFloorPlanDataUrl();
    setUnderlayDataUrl(sampleUrl);
    setIsSamplePlan(true);
    setDrawingTextHints(SAMPLE_FLOOR_PLAN_TEXT_HINTS);
  }, []);

  // Persist project state cleanly
  useEffect(() => {
    try {
      const payload = {
        walls,
        openings,
        dimensions,
        labels,
        calibration,
        labelMode,
        layers,
        wallLineWeights,
        defaultDoorVariant,
        underlayDataUrl: isSamplePlan ? null : underlayDataUrl,
        isSamplePlan,
        drawingTextHints,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [
    walls,
    openings,
    dimensions,
    labels,
    calibration,
    labelMode,
    layers,
    wallLineWeights,
    defaultDoorVariant,
    underlayDataUrl,
    isSamplePlan,
    drawingTextHints,
  ]);

  const commitHistory = useCallback(
    (
      nextWalls: WallSegment[],
      nextLabels: PlanLabel[],
      nextOpenings: WallOpening[] = openings,
      nextDimensions: ManualDimension[] = dimensions
    ) => {
      setPast((prev) => [
        ...prev.slice(-39),
        { walls, openings, labels, dimensions },
      ]);
      setFuture([]);
      setWalls(nextWalls);
      setOpenings(nextOpenings);
      setLabels(nextLabels);
      setDimensions(nextDimensions);
    },
    [walls, openings, labels, dimensions]
  );

  const clearAllSelections = useCallback(() => {
    setSelectedWallIds([]);
    setSelectedOpeningIds([]);
    setSelectedLabelId(null);
    setSelectedDimensionId(null);
    setActiveWallPoint(null);
  }, []);

  const handleUndo = useCallback(() => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setFuture((f) => [{ walls, openings, labels, dimensions }, ...f]);
    setPast((p) => p.slice(0, -1));
    setWalls(prev.walls);
    setOpenings(prev.openings);
    setLabels(prev.labels);
    setDimensions(prev.dimensions ?? []);
    clearAllSelections();
  }, [past, walls, openings, labels, dimensions, clearAllSelections]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setPast((p) => [...p, { walls, openings, labels, dimensions }]);
    setFuture((f) => f.slice(1));
    setWalls(next.walls);
    setOpenings(next.openings);
    setLabels(next.labels);
    setDimensions(next.dimensions ?? []);
    clearAllSelections();
  }, [future, walls, openings, labels, dimensions, clearAllSelections]);

  // Real-time closed room detection & room-wise schedule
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
        drawingTextHints
      ),
    [detectedRooms, labels, calibration.unit, drawingTextHints]
  );

  const totalRoomAreaSqM = useMemo(
    () => detectedRooms.reduce((sum, r) => sum + r.areaMetersSq, 0),
    [detectedRooms]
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
        (selectedWallIds.length > 0 || selectedDimensionId) &&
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
      if (key === 'v') setActiveTool('select');
      else if (key === 'm') setActiveTool('multi-select');
      else if (key === 'o') setActiveTool('outer-wall');
      else if (key === 'i') setActiveTool('inner-wall');
      else if (key === 'd') setActiveTool('door');
      else if (key === 'w') setActiveTool('window');
      else if (key === 'n') setActiveTool('dimension');
      else if (key === 'c') setActiveTool('calibrate');
      else if (key === 'l') setActiveTool('label');
      else if (key === 'h') setActiveTool('pan');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    calibration.pxPerMeter,
    commitHistory,
    dimensions,
    handleRedo,
    handleUndo,
    labels,
    openings,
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
        setIsSamplePlan(false);
        setLayers((prev) => ({ ...prev, showUnderlay: true }));
        setFitNonce((n) => n + 1);
        showNotice(`Loaded floor plan: ${file.name}`);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleLoadSample = () => {
    const url = generateSampleFloorPlanDataUrl();
    setUnderlayDataUrl(url);
    setIsSamplePlan(true);
    setDrawingTextHints(SAMPLE_FLOOR_PLAN_TEXT_HINTS);
    setUnderlaySize({
      width: SAMPLE_FLOOR_PLAN_SPEC.width,
      height: SAMPLE_FLOOR_PLAN_SPEC.height,
    });
    setLayers((prev) => ({ ...prev, showUnderlay: true }));
    setFitNonce((n) => n + 1);
    showNotice('Loaded sample residence floor plan (10.00 m scale bar)');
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

  const handleAddWall = (start: Point, end: Point, kind: WallKind) => {
    const newWall: WallSegment = {
      id: makeId('wall'),
      start,
      end,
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
          ? defaultDoorVariant === 'double'
            ? 1.5
            : 0.9
          : 1.2,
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
    const updated = positionWallPoint(walls, id, endpoint, newPoint);
    if (commit) {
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
    const updated = walls.map((w) => {
      const orig = origMap.get(w.id);
      if (!orig) return w;
      return {
        ...w,
        start: { x: orig.start.x + dx, y: orig.start.y + dy },
        end: { x: orig.end.x + dx, y: orig.end.y + dy },
      };
    });
    if (commit) {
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

  const handleDeleteLabel = (id: string) => {
    commitHistory(
      walls,
      labels.filter((l) => l.id !== id),
      openings
    );
    if (selectedLabelId === id) setSelectedLabelId(null);
  };

  const handleSelectRoomRow = (row: RoomScheduleRow) => {
    if (row.matchedLabelId) {
      setSelectedLabelId(row.matchedLabelId);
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

    if (preserveExistingDimensions && walls.length > 0) {
      const factor = nextCal.pxPerMeter / oldPxPerMeter;
      nextWalls = rescaleGeometryForCalibration(walls, oldPxPerMeter, nextCal.pxPerMeter, {
        x: 0,
        y: 0,
      });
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
    if (nextWalls !== walls || nextLabels !== labels) {
      commitHistory(nextWalls, nextLabels, openings, dimensions);
    }
    setPendingCalibrationSpan(null);
    setActiveTool(dimensions.length > 0 && walls.length === 0 ? 'dimension' : 'outer-wall');
    showNotice(
      `Calibrated at ${nextCal.pxPerMeter.toFixed(1)} px/m (${realDistance} ${unit})${
        preserveExistingDimensions && walls.length > 0 ? ' · Wall dimensions preserved' : ''
      }`
    );
  };

  const handleQuickCalibrateSample = () => {
    const { scaleBar } = SAMPLE_FLOOR_PLAN_SPEC;
    const nextCal = computeCalibration(
      { x: scaleBar.startX, y: scaleBar.startY },
      { x: scaleBar.endX, y: scaleBar.endY },
      scaleBar.meters,
      calibration.unit === 'ft' ? 'ft' : 'm',
      calibration
    );
    const finalCal: CalibrationState = {
      ...nextCal,
      pxPerMeter: (scaleBar.endX - scaleBar.startX) / scaleBar.meters,
      unit: calibration.unit,
    };
    setCalibration(finalCal);

    const existingAuto = labels.filter((l) => l.source === 'auto');
    if (existingAuto.length > 0 && walls.length >= 3) {
      const rooms = detectClosedRooms(walls, finalCal.pxPerMeter);
      const manualOnly = labels.filter((l) => l.source === 'manual');
      setLabels([
        ...manualOnly,
        ...rooms.map((room) => ({
          id: makeId('room'),
          position: room.centroid,
          text: resolveRoomNameFromDrawing(room, drawingTextHints, manualOnly),
          subtext: formatArea(room.areaMetersSq, finalCal.unit),
          source: 'auto' as const,
          kind: 'room' as const,
          fontSize: 13,
        })),
      ]);
    }
    showNotice(`Calibrated to sample 10.00 m scale bar (${finalCal.pxPerMeter.toFixed(1)} px/m)`);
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
      dimensions.length === 0
    ) {
      return;
    }
    commitHistory([], [], [], []);
    clearAllSelections();
    showNotice('Cleared traced walls, openings, dimensions, and labels');
  };

  const buildExportSvgMarkup = (includeUnderlay: boolean) =>
    buildDrawingSvg({
      width: underlaySize.width,
      height: underlaySize.height,
      walls,
      openings,
      dimensions,
      labels,
      calibration,
      layers,
      underlayDataUrl,
      includeUnderlay,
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

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-50 text-slate-900 overflow-hidden">
      <TopBar
        onUploadImage={handleUploadImage}
        onLoadSample={handleLoadSample}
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
          onSelectTool={(tool) => {
            setActiveTool(tool);
            if (tool !== 'select' && tool !== 'multi-select') {
              setActiveWallPoint(null);
            }
          }}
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
            labels={labels}
            detectedRooms={detectedRooms}
            hoveredRoomId={hoveredRoomId}
            onHoverRoom={setHoveredRoomId}
            calibration={calibration}
            layers={layers}
            activeTool={activeTool}
            wallLineWeights={wallLineWeights}
            defaultDoorVariant={defaultDoorVariant}
            zoom={zoom}
            pan={pan}
            onChangeZoom={setZoom}
            onChangePan={setPan}
            selectedWallIds={selectedWallIds}
            selectedOpeningIds={selectedOpeningIds}
            selectedLabelId={selectedLabelId}
            selectedDimensionId={selectedDimensionId}
            activeWallPoint={activeWallPoint}
            onSelectGroup={handleSelectGroup}
            onToggleSelectWall={handleToggleSelectWall}
            onToggleSelectOpening={handleToggleSelectOpening}
            onSelectLabel={setSelectedLabelId}
            onSelectDimension={setSelectedDimensionId}
            onSetActiveWallPoint={setActiveWallPoint}
            onAddWall={handleAddWall}
            onAddOpening={handleAddOpening}
            onAddDimension={handleAddDimension}
            onMoveOpening={handleMoveOpening}
            onMoveWallEndpoint={handleMoveWallEndpoint}
            onMoveWallGroup={handleMoveWallGroup}
            onMoveDimensionEndpoint={handleMoveDimensionEndpoint}
            onMoveDimensionBody={handleMoveDimensionBody}
            onMoveLabel={handleMoveLabel}
            onAddManualLabel={handleAddManualLabel}
            onUpdateLabelText={handleUpdateLabelText}
            onCompleteCalibrationSpan={(pointA, pointB) =>
              setPendingCalibrationSpan({ pointA, pointB })
            }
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
          onQuickCalibrateSample={handleQuickCalibrateSample}
          isSamplePlan={isSamplePlan}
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
          onChangeDefaultDoorVariant={setDefaultDoorVariant}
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
          roomScheduleRows={roomScheduleRows}
          totalRoomAreaSqM={totalRoomAreaSqM}
          hoveredRoomId={hoveredRoomId}
          onHoverRoom={setHoveredRoomId}
          onSelectRoomRow={handleSelectRoomRow}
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
    </div>
  );
}
