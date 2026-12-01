import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Crosshair,
  Lock,
  RotateCcw,
  RotateCw,
  Ruler,
  Sparkles,
  Tag,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  ActiveWallPoint,
  CalibrationState,
  DoorVariant,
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
} from '../types/floorplan';
import {
  computeDimensionMetrics,
  distance,
  formatArea,
  formatDimension,
  metersToUnit,
  pixelsToMeters,
  unitToMeters,
} from '../utils/geometry';

interface InspectorPanelProps {
  calibration: CalibrationState;
  onChangeUnit: (unit: UnitType) => void;
  onToggleCalibrationLock: () => void;
  onStartCalibrate: () => void;
  onQuickCalibrateSample?: () => void;
  isSamplePlan: boolean;
  labelMode: LabelMode;
  onChangeLabelMode: (mode: LabelMode) => void;
  onAutoLabelRooms: () => void;
  onSwitchToManualLabelTool: () => void;
  layers: LayerSettings;
  onUpdateLayers: (patch: Partial<LayerSettings>) => void;
  walls: WallSegment[];
  openings: WallOpening[];
  selectedWallIds: string[];
  selectedOpeningIds: string[];
  selectedWall: WallSegment | null;
  activeWallPoint: ActiveWallPoint | null;
  onSetActiveWallPoint: (pt: ActiveWallPoint | null) => void;
  onPositionWallPoint: (
    wallId: string,
    endpoint: 'start' | 'end',
    targetPoint: Point,
    commit: boolean
  ) => void;
  onNudgeSelectedGroup: (dxMeters: number, dyMeters: number) => void;
  onBatchSetSelectedWallsKind: (kind: WallKind) => void;
  onDeleteSelectedGroup: () => void;
  onClearSelection: () => void;
  onUpdateWall: (id: string, patch: Partial<WallSegment>) => void;
  onResizeWallLength: (id: string, targetLengthInUnit: number) => void;
  onAlignWall: (id: string, axis: 'horizontal' | 'vertical') => void;
  onSplitWall: (id: string) => void;
  onDeleteWall: (id: string) => void;
  selectedOpening: WallOpening | null;
  onUpdateOpening: (id: string, patch: Partial<WallOpening>) => void;
  onDeleteOpening: (id: string) => void;
  activeTool: ToolMode;
  defaultDoorVariant: DoorVariant;
  onChangeDefaultDoorVariant: (variant: DoorVariant) => void;
  selectedLabel: PlanLabel | null;
  onUpdateLabel: (id: string, patch: Partial<PlanLabel>) => void;
  onDeleteLabel: (id: string) => void;
  selectedDimension: ManualDimension | null;
  dimensionsCount: number;
  onUpdateDimension: (id: string, patch: Partial<ManualDimension>) => void;
  onDeleteDimension: (id: string) => void;
  onCalibrateFromDimension: (dim: ManualDimension) => void;
  roomScheduleRows: RoomScheduleRow[];
  totalRoomAreaSqM: number;
  hoveredRoomId: string | null;
  onHoverRoom: (roomId: string | null) => void;
  onSelectRoomRow: (row: RoomScheduleRow) => void;
}

const UNITS: UnitType[] = ['m', 'cm', 'mm', 'ft'];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  calibration,
  onChangeUnit,
  onToggleCalibrationLock,
  onStartCalibrate,
  onQuickCalibrateSample,
  isSamplePlan,
  labelMode,
  onChangeLabelMode,
  onAutoLabelRooms,
  onSwitchToManualLabelTool,
  layers,
  onUpdateLayers,
  walls,
  openings,
  selectedWallIds,
  selectedOpeningIds,
  selectedWall,
  activeWallPoint,
  onSetActiveWallPoint,
  onPositionWallPoint,
  onNudgeSelectedGroup,
  onBatchSetSelectedWallsKind,
  onDeleteSelectedGroup,
  onClearSelection,
  onUpdateWall,
  onResizeWallLength,
  onAlignWall,
  onSplitWall,
  onDeleteWall,
  selectedOpening,
  onUpdateOpening,
  onDeleteOpening,
  activeTool,
  defaultDoorVariant,
  onChangeDefaultDoorVariant,
  selectedLabel,
  onUpdateLabel,
  onDeleteLabel,
  selectedDimension,
  dimensionsCount,
  onUpdateDimension,
  onDeleteDimension,
  onCalibrateFromDimension,
  roomScheduleRows,
  totalRoomAreaSqM,
  hoveredRoomId,
  onHoverRoom,
  onSelectRoomRow,
}) => {
  const [lengthInput, setLengthInput] = useState('');
  const [openingWidthInput, setOpeningWidthInput] = useState('');
  const [pointXInput, setPointXInput] = useState('');
  const [pointYInput, setPointYInput] = useState('');

  useEffect(() => {
    if (!selectedWall) {
      setLengthInput('');
      return;
    }
    const px = distance(selectedWall.start, selectedWall.end);
    const meters = pixelsToMeters(px, calibration.pxPerMeter);
    const val = metersToUnit(meters, calibration.unit);
    setLengthInput(
      calibration.unit === 'm'
        ? val.toFixed(2)
        : calibration.unit === 'ft'
        ? val.toFixed(2)
        : Math.round(val).toString()
    );
  }, [selectedWall, calibration.pxPerMeter, calibration.unit]);

  useEffect(() => {
    if (!selectedOpening) {
      setOpeningWidthInput('');
      return;
    }
    const val = metersToUnit(selectedOpening.widthMeters, calibration.unit);
    setOpeningWidthInput(
      calibration.unit === 'm'
        ? val.toFixed(2)
        : calibration.unit === 'ft'
        ? val.toFixed(2)
        : Math.round(val).toString()
    );
  }, [selectedOpening, calibration.unit]);

  useEffect(() => {
    if (!selectedWall) {
      setPointXInput('');
      setPointYInput('');
      return;
    }
    const ep =
      activeWallPoint?.wallId === selectedWall.id
        ? activeWallPoint.endpoint
        : 'start';
    const pt = ep === 'start' ? selectedWall.start : selectedWall.end;
    const xm = metersToUnit(pixelsToMeters(pt.x, calibration.pxPerMeter), calibration.unit);
    const ym = metersToUnit(pixelsToMeters(pt.y, calibration.pxPerMeter), calibration.unit);
    const fmt = (v: number) =>
      calibration.unit === 'm' || calibration.unit === 'ft'
        ? v.toFixed(2)
        : Math.round(v).toString();
    setPointXInput(fmt(xm));
    setPointYInput(fmt(ym));
  }, [selectedWall, activeWallPoint, calibration.pxPerMeter, calibration.unit]);

  const outerWalls = walls.filter((w) => w.kind === 'outer');
  const innerWalls = walls.filter((w) => w.kind === 'inner');
  const doorsCount = openings.filter((o) => o.kind === 'door').length;
  const windowsCount = openings.filter((o) => o.kind === 'window').length;
  const outerLenPx = outerWalls.reduce((sum, w) => sum + distance(w.start, w.end), 0);
  const innerLenPx = innerWalls.reduce((sum, w) => sum + distance(w.start, w.end), 0);

  const handleApplyLength = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWall) return;
    const parsed = parseFloat(lengthInput);
    if (Number.isFinite(parsed) && parsed > 0) {
      onResizeWallLength(selectedWall.id, parsed);
    }
  };

  const handleApplyOpeningWidth = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOpening) return;
    const parsed = parseFloat(openingWidthInput);
    if (Number.isFinite(parsed) && parsed > 0) {
      const meters = Math.max(0.3, Math.min(6, unitToMeters(parsed, calibration.unit)));
      onUpdateOpening(selectedOpening.id, { widthMeters: meters });
    }
  };

  return (
    <aside
      aria-label="Properties and calibration inspector"
      className="w-84 bg-white border-l border-slate-200 overflow-y-auto shrink-0 divide-y divide-slate-200"
    >
      {/* 1. Persistent Real-Time Room Schedule & Total Area Table */}
      <section className="p-4 space-y-2.5" aria-label="Room schedule">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-xs font-semibold text-slate-900">
            Room Schedule
          </h2>
          <span
            data-testid="total-room-area"
            className="text-xs font-mono tabular-nums font-semibold text-blue-700"
          >
            Total {formatArea(totalRoomAreaSqM, calibration.unit)}
          </span>
        </div>

        <div className="border border-slate-200 rounded-md overflow-hidden">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th scope="col" className="text-left font-medium px-2.5 py-2">
                  Label
                </th>
                <th scope="col" className="text-right font-medium px-2 py-2">
                  Dimension
                </th>
                <th scope="col" className="text-right font-medium px-2.5 py-2">
                  Area
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {roomScheduleRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={3}
                    className="px-2.5 py-3 text-center text-slate-500 leading-relaxed"
                  >
                    Connect walls into closed rooms to calculate live room dimensions and total area.
                  </td>
                </tr>
              ) : (
                roomScheduleRows.map((row) => {
                  const isHovered = hoveredRoomId === row.room.id;
                  return (
                    <tr
                      key={row.room.id}
                      data-hovered={isHovered ? 'true' : 'false'}
                      onMouseEnter={() => onHoverRoom(row.room.id)}
                      onMouseLeave={() => onHoverRoom(null)}
                      onClick={() => onSelectRoomRow(row)}
                      className={`transition-colors cursor-pointer ${
                        isHovered
                          ? 'bg-blue-100/80 text-blue-950'
                          : 'hover:bg-slate-50'
                      }`}
                      title="Hover to highlight on drawing · Click to select or rename"
                    >
                      <td
                        className={`px-2 py-2 font-medium max-w-[132px] truncate ${
                          isHovered ? 'text-blue-900' : 'text-slate-900'
                        }`}
                      >
                        {row.label}
                      </td>
                      <td
                        className={`px-1.5 py-2 text-right font-mono tabular-nums whitespace-nowrap ${
                          isHovered ? 'text-blue-800' : 'text-slate-600'
                        }`}
                      >
                        {row.dimensionsFormatted}
                      </td>
                      <td
                        className={`px-2 py-2 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                          isHovered ? 'text-blue-950' : 'text-slate-900'
                        }`}
                      >
                        {row.areaFormatted}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-900">
                <td className="px-2.5 py-2">
                  Total ({roomScheduleRows.length})
                </td>
                <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-500">
                  —
                </td>
                <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                  {formatArea(totalRoomAreaSqM, calibration.unit)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* 2. Scale & Calibration */}
      <section className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xs font-semibold text-slate-900">
            Scale & Calibration
          </h2>
          <span
            className={`text-xs font-mono tabular-nums ${
              calibration.isCalibrated ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'
            }`}
          >
            {calibration.isCalibrated ? 'Calibrated' : 'Uncalibrated'}
          </span>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-600">
          <span>Active Ratio</span>
          <span className="font-mono tabular-nums font-medium text-slate-900">
            {calibration.pxPerMeter.toFixed(1)} px / m
          </span>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={onStartCalibrate}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <Ruler className="w-3.5 h-3.5 text-blue-600" />
            <span>Calibrate 2 Points on Plan</span>
          </button>

          {isSamplePlan && onQuickCalibrateSample && (
            <button
              type="button"
              onClick={onQuickCalibrateSample}
              className="w-full px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 transition-colors cursor-pointer"
            >
              Match Sample Scale Bar (10.00 m)
            </button>
          )}
        </div>

        {/* Display Unit Segmented Switcher */}
        <div>
          <span className="block text-xs text-slate-600 mb-1.5">Display Unit</span>
          <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-md">
            {UNITS.map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => onChangeUnit(u)}
                aria-pressed={calibration.unit === u}
                className={`py-1 text-xs font-mono font-medium rounded transition-colors cursor-pointer ${
                  calibration.unit === u
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleCalibrationLock}
          aria-pressed={calibration.locked}
          className="w-full flex items-center justify-between text-xs text-slate-700 py-1 hover:text-slate-900 cursor-pointer"
        >
          <span className="flex items-center gap-2">
            {calibration.locked ? (
              <Lock className="w-3.5 h-3.5 text-blue-600" />
            ) : (
              <Unlock className="w-3.5 h-3.5 text-slate-400" />
            )}
            <span>Keep dimensions locked on recalibrate</span>
          </span>
          <span className="font-mono text-[11px] text-slate-500">
            {calibration.locked ? 'ON' : 'OFF'}
          </span>
        </button>
      </section>

      {/* 3. Multi-Selection Group Inspector */}
      {selectedWallIds.length + selectedOpeningIds.length > 1 && (
        <section className="p-4 space-y-3 bg-blue-50/40" aria-label="Selected group">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-xs font-semibold text-slate-900">
                Selected Group
              </h2>
              <p
                data-testid="multi-select-summary"
                className="text-[11px] font-mono text-blue-800 mt-0.5"
              >
                {selectedWallIds.length} wall{selectedWallIds.length === 1 ? '' : 's'} ·{' '}
                {selectedOpeningIds.length} opening{selectedOpeningIds.length === 1 ? '' : 's'}
              </p>
            </div>
            <button
              type="button"
              onClick={onDeleteSelectedGroup}
              aria-label="Delete selected group"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-red-600 rounded-md hover:bg-red-700 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete All</span>
            </button>
          </div>

          {selectedWallIds.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Move Wall Group (0.25 m)</span>
                <span className="text-[11px] text-slate-500">or Drag / Arrows</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => onNudgeSelectedGroup(-0.25, 0)}
                  aria-label="Move group left"
                  className="flex items-center justify-center py-1.5 text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNudgeSelectedGroup(0, -0.25)}
                  aria-label="Move group up"
                  className="flex items-center justify-center py-1.5 text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNudgeSelectedGroup(0, 0.25)}
                  aria-label="Move group down"
                  className="flex items-center justify-center py-1.5 text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNudgeSelectedGroup(0.25, 0)}
                  aria-label="Move group right"
                  className="flex items-center justify-center py-1.5 text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => onBatchSetSelectedWallsKind('outer')}
                  className="px-2 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  Set Outer Walls
                </button>
                <button
                  type="button"
                  onClick={() => onBatchSetSelectedWallsKind('inner')}
                  className="px-2 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  Set Inner Walls
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onClearSelection}
            className="w-full py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
          >
            Clear Selection
          </button>
        </section>
      )}

      {/* 3b. Selected Element Inspector (Wall / Opening / Label) */}
      {selectedWall && (
        <section className="p-4 space-y-3 bg-blue-50/30">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Selected Wall
            </h2>
            <button
              type="button"
              onClick={() => onDeleteWall(selectedWall.id)}
              aria-label="Delete selected wall"
              className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
            {(['outer', 'inner'] as WallKind[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() =>
                  onUpdateWall(selectedWall.id, {
                    kind: k,
                    thicknessMeters: k === 'outer' ? 0.24 : 0.11,
                  })
                }
                aria-pressed={selectedWall.kind === k}
                className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  selectedWall.kind === k
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {k === 'outer' ? 'Outer Wall' : 'Inner Partition'}
              </button>
            ))}
          </div>

          <form onSubmit={handleApplyLength} className="space-y-1.5">
            <label htmlFor="selected-wall-len" className="block text-xs text-slate-600">
              Exact Calibrated Length ({calibration.unit})
            </label>
            <div className="flex gap-1.5">
              <input
                id="selected-wall-len"
                type="number"
                step="any"
                min="0.01"
                value={lengthInput}
                onChange={(e) => setLengthInput(e.target.value)}
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Set
              </button>
            </div>
          </form>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Line Adjustment</span>
              <span className="font-mono tabular-nums text-slate-800">
                {(
                  ((Math.atan2(
                    selectedWall.end.y - selectedWall.start.y,
                    selectedWall.end.x - selectedWall.start.x
                  ) *
                    180) /
                    Math.PI +
                    360) %
                  180
                ).toFixed(1)}
                °
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => onAlignWall(selectedWall.id, 'horizontal')}
                className="px-2 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                title="Level wall to horizontal (0°)"
              >
                Align H
              </button>
              <button
                type="button"
                onClick={() => onAlignWall(selectedWall.id, 'vertical')}
                className="px-2 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                title="Plumb wall to vertical (90°)"
              >
                Align V
              </button>
              <button
                type="button"
                onClick={() => onSplitWall(selectedWall.id)}
                className="px-2 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                title="Split wall into two connected segments at midpoint"
              >
                Split
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <label htmlFor="wall-thickness-mm" className="text-xs text-slate-600 whitespace-nowrap">
                Thickness (mm)
              </label>
              <input
                id="wall-thickness-mm"
                type="number"
                min="40"
                max="800"
                step="10"
                value={Math.round(selectedWall.thicknessMeters * 1000)}
                onChange={(e) => {
                  const mm = parseFloat(e.target.value);
                  if (Number.isFinite(mm) && mm >= 30 && mm <= 1000) {
                    onUpdateWall(selectedWall.id, { thicknessMeters: mm / 1000 });
                  }
                }}
                className="w-20 px-2 py-1 text-xs text-right font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <p className="text-[11px] text-slate-500">
              Drag endpoints to snap · Drag wall to move · Shift+Click to multi-select
            </p>
          </div>

          {/* Wall Point Positioning (Ctrl+Click) */}
          <div className="pt-2 border-t border-blue-100 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium text-slate-800">
                <Crosshair className="w-3.5 h-3.5 text-amber-600" />
                <span>Point Positioning</span>
              </span>
              <span className="text-[11px] font-mono text-slate-500">Ctrl+Click</span>
            </div>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
              {(['start', 'end'] as const).map((ep) => {
                const isArmed =
                  activeWallPoint?.wallId === selectedWall.id &&
                  activeWallPoint.endpoint === ep;
                return (
                  <button
                    key={ep}
                    type="button"
                    aria-pressed={isArmed}
                    onClick={() =>
                      onSetActiveWallPoint(
                        isArmed ? null : { wallId: selectedWall.id, endpoint: ep }
                      )
                    }
                    className={`py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                      isArmed
                        ? 'bg-amber-500 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {ep === 'start' ? 'Start Point' : 'End Point'}
                  </button>
                );
              })}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const vx = parseFloat(pointXInput);
                const vy = parseFloat(pointYInput);
                if (!Number.isFinite(vx) || !Number.isFinite(vy)) return;
                const ep =
                  activeWallPoint?.wallId === selectedWall.id
                    ? activeWallPoint.endpoint
                    : 'start';
                const targetPx = {
                  x: unitToMeters(vx, calibration.unit) * calibration.pxPerMeter,
                  y: unitToMeters(vy, calibration.unit) * calibration.pxPerMeter,
                };
                onPositionWallPoint(selectedWall.id, ep, targetPx, true);
              }}
              className="grid grid-cols-[1fr_1fr_auto] gap-1.5 items-end"
            >
              <div>
                <label htmlFor="wall-pt-x" className="block text-[11px] text-slate-500 mb-0.5">
                  X ({calibration.unit})
                </label>
                <input
                  id="wall-pt-x"
                  type="number"
                  step="any"
                  value={pointXInput}
                  onChange={(e) => setPointXInput(e.target.value)}
                  className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label htmlFor="wall-pt-y" className="block text-[11px] text-slate-500 mb-0.5">
                  Y ({calibration.unit})
                </label>
                <input
                  id="wall-pt-y"
                  type="number"
                  step="any"
                  value={pointYInput}
                  onChange={(e) => setPointYInput(e.target.value)}
                  className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <button
                type="submit"
                className="px-2.5 py-1 text-xs font-medium text-white bg-slate-900 rounded hover:bg-slate-800 cursor-pointer"
              >
                Move
              </button>
            </form>
            <p className="text-[11px] text-slate-500 leading-snug">
              Ctrl+Click an endpoint to arm it, then Ctrl+Click anywhere to position it.
            </p>
          </div>

          <div>
            <label htmlFor="wall-custom-label" className="block text-xs text-slate-600 mb-1">
              Wall Note / Custom Label
            </label>
            <input
              id="wall-custom-label"
              type="text"
              value={selectedWall.customLabel ?? ''}
              onChange={(e) =>
                onUpdateWall(selectedWall.id, { customLabel: e.target.value })
              }
              placeholder="e.g. Load-bearing"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Show dimension on this wall</span>
            <input
              type="checkbox"
              checked={selectedWall.showDimension}
              onChange={(e) =>
                onUpdateWall(selectedWall.id, { showDimension: e.target.checked })
              }
              className="accent-blue-600"
            />
          </label>
        </section>
      )}

      {activeTool === 'door' && !selectedOpening && (
        <section className="p-4 space-y-2.5 bg-blue-50/30">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Door Placement Options
            </h2>
            <span className="font-mono text-[11px] text-slate-500">
              {defaultDoorVariant === 'double' ? '1.50 m' : '0.90 m'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
            {(['single', 'double'] as DoorVariant[]).map((variant) => (
              <button
                key={variant}
                type="button"
                onClick={() => onChangeDefaultDoorVariant(variant)}
                aria-pressed={defaultDoorVariant === variant}
                className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  defaultDoorVariant === variant
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {variant === 'single' ? 'Single Door' : 'Double Door'}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">
            Click any wall to place a {defaultDoorVariant} door, then select it to rotate 90° or flip swing.
          </p>
        </section>
      )}

      {selectedOpening && (
        <section className="p-4 space-y-3 bg-blue-50/30">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Selected {selectedOpening.kind === 'door' ? 'Door' : 'Window'}
            </h2>
            <button
              type="button"
              onClick={() => onDeleteOpening(selectedOpening.id)}
              aria-label="Delete selected opening"
              className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
            {(['door', 'window'] as OpeningKind[]).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() =>
                  onUpdateOpening(selectedOpening.id, {
                    kind,
                    widthMeters:
                      kind === 'door'
                        ? (selectedOpening.doorVariant ?? 'single') === 'double'
                          ? 1.5
                          : 0.9
                        : 1.2,
                  })
                }
                aria-pressed={selectedOpening.kind === kind}
                className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  selectedOpening.kind === kind
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {kind === 'door' ? 'Door' : 'Window'}
              </button>
            ))}
          </div>

          {selectedOpening.kind === 'door' && (
            <div className="space-y-1.5">
              <span className="block text-xs text-slate-600">Door Configuration</span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
                {(['single', 'double'] as DoorVariant[]).map((variant) => {
                  const activeVariant = selectedOpening.doorVariant ?? 'single';
                  return (
                    <button
                      key={variant}
                      type="button"
                      onClick={() => {
                        const nextWidth =
                          variant === 'double' &&
                          Math.abs(selectedOpening.widthMeters - 0.9) < 0.05
                            ? 1.5
                            : variant === 'single' &&
                              Math.abs(selectedOpening.widthMeters - 1.5) < 0.05
                            ? 0.9
                            : selectedOpening.widthMeters;
                        onUpdateOpening(selectedOpening.id, {
                          doorVariant: variant,
                          widthMeters: nextWidth,
                        });
                      }}
                      aria-pressed={activeVariant === variant}
                      className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                        activeVariant === variant
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {variant === 'single' ? 'Single Door' : 'Double Door'}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <form onSubmit={handleApplyOpeningWidth} className="space-y-1.5">
            <label htmlFor="opening-width-input" className="block text-xs text-slate-600">
              Opening Width ({calibration.unit})
            </label>
            <div className="flex gap-1.5">
              <input
                id="opening-width-input"
                type="number"
                step="any"
                min="0.3"
                value={openingWidthInput}
                onChange={(e) => setOpeningWidthInput(e.target.value)}
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Set
              </button>
            </div>
          </form>

          {selectedOpening.kind === 'door' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Door Rotation (90°)</span>
                <span className="font-mono tabular-nums text-slate-900 font-medium">
                  {(((selectedOpening.rotationDeg ?? 0) % 360) + 360) % 360}°
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateOpening(selectedOpening.id, {
                      rotationDeg:
                        ((((selectedOpening.rotationDeg ?? 0) - 90) % 360) + 360) %
                        360,
                    })
                  }
                  className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-blue-600" />
                  <span>Rotate -90°</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateOpening(selectedOpening.id, {
                      rotationDeg:
                        ((selectedOpening.rotationDeg ?? 0) + 90) % 360,
                    })
                  }
                  className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5 text-blue-600" />
                  <span>Rotate +90°</span>
                </button>
              </div>

              <div
                className={`grid gap-1.5 ${
                  (selectedOpening.doorVariant ?? 'single') === 'single'
                    ? 'grid-cols-2'
                    : 'grid-cols-1'
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    onUpdateOpening(selectedOpening.id, {
                      swingSide: selectedOpening.swingSide === 1 ? -1 : 1,
                    })
                  }
                  className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-blue-600" />
                  <span>Flip Swing</span>
                </button>

                {(selectedOpening.doorVariant ?? 'single') === 'single' && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateOpening(selectedOpening.id, {
                        hingeEnd:
                          (selectedOpening.hingeEnd ?? 'start') === 'start'
                            ? 'end'
                            : 'start',
                      })
                    }
                    className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 text-slate-600" />
                    <span>Swap Hinge</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {selectedLabel && (
        <section className="p-4 space-y-3 bg-blue-50/30">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Selected Label
            </h2>
            <button
              type="button"
              onClick={() => onDeleteLabel(selectedLabel.id)}
              aria-label="Delete selected label"
              className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>

          <div>
            <label htmlFor="edit-label-text" className="block text-xs text-slate-600 mb-1">
              Label Title
            </label>
            <input
              id="edit-label-text"
              type="text"
              value={selectedLabel.text}
              onChange={(e) =>
                onUpdateLabel(selectedLabel.id, { text: e.target.value })
              }
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="edit-label-subtext" className="block text-xs text-slate-600 mb-1">
              Subtitle / Area
            </label>
            <input
              id="edit-label-subtext"
              type="text"
              value={selectedLabel.subtext ?? ''}
              onChange={(e) =>
                onUpdateLabel(selectedLabel.id, { subtext: e.target.value })
              }
              placeholder="e.g. 18.4 m²"
              className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </section>
      )}

      {selectedDimension && (
        <section className="p-4 space-y-3 bg-teal-50/40" aria-label="Selected measure line">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Selected Measure Line
            </h2>
            <button
              type="button"
              onClick={() => onDeleteDimension(selectedDimension.id)}
              aria-label="Delete selected measure line"
              className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>

          {(() => {
            const m = computeDimensionMetrics(
              selectedDimension.start,
              selectedDimension.end,
              calibration
            );
            return (
              <div className="rounded-md bg-white border border-teal-200 px-3 py-2 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-600">Real Distance</span>
                  <span
                    data-testid="selected-dimension-distance"
                    className="text-sm font-mono tabular-nums font-bold text-teal-800"
                  >
                    {m.formatted}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                  <span>{m.meters.toFixed(3)} m</span>
                  <span>
                    {Math.round(m.pxLength)} px · {m.angleDeg.toFixed(1)}°
                  </span>
                </div>
                <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">Scale</span>
                  <span
                    className={`font-mono tabular-nums font-medium ${
                      calibration.isCalibrated ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {calibration.pxPerMeter.toFixed(1)} px/m{' '}
                    {calibration.isCalibrated ? '(Calibrated)' : '(Uncalibrated)'}
                  </span>
                </div>
              </div>
            );
          })()}

          <div>
            <label htmlFor="edit-dimension-note" className="block text-xs text-slate-600 mb-1">
              Measurement Note (optional)
            </label>
            <input
              id="edit-dimension-note"
              type="text"
              value={selectedDimension.label ?? ''}
              onChange={(e) =>
                onUpdateDimension(selectedDimension.id, { label: e.target.value })
              }
              placeholder="e.g. Corridor width"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <button
            type="button"
            onClick={() => onCalibrateFromDimension(selectedDimension)}
            className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-teal-900 bg-white border border-teal-300 rounded-md hover:bg-teal-50 cursor-pointer"
          >
            <Ruler className="w-3.5 h-3.5 text-teal-700" />
            <span>Set Calibration Scale from This Line</span>
          </button>

          <p className="text-[11px] text-slate-500 leading-snug">
            Drag either endpoint to snap onto wall corners, or drag the line to reposition.
          </p>
        </section>
      )}

      {activeTool === 'dimension' && !selectedDimension && (
        <section className="p-4 space-y-2.5 bg-teal-50/40" aria-label="Measure line options">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Manual Dimensioning
            </h2>
            <span
              className={`text-xs font-mono tabular-nums font-medium ${
                calibration.isCalibrated ? 'text-teal-700' : 'text-amber-700'
              }`}
            >
              {calibration.pxPerMeter.toFixed(1)} px/m
            </span>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Click two points (or click & drag) anywhere on the canvas. Distance is calculated from the active calibration scale ({calibration.unit}).
          </p>
          {!calibration.isCalibrated && (
            <div className="rounded-md bg-amber-50 border border-amber-200 p-2.5 space-y-2">
              <p className="text-[11px] text-amber-900 leading-snug">
                Plan is not calibrated yet (using ~100 px/m). Calibrate first for exact real-world measurements.
              </p>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={onStartCalibrate}
                  className="w-full px-2.5 py-1.5 text-xs font-medium text-amber-950 bg-white border border-amber-300 rounded hover:bg-amber-100/60 cursor-pointer"
                >
                  Calibrate 2 Points (C)
                </button>
                {isSamplePlan && onQuickCalibrateSample && (
                  <button
                    type="button"
                    onClick={onQuickCalibrateSample}
                    className="w-full px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 cursor-pointer"
                  >
                    Match Sample Scale Bar (10.00 m)
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 4. Labeling Mode (Auto / Manual) */}
      <section className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xs font-semibold text-slate-900">
            Labeling Mode
          </h2>
          <span className="text-xs text-slate-500">Auto & Manual</span>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
          {(
            [
              { id: 'auto', label: 'Auto' },
              { id: 'manual', label: 'Manual' },
              { id: 'both', label: 'Both' },
            ] as Array<{ id: LabelMode; label: string }>
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => onChangeLabelMode(mode.id)}
              aria-pressed={labelMode === mode.id}
              className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                labelMode === mode.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onAutoLabelRooms}
            disabled={walls.length < 3}
            className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-600" />
            <span>Auto Label</span>
          </button>
          <button
            type="button"
            onClick={onSwitchToManualLabelTool}
            className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer"
          >
            <Tag className="w-3.5 h-3.5 text-slate-600" />
            <span>Add Manual</span>
          </button>
        </div>

        <div className="space-y-1.5 pt-1">
          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Wall dimension labels</span>
            <input
              type="checkbox"
              checked={layers.showDimensions}
              onChange={(e) => onUpdateLayers({ showDimensions: e.target.checked })}
              className="accent-blue-600"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Auto room area labels</span>
            <input
              type="checkbox"
              checked={layers.showRoomLabels}
              onChange={(e) => onUpdateLayers({ showRoomLabels: e.target.checked })}
              className="accent-blue-600"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Manual callout labels</span>
            <input
              type="checkbox"
              checked={layers.showManualLabels}
              onChange={(e) => onUpdateLayers({ showManualLabels: e.target.checked })}
              className="accent-blue-600"
            />
          </label>
        </div>
      </section>

      {/* 5. Layers & Snapping */}
      <section className="p-4 space-y-3">
        <h2 className="font-display text-xs font-semibold text-slate-900">
          Layers & Snapping
        </h2>

        <div className="space-y-2">
          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Floor plan underlay</span>
            <input
              type="checkbox"
              checked={layers.showUnderlay}
              onChange={(e) => onUpdateLayers({ showUnderlay: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <div>
            <div className="flex items-center justify-between text-xs text-slate-600 mb-1">
              <span>Underlay opacity</span>
              <span className="font-mono tabular-nums">
                {Math.round(layers.underlayOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              aria-label="Underlay opacity"
              value={layers.underlayOpacity}
              onChange={(e) =>
                onUpdateLayers({ underlayOpacity: parseFloat(e.target.value) })
              }
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Outer walls layer</span>
            <input
              type="checkbox"
              checked={layers.showOuterWalls}
              onChange={(e) => onUpdateLayers({ showOuterWalls: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Inner partitions layer</span>
            <input
              type="checkbox"
              checked={layers.showInnerWalls}
              onChange={(e) => onUpdateLayers({ showInnerWalls: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Doors & windows</span>
            <input
              type="checkbox"
              checked={layers.showOpenings}
              onChange={(e) => onUpdateLayers({ showOpenings: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Scaled wall thickness</span>
            <input
              type="checkbox"
              checked={layers.showWallThickness}
              onChange={(e) => onUpdateLayers({ showWallThickness: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Drafting grid</span>
            <input
              type="checkbox"
              checked={layers.showGrid}
              onChange={(e) => onUpdateLayers({ showGrid: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Endpoint & T-snap</span>
            <input
              type="checkbox"
              checked={layers.snapToEndpoints}
              onChange={(e) => onUpdateLayers({ snapToEndpoints: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>45° / 90° Ortho lock</span>
            <input
              type="checkbox"
              checked={layers.orthoLock}
              onChange={(e) => onUpdateLayers({ orthoLock: e.target.checked })}
              className="accent-blue-600"
            />
          </label>
        </div>
      </section>

      {/* 6. Wall & Opening Summary */}
      <section className="p-4 space-y-2.5">
        <h2 className="font-display text-xs font-semibold text-slate-900">
          Wall & Opening Totals
        </h2>
        <dl className="space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <dt className="text-slate-600">Outer Walls ({outerWalls.length})</dt>
            <dd className="font-mono tabular-nums font-medium text-slate-900">
              {formatDimension(
                outerLenPx,
                calibration.pxPerMeter,
                calibration.unit,
                calibration.isCalibrated
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-slate-600">Inner Partitions ({innerWalls.length})</dt>
            <dd className="font-mono tabular-nums font-medium text-slate-900">
              {formatDimension(
                innerLenPx,
                calibration.pxPerMeter,
                calibration.unit,
                calibration.isCalibrated
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-slate-600">Doors / Windows</dt>
            <dd className="font-mono tabular-nums font-medium text-slate-900">
              {doorsCount} / {windowsCount}
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-slate-600">Measure Lines</dt>
            <dd className="font-mono tabular-nums font-medium text-slate-900">
              {dimensionsCount}
            </dd>
          </div>
        </dl>
      </section>
    </aside>
  );
};
