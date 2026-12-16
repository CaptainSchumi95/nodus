import React, { useEffect, useState } from 'react';
import { Copy, Download, FileCode2, FileText, Globe, Image, X } from 'lucide-react';
import * as bridge from '../api/bridge';
import { useI18n } from '../i18n';
import type { Diagram, ProjectMode } from '../types/nodus';

interface ExportModalProps {
  open: boolean;
  diagram: Diagram | null;
  projectMode?: ProjectMode;
  defaultTheme?: 'dark' | 'light';
  pngScale?: 1 | 2 | 3;
  onExportPng: (theme: 'dark' | 'light', scale: 1 | 2 | 3) => string | null;
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  diagram,
  projectMode = 'modeling',
  defaultTheme = 'dark',
  pngScale = 2,
  onExportPng,
  onNotify,
  onClose,
}) => {
  const { t } = useI18n();
  const [plantUml, setPlantUml] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !diagram) return;
    bridge
      .exportPlantuml(diagram.id)
      .then(setPlantUml)
      .catch(() => setPlantUml(''));
  }, [open, diagram]);

  if (!open || !diagram) return null;

  const handleSvg = async (theme: 'dark_studio' | 'print_light', mode: 'save' | 'copy') => {
    setBusy(true);
    try {
      const svg = await bridge.exportSvg(diagram.id, theme);
      if (mode === 'copy') {
        await navigator.clipboard.writeText(svg);
        onNotify(
          theme === 'dark_studio' ? t('export.copiedSvgDark') : t('export.copiedSvgLight'),
          'success',
        );
      } else {
        const suffix = theme === 'dark_studio' ? 'dark' : 'light';
        const filename = `${diagram.file_slug}_${suffix}.svg`;
        const saved = await bridge.saveTextWithDialog(filename, svg, 'svg');
        if (saved) onNotify(t('export.savedFile', { file: filename }), 'success');
      }
    } catch (err) {
      onNotify(String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePng = async (theme: 'dark' | 'light') => {
    const dataUrl = onExportPng(theme, pngScale);
    if (!dataUrl) {
      onNotify(t('export.canvasNotReady'), 'error');
      return;
    }
    try {
      const saved = await bridge.savePngWithDialog(
        `${diagram.file_slug}_${theme}_${pngScale}x.png`,
        dataUrl,
      );
      if (saved) onNotify(t('export.exportedPng', { scale: pngScale, theme }), 'success');
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  const handleCopyPlantUml = async () => {
    if (!plantUml) return;
    await navigator.clipboard.writeText(plantUml);
    onNotify(t('export.copiedPuml'), 'success');
  };

  const handleSavePlantUml = async () => {
    if (!plantUml) return;
    try {
      const filename = `${diagram.file_slug}.puml`;
      const saved = await bridge.saveTextWithDialog(filename, plantUml, 'puml');
      if (saved) onNotify(t('export.savedFile', { file: filename }), 'success');
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  const showArchiExports =
    projectMode === 'archimate' ||
    diagram.kind === 'archimate_view' ||
    diagram.kind === 'archimate_sketch';

  const handleArchiXml = async (format: 'native' | 'exchange') => {
    setBusy(true);
    try {
      const xml = await bridge.exportArchimateXml(format);
      const ext = format === 'native' ? 'archimate' : 'xml';
      const filename = `${diagram.file_slug}.${ext}`;
      const saved = await bridge.saveTextWithDialog(filename, xml, ext);
      if (saved) onNotify(t('export.savedFile', { file: filename }), 'success');
    } catch (err) {
      onNotify(String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleArchiReport = async (format: 'html' | 'markdown') => {
    setBusy(true);
    try {
      const content = await bridge.exportArchimateReport(format);
      const ext = format === 'html' ? 'html' : 'md';
      const filename = `${diagram.file_slug}-report.${ext}`;
      const saved = await bridge.saveTextWithDialog(filename, content, ext);
      if (saved) onNotify(t('export.savedFile', { file: filename }), 'success');
    } catch (err) {
      onNotify(String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="panel-header">
          <span>{t('export.title', { name: diagram.name.toUpperCase() })}</span>
          <button type="button" className="dock-btn" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="panel-scroll" style={{ padding: 14, gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div
              style={{
                padding: 10,
                borderRadius: 8,
                border: `1px solid ${defaultTheme === 'dark' ? 'var(--accent-cobalt)' : '#232938'}`,
                background: '#0D1017',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="section-label">{t('export.darkSvg')}</div>
                {defaultTheme === 'dark' && (
                  <span className="badge-chip" style={{ background: 'rgba(var(--accent-rgb), 0.16)', color: 'var(--accent-cobalt)', fontSize: 9.5 }}>
                    {t('common.default')}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                <button
                  type="button"
                  className={`pill-btn ${defaultTheme === 'dark' ? 'primary' : ''}`}
                  disabled={busy}
                  onClick={() => handleSvg('dark_studio', 'save')}
                >
                  <Download size={12} />
                  <span>{t('export.saveSvg')}</span>
                </button>
                <button type="button" className="pill-btn" disabled={busy} onClick={() => handleSvg('dark_studio', 'copy')}>
                  <Copy size={12} />
                  <span>{t('export.copy')}</span>
                </button>
              </div>
            </div>

            <div
              style={{
                padding: 10,
                borderRadius: 8,
                border: `1px solid ${defaultTheme === 'light' ? 'var(--accent-cobalt)' : '#232938'}`,
                background: '#0D1017',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="section-label">{t('export.lightSvg')}</div>
                {defaultTheme === 'light' && (
                  <span className="badge-chip" style={{ background: 'rgba(var(--accent-rgb), 0.16)', color: 'var(--accent-cobalt)', fontSize: 9.5 }}>
                    {t('common.default')}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                <button
                  type="button"
                  className={`pill-btn ${defaultTheme === 'light' ? 'primary' : ''}`}
                  disabled={busy}
                  onClick={() => handleSvg('print_light', 'save')}
                >
                  <Download size={12} />
                  <span>{t('export.saveSvg')}</span>
                </button>
                <button type="button" className="pill-btn" disabled={busy} onClick={() => handleSvg('print_light', 'copy')}>
                  <Copy size={12} />
                  <span>{t('export.copy')}</span>
                </button>
              </div>
            </div>
          </div>

          {showArchiExports && (
            <div style={{ padding: 10, borderRadius: 8, border: '1px solid rgba(56,189,248,0.28)', background: '#0D1017' }}>
              <div className="section-label" style={{ color: '#38BDF8' }}>
                {t('archi.exportSection')}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
                <button
                  type="button"
                  className="pill-btn"
                  disabled={busy}
                  onClick={() => void handleArchiXml('native')}
                >
                  <FileCode2 size={12} color="#34D399" />
                  <span>{t('archi.exportNative')}</span>
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  disabled={busy}
                  onClick={() => void handleArchiXml('exchange')}
                >
                  <FileCode2 size={12} color="#38BDF8" />
                  <span>{t('archi.exportExchange')}</span>
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  disabled={busy}
                  onClick={() => void handleArchiReport('html')}
                >
                  <Globe size={12} color="#A78BFA" />
                  <span>{t('archi.exportHtml')}</span>
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  disabled={busy}
                  onClick={() => void handleArchiReport('markdown')}
                >
                  <FileText size={12} color="#F59E0B" />
                  <span>{t('archi.exportMarkdown')}</span>
                </button>
              </div>
            </div>
          )}

          <div style={{ padding: 10, borderRadius: 8, border: '1px solid #232938', background: '#0D1017' }}>
            <div className="section-label">{t('export.pngTitle', { scale: pngScale })}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button type="button" className="pill-btn" onClick={() => handlePng('dark')}>
                <Image size={12} color="var(--accent-cobalt)" />
                <span>{t('export.pngDark', { scale: pngScale })}</span>
              </button>
              <button type="button" className="pill-btn" onClick={() => handlePng('light')}>
                <Image size={12} color="#38BDF8" />
                <span>{t('export.pngLight', { scale: pngScale })}</span>
              </button>
            </div>
          </div>

          {showArchiExports && (
            <div style={{ padding: 10, borderRadius: 8, border: '1px solid rgba(56,189,248,0.28)', background: '#0D1017' }}>
              <div className="section-label" style={{ color: '#38BDF8' }}>
                {t('archi.exportSection')}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
                <button
                  type="button"
                  className="pill-btn"
                  disabled={busy}
                  onClick={() => void handleArchiXml('native')}
                >
                  <FileCode2 size={12} color="#34D399" />
                  <span>{t('archi.exportNative')}</span>
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  disabled={busy}
                  onClick={() => void handleArchiXml('exchange')}
                >
                  <FileCode2 size={12} color="#38BDF8" />
                  <span>{t('archi.exportExchange')}</span>
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  disabled={busy}
                  onClick={() => void handleArchiReport('html')}
                >
                  <Globe size={12} color="#A78BFA" />
                  <span>{t('archi.exportHtml')}</span>
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  disabled={busy}
                  onClick={() => void handleArchiReport('markdown')}
                >
                  <FileText size={12} color="#F59E0B" />
                  <span>{t('archi.exportMarkdown')}</span>
                </button>
              </div>
            </div>
          )}

          <div style={{ padding: 10, borderRadius: 8, border: '1px solid #232938', background: '#0D1017' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span className="section-label" style={{ marginBottom: 0 }}>{t('export.plantuml')}</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="pill-btn" onClick={handleCopyPlantUml}>
                  <Copy size={11} />
                  <span>{t('export.copy')}</span>
                </button>
                <button type="button" className="pill-btn" onClick={handleSavePlantUml}>
                  <Download size={11} />
                  <span>{t('export.savePuml')}</span>
                </button>
              </div>
            </div>
            <pre
              className="mono"
              style={{
                margin: 0,
                maxHeight: 160,
                overflow: 'auto',
                padding: 8,
                borderRadius: 6,
                background: '#080A0F',
                fontSize: 11,
                color: '#CBD5E1',
              }}
            >
              {plantUml || t('export.loadingPuml')}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
