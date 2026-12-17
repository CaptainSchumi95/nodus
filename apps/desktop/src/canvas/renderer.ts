import type {
  ActiveTool,
  CameraState,
  Diagram,
  DiagramNode,
  Element,
  Point,
  Project,
  RelationKind,
} from '../types/nodus';
import { ARCHI_CONCEPT_MAP, allowsConceptInViewpoint } from './archimate';
import {
  computeDiagramBounds,
  computeEdgePolyline,
  computeParallelEdgeOffsets,
  distanceToPolyline,
  nodeAnchorPoints,
  nodeConnectPorts,
  nodeResizeHandles,
  type ResizeHandle,
} from './geometry';
import { computeAutoNodeSize, drawEdge, drawNode, drawRoundedRect, type NodeVisualStyle } from './shapes';
import { THEME } from './theme';
import type { CanvasCallbacks, CanvasOverlayState, CanvasPreferences } from './types';

interface DragMoveState {
  mode: 'move_nodes';
  startWorld: Point;
  initialPositions: Map<string, { x: number; y: number }>;
  didMove: boolean;
  collapseToNodeId: string | null;
}

interface DragPanState {
  mode: 'pan';
  startScreen: Point;
  initialPan: Point;
}

interface DragMarqueeState {
  mode: 'marquee';
  startWorld: Point;
  currentWorld: Point;
  baseSelectedIds: string[];
  additive: boolean;
  lastPreviewIds: string[];
}

interface DragConnectState {
  mode: 'connect';
  sourceNodeId: string;
  sourceElementId: string;
  from: Point;
  to: Point;
}

interface DragSequenceMsgState {
  mode: 'reorder_seq';
  relationId: string;
  currentY: number;
}

interface DragResizeState {
  mode: 'resize_node';
  nodeId: string;
  handle: ResizeHandle;
  startWorld: Point;
  initial: { x: number; y: number; width: number; height: number };
  keepAspect: boolean;
  minW: number;
  minH: number;
  didResize: boolean;
}

interface DragWaypointState {
  mode: 'drag_waypoint';
  edgeId: string;
  index: number;
  isOrthogonal: boolean;
  initialWaypoints: Point[];
  didMove: boolean;
  snapGuideX: number | null;
  snapGuideY: number | null;
}

type InteractionState =
  | DragMoveState
  | DragPanState
  | DragMarqueeState
  | DragConnectState
  | DragSequenceMsgState
  | DragResizeState
  | DragWaypointState
  | null;

interface LaserPoint {
  x: number;
  y: number;
  t: number;
}

export class NodusCanvasEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private resizeObserver: ResizeObserver;
  private rafId: number | null = null;
  private dirty = true;

  private project: Project | null = null;
  private diagram: Diagram | null = null;
  private overlay: CanvasOverlayState = {
    xrayActive: false,
    xrayImpact: null,
    diagnostics: [],
    gitDiff: null,
    showGhosts: true,
    zenMode: false,
    zenFocusElementIds: [],
    laserEnabled: false,
    aiAttributions: {},
    selectedNodeIds: [],
    selectedEdgeId: null,
    hoveredNodeId: null,
  };
  private activeTool: ActiveTool = 'select';
  private connectRelationKind: RelationKind = 'dependency';
  private camera: CameraState = { pan_x: 0, pan_y: 0, zoom: 1 };
  private prefs: CanvasPreferences = {
    gridStyle: 'dots',
    gridSize: 20,
    snapToGrid: true,
    snapStep: 5,
    zoomSensitivity: 0.09,
    showAttributionBadges: true,
    reducedMotion: false,
  };
  private callbacks: CanvasCallbacks;

  private interaction: InteractionState = null;
  private laserTrail: LaserPoint[] = [];
  private spacePanning = false;
  private hoveredHandle: ResizeHandle | null = null;
  private hoveredConnectPort: { nodeId: string; side: 'top' | 'right' | 'bottom' | 'left' } | null = null;
  private dropHighlightNodeId: string | null = null;

  constructor(canvas: HTMLCanvasElement, callbacks: CanvasCallbacks) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not obtain 2D canvas context');
    }
    this.ctx = context;
    this.callbacks = callbacks;

    this.resizeObserver = new ResizeObserver(() => {
      this.syncCanvasSize();
      this.requestDraw();
    });
    this.resizeObserver.observe(canvas);
    this.syncCanvasSize();

    this.attachEvents();
    document.fonts?.ready.then(() => this.requestDraw());
    this.startLoop();
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver.disconnect();
    this.detachEvents();
  }

  public setData(
    project: Project,
    diagram: Diagram,
    overlay: CanvasOverlayState,
    activeTool: ActiveTool,
    connectRelationKind: RelationKind,
    camera: CameraState,
  ): void {
    this.project = project;
    this.diagram = diagram;
    this.overlay = overlay;
    this.activeTool = activeTool;
    this.connectRelationKind = connectRelationKind;
    if (this.interaction?.mode !== 'pan') {
      this.camera = { ...camera };
    }
    this.requestDraw();
  }

  public setCallbacks(callbacks: CanvasCallbacks): void {
    this.callbacks = callbacks;
  }

  public setSpacePanning(active: boolean): void {
    this.spacePanning = active;
    this.canvas.style.cursor = active ? 'grab' : this.cursorForTool();
  }

  public setPreferences(prefs: CanvasPreferences): void {
    this.prefs = { ...prefs };
    this.requestDraw();
  }

  private snap(val: number): number {
    if (!this.prefs.snapToGrid || this.prefs.snapStep <= 1) return Math.round(val);
    return Math.round(val / this.prefs.snapStep) * this.prefs.snapStep;
  }

  public fitToView(): CameraState {
    if (!this.diagram) return this.camera;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(rect.width, 300);
    const h = Math.max(rect.height, 240);
    const b = computeDiagramBounds(this.diagram);
    const bw = Math.max(b.maxX - b.minX + 120, 200);
    const bh = Math.max(b.maxY - b.minY + 120, 200);
    const zoom = Math.max(0.25, Math.min(1.25, Math.min(w / bw, h / bh)));
    const pan_x = (w - (b.maxX + b.minX) * zoom) * 0.5;
    const pan_y = (h - (b.maxY + b.minY) * zoom) * 0.5;
    this.camera = { pan_x, pan_y, zoom };
    this.callbacks.onCameraChange(this.camera);
    this.requestDraw();
    return this.camera;
  }

  public centerOnElement(elementId: string): void {
    if (!this.diagram) return;
    const node = this.diagram.nodes.find((n) => n.element_id === elementId);
    if (!node) return;
    const rect = this.canvas.getBoundingClientRect();
    const cx = node.x + node.width * 0.5;
    const cy = node.y + node.height * 0.5;
    this.camera = {
      ...this.camera,
      pan_x: rect.width * 0.5 - cx * this.camera.zoom,
      pan_y: rect.height * 0.5 - cy * this.camera.zoom,
    };
    this.callbacks.onCameraChange(this.camera);
    this.requestDraw();
  }

  public worldToScreen(wx: number, wy: number): Point {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: rect.left + this.camera.pan_x + wx * this.camera.zoom,
      y: rect.top + this.camera.pan_y + wy * this.camera.zoom,
    };
  }

  public panToWorldPoint(wx: number, wy: number): void {
    const rect = this.canvas.getBoundingClientRect();
    this.camera = {
      ...this.camera,
      pan_x: rect.width * 0.5 - wx * this.camera.zoom,
      pan_y: rect.height * 0.5 - wy * this.camera.zoom,
    };
    this.callbacks.onCameraChange(this.camera);
    this.requestDraw();
  }

  public getViewportWorldRect(): { x: number; y: number; w: number; h: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: -this.camera.pan_x / this.camera.zoom,
      y: -this.camera.pan_y / this.camera.zoom,
      w: rect.width / this.camera.zoom,
      h: rect.height / this.camera.zoom,
    };
  }

  public exportPngDataUrl(scale = 2, theme: 'dark' | 'light' = 'dark'): string | null {
    if (!this.project || !this.diagram) return null;
    const b = computeDiagramBounds(this.diagram);
    const pad = 60;
    const w = Math.max(480, Math.ceil(b.maxX - b.minX + pad * 2));
    const h = Math.max(320, Math.ceil(b.maxY - b.minY + pad * 2));
    const off = document.createElement('canvas');
    off.width = w * scale;
    off.height = h * scale;
    const octx = off.getContext('2d');
    if (!octx) return null;

    octx.scale(scale, scale);
    octx.fillStyle = theme === 'light' ? '#FFFFFF' : THEME.bg;
    octx.fillRect(0, 0, w, h);
    octx.translate(pad - b.minX, pad - b.minY);
    this.renderScene(octx, this.project, this.diagram, theme === 'light', false);
    return off.toDataURL('image/png');
  }

  public requestDraw(): void {
    this.dirty = true;
  }

  public autoSizeNode(nodeId: string): void {
    if (!this.diagram || !this.project) return;
    const node = this.diagram.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const el = this.project.elements[node.element_id];
    if (!el) return;
    const { width, height } = computeAutoNodeSize(this.ctx, el);
    node.width = width;
    node.height = height;
    this.callbacks.onMoveNodes([{ nodeId: node.id, x: node.x, y: node.y, width, height }]);
    this.requestDraw();
  }

  private syncCanvasSize(): void {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    const targetW = Math.max(1, Math.floor(rect.width * dpr));
    const targetH = Math.max(1, Math.floor(rect.height * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  private startLoop(): void {
    const tick = () => {
      const hasActiveAi = Object.keys(this.overlay.aiAttributions).length > 0 && !this.prefs.reducedMotion;
      const now = performance.now();
      this.laserTrail = this.laserTrail.filter((p) => now - p.t < 450);
      if (this.dirty || hasActiveAi || this.laserTrail.length > 0) {
        this.draw();
        this.dirty = false;
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private draw(): void {
    this.syncCanvasSize();
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    const ctx = this.ctx;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = THEME.bg;
    ctx.fillRect(0, 0, w, h);

    this.drawGrid(ctx, w, h);

    if (this.project && this.diagram) {
      ctx.save();
      ctx.translate(this.camera.pan_x, this.camera.pan_y);
      ctx.scale(this.camera.zoom, this.camera.zoom);
      this.renderScene(ctx, this.project, this.diagram, false, true);

      // Connect preview line
      if (this.interaction?.mode === 'connect') {
        ctx.save();
        ctx.strokeStyle = THEME.cobalt;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(this.interaction.from.x, this.interaction.from.y);
        ctx.lineTo(this.interaction.to.x, this.interaction.to.y);
        ctx.stroke();
        ctx.restore();
      }

      // Sequence message reorder guide
      if (this.interaction?.mode === 'reorder_seq') {
        ctx.save();
        ctx.strokeStyle = THEME.cyan;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(40, this.interaction.currentY);
        ctx.lineTo(1100, this.interaction.currentY);
        ctx.stroke();
        ctx.restore();
      }

      // Marquee selection rectangle
      if (this.interaction?.mode === 'marquee') {
        const mx = Math.min(this.interaction.startWorld.x, this.interaction.currentWorld.x);
        const my = Math.min(this.interaction.startWorld.y, this.interaction.currentWorld.y);
        const mw = Math.abs(this.interaction.currentWorld.x - this.interaction.startWorld.x);
        const mh = Math.abs(this.interaction.currentWorld.y - this.interaction.startWorld.y);
        if (mw >= 1 || mh >= 1) {
          const z = Math.max(0.2, this.camera.zoom);
          ctx.save();
          ctx.fillStyle = 'rgba(79, 140, 255, 0.14)';
          ctx.fillRect(mx, my, mw, mh);
          ctx.strokeStyle = THEME.cobalt;
          ctx.lineWidth = 1.2 / z;
          ctx.setLineDash([4 / z, 3 / z]);
          ctx.strokeRect(mx, my, mw, mh);
          ctx.restore();
        }
      }

      ctx.restore();
    }

    // Zen laser pointer trail (in screen coordinates)
    if (this.overlay.zenMode && this.overlay.laserEnabled && this.laserTrail.length > 1) {
      const now = performance.now();
      for (let i = 1; i < this.laserTrail.length; i++) {
        const p0 = this.laserTrail[i - 1]!;
        const p1 = this.laserTrail[i]!;
        const age = (now - p1.t) / 450;
        ctx.save();
        ctx.strokeStyle = `rgba(248, 113, 113, ${(1 - age).toFixed(2)})`;
        ctx.lineWidth = 3 * (1 - age * 0.5);
        ctx.lineCap = 'round';
        ctx.shadowColor = THEME.coral;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
        ctx.restore();
      }
      const tip = this.laserTrail[this.laserTrail.length - 1]!;
      ctx.save();
      ctx.fillStyle = THEME.coral;
      ctx.shadowColor = THEME.coral;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  private drawGrid(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (this.prefs.gridStyle === 'none') return;
    const step = Math.max(8, this.prefs.gridSize);
    const spacing = step * this.camera.zoom;
    if (spacing < 6) return;
    const alpha = Math.max(0.18, Math.min(0.85, (this.camera.zoom - 0.15) * 1.1));
    const offX = ((this.camera.pan_x % spacing) + spacing) % spacing;
    const offY = ((this.camera.pan_y % spacing) + spacing) % spacing;

    ctx.save();
    if (this.prefs.gridStyle === 'dots') {
      ctx.fillStyle = THEME.dot;
      ctx.globalAlpha = alpha;
      for (let x = offX; x < w; x += spacing) {
        for (let y = offY; y < h; y += spacing) {
          ctx.fillRect(x - 1, y - 1, 2, 2);
        }
      }
    } else if (this.prefs.gridStyle === 'lines') {
      const startCol = Math.round((offX - this.camera.pan_x) / spacing);
      const startRow = Math.round((offY - this.camera.pan_y) / spacing);
      ctx.lineWidth = 1;
      for (let x = offX, ci = startCol; x < w; x += spacing, ci++) {
        ctx.strokeStyle = ci % 5 === 0 ? 'rgba(148, 163, 184, 0.14)' : THEME.dot;
        ctx.globalAlpha = alpha * 0.7;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = offY, ri = startRow; y < h; y += spacing, ri++) {
        ctx.strokeStyle = ri % 5 === 0 ? 'rgba(148, 163, 184, 0.14)' : THEME.dot;
        ctx.globalAlpha = alpha * 0.7;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    } else if (this.prefs.gridStyle === 'cross') {
      ctx.strokeStyle = THEME.dot;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = offX; x < w; x += spacing) {
        for (let y = offY; y < h; y += spacing) {
          ctx.moveTo(x - 3, y);
          ctx.lineTo(x + 3, y);
          ctx.moveTo(x, y - 3);
          ctx.lineTo(x, y + 3);
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderScene(
    ctx: CanvasRenderingContext2D,
    project: Project,
    diagram: Diagram,
    light: boolean,
    withOverlays: boolean,
  ): void {
    const nodeByEl = new Map<string, DiagramNode>();
    for (const n of diagram.nodes) {
      nodeByEl.set(n.element_id, n);
    }

    const parentIds = new Set<string>();
    for (const n of diagram.nodes) {
      if (n.parent_node_id) parentIds.add(n.parent_node_id);
    }

    const orderedNodes = [...diagram.nodes].sort((a, b) => {
      const rank = (n: DiagramNode): number => {
        const el = project.elements[n.element_id];
        if (!el) return 0;
        switch (el.kind.type) {
          case 'pool':
            return -20;
          case 'swimlane':
            return -15;
          case 'sketch_group':
            return -12;
          case 'system_boundary':
          case 'package_node':
          case 'deployment_node':
            return -10;
          case 'combined_fragment':
            return -5;
          case 'archimate':
            return el.kind.data.concept === 'grouping' ? -12 : parentIds.has(n.id) ? -6 : 0;
          case 'bpmn_event':
            return el.kind.data.event_kind === 'boundary' ? 10 : 0;
          default:
            return 0;
        }
      };
      return rank(a) - rank(b) || this.nodeDepth(a.id) - this.nodeDepth(b.id) || a.z_index - b.z_index;
    });

    const isStructuralFrame = (el: Element): boolean =>
      el.kind.type === 'pool' ||
      el.kind.type === 'swimlane' ||
      el.kind.type === 'system_boundary' ||
      el.kind.type === 'package_node' ||
      el.kind.type === 'deployment_node' ||
      el.kind.type === 'combined_fragment' ||
      el.kind.type === 'sketch_group' ||
      (el.kind.type === 'archimate' && el.kind.data.concept === 'grouping');

    const parallelOffsets = computeParallelEdgeOffsets(diagram, project.relations);

    if (diagram.kind === 'archimate_view' || diagram.kind === 'archimate_sketch') {
      // Archi standard: draw containers sorted by depth, then leaf nodes, then ALL edges on top
      for (const node of orderedNodes) {
        const el = project.elements[node.element_id];
        if (!el) continue;
        const style = withOverlays ? this.computeNodeStyle(node, el) : { lightMode: light };
        drawNode(ctx, node, el, style, withOverlays && this.overlay.selectedNodeIds.includes(node.id));
      }
      this.drawAllEdges(ctx, project, diagram, nodeByEl, light, withOverlays, parallelOffsets);
    } else {
      // 1. Background containers & parent frames
      for (const node of orderedNodes) {
        const el = project.elements[node.element_id];
        if (el && (isStructuralFrame(el) || parentIds.has(node.id))) {
          const style = withOverlays ? this.computeNodeStyle(node, el) : { lightMode: light };
          drawNode(ctx, node, el, style, withOverlays && this.overlay.selectedNodeIds.includes(node.id));
        }
      }

      // 2. Sequence lifelines + activation bars
      if (diagram.kind === 'sequence') {
        this.drawSequenceLifelines(ctx, project, diagram, nodeByEl, light);
      }

      // 3. Edges & Nodes
      if (diagram.kind === 'sequence') {
        for (const node of orderedNodes) {
          const el = project.elements[node.element_id];
          if (el && !isStructuralFrame(el) && !parentIds.has(node.id)) {
            const style = withOverlays ? this.computeNodeStyle(node, el) : { lightMode: light };
            drawNode(ctx, node, el, style, withOverlays && this.overlay.selectedNodeIds.includes(node.id));
          }
        }
        this.drawAllEdges(ctx, project, diagram, nodeByEl, light, withOverlays, parallelOffsets);
      } else {
        this.drawAllEdges(ctx, project, diagram, nodeByEl, light, withOverlays, parallelOffsets);
        for (const node of orderedNodes) {
          const el = project.elements[node.element_id];
          if (el && !isStructuralFrame(el) && !parentIds.has(node.id)) {
            const style = withOverlays ? this.computeNodeStyle(node, el) : { lightMode: light };
            drawNode(ctx, node, el, style, withOverlays && this.overlay.selectedNodeIds.includes(node.id));
          }
        }
      }
    }

    // 4. Git Diff ghost nodes (Removed)
    if (withOverlays && this.overlay.gitDiff && this.overlay.showGhosts) {
      for (const nd of this.overlay.gitDiff.node_diffs) {
        if (nd.state === 'removed' && nd.base_node) {
          const ghostEl: Element = project.elements[nd.element_id] ?? {
            id: nd.element_id,
            package_id: '',
            name: nd.name,
            stereotype: null,
            documentation: '',
            tags: {},
            kind: { type: 'class', data: { is_active: false, attributes: [], operations: [] } },
            last_actor: 'human',
            updated_at: '',
          };
          drawNode(
            ctx,
            nd.base_node,
            ghostEl,
            {
              borderColor: THEME.coral,
              dashed: true,
              opacity: 0.72,
              badgeText: '- REMOVED',
              badgeColor: THEME.coral,
              memberDiffs: nd.member_diffs,
            },
            false,
          );
        }
      }
    }

    // 5. Interactive selection chrome (resize handles, connect ports, edge waypoints/midpoints)
    if (withOverlays) {
      this.drawSelectionChrome(ctx, project, diagram, nodeByEl, parallelOffsets);
    }
  }

  private drawSequenceLifelines(
    ctx: CanvasRenderingContext2D,
    project: Project,
    diagram: Diagram,
    nodeByEl: Map<string, DiagramNode>,
    light: boolean,
  ): void {
    let maxMsgY = 380;
    for (const e of diagram.edges) {
      if (e.y_position !== null) maxMsgY = Math.max(maxMsgY, e.y_position + 60);
    }
    for (const n of diagram.nodes) {
      const el = project.elements[n.element_id];
      if (el?.kind.type === 'lifeline') {
        const cx = n.x + n.width * 0.5;
        ctx.save();
        ctx.strokeStyle = light ? '#CBD5E1' : THEME.cardBorder;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(cx, n.y + n.height);
        ctx.lineTo(cx, maxMsgY);
        ctx.stroke();
        ctx.restore();
      }
    }

    const msgs = diagram.edges
      .map((e) => ({ rel: project.relations[e.relation_id], y: e.y_position ?? 180 }))
      .filter((x): x is { rel: NonNullable<typeof x.rel>; y: number } => Boolean(x.rel))
      .sort((a, b) => a.y - b.y);

    for (let i = 0; i < msgs.length; i++) {
      const { rel, y } = msgs[i]!;
      if (rel.kind === 'sync_message' || rel.kind === 'async_message') {
        const target = nodeByEl.get(rel.target_id);
        if (!target) continue;
        const cx = target.x + target.width * 0.5;
        const ret = msgs.slice(i + 1).find((m) => m.rel.source_id === rel.target_id && m.rel.kind === 'return_message');
        const h = Math.max(34, (ret ? ret.y : y + 54) - y);
        ctx.save();
        drawRoundedRect(ctx, cx - 6, y, 12, h, 3);
        ctx.fillStyle = THEME.cobaltGlow;
        ctx.fill();
        ctx.strokeStyle = THEME.cobalt;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawSelectionChrome(
    ctx: CanvasRenderingContext2D,
    project: Project,
    diagram: Diagram,
    nodeByEl: Map<string, DiagramNode>,
    parallelOffsets: Map<string, number>,
  ): void {
    const z = Math.max(0.2, this.camera.zoom);

    // Selected node: 8 resize handles + 4 offset connect ports
    if (this.overlay.selectedNodeIds.length === 1) {
      const node = diagram.nodes.find((n) => n.id === this.overlay.selectedNodeIds[0]);
      if (node) {
        const el = project.elements[node.element_id];
        const isContainer =
          el &&
          (el.kind.type === 'pool' ||
            el.kind.type === 'swimlane' ||
            el.kind.type === 'system_boundary' ||
            el.kind.type === 'package_node' ||
            el.kind.type === 'combined_fragment');

        ctx.save();
        ctx.strokeStyle = 'rgba(79, 140, 255, 0.72)';
        ctx.lineWidth = 1.1 / z;
        ctx.strokeRect(node.x - 1 / z, node.y - 1 / z, node.width + 2 / z, node.height + 2 / z);

        // 8 square resize handles
        const handles = nodeResizeHandles(node);
        const hs = 7.5 / z;
        for (const [hKey, pt] of Object.entries(handles) as Array<[ResizeHandle, Point]>) {
          const active =
            this.hoveredHandle === hKey ||
            (this.interaction?.mode === 'resize_node' && this.interaction.handle === hKey);
          const size = active ? hs * 1.25 : hs;
          ctx.fillStyle = active ? THEME.cobalt : '#F8FAFC';
          ctx.strokeStyle = active ? '#FFFFFF' : THEME.cobalt;
          ctx.lineWidth = 1.3 / z;
          ctx.fillRect(pt.x - size * 0.5, pt.y - size * 0.5, size, size);
          ctx.strokeRect(pt.x - size * 0.5, pt.y - size * 0.5, size, size);
        }

        // 4 offset connect ports on non-container nodes
        if (!isContainer) {
          const ports = nodeConnectPorts(node, 16 / z);
          for (const [side, pt] of Object.entries(ports) as Array<
            ['top' | 'right' | 'bottom' | 'left', Point]
          >) {
            const hovered =
              this.hoveredConnectPort?.nodeId === node.id &&
              this.hoveredConnectPort.side === side;
            const r = (hovered ? 6.2 : 5.2) / z;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
            ctx.fillStyle = hovered ? THEME.cobalt : '#0B0D12';
            ctx.fill();
            ctx.lineWidth = 1.3 / z;
            ctx.strokeStyle = THEME.cobalt;
            ctx.stroke();

            // Tiny '+' inside port
            const cr = 2.6 / z;
            ctx.beginPath();
            ctx.moveTo(pt.x - cr, pt.y);
            ctx.lineTo(pt.x + cr, pt.y);
            ctx.moveTo(pt.x, pt.y - cr);
            ctx.lineTo(pt.x, pt.y + cr);
            ctx.strokeStyle = hovered ? '#FFFFFF' : THEME.cobalt;
            ctx.lineWidth = 1.2 / z;
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    } else if (this.overlay.selectedNodeIds.length > 1) {
      const selectedNodes = diagram.nodes.filter((n) => this.overlay.selectedNodeIds.includes(n.id));
      if (selectedNodes.length > 1) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const n of selectedNodes) {
          minX = Math.min(minX, n.x);
          minY = Math.min(minY, n.y);
          maxX = Math.max(maxX, n.x + n.width);
          maxY = Math.max(maxY, n.y + n.height);
        }
        const pad = 6 / z;
        ctx.save();
        ctx.strokeStyle = 'rgba(79, 140, 255, 0.72)';
        ctx.lineWidth = 1.2 / z;
        ctx.setLineDash([5 / z, 4 / z]);
        ctx.strokeRect(minX - pad, minY - pad, maxX - minX + pad * 2, maxY - minY + pad * 2);
        ctx.setLineDash([]);

        const badge = String(selectedNodes.length);
        ctx.font = `700 ${(10 / z).toFixed(2)}px ${THEME.fontMono}`;
        const bw = Math.max(18 / z, ctx.measureText(badge).width + 10 / z);
        const bh = 16 / z;
        const bx = minX - pad;
        const by = minY - pad - bh - 4 / z;
        drawRoundedRect(ctx, bx, by, bw, bh, 4 / z);
        ctx.fillStyle = THEME.cobalt;
        ctx.fill();
        ctx.fillStyle = '#0B0D12';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badge, bx + bw * 0.5, by + bh * 0.52);
        ctx.restore();
      }
    }

    // Selected edge: bendable waypoint & segment midpoint handles
    if (this.overlay.selectedEdgeId) {
      const edge = diagram.edges.find((e) => e.id === this.overlay.selectedEdgeId);
      const rel = edge ? project.relations[edge.relation_id] : undefined;
      if (edge && rel) {
        const src = nodeByEl.get(rel.source_id);
        const dst = nodeByEl.get(rel.target_id);
        const isSeq =
          rel.kind === 'sync_message' ||
          rel.kind === 'async_message' ||
          rel.kind === 'return_message' ||
          rel.kind === 'create_message' ||
          rel.kind === 'destroy_message';
        if (src && dst && !isSeq) {
          const pts = computeEdgePolyline(src, dst, edge, false, parallelOffsets.get(edge.id) ?? 0);
          ctx.save();

          // Alignment snap guides during waypoint drag
          if (this.interaction?.mode === 'drag_waypoint' && this.interaction.edgeId === edge.id) {
            ctx.save();
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
            ctx.lineWidth = 1 / z;
            ctx.setLineDash([4 / z, 4 / z]);
            if (this.interaction.snapGuideX !== null) {
              ctx.beginPath();
              ctx.moveTo(this.interaction.snapGuideX, -4000);
              ctx.lineTo(this.interaction.snapGuideX, 4000);
              ctx.stroke();
            }
            if (this.interaction.snapGuideY !== null) {
              ctx.beginPath();
              ctx.moveTo(-4000, this.interaction.snapGuideY);
              ctx.lineTo(4000, this.interaction.snapGuideY);
              ctx.stroke();
            }
            ctx.restore();
          }

          // Hollow cyan diamond midpoint handles on long segments
          const dr = 4.6 / z;
          for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i]!;
            const b = pts[i + 1]!;
            if (Math.hypot(b.x - a.x, b.y - a.y) < 26 / z) continue;
            const mx = (a.x + b.x) * 0.5;
            const my = (a.y + b.y) * 0.5;
            ctx.beginPath();
            ctx.moveTo(mx, my - dr);
            ctx.lineTo(mx + dr, my);
            ctx.lineTo(mx, my + dr);
            ctx.lineTo(mx - dr, my);
            ctx.closePath();
            ctx.fillStyle = '#0B0D12';
            ctx.fill();
            ctx.lineWidth = 1.4 / z;
            ctx.strokeStyle = THEME.cyan;
            ctx.stroke();
          }

          // Solid cobalt circles for existing waypoints
          const wr = 5.5 / z;
          for (const wp of edge.waypoints) {
            ctx.beginPath();
            ctx.arc(wp.x, wp.y, wr, 0, Math.PI * 2);
            ctx.fillStyle = THEME.cobalt;
            ctx.fill();
            ctx.lineWidth = 1.5 / z;
            ctx.strokeStyle = '#F8FAFC';
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    }
  }

  private drawAllEdges(
    ctx: CanvasRenderingContext2D,
    project: Project,
    diagram: Diagram,
    nodeByEl: Map<string, DiagramNode>,
    light: boolean,
    withOverlays: boolean,
    parallelOffsets?: Map<string, number>,
  ): void {
    const offsets = parallelOffsets ?? computeParallelEdgeOffsets(diagram, project.relations);
    const diffEdgeMap = new Map<string, string>();
    if (withOverlays && this.overlay.gitDiff) {
      for (const ed of this.overlay.gitDiff.edge_diffs) {
        diffEdgeMap.set(ed.relation_id, ed.state);
      }
    }

    for (const edge of diagram.edges) {
      const rel = project.relations[edge.relation_id];
      if (!rel) continue;
      const src = nodeByEl.get(rel.source_id);
      const dst = nodeByEl.get(rel.target_id);
      if (!src || !dst) continue;
      if (
        (rel.kind === 'archi_composition' ||
          rel.kind === 'archi_aggregation' ||
          rel.kind === 'archi_assignment' ||
          rel.kind === 'archi_realization') &&
        (dst.parent_node_id === src.id || src.parent_node_id === dst.id)
      ) {
        continue;
      }

      let colorOverride: string | undefined;
      let opacity = 1;

      if (withOverlays) {
        if (this.overlay.zenMode && this.overlay.zenFocusElementIds.length > 0) {
          const active =
            this.overlay.zenFocusElementIds.includes(rel.source_id) &&
            this.overlay.zenFocusElementIds.includes(rel.target_id);
          if (active) colorOverride = THEME.cobalt;
          else opacity = 0.2;
        } else if (this.overlay.xrayActive && this.overlay.xrayImpact) {
          const imp = this.overlay.xrayImpact;
          if (imp.cycle_relation_ids.includes(rel.id)) {
            colorOverride = THEME.coral;
          } else if (rel.target_id === imp.element_id) {
            colorOverride = THEME.cyan;
          } else if (rel.source_id === imp.element_id) {
            colorOverride = THEME.cobalt;
          } else {
            opacity = 0.2;
          }
        } else if (this.overlay.gitDiff) {
          const ds = diffEdgeMap.get(rel.id);
          if (ds === 'added') colorOverride = THEME.emerald;
          else if (ds === 'modified') colorOverride = THEME.amber;
          else if (ds === 'removed') colorOverride = THEME.coral;
        } else if (this.overlay.aiAttributions[rel.source_id] || this.overlay.aiAttributions[rel.target_id]) {
          if (rel.last_actor === 'ai_agent' || rel.last_actor === 'script') {
            colorOverride = THEME.cyan;
          }
        }
      }

      drawEdge(
        ctx,
        diagram,
        edge,
        rel,
        src,
        dst,
        colorOverride,
        opacity,
        withOverlays && this.overlay.selectedEdgeId === edge.id,
        light,
        offsets.get(edge.id) ?? 0,
      );
    }
  }

  private computeNodeStyle(node: DiagramNode, el: Element): NodeVisualStyle {
    const isSelected = this.overlay.selectedNodeIds.includes(node.id);
    const isContainer = this.isContainerElement(el);
    const isContainerParent = Boolean(this.diagram?.nodes.some((n) => n.parent_node_id === node.id));
    const dropHighlight = this.dropHighlightNodeId === node.id;
    const archimateColorStyle = this.prefs.archimateColorStyle ?? 'nodus_dark';
    const outsideViewpoint =
      el.kind.type === 'archimate' &&
      Boolean(this.diagram?.viewpoint) &&
      !allowsConceptInViewpoint(this.diagram?.viewpoint, el.kind.data.concept) &&
      !isSelected &&
      this.overlay.hoveredNodeId !== node.id;

    // Zen spotlight
    if (this.overlay.zenMode && this.overlay.zenFocusElementIds.length > 0) {
      if (this.overlay.zenFocusElementIds.includes(el.id)) {
        return {
          borderColor: THEME.cobalt,
          glowColor: THEME.cobaltGlow,
          opacity: 1,
          archimateColorStyle,
          isContainerParent,
          dropHighlight,
        };
      }
      return {
        opacity: isContainer ? 0.45 : 0.24,
        archimateColorStyle,
        isContainerParent,
        dropHighlight,
      };
    }

    // X-Ray overlay
    if (this.overlay.xrayActive && this.overlay.xrayImpact) {
      const imp = this.overlay.xrayImpact;
      if (el.id === imp.element_id) {
        return { borderColor: THEME.cobalt, glowColor: THEME.cobaltGlow, opacity: 1 };
      }
      if (imp.cycle_element_ids.includes(el.id)) {
        return { borderColor: THEME.coral, glowColor: THEME.coralGlow, opacity: 1 };
      }
      if (imp.incoming_element_ids.includes(el.id)) {
        return { borderColor: THEME.cyan, glowColor: THEME.cyanGlow, opacity: 1 };
      }
      if (imp.outgoing_element_ids.includes(el.id)) {
        return { borderColor: THEME.cobalt, glowColor: THEME.cobaltGlow, opacity: 1 };
      }
      return { opacity: isContainer ? 0.45 : 0.24 };
    }

    // Git Visual Diff overlay
    if (this.overlay.gitDiff) {
      const nd = this.overlay.gitDiff.node_diffs.find((d) => d.element_id === el.id);
      if (nd?.state === 'added') {
        return {
          borderColor: THEME.emerald,
          glowColor: THEME.emeraldGlow,
          badgeText: '+ ADDED',
          badgeColor: THEME.emerald,
        };
      }
      if (nd?.state === 'modified') {
        return {
          borderColor: THEME.amber,
          glowColor: THEME.amberGlow,
          badgeText: '~ MODIFIED',
          badgeColor: THEME.amber,
          memberDiffs: nd.member_diffs,
        };
      }
    }

    // Live AI attribution pulsing cyan vs Human YOU badge
    const aiAttr = this.overlay.aiAttributions[el.id];
    if (aiAttr) {
      const pulse = this.prefs.reducedMotion ? 0.28 : 0.22 + 0.16 * Math.sin(performance.now() * 0.005);
      return {
        borderColor: THEME.cyan,
        glowColor: `rgba(56, 189, 248, ${pulse.toFixed(2)})`,
        badgeText: this.prefs.showAttributionBadges ? 'AI AGENT · MCP' : undefined,
        badgeColor: this.prefs.showAttributionBadges ? THEME.cyan : undefined,
      };
    }

    if (isSelected && !isContainer) {
      const showYou = this.prefs.showAttributionBadges && this.overlay.selectedNodeIds.length === 1;
      return {
        borderColor: THEME.cobalt,
        glowColor: THEME.cobaltGlow,
        badgeText: showYou ? 'YOU' : undefined,
        badgeColor: showYou ? THEME.cobalt : undefined,
        archimateColorStyle,
        isContainerParent,
        dropHighlight,
      };
    }

    return {
      archimateColorStyle,
      isContainerParent,
      dropHighlight,
      opacity: outsideViewpoint ? 0.36 : 1,
    };
  }

  private nodeDepth(nodeId: string): number {
    if (!this.diagram) return 0;
    let d = 0;
    let curId: string | null = nodeId;
    let guard = 0;
    while (curId && guard < 16) {
      guard += 1;
      const n = this.diagram.nodes.find((x) => x.id === curId);
      if (!n?.parent_node_id) break;
      d += 1;
      curId = n.parent_node_id;
    }
    return d;
  }

  private isArchiNestableContainer(el: Element | undefined): boolean {
    if (!el) return false;
    if (el.kind.type === 'sketch_group') return true;
    if (el.kind.type === 'archimate') {
      return Boolean(ARCHI_CONCEPT_MAP[el.kind.data.concept]?.containerLike);
    }
    return false;
  }

  private collectDescendants(rootIds: string[]): string[] {
    if (!this.diagram) return [];
    const seen = new Set(rootIds);
    const out: string[] = [];
    let added = true;
    while (added) {
      added = false;
      for (const n of this.diagram.nodes) {
        if (n.parent_node_id && seen.has(n.parent_node_id) && !seen.has(n.id)) {
          seen.add(n.id);
          out.push(n.id);
          added = true;
        }
      }
    }
    return out;
  }

  private findContainerTargetAt(world: Point, excludeIds: Set<string>): DiagramNode | null {
    if (!this.diagram || !this.project) return null;
    const candidates = [...this.diagram.nodes]
      .filter((n) => {
        if (excludeIds.has(n.id)) return false;
        const el = this.project?.elements[n.element_id];
        if (!this.isArchiNestableContainer(el)) return false;
        return world.x >= n.x && world.x <= n.x + n.width && world.y >= n.y && world.y <= n.y + n.height;
      })
      .sort((a, b) => this.nodeDepth(b.id) - this.nodeDepth(a.id) || b.z_index - a.z_index);
    return candidates[0] ?? null;
  }

  private screenToWorld(clientX: number, clientY: number): Point {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.camera.pan_x) / this.camera.zoom,
      y: (clientY - rect.top - this.camera.pan_y) / this.camera.zoom,
    };
  }

  private isContainerElement(el: Element | undefined): boolean {
    if (!el) return false;
    return (
      el.kind.type === 'pool' ||
      el.kind.type === 'swimlane' ||
      el.kind.type === 'system_boundary' ||
      el.kind.type === 'package_node' ||
      el.kind.type === 'deployment_node' ||
      el.kind.type === 'combined_fragment' ||
      el.kind.type === 'sketch_group' ||
      (el.kind.type === 'archimate' && Boolean(ARCHI_CONCEPT_MAP[el.kind.data.concept]?.containerLike))
    );
  }

  private isChromeOnlyContainer(node: DiagramNode, el: Element | undefined): boolean {
    if (!el) return false;
    if (
      el.kind.type === 'pool' ||
      el.kind.type === 'swimlane' ||
      el.kind.type === 'system_boundary' ||
      el.kind.type === 'package_node' ||
      el.kind.type === 'deployment_node' ||
      el.kind.type === 'combined_fragment' ||
      el.kind.type === 'sketch_group'
    ) {
      return true;
    }
    if (el.kind.type === 'archimate' && ARCHI_CONCEPT_MAP[el.kind.data.concept]?.containerLike) {
      const hasChildren = Boolean(this.diagram?.nodes.some((n) => n.parent_node_id === node.id));
      return hasChildren || el.kind.data.concept === 'grouping';
    }
    return false;
  }

  private hitTestContainerChrome(world: Point, node: DiagramNode, el: Element): boolean {
    if (
      world.x < node.x ||
      world.x > node.x + node.width ||
      world.y < node.y ||
      world.y > node.y + node.height
    ) {
      return false;
    }
    const edgeTol = 10 / Math.max(0.2, this.camera.zoom);
    const nearBorder =
      world.x - node.x <= edgeTol ||
      node.x + node.width - world.x <= edgeTol ||
      world.y - node.y <= edgeTol ||
      node.y + node.height - world.y <= edgeTol;
    const isRowHeader = el.kind.type === 'pool' || el.kind.type === 'swimlane';
    const inHeader = isRowHeader ? world.x - node.x <= 36 : world.y - node.y <= 32;
    return nearBorder || inHeader;
  }

  private hitTestNode(world: Point, containersByChromeOnly = false): DiagramNode | null {
    if (!this.diagram || !this.project) return null;
    const rev = [...this.diagram.nodes].sort(
      (a, b) => this.nodeDepth(b.id) - this.nodeDepth(a.id) || b.z_index - a.z_index,
    );
    for (const n of rev) {
      const el = this.project.elements[n.element_id];
      const isChromeCont = this.isChromeOnlyContainer(n, el);
      if (!isChromeCont && world.x >= n.x && world.x <= n.x + n.width && world.y >= n.y && world.y <= n.y + n.height) {
        return n;
      }
    }
    for (const n of rev) {
      const el = this.project.elements[n.element_id];
      if (containersByChromeOnly) {
        if (el && this.isChromeOnlyContainer(n, el) && this.hitTestContainerChrome(world, n, el)) {
          return n;
        }
      } else if (world.x >= n.x && world.x <= n.x + n.width && world.y >= n.y && world.y <= n.y + n.height) {
        return n;
      }
    }
    return null;
  }

  private blurFocusedInput(): void {
    const active = document.activeElement;
    if (
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      active instanceof HTMLSelectElement
    ) {
      active.blur();
    }
  }

  private computeMarqueeSelectedIds(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    baseSelectedIds: string[],
    additive: boolean,
  ): string[] {
    if (!this.diagram || !this.project) return baseSelectedIds;
    const hits: string[] = [];
    for (const n of this.diagram.nodes) {
      const el = this.project.elements[n.element_id];
      const isCont = this.isContainerElement(el);
      const match = isCont
        ? n.x >= x1 && n.y >= y1 && n.x + n.width <= x2 && n.y + n.height <= y2
        : n.x + n.width >= x1 && n.x <= x2 && n.y + n.height >= y1 && n.y <= y2;
      if (match) hits.push(n.id);
    }
    return additive ? Array.from(new Set([...baseSelectedIds, ...hits])) : hits;
  }

  private minSizeForElement(el: Element | undefined): { minW: number; minH: number; keepAspect: boolean } {
    switch (el?.kind.type) {
      case 'activity_initial':
      case 'state_initial':
      case 'activity_final':
      case 'state_final':
        return { minW: 20, minH: 20, keepAspect: true };
      case 'activity_decision':
      case 'choice_pseudo':
        return { minW: 34, minH: 34, keepAspect: true };
      case 'activity_fork':
        return { minW: 10, minH: 10, keepAspect: false };
      case 'archimate':
        if (el.kind.data.concept === 'and_junction' || el.kind.data.concept === 'or_junction') {
          return { minW: 16, minH: 16, keepAspect: true };
        }
        return { minW: 60, minH: 44, keepAspect: false };
      case 'bpmn_event':
        return { minW: 28, minH: 28, keepAspect: true };
      case 'bpmn_gateway':
        return { minW: 36, minH: 36, keepAspect: true };
      case 'bpmn_task':
        return { minW: 100, minH: 52, keepAspect: false };
      case 'class':
      case 'abstract_class':
      case 'interface':
      case 'enum':
        return { minW: 140, minH: 70, keepAspect: false };
      case 'pool':
        return { minW: 280, minH: 160, keepAspect: false };
      case 'swimlane':
        return { minW: 240, minH: 100, keepAspect: false };
      case 'note':
        return { minW: 110, minH: 64, keepAspect: false };
      case 'ep_goal':
        return { minW: 130, minH: 72, keepAspect: false };
      default:
        return { minW: 60, minH: 44, keepAspect: false };
    }
  }

  private hitTestResizeHandle(world: Point): { node: DiagramNode; handle: ResizeHandle } | null {
    if (!this.diagram || this.overlay.selectedNodeIds.length !== 1) return null;
    const node = this.diagram.nodes.find((n) => n.id === this.overlay.selectedNodeIds[0]);
    if (!node) return null;
    const rad = 8.5 / this.camera.zoom;
    const handles = nodeResizeHandles(node);
    for (const [handle, pt] of Object.entries(handles) as Array<[ResizeHandle, Point]>) {
      if (Math.hypot(world.x - pt.x, world.y - pt.y) <= rad) {
        return { node, handle };
      }
    }
    return null;
  }

  private hitTestConnectPort(
    world: Point,
  ): { node: DiagramNode; side: 'top' | 'right' | 'bottom' | 'left'; anchorPt: Point } | null {
    if (!this.diagram || !this.project || this.overlay.selectedNodeIds.length !== 1) return null;
    const node = this.diagram.nodes.find((n) => n.id === this.overlay.selectedNodeIds[0]);
    if (!node) return null;
    const el = this.project.elements[node.element_id];
    const isContainer =
      el &&
      (el.kind.type === 'pool' ||
        el.kind.type === 'swimlane' ||
        el.kind.type === 'system_boundary' ||
        el.kind.type === 'package_node' ||
        el.kind.type === 'combined_fragment');
    if (isContainer) return null;
    const ports = nodeConnectPorts(node, 16 / this.camera.zoom);
    const anchors = nodeAnchorPoints(node);
    const rad = 9.5 / this.camera.zoom;
    for (const [side, pt] of Object.entries(ports) as Array<
      ['top' | 'right' | 'bottom' | 'left', Point]
    >) {
      if (Math.hypot(world.x - pt.x, world.y - pt.y) <= rad) {
        return { node, side, anchorPt: anchors[side] };
      }
    }
    return null;
  }

  private hitTestSelectedEdgeWaypoint(
    world: Point,
  ): { edge: Diagram['edges'][number]; index: number } | null {
    if (!this.diagram || !this.overlay.selectedEdgeId) return null;
    const edge = this.diagram.edges.find((e) => e.id === this.overlay.selectedEdgeId);
    if (!edge) return null;
    const rad = 8.5 / this.camera.zoom;
    for (let i = 0; i < edge.waypoints.length; i++) {
      const wp = edge.waypoints[i]!;
      if (Math.hypot(world.x - wp.x, world.y - wp.y) <= rad) {
        return { edge, index: i };
      }
    }
    return null;
  }

  private hitTestSelectedEdgeMidpoint(world: Point): {
    edge: Diagram['edges'][number];
    isOrthogonal: boolean;
    segmentIndex: number;
    pts: Point[];
    mid: Point;
  } | null {
    if (!this.diagram || !this.project || !this.overlay.selectedEdgeId) return null;
    const edge = this.diagram.edges.find((e) => e.id === this.overlay.selectedEdgeId);
    const rel = edge ? this.project.relations[edge.relation_id] : undefined;
    if (!edge || !rel) return null;
    const isSeq =
      rel.kind === 'sync_message' ||
      rel.kind === 'async_message' ||
      rel.kind === 'return_message' ||
      rel.kind === 'create_message' ||
      rel.kind === 'destroy_message';
    if (isSeq) return null;
    const src = this.diagram.nodes.find((n) => n.element_id === rel.source_id);
    const dst = this.diagram.nodes.find((n) => n.element_id === rel.target_id);
    if (!src || !dst) return null;
    const parallelOffsets = computeParallelEdgeOffsets(this.diagram, this.project.relations);
    const pts = computeEdgePolyline(src, dst, edge, false, parallelOffsets.get(edge.id) ?? 0);
    const rad = 8.5 / this.camera.zoom;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      if (Math.hypot(b.x - a.x, b.y - a.y) < 26 / this.camera.zoom) continue;
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      if (Math.hypot(world.x - mx, world.y - my) <= rad) {
        return {
          edge,
          isOrthogonal: edge.routing === 'orthogonal',
          segmentIndex: i,
          pts,
          mid: { x: mx, y: my },
        };
      }
    }
    return null;
  }

  private cursorForResizeHandle(h: ResizeHandle): string {
    switch (h) {
      case 'nw':
      case 'se':
        return 'nwse-resize';
      case 'ne':
      case 'sw':
        return 'nesw-resize';
      case 'n':
      case 's':
        return 'ns-resize';
      case 'e':
      case 'w':
        return 'ew-resize';
    }
  }

  private hitTestEdge(world: Point): { edgeId: string; relationId: string; isSeq: boolean } | null {
    if (!this.diagram || !this.project) return null;
    const nodeByEl = new Map<string, DiagramNode>();
    for (const n of this.diagram.nodes) nodeByEl.set(n.element_id, n);
    const parallelOffsets = computeParallelEdgeOffsets(this.diagram, this.project.relations);

    for (const edge of this.diagram.edges) {
      const rel = this.project.relations[edge.relation_id];
      if (!rel) continue;
      const src = nodeByEl.get(rel.source_id);
      const dst = nodeByEl.get(rel.target_id);
      if (!src || !dst) continue;
      const isSeq =
        rel.kind === 'sync_message' ||
        rel.kind === 'async_message' ||
        rel.kind === 'return_message';
      const pts = computeEdgePolyline(src, dst, edge, isSeq, parallelOffsets.get(edge.id) ?? 0);
      if (distanceToPolyline(world, pts) <= 8 / this.camera.zoom) {
        return { edgeId: edge.id, relationId: rel.id, isSeq };
      }
    }
    return null;
  }

  private cursorForTool(): string {
    if (this.activeTool === 'pan' || this.spacePanning) return 'grab';
    if (this.activeTool === 'select') return 'default';
    return 'crosshair';
  }

  private onMouseDown = (e: MouseEvent): void => {
    const world = this.screenToWorld(e.clientX, e.clientY);
    if (e.button === 1 || this.activeTool === 'pan' || this.spacePanning) {
      e.preventDefault();
      this.interaction = {
        mode: 'pan',
        startScreen: { x: e.clientX, y: e.clientY },
        initialPan: { x: this.camera.pan_x, y: this.camera.pan_y },
      };
      this.canvas.style.cursor = 'grabbing';
      return;
    }

    if (e.button !== 0 || !this.diagram || !this.project) return;
    this.blurFocusedInput();

    // Creation tools
    if (this.activeTool !== 'select' && this.activeTool !== 'connect' && this.activeTool !== 'magic_connect') {
      const targetNode = this.hitTestNode(world);
      this.callbacks.onCreateNodeAt(
        this.activeTool,
        this.snap(world.x),
        this.snap(world.y),
        targetNode?.id ?? null,
      );
      return;
    }

    // 1. Selected node resize handle
    const resizeHit = this.hitTestResizeHandle(world);
    if (resizeHit) {
      const el = this.project.elements[resizeHit.node.element_id];
      const { minW, minH, keepAspect } = this.minSizeForElement(el);
      this.interaction = {
        mode: 'resize_node',
        nodeId: resizeHit.node.id,
        handle: resizeHit.handle,
        startWorld: world,
        initial: {
          x: resizeHit.node.x,
          y: resizeHit.node.y,
          width: resizeHit.node.width,
          height: resizeHit.node.height,
        },
        keepAspect,
        minW,
        minH,
        didResize: false,
      };
      return;
    }

    // 2. Offset magnetic connect port on selected node
    const portHit = this.hitTestConnectPort(world);
    if (portHit) {
      this.interaction = {
        mode: 'connect',
        sourceNodeId: portHit.node.id,
        sourceElementId: portHit.node.element_id,
        from: portHit.anchorPt,
        to: world,
      };
      return;
    }

    // 3. Selected edge existing waypoint drag
    const wpHit = this.hitTestSelectedEdgeWaypoint(world);
    if (wpHit) {
      this.interaction = {
        mode: 'drag_waypoint',
        edgeId: wpHit.edge.id,
        index: wpHit.index,
        isOrthogonal: wpHit.edge.routing === 'orthogonal',
        initialWaypoints: wpHit.edge.waypoints.map((p) => ({ x: p.x, y: p.y })),
        didMove: false,
        snapGuideX: null,
        snapGuideY: null,
      };
      return;
    }

    // 4. Selected edge segment midpoint -> insert waypoint and bend
    const midHit = this.hitTestSelectedEdgeMidpoint(world);
    if (midHit) {
      const initialWaypoints = midHit.edge.waypoints.map((p) => ({ x: p.x, y: p.y }));
      if (midHit.edge.waypoints.length === 0) {
        const interior = midHit.pts.slice(1, -1).map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
        midHit.edge.waypoints = [
          ...interior.slice(0, midHit.segmentIndex),
          { x: Math.round(midHit.mid.x), y: Math.round(midHit.mid.y) },
          ...interior.slice(midHit.segmentIndex),
        ];
      } else {
        midHit.edge.waypoints = [
          ...initialWaypoints.slice(0, midHit.segmentIndex),
          { x: Math.round(midHit.mid.x), y: Math.round(midHit.mid.y) },
          ...initialWaypoints.slice(midHit.segmentIndex),
        ];
      }
      this.interaction = {
        mode: 'drag_waypoint',
        edgeId: midHit.edge.id,
        index: midHit.segmentIndex,
        isOrthogonal: midHit.isOrthogonal,
        initialWaypoints,
        didMove: true,
        snapGuideX: null,
        snapGuideY: null,
      };
      this.requestDraw();
      return;
    }

    // Connect / Magic Connect tool
    if (this.activeTool === 'connect' || this.activeTool === 'magic_connect') {
      const hit = this.hitTestNode(world);
      if (hit) {
        const pt = { x: hit.x + hit.width * 0.5, y: hit.y + hit.height * 0.5 };
        this.interaction = {
          mode: 'connect',
          sourceNodeId: hit.id,
          sourceElementId: hit.element_id,
          from: pt,
          to: world,
        };
      }
      return;
    }

    // Edge hit test (including Sequence message drag reorder)
    const edgeHit = this.hitTestEdge(world);
    if (edgeHit) {
      this.callbacks.onSelect([], edgeHit.edgeId);
      if (edgeHit.isSeq && this.diagram.kind === 'sequence') {
        this.interaction = {
          mode: 'reorder_seq',
          relationId: edgeHit.relationId,
          currentY: world.y,
        };
      }
      return;
    }

    // Node hit test (containers only match header/border so empty interiors allow marquee)
    const hitNode = this.hitTestNode(world, true);
    if (hitNode) {
      e.preventDefault();
      const mod = e.shiftKey || e.ctrlKey || e.metaKey;
      let nextSelected = this.overlay.selectedNodeIds;
      const collapseToNodeId =
        !mod && nextSelected.includes(hitNode.id) && nextSelected.length > 1 ? hitNode.id : null;
      if (mod) {
        nextSelected = nextSelected.includes(hitNode.id)
          ? nextSelected.filter((id) => id !== hitNode.id)
          : [...nextSelected, hitNode.id];
      } else if (!nextSelected.includes(hitNode.id)) {
        nextSelected = [hitNode.id];
      }
      this.overlay = { ...this.overlay, selectedNodeIds: nextSelected, selectedEdgeId: null };
      this.callbacks.onSelect(nextSelected, null);

      const initialPositions = new Map<string, { x: number; y: number }>();
      for (const nid of nextSelected) {
        const n = this.diagram.nodes.find((x) => x.id === nid);
        if (n) initialPositions.set(n.id, { x: n.x, y: n.y });
      }
      // Also drag nested children inside selected containers
      for (const descId of this.collectDescendants(nextSelected)) {
        const dn = this.diagram.nodes.find((x) => x.id === descId);
        if (dn) initialPositions.set(dn.id, { x: dn.x, y: dn.y });
      }
      // Also drag attached BPMN boundary events along with their parent task
      for (const n of this.diagram.nodes) {
        const el = this.project.elements[n.element_id];
        if (
          el?.kind.type === 'bpmn_event' &&
          el.kind.data.event_kind === 'boundary' &&
          el.kind.data.attached_to_id
        ) {
          const attachedTaskNode = this.diagram.nodes.find(
            (tn) => tn.element_id === (el.kind.type === 'bpmn_event' ? el.kind.data.attached_to_id : ''),
          );
          if (attachedTaskNode && nextSelected.includes(attachedTaskNode.id)) {
            initialPositions.set(n.id, { x: n.x, y: n.y });
          }
        }
      }

      this.interaction = {
        mode: 'move_nodes',
        startWorld: world,
        initialPositions,
        didMove: false,
        collapseToNodeId,
      };
      this.requestDraw();
      return;
    }

    // Empty canvas (or empty container interior) -> marquee select
    e.preventDefault();
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    const baseSelectedIds = additive ? [...this.overlay.selectedNodeIds] : [];
    if (!additive && (this.overlay.selectedNodeIds.length > 0 || this.overlay.selectedEdgeId !== null)) {
      this.overlay = { ...this.overlay, selectedNodeIds: [], selectedEdgeId: null };
      this.callbacks.onSelect([], null);
    }
    this.interaction = {
      mode: 'marquee',
      startWorld: world,
      currentWorld: world,
      baseSelectedIds,
      additive,
      lastPreviewIds: [...baseSelectedIds],
    };
    this.requestDraw();
  };

  private onMouseMove = (e: MouseEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (this.overlay.zenMode && this.overlay.laserEnabled) {
      this.laserTrail.push({ x: sx, y: sy, t: performance.now() });
    }

    const world = this.screenToWorld(e.clientX, e.clientY);

    if (!this.interaction) {
      const hovered = this.hitTestNode(world, this.activeTool === 'select');
      const hid = hovered?.id ?? null;
      if (hid !== this.overlay.hoveredNodeId) {
        this.callbacks.onHoverNode?.(hid);
      }

      let nextCursor = this.cursorForTool();
      let nextHandle: ResizeHandle | null = null;
      let nextPort: { nodeId: string; side: 'top' | 'right' | 'bottom' | 'left' } | null = null;

      if (this.activeTool === 'select' && !this.spacePanning) {
        const rh = this.hitTestResizeHandle(world);
        if (rh) {
          nextHandle = rh.handle;
          nextCursor = this.cursorForResizeHandle(rh.handle);
        } else {
          const ph = this.hitTestConnectPort(world);
          if (ph) {
            nextPort = { nodeId: ph.node.id, side: ph.side };
            nextCursor = 'crosshair';
          } else if (this.hitTestSelectedEdgeWaypoint(world) || this.hitTestSelectedEdgeMidpoint(world)) {
            nextCursor = 'grab';
          } else if (this.hitTestEdge(world)) {
            nextCursor = 'pointer';
          } else if (hovered) {
            nextCursor = 'move';
          }
        }
      }

      if (this.canvas.style.cursor !== nextCursor) {
        this.canvas.style.cursor = nextCursor;
      }
      const portChanged =
        (nextPort?.nodeId ?? null) !== (this.hoveredConnectPort?.nodeId ?? null) ||
        (nextPort?.side ?? null) !== (this.hoveredConnectPort?.side ?? null);
      if (nextHandle !== this.hoveredHandle || portChanged) {
        this.hoveredHandle = nextHandle;
        this.hoveredConnectPort = nextPort;
        this.requestDraw();
      }
      return;
    }

    if (this.interaction.mode === 'pan') {
      this.camera = {
        ...this.camera,
        pan_x: this.interaction.initialPan.x + (e.clientX - this.interaction.startScreen.x),
        pan_y: this.interaction.initialPan.y + (e.clientY - this.interaction.startScreen.y),
      };
      this.requestDraw();
      return;
    }

    if (this.interaction.mode === 'resize_node' && this.diagram) {
      const interaction = this.interaction;
      const n = this.diagram.nodes.find((x) => x.id === interaction.nodeId);
      if (n) {
        const { handle, startWorld, initial, keepAspect, minW, minH } = this.interaction;
        const dx = world.x - startWorld.x;
        const dy = world.y - startWorld.y;
        if (Math.hypot(dx, dy) > 2) this.interaction.didResize = true;

        let nx = initial.x;
        let ny = initial.y;
        let nw = initial.width;
        let nh = initial.height;

        const hasE = handle.includes('e');
        const hasW = handle.includes('w');
        const hasS = handle.includes('s');
        const hasN = handle.includes('n');

        if (hasE) {
          nw = Math.max(minW, this.snap(initial.width + dx));
        } else if (hasW) {
          const right = initial.x + initial.width;
          const snappedX = Math.min(right - minW, this.snap(initial.x + dx));
          nx = snappedX;
          nw = right - snappedX;
        }
        if (hasS) {
          nh = Math.max(minH, this.snap(initial.height + dy));
        } else if (hasN) {
          const bottom = initial.y + initial.height;
          const snappedY = Math.min(bottom - minH, this.snap(initial.y + dy));
          ny = snappedY;
          nh = bottom - snappedY;
        }

        if (keepAspect) {
          const side = Math.max(minW, minH, nw, nh);
          if (hasW) nx = initial.x + initial.width - side;
          if (hasN) ny = initial.y + initial.height - side;
          nw = side;
          nh = side;
        }

        n.x = nx;
        n.y = ny;
        n.width = nw;
        n.height = nh;
        this.requestDraw();
      }
      return;
    }

    if (this.interaction.mode === 'drag_waypoint' && this.diagram && this.project) {
      const interaction = this.interaction;
      const edge = this.diagram.edges.find((ed) => ed.id === interaction.edgeId);
      if (edge && edge.waypoints[this.interaction.index]) {
        this.interaction.didMove = true;
        let wx = this.snap(world.x);
        let wy = this.snap(world.y);
        let guideX: number | null = null;
        let guideY: number | null = null;

        if (this.interaction.isOrthogonal && !e.altKey) {
          const rel = this.project.relations[edge.relation_id];
          const src = rel ? this.diagram.nodes.find((n) => n.element_id === rel.source_id) : undefined;
          const dst = rel ? this.diagram.nodes.find((n) => n.element_id === rel.target_id) : undefined;
          if (src && dst) {
            const pts = computeEdgePolyline(src, dst, edge, false);
            const prevPt = pts[this.interaction.index];
            const nextPt = pts[this.interaction.index + 2];
            const tol = 8 / this.camera.zoom;
            if (prevPt && Math.abs(wx - prevPt.x) <= tol) {
              wx = Math.round(prevPt.x);
              guideX = wx;
            } else if (nextPt && Math.abs(wx - nextPt.x) <= tol) {
              wx = Math.round(nextPt.x);
              guideX = wx;
            }
            if (prevPt && Math.abs(wy - prevPt.y) <= tol) {
              wy = Math.round(prevPt.y);
              guideY = wy;
            } else if (nextPt && Math.abs(wy - nextPt.y) <= tol) {
              wy = Math.round(nextPt.y);
              guideY = wy;
            }
          }
        }

        edge.waypoints[this.interaction.index] = { x: wx, y: wy };
        this.interaction.snapGuideX = guideX;
        this.interaction.snapGuideY = guideY;
        this.requestDraw();
      }
      return;
    }

    if (this.interaction.mode === 'move_nodes' && this.diagram) {
      const dx = world.x - this.interaction.startWorld.x;
      const dy = world.y - this.interaction.startWorld.y;
      if (Math.hypot(dx, dy) > 2) this.interaction.didMove = true;
      for (const [nid, init] of this.interaction.initialPositions) {
        const n = this.diagram.nodes.find((x) => x.id === nid);
        if (n) {
          n.x = this.snap(init.x + dx);
          n.y = this.snap(init.y + dy);
        }
      }
      if (
        (this.diagram.kind === 'archimate_view' || this.diagram.kind === 'archimate_sketch') &&
        this.overlay.selectedNodeIds.length === 1 &&
        this.interaction.didMove
      ) {
        const movedId = this.overlay.selectedNodeIds[0]!;
        const movedNode = this.diagram.nodes.find((x) => x.id === movedId);
        if (movedNode) {
          const exclude = new Set<string>(this.interaction.initialPositions.keys());
          const target = this.findContainerTargetAt(
            { x: movedNode.x + movedNode.width * 0.5, y: movedNode.y + movedNode.height * 0.5 },
            exclude,
          );
          this.dropHighlightNodeId = target?.id ?? null;
        }
      } else {
        this.dropHighlightNodeId = null;
      }
      this.requestDraw();
      return;
    }

    if (this.interaction.mode === 'marquee') {
      const marquee = this.interaction;
      marquee.currentWorld = world;
      const x1 = Math.min(marquee.startWorld.x, world.x);
      const y1 = Math.min(marquee.startWorld.y, world.y);
      const x2 = Math.max(marquee.startWorld.x, world.x);
      const y2 = Math.max(marquee.startWorld.y, world.y);
      const threshold = 4 / Math.max(0.2, this.camera.zoom);
      if (Math.max(x2 - x1, y2 - y1) > threshold) {
        const nextIds = this.computeMarqueeSelectedIds(
          x1,
          y1,
          x2,
          y2,
          marquee.baseSelectedIds,
          marquee.additive,
        );
        const changed =
          nextIds.length !== marquee.lastPreviewIds.length ||
          nextIds.some((id, idx) => id !== marquee.lastPreviewIds[idx]);
        if (changed) {
          marquee.lastPreviewIds = nextIds;
          this.overlay = { ...this.overlay, selectedNodeIds: nextIds, selectedEdgeId: null };
          this.callbacks.onSelect(nextIds, null);
        }
      }
      this.requestDraw();
      return;
    }

    if (this.interaction.mode === 'connect') {
      this.interaction.to = world;
      this.requestDraw();
      return;
    }

    if (this.interaction.mode === 'reorder_seq') {
      this.interaction.currentY = world.y;
      this.requestDraw();
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    const inter = this.interaction;
    this.interaction = null;
    this.canvas.style.cursor = this.cursorForTool();
    if (!inter || !this.diagram) return;

    if (inter.mode === 'pan') {
      this.callbacks.onCameraChange(this.camera);
      return;
    }

    if (inter.mode === 'resize_node') {
      if (inter.didResize) {
        const n = this.diagram.nodes.find((x) => x.id === inter.nodeId);
        if (n) {
          this.callbacks.onMoveNodes([
            { nodeId: n.id, x: n.x, y: n.y, width: n.width, height: n.height },
          ]);
        }
      }
      return;
    }

    if (inter.mode === 'drag_waypoint') {
      const edge = this.diagram.edges.find((ed) => ed.id === inter.edgeId);
      if (edge && inter.didMove) {
        this.callbacks.onUpdateEdgeWaypoints?.(
          edge.id,
          edge.waypoints.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
        );
      }
      this.requestDraw();
      return;
    }

    if (inter.mode === 'move_nodes') {
      this.dropHighlightNodeId = null;
      if (inter.didMove) {
        const updates: Array<{ nodeId: string; x: number; y: number }> = [];
        for (const nid of inter.initialPositions.keys()) {
          const n = this.diagram.nodes.find((x) => x.id === nid);
          if (n) updates.push({ nodeId: n.id, x: n.x, y: n.y });
        }
        if (updates.length > 0) this.callbacks.onMoveNodes(updates);
        if (
          (this.diagram.kind === 'archimate_view' || this.diagram.kind === 'archimate_sketch') &&
          this.overlay.selectedNodeIds.length === 1 &&
          this.callbacks.onArchimateNestDrop
        ) {
          const movedId = this.overlay.selectedNodeIds[0]!;
          const movedNode = this.diagram.nodes.find((x) => x.id === movedId);
          if (movedNode) {
            const exclude = new Set<string>(inter.initialPositions.keys());
            const container = this.findContainerTargetAt(
              { x: movedNode.x + movedNode.width * 0.5, y: movedNode.y + movedNode.height * 0.5 },
              exclude,
            );
            const nextParent = container?.id ?? null;
            if (nextParent !== (movedNode.parent_node_id ?? null)) {
              this.callbacks.onArchimateNestDrop(movedId, nextParent, e.clientX, e.clientY);
            }
          }
        }
      } else if (inter.collapseToNodeId) {
        this.callbacks.onSelect([inter.collapseToNodeId], null);
      }
      this.requestDraw();
      return;
    }

    if (inter.mode === 'marquee') {
      const x1 = Math.min(inter.startWorld.x, inter.currentWorld.x);
      const y1 = Math.min(inter.startWorld.y, inter.currentWorld.y);
      const x2 = Math.max(inter.startWorld.x, inter.currentWorld.x);
      const y2 = Math.max(inter.startWorld.y, inter.currentWorld.y);
      const threshold = 4 / Math.max(0.2, this.camera.zoom);
      if (Math.max(x2 - x1, y2 - y1) > threshold) {
        const finalIds = this.computeMarqueeSelectedIds(
          x1,
          y1,
          x2,
          y2,
          inter.baseSelectedIds,
          inter.additive,
        );
        this.overlay = { ...this.overlay, selectedNodeIds: finalIds, selectedEdgeId: null };
        this.callbacks.onSelect(finalIds, null);
      }
      this.requestDraw();
      return;
    }

    if (inter.mode === 'connect') {
      const world = this.screenToWorld(e.clientX, e.clientY);
      const target = this.hitTestNode(world);
      if (target && target.element_id !== inter.sourceElementId) {
        if (this.activeTool === 'magic_connect' && this.callbacks.onMagicConnect) {
          this.callbacks.onMagicConnect(
            inter.sourceNodeId,
            inter.sourceElementId,
            target.id,
            target.element_id,
            e.clientX,
            e.clientY,
          );
        } else {
          this.callbacks.onConnectElements(inter.sourceElementId, target.element_id, this.connectRelationKind);
        }
      }
      this.requestDraw();
      return;
    }

    if (inter.mode === 'reorder_seq') {
      const slot = Math.max(1, Math.round((inter.currentY - 164) / 56) + 1);
      this.callbacks.onReorderSequenceMessage(inter.relationId, slot);
    }
  };

  private onDoubleClick = (e: MouseEvent): void => {
    const world = this.screenToWorld(e.clientX, e.clientY);
    const resizeHit = this.hitTestResizeHandle(world);
    if (resizeHit) {
      this.autoSizeNode(resizeHit.node.id);
      return;
    }
    const wpHit = this.hitTestSelectedEdgeWaypoint(world);
    if (wpHit) {
      const next = wpHit.edge.waypoints.filter((_, i) => i !== wpHit.index).map((p) => ({ x: p.x, y: p.y }));
      wpHit.edge.waypoints = next;
      this.callbacks.onUpdateEdgeWaypoints?.(wpHit.edge.id, next);
      this.requestDraw();
      return;
    }
    const hit = this.hitTestNode(world);
    if (hit) {
      this.callbacks.onDoubleClickNode(hit.id, e.clientX, e.clientY);
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const s = this.prefs.zoomSensitivity;
      const factor = e.deltaY < 0 ? 1 + s : 1 / (1 + s);
      const nextZoom = Math.max(0.2, Math.min(3.0, this.camera.zoom * factor));
      const scale = nextZoom / this.camera.zoom;
      this.camera = {
        zoom: nextZoom,
        pan_x: sx - (sx - this.camera.pan_x) * scale,
        pan_y: sy - (sy - this.camera.pan_y) * scale,
      };
      this.callbacks.onCameraChange(this.camera);
      this.requestDraw();
    }
  };

  private onDragOver = (e: DragEvent): void => {
    if (e.dataTransfer?.types.includes('application/x-nodus-element')) {
      e.preventDefault();
    }
  };

  private onDrop = (e: DragEvent): void => {
    const elementId = e.dataTransfer?.getData('application/x-nodus-element');
    if (elementId) {
      e.preventDefault();
      const world = this.screenToWorld(e.clientX, e.clientY);
      const targetContainer = this.findContainerTargetAt(world, new Set());
      this.callbacks.onDropModelElement(
        elementId,
        Math.round(world.x),
        Math.round(world.y),
        targetContainer?.id ?? null,
      );
    }
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
    if (!this.callbacks.onContextMenu) return;
    const world = this.screenToWorld(e.clientX, e.clientY);
    const edgeHit = this.hitTestEdge(world);
    const nodeHit = edgeHit ? null : this.hitTestNode(world);
    this.callbacks.onContextMenu({
      clientX: e.clientX,
      clientY: e.clientY,
      worldX: Math.round(world.x),
      worldY: Math.round(world.y),
      nodeId: nodeHit?.id ?? null,
      edgeId: edgeHit?.edgeId ?? null,
    });
  };

  private attachEvents(): void {
    this.canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    this.canvas.addEventListener('dblclick', this.onDoubleClick);
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('dragover', this.onDragOver);
    this.canvas.addEventListener('drop', this.onDrop);
  }

  private detachEvents(): void {
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('dblclick', this.onDoubleClick);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('dragover', this.onDragOver);
    this.canvas.removeEventListener('drop', this.onDrop);
  }
}
