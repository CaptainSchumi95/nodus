import type {
  ActiveTool,
  AiAttribution,
  ArchimateColorStyle,
  CameraState,
  Diagram,
  Diagnostic,
  Point,
  Project,
  RelationKind,
  VisualDiffReport,
  XRayImpact,
} from '../types/nodus';

export interface CanvasPreferences {
  gridStyle: 'dots' | 'lines' | 'cross' | 'none';
  gridSize: number;
  snapToGrid: boolean;
  snapStep: number;
  zoomSensitivity: number;
  showAttributionBadges: boolean;
  reducedMotion: boolean;
  archimateColorStyle?: ArchimateColorStyle;
}

export interface CanvasOverlayState {
  xrayActive: boolean;
  xrayImpact: XRayImpact | null;
  diagnostics: Diagnostic[];
  gitDiff: VisualDiffReport | null;
  showGhosts: boolean;
  zenMode: boolean;
  zenFocusElementIds: string[];
  laserEnabled: boolean;
  aiAttributions: Record<string, AiAttribution>;
  selectedNodeIds: string[];
  selectedEdgeId: string | null;
  hoveredNodeId: string | null;
}

export interface CanvasCallbacks {
  onSelect: (nodeIds: string[], edgeId: string | null) => void;
  onMoveNodes: (updates: Array<{ nodeId: string; x: number; y: number; width?: number; height?: number }>) => void;
  onUpdateEdgeWaypoints?: (edgeId: string, waypoints: Point[]) => void;
  onDoubleClickNode: (nodeId: string, clientX: number, clientY: number) => void;
  onCreateNodeAt: (tool: ActiveTool, x: number, y: number, targetNodeId?: string | null) => void;
  onConnectElements: (sourceElementId: string, targetElementId: string, relationKind: RelationKind) => void;
  onMagicConnect?: (
    sourceNodeId: string,
    sourceElementId: string,
    targetNodeId: string,
    targetElementId: string,
    clientX: number,
    clientY: number,
  ) => void;
  onArchimateNestDrop?: (
    childNodeId: string,
    newParentNodeId: string | null,
    clientX: number,
    clientY: number,
  ) => void;
  onReorderSequenceMessage: (relationId: string, newOrder: number) => void;
  onDropModelElement: (elementId: string, x: number, y: number, targetNodeId?: string | null) => void;
  onCameraChange: (camera: CameraState) => void;
  onHoverNode?: (nodeId: string | null) => void;
  onContextMenu?: (info: {
    clientX: number;
    clientY: number;
    worldX: number;
    worldY: number;
    nodeId: string | null;
    edgeId: string | null;
  }) => void;
}

export interface RenderContextInput {
  project: Project;
  diagram: Diagram;
  overlay: CanvasOverlayState;
  activeTool: ActiveTool;
  connectRelationKind: RelationKind;
  camera: CameraState;
  marqueeRect: { x: number; y: number; w: number; h: number } | null;
  connectPreview: { from: Point; to: Point } | null;
}
