import React from 'react';
import { ARCHI_CONCEPT_MAP, ARCHI_LAYER_MAP } from '../canvas/archimate';
import type { ArchiConcept } from '../types/nodus';

interface ArchiConceptIconProps {
  concept: ArchiConcept;
  size?: number;
  color?: string;
}

export const ArchiConceptIcon: React.FC<ArchiConceptIconProps> = ({
  concept,
  size = 15,
  color,
}) => {
  const meta = ARCHI_CONCEPT_MAP[concept];
  const stroke = color ?? ARCHI_LAYER_MAP[meta.layer].accent;

  const glyph = (): React.ReactNode => {
    switch (concept) {
      case 'business_actor':
        return (
          <>
            <circle cx="8" cy="4.2" r="2" />
            <path d="M8 6.4v4.4M4.8 8.2h6.4M8 10.8l-2.5 3.4M8 10.8l2.5 3.4" />
          </>
        );
      case 'stakeholder':
        return (
          <>
            <path d="M2.5 4.8h9.8a2.2 3.2 0 0 1 0 6.4H2.5a2.2 3.2 0 0 1 0-6.4Z" />
            <ellipse cx="12.3" cy="8" rx="1.6" ry="3.2" />
          </>
        );
      case 'business_role':
        return (
          <>
            <rect x="2" y="4.8" width="11" height="6.4" rx="3" />
            <ellipse cx="11.2" cy="8" rx="1.6" ry="3.2" />
          </>
        );
      case 'business_collaboration':
      case 'application_collaboration':
      case 'technology_collaboration':
        return (
          <>
            <circle cx="6.2" cy="8" r="3.6" />
            <circle cx="9.8" cy="8" r="3.6" />
          </>
        );
      case 'business_interface':
      case 'application_interface':
      case 'technology_interface':
        return (
          <>
            <line x1="2" y1="8" x2="7.2" y2="8" />
            <circle cx="10.4" cy="8" r="3.2" />
          </>
        );
      case 'business_process':
      case 'application_process':
      case 'technology_process':
        return <path d="M2.5 6.4h6.2V4.3L13.5 8l-4.8 3.7V9.6H2.5Z" />;
      case 'business_function':
      case 'application_function':
      case 'technology_function':
        return <path d="M3.2 12.2V6.4L8 3.4l4.8 3v5.8L8 9.2Z" />;
      case 'business_interaction':
      case 'application_interaction':
      case 'technology_interaction':
        return (
          <>
            <path d="M7 4a4 4 0 0 0 0 8Z" />
            <path d="M9 4a4 4 0 0 1 0 8Z" />
          </>
        );
      case 'business_event':
      case 'application_event':
      case 'technology_event':
      case 'implementation_event':
        return <path d="M2.2 4.8h8.2a3.2 3.2 0 0 1 0 6.4H2.2l2.6-3.2Z" />;
      case 'business_service':
      case 'application_service':
      case 'technology_service':
        return <rect x="2" y="4.8" width="12" height="6.4" rx="3.2" />;
      case 'business_object':
      case 'data_object':
        return (
          <>
            <rect x="2.4" y="3" width="11.2" height="10" rx="1" />
            <line x1="2.4" y1="5.8" x2="13.6" y2="5.8" />
          </>
        );
      case 'contract':
        return (
          <>
            <rect x="2.4" y="3" width="11.2" height="10" rx="1" />
            <line x1="2.4" y1="5.6" x2="13.6" y2="5.6" />
            <line x1="2.4" y1="10.4" x2="13.6" y2="10.4" />
          </>
        );
      case 'representation':
      case 'deliverable':
        return <path d="M2.4 3h11.2v8.2c-2.8 1.6-2.8-1.6-5.6 0s-2.8-1.6-5.6 0Z" />;
      case 'product':
        return (
          <>
            <rect x="2.4" y="3" width="11.2" height="10" rx="1" />
            <path d="M2.4 5.8H8V3" />
          </>
        );
      case 'application_component':
        return (
          <>
            <rect x="4.6" y="2.6" width="9" height="10.8" rx="1" />
            <rect x="2.4" y="4.6" width="3.8" height="2.4" fill="#0B0D12" />
            <rect x="2.4" y="9" width="3.8" height="2.4" fill="#0B0D12" />
          </>
        );
      case 'node':
        return <path d="M2.6 5.4 5.2 2.8h8.2v8l-2.6 2.6H2.6Zm0 0h8.2l2.6-2.6M10.8 5.4v8" />;
      case 'device':
        return (
          <>
            <rect x="2.4" y="2.8" width="11.2" height="7.4" rx="1" />
            <path d="M4.2 12.8h7.6M6 10.2l-1.8 2.6M10 10.2l1.8 2.6" />
          </>
        );
      case 'system_software':
        return (
          <>
            <circle cx="9.6" cy="6.6" r="3.4" />
            <circle cx="6.2" cy="9.6" r="3.4" />
          </>
        );
      case 'path':
      case 'distribution_network':
        return (
          <>
            <path d="M4.4 8h7.2" strokeDasharray={concept === 'path' ? '2 1.5' : undefined} />
            <path d="M5.4 5.6 2.4 8l3 2.4M10.6 5.6l3 2.4-3 2.4" />
          </>
        );
      case 'communication_network':
        return (
          <>
            <circle cx="4" cy="4.4" r="1.4" fill={stroke} />
            <circle cx="12" cy="4.4" r="1.4" fill={stroke} />
            <circle cx="4" cy="11.6" r="1.4" fill={stroke} />
            <circle cx="12" cy="11.6" r="1.4" fill={stroke} />
            <path d="M4 4.4h8l-1.2 7.2H4Z" />
          </>
        );
      case 'artifact':
        return (
          <>
            <path d="M3.2 2.4h6.6l3 3v8.2H3.2Z" />
            <path d="M9.8 2.4v3h3" />
          </>
        );
      case 'equipment':
        return (
          <>
            <circle cx="8" cy="8" r="3" />
            <path d="M8 2.8v1.6M8 11.6v1.6M2.8 8h1.6M11.6 8h1.6M4.3 4.3l1.1 1.1M10.6 10.6l1.1 1.1M11.7 4.3l-1.1 1.1M5.4 10.6l-1.1 1.1" />
          </>
        );
      case 'facility':
        return <path d="M2.5 13V6.8l3.5 2V6.8l3.5 2V3.2h3.8V13Z" />;
      case 'material':
        return <path d="M4.6 3.4h6.8l2.2 4.6-2.2 4.6H4.6L2.4 8Z" />;
      case 'resource':
        return (
          <>
            <rect x="2.4" y="4.2" width="11.2" height="7.6" rx="1" />
            <path d="M4.8 6.4v3.2M7.6 6.4v3.2M10.4 6.4v3.2" />
          </>
        );
      case 'capability':
        return (
          <>
            <rect x="3" y="9" width="3" height="3.2" />
            <rect x="6.4" y="6" width="3" height="6.2" />
            <rect x="9.8" y="3" width="3" height="9.2" />
          </>
        );
      case 'value_stream':
        return <path d="M2.2 4.6h8.2L13.6 8l-3.2 3.4H2.2L4.6 8Z" />;
      case 'course_of_action':
        return (
          <>
            <circle cx="9.6" cy="9.4" r="3.4" />
            <circle cx="9.6" cy="9.4" r="1.1" fill={stroke} />
            <path d="M2.8 3.2 8 8.2M6.2 3.2H2.8v3.4" />
          </>
        );
      case 'driver':
        return (
          <>
            <circle cx="8" cy="8" r="4" />
            <path d="M8 2.4v11.2M2.4 8h11.2M4 4l8 8M12 4l-8 8" />
          </>
        );
      case 'assessment':
        return (
          <>
            <circle cx="6.8" cy="6.8" r="3.6" />
            <line x1="9.4" y1="9.4" x2="13.2" y2="13.2" strokeWidth="1.8" />
          </>
        );
      case 'goal':
        return (
          <>
            <circle cx="8" cy="8" r="5" />
            <circle cx="8" cy="8" r="2.7" />
            <circle cx="8" cy="8" r="1" fill={stroke} />
          </>
        );
      case 'outcome':
        return (
          <>
            <circle cx="8" cy="8.4" r="4.4" />
            <circle cx="8" cy="8.4" r="1.4" fill={stroke} />
            <path d="m13 3-4.6 4.8" />
          </>
        );
      case 'principle':
        return (
          <>
            <path d="M4.6 2.8h6.8l2 2v6.4l-2 2H4.6l-2-2V4.8Z" />
            <line x1="8" y1="5.2" x2="8" y2="9" />
            <circle cx="8" cy="10.8" r="0.7" fill={stroke} />
          </>
        );
      case 'requirement':
        return <path d="M4.6 3.4h6.8l2 2v5.2l-2 2H4.6l-2-2V5.4Z" />;
      case 'constraint':
        return (
          <>
            <path d="M4.6 3.4h6.8l2 2v5.2l-2 2H4.6l-2-2V5.4Z" />
            <line x1="5" y1="11.2" x2="11" y2="4.8" />
          </>
        );
      case 'meaning':
        return <path d="M4.2 11a2.4 2.4 0 0 1-.4-4.7 3.2 3.2 0 0 1 6-.8 2.4 2.4 0 0 1 1.8 4.5Z" />;
      case 'value':
        return <ellipse cx="8" cy="8" rx="5.5" ry="3.6" />;
      case 'work_package':
        return <rect x="2.4" y="4.2" width="11.2" height="7.6" rx="2.8" />;
      case 'plateau':
        return (
          <>
            <rect x="2.6" y="3.2" width="8.6" height="2.4" />
            <rect x="3.8" y="6.8" width="8.6" height="2.4" />
            <rect x="5" y="10.4" width="8.6" height="2.4" />
          </>
        );
      case 'gap':
        return (
          <>
            <circle cx="8" cy="6.6" r="3.4" />
            <path d="M3.2 12.6h9.6M8 10v2.6" />
          </>
        );
      case 'grouping':
        return (
          <>
            <path d="M2.4 5V3.4h4.4l1 1.6h5.8v7.6H2.4Z" strokeDasharray="2 1.2" />
          </>
        );
      case 'location':
        return (
          <>
            <path d="M8 13.4s4-3.6 4-6.4a4 4 0 1 0-8 0c0 2.8 4 6.4 4 6.4Z" />
            <circle cx="8" cy="7" r="1.3" fill={stroke} />
          </>
        );
      case 'and_junction':
        return <circle cx="8" cy="8" r="4.5" fill={stroke} />;
      case 'or_junction':
        return <circle cx="8" cy="8" r="4.5" fill="none" strokeWidth="1.8" />;
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke={stroke}
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0 }}
    >
      {glyph()}
    </svg>
  );
};
