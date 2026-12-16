import type {
  Attribute,
  Diagram,
  DiagramEdge,
  DiagramNode,
  Element,
  MemberDiff,
  Operation,
  Relation,
  RelationKind,
  Visibility,
} from '../types/nodus';
import { computeEdgePolyline, nodeAnchorPoints, polylineMidpoint, traceRoundedPolyline } from './geometry';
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

  const border = style.borderColor ?? (isSelected ? THEME.cobalt : light ? '#CBD5E1' : THEME.cardBorder);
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
    ctx.fillText(el.name.toUpperCase(), x + w * 0.5, cy, w - 20);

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

    if (diffs && diffs.length > 0 && (style.borderColor === THEME.amber || style.borderColor === THEME.coral)) {
      // Git diff inline member rendering (Modified amber or Removed coral ghost)
      for (const md of diffs) {
        if (cy > y + h - 8) break;
        if (md.state === 'added') {
          ctx.fillStyle = 'rgba(52, 211, 153, 0.14)';
          ctx.fillRect(x + 4, cy - 13, w - 8, 18);
          ctx.fillStyle = THEME.emerald;
          ctx.font = sf(`500 11.5px ${THEME.fontMono}`);
          ctx.fillText(`+ ${md.text.replace(/^[+\-#~]\s*/, '')}`, x + 12, cy, w - 24);
        } else if (md.state === 'removed') {
          ctx.fillStyle = 'rgba(248, 113, 113, 0.14)';
          ctx.fillRect(x + 4, cy - 13, w - 8, 18);
          ctx.fillStyle = THEME.coral;
          ctx.font = sf(`400 11.5px ${THEME.fontMono}`);
          const txt = `- ${md.text.replace(/^[+\-#~]\s*/, '')}`;
          ctx.fillText(txt, x + 12, cy, w - 24);
          const tw = Math.min(w - 24, ctx.measureText(txt).width);
          ctx.strokeStyle = THEME.coral;
          ctx.beginPath();
          ctx.moveTo(x + 12, cy - 4);
          ctx.lineTo(x + 12 + tw, cy - 4);
          ctx.stroke();
        } else {
          ctx.fillStyle = textSec;
          ctx.font = sf(`400 11.5px ${THEME.fontMono}`);
          ctx.fillText(md.text, x + 12, cy, w - 24);
        }
        cy += 19;
      }
    } else {
      for (const a of attrs) {
        const text = formatAttrText(a);
        drawColoredSignature(ctx, text, a.visibility, x + 12, cy, w - 24, textSec, light);
        cy += 19;
      }
      if (attrs.length === 0) cy += 4;
      ctx.strokeStyle = divider;
      ctx.beginPath();
      ctx.moveTo(x, cy - 4);
      ctx.lineTo(x + w, cy - 4);
      ctx.stroke();
      cy += 14;
      for (const o of ops) {
        const text = formatOpText(o);
        drawColoredSignature(ctx, text, o.visibility, x + 12, cy, w - 24, textSec, light);
        cy += 19;
      }
    }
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
    ctx.fillText(el.name.toUpperCase(), x + w * 0.5, y + 36, w - 16);

    ctx.strokeStyle = divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y + 48);
    ctx.lineTo(x + w, y + 48);
    ctx.stroke();

    ctx.font = sf(`400 11.5px ${THEME.fontMono}`);
    ctx.fillStyle = textSec;
    ctx.textAlign = 'left';
    let cy = y + 66;
    for (const lit of kind.data.literals) {
      ctx.fillText(lit, x + 14, cy, w - 28);
      cy += 19;
    }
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

    ctx.font = sf(`600 12px ${THEME.fontUi}`);
    ctx.fillStyle = textPrim;
    ctx.textAlign = 'left';
    ctx.fillText(el.name, x + 12, y + 21, w - 28);
    ctx.font = sf(`400 11px ${THEME.fontUi}`);
    ctx.fillStyle = textSec;
    const lines = kind.data.body.split('\n').slice(0, 6);
    lines.forEach((ln, i) => {
      ctx.fillText(ln, x + 12, y + 39 + i * 15, w - 24);
    });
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
    ctx.fillText(el.name.toUpperCase(), x + 12, y + 15, tabW - 18);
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
    ctx.fillText(el.name.toUpperCase(), x + 16, y + 24);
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

    ctx.font = sf(`600 13px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    ctx.textAlign = 'center';
    ctx.fillText(el.name.toUpperCase(), cx, y + h - 4, w + 24);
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
    ctx.fillText(el.name, x + w * 0.5, y + h * 0.5 + 4, w - 24);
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
    ctx.fillText(el.name.toUpperCase(), x + w * 0.5 + 8, y + h * 0.5 + 6, w - 40);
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
    ctx.fillText(el.name.toUpperCase(), 0, 4, h - 20);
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
      ctx.font = sf(`400 11px ${THEME.fontUi}`);
      ctx.fillStyle = textSec;
      ctx.textAlign = 'center';
      ctx.fillText(el.name, cx, y + h + 15);
    }
  } else if (kind.type === 'bpmn_task') {
    drawRoundedRect(ctx, x, y, w, h, 10);
    ctx.fillStyle = cardFill();
    ctx.fill();
    ctx.lineWidth = isSelected ? 2 : 1.3;
    ctx.strokeStyle = border;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Tiny top-left task icon badge
    const badge =
      kind.data.task_kind === 'user'
        ? 'USR'
        : kind.data.task_kind === 'service'
          ? 'SVC'
          : kind.data.task_kind === 'send'
            ? 'MSG'
            : kind.data.task_kind === 'receive'
              ? 'RCV'
              : kind.data.task_kind === 'script'
                ? 'SCR'
                : kind.data.task_kind === 'manual'
                  ? 'BOX'
                  : 'TSK';
    ctx.font = sf(`500 9.5px ${THEME.fontMono}`);
    ctx.fillStyle = THEME.cyan;
    ctx.textAlign = 'left';
    ctx.fillText(badge, x + 10, y + 16);

    ctx.font = sf(`600 13px ${THEME.fontUi}`);
    ctx.fillStyle = textPrim;
    ctx.textAlign = 'center';
    ctx.fillText(el.name, x + w * 0.5, y + h * 0.5 + 6, w - 20);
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

    ctx.beginPath();
    ctx.ellipse(cx, y + ry, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = light ? '#F8FAFC' : THEME.cardTop;
    ctx.fill();
    ctx.stroke();

    ctx.font = sf(`400 11px ${THEME.fontUi}`);
    ctx.fillStyle = textSec;
    ctx.textAlign = 'center';
    ctx.fillText(el.name, cx, y + h + 14);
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

    const cx = x + (w - tip * 0.5) * 0.5;
    ctx.font = sf(`400 11px ${THEME.fontUi}`);
    ctx.fillStyle = THEME.cyan;
    ctx.textAlign = 'center';
    ctx.fillText('<<process>>', cx, y + h * 0.5 - 9);
    ctx.font = sf(`600 16px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    ctx.fillText(el.name.toUpperCase(), cx, y + h * 0.5 + 15, w - 42);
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

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 8);
    ctx.clip();
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, w, 3);
    ctx.restore();

    ctx.font = sf(`400 11px ${THEME.fontUi}`);
    ctx.fillStyle = textMuted;
    ctx.textAlign = 'center';
    ctx.fillText(`<<${stereo}>>`, x + w * 0.5, y + 24);
    ctx.font = sf(`600 14px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    ctx.fillText(el.name.toUpperCase(), x + w * 0.5, y + 49, w - 24);
  } else if (kind.type === 'ep_goal') {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const rx = w * 0.5;
    const ry = h * 0.48;
    // Scalloped cloud path
    ctx.beginPath();
    const lobes = 10;
    for (let i = 0; i <= lobes; i++) {
      const a0 = (i / lobes) * Math.PI * 2;
      const a1 = ((i + 0.5) / lobes) * Math.PI * 2;
      const a2 = ((i + 1) / lobes) * Math.PI * 2;
      const p0x = cx + rx * 0.9 * Math.cos(a0);
      const p0y = cy + ry * 0.9 * Math.sin(a0);
      const cpX = cx + rx * 1.1 * Math.cos(a1);
      const cpY = cy + ry * 1.1 * Math.sin(a1);
      const p2x = cx + rx * 0.9 * Math.cos(a2);
      const p2y = cy + ry * 0.9 * Math.sin(a2);
      if (i === 0) ctx.moveTo(p0x, p0y);
      ctx.quadraticCurveTo(cpX, cpY, p2x, p2y);
    }
    ctx.closePath();
    ctx.fillStyle = cardFill();
    ctx.fill();
    ctx.lineWidth = isSelected ? 2 : 1.7;
    ctx.strokeStyle = isSelected ? THEME.cobalt : THEME.emerald;
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.font = sf(`400 11px ${THEME.fontUi}`);
    ctx.fillStyle = THEME.emerald;
    ctx.textAlign = 'center';
    ctx.fillText('<<goal>>', cx, cy - 8);
    ctx.font = sf(`600 14px ${THEME.fontTitle}`);
    ctx.fillStyle = textPrim;
    ctx.fillText(el.name.toUpperCase(), cx, cy + 12, w - 36);
  }

  // Magnetic anchor dots when selected
  if (isSelected && !light) {
    const anchors = nodeAnchorPoints(node);
    for (const pt of Object.values(anchors)) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = THEME.cobalt;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#0B0D12';
      ctx.stroke();
    }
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
  ctx.fillText(rest, x + hw, y, Math.max(20, maxW - hw));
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
): void {
  const isSeq =
    rel.kind === 'sync_message' ||
    rel.kind === 'async_message' ||
    rel.kind === 'return_message' ||
    rel.kind === 'create_message' ||
    rel.kind === 'destroy_message';
  const pts = computeEdgePolyline(srcNode, dstNode, edge, isSeq);
  if (pts.length < 2) return;

  ctx.save();
  ctx.globalAlpha = opacity;
  const stroke = colorOverride ?? (isSelected ? THEME.cobalt : light ? '#475569' : THEME.edgeStroke);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = isSelected || colorOverride ? 2.1 : 1.5;

  const dashed =
    rel.kind === 'realization' ||
    rel.kind === 'dependency' ||
    rel.kind === 'note_link' ||
    rel.kind === 'include' ||
    rel.kind === 'extend' ||
    rel.kind === 'return_message' ||
    rel.kind === 'message_flow' ||
    rel.kind === 'data_association' ||
    rel.kind === 'ep_achieve';

  if (dashed) ctx.setLineDash([5, 4]);
  traceRoundedPolyline(ctx, pts, 6);
  ctx.stroke();
  ctx.setLineDash([]);

  const prev = pts[pts.length - 2]!;
  const tip = pts[pts.length - 1]!;
  drawArrowhead(ctx, prev, tip, rel.kind, stroke, light ? '#FFFFFF' : THEME.bg);

  if (rel.kind === 'aggregation' || rel.kind === 'composition') {
    drawDiamond(ctx, pts[0]!, pts[1]!, rel.kind === 'composition', stroke, light ? '#FFFFFF' : THEME.bg);
  }

  // Label pill
  const label = rel.label ?? rel.guard;
  if (label && label.trim().length > 0) {
    const mid = polylineMidpoint(pts);
    ctx.font = sf(`400 11px ${THEME.fontUi}`);
    const tw = ctx.measureText(label).width;
    const ly = isSeq ? mid.y - 11 : mid.y;
    drawRoundedRect(ctx, mid.x - tw * 0.5 - 6, ly - 11, tw + 12, 18, 4);
    ctx.fillStyle = light ? 'rgba(255,255,255,0.92)' : THEME.labelBg;
    ctx.fill();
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

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  from: { x: number; y: number },
  tip: { x: number; y: number },
  kind: RelationKind,
  stroke: string,
  bgFill: string,
): void {
  if (kind === 'association' || kind === 'aggregation' || kind === 'composition' || kind === 'note_link') {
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
  if (kind === 'generalization' || kind === 'realization') {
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
    kind === 'ep_supply'
  ) {
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(p1x, p1y);
    ctx.lineTo(p2x, p2y);
    ctx.closePath();
    ctx.fillStyle = stroke;
    ctx.fill();
  } else {
    ctx.moveTo(p1x, p1y);
    ctx.lineTo(tip.x, tip.y);
    ctx.lineTo(p2x, p2y);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.6;
    ctx.stroke();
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
