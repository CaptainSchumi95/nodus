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
import {
  computeDiagramBounds,
  computeEdgePolyline,
  distanceToPolyline,
  nodeAnchorPoints,
} from './geometry';
import { drawEdge, drawNode, drawRoundedRect, type NodeVisualStyle } from './shapes';
import { THEME } from './theme';
import type { CanvasCallbacks, CanvasOverlayState, CanvasPreferences } from './types';

interface DragMoveState {
  mode: 'move_nodes';
  startWorld: Point;
  initialPositions: Map<string, { x: number; y: number }>;
  didMove: boolean;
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

type InteractionState =
  | DragMoveState
  | DragPanState
  | DragMarqueeState
  | DragConnectState
  | DragSequenceMsgState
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
    this.camera = { ...camera };
    this.requestDraw();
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
        ctx.save();
        ctx.fillStyle = THEME.cobaltGlow;
        ctx.globalAlpha = 0.45;
        ctx.fillRect(mx, my, mw, mh);
        ctx.restore();
        ctx.strokeStyle = THEME.cobalt;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(mx, my, mw, mh);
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

    const orderedNodes = [...diagram.nodes].sort((a, b) => {
      const rank = (n: DiagramNode): number => {
        const el = project.elements[n.element_id];
        if (!el) return 0;
        switch (el.kind.type) {
          case 'pool':
            return -20;
          case 'swimlane':
            return -15;
          case 'system_boundary':
          case 'package_node':
            return -10;
          case 'combined_fragment':
            return -5;
          case 'bpmn_event':
            return el.kind.data.event_kind === 'boundary' ? 10 : 0;
          default:
            return 0;
        }
      };
      return rank(a) - rank(b) || a.z_index - b.z_index;
    });

    const isContainer = (el: Element): boolean =>
      el.kind.type === 'pool' ||
      el.kind.type === 'swimlane' ||
      el.kind.type === 'system_boundary' ||
      el.kind.type === 'package_node' ||
      el.kind.type === 'combined_fragment';

    // 1. Background containers
    for (const node of orderedNodes) {
      const el = project.elements[node.element_id];
      if (el && isContainer(el)) {
        const style = withOverlays ? this.computeNodeStyle(node, el) : { lightMode: light };
        drawNode(ctx, node, el, style, withOverlays && this.overlay.selectedNodeIds.includes(node.id));
      }
    }

    // 2. Sequence lifelines + activation bars
    if (diagram.kind === 'sequence') {
      this.drawSequenceLifelines(ctx, project, diagram, nodeByEl, light);
    }

    // 3. Edges & Nodes (Sequence draws lifelines/nodes before message arrows; others draw edges beneath nodes)
    if (diagram.kind === 'sequence') {
      for (const node of orderedNodes) {
        const el = project.elements[node.element_id];
        if (el && !isContainer(el)) {
          const style = withOverlays ? this.computeNodeStyle(node, el) : { lightMode: light };
          drawNode(ctx, node, el, style, withOverlays && this.overlay.selectedNodeIds.includes(node.id));
        }
      }
      this.drawAllEdges(ctx, project, diagram, nodeByEl, light, withOverlays);
    } else {
      this.drawAllEdges(ctx, project, diagram, nodeByEl, light, withOverlays);
      for (const node of orderedNodes) {
        const el = project.elements[node.element_id];
        if (el && !isContainer(el)) {
          const style = withOverlays ? this.computeNodeStyle(node, el) : { lightMode: light };
          drawNode(ctx, node, el, style, withOverlays && this.overlay.selectedNodeIds.includes(node.id));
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

  private drawAllEdges(
    ctx: CanvasRenderingContext2D,
    project: Project,
    diagram: Diagram,
    nodeByEl: Map<string, DiagramNode>,
    light: boolean,
    withOverlays: boolean,
  ): void {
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
      );
    }
  }

  private computeNodeStyle(node: DiagramNode, el: Element): NodeVisualStyle {
    const isSelected = this.overlay.selectedNodeIds.includes(node.id);
    const isContainer =
      el.kind.type === 'pool' ||
      el.kind.type === 'swimlane' ||
      el.kind.type === 'system_boundary' ||
      el.kind.type === 'package_node';

    // Zen spotlight
    if (this.overlay.zenMode && this.overlay.zenFocusElementIds.length > 0) {
      if (this.overlay.zenFocusElementIds.includes(el.id)) {
        return { borderColor: THEME.cobalt, glowColor: THEME.cobaltGlow, opacity: 1 };
      }
      return { opacity: isContainer ? 0.45 : 0.24 };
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
      return {
        borderColor: THEME.cobalt,
        glowColor: THEME.cobaltGlow,
        badgeText: this.prefs.showAttributionBadges ? 'YOU' : undefined,
        badgeColor: this.prefs.showAttributionBadges ? THEME.cobalt : undefined,
      };
    }

    return {};
  }

  private screenToWorld(clientX: number, clientY: number): Point {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.camera.pan_x) / this.camera.zoom,
      y: (clientY - rect.top - this.camera.pan_y) / this.camera.zoom,
    };
  }

  private hitTestNode(world: Point): DiagramNode | null {
    if (!this.diagram || !this.project) return null;
    // Check non-containers first (topmost in reverse order), then containers
    const rev = [...this.diagram.nodes].reverse();
    for (const n of rev) {
      const el = this.project.elements[n.element_id];
      const isCont =
        el &&
        (el.kind.type === 'pool' ||
          el.kind.type === 'swimlane' ||
          el.kind.type === 'system_boundary' ||
          el.kind.type === 'package_node' ||
          el.kind.type === 'combined_fragment');
      if (!isCont && world.x >= n.x && world.x <= n.x + n.width && world.y >= n.y && world.y <= n.y + n.height) {
        return n;
      }
    }
    for (const n of rev) {
      if (world.x >= n.x && world.x <= n.x + n.width && world.y >= n.y && world.y <= n.y + n.height) {
        return n;
      }
    }
    return null;
  }

  private hitTestSelectedAnchor(world: Point): { node: DiagramNode; pt: Point } | null {
    if (!this.diagram) return null;
    for (const nid of this.overlay.selectedNodeIds) {
      const node = this.diagram.nodes.find((n) => n.id === nid);
      if (!node) continue;
      for (const pt of Object.values(nodeAnchorPoints(node))) {
        if (Math.hypot(world.x - pt.x, world.y - pt.y) <= 10 / this.camera.zoom) {
          return { node, pt };
        }
      }
    }
    return null;
  }

  private hitTestEdge(world: Point): { edgeId: string; relationId: string; isSeq: boolean } | null {
    if (!this.diagram || !this.project) return null;
    const nodeByEl = new Map<string, DiagramNode>();
    for (const n of this.diagram.nodes) nodeByEl.set(n.element_id, n);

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
      const pts = computeEdgePolyline(src, dst, edge, isSeq);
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
      this.interaction = {
        mode: 'pan',
        startScreen: { x: e.clientX, y: e.clientY },
        initialPan: { x: this.camera.pan_x, y: this.camera.pan_y },
      };
      this.canvas.style.cursor = 'grabbing';
      return;
    }

    if (e.button !== 0 || !this.diagram || !this.project) return;

    // Creation tools
    if (this.activeTool !== 'select' && this.activeTool !== 'connect') {
      const targetNode = this.hitTestNode(world);
      this.callbacks.onCreateNodeAt(
        this.activeTool,
        this.snap(world.x),
        this.snap(world.y),
        targetNode?.id ?? null,
      );
      return;
    }

    // Check magnetic anchor dot on selected node
    const anchor = this.hitTestSelectedAnchor(world);
    if (anchor) {
      this.interaction = {
        mode: 'connect',
        sourceNodeId: anchor.node.id,
        sourceElementId: anchor.node.element_id,
        from: anchor.pt,
        to: world,
      };
      return;
    }

    // Connect tool
    if (this.activeTool === 'connect') {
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

    // Node hit test
    const hitNode = this.hitTestNode(world);
    if (hitNode) {
      let nextSelected = this.overlay.selectedNodeIds;
      if (e.shiftKey) {
        nextSelected = nextSelected.includes(hitNode.id)
          ? nextSelected.filter((id) => id !== hitNode.id)
          : [...nextSelected, hitNode.id];
      } else if (!nextSelected.includes(hitNode.id)) {
        nextSelected = [hitNode.id];
      }
      this.callbacks.onSelect(nextSelected, null);

      const initialPositions = new Map<string, { x: number; y: number }>();
      for (const nid of nextSelected) {
        const n = this.diagram.nodes.find((x) => x.id === nid);
        if (n) initialPositions.set(n.id, { x: n.x, y: n.y });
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
      };
      return;
    }

    // Empty canvas -> marquee select
    this.callbacks.onSelect([], null);
    this.interaction = {
      mode: 'marquee',
      startWorld: world,
      currentWorld: world,
    };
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
      const hovered = this.hitTestNode(world);
      const hid = hovered?.id ?? null;
      if (hid !== this.overlay.hoveredNodeId) {
        this.callbacks.onHoverNode?.(hid);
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
      this.requestDraw();
      return;
    }

    if (this.interaction.mode === 'marquee') {
      this.interaction.currentWorld = world;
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

    if (inter.mode === 'move_nodes' && inter.didMove) {
      const updates: Array<{ nodeId: string; x: number; y: number }> = [];
      for (const nid of inter.initialPositions.keys()) {
        const n = this.diagram.nodes.find((x) => x.id === nid);
        if (n) updates.push({ nodeId: n.id, x: n.x, y: n.y });
      }
      if (updates.length > 0) this.callbacks.onMoveNodes(updates);
      return;
    }

    if (inter.mode === 'marquee') {
      const x1 = Math.min(inter.startWorld.x, inter.currentWorld.x);
      const y1 = Math.min(inter.startWorld.y, inter.currentWorld.y);
      const x2 = Math.max(inter.startWorld.x, inter.currentWorld.x);
      const y2 = Math.max(inter.startWorld.y, inter.currentWorld.y);
      if (x2 - x1 > 6 && y2 - y1 > 6) {
        const hits = this.diagram.nodes
          .filter((n) => n.x + n.width >= x1 && n.x <= x2 && n.y + n.height >= y1 && n.y <= y2)
          .map((n) => n.id);
        this.callbacks.onSelect(hits, null);
      }
      this.requestDraw();
      return;
    }

    if (inter.mode === 'connect') {
      const world = this.screenToWorld(e.clientX, e.clientY);
      const target = this.hitTestNode(world);
      if (target && target.element_id !== inter.sourceElementId) {
        this.callbacks.onConnectElements(inter.sourceElementId, target.element_id, this.connectRelationKind);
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
      this.callbacks.onDropModelElement(elementId, Math.round(world.x), Math.round(world.y));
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
