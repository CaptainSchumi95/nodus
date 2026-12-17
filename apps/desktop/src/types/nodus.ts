export type ActorTag = 'human' | 'ai_agent' | 'script' | 'file_watcher' | 'system';

export type ProjectMode = 'modeling' | 'archimate';
export type ArchimateColorStyle = 'nodus_dark' | 'archi_classic';

export type ArchiLayer =
  | 'strategy'
  | 'business'
  | 'application'
  | 'technology'
  | 'physical'
  | 'motivation'
  | 'implementation'
  | 'other';

export type ArchiAspect =
  | 'active_structure'
  | 'behavior'
  | 'passive_structure'
  | 'motivation'
  | 'strategy'
  | 'implementation'
  | 'composite';

export type ArchiConcept =
  // Strategy (4)
  | 'resource'
  | 'capability'
  | 'value_stream'
  | 'course_of_action'
  // Business (13)
  | 'business_actor'
  | 'business_role'
  | 'business_collaboration'
  | 'business_interface'
  | 'business_process'
  | 'business_function'
  | 'business_interaction'
  | 'business_event'
  | 'business_service'
  | 'business_object'
  | 'contract'
  | 'representation'
  | 'product'
  // Application (9)
  | 'application_component'
  | 'application_collaboration'
  | 'application_interface'
  | 'application_function'
  | 'application_interaction'
  | 'application_process'
  | 'application_event'
  | 'application_service'
  | 'data_object'
  // Technology (13)
  | 'node'
  | 'device'
  | 'system_software'
  | 'technology_collaboration'
  | 'technology_interface'
  | 'path'
  | 'communication_network'
  | 'technology_function'
  | 'technology_process'
  | 'technology_interaction'
  | 'technology_event'
  | 'technology_service'
  | 'artifact'
  // Physical (4)
  | 'equipment'
  | 'facility'
  | 'distribution_network'
  | 'material'
  // Motivation (10)
  | 'stakeholder'
  | 'driver'
  | 'assessment'
  | 'goal'
  | 'outcome'
  | 'principle'
  | 'requirement'
  | 'constraint'
  | 'meaning'
  | 'value'
  // Implementation & Migration (5)
  | 'work_package'
  | 'deliverable'
  | 'implementation_event'
  | 'plateau'
  | 'gap'
  // Other & Junctions (4)
  | 'grouping'
  | 'location'
  | 'and_junction'
  | 'or_junction';

export type ArchiRelationKind =
  | 'composition'
  | 'aggregation'
  | 'assignment'
  | 'realization'
  | 'serving'
  | 'access'
  | 'influence'
  | 'association'
  | 'triggering'
  | 'flow'
  | 'specialization';

export type ArchiAccessType = 'access' | 'read' | 'write' | 'read_write';

export type ArchiViewpoint =
  | 'total'
  | 'organization'
  | 'business_process_cooperation'
  | 'product'
  | 'layered'
  | 'physical'
  | 'service_realization'
  | 'application_cooperation'
  | 'application_usage'
  | 'technology'
  | 'technology_usage'
  | 'information_structure'
  | 'stakeholder'
  | 'goal_realization'
  | 'requirements_realization'
  | 'motivation'
  | 'strategy'
  | 'capability_map'
  | 'outcome_realization'
  | 'resource_map'
  | 'project'
  | 'migration'
  | 'implementation_and_migration';

export type Visibility = 'public' | 'private' | 'protected' | 'package';

export interface Attribute {
  id: string;
  visibility: Visibility;
  name: string;
  type_name: string;
  default_value: string | null;
  is_static: boolean;
}

export interface Parameter {
  name: string;
  type_name: string;
}

export interface Operation {
  id: string;
  visibility: Visibility;
  name: string;
  params: Parameter[];
  return_type: string | null;
  is_abstract: boolean;
  is_static: boolean;
}

export type LifelineRole = 'actor' | 'service' | 'entity' | 'boundary' | 'database' | 'generic';
export type CombinedFragmentOp = 'alt' | 'opt' | 'loop' | 'break' | 'par';

export interface FragmentOperand {
  guard: string;
}

export type BpmnEventKind = 'start' | 'intermediate_catch' | 'intermediate_throw' | 'end' | 'boundary';
export type BpmnEventTrigger = 'none' | 'message' | 'timer' | 'error' | 'signal' | 'terminate';
export type BpmnTaskKind = 'generic' | 'user' | 'service' | 'script' | 'send' | 'receive' | 'manual';
export type BpmnGatewayKind = 'exclusive' | 'parallel' | 'inclusive';
export type EpResourceKind = 'information' | 'physical' | 'people' | 'system';

export type ElementKind =
  | { type: 'class'; data: { is_active: boolean; attributes: Attribute[]; operations: Operation[] } }
  | { type: 'abstract_class'; data: { attributes: Attribute[]; operations: Operation[] } }
  | { type: 'interface'; data: { attributes: Attribute[]; operations: Operation[] } }
  | { type: 'enum'; data: { literals: string[] } }
  | { type: 'package_node' }
  | { type: 'actor' }
  | { type: 'use_case'; data: { extension_points: string[] } }
  | { type: 'system_boundary' }
  | { type: 'lifeline'; data: { role: LifelineRole; represents_element_id: string | null } }
  | { type: 'combined_fragment'; data: { operator: CombinedFragmentOp; operands: FragmentOperand[] } }
  | { type: 'note'; data: { body: string } }
  | { type: 'pool' }
  | { type: 'swimlane' }
  | { type: 'bpmn_event'; data: { event_kind: BpmnEventKind; trigger: BpmnEventTrigger; attached_to_id: string | null; cancel_activity: boolean } }
  | { type: 'bpmn_task'; data: { task_kind: BpmnTaskKind; implementation: string | null } }
  | { type: 'bpmn_gateway'; data: { gateway_kind: BpmnGatewayKind } }
  | { type: 'data_store'; data: { capacity: string | null } }
  | { type: 'ep_process'; data: { owner: string | null } }
  | { type: 'ep_resource'; data: { resource_kind: EpResourceKind; is_rule: boolean } }
  | { type: 'ep_goal'; data: { metric: string | null } }
  | { type: 'activity_initial' }
  | { type: 'activity_final' }
  | { type: 'activity_action' }
  | { type: 'activity_decision' }
  | { type: 'activity_fork'; data: { horizontal: boolean } }
  | { type: 'state_initial' }
  | { type: 'state_final' }
  | { type: 'state_node'; data: { entry_action: string | null; do_activity: string | null; exit_action: string | null } }
  | { type: 'choice_pseudo' }
  | { type: 'component' }
  | { type: 'artifact_node' }
  | { type: 'deployment_node' }
  | { type: 'archimate'; data: { concept: ArchiConcept } }
  | { type: 'sketch_sticky'; data: { color?: string | null } }
  | { type: 'sketch_group' };

export interface Element {
  id: string;
  package_id: string;
  name: string;
  stereotype: string | null;
  documentation: string;
  tags: Record<string, string>;
  kind: ElementKind;
  last_actor: ActorTag;
  updated_at: string;
}

export type RelationKind =
  | 'generalization'
  | 'realization'
  | 'association'
  | 'directed_association'
  | 'aggregation'
  | 'composition'
  | 'dependency'
  | 'note_link'
  | 'include'
  | 'extend'
  | 'sync_message'
  | 'async_message'
  | 'return_message'
  | 'create_message'
  | 'destroy_message'
  | 'control_flow'
  | 'object_flow'
  | 'transition'
  | 'sequence_flow'
  | 'message_flow'
  | 'data_association'
  | 'ep_input'
  | 'ep_output'
  | 'ep_control'
  | 'ep_achieve'
  | 'ep_supply'
  | 'archi_composition'
  | 'archi_aggregation'
  | 'archi_assignment'
  | 'archi_realization'
  | 'archi_serving'
  | 'archi_access'
  | 'archi_influence'
  | 'archi_association'
  | 'archi_triggering'
  | 'archi_flow'
  | 'archi_specialization';

export interface Relation {
  id: string;
  kind: RelationKind;
  source_id: string;
  target_id: string;
  label: string | null;
  stereotype: string | null;
  source_multiplicity: string | null;
  target_multiplicity: string | null;
  guard: string | null;
  order: number;
  fragment_id: string | null;
  operand_index: number | null;
  access_type?: ArchiAccessType | null;
  influence_strength?: string | null;
  is_directed?: boolean;
  last_actor: ActorTag;
}

export type DiagramKind =
  | 'class'
  | 'use_case'
  | 'sequence'
  | 'activity'
  | 'state_machine'
  | 'component'
  | 'bpmn'
  | 'eriksson_penker'
  | 'archimate_view'
  | 'archimate_sketch';
export type PortSide = 'auto' | 'top' | 'right' | 'bottom' | 'left';
export type EdgeRouting = 'orthogonal' | 'straight';

export interface Point {
  x: number;
  y: number;
}

export interface CameraState {
  pan_x: number;
  pan_y: number;
  zoom: number;
}

export interface DiagramNode {
  id: string;
  element_id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  pinned: boolean;
  parent_node_id: string | null;
  z_index: number;
  walkthrough_step: number | null;
  collapsed: boolean;
  accent_override: string | null;
}

export interface DiagramEdge {
  id: string;
  relation_id: string;
  routing: EdgeRouting;
  source_port: PortSide;
  target_port: PortSide;
  waypoints: Point[];
  label_offset: Point | null;
  y_position: number | null;
}

export interface WalkthroughStep {
  step: number;
  title: string;
  description: string;
  focus_element_ids: string[];
}

export interface Diagram {
  id: string;
  name: string;
  kind: DiagramKind;
  viewpoint?: ArchiViewpoint | null;
  file_slug: string;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  camera: CameraState;
  walkthrough: WalkthroughStep[];
}

export interface Package {
  id: string;
  name: string;
  parent_id: string | null;
  file_slug: string;
}

export interface Project {
  id: string;
  name: string;
  version: string;
  mode?: ProjectMode;
  description: string;
  packages: Record<string, Package>;
  elements: Record<string, Element>;
  relations: Record<string, Relation>;
  diagrams: Record<string, Diagram>;
  default_diagram_id: string | null;
}

export interface AiAttribution {
  element_id: string;
  actor: ActorTag;
  batch_id: string;
  summary: string;
  timestamp: string;
}

export interface AiLogEntry {
  id: string;
  timestamp: string;
  actor: ActorTag;
  tool_name: string;
  status: string;
  summary: string;
}

export interface GitFileStatus {
  path: string;
  status: 'M' | 'A' | 'D' | string;
}

export interface GitStatusReport {
  initialized: boolean;
  branch: string;
  ahead: number;
  behind: number;
  dirty_count: number;
  files: GitFileStatus[];
  has_remote: boolean;
}

export interface GitCommitInfo {
  hash: string;
  short_hash: string;
  message: string;
  author: string;
  timestamp: number;
}

export type DiffState = 'added' | 'modified' | 'removed' | 'unchanged';

export interface MemberDiff {
  text: string;
  state: DiffState;
}

export interface NodeDiff {
  element_id: string;
  name: string;
  state: DiffState;
  member_diffs: MemberDiff[];
  base_node: DiagramNode | null;
  head_node: DiagramNode | null;
}

export interface EdgeDiff {
  relation_id: string;
  source_id: string;
  target_id: string;
  state: DiffState;
  label: string | null;
}

export interface VisualDiffReport {
  base_ref: string;
  head_ref: string;
  diagram_id: string;
  added_count: number;
  modified_count: number;
  removed_count: number;
  node_diffs: NodeDiff[];
  edge_diffs: EdgeDiff[];
}

export interface XRayImpact {
  element_id: string;
  incoming_count: number;
  outgoing_count: number;
  impact_radius: number;
  diagram_count: number;
  incoming_element_ids: string[];
  outgoing_element_ids: string[];
  cycle_element_ids: string[];
  cycle_relation_ids: string[];
}

export type QuickFixKind =
  | { kind: 'extract_interface'; source_id: string; target_id: string; interface_name: string }
  | { kind: 'reverse_dependency'; relation_id: string }
  | { kind: 'remove_relation'; relation_id: string }
  | { kind: 'remove_element'; element_id: string }
  | { kind: 'add_ep_placeholder'; diagram_id: string; process_id: string; missing_role: string };

export interface QuickFix {
  id: string;
  label: string;
  kind: QuickFixKind;
}

export interface Diagnostic {
  id: string;
  code: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  diagram_id: string | null;
  element_ids: string[];
  relation_ids: string[];
  quick_fix: QuickFix | null;
}

export interface AppStateSnapshot {
  project: Project;
  can_undo: boolean;
  can_redo: boolean;
  can_undo_ai: boolean;
  last_ai_label: string | null;
  ai_attributions: Record<string, AiAttribution>;
  ai_log: AiLogEntry[];
  mcp_port: number;
  workspace_dir: string | null;
  workspace_files: string[];
  git_status: GitStatusReport | null;
}

export interface CommandOutcome {
  batch_id: string;
  created_ids: string[];
  changed_element_ids: string[];
  changed_diagram_ids: string[];
}

export type CopilotProvider =
  | 'chatgpt'
  | 'openrouter'
  | 'gemini'
  | 'claude'
  | 'openai'
  | 'ollama';

export interface CopilotConfig {
  provider: CopilotProvider;
  api_key: string;
  model: string;
  base_url?: string;
}

export interface CopilotAttachmentPayload {
  name: string;
  mime_type: string;
  data_base64: string;
  extracted_text?: string;
  image_detail?: 'high' | 'low' | 'auto';
}

export interface CopilotUiAttachment extends CopilotAttachmentPayload {
  id: string;
  kind: 'image' | 'pdf';
  preview_url: string;
  page_number?: number;
  total_pages?: number;
  width?: number;
  height?: number;
  group_id?: string;
  source_name?: string;
  is_diagram_page?: boolean;
}

export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  total_tokens: number;
}

export interface PlanStep {
  title: string;
  status: 'pending' | 'in_progress' | 'done' | 'failed';
}

export interface CopilotTraceItem {
  id: string;
  kind: 'note' | 'tool' | 'status';
  text: string;
  turn: number;
}

export interface CopilotStatusEvent {
  phase: 'thinking' | 'streaming' | 'text_delta' | 'progress' | 'note' | 'tool' | 'done';
  turn: number;
  detail: string;
  tool_count: number;
  focus?: string | null;
  note?: string | null;
  steps?: PlanStep[] | null;
}

export interface CopilotMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: CopilotUiAttachment[];
  is_error?: boolean;
  usage?: TokenUsage | null;
  duration_ms?: number;
  steps?: PlanStep[];
  trace?: CopilotTraceItem[];
}

export interface CopilotWireMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: CopilotAttachmentPayload[];
}

export interface ModelOption {
  id: string;
  label: string;
  provider: CopilotProvider;
  supports_vision: boolean;
  badge?: string | null;
}

export interface ChatGptAuthInfo {
  connected: boolean;
  email: string | null;
  name: string | null;
  client_id: string | null;
  expires_at: number | null;
  host_id: string | null;
}

export interface AuthStatus {
  has_api_key: Record<string, boolean>;
  openrouter_connected: boolean;
  chatgpt: ChatGptAuthInfo;
}

export type McpClientId = 'claude_desktop' | 'cursor' | 'gemini_cli' | 'claude_code';

export interface McpClientStatus {
  id: McpClientId | string;
  name: string;
  config_path: string;
  installed_hint: boolean;
  connected: boolean;
  parse_error: string | null;
}

export interface McpCommandInfo {
  command: string;
  args: string[];
}

export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'up_to_date'; checkedAt: number }
  | {
      state: 'available';
      version: string;
      currentVersion: string;
      date: string | null;
      body: string | null;
    }
  | { state: 'downloading'; version: string; downloaded: number; total: number | null }
  | { state: 'installing'; version: string }
  | { state: 'error'; message: string };

export interface ExecutedToolLog {
  name: string;
  status: string;
  summary: string;
}

export interface CopilotResponse {
  reply: string;
  tool_calls: ExecutedToolLog[];
  used_model?: string | null;
  usage?: TokenUsage | null;
}

export interface WorkspaceSummary {
  name: string;
  path: string;
  mode: ProjectMode;
  description: string;
  diagram_count: number;
  element_count: number;
  updated_at_ms: number;
}

export type ViewMode = 'diagram' | 'xray' | 'git_diff' | 'archi_matrix' | 'archi_visualiser';

export type ActiveTool =
  | 'select'
  | 'pan'
  | 'connect'
  | 'magic_connect'
  | 'create_class'
  | 'create_abstract_class'
  | 'create_interface'
  | 'create_enum'
  | 'create_package_node'
  | 'create_note'
  | 'add_attribute'
  | 'add_operation'
  | 'add_literal'
  | 'create_actor'
  | 'create_use_case'
  | 'create_boundary'
  | 'create_lifeline_actor'
  | 'create_lifeline'
  | 'create_lifeline_db'
  | 'create_fragment_alt'
  | 'create_fragment_opt'
  | 'create_fragment_loop'
  | 'create_activity_initial'
  | 'create_activity_final'
  | 'create_activity_action'
  | 'create_activity_decision'
  | 'create_activity_fork'
  | 'create_state_initial'
  | 'create_state_final'
  | 'create_state_node'
  | 'create_choice_pseudo'
  | 'create_component'
  | 'create_artifact_node'
  | 'create_deployment_node'
  | 'create_bpmn_pool'
  | 'create_bpmn_lane'
  | 'create_bpmn_start'
  | 'create_bpmn_intermediate'
  | 'create_bpmn_end'
  | 'create_bpmn_boundary_error'
  | 'create_bpmn_task'
  | 'create_bpmn_task_user'
  | 'create_bpmn_task_send'
  | 'create_bpmn_task_script'
  | 'create_bpmn_gateway_xor'
  | 'create_bpmn_gateway_and'
  | 'create_bpmn_gateway_or'
  | 'create_bpmn_datastore'
  | 'create_ep_process'
  | 'create_ep_goal'
  | 'create_ep_info'
  | 'create_ep_physical'
  | 'create_ep_rule'
  | 'create_ep_people'
  | 'create_ep_system'
  | 'create_sketch_sticky'
  | 'create_sketch_group'
  | `create_archi_${ArchiConcept}`;
