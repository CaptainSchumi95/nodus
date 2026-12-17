import React from 'react';
import {
  Activity,
  ArrowLeftRight,
  Box,
  Compass,
  GitFork,
  Layers,
  PenTool,
  Table2,
  Users,
  Workflow,
} from 'lucide-react';
import type { DiagramKind } from '../types/nodus';

export function diagramKindColor(kind: DiagramKind): string {
  switch (kind) {
    case 'class':
      return '#4F8CFF';
    case 'use_case':
      return '#A78BFA';
    case 'sequence':
      return '#38BDF8';
    case 'activity':
      return '#34D399';
    case 'state_machine':
      return '#F59E0B';
    case 'component':
      return '#38BDF8';
    case 'bpmn':
      return '#34D399';
    case 'eriksson_penker':
      return '#F59E0B';
    case 'archimate_view':
      return '#38BDF8';
    case 'archimate_sketch':
      return '#F59E0B';
  }
}

export function renderDiagramIcon(kind: DiagramKind, size = 13): React.ReactNode {
  const color = diagramKindColor(kind);
  switch (kind) {
    case 'class':
      return <Table2 size={size} color={color} style={{ flexShrink: 0 }} />;
    case 'use_case':
      return <Users size={size} color={color} style={{ flexShrink: 0 }} />;
    case 'sequence':
      return <ArrowLeftRight size={size} color={color} style={{ flexShrink: 0 }} />;
    case 'activity':
      return <Activity size={size} color={color} style={{ flexShrink: 0 }} />;
    case 'state_machine':
      return <GitFork size={size} color={color} style={{ flexShrink: 0 }} />;
    case 'component':
      return <Box size={size} color={color} style={{ flexShrink: 0 }} />;
    case 'bpmn':
      return <Workflow size={size} color={color} style={{ flexShrink: 0 }} />;
    case 'eriksson_penker':
      return <Compass size={size} color={color} style={{ flexShrink: 0 }} />;
    case 'archimate_view':
      return <Layers size={size} color={color} style={{ flexShrink: 0 }} />;
    case 'archimate_sketch':
      return <PenTool size={size} color={color} style={{ flexShrink: 0 }} />;
  }
}
