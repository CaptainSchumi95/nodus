import type { ActiveTool, DiagramKind, RelationKind } from '../types/nodus';
import { ARCHI_CONCEPT_MAP, ARCHI_LAYER_MAP, ARCHI_RELATIONS } from './archimate';

export interface ToolSpec {
  tool: ActiveTool;
  label: string;
  shortLabel: string;
  description: string;
  accent: string;
  relationKind?: RelationKind;
  hint: string;
}

export interface PaletteSection {
  title: string;
  items: ToolSpec[];
}

export interface RelationOption {
  kind: RelationKind;
  label: string;
  description: string;
}

export interface DiagramTypeInfo {
  kind: DiagramKind;
  group: 'UML 2.5' | 'BPMN 2.0' | 'Business Modeling' | 'ArchiMate 3.2';
  title: string;
  defaultName: string;
  description: string;
}

export const DIAGRAM_TYPE_CATALOG: DiagramTypeInfo[] = [
  {
    kind: 'archimate_view',
    group: 'ArchiMate 3.2',
    title: 'ArchiMate 3.2 View',
    defaultName: 'Layered Architecture View',
    description:
      'Full ArchiMate 3.2 layered modeling across Strategy, Business, Application, Technology, Physical, Motivation, and Implementation.',
  },
  {
    kind: 'archimate_sketch',
    group: 'ArchiMate 3.2',
    title: 'Architecture Sketch',
    defaultName: 'Architecture Sketch',
    description:
      'Freeform architecture whiteboard with sticky notes, groups, and lightweight connections for early workshops.',
  },
  {
    kind: 'class',
    group: 'UML 2.5',
    title: 'Class Diagram',
    defaultName: 'Class Diagram',
    description:
      'Models domain entities, classes, interfaces, enums, attributes, operations, and structural relationships (inheritance, composition, dependencies).',
  },
  {
    kind: 'use_case',
    group: 'UML 2.5',
    title: 'Use Case Diagram',
    defaultName: 'Use Case Diagram',
    description:
      'Captures external actors, system boundaries, functional use cases, and <<include>> / <<extend>> behavioral dependencies.',
  },
  {
    kind: 'sequence',
    group: 'UML 2.5',
    title: 'Sequence Diagram',
    defaultName: 'Sequence Diagram',
    description:
      'Visualizes chronological message exchanges across lifelines, activation bars, and alt / opt / loop combined fragments.',
  },
  {
    kind: 'activity',
    group: 'UML 2.5',
    title: 'Activity Diagram',
    defaultName: 'Activity Diagram',
    description:
      'Models workflows, actions, decisions, parallel fork/join bars, and swimlanes using UML 2.5 activity semantics.',
  },
  {
    kind: 'state_machine',
    group: 'UML 2.5',
    title: 'State Machine Diagram',
    defaultName: 'State Machine',
    description:
      'Captures lifecycle states with entry / do / exit behaviors, initial/final pseudostates, choice nodes, and guarded transitions.',
  },
  {
    kind: 'component',
    group: 'UML 2.5',
    title: 'Component & Deployment',
    defaultName: 'Component Diagram',
    description:
      'Models modular UML <<component>> subsystems, provided interfaces, deployment artifacts, and 3D physical/cloud nodes.',
  },
  {
    kind: 'bpmn',
    group: 'BPMN 2.0',
    title: 'BPMN Process Diagram',
    defaultName: 'BPMN Process',
    description:
      'Models executable business workflows across pools, swimlanes, start/intermediate/end/error-boundary events, tasks, gateways, and data stores.',
  },
  {
    kind: 'eriksson_penker',
    group: 'Business Modeling',
    title: 'Eriksson-Penker Process',
    defaultName: 'Eriksson-Penker Process',
    description:
      'Models high-level business processes with inputs, outputs, controlling rules, business goals (<<achieve>>), and supporting people/IT resources.',
  },
];

export const RELATION_OPTIONS: Record<DiagramKind, RelationOption[]> = {
  class: [
    { kind: 'association', label: 'Association', description: 'Structural relationship between two classifiers' },
    { kind: 'directed_association', label: 'Directed Assoc', description: 'Navigable association pointing to target' },
    { kind: 'aggregation', label: 'Aggregation', description: 'Shared whole-part ownership (hollow diamond)' },
    { kind: 'composition', label: 'Composition', description: 'Exclusive lifecycle ownership (filled diamond)' },
    { kind: 'generalization', label: 'Generalization', description: 'Class or interface inheritance (solid hollow arrow)' },
    { kind: 'realization', label: 'Realization', description: 'Class implements Interface contract (dashed hollow arrow)' },
    { kind: 'dependency', label: 'Dependency', description: 'Usage dependency between elements (dashed arrow)' },
    { kind: 'note_link', label: 'Note Link', description: 'Attaches a Note annotation to a model element' },
  ],
  use_case: [
    { kind: 'association', label: 'Association', description: 'Actor interacts with a Use Case' },
    { kind: 'include', label: '<<include>>', description: 'Base use case unconditionally invokes target use case' },
    { kind: 'extend', label: '<<extend>>', description: 'Optional extension behavior attached to base use case' },
    { kind: 'generalization', label: 'Generalization', description: 'Specialized Actor or Use Case' },
    { kind: 'note_link', label: 'Note Link', description: 'Attaches a Note annotation' },
  ],
  sequence: [
    { kind: 'sync_message', label: 'Sync Call', description: 'Synchronous blocking call (solid filled arrow)' },
    { kind: 'async_message', label: 'Async Call', description: 'Asynchronous signal/call (open arrow)' },
    { kind: 'return_message', label: 'Return', description: 'Reply message back to caller (dashed open arrow)' },
    { kind: 'create_message', label: 'Create', description: 'Instantiates target participant' },
    { kind: 'destroy_message', label: 'Destroy', description: 'Terminates target participant' },
  ],
  activity: [
    { kind: 'control_flow', label: 'Control Flow', description: 'Directed control flow between actions, decisions, and forks' },
    { kind: 'object_flow', label: 'Object Flow', description: 'Dashed data/object transfer flow between actions' },
    { kind: 'note_link', label: 'Note Link', description: 'Attaches a Note annotation' },
  ],
  state_machine: [
    { kind: 'transition', label: 'Transition', description: 'Event-triggered or guarded transition between states' },
    { kind: 'note_link', label: 'Note Link', description: 'Attaches a Note annotation' },
  ],
  component: [
    { kind: 'dependency', label: 'Dependency', description: 'Usage or deployment dependency (dashed arrow)' },
    { kind: 'realization', label: 'Realization', description: 'Component implements an Interface contract' },
    { kind: 'association', label: 'Association', description: 'Structural connector between components/nodes' },
    { kind: 'composition', label: 'Composition', description: 'Strict part ownership' },
    { kind: 'note_link', label: 'Note Link', description: 'Attaches a Note annotation' },
  ],
  bpmn: [
    { kind: 'sequence_flow', label: 'Sequence Flow', description: 'Control-flow order between tasks, gateways, and events' },
    { kind: 'message_flow', label: 'Message Flow', description: 'Cross-lane or cross-pool message handoff (dashed)' },
    { kind: 'data_association', label: 'Data Assoc', description: 'Reads or writes a Data Store cylinder (dotted)' },
    { kind: 'note_link', label: 'Note Link', description: 'Attaches a Note annotation' },
  ],
  eriksson_penker: [
    { kind: 'ep_input', label: 'Input', description: 'Information or physical input consumed by process' },
    { kind: 'ep_output', label: 'Output', description: 'Physical or information output produced by process' },
    { kind: 'ep_control', label: '<<control>>', description: 'Rule or policy governing the process' },
    { kind: 'ep_achieve', label: '<<achieve>>', description: 'Goal satisfied by executing the process (dashed)' },
    { kind: 'ep_supply', label: '<<supply>>', description: 'People or IT system supporting the process' },
    { kind: 'note_link', label: 'Note Link', description: 'Attaches a Note annotation' },
  ],
  archimate_view: [
    ...ARCHI_RELATIONS.map((r) => ({
      kind: r.relationKind,
      label: r.labelEn,
      description: r.hintEn,
    })),
    { kind: 'note_link', label: 'Note Link', description: 'Attaches a Note annotation' },
  ],
  archimate_sketch: [
    { kind: 'archi_association', label: 'Association', description: 'Freeform link between sketch cards' },
    { kind: 'archi_flow', label: 'Flow', description: 'Directional flow arrow between steps or concepts' },
    { kind: 'archi_triggering', label: 'Triggering', description: 'Causal sequence arrow' },
    { kind: 'archi_influence', label: 'Influence', description: 'Dashed influence arrow' },
    { kind: 'note_link', label: 'Note Link', description: 'Attaches a Note annotation' },
  ],
};

export function getDockTools(kind: DiagramKind): ToolSpec[] {
  switch (kind) {
    case 'class':
      return [
        {
          tool: 'create_class',
          label: 'Class',
          shortLabel: 'Class',
          description: 'Create a concrete UML Class',
          accent: '#4F8CFF',
          hint: 'CLASS · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_abstract_class',
          label: 'Abstract Class',
          shortLabel: 'Abstract',
          description: 'Create an abstract UML Class',
          accent: '#A78BFA',
          hint: 'ABSTRACT CLASS · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_interface',
          label: 'Interface',
          shortLabel: 'Interface',
          description: 'Create a UML <<interface>> contract',
          accent: '#38BDF8',
          hint: 'INTERFACE · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_enum',
          label: 'Enumeration',
          shortLabel: 'Enum',
          description: 'Create a UML <<enum>> with literals',
          accent: '#A78BFA',
          hint: 'ENUM · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_package_node',
          label: 'Package',
          shortLabel: 'Package',
          description: 'Place a UML Package container',
          accent: '#94A3B8',
          hint: 'PACKAGE · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_note',
          label: 'Note',
          shortLabel: 'Note',
          description: 'Place a documentation Note',
          accent: '#F59E0B',
          hint: 'NOTE · Click on canvas to place · Esc to cancel',
        },
      ];
    case 'use_case':
      return [
        {
          tool: 'create_actor',
          label: 'Actor',
          shortLabel: 'Actor',
          description: 'Create an external Actor role',
          accent: '#34D399',
          hint: 'ACTOR · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_use_case',
          label: 'Use Case',
          shortLabel: 'Use Case',
          description: 'Create a system Use Case ellipse',
          accent: '#34D399',
          hint: 'USE CASE · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_boundary',
          label: 'System Boundary',
          shortLabel: 'Boundary',
          description: 'Place a System Boundary frame',
          accent: '#94A3B8',
          hint: 'BOUNDARY · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_note',
          label: 'Note',
          shortLabel: 'Note',
          description: 'Place a documentation Note',
          accent: '#F59E0B',
          hint: 'NOTE · Click on canvas to place · Esc to cancel',
        },
      ];
    case 'sequence':
      return [
        {
          tool: 'create_lifeline_actor',
          label: 'Actor Lifeline',
          shortLabel: 'Actor',
          description: 'Add an Actor participant lifeline',
          accent: '#34D399',
          hint: 'ACTOR LIFELINE · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_lifeline',
          label: 'Service Lifeline',
          shortLabel: 'Lifeline',
          description: 'Add a Service / Object lifeline',
          accent: '#4F8CFF',
          hint: 'LIFELINE · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_fragment_alt',
          label: 'Alt Fragment',
          shortLabel: 'Alt',
          description: 'Place an ALT [if / else] combined fragment',
          accent: '#A78BFA',
          hint: 'ALT FRAGMENT · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_fragment_loop',
          label: 'Loop Fragment',
          shortLabel: 'Loop',
          description: 'Place a LOOP combined fragment',
          accent: '#A78BFA',
          hint: 'LOOP FRAGMENT · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_note',
          label: 'Note',
          shortLabel: 'Note',
          description: 'Place a documentation Note',
          accent: '#F59E0B',
          hint: 'NOTE · Click on canvas to place · Esc to cancel',
        },
      ];
    case 'activity':
      return [
        {
          tool: 'create_activity_initial',
          label: 'Initial Node',
          shortLabel: 'Initial',
          description: 'Activity start filled circle',
          accent: '#34D399',
          hint: 'INITIAL NODE · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_activity_action',
          label: 'Action',
          shortLabel: 'Action',
          description: 'Executable activity action step',
          accent: '#4F8CFF',
          hint: 'ACTION · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_activity_decision',
          label: 'Decision',
          shortLabel: 'Decision',
          description: 'Decision / Merge diamond branch',
          accent: '#A78BFA',
          hint: 'DECISION · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_activity_fork',
          label: 'Fork / Join',
          shortLabel: 'Fork',
          description: 'Concurrent synchronization bar',
          accent: '#38BDF8',
          hint: 'FORK / JOIN · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_activity_final',
          label: 'Activity Final',
          shortLabel: 'Final',
          description: 'Activity termination bullseye',
          accent: '#F87171',
          hint: 'ACTIVITY FINAL · Click on canvas to place · Esc to cancel',
        },
      ];
    case 'state_machine':
      return [
        {
          tool: 'create_state_initial',
          label: 'Initial State',
          shortLabel: 'Initial',
          description: 'Initial pseudostate filled dot',
          accent: '#34D399',
          hint: 'INITIAL STATE · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_state_node',
          label: 'State',
          shortLabel: 'State',
          description: 'State with entry / do / exit compartment',
          accent: '#4F8CFF',
          hint: 'STATE · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_choice_pseudo',
          label: 'Choice',
          shortLabel: 'Choice',
          description: 'Dynamic conditional branch diamond',
          accent: '#A78BFA',
          hint: 'CHOICE · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_state_final',
          label: 'Final State',
          shortLabel: 'Final',
          description: 'Final state bullseye node',
          accent: '#F87171',
          hint: 'FINAL STATE · Click on canvas to place · Esc to cancel',
        },
      ];
    case 'component':
      return [
        {
          tool: 'create_component',
          label: 'Component',
          shortLabel: 'Component',
          description: 'Modular UML <<component>> subsystem',
          accent: '#38BDF8',
          hint: 'COMPONENT · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_interface',
          label: 'Interface',
          shortLabel: 'Interface',
          description: 'Provided / required <<interface>>',
          accent: '#38BDF8',
          hint: 'INTERFACE · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_artifact_node',
          label: 'Artifact',
          shortLabel: 'Artifact',
          description: 'Deployable binary / JAR / container',
          accent: '#F59E0B',
          hint: 'ARTIFACT · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_deployment_node',
          label: 'Deployment Node',
          shortLabel: 'Node',
          description: '3D hardware or cloud runtime container',
          accent: '#34D399',
          hint: 'DEPLOYMENT NODE · Click on canvas to place · Esc to cancel',
        },
      ];
    case 'bpmn':
      return [
        {
          tool: 'create_bpmn_start',
          label: 'Start Event',
          shortLabel: 'Start',
          description: 'BPMN Start Event',
          accent: '#34D399',
          hint: 'START EVENT · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_bpmn_task',
          label: 'Service Task',
          shortLabel: 'Task',
          description: 'BPMN Task activity',
          accent: '#4F8CFF',
          hint: 'BPMN TASK · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_bpmn_gateway_xor',
          label: 'Exclusive Gateway',
          shortLabel: 'Gateway',
          description: 'BPMN Exclusive (X) Gateway',
          accent: '#A78BFA',
          hint: 'GATEWAY · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_bpmn_end',
          label: 'End Event',
          shortLabel: 'End',
          description: 'BPMN End Event',
          accent: '#F87171',
          hint: 'END EVENT · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_bpmn_lane',
          label: 'Swimlane',
          shortLabel: 'Lane',
          description: 'Add a horizontal Swimlane',
          accent: '#94A3B8',
          hint: 'SWIMLANE · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_bpmn_datastore',
          label: 'Data Store',
          shortLabel: 'Store',
          description: 'BPMN Data Store cylinder',
          accent: '#38BDF8',
          hint: 'DATA STORE · Click on canvas to place · Esc to cancel',
        },
      ];
    case 'eriksson_penker':
      return [
        {
          tool: 'create_ep_process',
          label: 'Process',
          shortLabel: 'Process',
          description: 'Eriksson-Penker <<process>> block arrow',
          accent: '#4F8CFF',
          hint: 'EP PROCESS · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_ep_goal',
          label: 'Goal',
          shortLabel: 'Goal',
          description: 'Business <<goal>> cloud',
          accent: '#34D399',
          hint: 'EP GOAL · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_ep_info',
          label: 'Information',
          shortLabel: 'Info',
          description: 'Information input/output card',
          accent: '#38BDF8',
          hint: 'EP INFORMATION · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_ep_rule',
          label: 'Control Rule',
          shortLabel: 'Rule',
          description: 'Controlling rule / SLA policy',
          accent: '#A78BFA',
          hint: 'EP RULE · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_ep_people',
          label: 'People',
          shortLabel: 'People',
          description: 'Supporting team / role resource',
          accent: '#4F8CFF',
          hint: 'EP PEOPLE · Click on canvas to place · Esc to cancel',
        },
      ];
    case 'archimate_view':
      return [
        {
          tool: 'magic_connect',
          label: 'Magic Connector',
          shortLabel: 'Magic',
          description: 'Auto-suggests valid ArchiMate 3.2 relationships between source and target',
          accent: '#38BDF8',
          hint: 'MAGIC CONNECTOR · Drag from source to target element · Esc to cancel',
        },
        {
          tool: 'create_archi_business_process',
          label: 'Business Process',
          shortLabel: 'B.Process',
          description: ARCHI_CONCEPT_MAP.business_process.hintEn,
          accent: ARCHI_LAYER_MAP.business.accent,
          hint: 'BUSINESS PROCESS · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_archi_business_service',
          label: 'Business Service',
          shortLabel: 'B.Service',
          description: ARCHI_CONCEPT_MAP.business_service.hintEn,
          accent: ARCHI_LAYER_MAP.business.accent,
          hint: 'BUSINESS SERVICE · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_archi_application_component',
          label: 'Application Component',
          shortLabel: 'App Comp',
          description: ARCHI_CONCEPT_MAP.application_component.hintEn,
          accent: ARCHI_LAYER_MAP.application.accent,
          hint: 'APPLICATION COMPONENT · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_archi_application_service',
          label: 'Application Service',
          shortLabel: 'App Svc',
          description: ARCHI_CONCEPT_MAP.application_service.hintEn,
          accent: ARCHI_LAYER_MAP.application.accent,
          hint: 'APPLICATION SERVICE · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_archi_node',
          label: 'Node',
          shortLabel: 'Node',
          description: ARCHI_CONCEPT_MAP.node.hintEn,
          accent: ARCHI_LAYER_MAP.technology.accent,
          hint: 'TECHNOLOGY NODE · Click on canvas to place · Esc to cancel',
        },
      ];
    case 'archimate_sketch':
      return [
        {
          tool: 'create_sketch_sticky',
          label: 'Sticky Note',
          shortLabel: 'Sticky',
          description: 'Color-coded workshop sticky note',
          accent: '#F59E0B',
          hint: 'STICKY NOTE · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'create_sketch_group',
          label: 'Sketch Group',
          shortLabel: 'Group',
          description: 'Dashed frame grouping related sketch items',
          accent: '#94A3B8',
          hint: 'SKETCH GROUP · Click on canvas to place · Esc to cancel',
        },
        {
          tool: 'magic_connect',
          label: 'Magic Connector',
          shortLabel: 'Magic',
          description: 'Connects elements or sketch cards',
          accent: '#38BDF8',
          hint: 'MAGIC CONNECTOR · Drag from source to target · Esc to cancel',
        },
      ];
  }
}

export function getPaletteSections(kind: DiagramKind): PaletteSection[] {
  const linkSection: PaletteSection = {
    title: 'Links & Relations',
    items: RELATION_OPTIONS[kind].map((opt) => ({
      tool: 'connect' as const,
      label: opt.label,
      shortLabel: opt.label,
      description: opt.description,
      accent: '#4F8CFF',
      relationKind: opt.kind,
      hint: `${opt.label.toUpperCase()} · Drag from source node to target node · Esc to cancel`,
    })),
  };

  const noteItem: ToolSpec = {
    tool: 'create_note',
    label: 'Note',
    shortLabel: 'Note',
    description: 'Free-form documentation annotation',
    accent: '#F59E0B',
    hint: 'NOTE · Click on canvas to place · Esc to cancel',
  };

  switch (kind) {
    case 'class':
      return [
        {
          title: 'Class Model',
          items: getDockTools('class').filter((t) => t.tool !== 'create_note'),
        },
        {
          title: 'Class Features',
          items: [
            {
              tool: 'add_attribute',
              label: 'Attribute',
              shortLabel: 'Attr',
              description: 'Click a Class/Interface to add an attribute',
              accent: '#34D399',
              hint: 'ATTRIBUTE · Click a Class or Interface on canvas · Esc to cancel',
            },
            {
              tool: 'add_operation',
              label: 'Operation',
              shortLabel: 'Op()',
              description: 'Click a Class/Interface to add a method signature',
              accent: '#4F8CFF',
              hint: 'OPERATION · Click a Class or Interface on canvas · Esc to cancel',
            },
            {
              tool: 'add_literal',
              label: 'Enum Literal',
              shortLabel: 'Literal',
              description: 'Click an Enum to append a literal constant',
              accent: '#A78BFA',
              hint: 'ENUM LITERAL · Click an Enum node on canvas · Esc to cancel',
            },
          ],
        },
        linkSection,
        { title: 'Common', items: [noteItem] },
      ];
    case 'use_case':
      return [
        {
          title: 'Use Case Elements',
          items: getDockTools('use_case').filter((t) => t.tool !== 'create_note'),
        },
        linkSection,
        { title: 'Common', items: [noteItem] },
      ];
    case 'sequence':
      return [
        {
          title: 'Participants & Fragments',
          items: [
            ...getDockTools('sequence').filter((t) => t.tool !== 'create_note'),
            {
              tool: 'create_lifeline_db',
              label: 'Database Lifeline',
              shortLabel: 'Database',
              description: 'Add a Database participant lifeline',
              accent: '#A78BFA',
              hint: 'DATABASE LIFELINE · Click on canvas to place · Esc to cancel',
            },
            {
              tool: 'create_fragment_opt',
              label: 'Opt Fragment',
              shortLabel: 'Opt',
              description: 'Optional conditional fragment',
              accent: '#A78BFA',
              hint: 'OPT FRAGMENT · Click on canvas to place · Esc to cancel',
            },
          ],
        },
        linkSection,
        { title: 'Common', items: [noteItem] },
      ];
    case 'activity':
      return [
        {
          title: 'Activity Nodes',
          items: [
            ...getDockTools('activity'),
            {
              tool: 'create_bpmn_lane',
              label: 'Activity Partition',
              shortLabel: 'Lane',
              description: 'Swimlane partition dividing actor responsibilities',
              accent: '#94A3B8',
              hint: 'PARTITION · Click on canvas to place · Esc to cancel',
            },
          ],
        },
        linkSection,
        { title: 'Common', items: [noteItem] },
      ];
    case 'state_machine':
      return [
        {
          title: 'States & Pseudostates',
          items: getDockTools('state_machine'),
        },
        linkSection,
        { title: 'Common', items: [noteItem] },
      ];
    case 'component':
      return [
        {
          title: 'Components & Nodes',
          items: [
            ...getDockTools('component'),
            {
              tool: 'create_package_node',
              label: 'Subsystem Package',
              shortLabel: 'Package',
              description: 'Package container grouping components',
              accent: '#94A3B8',
              hint: 'PACKAGE · Click on canvas to place · Esc to cancel',
            },
          ],
        },
        linkSection,
        { title: 'Common', items: [noteItem] },
      ];
    case 'bpmn':
      return [
        {
          title: 'Containers & Data',
          items: [
            {
              tool: 'create_bpmn_pool',
              label: 'Pool (2 Lanes)',
              shortLabel: 'Pool',
              description: 'Create a Pool container with two Swimlanes',
              accent: '#94A3B8',
              hint: 'BPMN POOL · Click on canvas to place · Esc to cancel',
            },
            {
              tool: 'create_bpmn_lane',
              label: 'Swimlane',
              shortLabel: 'Lane',
              description: 'Add a horizontal Swimlane partition',
              accent: '#94A3B8',
              hint: 'SWIMLANE · Click on canvas to place · Esc to cancel',
            },
            {
              tool: 'create_bpmn_datastore',
              label: 'Data Store',
              shortLabel: 'Store',
              description: 'Persistent Data Store cylinder',
              accent: '#38BDF8',
              hint: 'DATA STORE · Click on canvas to place · Esc to cancel',
            },
          ],
        },
        {
          title: 'Events',
          items: [
            {
              tool: 'create_bpmn_start',
              label: 'Start Event',
              shortLabel: 'Start',
              description: 'Process start trigger',
              accent: '#34D399',
              hint: 'START EVENT · Click on canvas to place · Esc to cancel',
            },
            {
              tool: 'create_bpmn_intermediate',
              label: 'Message Event',
              shortLabel: 'Message',
              description: 'Intermediate message catch/throw event',
              accent: '#38BDF8',
              hint: 'MESSAGE EVENT · Click on canvas to place · Esc to cancel',
            },
            {
              tool: 'create_bpmn_boundary_error',
              label: 'Error Boundary',
              shortLabel: 'Boundary',
              description: 'Click a Task to attach an Error Boundary Event',
              accent: '#F87171',
              hint: 'ERROR BOUNDARY · Click a BPMN Task to attach · Esc to cancel',
            },
            {
              tool: 'create_bpmn_end',
              label: 'End Event',
              shortLabel: 'End',
              description: 'Process termination event',
              accent: '#F87171',
              hint: 'END EVENT · Click on canvas to place · Esc to cancel',
            },
          ],
        },
        {
          title: 'Tasks & Gateways',
          items: [
            {
              tool: 'create_bpmn_task',
              label: 'Service Task',
              shortLabel: 'Service',
              description: 'Automated service invocation task',
              accent: '#4F8CFF',
              hint: 'SERVICE TASK · Click on canvas to place · Esc to cancel',
            },
            {
              tool: 'create_bpmn_task_user',
              label: 'User Task',
              shortLabel: 'User',
              description: 'Human interaction task',
              accent: '#38BDF8',
              hint: 'USER TASK · Click on canvas to place · Esc to cancel',
            },
            {
              tool: 'create_bpmn_task_send',
              label: 'Send Task',
              shortLabel: 'Send',
              description: 'Outbound message task',
              accent: '#38BDF8',
              hint: 'SEND TASK · Click on canvas to place · Esc to cancel',
            },
            {
              tool: 'create_bpmn_task_script',
              label: 'Script Task',
              shortLabel: 'Script',
              description: 'Inline script execution task',
              accent: '#A78BFA',
              hint: 'SCRIPT TASK · Click on canvas to place · Esc to cancel',
            },
            {
              tool: 'create_bpmn_gateway_xor',
              label: 'Exclusive (X)',
              shortLabel: 'XOR',
              description: 'Mutually exclusive branching gateway',
              accent: '#A78BFA',
              hint: 'EXCLUSIVE GATEWAY · Click on canvas to place · Esc to cancel',
            },
            {
              tool: 'create_bpmn_gateway_and',
              label: 'Parallel (+)',
              shortLabel: 'AND',
              description: 'Parallel fork / join gateway',
              accent: '#38BDF8',
              hint: 'PARALLEL GATEWAY · Click on canvas to place · Esc to cancel',
            },
            {
              tool: 'create_bpmn_gateway_or',
              label: 'Inclusive (O)',
              shortLabel: 'OR',
              description: 'Inclusive conditional gateway',
              accent: '#F59E0B',
              hint: 'INCLUSIVE GATEWAY · Click on canvas to place · Esc to cancel',
            },
          ],
        },
        linkSection,
        { title: 'Common', items: [noteItem] },
      ];
    case 'eriksson_penker':
      return [
        {
          title: 'Business Process Elements',
          items: [
            ...getDockTools('eriksson_penker'),
            {
              tool: 'create_ep_physical',
              label: 'Physical Object',
              shortLabel: 'Physical',
              description: 'Physical material / parcel input or output',
              accent: '#F59E0B',
              hint: 'EP PHYSICAL · Click on canvas to place · Esc to cancel',
            },
            {
              tool: 'create_ep_system',
              label: 'IT System',
              shortLabel: 'System',
              description: 'Supporting software / ERP system',
              accent: '#4F8CFF',
              hint: 'EP SYSTEM · Click on canvas to place · Esc to cancel',
            },
          ],
        },
        linkSection,
        { title: 'Common', items: [noteItem] },
      ];
    case 'archimate_view':
      return [
        {
          title: 'ArchiMate Core',
          items: getDockTools('archimate_view'),
        },
        linkSection,
        { title: 'Common', items: [noteItem] },
      ];
    case 'archimate_sketch':
      return [
        {
          title: 'Architecture Sketch',
          items: getDockTools('archimate_sketch'),
        },
        linkSection,
        { title: 'Common', items: [noteItem] },
      ];
  }
}

export function findToolHint(
  kind: DiagramKind,
  tool: ActiveTool,
  relationKind: RelationKind,
): string | null {
  if (tool === 'select' || tool === 'pan') return null;
  if (tool === 'magic_connect') {
    return 'MAGIC CONNECTOR · Drag from source to target to choose a valid ArchiMate 3.2 relationship · Esc to cancel';
  }
  if (tool === 'connect') {
    const opt = RELATION_OPTIONS[kind].find((r) => r.kind === relationKind);
    return `${(opt?.label ?? relationKind).toUpperCase()} · Drag from source node to target node · Esc to cancel`;
  }
  if (tool.startsWith('create_archi_')) {
    const slug = tool.slice('create_archi_'.length) as keyof typeof ARCHI_CONCEPT_MAP;
    const meta = ARCHI_CONCEPT_MAP[slug];
    if (meta) {
      return `${meta.labelEn.toUpperCase()} · Click on canvas (or inside a container) to place · Esc to cancel`;
    }
  }
  for (const sec of getPaletteSections(kind)) {
    const found = sec.items.find((i) => i.tool === tool);
    if (found) return found.hint;
  }
  return `${tool.replace(/^create_/, '').toUpperCase()} · Click on canvas · Esc to cancel`;
}
