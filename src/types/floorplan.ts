export type WallKind = 'outer' | 'inner';

export type OpeningKind = 'door' | 'window';

export type UnitType = 'm' | 'cm' | 'mm' | 'ft';

export type ToolMode =
  | 'select'
  | 'multi-select'
  | 'outer-wall'
  | 'inner-wall'
  | 'door'
  | 'window'
  | 'dimension'
  | 'area'
  | 'calibrate'
  | 'label'
  | 'pan';

export type LabelMode = 'auto' | 'manual' | 'both';

export interface Point {
  x: number;
  y: number;
}

export interface ActiveWallPoint {
  wallId: string;
  endpoint: 'start' | 'end';
}

export interface WallSegment {
  id: string;
  start: Point;
  end: Point;
  kind: WallKind;
  /** Wall thickness in meters (e.g. 0.24 for outer, 0.11 for inner) */
  thicknessMeters: number;
  /** Show calibrated dimension label on this wall */
  showDimension: boolean;
  /** Optional manual override or note for this wall */
  customLabel?: string;
}

export type DoorVariant = 'single' | 'double';

export interface WallOpening {
  id: string;
  wallId: string;
  /** Normalized parameter 0..1 along wall from start to end */
  t: number;
  kind: OpeningKind;
  /** Width in meters (e.g. 0.90 for door, 1.20 for window) */
  widthMeters: number;
  /** Height in meters (e.g. 2.10 for door, 1.20 for window) */
  heightMeters?: number;
  /** Sill height from floor in meters (windows, e.g. 0.90) */
  sillHeightMeters?: number;
  /** Swing direction perpendicular to wall (+1 or -1) */
  swingSide: 1 | -1;
  /** Single leaf or double leaf door */
  doorVariant?: DoorVariant;
  /** Which end of the opening holds the door hinge ('start' or 'end') */
  hingeEnd?: 'start' | 'end';
  /** Door orientation rotation in 90-degree steps (0, 90, 180, 270) */
  rotationDeg?: number;
}

export interface OpeningDefaults {
  doorWidthMeters: number;
  doorHeightMeters: number;
  windowWidthMeters: number;
  windowHeightMeters: number;
  windowSillMeters: number;
}

export interface WallLineWeights {
  outerMm: number;
  innerMm: number;
}

export interface PlanLabel {
  id: string;
  position: Point;
  text: string;
  subtext?: string;
  source: 'auto' | 'manual';
  kind: 'room' | 'callout';
  fontSize?: number;
}

export interface DetectedRoom {
  id: string;
  /** Centerline room boundary polygon */
  polygon: Point[];
  /** Inner-wall-to-inner-wall carpet boundary polygon (inset by enclosing wall half-thicknesses) */
  carpetPolygon: Point[];
  centroid: Point;
  /** Net carpet area in m² (inner wall to inner wall minus enclosing wall thicknesses) */
  areaMetersSq: number;
  /** Centerline gross area in m² before wall thickness deduction */
  centerlineAreaMetersSq: number;
  widthMeters: number;
  heightMeters: number;
  suggestedName: string;
}

export type CompassDirection = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';

export interface RoomOpeningSummary {
  count: number;
  areaMetersSq: number;
  directions?: CompassDirection[];
}

export interface RoomScheduleRow {
  room: DetectedRoom;
  label: string;
  matchedLabelId?: string;
  dimensionsFormatted: string;
  areaFormatted: string;
  areaMetersSq: number;
  isMeasuredOverride?: boolean;
  areaMeasurementId?: string;
  isStandaloneArea?: boolean;
  outerWallDirections?: CompassDirection[];
  outerWallAreaSqM?: number;
  outerWallAreaByDir?: Partial<Record<CompassDirection, number>>;
  innerWallAreaSqM?: number;
  windowSummary?: RoomOpeningSummary & {
    countByDir?: Partial<Record<CompassDirection, number>>;
    areaByDir?: Partial<Record<CompassDirection, number>>;
  };
  doorSummary?: RoomOpeningSummary;
}

export interface DirectionBreakdownEntry {
  direction: CompassDirection;
  outerWallCount: number;
  outerWallAreaSqM: number;
  windowCount: number;
  windowAreaSqM: number;
}

export interface ScheduleSummaryMetrics {
  outerWallCount: number;
  innerWallCount: number;
  outerWallAreaSqM: number;
  innerWallAreaSqM: number;
  outerWallDirections: CompassDirection[];
  outerWallDirectionAreas: Record<CompassDirection, number>;
  outerWallDirectionCounts: Record<CompassDirection, number>;
  windowCount: number;
  windowAreaSqM: number;
  windowDirections: CompassDirection[];
  windowDirectionAreas: Record<CompassDirection, number>;
  windowDirectionCounts: Record<CompassDirection, number>;
  directionBreakdown: DirectionBreakdownEntry[];
  doorCount: number;
  doorAreaSqM: number;
}

export interface CalibrationState {
  isCalibrated: boolean;
  pxPerMeter: number;
  unit: UnitType;
  locked: boolean;
  referenceStart?: Point;
  referenceEnd?: Point;
  referenceMeters?: number;
}

export interface LayerSettings {
  showUnderlay: boolean;
  underlayOpacity: number;
  showGrid: boolean;
  showOuterWalls: boolean;
  showInnerWalls: boolean;
  showOpenings: boolean;
  showDimensions: boolean;
  showRoomLabels: boolean;
  showManualLabels: boolean;
  showWallThickness: boolean;
  snapEnabled: boolean;
  snapToGrid: boolean;
  snapToEndpoints: boolean;
  autoWeldCorners: boolean;
  orthoLock: boolean;
}

export interface SnapResult {
  point: Point;
  snapType: 'none' | 'endpoint' | 'midpoint' | 'segment' | 'grid' | 'ortho' | 'axis';
  snappedWallId?: string;
  welded?: boolean;
  guideLines?: Array<{ from: Point; to: Point }>;
}

export interface DrawingTextHint {
  text: string;
  position: Point;
}

export interface ManualDimension {
  id: string;
  start: Point;
  end: Point;
  label?: string;
}

export interface AreaMeasurement {
  id: string;
  points: Point[];
  label?: string;
  /** Linked DetectedRoom id whose Room Schedule area is updated, or null for standalone row */
  targetRoomId?: string | null;
}

export interface FloorPlanProject {
  walls: WallSegment[];
  openings: WallOpening[];
  labels: PlanLabel[];
  dimensions?: ManualDimension[];
  areaMeasurements?: AreaMeasurement[];
  calibration: CalibrationState;
  labelMode: LabelMode;
  layers: LayerSettings;
  northAngleDeg?: number;
}
