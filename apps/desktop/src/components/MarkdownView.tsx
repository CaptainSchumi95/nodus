import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useI18n } from '../i18n';

interface MarkdownViewProps {
  content: string;
}

interface ListItem {
  indent: number;
  ordered: boolean;
  checked: boolean | null;
  text: string;
  children: ListBlock[];
}

interface ListBlock {
  type: 'list';
  ordered: boolean;
  indent: number;
  items: ListItem[];
}

type MdBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'hr' }
  | { type: 'code'; lang: string; code: string }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | ListBlock
  | { type: 'paragraph'; text: string };

const LIST_RE = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/;
const TASK_RE = /^\[( |x|X)\]\s+(.*)$/;
const HEADING_RE = /^(#{1,4})\s+(.*)$/;
const HR_RE = /^([-*_])\1{2,}\s*$/;

function isTableDivider(line: string): boolean {
  const t = line.trim();
  if (!t.includes('|') || !t.includes('-')) return false;
  return /^\|?[\s:|-]+\|?$/.test(t);
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

function parseMarkdownBlocks(raw: string): MdBlock[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: MdBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = trimmed.match(/^```([^\n]*)$/);
    if (fenceMatch) {
      const lang = (fenceMatch[1] ?? '').trim().split(/\s+/)[0] ?? '';
      i += 1;
      const codeLines: string[] = [];
      while (i < lines.length && !lines[i]!.trim().startsWith('```')) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Heading
    const headMatch = trimmed.match(HEADING_RE);
    if (headMatch) {
      const lvl = Math.min(4, Math.max(1, headMatch[1]!.length)) as 1 | 2 | 3 | 4;
      blocks.push({ type: 'heading', level: lvl, text: headMatch[2]!.trim() });
      i += 1;
      continue;
    }

    // GFM Table
    if (line.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1]!)) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim() !== '') {
        rows.push(splitTableRow(lines[i]!));
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('>')) {
        qLines.push(lines[i]!.trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'blockquote', lines: qLines });
      continue;
    }

    // Ordered / unordered nested lists
    if (LIST_RE.test(line)) {
      const parseList = (baseIndent: number): ListBlock => {
        const firstMatch = lines[i]!.match(LIST_RE)!;
        const ordered = /^\d/.test(firstMatch[2]!);
        const items: ListItem[] = [];

        while (i < lines.length) {
          const curLine = lines[i]!;
          if (!curLine.trim()) {
            // Peek ahead to see if another item at >= baseIndent continues the list
            if (i + 1 < lines.length && LIST_RE.test(lines[i + 1]!)) {
              const nextIndent = lines[i + 1]!.match(LIST_RE)![1]!.length;
              if (nextIndent >= baseIndent) {
                i += 1;
                continue;
              }
            }
            break;
          }
          const m = curLine.match(LIST_RE);
          if (!m) {
            // Continuation text lines for the previous list item
            const contMatch = curLine.match(/^(\s{2,})(.*)$/);
            if (contMatch && items.length > 0 && !curLine.trim().startsWith('```')) {
              const prev = items[items.length - 1]!;
              prev.text = `${prev.text} ${contMatch[2]!.trim()}`.trim();
              i += 1;
              continue;
            }
            break;
          }
          const indent = m[1]!.length;
          const itemOrdered = /^\d/.test(m[2]!);
          if (indent < baseIndent) break;
          if (indent > baseIndent && items.length > 0) {
            items[items.length - 1]!.children.push(parseList(indent));
            continue;
          }
          if (indent === baseIndent && itemOrdered !== ordered) break;

          let text = m[3]!.trim();
          let checked: boolean | null = null;
          const tm = text.match(TASK_RE);
          if (tm) {
            checked = tm[1]!.toLowerCase() === 'x';
            text = tm[2]!.trim();
          }
          i += 1;
          items.push({ indent, ordered: itemOrdered, checked, text, children: [] });
        }

        return { type: 'list', ordered, indent: baseIndent, items };
      };

      const startIndent = line.match(LIST_RE)![1]!.length;
      blocks.push(parseList(startIndent));
      continue;
    }

    // Paragraph (stop cleanly on any block opener)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const l = lines[i]!;
      const lt = l.trim();
      if (
        !lt ||
        /^```/.test(lt) ||
        HR_RE.test(lt) ||
        HEADING_RE.test(lt) ||
        lt.startsWith('>') ||
        LIST_RE.test(l) ||
        (l.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1]!))
      ) {
        break;
      }
      paraLines.push(l);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', text: paraLines.join('\n') });
    } else {
      blocks.push({ type: 'paragraph', text: line });
      i += 1;
    }
  }

  return blocks;
}

const INLINE_RE_SOURCE =
  '(`[^`\\n]+`|\\[[^\\]\\n]+\\]\\([^)\\s]+\\)|\\*\\*\\*[^*\\n]+\\*\\*\\*|\\*\\*[^*\\n]+\\*\\*|__[^_\\n]+__|\\*[^*\\n]+\\*|(?<!\\w)_[^_\\n]+_(?!\\w)|~~[^~\\n]+~~)';

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const re = new RegExp(INLINE_RE_SOURCE, 'g');
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let k = 0;

  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const tok = match[0]!;
    const key = `${keyPrefix}_${k++}`;

    if (tok.startsWith('`') && tok.endsWith('`')) {
      parts.push(
        <code key={key} className="md-inline-code">
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith('[')) {
      const m = tok.match(/^\[([^\]\n]+)\]\(([^)\s]+)\)$/);
      if (m) {
        const label = m[1]!;
        const href = m[2]!;
        if (/^https?:\/\//i.test(href)) {
          parts.push(
            <a key={key} href={href} target="_blank" rel="noopener noreferrer">
              {renderInline(label, `${key}_a`)}
            </a>,
          );
        } else {
          parts.push(label);
        }
      } else {
        parts.push(tok);
      }
    } else if (tok.startsWith('***') && tok.endsWith('***')) {
      parts.push(
        <strong key={key}>
          <em>{renderInline(tok.slice(3, -3), `${key}_bi`)}</em>
        </strong>,
      );
    } else if (
      (tok.startsWith('**') && tok.endsWith('**')) ||
      (tok.startsWith('__') && tok.endsWith('__'))
    ) {
      parts.push(
        <strong key={key}>{renderInline(tok.slice(2, -2), `${key}_b`)}</strong>,
      );
    } else if (tok.startsWith('~~') && tok.endsWith('~~')) {
      parts.push(<del key={key}>{renderInline(tok.slice(2, -2), `${key}_s`)}</del>);
    } else if (
      (tok.startsWith('*') && tok.endsWith('*')) ||
      (tok.startsWith('_') && tok.endsWith('_'))
    ) {
      parts.push(<em key={key}>{renderInline(tok.slice(1, -1), `${key}_i`)}</em>);
    } else {
      parts.push(tok);
    }

    lastIndex = match.index + tok.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function renderMultilineInline(text: string, keyPrefix: string): React.ReactNode {
  const lines = text.split('\n');
  if (lines.length === 1) return renderInline(lines[0]!, keyPrefix);
  return lines.map((ln, idx) => (
    <React.Fragment key={`${keyPrefix}_ln_${idx}`}>
      {idx > 0 && <br />}
      {renderInline(ln, `${keyPrefix}_ln_${idx}`)}
    </React.Fragment>
  ));
}

const CodeBlockView: React.FC<{ lang: string; code: string }> = ({ lang, code }) => {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="md-code-block">
      <div className="md-code-header">
        <span className="mono">{lang || 'text'}</span>
        <button type="button" className="md-copy-btn" onClick={() => void handleCopy()}>
          {copied ? <Check size={11} color="#34D399" /> : <Copy size={11} />}
          <span>{copied ? t('copilot.copied') : t('copilot.copyCode')}</span>
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
};

function renderListBlock(block: ListBlock, keyPrefix: string): React.ReactNode {
  const Tag = block.ordered ? 'ol' : 'ul';
  return (
    <Tag key={keyPrefix}>
      {block.items.map((item, idx) => {
        const ikey = `${keyPrefix}_li_${idx}`;
        return (
          <li key={ikey}>
            {item.checked !== null && (
              <span className={`md-task-box ${item.checked ? 'checked' : ''}`} aria-hidden="true">
                {item.checked ? '✓' : ''}
              </span>
            )}
            <span>{renderInline(item.text, ikey)}</span>
            {item.children.map((child, cIdx) => renderListBlock(child, `${ikey}_c_${cIdx}`))}
          </li>
        );
      })}
    </Tag>
  );
}

export const MarkdownView: React.FC<MarkdownViewProps> = ({ content }) => {
  const blocks = parseMarkdownBlocks(content);
  return (
    <div className="md-view">
      {blocks.map((b, idx) => {
        const key = `md_${idx}`;
        switch (b.type) {
          case 'heading': {
            const inner = renderInline(b.text, key);
            if (b.level === 1) return <h1 key={key}>{inner}</h1>;
            if (b.level === 2) return <h2 key={key}>{inner}</h2>;
            if (b.level === 3) return <h3 key={key}>{inner}</h3>;
            return <h4 key={key}>{inner}</h4>;
          }
          case 'hr':
            return <hr key={key} />;
          case 'code':
            return <CodeBlockView key={key} lang={b.lang} code={b.code} />;
          case 'blockquote':
            return (
              <blockquote key={key}>
                {renderMultilineInline(b.lines.join('\n'), key)}
              </blockquote>
            );
          case 'table':
            return (
              <div key={key} className="md-table-wrap">
                <table>
                  <thead>
                    <tr>
                      {b.headers.map((h, hIdx) => (
                        <th key={`${key}_th_${hIdx}`}>{renderInline(h, `${key}_th_${hIdx}`)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((row, rIdx) => (
                      <tr key={`${key}_tr_${rIdx}`}>
                        {b.headers.map((_, cIdx) => (
                          <td key={`${key}_td_${rIdx}_${cIdx}`}>
                            {renderInline(row[cIdx] ?? '', `${key}_td_${rIdx}_${cIdx}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case 'list':
            return renderListBlock(b, key);
          case 'paragraph':
            return <p key={key}>{renderMultilineInline(b.text, key)}</p>;
        }
      })}
    </div>
  );
};
