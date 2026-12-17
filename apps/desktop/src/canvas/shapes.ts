import type {
  ArchimateColorStyle,
  ArchiConcept,
  Attribute,
  BpmnTaskKind,
  Diagram,
  DiagramEdge,
  DiagramNode,
  Element,
  MemberDiff,
  Operation,
  Relation,
  Visibility,
} from '../types/nodus';
import { ARCHI_CONCEPT_MAP, getArchiConceptColors, getArchiShapeStyle } from './archimate';
import { computeEdgePolyline, polylineMidpoint, traceRoundedPolyline } from './geometry';
import { sf, THEME } from './theme';

export function formatAttrText(a: Attribute): string {
  const sym = visSymbol(a.visibility);
  return `${sym} ${a.name}: ${a.type_name}${a.default_value ? ` = ${a.default_value}` : ''}`;
}

export function formatOpText(o: Operation): string {
  const sym = visSymbol(o.visibility);
  const args = o.params.map((p) => (p.type_name ? `${p.name}: ${p.type_name}` : p.name)).join(', ');
  return `${sym} ${o.name}(${args})${o.return_type ? `: ${o.return_type}` : ''}`;
}

function visSymbol(v: Visibility): string {
  switch (v) {
    case 'public':
      return '+';
    case 'private':
      return '-';
    case 'protected':
      return '#';
    case 'package':
      return '~';
  }
}

function visColor(v: Visibility, light = false): string {
  switch (v) {
    case 'public':
      return light ? '#059669' : THEME.emerald;
    case 'private':
      return light ? '#DC2626' : THEME.coral;
    case 'protected':
      return light ? '#D97706' : THEME.amber;
    case 'package':
      return light ? '#0284C7' : THEME.cyan;
  }
}

export interface NodeVisualStyle {
  borderColor?: string;
  glowColor?: string;
  dashed?: boolean;
  opacity?: number;
  badgeText?: string;
  badgeColor?: string;
  memberDiffs?: MemberDiff[];
  lightMode?: boolean;
  archimateColorStyle?: ArchimateColorStyle;
  isContainerParent?: boolean;
  dropHighlight?: boolean;
}

function fitTextWithEllipsis(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 8) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ell = '…';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}${ell}`).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo <= 0 ? ell : `${text.slice(0, lo)}${ell}`;
}

function drawTruncatedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
): void {
  const fitted = fitTextWithEllipsis(ctx, text, maxWidth);
  if (fitted) ctx.fillText(fitted, x, y);
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const safeWidth = Math.max(24, maxWidth);
  const cap = Math.max(1, maxLines);
  const rawParagraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of rawParagraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      if (lines.length < cap) lines.push('');
      continue;
    }
    let cur = '';
    for (const word of words) {
      const candidate = cur ? `${cur} ${word}` : word;
      if (ctx.measureText(candidate).width <= safeWidth) {
        cur = candidate;
      } else if (!cur) {
        // Single long token exceeds width: break cleanly across lines
        let rem = word;
        while (rem.length > 0 && lines.length < cap) {
          let take = rem.length;
          while (take > 1 && ctx.measureText(rem.slice(0, take)).width > safeWidth) {
            take -= 1;
          }
          lines.push(rem.slice(0, take));
          rem = rem.slice(take);
        }
        cur = '';
      } else {
        lines.push(cur);
        cur = word;
      }
      if (lines.length >= cap) {
        cur = '';
        break;
      }
    }
    if (cur && lines.length < cap) {
      lines.push(cur);
    }
    if (lines.length >= cap) break;
  }

  if (lines.length === 0 && text.trim()) {
    lines.push(fitTextWithEllipsis(ctx, text.trim(), safeWidth));
  }
  if (lines.length === cap && rawParagraphs.join(' ').trim().length > lines.join(' ').length) {
    lines[cap - 1] = fitTextWithEllipsis(ctx, `${lines[cap - 1]!}…`, safeWidth);
  }
  return lines.slice(0, cap);
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  centerY: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number,
): void {
  const lines = wrapTextLines(ctx, text, maxWidth, maxLines);
  if (lines.length === 0) return;
  const totalH = (lines.length - 1) * lineHeight;
  const startY = centerY - totalH * 0.5 + 4;
  ctx.textBaseline = 'alphabetic';
  for (let i = 0; i < lines.length; i++) {
    drawTruncatedText(ctx, lines[i]!, cx, startY + i * lineHeight, maxWidth);
  }
}

function drawLabelPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  topY: number,
  textColor: string,
  light: boolean,
  maxWidth = 170,
): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  ctx.save();
  ctx.font = sf(`500 11px ${THEME.fontUi}`);
  const lines = wrapTextLines(ctx, trimmed, maxWidth, 2);
  let longest = 0;
  for (const ln of lines) {
    longest = Math.max(longest, ctx.measureText(ln).width);
  }
  const padX = 7;
  const padY = 3;
  const lineH = 14;
  const boxW = longest + padX * 2;
  const boxH = lines.length * lineH + padY * 2;
  drawRoundedRect(ctx, cx - boxW * 0.5, topY, boxW, boxH, 5);
  ctx.fillStyle = light ? 'rgba(255, 255, 255, 0.94)' : 'rgba(11, 13, 18, 0.94)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = light ? 'rgba(203, 213, 225, 0.85)' : 'rgba(35, 41, 56, 0.72)';
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i]!, cx, topY + padY + 11 + i * lineH);
  }
  ctx.restore();
}

function drawBpmnTaskIcon(
  ctx: CanvasRenderingContext2D,
  taskKind: BpmnTaskKind,
  x: number,
  y: number,
  col: string,
): boolean {
  if (taskKind === 'generic') return false;
  ctx.save();
  ctx.strokeStyle = col;
  ctx.fillStyle = col;
  ctx.lineWidth = 1.25;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (taskKind === 'user') {
    ctx.beginPath();
    ctx.arc(x + 5.5, y + 3, 2.3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + 5.5, y + 10.5, 4.3, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  } else if (taskKind === 'service') {
    ctx.beginPath();
    ctx.arc(x + 5.5, y + 5.5, 3.2, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x + 5.5 + Math.cos(a) * 3.4, y + 5.5 + Math.sin(a) * 3.4);
      ctx.lineTo(x + 5.5 + Math.cos(a) * 5.0, y + 5.5 + Math.sin(a) * 5.0);
      ctx.stroke();
    }
  } else if (taskKind === 'send' || taskKind === 'receive') {
    drawRoundedRect(ctx, x, y + 1.5, 11, 8, 1.5);
    if (taskKind === 'send') {
      ctx.fill();
      ctx.strokeStyle = '#0B0D12';
    } else {
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(x + 0.8, y + 2.2);
    ctx.lineTo(x + 5.5, y + 6);
    ctx.lineTo(x + 10.2, y + 2.2);
    ctx.stroke();
  } else if (taskKind === 'script') {
    drawRoundedRect(ctx, x + 1, y + 0.5, 9, 10, 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + 3, y + 3.8);
    ctx.lineTo(x + 8, y + 3.8);
    ctx.moveTo(x + 3, y + 6.8);
    ctx.lineTo(x + 7.5, y + 6.8);
    ctx.stroke();
  } else {
    // manual
    drawRoundedRect(ctx, x + 1, y + 3, 9, 6, 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + 3.5, y + 1);
    ctx.lineTo(x + 3.5, y + 3);
    ctx.moveTo(x + 5.5, y + 0.5);
    ctx.lineTo(x + 5.5, y + 3);
    ctx.moveTo(x + 7.5, y + 1);
    ctx.lineTo(x + 7.5, y + 3);
    ctx.stroke();
  }
  ctx.restore();
  return true;
}

export function computeAutoNodeSize(
  ctx: CanvasRenderingContext2D,
  el: Element,
): { width: number; height: number } {
  const k = el.kind;
  ctx.save();
  if (k.type === 'bpmn_task') {
    ctx.font = sf(`600 13px ${THEME.fontUi}`);
    const natural = ctx.measureText(el.name).width;
    if (natural <= 185) {
      ctx.restore();
      return { width: Math.max(150, Math.round(natural + 38)), height: 76 };
    }
    const targetW = Math.min(256, Math.max(188, Math.round(Math.sqrt(natural * 42) + 38)));
    const lines = wrapTextLines(ctx, el.name, targetW - 24, 6);
    ctx.restore();
    const height = Math.max(82, 42 + lines.length * 17);
    return { width: targetW, height };
  }
  if (k.type === 'class' || k.type === 'abstract_class' || k.type === 'interface') {
    ctx.font = sf(`600 15px ${THEME.fontTitle}`);
    let maxW = Math.max(140, ctx.measureText(el.name.toUpperCase()).width + 32);
    ctx.font = sf(`400 11.5px ${THEME.fontMono}`);
    for (const a of k.data.attributes) {
      maxW = Math.max(maxW, ctx.measureText(formatAttrText(a)).width + 34);
    }
    for (const o of k.data.operations) {
      maxW = Math.max(maxW, ctx.measureText(formatOpText(o)).width + 34);
    }
    ctx.restore();
    const stereo = el.stereotype ?? (k.type === 'interface' ? 'interface' : k.type === 'abstract_class' ? 'abstract' : null);
    const headerH = stereo ? 54 : 42;
    const attrH = k.data.attributes.length === 0 ? 10 : k.data.attributes.length * 19 + 14;
    const opH = k.data.operations.length === 0 ? 10 : k.data.operations.length * 19 + 14;
    return {
      width: Math.min(440, Math.max(190, Math.round(maxW))),
      height: Math.max(96, headerH + attrH + opH),
    };
  }
  if (k.type === 'enum') {
    ctx.font = sf(`600 15px ${THEME.fontTitle}`);
    let maxW = ctx.measureText(el.name.toUpperCase()).width + 36;
    ctx.font = sf(`400 11.5px ${THEME.fontMono}`);
    for (const l of k.data.literals) {
      maxW = Math.max(maxW, ctx.measureText(l).width + 36);
    }
    ctx.restore();
    return {
      width: Math.min(360, Math.max(180, Math.round(maxW))),
      height: Math.max(90, 56 + Math.max(1, k.data.literals.length) * 19 + 14),
    };
  }
  if (k.type === 'use_case') {
    ctx.font = sf(`600 13px ${THEME.fontUi}`);
    const tw = ctx.measureText(el.name).width;
    ctx.restore();
    const w = Math.min(270, Math.max(155, Math.round(tw + 62)));
    const h = tw > 180 ? 84 : 68;
    return { width: w, height: h };
  }
  if (k.type === 'lifeline') {
    ctx.font = sf(`600 14px ${THEME.fontTitle}`);
    const tw = ctx.measureText(el.name.toUpperCase()).width;
    ctx.restore();
    return { width: Math.min(260, Math.max(146, Math.round(tw + 58))), height: 48 };
  }
  if (k.type === 'note') {
    ctx.font = sf(`400 11px ${THEME.fontUi}`);
    const lines = wrapTextLines(ctx, k.data.body, 220, 12);
    ctx.restore();
    return { width: 244, height: Math.max(84, 44 + lines.length * 15 + 10) };
  }
  if (k.type === 'ep_process') {
    ctx.font = sf(`600 16px ${THEME.fontTitle}`);
    const tw = ctx.measureText(el.name.toUpperCase()).width;
    ctx.restore();
    return { width: Math.min(360, Math.max(260, Math.round(tw + 76))), height: 108 };
  }
  if (k.type === 'ep_resource') {
    ctx.font = sf(`600 14px ${THEME.fontTitle}`);
    const tw = ctx.measureText(el.name.toUpperCase()).width;
    ctx.restore();
    return { width: Math.min(300, Math.max(196, Math.round(tw + 44))), height: 78 };
  }
  if (k.type === 'ep_goal') {
    ctx.font = sf(`600 14px ${THEME.fontTitle}`);
    const tw = ctx.measureText(el.name.toUpperCase()).width;
    ctx.restore();
    return { width: Math.min(320, Math.max(216, Math.round(tw + 74))), height: 96 };
  }
  if (k.type === 'archimate') {
    const meta = ARCHI_CONCEPT_MAP[k.data.concept];
    if (k.data.concept === 'and_junction' || k.data.concept === 'or_junction') {
      ctx.restore();
      return { width: 22, height: 22 };
    }
    ctx.font = sf(`600 13px ${THEME.fontTitle}`);
    const tw = ctx.measureText(el.name).width;
    ctx.restore();
    const [dw, dh] = meta.defaultSize;
    return {
      width: Math.max(dw, Math.min(280, Math.round(tw + 52))),
      height: dh,
    };
  }
  if (k.type === 'activity_initial' || k.type === 'state_initial') {
    ctx.restore();
    return { width: 26, height: 26 };
  }
  if (k.type === 'activity_final' || k.type === 'state_final') {
    ctx.restore();
    return { width: 30, height: 30 };
  }
  if (k.type === 'activity_action') {
    ctx.font = sf(`600 13px ${THEME.fontUi}`);
    const tw = ctx.measureText(el.name).width;
    ctx.restore();
    return { width: Math.min(280, Math.max(150, Math.round(tw + 44))), height: 58 };
  }
  if (k.type === 'activity_decision' || k.type === 'choice_pseudo') {
    ctx.restore();
    return { width: 46, height: 46 };
  }
  if (k.type === 'activity_fork') {
    ctx.restore();
    return k.data.horizontal ? { width: 140, height: 14 } : { width: 14, height: 120 };
  }
  if (k.type === 'state_node') {
    ctx.font = sf(`600 14px ${THEME.fontTitle}`);
    let maxW = Math.max(170, ctx.measureText(el.name).width + 44);
    ctx.font = sf(`400 11px ${THEME.fontMono}`);
    const items = [k.data.entry_action, k.data.do_activity, k.data.exit_action].filter((x) => x && x.trim());
    for (const txt of items) {
      maxW = Math.max(maxW, ctx.measureText(`entry / ${txt}`).width + 28);
    }
    ctx.restore();
    return { width: Math.min(300, Math.round(maxW)), height: Math.max(76, 54 + items.length * 17) };
  }
  if (k.type === 'component') {
    ctx.font = sf(`600 14px ${THEME.fontTitle}`);
    const tw = ctx.measureText(el.name).width;
    ctx.restore();
    return { width: Math.min(280, Math.max(184, Math.round(tw + 56))), height: 76 };
  }
  if (k.type === 'artifact_node') {
    ctx.font = sf(`600 14px ${THEME.fontTitle}`);
    const tw = ctx.measureText(el.name).width;
    ctx.restore();
    return { width: Math.min(260, Math.max(170, Math.round(tw + 48))), height: 68 };
  }
  if (k.type === 'deployment_node') {
    ctx.font = sf(`600 14px ${THEME.fontTitle}`);
    const tw = ctx.measureText(el.name).width;
    ctx.restore();
    return { width: Math.min(340, Math.max(220, Math.round(tw + 64))), height: 120 };
  }
  if (k.type === 'sketch_sticky') {
    ctx.font = sf(`400 11.5px ${THEME.fontUi}`);
    const lines = wrapTextLines(ctx, el.documentation || el.name, 200, 10);
    ctx.restore();
    return { width: 220, height: Math.max(96, 48 + lines.length * 16) };
  }
  if (k.type === 'sketch_group') {
    ctx.restore();
    return { width: 320, height: 210 };
  }
  ctx.restore();
  if (k.type === 'bpmn_event') {
    return k.data.event_kind === 'boundary' ? { width: 34, height: 34 } : { width: 42, height: 42 };
  }
  if (k.type === 'bpmn_gateway') return { width: 54, height: 54 };
  if (k.type === 'data_store') return { width: 88, height: 82 };
  if (k.type === 'actor') return { width: 88, height: 114 };
  return { width: 220, height: 120 };
}

const CLOUD_START: readonly [number, number] = [0.1184, 0.3224];
const CLOUD_SEGMENTS: ReadonlyArray<
  readonly [number, number, number, number, number, number]
> = [
  [0.0814, 0.1755, 0.2171, 0.0832, 0.3304, 0.1782],
  [0.3914, -0.0327, 0.6086, -0.0327, 0.6696, 0.1782],
  [0.7829, 0.0832, 0.9186, 0.1755, 0.8816, 0.3224],
  [1.0195, 0.3864, 1.0195, 0.6136, 0.8816, 0.6776],
  [0.9186, 0.8245, 0.7829, 0.9168, 0.6696, 0.8218],
  [0.6086, 1.0327, 0.3914, 1.0327, 0.3304, 0.8218],
  [0.2171, 0.9168, 0.0814, 0.8245, 0.1184, 0.6776],
  [-0.0195, 0.6136, -0.0195, 0.3864, 0.1184, 0.3224],
];

export function drawCloudPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + CLOUD_START[0] * w, y + CLOUD_START[1] * h);
  for (const [c1x, c1y, c2x, c2y, ex, ey] of CLOUD_SEGMENTS) {
    ctx.bezierCurveTo(
      x + c1x * w,
      y + c1y * h,
      x + c2x * w,
      y + c2y * h,
      x + ex * w,
      y + ey * h,
    );
  }
  ctx.closePath();
}

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function drawNode(
  ctx: CanvasRenderingContext2D,
  node: DiagramNode,
  el: Element,
  style: NodeVisualStyle,
  isSelected: boolean,
): void {
  const { x, y, width: w, height: h } = node;
  const light = style.lightMode ?? false;

  ctx.save();
  ctx.globalAlpha = style.opacity ?? 1;

  if (style.glowColor) {
    ctx.shadowColor = style.glowColor;
    ctx.shadowBlur = 18;
  } else if (!light) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
  }

  const customAccent = node.accent_override?.trim() || undefined;
  const border =
    style.borderColor ??
    (isSelected ? THEME.cobalt : customAccent ?? (light ? '#CBD5E1' : THEME.cardBorder));
  const textPrim = light ? '#0F172A' : THEME.textPrimary;
  const textSec = light ? '#334155' : THEME.textSecondary;
  const textMuted = light ? '#64748B' : THEME.textMuted;
  const divider = light ? '#E2E8F0' : THEME.divider;

  const cardFill = (): string | CanvasGradient => {
    if (light) return '#FFFFFF';
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, THEME.cardTop);
    grad.addColorStop(1, THEME.cardBot);
    return grad;
  };

  const kind = el.kind;

  if (kind.type === 'class' || kind.type === 'abstract_class' || kind.type === 'interface') {
    const isIface = kind.type === 'interface';
    const isAbs = kind.type === 'abstract_class';
    const accent = style.borderColor ?? (isIface ? THEME.cyan : isAbs ? THEME.violet : THEME.cobalt);

    drawRoundedRect(ctx, x, y, w, h, 8);
    ctx.fillStyle = cardFill();
    ctx.fill();
    if (style.dashed) ctx.setLineDash([6, 4]);
    ctx.lineWidth = isSelected || style.borderColor ? 1.8 : 1.1;
    ctx.strokeStyle = border;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Top 3px accent bar clipped cleanly
    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 8);
    ctx.clip();
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, w, 3);
    ctx.restore();

    const stereo = el.stereotype ?? (isIface ? 'interface' : isAbs ? 'abstract' : null);
    let cy = y + 18;
    if (stereo) {
      ctx.font = sf(`400 11px ${THEME.fontUi}`);
      ctx.fillStyle = isIface ? THEME.cyan : textMuted;
      ctx.textAlign = 'center';
      ctx.fillText(`<<${stereo}>>`, x + w * 0.5, cy);
      cy += 18;
    } else {
      cy = y + 27;
    }

    ctx.font = sf(`${isAbs ? 'italic ' : ''}600 15px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    ctx.textAlign = 'center';
    drawTruncatedText(ctx, el.name.toUpperCase(), x + w * 0.5, cy, w - 20);

    cy += 12;
    ctx.strokeStyle = divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, cy);
    ctx.lineTo(x + w, cy);
    ctx.stroke();

    cy += 18;
    ctx.textAlign = 'left';
    const attrs = kind.data.attributes;
    const ops = kind.data.operations;
    const diffs = style.memberDiffs;

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 8);
    ctx.clip();

    if (diffs && diffs.length > 0 && (style.borderColor === THEME.amber || style.borderColor === THEME.coral)) {
      // Git diff inline member rendering (Modified amber or Removed coral ghost)
      for (const md of diffs) {
        if (cy > y + h - 8) break;
        if (md.state === 'added') {
          ctx.fillStyle = 'rgba(52, 211, 153, 0.14)';
          ctx.fillRect(x + 4, cy - 13, w - 8, 18);
          ctx.fillStyle = THEME.emerald;
          ctx.font = sf(`500 11.5px ${THEME.fontMono}`);
          drawTruncatedText(ctx, `+ ${md.text.replace(/^[+\-#~]\s*/, '')}`, x + 12, cy, w - 24);
        } else if (md.state === 'removed') {
          ctx.fillStyle = 'rgba(248, 113, 113, 0.14)';
          ctx.fillRect(x + 4, cy - 13, w - 8, 18);
          ctx.fillStyle = THEME.coral;
          ctx.font = sf(`400 11.5px ${THEME.fontMono}`);
          const txt = fitTextWithEllipsis(ctx, `- ${md.text.replace(/^[+\-#~]\s*/, '')}`, w - 24);
          ctx.fillText(txt, x + 12, cy);
          const tw = Math.min(w - 24, ctx.measureText(txt).width);
          ctx.strokeStyle = THEME.coral;
          ctx.beginPath();
          ctx.moveTo(x + 12, cy - 4);
          ctx.lineTo(x + 12 + tw, cy - 4);
          ctx.stroke();
        } else {
          ctx.fillStyle = textSec;
          ctx.font = sf(`400 11.5px ${THEME.fontMono}`);
          drawTruncatedText(ctx, md.text, x + 12, cy, w - 24);
        }
        cy += 19;
      }
    } else {
      for (const a of attrs) {
        if (cy > y + h - 8) break;
        const text = formatAttrText(a);
        drawColoredSignature(ctx, text, a.visibility, x + 12, cy, w - 24, textSec, light);
        cy += 19;
      }
      if (attrs.length === 0) cy += 4;
      if (cy - 4 < y + h) {
        ctx.strokeStyle = divider;
        ctx.beginPath();
        ctx.moveTo(x, cy - 4);
        ctx.lineTo(x + w, cy - 4);
        ctx.stroke();
      }
      cy += 14;
      for (const o of ops) {
        if (cy > y + h - 6) break;
        const text = formatOpText(o);
        drawColoredSignature(ctx, text, o.visibility, x + 12, cy, w - 24, textSec, light);
        cy += 19;
      }
    }
    ctx.restore();
  } else if (kind.type === 'enum') {
    drawRoundedRect(ctx, x, y, w, h, 8);
    ctx.fillStyle = cardFill();
    ctx.fill();
    if (style.dashed) ctx.setLineDash([6, 4]);
    ctx.lineWidth = isSelected || style.borderColor ? 1.8 : 1.1;
    ctx.strokeStyle = border;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 8);
    ctx.clip();
    ctx.fillStyle = style.borderColor ?? THEME.violet;
    ctx.fillRect(x, y, w, 3);
    ctx.restore();

    ctx.font = sf(`400 11px ${THEME.fontUi}`);
    ctx.fillStyle = textMuted;
    ctx.textAlign = 'center';
    ctx.fillText('<<enum>>', x + w * 0.5, y + 18);

    ctx.font = sf(`600 15px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    drawTruncatedText(ctx, el.name.toUpperCase(), x + w * 0.5, y + 36, w - 16);

    ctx.strokeStyle = divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y + 48);
    ctx.lineTo(x + w, y + 48);
    ctx.stroke();

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 8);
    ctx.clip();
    ctx.font = sf(`400 11.5px ${THEME.fontMono}`);
    ctx.fillStyle = textSec;
    ctx.textAlign = 'left';
    let cy = y + 66;
    for (const lit of kind.data.literals) {
      if (cy > y + h - 6) break;
      drawTruncatedText(ctx, lit, x + 14, cy, w - 28);
      cy += 19;
    }
    ctx.restore();
  } else if (kind.type === 'note') {
    const fold = 14;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w - fold, y);
    ctx.lineTo(x + w, y + fold);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fillStyle = cardFill();
    ctx.fill();
    ctx.strokeStyle = style.borderColor ?? THEME.amber;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.beginPath();
    ctx.moveTo(x + w - fold, y);
    ctx.lineTo(x + w - fold, y + fold);
    ctx.lineTo(x + w, y + fold);
    ctx.stroke();

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 2);
    ctx.clip();
    ctx.font = sf(`600 12px ${THEME.fontUi}`);
    ctx.fillStyle = textPrim;
    ctx.textAlign = 'left';
    drawTruncatedText(ctx, el.name, x + 12, y + 21, w - 28);
    ctx.font = sf(`400 11px ${THEME.fontUi}`);
    ctx.fillStyle = textSec;
    const maxBodyLines = Math.max(1, Math.floor((h - 38) / 15));
    const lines = wrapTextLines(ctx, kind.data.body, w - 24, maxBodyLines);
    lines.forEach((ln, i) => {
      ctx.fillText(ln, x + 12, y + 39 + i * 15);
    });
    ctx.restore();
  } else if (kind.type === 'package_node') {
    ctx.shadowBlur = 0;
    const tabW = Math.min(110, w * 0.42);
    const tabH = 22;
    drawRoundedRect(ctx, x, y, tabW, tabH + 4, 6);
    ctx.fillStyle = light ? 'rgba(226, 232, 240, 0.9)' : 'rgba(22, 27, 38, 0.85)';
    ctx.fill();
    ctx.strokeStyle = isSelected ? THEME.cobalt : border;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    drawRoundedRect(ctx, x, y + tabH - 4, w, h - tabH + 4, 8);
    ctx.fillStyle = light ? 'rgba(241, 245, 249, 0.6)' : 'rgba(17, 20, 28, 0.46)';
    ctx.fill();
    ctx.strokeStyle = isSelected ? THEME.cobalt : border;
    ctx.lineWidth = 1.3;
    ctx.stroke();

    ctx.font = sf(`600 12.5px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    ctx.textAlign = 'left';
    drawTruncatedText(ctx, el.name.toUpperCase(), x + 12, y + 15, tabW - 18);
  } else if (kind.type === 'system_boundary') {
    ctx.shadowBlur = 0;
    drawRoundedRect(ctx, x, y, w, h, 10);
    ctx.fillStyle = light ? 'rgba(241, 245, 249, 0.55)' : 'rgba(17, 20, 28, 0.42)';
    ctx.fill();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = isSelected ? THEME.cobalt : border;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = sf(`600 13px ${THEME.fontTitle}`);
    ctx.fillStyle = textSec;
    ctx.textAlign = 'left';
    drawTruncatedText(ctx, el.name.toUpperCase(), x + 16, y + 24, w - 32);
  } else if (kind.type === 'actor') {
    ctx.shadowBlur = 0;
    const cx = x + w * 0.5;
    const col = isSelected ? THEME.cobalt : THEME.emerald;
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, y + 18, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, y + 30);
    ctx.lineTo(cx, y + 60);
    ctx.moveTo(cx - 18, y + 42);
    ctx.lineTo(cx + 18, y + 42);
    ctx.moveTo(cx, y + 60);
    ctx.lineTo(cx - 14, y + 84);
    ctx.moveTo(cx, y + 60);
    ctx.lineTo(cx + 14, y + 84);
    ctx.stroke();

    drawLabelPill(ctx, el.name, cx, y + h - 14, textPrim, light, Math.max(96, w + 32));
  } else if (kind.type === 'use_case') {
    ctx.beginPath();
    ctx.ellipse(x + w * 0.5, y + h * 0.5, w * 0.5, h * 0.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = cardFill();
    ctx.fill();
    ctx.lineWidth = isSelected ? 2 : 1.4;
    ctx.strokeStyle = isSelected ? THEME.cobalt : THEME.emerald;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.font = sf(`600 13px ${THEME.fontUi}`);
    ctx.fillStyle = textPrim;
    ctx.textAlign = 'center';
    drawWrappedText(
      ctx,
      el.name,
      x + w * 0.5,
      y + h * 0.5,
      Math.max(40, w * 0.78),
      15,
      Math.max(1, Math.floor((h - 14) / 15)),
    );
  } else if (kind.type === 'lifeline') {
    const accent =
      kind.data.role === 'actor'
        ? THEME.emerald
        : kind.data.role === 'database'
          ? THEME.violet
          : kind.data.role === 'service'
            ? THEME.cobalt
            : THEME.cyan;
    drawRoundedRect(ctx, x, y, w, h, 8);
    ctx.fillStyle = cardFill();
    ctx.fill();
    ctx.strokeStyle = isSelected ? THEME.cobalt : border;
    ctx.lineWidth = isSelected ? 1.8 : 1.1;
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 8);
    ctx.clip();
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, w, 3);
    ctx.restore();

    // Small icon left of name
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.4;
    const ix = x + 22;
    const iy = y + h * 0.5 + 2;
    if (kind.data.role === 'actor') {
      ctx.beginPath();
      ctx.arc(ix, iy - 4, 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ix, iy + 6, 6, Math.PI, 0);
      ctx.stroke();
    } else {
      drawRoundedRect(ctx, ix - 7, iy - 6, 14, 5, 2);
      ctx.stroke();
      drawRoundedRect(ctx, ix - 7, iy + 1, 14, 5, 2);
      ctx.stroke();
    }

    ctx.font = sf(`600 14px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    ctx.textAlign = 'center';
    drawTruncatedText(ctx, el.name.toUpperCase(), x + w * 0.5 + 8, y + h * 0.5 + 6, w - 42);
  } else if (kind.type === 'combined_fragment') {
    ctx.shadowBlur = 0;
    drawRoundedRect(ctx, x, y, w, h, 8);
    ctx.fillStyle = light ? 'rgba(241, 245, 249, 0.55)' : 'rgba(17, 20, 28, 0.36)';
    ctx.fill();
    ctx.strokeStyle = isSelected ? THEME.cobalt : border;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Chamfered operator tag
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 54, y);
    ctx.lineTo(x + 54, y + 16);
    ctx.lineTo(x + 42, y + 26);
    ctx.lineTo(x, y + 26);
    ctx.closePath();
    ctx.fillStyle = light ? '#E2E8F0' : '#181E2B';
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.stroke();

    ctx.font = sf(`600 11px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    ctx.textAlign = 'left';
    ctx.fillText(kind.data.operator.toUpperCase(), x + 12, y + 17);

    const ops = kind.data.operands;
    if (ops[0]) {
      ctx.font = sf(`400 11px ${THEME.fontMono}`);
      ctx.fillStyle = textSec;
      ctx.fillText(`[${ops[0].guard}]`, x + 64, y + 17);
    }
    if (ops.length > 1) {
      const step = h / ops.length;
      for (let i = 1; i < ops.length; i++) {
        const dy = y + step * i;
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = border;
        ctx.beginPath();
        ctx.moveTo(x, dy);
        ctx.lineTo(x + w, dy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = sf(`400 11px ${THEME.fontMono}`);
        ctx.fillStyle = textSec;
        ctx.fillText(`[${ops[i]!.guard}]`, x + 14, dy + 17);
      }
    }
  } else if (kind.type === 'pool') {
    ctx.shadowBlur = 0;
    drawRoundedRect(ctx, x, y, w, h, 10);
    ctx.fillStyle = light ? 'rgba(248, 250, 252, 0.8)' : 'rgba(16, 20, 28, 0.55)';
    ctx.fill();
    ctx.strokeStyle = isSelected ? THEME.cobalt : border;
    ctx.lineWidth = 1.3;
    ctx.stroke();
  } else if (kind.type === 'swimlane') {
    ctx.shadowBlur = 0;
    ctx.strokeStyle = isSelected ? THEME.cobalt : border;
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, w, h);
    ctx.beginPath();
    ctx.moveTo(x + 42, y);
    ctx.lineTo(x + 42, y + h);
    ctx.stroke();

    ctx.save();
    ctx.translate(x + 25, y + h * 0.5);
    ctx.rotate(-Math.PI / 2);
    ctx.font = sf(`600 12px ${THEME.fontTitle}`);
    ctx.fillStyle = textSec;
    ctx.textAlign = 'center';
    drawTruncatedText(ctx, el.name.toUpperCase(), 0, 4, h - 20);
    ctx.restore();
  } else if (kind.type === 'bpmn_event') {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const r = Math.min(w, h) * 0.5;
    const { event_kind, trigger } = kind.data;
    const col =
      event_kind === 'start'
        ? THEME.emerald
        : event_kind === 'end'
          ? trigger === 'error'
            ? THEME.coral
            : THEME.emerald
          : event_kind === 'boundary'
            ? THEME.coral
            : THEME.cyan;

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = light ? '#FFFFFF' : THEME.cardTop;
    ctx.fill();
    ctx.lineWidth = event_kind === 'end' ? 3.5 : 2.1;
    ctx.strokeStyle = isSelected ? THEME.cobalt : col;
    ctx.stroke();
    ctx.shadowBlur = 0;

    if (event_kind === 'intermediate_catch' || event_kind === 'intermediate_throw' || event_kind === 'boundary') {
      ctx.beginPath();
      ctx.arc(cx, cy, r - 4, 0, Math.PI * 2);
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = col;
      ctx.stroke();
    }

    if (trigger === 'error') {
      ctx.beginPath();
      ctx.moveTo(cx - 5, cy + 5);
      ctx.lineTo(cx - 1, cy - 4);
      ctx.lineTo(cx + 2, cy + 2);
      ctx.lineTo(cx + 6, cy - 6);
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = col;
      ctx.stroke();
    } else if (trigger === 'message') {
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.3;
      ctx.strokeRect(cx - 7, cy - 5, 14, 10);
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy - 5);
      ctx.lineTo(cx, cy + 1);
      ctx.lineTo(cx + 7, cy - 5);
      ctx.stroke();
    } else if (trigger === 'timer') {
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(4, r - 7), 0, Math.PI * 2);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy - 5);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + 4, cy + 1);
      ctx.stroke();
    }

    if (event_kind !== 'boundary') {
      drawLabelPill(ctx, el.name, cx, y + h + 6, textSec, light, 150);
    }
  } else if (kind.type === 'bpmn_task') {
    drawRoundedRect(ctx, x, y, w, h, 10);
    ctx.fillStyle = cardFill();
    ctx.fill();
    ctx.lineWidth = isSelected ? 2 : 1.3;
    ctx.strokeStyle = border;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.shadowColor = 'transparent';

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 10);
    ctx.clip();

    const taskTag =
      kind.data.task_kind === 'user'
        ? 'USR'
        : kind.data.task_kind === 'service'
          ? 'SVC'
          : kind.data.task_kind === 'send'
            ? 'SND'
            : kind.data.task_kind === 'receive'
              ? 'RCV'
              : kind.data.task_kind === 'script'
                ? 'SCR'
                : kind.data.task_kind === 'manual'
                  ? 'MAN'
                  : '';
    const hasIcon = drawBpmnTaskIcon(ctx, kind.data.task_kind, x + 10, y + 8, THEME.cyan);
    if (taskTag) {
      ctx.font = sf(`500 9px ${THEME.fontMono}`);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.78)';
      ctx.textAlign = 'left';
      ctx.fillText(taskTag, x + (hasIcon ? 25 : 10), y + 17);
    }

    ctx.font = sf(`600 13px ${THEME.fontUi}`);
    ctx.fillStyle = textPrim;
    ctx.textAlign = 'center';
    const topOffset = taskTag ? 26 : 12;
    drawWrappedText(
      ctx,
      el.name,
      x + w * 0.5,
      y + topOffset * 0.5 + h * 0.5,
      Math.max(40, w - 24),
      16,
      Math.max(1, Math.floor((h - topOffset - 6) / 16)),
    );
    ctx.restore();
  } else if (kind.type === 'bpmn_gateway') {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const hw = w * 0.5;
    const hh = h * 0.5;
    const col =
      kind.data.gateway_kind === 'exclusive'
        ? THEME.violet
        : kind.data.gateway_kind === 'parallel'
          ? THEME.cyan
          : THEME.amber;
    const sym = kind.data.gateway_kind === 'exclusive' ? 'X' : kind.data.gateway_kind === 'parallel' ? '+' : 'O';

    ctx.beginPath();
    ctx.moveTo(cx, cy - hh);
    ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx - hw, cy);
    ctx.closePath();
    ctx.fillStyle = cardFill();
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = isSelected ? THEME.cobalt : col;
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.font = sf(`700 18px ${THEME.fontTitle}`);
    ctx.fillStyle = col;
    ctx.textAlign = 'center';
    ctx.fillText(sym, cx, cy + 6);

    const gName = el.name.trim();
    const gLow = gName.toLowerCase();
    if (
      gName &&
      gLow !== 'x' &&
      gLow !== '+' &&
      gLow !== 'o' &&
      gLow !== 'gateway' &&
      gLow !== 'exclusive' &&
      gLow !== 'parallel' &&
      gLow !== 'inclusive'
    ) {
      drawLabelPill(ctx, gName, cx, y + h + 6, textSec, light, 150);
    }
  } else if (kind.type === 'data_store') {
    const cx = x + w * 0.5;
    const rx = w * 0.5;
    const ry = 9;
    ctx.beginPath();
    ctx.moveTo(x, y + ry);
    ctx.lineTo(x, y + h - ry);
    ctx.ellipse(cx, y + h - ry, rx, ry, 0, Math.PI, 0, true);
    ctx.lineTo(x + w, y + ry);
    ctx.closePath();
    ctx.fillStyle = cardFill();
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = border;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.shadowColor = 'transparent';

    ctx.beginPath();
    ctx.ellipse(cx, y + ry, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = light ? '#F8FAFC' : THEME.cardTop;
    ctx.fill();
    ctx.stroke();

    drawLabelPill(ctx, el.name, cx, y + h + 6, textSec, light, 150);
  } else if (kind.type === 'ep_process') {
    const tip = 26;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w - tip, y);
    ctx.lineTo(x + w, y + h * 0.5);
    ctx.lineTo(x + w - tip, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fillStyle = cardFill();
    ctx.fill();
    ctx.lineWidth = isSelected ? 2.2 : 1.7;
    ctx.strokeStyle = isSelected ? THEME.cobalt : THEME.cobalt;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.shadowColor = 'transparent';

    ctx.save();
    ctx.clip();
    const cx = x + (w - tip * 0.5) * 0.5;
    ctx.font = sf(`400 11px ${THEME.fontUi}`);
    ctx.fillStyle = THEME.cyan;
    ctx.textAlign = 'center';
    ctx.fillText('<<process>>', cx, y + 22);
    ctx.font = sf(`600 15px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    drawWrappedText(
      ctx,
      el.name.toUpperCase(),
      cx,
      y + 14 + h * 0.5,
      Math.max(40, w - 48),
      18,
      Math.max(1, Math.floor((h - 34) / 18)),
    );
    ctx.restore();
  } else if (kind.type === 'ep_resource') {
    const rk = kind.data.resource_kind;
    const isRule = kind.data.is_rule;
    const accent = isRule
      ? THEME.violet
      : rk === 'information'
        ? THEME.cyan
        : rk === 'physical'
          ? THEME.amber
          : THEME.cobalt;
    const stereo = isRule ? 'information' : rk;

    drawRoundedRect(ctx, x, y, w, h, 8);
    ctx.fillStyle = cardFill();
    ctx.fill();
    ctx.lineWidth = isSelected ? 1.8 : 1.1;
    ctx.strokeStyle = border;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.shadowColor = 'transparent';

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 8);
    ctx.clip();
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, w, 3);

    ctx.font = sf(`400 11px ${THEME.fontUi}`);
    ctx.fillStyle = textMuted;
    ctx.textAlign = 'center';
    ctx.fillText(`<<${stereo}>>`, x + w * 0.5, y + 22);
    ctx.font = sf(`600 14px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    drawWrappedText(
      ctx,
      el.name.toUpperCase(),
      x + w * 0.5,
      y + 14 + h * 0.5,
      Math.max(40, w - 24),
      16,
      Math.max(1, Math.floor((h - 32) / 16)),
    );
    ctx.restore();
  } else if (kind.type === 'ep_goal') {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    drawCloudPath(ctx, x, y, w, h);
    ctx.fillStyle = cardFill();
    ctx.fill();
    if (style.dashed) ctx.setLineDash([6, 4]);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = isSelected || style.borderColor ? 2 : 1.7;
    ctx.strokeStyle = style.borderColor ?? (isSelected ? THEME.cobalt : THEME.emerald);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.shadowColor = 'transparent';

    ctx.font = sf(`400 11px ${THEME.fontUi}`);
    ctx.fillStyle = THEME.emerald;
    ctx.textAlign = 'center';
    ctx.fillText('<<goal>>', cx, cy - 10);
    ctx.font = sf(`600 13.5px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    drawWrappedText(
      ctx,
      el.name.toUpperCase(),
      cx,
      cy + 12,
      Math.max(40, w - 58),
      16,
      Math.max(1, Math.floor((h - 32) / 16)),
    );
  } else if (kind.type === 'activity_initial' || kind.type === 'state_initial') {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const r = Math.min(w, h) * 0.44;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = style.borderColor ?? (isSelected ? THEME.cobalt : customAccent ?? textPrim);
    ctx.fill();
  } else if (kind.type === 'activity_final' || kind.type === 'state_final') {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const r = Math.min(w, h) * 0.46;
    const col = style.borderColor ?? (isSelected ? THEME.cobalt : customAccent ?? textPrim);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = light ? '#FFFFFF' : THEME.cardTop;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = col;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.56, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
  } else if (kind.type === 'activity_action') {
    const accent = style.borderColor ?? (isSelected ? THEME.cobalt : customAccent ?? THEME.cobalt);
    drawRoundedRect(ctx, x, y, w, h, Math.min(18, h * 0.34));
    ctx.fillStyle = cardFill();
    ctx.fill();
    ctx.lineWidth = isSelected || style.borderColor ? 2 : 1.4;
    ctx.strokeStyle = accent;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.font = sf(`600 13px ${THEME.fontUi}`);
    ctx.fillStyle = textPrim;
    ctx.textAlign = 'center';
    drawWrappedText(ctx, el.name, x + w * 0.5, y + h * 0.5, Math.max(40, w - 24), 16, Math.max(1, Math.floor((h - 16) / 16)));
  } else if (kind.type === 'activity_decision' || kind.type === 'choice_pseudo') {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const hw = w * 0.5;
    const hh = h * 0.5;
    const col = style.borderColor ?? (isSelected ? THEME.cobalt : customAccent ?? THEME.violet);
    ctx.beginPath();
    ctx.moveTo(cx, cy - hh);
    ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx - hw, cy);
    ctx.closePath();
    ctx.fillStyle = cardFill();
    ctx.fill();
    ctx.lineWidth = 1.9;
    ctx.strokeStyle = col;
    ctx.stroke();
    ctx.shadowBlur = 0;
    const low = el.name.trim().toLowerCase();
    if (el.name.trim() && low !== 'decision' && low !== 'choice' && low !== 'merge') {
      drawLabelPill(ctx, el.name, cx, y + h + 6, textSec, light, 150);
    }
  } else if (kind.type === 'activity_fork') {
    drawRoundedRect(ctx, x, y, w, h, 3);
    ctx.fillStyle = style.borderColor ?? (isSelected ? THEME.cobalt : customAccent ?? (light ? '#1E293B' : '#E2E8F0'));
    ctx.fill();
  } else if (kind.type === 'state_node') {
    const accent = style.borderColor ?? (isSelected ? THEME.cobalt : customAccent ?? THEME.cobalt);
    drawRoundedRect(ctx, x, y, w, h, 12);
    ctx.fillStyle = cardFill();
    ctx.fill();
    ctx.lineWidth = isSelected || style.borderColor ? 2 : 1.4;
    ctx.strokeStyle = accent;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.font = sf(`600 14px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    ctx.textAlign = 'center';
    drawTruncatedText(ctx, el.name, x + w * 0.5, y + 23, w - 20);
    ctx.strokeStyle = divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y + 32);
    ctx.lineTo(x + w, y + 32);
    ctx.stroke();
    ctx.font = sf(`400 11px ${THEME.fontMono}`);
    ctx.fillStyle = textSec;
    ctx.textAlign = 'left';
    let sy = y + 50;
    const rows: string[] = [];
    if (kind.data.entry_action?.trim()) rows.push(`entry / ${kind.data.entry_action.trim()}`);
    if (kind.data.do_activity?.trim()) rows.push(`do / ${kind.data.do_activity.trim()}`);
    if (kind.data.exit_action?.trim()) rows.push(`exit / ${kind.data.exit_action.trim()}`);
    for (const r of rows) {
      if (sy > y + h - 8) break;
      drawTruncatedText(ctx, r, x + 12, sy, w - 24);
      sy += 17;
    }
  } else if (kind.type === 'component') {
    const accent = style.borderColor ?? (isSelected ? THEME.cobalt : customAccent ?? THEME.cyan);
    drawRoundedRect(ctx, x, y, w, h, 6);
    ctx.fillStyle = cardFill();
    ctx.fill();
    ctx.lineWidth = isSelected || style.borderColor ? 2 : 1.3;
    ctx.strokeStyle = accent;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // UML 2.5 component symbol top-right
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.fillStyle = light ? '#FFFFFF' : THEME.cardTop;
    ctx.lineWidth = 1.25;
    ctx.strokeRect(x + w - 22, y + 10, 12, 14);
    ctx.fillRect(x + w - 25, y + 12.5, 6, 3.5);
    ctx.strokeRect(x + w - 25, y + 12.5, 6, 3.5);
    ctx.fillRect(x + w - 25, y + 18.5, 6, 3.5);
    ctx.strokeRect(x + w - 25, y + 18.5, 6, 3.5);
    ctx.restore();

    ctx.font = sf(`400 10.5px ${THEME.fontUi}`);
    ctx.fillStyle = THEME.cyan;
    ctx.textAlign = 'center';
    ctx.fillText(`<<${el.stereotype?.trim() || 'component'}>>`, x + w * 0.5, y + 24);
    ctx.font = sf(`600 14px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    drawWrappedText(ctx, el.name, x + w * 0.5, y + 48, Math.max(40, w - 32), 16, 2);
  } else if (kind.type === 'artifact_node') {
    const accent = style.borderColor ?? (isSelected ? THEME.cobalt : customAccent ?? THEME.amber);
    const fold = 12;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w - fold, y);
    ctx.lineTo(x + w, y + fold);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fillStyle = cardFill();
    ctx.fill();
    ctx.lineWidth = isSelected || style.borderColor ? 2 : 1.3;
    ctx.strokeStyle = accent;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(x + w - fold, y);
    ctx.lineTo(x + w - fold, y + fold);
    ctx.lineTo(x + w, y + fold);
    ctx.stroke();

    ctx.font = sf(`400 10.5px ${THEME.fontUi}`);
    ctx.fillStyle = textMuted;
    ctx.textAlign = 'center';
    ctx.fillText(`<<${el.stereotype?.trim() || 'artifact'}>>`, x + w * 0.5, y + 24);
    ctx.font = sf(`600 14px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    drawTruncatedText(ctx, el.name, x + w * 0.5, y + 46, w - 24);
  } else if (kind.type === 'deployment_node') {
    const d = 9;
    const accent = style.borderColor ?? (isSelected ? THEME.cobalt : customAccent ?? THEME.emerald);
    ctx.beginPath();
    ctx.moveTo(x, y + d);
    ctx.lineTo(x + d, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h - d);
    ctx.lineTo(x + w - d, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fillStyle = light ? 'rgba(241, 245, 249, 0.7)' : 'rgba(17, 22, 32, 0.62)';
    ctx.fill();
    ctx.lineWidth = isSelected || style.borderColor ? 2 : 1.3;
    ctx.strokeStyle = accent;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(x, y + d);
    ctx.lineTo(x + w - d, y + d);
    ctx.lineTo(x + w, y);
    ctx.moveTo(x + w - d, y + d);
    ctx.lineTo(x + w - d, y + h);
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = sf(`600 13.5px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    ctx.textAlign = 'left';
    drawTruncatedText(ctx, `<<${el.stereotype?.trim() || 'node'}>> ${el.name}`, x + 12, y + d + 20, w - 28);
  } else if (kind.type === 'archimate') {
    drawArchiMateNode(ctx, node, el, kind.data.concept, style, isSelected, light);
  } else if (kind.type === 'sketch_sticky') {
    const colorKey = kind.data.color ?? 'amber';
    const stickyColors: Record<string, { bg: string; bgLight: string; accent: string }> = {
      amber: { bg: '#262012', bgLight: '#FEF3C7', accent: THEME.amber },
      cyan: { bg: '#102432', bgLight: '#CFFAFE', accent: THEME.cyan },
      emerald: { bg: '#112620', bgLight: '#D1FAE5', accent: THEME.emerald },
      violet: { bg: '#1F1833', bgLight: '#EDE9FE', accent: THEME.violet },
      rose: { bg: '#2B151D', bgLight: '#FFE4E6', accent: THEME.coral },
    };
    const sc = stickyColors[colorKey] ?? stickyColors.amber!;
    const fold = 15;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w - fold, y);
    ctx.lineTo(x + w, y + fold);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fillStyle = light ? sc.bgLight : sc.bg;
    ctx.fill();
    ctx.lineWidth = isSelected || style.borderColor ? 2 : 1.3;
    ctx.strokeStyle = style.borderColor ?? sc.accent;
    ctx.stroke();

    // Dog-ear fold corner
    ctx.beginPath();
    ctx.moveTo(x + w - fold, y);
    ctx.lineTo(x + w - fold, y + fold);
    ctx.lineTo(x + w, y + fold);
    ctx.closePath();
    ctx.fillStyle = sc.accent;
    ctx.globalAlpha = (style.opacity ?? 1) * 0.28;
    ctx.fill();
    ctx.globalAlpha = style.opacity ?? 1;

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.shadowColor = 'transparent';
    ctx.font = sf(`600 13.5px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    ctx.textAlign = 'left';
    drawTruncatedText(ctx, el.name, x + 12, y + 23, Math.max(40, w - 32));
    if (el.documentation.trim()) {
      ctx.font = sf(`400 11.5px ${THEME.fontUi}`);
      ctx.fillStyle = textSec;
      const lines = wrapTextLines(ctx, el.documentation, Math.max(40, w - 24), Math.floor((h - 42) / 16));
      lines.forEach((ln, idx) => ctx.fillText(ln, x + 12, y + 43 + idx * 16));
    }
  } else if (kind.type === 'sketch_group') {
    const tabW = Math.min(220, Math.max(110, w * 0.36));
    const tabH = 22;
    ctx.beginPath();
    ctx.roundRect(x, y, tabW, tabH, [5, 5, 0, 0]);
    ctx.fillStyle = light ? 'rgba(241, 245, 249, 0.8)' : 'rgba(17, 22, 32, 0.82)';
    ctx.fill();
    ctx.lineWidth = isSelected || style.borderColor ? 1.8 : 1.2;
    ctx.strokeStyle = style.dropHighlight ? THEME.cobalt : border;
    ctx.setLineDash([5, 3]);
    ctx.stroke();

    drawRoundedRect(ctx, x, y + tabH, w, Math.max(24, h - tabH), 6);
    ctx.fillStyle = light ? 'rgba(248, 250, 252, 0.55)' : 'rgba(15, 19, 28, 0.42)';
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.shadowColor = 'transparent';
    ctx.font = sf(`600 12px ${THEME.fontTitle}`);
    ctx.fillStyle = textSec;
    ctx.textAlign = 'left';
    drawTruncatedText(ctx, el.name.toUpperCase(), x + 10, y + 15, tabW - 18);
  }

  if (style.dropHighlight) {
    ctx.save();
    drawRoundedRect(ctx, x - 4, y - 4, w + 8, h + 8, 10);
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = THEME.cyan;
    ctx.stroke();
    ctx.restore();
  }

  // Attribution / Git Diff Badge above card
  if (style.badgeText && !light) {
    ctx.font = sf(`600 10px ${THEME.fontUi}`);
    const bw = ctx.measureText(style.badgeText).width + 16;
    const bh = 20;
    const bx = x + 4;
    const by = y - 26;
    drawRoundedRect(ctx, bx, by, bw, bh, 5);
    ctx.fillStyle = style.badgeColor ?? THEME.cobalt;
    ctx.fill();
    ctx.fillStyle = '#0B0D12';
    ctx.textAlign = 'left';
    ctx.fillText(style.badgeText, bx + 8, by + 14);
  }

  ctx.restore();
}

function drawArchiMateNode(
  ctx: CanvasRenderingContext2D,
  node: DiagramNode,
  el: Element,
  concept: ArchiConcept,
  style: NodeVisualStyle,
  isSelected: boolean,
  light: boolean,
): void {
  const { x, y, width: w, height: h } = node;
  const effectiveStyle: ArchimateColorStyle = light
    ? 'archi_classic'
    : (style.archimateColorStyle ?? 'nodus_dark');
  const pal = getArchiConceptColors(concept, effectiveStyle);
  const shapeStyle = getArchiShapeStyle(concept);
  const meta = ARCHI_CONCEPT_MAP[concept];

  if (shapeStyle === 'junction') {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const r = Math.max(8, Math.min(w, h) * 0.44);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle =
      concept === 'and_junction'
        ? pal.isClassic
          ? '#0F172A'
          : '#E2E8F0'
        : pal.isClassic
          ? '#FFFFFF'
          : '#0B0D12';
    ctx.fill();
    ctx.lineWidth = isSelected || style.borderColor ? 2.2 : 1.8;
    ctx.strokeStyle = style.borderColor ?? (isSelected ? THEME.cobalt : pal.isClassic ? '#0F172A' : '#E2E8F0');
    ctx.stroke();
    return;
  }

  const strokeColor = style.dropHighlight
    ? THEME.cyan
    : style.borderColor ?? (isSelected ? THEME.cobalt : node.accent_override?.trim() || pal.border);
  const lineW = isSelected || style.borderColor || style.dropHighlight ? 2 : 1.3;
  const isContainerHeader =
    Boolean(style.isContainerParent) ||
    Boolean(meta.containerLike && (w >= 230 || h >= 120));

  const fillBg = (): string | CanvasGradient => {
    if (pal.isClassic) return pal.fillTop;
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, pal.fillTop);
    g.addColorStop(1, pal.fillBot);
    return g;
  };

  if (shapeStyle === 'grouping') {
    const tabW = Math.min(220, Math.max(115, w * 0.42));
    const tabH = 22;
    ctx.beginPath();
    ctx.roundRect(x, y, tabW, tabH, [4, 4, 0, 0]);
    ctx.fillStyle = fillBg();
    ctx.globalAlpha = (style.opacity ?? 1) * (pal.isClassic ? 0.92 : 0.78);
    ctx.fill();
    ctx.lineWidth = lineW;
    ctx.strokeStyle = strokeColor;
    ctx.setLineDash([5, 3]);
    ctx.stroke();

    drawRoundedRect(ctx, x, y + tabH, w, Math.max(24, h - tabH), 4);
    ctx.globalAlpha = (style.opacity ?? 1) * (isContainerHeader ? (pal.isClassic ? 0.55 : 0.36) : 0.85);
    ctx.fill();
    ctx.globalAlpha = style.opacity ?? 1;
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.shadowColor = 'transparent';
    ctx.font = sf(`600 12.5px ${THEME.fontTitle}`);
    ctx.fillStyle = pal.textPrimary;
    ctx.textAlign = 'left';
    drawTruncatedText(ctx, el.name, x + 10, y + 15, tabW - 22);
    drawArchiConceptGlyph(ctx, concept, x + w - 16, y + 32, pal.accent, pal.isClassic);
    return;
  }

  if (style.dashed) ctx.setLineDash([6, 4]);
  const baseAlpha = (style.opacity ?? 1) * (isContainerHeader && !pal.isClassic ? 0.72 : 1);

  if (shapeStyle === 'cloud') {
    drawCloudPath(ctx, x, y, w, h);
    ctx.fillStyle = fillBg();
    ctx.globalAlpha = baseAlpha;
    ctx.fill();
    ctx.globalAlpha = style.opacity ?? 1;
    ctx.lineWidth = lineW;
    ctx.strokeStyle = strokeColor;
    ctx.stroke();
  } else if (shapeStyle === 'oval') {
    ctx.beginPath();
    ctx.ellipse(x + w * 0.5, y + h * 0.5, w * 0.5, h * 0.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = fillBg();
    ctx.globalAlpha = baseAlpha;
    ctx.fill();
    ctx.globalAlpha = style.opacity ?? 1;
    ctx.lineWidth = lineW;
    ctx.strokeStyle = strokeColor;
    ctx.stroke();
  } else if (shapeStyle === 'chamfer') {
    const c = 8;
    ctx.beginPath();
    ctx.moveTo(x + c, y);
    ctx.lineTo(x + w - c, y);
    ctx.lineTo(x + w, y + c);
    ctx.lineTo(x + w, y + h - c);
    ctx.lineTo(x + w - c, y + h);
    ctx.lineTo(x + c, y + h);
    ctx.lineTo(x, y + h - c);
    ctx.lineTo(x, y + c);
    ctx.closePath();
    ctx.fillStyle = fillBg();
    ctx.globalAlpha = baseAlpha;
    ctx.fill();
    ctx.globalAlpha = style.opacity ?? 1;
    ctx.lineWidth = lineW;
    ctx.strokeStyle = strokeColor;
    ctx.stroke();
  } else if (shapeStyle === 'cube3d') {
    const d = 7;
    ctx.beginPath();
    ctx.moveTo(x, y + d);
    ctx.lineTo(x + d, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h - d);
    ctx.lineTo(x + w - d, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fillStyle = fillBg();
    ctx.globalAlpha = baseAlpha;
    ctx.fill();
    ctx.globalAlpha = style.opacity ?? 1;
    ctx.lineWidth = lineW;
    ctx.strokeStyle = strokeColor;
    ctx.stroke();

    // Subtle shading on top & right bevel faces
    ctx.save();
    ctx.fillStyle = pal.isClassic ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.06)';
    ctx.beginPath();
    ctx.moveTo(x, y + d);
    ctx.lineTo(x + d, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w - d, y + d);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + w - d, y + d);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h - d);
    ctx.lineTo(x + w - d, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(x, y + d);
    ctx.lineTo(x + w - d, y + d);
    ctx.lineTo(x + w, y);
    ctx.moveTo(x + w - d, y + d);
    ctx.lineTo(x + w - d, y + h);
    ctx.lineWidth = 1;
    ctx.strokeStyle = strokeColor;
    ctx.stroke();
  } else if (shapeStyle === 'wavy_doc') {
    const wy = y + h - 7;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, wy);
    ctx.quadraticCurveTo(x + w * 0.75, wy + 8, x + w * 0.5, wy);
    ctx.quadraticCurveTo(x + w * 0.25, wy - 8, x, wy);
    ctx.closePath();
    ctx.fillStyle = fillBg();
    ctx.globalAlpha = baseAlpha;
    ctx.fill();
    ctx.globalAlpha = style.opacity ?? 1;
    ctx.lineWidth = lineW;
    ctx.strokeStyle = strokeColor;
    ctx.stroke();
  } else if (shapeStyle === 'dog_ear') {
    const fold = 12;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w - fold, y);
    ctx.lineTo(x + w, y + fold);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fillStyle = fillBg();
    ctx.globalAlpha = baseAlpha;
    ctx.fill();
    ctx.globalAlpha = style.opacity ?? 1;
    ctx.lineWidth = lineW;
    ctx.strokeStyle = strokeColor;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + w - fold, y);
    ctx.lineTo(x + w - fold, y + fold);
    ctx.lineTo(x + w, y + fold);
    ctx.lineWidth = 1;
    ctx.stroke();
  } else {
    const r = shapeStyle === 'pill' ? Math.min(22, h * 0.45) : shapeStyle === 'rounded' ? 10 : 1.5;
    drawRoundedRect(ctx, x, y, w, h, r);
    ctx.fillStyle = fillBg();
    ctx.globalAlpha = baseAlpha;
    ctx.fill();
    ctx.globalAlpha = style.opacity ?? 1;
    ctx.lineWidth = lineW;
    ctx.strokeStyle = strokeColor;
    ctx.stroke();

    if (shapeStyle === 'top_band') {
      ctx.beginPath();
      ctx.moveTo(x, y + 11);
      ctx.lineTo(x + w, y + 11);
      ctx.lineWidth = 1;
      ctx.stroke();
    } else if (shapeStyle === 'top_bottom_band') {
      ctx.beginPath();
      ctx.moveTo(x, y + 10);
      ctx.lineTo(x + w, y + 10);
      ctx.moveTo(x, y + h - 10);
      ctx.lineTo(x + w, y + h - 10);
      ctx.lineWidth = 1;
      ctx.stroke();
    } else if (shapeStyle === 'half_top_band') {
      ctx.beginPath();
      ctx.moveTo(x, y + 10);
      ctx.lineTo(x + w * 0.5, y + 10);
      ctx.lineTo(x + w * 0.5, y);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);

  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.shadowColor = 'transparent';

  const glyphX =
    shapeStyle === 'cube3d'
      ? x + w - 21
      : shapeStyle === 'dog_ear'
        ? x + w - 22
        : shapeStyle === 'cloud'
          ? x + w - 28
          : shapeStyle === 'oval'
            ? x + w - 26
            : x + w - 16;
  const glyphY =
    shapeStyle === 'cube3d'
      ? y + 16
      : shapeStyle === 'top_band' || shapeStyle === 'top_bottom_band' || shapeStyle === 'half_top_band'
        ? y + 18
        : y + 13;

  drawArchiConceptGlyph(ctx, concept, glyphX, glyphY, pal.accent, pal.isClassic);

  const customStereo = el.stereotype?.trim() ? `<<${el.stereotype.trim()}>>` : null;
  if (isContainerHeader) {
    const startY = shapeStyle === 'cube3d' ? y + 22 : y + 19;
    if (customStereo) {
      ctx.font = sf(`500 10px ${THEME.fontUi}`);
      ctx.fillStyle = pal.badgeText;
      ctx.textAlign = 'left';
      drawTruncatedText(ctx, customStereo, x + 12, startY, Math.max(40, w - 48));
      ctx.font = sf(`600 13.5px ${THEME.fontTitle}`);
      ctx.fillStyle = pal.textPrimary;
      drawTruncatedText(ctx, el.name, x + 12, startY + 15, Math.max(40, w - 48));
    } else {
      ctx.font = sf(`600 13.5px ${THEME.fontTitle}`);
      ctx.fillStyle = pal.textPrimary;
      ctx.textAlign = 'left';
      drawTruncatedText(ctx, el.name, x + 12, startY + 4, Math.max(40, w - 48));
    }
  } else if (customStereo) {
    const cy = y + h * 0.5;
    ctx.font = sf(`500 10px ${THEME.fontUi}`);
    ctx.fillStyle = pal.badgeText;
    ctx.textAlign = 'center';
    drawTruncatedText(ctx, customStereo, x + w * 0.5, cy - 8, Math.max(40, w - 36));
    ctx.font = sf(`600 13px ${THEME.fontTitle}`);
    ctx.fillStyle = pal.textPrimary;
    drawWrappedText(
      ctx,
      el.name,
      x + w * 0.5,
      cy + 9,
      Math.max(44, w - 28),
      15,
      Math.max(1, Math.min(3, Math.floor((h - 24) / 15))),
    );
  } else {
    ctx.font = sf(`600 13px ${THEME.fontTitle}`);
    ctx.fillStyle = pal.textPrimary;
    ctx.textAlign = 'center';
    const textPadX = shapeStyle === 'oval' || shapeStyle === 'cloud' ? 44 : 26;
    const midY =
      shapeStyle === 'top_band' || shapeStyle === 'half_top_band'
        ? y + 6 + (h - 6) * 0.5
        : y + h * 0.5;
    drawWrappedText(
      ctx,
      el.name,
      x + w * 0.5,
      midY,
      Math.max(44, w - textPadX),
      15.5,
      Math.max(1, Math.min(3, Math.floor((h - 14) / 16))),
    );
  }
}

function drawArchiConceptGlyph(
  ctx: CanvasRenderingContext2D,
  concept: ArchiConcept,
  gx: number,
  gy: number,
  accent: string,
  classic: boolean,
): void {
  ctx.save();
  const col = classic ? '#334155' : accent;
  ctx.strokeStyle = col;
  ctx.fillStyle = col;
  ctx.lineWidth = 1.15;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (concept === 'business_actor') {
    ctx.beginPath();
    ctx.arc(gx, gy - 2, 2.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(gx, gy + 0.5);
    ctx.lineTo(gx, gy + 5.5);
    ctx.moveTo(gx - 3, gy + 2.2);
    ctx.lineTo(gx + 3, gy + 2.2);
    ctx.moveTo(gx, gy + 5.5);
    ctx.lineTo(gx - 2.4, gy + 8.4);
    ctx.moveTo(gx, gy + 5.5);
    ctx.lineTo(gx + 2.4, gy + 8.4);
    ctx.stroke();
  } else if (concept === 'business_role' || concept === 'stakeholder') {
    ctx.beginPath();
    ctx.roundRect(gx - 6, gy - 1.5, 11, 6, 3);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(gx + 3.2, gy + 1.5, 1.5, 3, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (
    concept === 'business_collaboration' ||
    concept === 'application_collaboration' ||
    concept === 'technology_collaboration'
  ) {
    ctx.beginPath();
    ctx.arc(gx - 2.2, gy + 1.5, 3.3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gx + 1.8, gy + 1.5, 3.3, 0, Math.PI * 2);
    ctx.stroke();
  } else if (
    concept === 'business_interface' ||
    concept === 'application_interface' ||
    concept === 'technology_interface'
  ) {
    ctx.beginPath();
    ctx.moveTo(gx - 6, gy + 1.5);
    ctx.lineTo(gx - 1.5, gy + 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gx + 1.8, gy + 1.5, 3.2, 0, Math.PI * 2);
    ctx.stroke();
  } else if (
    concept === 'business_process' ||
    concept === 'application_process' ||
    concept === 'technology_process'
  ) {
    ctx.beginPath();
    ctx.moveTo(gx - 6, gy);
    ctx.lineTo(gx + 0.5, gy);
    ctx.lineTo(gx + 0.5, gy - 2.2);
    ctx.lineTo(gx + 5, gy + 1.5);
    ctx.lineTo(gx + 0.5, gy + 5.2);
    ctx.lineTo(gx + 0.5, gy + 3);
    ctx.lineTo(gx - 6, gy + 3);
    ctx.closePath();
    ctx.stroke();
  } else if (
    concept === 'business_function' ||
    concept === 'application_function' ||
    concept === 'technology_function'
  ) {
    ctx.beginPath();
    ctx.moveTo(gx - 4.5, gy + 5.5);
    ctx.lineTo(gx - 4.5, gy - 0.5);
    ctx.lineTo(gx, gy - 3.2);
    ctx.lineTo(gx + 4.5, gy - 0.5);
    ctx.lineTo(gx + 4.5, gy + 5.5);
    ctx.lineTo(gx, gy + 2.8);
    ctx.closePath();
    ctx.stroke();
  } else if (
    concept === 'business_interaction' ||
    concept === 'application_interaction' ||
    concept === 'technology_interaction'
  ) {
    ctx.beginPath();
    ctx.arc(gx - 1, gy + 1.5, 3.8, Math.PI * 0.5, Math.PI * 1.5);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gx + 1, gy + 1.5, 3.8, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.closePath();
    ctx.stroke();
  } else if (
    concept === 'business_event' ||
    concept === 'application_event' ||
    concept === 'technology_event' ||
    concept === 'implementation_event'
  ) {
    ctx.beginPath();
    ctx.moveTo(gx - 6, gy - 1.5);
    ctx.lineTo(gx + 1, gy - 1.5);
    ctx.arc(gx + 1, gy + 1.5, 3, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(gx - 6, gy + 4.5);
    ctx.lineTo(gx - 3.6, gy + 1.5);
    ctx.closePath();
    ctx.stroke();
  } else if (
    concept === 'business_service' ||
    concept === 'application_service' ||
    concept === 'technology_service'
  ) {
    ctx.beginPath();
    ctx.roundRect(gx - 6, gy - 1.5, 11, 6, 3);
    ctx.stroke();
  } else if (concept === 'business_object' || concept === 'data_object') {
    ctx.strokeRect(gx - 5, gy - 2.5, 10, 9);
    ctx.beginPath();
    ctx.moveTo(gx - 5, gy + 0.2);
    ctx.lineTo(gx + 5, gy + 0.2);
    ctx.stroke();
  } else if (concept === 'contract') {
    ctx.strokeRect(gx - 5, gy - 2.5, 10, 9);
    ctx.beginPath();
    ctx.moveTo(gx - 5, gy + 0.2);
    ctx.lineTo(gx + 5, gy + 0.2);
    ctx.moveTo(gx - 5, gy + 3.8);
    ctx.lineTo(gx + 5, gy + 3.8);
    ctx.stroke();
  } else if (concept === 'representation' || concept === 'deliverable') {
    ctx.beginPath();
    ctx.moveTo(gx - 5, gy - 2.5);
    ctx.lineTo(gx + 5, gy - 2.5);
    ctx.lineTo(gx + 5, gy + 5);
    ctx.quadraticCurveTo(gx + 2.5, gy + 6.8, gx, gy + 5);
    ctx.quadraticCurveTo(gx - 2.5, gy + 3.2, gx - 5, gy + 5);
    ctx.closePath();
    ctx.stroke();
  } else if (concept === 'product') {
    ctx.strokeRect(gx - 5, gy - 2.5, 10, 9);
    ctx.beginPath();
    ctx.moveTo(gx - 5, gy + 0.5);
    ctx.lineTo(gx, gy + 0.5);
    ctx.lineTo(gx, gy - 2.5);
    ctx.stroke();
  } else if (concept === 'application_component') {
    ctx.strokeRect(gx - 3.5, gy - 2.5, 8.5, 9.5);
    ctx.fillRect(gx - 5.5, gy - 0.5, 3.5, 2);
    ctx.fillRect(gx - 5.5, gy + 3.2, 3.5, 2);
  } else if (concept === 'node') {
    ctx.beginPath();
    ctx.moveTo(gx - 5, gy + 0.5);
    ctx.lineTo(gx - 2.5, gy - 2);
    ctx.lineTo(gx + 5, gy - 2);
    ctx.lineTo(gx + 5, gy + 4.5);
    ctx.lineTo(gx + 2.5, gy + 7);
    ctx.lineTo(gx - 5, gy + 7);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(gx - 5, gy + 0.5);
    ctx.lineTo(gx + 2.5, gy + 0.5);
    ctx.lineTo(gx + 5, gy - 2);
    ctx.moveTo(gx + 2.5, gy + 0.5);
    ctx.lineTo(gx + 2.5, gy + 7);
    ctx.stroke();
  } else if (concept === 'device') {
    ctx.strokeRect(gx - 5.5, gy - 2.5, 11, 6.8);
    ctx.beginPath();
    ctx.moveTo(gx - 3.5, gy + 6.8);
    ctx.lineTo(gx + 3.5, gy + 6.8);
    ctx.moveTo(gx - 1.5, gy + 4.3);
    ctx.lineTo(gx - 3.2, gy + 6.8);
    ctx.moveTo(gx + 1.5, gy + 4.3);
    ctx.lineTo(gx + 3.2, gy + 6.8);
    ctx.stroke();
  } else if (concept === 'system_software') {
    ctx.beginPath();
    ctx.arc(gx + 1.5, gy + 0.5, 3.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gx - 1.5, gy + 3.2, 3.2, 0, Math.PI * 2);
    ctx.stroke();
  } else if (concept === 'path' || concept === 'distribution_network') {
    ctx.beginPath();
    if (concept === 'path') ctx.setLineDash([2, 1.5]);
    ctx.moveTo(gx - 3.5, gy + 1.5);
    ctx.lineTo(gx + 3.5, gy + 1.5);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(gx - 2.5, gy - 0.8);
    ctx.lineTo(gx - 5.5, gy + 1.5);
    ctx.lineTo(gx - 2.5, gy + 3.8);
    ctx.moveTo(gx + 2.5, gy - 0.8);
    ctx.lineTo(gx + 5.5, gy + 1.5);
    ctx.lineTo(gx + 2.5, gy + 3.8);
    ctx.stroke();
  } else if (concept === 'communication_network') {
    for (const [cx, cy] of [
      [gx - 3.5, gy - 1.5],
      [gx + 3.5, gy - 1.5],
      [gx - 3.5, gy + 4.5],
      [gx + 3.5, gy + 4.5],
    ] as const) {
      ctx.beginPath();
      ctx.arc(cx, cy, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(gx - 3.5, gy - 1.5);
    ctx.lineTo(gx + 3.5, gy - 1.5);
    ctx.lineTo(gx + 2.5, gy + 4.5);
    ctx.lineTo(gx - 3.5, gy + 4.5);
    ctx.closePath();
    ctx.stroke();
  } else if (concept === 'artifact') {
    ctx.beginPath();
    ctx.moveTo(gx - 4.5, gy - 2.5);
    ctx.lineTo(gx + 1.5, gy - 2.5);
    ctx.lineTo(gx + 4.5, gy + 0.5);
    ctx.lineTo(gx + 4.5, gy + 6.5);
    ctx.lineTo(gx - 4.5, gy + 6.5);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(gx + 1.5, gy - 2.5);
    ctx.lineTo(gx + 1.5, gy + 0.5);
    ctx.lineTo(gx + 4.5, gy + 0.5);
    ctx.stroke();
  } else if (concept === 'equipment') {
    ctx.beginPath();
    ctx.arc(gx, gy + 1.8, 2.8, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(gx + Math.cos(a) * 3.1, gy + 1.8 + Math.sin(a) * 3.1);
      ctx.lineTo(gx + Math.cos(a) * 4.8, gy + 1.8 + Math.sin(a) * 4.8);
      ctx.stroke();
    }
  } else if (concept === 'facility') {
    ctx.beginPath();
    ctx.moveTo(gx - 5, gy + 6);
    ctx.lineTo(gx - 5, gy + 0.5);
    ctx.lineTo(gx - 1.8, gy + 2.2);
    ctx.lineTo(gx - 1.8, gy + 0.5);
    ctx.lineTo(gx + 1.4, gy + 2.2);
    ctx.lineTo(gx + 1.4, gy - 2.5);
    ctx.lineTo(gx + 4.8, gy - 2.5);
    ctx.lineTo(gx + 4.8, gy + 6);
    ctx.closePath();
    ctx.stroke();
  } else if (concept === 'material') {
    ctx.beginPath();
    ctx.moveTo(gx - 3, gy - 2.2);
    ctx.lineTo(gx + 3, gy - 2.2);
    ctx.lineTo(gx + 5.2, gy + 1.8);
    ctx.lineTo(gx + 3, gy + 5.8);
    ctx.lineTo(gx - 3, gy + 5.8);
    ctx.lineTo(gx - 5.2, gy + 1.8);
    ctx.closePath();
    ctx.stroke();
  } else if (concept === 'resource') {
    ctx.strokeRect(gx - 5.5, gy - 1.5, 11, 6.8);
    ctx.beginPath();
    ctx.moveTo(gx - 3, gy + 0.2);
    ctx.lineTo(gx - 3, gy + 3.6);
    ctx.moveTo(gx, gy + 0.2);
    ctx.lineTo(gx, gy + 3.6);
    ctx.moveTo(gx + 3, gy + 0.2);
    ctx.lineTo(gx + 3, gy + 3.6);
    ctx.stroke();
  } else if (concept === 'capability') {
    ctx.strokeRect(gx - 4.8, gy + 2.4, 3, 3);
    ctx.strokeRect(gx - 1.5, gy - 0.3, 3, 5.7);
    ctx.strokeRect(gx + 1.8, gy - 3, 3, 8.4);
  } else if (concept === 'value_stream') {
    ctx.beginPath();
    ctx.moveTo(gx - 5.5, gy - 1.5);
    ctx.lineTo(gx + 2, gy - 1.5);
    ctx.lineTo(gx + 5.5, gy + 1.8);
    ctx.lineTo(gx + 2, gy + 5.1);
    ctx.lineTo(gx - 5.5, gy + 5.1);
    ctx.lineTo(gx - 3, gy + 1.8);
    ctx.closePath();
    ctx.stroke();
  } else if (concept === 'course_of_action' || concept === 'outcome') {
    ctx.beginPath();
    ctx.arc(gx + 1.2, gy + 2.5, 3.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gx + 1.2, gy + 2.5, 1.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(gx - 4.5, gy - 2.5);
    ctx.lineTo(gx + 0.5, gy + 1.8);
    ctx.stroke();
  } else if (concept === 'driver') {
    ctx.beginPath();
    ctx.arc(gx, gy + 1.8, 3.8, 0, Math.PI * 2);
    ctx.moveTo(gx, gy - 3);
    ctx.lineTo(gx, gy + 6.6);
    ctx.moveTo(gx - 4.8, gy + 1.8);
    ctx.lineTo(gx + 4.8, gy + 1.8);
    ctx.stroke();
  } else if (concept === 'assessment') {
    ctx.beginPath();
    ctx.arc(gx - 1, gy + 0.5, 3.4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.lineWidth = 1.7;
    ctx.moveTo(gx + 1.5, gy + 3);
    ctx.lineTo(gx + 4.8, gy + 6.3);
    ctx.stroke();
  } else if (concept === 'goal') {
    ctx.beginPath();
    ctx.arc(gx, gy + 1.8, 4.6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gx, gy + 1.8, 2.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gx, gy + 1.8, 1, 0, Math.PI * 2);
    ctx.fill();
  } else if (concept === 'principle' || concept === 'requirement' || concept === 'constraint') {
    ctx.beginPath();
    ctx.moveTo(gx - 3, gy - 2);
    ctx.lineTo(gx + 3, gy - 2);
    ctx.lineTo(gx + 5, gy);
    ctx.lineTo(gx + 5, gy + 4);
    ctx.lineTo(gx + 3, gy + 6);
    ctx.lineTo(gx - 3, gy + 6);
    ctx.lineTo(gx - 5, gy + 4);
    ctx.lineTo(gx - 5, gy);
    ctx.closePath();
    ctx.stroke();
    if (concept === 'principle') {
      ctx.beginPath();
      ctx.moveTo(gx, gy - 0.5);
      ctx.lineTo(gx, gy + 2.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(gx, gy + 4.2, 0.7, 0, Math.PI * 2);
      ctx.fill();
    } else if (concept === 'constraint') {
      ctx.beginPath();
      ctx.moveTo(gx - 3, gy + 4.5);
      ctx.lineTo(gx + 3, gy - 0.5);
      ctx.stroke();
    }
  } else if (concept === 'meaning') {
    drawCloudPath(ctx, gx - 5.5, gy - 2.5, 11, 8.5);
    ctx.stroke();
  } else if (concept === 'value') {
    ctx.beginPath();
    ctx.ellipse(gx, gy + 1.8, 5.2, 3.2, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (concept === 'work_package') {
    ctx.beginPath();
    ctx.roundRect(gx - 5, gy - 1.5, 10, 6.8, 2.5);
    ctx.stroke();
  } else if (concept === 'plateau') {
    ctx.strokeRect(gx - 5, gy - 2.5, 7.5, 2.2);
    ctx.strokeRect(gx - 3.8, gy + 0.7, 7.5, 2.2);
    ctx.strokeRect(gx - 2.6, gy + 3.9, 7.5, 2.2);
  } else if (concept === 'gap') {
    ctx.beginPath();
    ctx.arc(gx, gy + 0.5, 3.2, 0, Math.PI * 2);
    ctx.moveTo(gx, gy + 3.7);
    ctx.lineTo(gx, gy + 6.4);
    ctx.moveTo(gx - 4.5, gy + 6.4);
    ctx.lineTo(gx + 4.5, gy + 6.4);
    ctx.stroke();
  } else if (concept === 'grouping') {
    ctx.setLineDash([2, 1.5]);
    ctx.strokeRect(gx - 5, gy - 1, 10, 7);
    ctx.setLineDash([]);
  } else if (concept === 'location') {
    ctx.beginPath();
    ctx.arc(gx, gy + 0.5, 3.2, Math.PI, 0);
    ctx.lineTo(gx, gy + 6.2);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gx, gy + 0.5, 1.1, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(gx, gy + 2, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawColoredSignature(
  ctx: CanvasRenderingContext2D,
  text: string,
  vis: Visibility,
  x: number,
  y: number,
  maxW: number,
  bodyColor: string,
  light: boolean,
): void {
  const head = text.slice(0, 1);
  const rest = text.slice(1);
  ctx.font = sf(`600 12px ${THEME.fontMono}`);
  ctx.fillStyle = visColor(vis, light);
  ctx.fillText(head, x, y);
  const hw = ctx.measureText(head).width;
  ctx.font = sf(`400 11.5px ${THEME.fontMono}`);
  ctx.fillStyle = bodyColor;
  drawTruncatedText(ctx, rest, x + hw, y, Math.max(20, maxW - hw));
}

export function drawEdge(
  ctx: CanvasRenderingContext2D,
  _diag: Diagram,
  edge: DiagramEdge,
  rel: Relation,
  srcNode: DiagramNode,
  dstNode: DiagramNode,
  colorOverride: string | undefined,
  opacity: number,
  isSelected: boolean,
  light = false,
  parallelOffset = 0,
): void {
  const isSeq =
    rel.kind === 'sync_message' ||
    rel.kind === 'async_message' ||
    rel.kind === 'return_message' ||
    rel.kind === 'create_message' ||
    rel.kind === 'destroy_message';
  const pts = computeEdgePolyline(srcNode, dstNode, edge, isSeq, parallelOffset);
  if (pts.length < 2) return;

  ctx.save();
  ctx.globalAlpha = opacity;
  const stroke = colorOverride ?? (isSelected ? THEME.cobalt : light ? '#475569' : THEME.edgeStroke);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = isSelected || colorOverride ? 2.1 : 1.5;

  const dotted = rel.kind === 'archi_access';
  const dashed =
    rel.kind === 'realization' ||
    rel.kind === 'dependency' ||
    rel.kind === 'note_link' ||
    rel.kind === 'include' ||
    rel.kind === 'extend' ||
    rel.kind === 'return_message' ||
    rel.kind === 'object_flow' ||
    rel.kind === 'message_flow' ||
    rel.kind === 'data_association' ||
    rel.kind === 'ep_achieve' ||
    rel.kind === 'archi_realization' ||
    rel.kind === 'archi_flow' ||
    rel.kind === 'archi_influence';

  if (dotted) ctx.setLineDash([2, 3]);
  else if (dashed) ctx.setLineDash([5, 4]);
  traceRoundedPolyline(ctx, pts, 6);
  ctx.stroke();
  ctx.setLineDash([]);

  const prev = pts[pts.length - 2]!;
  const tip = pts[pts.length - 1]!;
  const bgFill = light ? '#FFFFFF' : THEME.bg;
  drawArrowhead(ctx, prev, tip, rel, stroke, bgFill);

  if (
    rel.kind === 'aggregation' ||
    rel.kind === 'composition' ||
    rel.kind === 'archi_aggregation' ||
    rel.kind === 'archi_composition'
  ) {
    drawDiamond(
      ctx,
      pts[0]!,
      pts[1]!,
      rel.kind === 'composition' || rel.kind === 'archi_composition',
      stroke,
      bgFill,
    );
  } else if (rel.kind === 'archi_assignment' && pts.length >= 2) {
    ctx.beginPath();
    ctx.arc(pts[0]!.x, pts[0]!.y, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = stroke;
    ctx.fill();
  } else if (
    rel.kind === 'archi_access' &&
    (rel.access_type === 'read' || rel.access_type === 'read_write') &&
    pts.length >= 2
  ) {
    drawOpenArrow(ctx, pts[1]!, pts[0]!, stroke);
  }

  // Label pill
  const influenceTag =
    rel.kind === 'archi_influence' && rel.influence_strength?.trim()
      ? rel.influence_strength.trim()
      : '';
  const rawLbl = rel.label ?? rel.guard ?? '';
  const label = influenceTag && rawLbl ? `${rawLbl} (${influenceTag})` : rawLbl || influenceTag;
  if (label && label.trim().length > 0) {
    const mid = polylineMidpoint(pts);
    ctx.font = sf(`500 11px ${THEME.fontUi}`);
    const tw = ctx.measureText(label).width;
    const ly = isSeq ? mid.y - 11 : mid.y;
    drawRoundedRect(ctx, mid.x - tw * 0.5 - 6, ly - 11, tw + 12, 18, 4);
    ctx.fillStyle = light ? 'rgba(255,255,255,0.94)' : 'rgba(11, 13, 18, 0.94)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = light ? 'rgba(203, 213, 225, 0.85)' : 'rgba(35, 41, 56, 0.72)';
    ctx.stroke();
    ctx.fillStyle = colorOverride ?? (light ? '#334155' : THEME.textSecondary);
    ctx.textAlign = 'center';
    ctx.fillText(label, mid.x, ly + 2);
  }

  // Multiplicities
  if (rel.source_multiplicity && pts.length >= 2) {
    ctx.font = sf(`500 11px ${THEME.fontMono}`);
    ctx.fillStyle = light ? '#334155' : THEME.textSecondary;
    ctx.textAlign = 'center';
    ctx.fillText(rel.source_multiplicity, pts[0]!.x + 14, pts[0]!.y - 10);
  }
  if (rel.target_multiplicity && pts.length >= 2) {
    ctx.font = sf(`500 11px ${THEME.fontMono}`);
    ctx.fillStyle = light ? '#334155' : THEME.textSecondary;
    ctx.textAlign = 'center';
    ctx.fillText(rel.target_multiplicity, tip.x - 16, tip.y - 10);
  }

  ctx.restore();
}

function drawOpenArrow(
  ctx: CanvasRenderingContext2D,
  from: { x: number; y: number },
  tip: { x: number; y: number },
  stroke: string,
): void {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const len = 9;
  const spread = 0.45;
  ctx.beginPath();
  ctx.moveTo(tip.x - len * Math.cos(angle - spread), tip.y - len * Math.sin(angle - spread));
  ctx.lineTo(tip.x, tip.y);
  ctx.lineTo(tip.x - len * Math.cos(angle + spread), tip.y - len * Math.sin(angle + spread));
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.6;
  ctx.stroke();
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  from: { x: number; y: number },
  tip: { x: number; y: number },
  rel: Relation,
  stroke: string,
  bgFill: string,
): void {
  const kind = rel.kind;
  if (
    kind === 'association' ||
    kind === 'aggregation' ||
    kind === 'composition' ||
    kind === 'note_link' ||
    kind === 'archi_aggregation' ||
    kind === 'archi_composition'
  ) {
    return;
  }
  if (kind === 'archi_association') {
    if (rel.is_directed) {
      const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
      const len = 9;
      const spread = 0.45;
      ctx.beginPath();
      ctx.moveTo(tip.x - len * Math.cos(angle - spread), tip.y - len * Math.sin(angle - spread));
      ctx.lineTo(tip.x, tip.y);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    return;
  }
  if (kind === 'archi_access') {
    if (!rel.access_type || rel.access_type === 'write' || rel.access_type === 'read_write') {
      drawOpenArrow(ctx, from, tip, stroke);
    }
    return;
  }
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const len = 10;
  const spread = 0.45;
  const p1x = tip.x - len * Math.cos(angle - spread);
  const p1y = tip.y - len * Math.sin(angle - spread);
  const p2x = tip.x - len * Math.cos(angle + spread);
  const p2y = tip.y - len * Math.sin(angle + spread);

  ctx.beginPath();
  if (
    kind === 'generalization' ||
    kind === 'realization' ||
    kind === 'archi_realization' ||
    kind === 'archi_specialization'
  ) {
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(p1x, p1y);
    ctx.lineTo(p2x, p2y);
    ctx.closePath();
    ctx.fillStyle = bgFill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  } else if (
    kind === 'sync_message' ||
    kind === 'sequence_flow' ||
    kind === 'ep_input' ||
    kind === 'ep_output' ||
    kind === 'ep_control' ||
    kind === 'ep_supply' ||
    kind === 'archi_assignment' ||
    kind === 'archi_triggering' ||
    kind === 'archi_flow'
  ) {
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(p1x, p1y);
    ctx.lineTo(p2x, p2y);
    ctx.closePath();
    ctx.fillStyle = stroke;
    ctx.fill();
  } else {
    drawOpenArrow(ctx, from, tip, stroke);
  }
}

function drawDiamond(
  ctx: CanvasRenderingContext2D,
  base: { x: number; y: number },
  next: { x: number; y: number },
  filled: boolean,
  stroke: string,
  bgFill: string,
): void {
  const angle = Math.atan2(next.y - base.y, next.x - base.x);
  const d = 7;
  const w = 4.5;
  const tip = { x: base.x + d * 2 * Math.cos(angle), y: base.y + d * 2 * Math.sin(angle) };
  const mid = { x: base.x + d * Math.cos(angle), y: base.y + d * Math.sin(angle) };
  const nx = -Math.sin(angle) * w;
  const ny = Math.cos(angle) * w;

  ctx.beginPath();
  ctx.moveTo(base.x, base.y);
  ctx.lineTo(mid.x + nx, mid.y + ny);
  ctx.lineTo(tip.x, tip.y);
  ctx.lineTo(mid.x - nx, mid.y - ny);
  ctx.closePath();
  ctx.fillStyle = filled ? stroke : bgFill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}
