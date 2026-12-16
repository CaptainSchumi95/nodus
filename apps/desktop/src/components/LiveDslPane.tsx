import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Code2, RefreshCw } from 'lucide-react';
import { useI18n } from '../i18n';
import type { DiagramKind } from '../types/nodus';
import { ResizeHandle } from './ResizeHandle';

interface LiveDslPaneProps {
  diagramId: string;
  diagramKind: DiagramKind;
  dslText: string;
  parseError: string | null;
  fontSize?: number;
  wordWrap?: boolean;
  autoSync?: boolean;
  width?: number;
  onResize?: (delta: number) => void;
  onResetWidth?: () => void;
  onChangeDsl: (nextText: string) => void;
  onApplyDsl?: () => void;
  onRefreshDsl: () => void;
}

export const LiveDslPane: React.FC<LiveDslPaneProps> = ({
  diagramKind,
  dslText,
  parseError,
  fontSize = 12.5,
  wordWrap = false,
  autoSync = true,
  width,
  onResize,
  onResetWidth,
  onChangeDsl,
  onApplyDsl,
  onRefreshDsl,
}) => {
  const { t } = useI18n();
  const [activeLine, setActiveLine] = useState(1);
  const preRef = useRef<HTMLPreElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  const lines = useMemo(() => dslText.split('\n'), [dslText]);
  const lineHeightPx = `${Math.round(fontSize * 1.6)}px`;
  const gutterFontPx = `${Math.max(9.5, fontSize - 1.5)}px`;

  useEffect(() => {
    setActiveLine((cur) => Math.min(cur, Math.max(1, lines.length)));
  }, [lines.length]);

  const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    const { scrollTop, scrollLeft } = e.currentTarget;
    if (preRef.current) {
      preRef.current.scrollTop = scrollTop;
      preRef.current.scrollLeft = scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = scrollTop;
    }
  };

  const updateCursorLine = (target: HTMLTextAreaElement) => {
    const pos = target.selectionStart ?? 0;
    const line = target.value.slice(0, pos).split('\n').length;
    setActiveLine(line);
  };

  const widthStyle = width
    ? { width, minWidth: width, maxWidth: width }
    : undefined;

  return (
    <section className="dsl-pane" style={widthStyle}>
      {onResize && onResetWidth && (
        <ResizeHandle
          side="right"
          onResize={onResize}
          onReset={onResetWidth}
          ariaLabel={t('panel.resizeHint')}
        />
      )}
      <div className="panel-header">
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Code2 size={14} color="var(--accent-cobalt)" />
          <span>{t('dsl.title')}</span>
          <span className="mono" style={{ fontSize: 10, color: '#64748B' }}>
            {diagramKind === 'sequence' ? t('dsl.sequence') : t('dsl.class')}
          </span>
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {!autoSync && onApplyDsl && (
            <button
              type="button"
              className="pill-btn primary"
              style={{ height: 22, padding: '0 8px', fontSize: 10.5 }}
              onClick={onApplyDsl}
            >
              <Check size={11} />
              <span>{t('common.apply')}</span>
            </button>
          )}
          <button type="button" className="dock-btn" onClick={onRefreshDsl} title={t('dsl.syncTitle')}>
            <RefreshCw size={12} />
          </button>
        </div>
      </div>

      <div className="dsl-editor-wrap" style={{ fontSize, lineHeight: lineHeightPx }}>
        <div
          ref={gutterRef}
          className="dsl-gutter"
          style={{ fontSize: gutterFontPx, lineHeight: lineHeightPx }}
        >
          {lines.map((_, i) => {
            const num = i + 1;
            const isAct = num === activeLine;
            return (
              <div
                key={num}
                style={{
                  color: isAct ? 'var(--accent-cobalt)' : '#64748B',
                  borderLeft: isAct ? '2px solid var(--accent-cobalt)' : '2px solid transparent',
                  paddingRight: 4,
                }}
              >
                {String(num).padStart(2, '0')}
              </div>
            );
          })}
        </div>

        <div className="dsl-code-area">
          <pre
            ref={preRef}
            className="dsl-highlight"
            aria-hidden="true"
            style={{
              fontSize,
              lineHeight: lineHeightPx,
              whiteSpace: wordWrap ? 'pre-wrap' : 'pre',
              wordBreak: wordWrap ? 'break-word' : 'normal',
            }}
          >
            {lines.map((ln, idx) => (
              <div
                key={idx}
                style={{
                  background: idx + 1 === activeLine ? 'rgba(var(--accent-rgb), 0.08)' : 'transparent',
                }}
              >
                {highlightDslLine(ln)}
                {'\n'}
              </div>
            ))}
          </pre>
          <textarea
            className="dsl-textarea"
            spellCheck={false}
            style={{
              fontSize,
              lineHeight: lineHeightPx,
              whiteSpace: wordWrap ? 'pre-wrap' : 'pre',
              wordBreak: wordWrap ? 'break-word' : 'normal',
            }}
            value={dslText}
            onChange={(e) => {
              updateCursorLine(e.currentTarget);
              onChangeDsl(e.target.value);
            }}
            onClick={(e) => updateCursorLine(e.currentTarget)}
            onKeyUp={(e) => updateCursorLine(e.currentTarget)}
            onScroll={handleScroll}
          />
        </div>
      </div>

      {parseError && (
        <div
          className="mono"
          style={{
            padding: '7px 10px',
            background: 'rgba(248, 113, 113, 0.14)',
            borderTop: '1px solid rgba(248, 113, 113, 0.4)',
            color: '#F87171',
            fontSize: 11,
          }}
        >
          {parseError}
        </div>
      )}
    </section>
  );
};

function highlightDslLine(line: string): React.ReactNode {
  const trimmed = line.trim();
  if (trimmed.startsWith('//') || trimmed.startsWith('#')) {
    return <span style={{ color: '#64748B', fontStyle: 'italic' }}>{line}</span>;
  }
  const kwMatch = /^(\s*)(sequence|actor|service|entity|boundary|database|participant|alt|opt|loop|break|par|else|end|abstract class|class|interface|enum)(\b.*)?$/.exec(
    line,
  );
  if (kwMatch) {
    return (
      <>
        <span>{kwMatch[1]}</span>
        <span style={{ color: 'var(--accent-cobalt)', fontWeight: 600 }}>{kwMatch[2]}</span>
        <span style={{ color: '#F1F5F9' }}>{kwMatch[3] ?? ''}</span>
      </>
    );
  }
  const msgMatch = /^(.*?)(\s*(?:--\|>|\.\.\|>|-->|->>|->|\*--|o--|\.\.\>|--)\s*)(.*)$/.exec(line);
  if (msgMatch) {
    return (
      <>
        <span style={{ color: '#38BDF8' }}>{msgMatch[1]}</span>
        <span style={{ color: '#A78BFA', fontWeight: 600 }}>{msgMatch[2]}</span>
        <span style={{ color: '#E2E8F0' }}>{msgMatch[3]}</span>
      </>
    );
  }
  if (/^\s*[+\-#~]/.test(line)) {
    const idx = line.search(/[+\-#~]/);
    const prefix = line.slice(0, idx);
    const sym = line.slice(idx, idx + 1);
    const rest = line.slice(idx + 1);
    const col = sym === '+' ? '#34D399' : sym === '-' ? '#F87171' : sym === '#' ? '#F59E0B' : '#38BDF8';
    return (
      <>
        <span>{prefix}</span>
        <span style={{ color: col, fontWeight: 700 }}>{sym}</span>
        <span style={{ color: '#CBD5E1' }}>{rest}</span>
      </>
    );
  }
  return <span style={{ color: '#E2E8F0' }}>{line}</span>;
}
