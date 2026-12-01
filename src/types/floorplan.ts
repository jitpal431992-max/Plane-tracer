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
  /** Swing direction perpendicular to wall (+1 or -1) */
  swingSide: 1 | -1;
  /** Single leaf or double leaf door */
  doorVariant?: DoorVariant;
  /** Which end of the opening holds the door hinge ('start' or 'end') */
  hingeEnd?: 'start' | 'end';
  /** Door orientation rotation in 90-degree steps (0, 90, 180, 270) */
  rotationDeg?: number;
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
  polygon: Point[];
  centroid: Point;
  areaMetersSq: number;
  widthMeters: number;
  heightMeters: number;
  suggestedName: string;
}

export interface RoomScheduleRow {
  room: DetectedRoom;
  label: string;
  matchedLabelId?: string;
  dimensionsFormatted: string;
  areaFormatted: string;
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
  snapToGrid: boolean;
  snapToEndpoints: boolean;
  orthoLock: boolean;
}

export interface SnapResult {
  point: Point;
  snapType: 'none' | 'endpoint' | 'midpoint' | 'segment' | 'grid' | 'ortho' | 'axis';
  snappedWallId?: string;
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

export interface FloorPlanProject {
  walls: WallSegment[];
  openings: WallOpening[];
  labels: PlanLabel[];
  dimensions?: ManualDimension[];
  calibration: CalibrationState;
  labelMode: LabelMode;
  layers: LayerSettings;
}
