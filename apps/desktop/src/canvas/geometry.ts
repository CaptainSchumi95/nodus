import type {
  Diagram,
  DiagramEdge,
  DiagramNode,
  EdgeRouting,
  Point,
  PortSide,
  Project,
} from '../types/nodus';

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export function nodeCenter(node: DiagramNode): Point {
  return { x: node.x + node.width * 0.5, y: node.y + node.height * 0.5 };
}

export function nodeAnchorPoints(node: DiagramNode): Record<'top' | 'right' | 'bottom' | 'left', Point> {
  return {
    top: { x: node.x + node.width * 0.5, y: node.y },
    right: { x: node.x + node.width, y: node.y + node.height * 0.5 },
    bottom: { x: node.x + node.width * 0.5, y: node.y + node.height },
    left: { x: node.x, y: node.y + node.height * 0.5 },
  };
}

export function nodeResizeHandles(node: DiagramNode): Record<ResizeHandle, Point> {
  const { x, y, width: w, height: h } = node;
  return {
    nw: { x, y },
    n: { x: x + w * 0.5, y },
    ne: { x: x + w, y },
    e: { x: x + w, y: y + h * 0.5 },
    se: { x: x + w, y: y + h },
    s: { x: x + w * 0.5, y: y + h },
    sw: { x, y: y + h },
    w: { x, y: y + h * 0.5 },
  };
}

export function nodeConnectPorts(
  node: DiagramNode,
  offset: number,
): Record<'top' | 'right' | 'bottom' | 'left', Point> {
  return {
    top: { x: node.x + node.width * 0.5, y: node.y - offset },
    right: { x: node.x + node.width + offset, y: node.y + node.height * 0.5 },
    bottom: { x: node.x + node.width * 0.5, y: node.y + node.height + offset },
    left: { x: node.x - offset, y: node.y + node.height * 0.5 },
  };
}

export function autoSelectPort(
  from: DiagramNode,
  to: DiagramNode,
  explicit: PortSide,
): 'top' | 'right' | 'bottom' | 'left' {
  if (explicit !== 'auto') return explicit;
  const dx = to.x + to.width * 0.5 - (from.x + from.width * 0.5);
  const dy = to.y + to.height * 0.5 - (from.y + from.height * 0.5);
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 'right' : 'left';
  }
  return dy >= 0 ? 'bottom' : 'top';
}

export function autoSelectPortToPoint(
  from: DiagramNode,
  target: Point,
  explicit: PortSide,
): 'top' | 'right' | 'bottom' | 'left' {
  if (explicit !== 'auto') return explicit;
  const dx = target.x - (from.x + from.width * 0.5);
  const dy = target.y - (from.y + from.height * 0.5);
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 'right' : 'left';
  }
  return dy >= 0 ? 'bottom' : 'top';
}

export function computeParallelEdgeOffsets(
  diagram: Diagram,
  relations: Project['relations'],
): Map<string, number> {
  const groups = new Map<string, string[]>();
  for (const edge of diagram.edges) {
    if (edge.waypoints.length > 0) continue;
    const rel = relations[edge.relation_id];
    if (!rel || rel.source_id === rel.target_id) continue;
    if (
      rel.kind === 'sync_message' ||
      rel.kind === 'async_message' ||
      rel.kind === 'return_message' ||
      rel.kind === 'create_message' ||
      rel.kind === 'destroy_message'
    ) {
      continue;
    }
    const [a, b] = rel.source_id < rel.target_id
      ? [rel.source_id, rel.target_id]
      : [rel.target_id, rel.source_id];
    const key = `${a}|${b}`;
    const list = groups.get(key);
    if (list) list.push(edge.id);
    else groups.set(key, [edge.id]);
  }
  const out = new Map<string, number>();
  for (const ids of groups.values()) {
    if (ids.length <= 1) continue;
    const k = ids.length;
    ids.forEach((eid, idx) => {
      out.set(eid, (idx - (k - 1) / 2) * 16);
    });
  }
  return out;
}

export function computeEdgePolyline(
  src: DiagramNode,
  dst: DiagramNode,
  edge: DiagramEdge,
  isSequenceMessage: boolean,
  parallelOffset = 0,
): Point[] {
  if (isSequenceMessage) {
    const y = edge.y_position ?? src.y + 88;
    const x1 = src.x + src.width * 0.5;
    const x2 = dst.x + dst.width * 0.5;
    if (src.element_id === dst.element_id) {
      // Self-call loop
      return [
        { x: x1, y },
        { x: x1 + 42, y },
        { x: x1 + 42, y: y + 28 },
        { x: x1, y: y + 28 },
      ];
    }
    return [
      { x: x1, y },
      { x: x2, y },
    ];
  }

  if (src.element_id === dst.element_id) {
    const r = src.x + src.width;
    const cy = src.y + src.height * 0.35;
    return [
      { x: r, y: cy },
      { x: r + 36, y: cy },
      { x: r + 36, y: cy + 44 },
      { x: r, y: cy + 44 },
    ];
  }

  if (edge.waypoints.length > 0) {
    const sSide = autoSelectPortToPoint(src, edge.waypoints[0]!, edge.source_port);
    const tSide = autoSelectPortToPoint(
      dst,
      edge.waypoints[edge.waypoints.length - 1]!,
      edge.target_port,
    );
    const p1 = nodeAnchorPoints(src)[sSide];
    const p2 = nodeAnchorPoints(dst)[tSide];
    return [p1, ...edge.waypoints, p2];
  }

  const sSide = autoSelectPort(src, dst, edge.source_port);
  const tSide = autoSelectPort(dst, src, edge.target_port);
  const p1 = { ...nodeAnchorPoints(src)[sSide] };
  const p2 = { ...nodeAnchorPoints(dst)[tSide] };

  if (parallelOffset !== 0) {
    if (sSide === 'left' || sSide === 'right') {
      const maxOff = src.height * 0.35;
      p1.y += Math.max(-maxOff, Math.min(maxOff, parallelOffset));
    } else {
      const maxOff = src.width * 0.35;
      p1.x += Math.max(-maxOff, Math.min(maxOff, parallelOffset));
    }
    if (tSide === 'left' || tSide === 'right') {
      const maxOff = dst.height * 0.35;
      p2.y += Math.max(-maxOff, Math.min(maxOff, parallelOffset));
    } else {
      const maxOff = dst.width * 0.35;
      p2.x += Math.max(-maxOff, Math.min(maxOff, parallelOffset));
    }
  }

  const routing: EdgeRouting = edge.routing;
  if (routing === 'straight' || Math.abs(p1.x - p2.x) < 4 || Math.abs(p1.y - p2.y) < 4) {
    return [p1, p2];
  }

  if ((sSide === 'left' || sSide === 'right') && (tSide === 'left' || tSide === 'right')) {
    const midX = (p1.x + p2.x) * 0.5 + parallelOffset * 0.75;
    return [p1, { x: midX, y: p1.y }, { x: midX, y: p2.y }, p2];
  }
  if ((sSide === 'top' || sSide === 'bottom') && (tSide === 'top' || tSide === 'bottom')) {
    const midY = (p1.y + p2.y) * 0.5 + parallelOffset * 0.75;
    return [p1, { x: p1.x, y: midY }, { x: p2.x, y: midY }, p2];
  }
  if (sSide === 'left' || sSide === 'right') {
    return [p1, { x: p2.x, y: p1.y }, p2];
  }
  return [p1, { x: p1.x, y: p2.y }, p2];
}

export function traceRoundedPolyline(ctx: CanvasRenderingContext2D, pts: Point[], radius = 6): void {
  const first = pts[0];
  if (!first) return;
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  if (pts.length === 1) return;

  for (let i = 1; i < pts.length - 1; i++) {
    const p0 = pts[i - 1]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const d1 = Math.max(1, Math.hypot(p1.x - p0.x, p1.y - p0.y));
    const d2 = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y));
    const r = Math.min(radius, d1 * 0.4, d2 * 0.4);
    const ax = p1.x - ((p1.x - p0.x) / d1) * r;
    const ay = p1.y - ((p1.y - p0.y) / d1) * r;
    const bx = p1.x + ((p2.x - p1.x) / d2) * r;
    const by = p1.y + ((p2.y - p1.y) / d2) * r;
    ctx.lineTo(ax, ay);
    ctx.quadraticCurveTo(p1.x, p1.y, bx, by);
  }
  const last = pts[pts.length - 1]!;
  ctx.lineTo(last.x, last.y);
}

export function polylineMidpoint(pts: Point[]): Point {
  if (pts.length === 0) return { x: 0, y: 0 };
  if (pts.length === 1) return pts[0]!;
  const idx = Math.floor(pts.length / 2);
  const a = pts[idx - 1]!;
  const b = pts[idx]!;
  return { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
}

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  if (len2 <= 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2));
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
}

export function distanceToPolyline(p: Point, pts: Point[]): number {
  let min = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    min = Math.min(min, distanceToSegment(p, pts[i]!, pts[i + 1]!));
  }
  return min;
}

export function computeDiagramBounds(diagram: Diagram): { minX: number; minY: number; maxX: number; maxY: number } {
  if (diagram.nodes.length === 0) {
    return { minX: 0, minY: 0, maxX: 900, maxY: 600 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of diagram.nodes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.width);
    maxY = Math.max(maxY, n.y + n.height);
  }
  for (const e of diagram.edges) {
    if (e.y_position !== null) {
      maxY = Math.max(maxY, e.y_position + 44);
    }
  }
  return { minX, minY, maxX, maxY };
}
