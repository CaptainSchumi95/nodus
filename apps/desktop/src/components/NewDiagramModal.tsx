import React, { useEffect, useState } from 'react';
import { LayoutTemplate, X } from 'lucide-react';
import { ARCHI_VIEWPOINTS } from '../canvas/archimate';
import { useI18n } from '../i18n';
import { getLocalizedDiagramCatalog } from '../i18n/palette';
import type { ArchiViewpoint, DiagramKind, Package, ProjectMode } from '../types/nodus';

interface NewDiagramModalProps {
  open: boolean;
  projectMode?: ProjectMode;
  initialKind?: DiagramKind;
  packages: Package[];
  onCreate: (name: string, kind: DiagramKind, viewpoint?: ArchiViewpoint | null) => void;
  onClose: () => void;
}

export const NewDiagramModal: React.FC<NewDiagramModalProps> = ({
  open,
  projectMode = 'modeling',
  initialKind,
  packages,
  onCreate,
  onClose,
}) => {
  const { locale, t } = useI18n();
  const catalog = getLocalizedDiagramCatalog(locale);
  const defaultKind: DiagramKind =
    initialKind ?? (projectMode === 'archimate' ? 'archimate_view' : 'class');
  const [selectedKind, setSelectedKind] = useState<DiagramKind>(defaultKind);
  const [name, setName] = useState('Class Diagram');
  const [ownerPkgId, setOwnerPkgId] = useState<string>('');
  const [viewpoint, setViewpoint] = useState<ArchiViewpoint>('layered');

  useEffect(() => {
    if (open) {
      const cat = getLocalizedDiagramCatalog(locale);
      const nextDefault: DiagramKind =
        initialKind ?? (projectMode === 'archimate' ? 'archimate_view' : 'class');
      setSelectedKind(nextDefault);
      const info = cat.find((d) => d.kind === nextDefault);
      setName(info?.defaultName ?? 'Diagram');
      setOwnerPkgId(packages[0]?.id ?? '');
      setViewpoint('layered');
    }
  }, [open, initialKind, projectMode, packages, locale]);

  if (!open) return null;

  const activeInfo = catalog.find((d) => d.kind === selectedKind) ?? catalog[0]!;
  const groups: Array<'ArchiMate 3.2' | 'UML 2.5' | 'BPMN 2.0' | 'Business Modeling'> =
    projectMode === 'archimate'
      ? ['ArchiMate 3.2']
      : ['UML 2.5', 'BPMN 2.0', 'Business Modeling'];

  const handleSelectKind = (kind: DiagramKind) => {
    const prevDefault = activeInfo.defaultName;
    const nextInfo = catalog.find((d) => d.kind === kind);
    setSelectedKind(kind);
    if (nextInfo && (name === prevDefault || !name.trim())) {
      setName(nextInfo.defaultName);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreate(
      name.trim() || activeInfo.defaultName,
      selectedKind,
      selectedKind === 'archimate_view' ? viewpoint : null,
    );
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="modal-card"
        style={{ width: 'min(680px, calc(94vw / var(--ui-scale, 1)))' }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <div className="panel-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <LayoutTemplate size={14} color="var(--accent-cobalt)" />
            <span>{t('newDiagram.header', { title: activeInfo.title.toUpperCase() })}</span>
          </span>
          <button type="button" className="dock-btn" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '235px 1fr', minHeight: 330 }}>
          <div style={{ borderRight: '1px solid #232938', padding: 10, background: '#0D1017', overflowY: 'auto' }}>
            {groups.map((grp) => (
              <div key={grp} style={{ marginBottom: 10 }}>
                <div className="section-label" style={{ padding: '2px 6px' }}>
                  {grp}
                </div>
                {catalog
                  .filter((d) => d.group === grp)
                  .map((item) => {
                    const isAct = item.kind === selectedKind;
                    return (
                      <button
                        key={item.kind}
                        type="button"
                        className={`tree-row ${isAct ? 'active' : ''}`}
                        style={{
                          width: '100%',
                          border: 'none',
                          background: isAct ? undefined : 'transparent',
                          textAlign: 'left',
                        }}
                        onClick={() => handleSelectKind(item.kind)}
                      >
                        <span>{item.title}</span>
                      </button>
                    );
                  })}
              </div>
            ))}
          </div>

          <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 160px', gap: 10 }}>
              <div>
                <div className="section-label">{t('newDiagram.name')}</div>
                <input
                  autoFocus
                  className="input-dark"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('newDiagram.namePlaceholder')}
                />
              </div>
              <div>
                <div className="section-label">{t('newDiagram.ownerPkg')}</div>
                <select
                  className="input-dark"
                  value={ownerPkgId}
                  onChange={(e) => setOwnerPkgId(e.target.value)}
                >
                  {packages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {selectedKind === 'archimate_view' && (
              <div>
                <div className="section-label">{t('archi.viewpoint')}</div>
                <select
                  className="input-dark"
                  value={viewpoint}
                  onChange={(e) => setViewpoint(e.target.value as ArchiViewpoint)}
                >
                  {ARCHI_VIEWPOINTS.map((vp) => (
                    <option key={vp.id} value={vp.id}>
                      {locale === 'sk' ? vp.labelSk : vp.labelEn}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <div className="section-label">{t('newDiagram.preview')}</div>
              <div
                style={{
                  borderRadius: 8,
                  border: '1px solid #232938',
                  background: '#0B0D12',
                  padding: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  height: 152,
                }}
              >
                <DiagramMiniPreview kind={selectedKind} />
              </div>
            </div>

            <div style={{ fontSize: 12, color: '#94A3B8', lineHeight: 1.45, flex: 1 }}>
              {activeInfo.description}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 8, borderTop: '1px solid #232938' }}>
              <button type="button" className="pill-btn" onClick={onClose}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="pill-btn primary">
                {t('newDiagram.submit')}
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
};

const DiagramMiniPreview: React.FC<{ kind: DiagramKind }> = ({ kind }) => {
  switch (kind) {
    case 'class':
      return (
        <svg width="320" height="120" viewBox="0 0 320 120">
          <rect x="20" y="14" width="106" height="44" rx="6" fill="#141924" stroke="#38BDF8" strokeWidth="1.4" />
          <text x="73" y="31" textAnchor="middle" fill="#38BDF8" fontSize="9">&lt;&lt;interface&gt;&gt;</text>
          <text x="73" y="47" textAnchor="middle" fill="#F1F5F9" fontSize="11" fontWeight="700">IPayment</text>
          <rect x="20" y="76" width="106" height="34" rx="6" fill="#141924" stroke="#4F8CFF" strokeWidth="1.4" />
          <text x="73" y="97" textAnchor="middle" fill="#F1F5F9" fontSize="11" fontWeight="700">Order</text>
          <rect x="190" y="76" width="106" height="34" rx="6" fill="#141924" stroke="#A78BFA" strokeWidth="1.4" />
          <text x="243" y="97" textAnchor="middle" fill="#F1F5F9" fontSize="11" fontWeight="700">OrderStatus</text>
          <line x1="73" y1="76" x2="73" y2="62" stroke="#64748B" strokeWidth="1.3" strokeDasharray="3 2" />
          <polygon points="73,58 69,65 77,65" fill="#0B0D12" stroke="#64748B" strokeWidth="1.2" />
          <line x1="126" y1="93" x2="188" y2="93" stroke="#64748B" strokeWidth="1.3" />
        </svg>
      );
    case 'use_case':
      return (
        <svg width="320" height="120" viewBox="0 0 320 120">
          <circle cx="42" cy="38" r="8" fill="none" stroke="#34D399" strokeWidth="1.6" />
          <line x1="42" y1="46" x2="42" y2="70" stroke="#34D399" strokeWidth="1.6" />
          <line x1="28" y1="54" x2="56" y2="54" stroke="#34D399" strokeWidth="1.6" />
          <line x1="42" y1="70" x2="32" y2="88" stroke="#34D399" strokeWidth="1.6" />
          <line x1="42" y1="70" x2="52" y2="88" stroke="#34D399" strokeWidth="1.6" />
          <rect x="100" y="10" width="198" height="100" rx="8" fill="none" stroke="#2A3244" strokeDasharray="4 3" />
          <ellipse cx="164" cy="44" rx="44" ry="18" fill="#141924" stroke="#34D399" strokeWidth="1.4" />
          <text x="164" y="48" textAnchor="middle" fill="#F1F5F9" fontSize="10">Place Order</text>
          <ellipse cx="242" cy="82" rx="44" ry="18" fill="#141924" stroke="#34D399" strokeWidth="1.4" />
          <text x="242" y="86" textAnchor="middle" fill="#F1F5F9" fontSize="10">Pay</text>
          <line x1="56" y1="54" x2="120" y2="44" stroke="#64748B" strokeWidth="1.3" />
          <line x1="196" y1="56" x2="216" y2="68" stroke="#64748B" strokeWidth="1.2" strokeDasharray="3 2" />
        </svg>
      );
    case 'sequence':
      return (
        <svg width="320" height="120" viewBox="0 0 320 120">
          <rect x="28" y="10" width="66" height="24" rx="5" fill="#141924" stroke="#34D399" strokeWidth="1.3" />
          <text x="61" y="26" textAnchor="middle" fill="#F1F5F9" fontSize="10">Client</text>
          <rect x="130" y="10" width="66" height="24" rx="5" fill="#141924" stroke="#4F8CFF" strokeWidth="1.3" />
          <text x="163" y="26" textAnchor="middle" fill="#F1F5F9" fontSize="10">API</text>
          <rect x="232" y="10" width="66" height="24" rx="5" fill="#141924" stroke="#38BDF8" strokeWidth="1.3" />
          <text x="265" y="26" textAnchor="middle" fill="#F1F5F9" fontSize="10">Gateway</text>
          <line x1="61" y1="34" x2="61" y2="108" stroke="#2A3244" strokeDasharray="3 3" />
          <line x1="163" y1="34" x2="163" y2="108" stroke="#2A3244" strokeDasharray="3 3" />
          <line x1="265" y1="34" x2="265" y2="108" stroke="#2A3244" strokeDasharray="3 3" />
          <line x1="61" y1="54" x2="161" y2="54" stroke="#94A3B8" strokeWidth="1.4" />
          <line x1="163" y1="74" x2="263" y2="74" stroke="#94A3B8" strokeWidth="1.4" />
          <line x1="265" y1="94" x2="63" y2="94" stroke="#94A3B8" strokeWidth="1.2" strokeDasharray="4 3" />
        </svg>
      );
    case 'activity':
      return (
        <svg width="320" height="120" viewBox="0 0 320 120">
          <circle cx="42" cy="60" r="8" fill="#E2E8F0" />
          <rect x="74" y="42" width="74" height="36" rx="14" fill="#141924" stroke="#4F8CFF" strokeWidth="1.4" />
          <text x="111" y="64" textAnchor="middle" fill="#F1F5F9" fontSize="10">Validate</text>
          <polygon points="184,44 200,60 184,76 168,60" fill="#141924" stroke="#F59E0B" strokeWidth="1.5" />
          <rect x="220" y="42" width="54" height="36" rx="14" fill="#141924" stroke="#34D399" strokeWidth="1.4" />
          <text x="247" y="64" textAnchor="middle" fill="#F1F5F9" fontSize="10">Ship</text>
          <circle cx="294" cy="60" r="9" fill="none" stroke="#E2E8F0" strokeWidth="1.5" />
          <circle cx="294" cy="60" r="5" fill="#E2E8F0" />
          <line x1="50" y1="60" x2="74" y2="60" stroke="#64748B" strokeWidth="1.3" />
          <line x1="148" y1="60" x2="168" y2="60" stroke="#64748B" strokeWidth="1.3" />
          <line x1="200" y1="60" x2="220" y2="60" stroke="#64748B" strokeWidth="1.3" />
          <line x1="274" y1="60" x2="285" y2="60" stroke="#64748B" strokeWidth="1.3" />
        </svg>
      );
    case 'state_machine':
      return (
        <svg width="320" height="120" viewBox="0 0 320 120">
          <circle cx="38" cy="60" r="8" fill="#E2E8F0" />
          <rect x="70" y="34" width="84" height="52" rx="10" fill="#141924" stroke="#38BDF8" strokeWidth="1.4" />
          <line x1="70" y1="54" x2="154" y2="54" stroke="#232938" />
          <text x="112" y="48" textAnchor="middle" fill="#F1F5F9" fontSize="10" fontWeight="600">Draft</text>
          <text x="112" y="72" textAnchor="middle" fill="#94A3B8" fontSize="8">entry / init()</text>
          <rect x="192" y="34" width="84" height="52" rx="10" fill="#141924" stroke="#34D399" strokeWidth="1.4" />
          <line x1="192" y1="54" x2="276" y2="54" stroke="#232938" />
          <text x="234" y="48" textAnchor="middle" fill="#F1F5F9" fontSize="10" fontWeight="600">Paid</text>
          <text x="234" y="72" textAnchor="middle" fill="#94A3B8" fontSize="8">do / capture</text>
          <line x1="46" y1="60" x2="70" y2="60" stroke="#64748B" strokeWidth="1.3" />
          <line x1="154" y1="60" x2="192" y2="60" stroke="#94A3B8" strokeWidth="1.4" />
        </svg>
      );
    case 'component':
      return (
        <svg width="320" height="120" viewBox="0 0 320 120">
          <rect x="26" y="24" width="124" height="72" rx="4" fill="#10141D" stroke="#4F8CFF" strokeWidth="1.4" />
          <text x="88" y="44" textAnchor="middle" fill="#60A5FA" fontSize="8">«component»</text>
          <text x="88" y="64" textAnchor="middle" fill="#F1F5F9" fontSize="11" fontWeight="600">OrderService</text>
          <rect x="182" y="24" width="112" height="72" rx="4" fill="#10141D" stroke="#A78BFA" strokeWidth="1.4" />
          <text x="238" y="44" textAnchor="middle" fill="#A78BFA" fontSize="8">«artifact»</text>
          <text x="238" y="64" textAnchor="middle" fill="#F1F5F9" fontSize="11" fontWeight="600">orders.jar</text>
          <line x1="150" y1="60" x2="182" y2="60" stroke="#94A3B8" strokeWidth="1.2" strokeDasharray="4 3" />
        </svg>
      );
    case 'bpmn':
      return (
        <svg width="320" height="120" viewBox="0 0 320 120">
          <rect x="12" y="12" width="296" height="96" rx="8" fill="#10141D" stroke="#2A3244" />
          <line x1="34" y1="12" x2="34" y2="108" stroke="#2A3244" />
          <circle cx="62" cy="60" r="12" fill="#141924" stroke="#34D399" strokeWidth="2" />
          <rect x="96" y="42" width="70" height="36" rx="7" fill="#141924" stroke="#4F8CFF" strokeWidth="1.4" />
          <text x="131" y="64" textAnchor="middle" fill="#F1F5F9" fontSize="10">Charge</text>
          <polygon points="204,42 222,60 204,78 186,60" fill="#141924" stroke="#A78BFA" strokeWidth="1.8" />
          <text x="204" y="64" textAnchor="middle" fill="#A78BFA" fontSize="11" fontWeight="700">X</text>
          <circle cx="268" cy="60" r="12" fill="#141924" stroke="#34D399" strokeWidth="3" />
          <line x1="74" y1="60" x2="96" y2="60" stroke="#64748B" strokeWidth="1.3" />
          <line x1="166" y1="60" x2="186" y2="60" stroke="#64748B" strokeWidth="1.3" />
          <line x1="222" y1="60" x2="256" y2="60" stroke="#64748B" strokeWidth="1.3" />
        </svg>
      );
    case 'eriksson_penker':
      return (
        <svg width="320" height="120" viewBox="0 0 320 120">
          <rect x="14" y="44" width="68" height="32" rx="5" fill="#141924" stroke="#38BDF8" strokeWidth="1.3" />
          <text x="48" y="64" textAnchor="middle" fill="#F1F5F9" fontSize="9.5">Input</text>
          <polygon points="104,40 198,40 214,60 198,80 104,80" fill="#141924" stroke="#4F8CFF" strokeWidth="1.6" />
          <text x="155" y="64" textAnchor="middle" fill="#F1F5F9" fontSize="10" fontWeight="700">&lt;&lt;process&gt;&gt;</text>
          <rect x="236" y="44" width="68" height="32" rx="5" fill="#141924" stroke="#34D399" strokeWidth="1.3" />
          <text x="270" y="64" textAnchor="middle" fill="#F1F5F9" fontSize="9.5">Output</text>
          <ellipse cx="158" cy="18" rx="44" ry="12" fill="#141924" stroke="#34D399" strokeWidth="1.3" />
          <text x="158" y="21" textAnchor="middle" fill="#34D399" fontSize="9">&lt;&lt;goal&gt;&gt;</text>
          <line x1="82" y1="60" x2="104" y2="60" stroke="#64748B" strokeWidth="1.3" />
          <line x1="214" y1="60" x2="236" y2="60" stroke="#64748B" strokeWidth="1.3" />
          <line x1="158" y1="30" x2="158" y2="40" stroke="#64748B" strokeDasharray="3 2" />
        </svg>
      );
    case 'archimate_view':
      return (
        <svg width="320" height="120" viewBox="0 0 320 120">
          <rect x="20" y="10" width="90" height="24" rx="4" fill="#161C28" stroke="#F59E0B" strokeWidth="1.3" />
          <text x="65" y="25" textAnchor="middle" fill="#F1F5F9" fontSize="9.5">Strategy Goal</text>
          <rect x="130" y="10" width="168" height="24" rx="8" fill="#161C28" stroke="#EAB308" strokeWidth="1.3" />
          <text x="214" y="25" textAnchor="middle" fill="#F1F5F9" fontSize="9.5">Business Process</text>
          <rect x="44" y="48" width="232" height="26" rx="4" fill="#161C28" stroke="#38BDF8" strokeWidth="1.3" />
          <text x="160" y="65" textAnchor="middle" fill="#38BDF8" fontSize="10" fontWeight="700">Application Service</text>
          <polygon points="48,90 54,84 276,84 276,106 270,112 48,112" fill="#161C28" stroke="#34D399" strokeWidth="1.3" />
          <text x="162" y="102" textAnchor="middle" fill="#34D399" fontSize="9.5">Cloud Node</text>
          <line x1="160" y1="48" x2="214" y2="34" stroke="#64748B" strokeWidth="1.2" />
          <line x1="160" y1="84" x2="160" y2="74" stroke="#64748B" strokeDasharray="3 2" strokeWidth="1.2" />
        </svg>
      );
    case 'archimate_sketch':
      return (
        <svg width="320" height="120" viewBox="0 0 320 120">
          <rect x="18" y="14" width="124" height="92" rx="5" fill="#111620" stroke="#64748B" strokeDasharray="4 3" />
          <text x="28" y="28" fill="#94A3B8" fontSize="9">GROUP</text>
          <polygon points="32,38 118,38 128,48 128,94 32,94" fill="#262012" stroke="#F59E0B" strokeWidth="1.3" />
          <text x="80" y="68" textAnchor="middle" fill="#F1F5F9" fontSize="10">Idea Sticky</text>
          <polygon points="172,30 278,30 288,40 288,92 172,92" fill="#102432" stroke="#38BDF8" strokeWidth="1.3" />
          <text x="230" y="64" textAnchor="middle" fill="#F1F5F9" fontSize="10">Next Action</text>
          <line x1="128" y1="64" x2="172" y2="64" stroke="#64748B" strokeWidth="1.4" />
        </svg>
      );
  }
};
