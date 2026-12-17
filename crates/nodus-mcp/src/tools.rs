use std::collections::BTreeMap;

use nodus_core::archimate::matrix::allowed_relations;
use nodus_core::archimate::{
    ArchiAccessType, ArchiConcept, ArchiRelationKind, ArchiViewpoint, ProjectMode,
};
use nodus_core::command::{ActorTag, Command};
use nodus_core::diagram::{auto_layout, estimate_node_size, Diagram, DiagramEdge, DiagramKind, DiagramNode, EdgeRouting};
use nodus_core::dsl;
use nodus_core::dsl::signature::{parse_attribute, parse_operation};
use nodus_core::export::{export_svg, SvgTheme};
use nodus_core::linter::{apply_quick_fix, run_linter};
use nodus_core::model::validation::validate_relation;
use nodus_core::model::{
    BpmnEventKind, BpmnEventTrigger, BpmnGatewayKind, BpmnTaskKind, Element, ElementKind,
    EpResourceKind, LifelineRole, Project, Relation, RelationKind, slugify,
};
use nodus_core::{NodusError, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::SharedEngine;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolCallItem {
    pub name: String,
    #[serde(default)]
    pub arguments: Value,
}

/// Returns MCP tool definitions (`name`, `description`, `inputSchema`).
pub fn tool_definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "get_workspace",
            "description": "Returns project summary, packages, elements, relations, and diagrams.",
            "inputSchema": { "type": "object", "properties": {} }
        }),
        json!({
            "name": "list_diagrams",
            "description": "Lists all diagrams in the active workspace with their IDs, names, kinds, and node counts.",
            "inputSchema": { "type": "object", "properties": {} }
        }),
        json!({
            "name": "get_diagram",
            "description": "Returns full details (nodes, edges, elements, relations) for a diagram by name, slug, or UUID.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "diagram": { "type": "string" },
                    "compact": { "type": "boolean", "description": "When true, returns lightweight node/edge/element summaries to save tokens." }
                },
                "required": ["diagram"]
            }
        }),
        json!({
            "name": "batch_tools",
            "description": "Executes up to 200 tool calls atomically in order within a single turn. Prefer this when creating or connecting multiple nodes to reduce round-trips and tokens.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "calls": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "name": { "type": "string" },
                                "arguments": { "type": "object" }
                            },
                            "required": ["name", "arguments"]
                        }
                    }
                },
                "required": ["calls"]
            }
        }),
        json!({
            "name": "create_diagram",
            "description": "Creates a new diagram (class, use_case, sequence, activity, state_machine, component, bpmn, eriksson_penker, archimate_view, archimate_sketch).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string" },
                    "kind": { "type": "string", "enum": ["class", "use_case", "sequence", "activity", "state_machine", "component", "bpmn", "eriksson_penker", "archimate_view", "archimate_sketch"] },
                    "viewpoint": { "type": "string", "description": "Optional ArchiMate 3.2 viewpoint slug (e.g. layered, application_cooperation, technology)." }
                },
                "required": ["name", "kind"]
            }
        }),
        json!({
            "name": "create_class",
            "description": "Creates a UML Class, AbstractClass, Interface, or Enum and places it on a Class diagram.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string" },
                    "kind": { "type": "string", "enum": ["class", "abstract_class", "interface", "enum"] },
                    "stereotype": { "type": "string" },
                    "diagram": { "type": "string" },
                    "attributes": { "type": "array", "items": { "type": "string" } },
                    "operations": { "type": "array", "items": { "type": "string" } },
                    "literals": { "type": "array", "items": { "type": "string" } },
                    "documentation": { "type": "string" },
                    "x": { "type": "number" },
                    "y": { "type": "number" },
                    "width": { "type": "number" },
                    "height": { "type": "number" }
                },
                "required": ["name"]
            }
        }),
        json!({
            "name": "add_class_member",
            "description": "Adds an attribute or operation signature (e.g. '+ sendEmail(to: String): Bool') to an existing classifier.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "element": { "type": "string" },
                    "signature": { "type": "string" },
                    "member_kind": { "type": "string", "enum": ["auto", "attribute", "operation"] }
                },
                "required": ["element", "signature"]
            }
        }),
        json!({
            "name": "update_class_members",
            "description": "Replaces attributes and operations on an existing Class, AbstractClass, or Interface.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "element": { "type": "string" },
                    "attributes": { "type": "array", "items": { "type": "string" } },
                    "operations": { "type": "array", "items": { "type": "string" } }
                },
                "required": ["element"]
            }
        }),
        json!({
            "name": "create_use_case_node",
            "description": "Creates a Use Case Actor, UseCase, SystemBoundary, or Note on a Use Case diagram.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string" },
                    "node_kind": { "type": "string", "enum": ["actor", "use_case", "system_boundary", "note"] },
                    "diagram": { "type": "string" },
                    "parent": { "type": "string" },
                    "documentation": { "type": "string" },
                    "x": { "type": "number" },
                    "y": { "type": "number" },
                    "width": { "type": "number" },
                    "height": { "type": "number" }
                },
                "required": ["name", "node_kind"]
            }
        }),
        json!({
            "name": "create_sequence_flow",
            "description": "Creates a Sequence message between two Lifeline participants (auto-creating Lifelines if needed).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "diagram": { "type": "string" },
                    "source": { "type": "string" },
                    "target": { "type": "string" },
                    "label": { "type": "string" },
                    "message_kind": { "type": "string", "enum": ["sync_message", "async_message", "return_message"] }
                },
                "required": ["source", "target", "label"]
            }
        }),
        json!({
            "name": "create_bpmn_node",
            "description": "Creates a BPMN 2.0 Pool, Swimlane, Event, Task, Gateway, or DataStore.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string" },
                    "node_kind": { "type": "string", "enum": ["pool", "swimlane", "event", "task", "gateway", "data_store"] },
                    "sub_kind": { "type": "string", "description": "Event: start|intermediate_catch|intermediate_throw|end|boundary. Task: generic|user|service|script|send|receive|manual. Gateway: exclusive|parallel|inclusive." },
                    "trigger": { "type": "string", "enum": ["none", "message", "timer", "error", "signal", "terminate"] },
                    "diagram": { "type": "string" },
                    "lane": { "type": "string", "description": "Optional Swimlane or Pool name/UUID to place this node inside." },
                    "attached_to": { "type": "string", "description": "For boundary events, the host Task name or UUID to attach onto." },
                    "cancel_activity": { "type": "boolean" },
                    "documentation": { "type": "string" },
                    "x": { "type": "number" },
                    "y": { "type": "number" },
                    "width": { "type": "number" },
                    "height": { "type": "number" }
                },
                "required": ["name", "node_kind"]
            }
        }),
        json!({
            "name": "create_ep_process",
            "description": "Creates an Eriksson-Penker Process, Goal, or Resource (information, physical, people, system, rule).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string" },
                    "node_kind": { "type": "string", "enum": ["process", "goal", "information", "physical", "people", "system", "rule"] },
                    "diagram": { "type": "string" },
                    "documentation": { "type": "string" },
                    "x": { "type": "number" },
                    "y": { "type": "number" },
                    "width": { "type": "number" },
                    "height": { "type": "number" }
                },
                "required": ["name"]
            }
        }),
        json!({
            "name": "create_note",
            "description": "Creates an annotation Note on any diagram, optionally linked to an element.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "body": { "type": "string" },
                    "name": { "type": "string" },
                    "diagram": { "type": "string" },
                    "attach_to": { "type": "string", "description": "Optional target element name or UUID to connect via note_link." },
                    "x": { "type": "number" },
                    "y": { "type": "number" },
                    "width": { "type": "number" },
                    "height": { "type": "number" }
                },
                "required": ["body"]
            }
        }),
        json!({
            "name": "connect_nodes",
            "description": "Connects two existing model elements with a validated UML, BPMN, or Eriksson-Penker relation.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "source": { "type": "string" },
                    "target": { "type": "string" },
                    "relation_kind": {
                        "type": "string",
                        "enum": [
                            "generalization", "realization", "association", "directed_association",
                            "aggregation", "composition", "dependency", "note_link",
                            "include", "extend",
                            "sync_message", "async_message", "return_message", "create_message", "destroy_message",
                            "control_flow", "object_flow", "transition",
                            "sequence_flow", "message_flow", "data_association",
                            "ep_input", "ep_output", "ep_control", "ep_achieve", "ep_supply"
                        ]
                    },
                    "diagram": { "type": "string" },
                    "label": { "type": "string" },
                    "guard": { "type": "string" },
                    "routing": { "type": "string", "enum": ["orthogonal", "straight"] },
                    "stereotype": { "type": "string" },
                    "source_multiplicity": { "type": "string" },
                    "target_multiplicity": { "type": "string" }
                },
                "required": ["source", "target", "relation_kind"]
            }
        }),
        json!({
            "name": "apply_dsl",
            "description": "Parses and applies bidirectional Sequence or Class Live DSL to a diagram.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "diagram": { "type": "string" },
                    "dsl": { "type": "string" }
                },
                "required": ["diagram", "dsl"]
            }
        }),
        json!({
            "name": "auto_layout",
            "description": "Runs overlap-free auto-layout on a diagram while respecting pinned nodes.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "diagram": { "type": "string" },
                    "keep_pinned": { "type": "boolean" }
                },
                "required": ["diagram"]
            }
        }),
        json!({
            "name": "run_linter",
            "description": "Runs the live architectural linter across the project and returns diagnostics with quick-fixes.",
            "inputSchema": { "type": "object", "properties": {} }
        }),
        json!({
            "name": "apply_quick_fix",
            "description": "Executes a quick-fix returned by run_linter by its diagnostic or quick-fix ID.",
            "inputSchema": {
                "type": "object",
                "properties": { "fix_id": { "type": "string" } },
                "required": ["fix_id"]
            }
        }),
        json!({
            "name": "export_svg",
            "description": "Exports a diagram to crisp vector SVG ('dark' or 'light' theme).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "diagram": { "type": "string" },
                    "theme": { "type": "string", "enum": ["dark", "light"] }
                },
                "required": ["diagram"]
            }
        }),
        json!({
            "name": "create_archimate_element",
            "description": "Creates an ArchiMate 3.2 element (any of the 62 Strategy/Business/Application/Technology/Physical/Motivation/Implementation concepts) and places it on an ArchiMate view.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string" },
                    "concept": { "type": "string", "description": "Snake-case concept slug (e.g. business_process, application_component, application_service, node, goal, work_package, grouping)." },
                    "diagram": { "type": "string" },
                    "stereotype": { "type": "string" },
                    "documentation": { "type": "string" },
                    "tags": { "type": "object", "additionalProperties": { "type": "string" } },
                    "parent": { "type": "string", "description": "Optional container node name or UUID for visual nesting." },
                    "x": { "type": "number" },
                    "y": { "type": "number" },
                    "width": { "type": "number" },
                    "height": { "type": "number" }
                },
                "required": ["name", "concept"]
            }
        }),
        json!({
            "name": "connect_archimate",
            "description": "Creates a validated ArchiMate 3.2 relationship between two ArchiMate elements.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "source": { "type": "string" },
                    "target": { "type": "string" },
                    "relation_kind": {
                        "type": "string",
                        "enum": [
                            "composition", "aggregation", "assignment", "realization",
                            "serving", "access", "influence", "association",
                            "triggering", "flow", "specialization"
                        ]
                    },
                    "diagram": { "type": "string" },
                    "label": { "type": "string" },
                    "access_type": { "type": "string", "enum": ["access", "read", "write", "read_write"] },
                    "influence_strength": { "type": "string" },
                    "is_directed": { "type": "boolean" },
                    "routing": { "type": "string", "enum": ["orthogonal", "straight"] }
                },
                "required": ["source", "target", "relation_kind"]
            }
        }),
        json!({
            "name": "get_valid_archimate_relations",
            "description": "Returns all valid ArchiMate 3.2 relation slugs permitted from source to target concept or element.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "source": { "type": "string" },
                    "target": { "type": "string" }
                },
                "required": ["source", "target"]
            }
        }),
        json!({
            "name": "set_diagram_viewpoint",
            "description": "Sets or clears the ArchiMate 3.2 viewpoint on an ArchiMate View diagram.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "diagram": { "type": "string" },
                    "viewpoint": { "type": "string", "description": "Viewpoint slug (e.g. layered, application_cooperation, technology) or empty to clear." }
                },
                "required": ["diagram"]
            }
        }),
        json!({
            "name": "undo_last_ai_batch",
            "description": "Reverts the most recent AI Agent or Script mutation batch.",
            "inputSchema": { "type": "object", "properties": {} }
        }),
    ]
}

/// Handles a single JSON-RPC 2.0 MCP request.
pub async fn handle_json_rpc(engine: &SharedEngine, req: Value) -> Option<Value> {
    let id = req.get("id").cloned();
    let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or_else(|| json!({}));

    if method == "notifications/initialized" || method.starts_with("notifications/") {
        return None;
    }

    let result = match method {
        "initialize" => Ok(json!({
            "protocolVersion": "2024-11-05",
            "capabilities": {
                "tools": { "listChanged": false }
            },
            "serverInfo": {
                "name": "nodus-mcp",
                "version": env!("CARGO_PKG_VERSION")
            }
        })),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": tool_definitions() })),
        "tools/call" => {
            let name = params
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let args = params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));
            let actor = parse_actor(params.get("_actor").and_then(|v| v.as_str()));

            match execute_tool_call(engine, &name, &args, actor).await {
                Ok(val) => Ok(json!({
                    "content": [{ "type": "text", "text": serde_json::to_string_pretty(&val).unwrap_or_else(|_| val.to_string()) }],
                    "isError": false
                })),
                Err(err) => Ok(json!({
                    "content": [{ "type": "text", "text": err.to_string() }],
                    "isError": true
                })),
            }
        }
        "nodus/batch" => {
            let label = params
                .get("label")
                .and_then(|v| v.as_str())
                .unwrap_or("MCP Batch")
                .to_string();
            let actor = parse_actor(params.get("actor").and_then(|v| v.as_str()));
            let calls: Vec<ToolCallItem> = params
                .get("calls")
                .cloned()
                .and_then(|v| serde_json::from_value(v).ok())
                .unwrap_or_default();
            match execute_batch_calls(engine, &label, actor, &calls).await {
                Ok(val) => Ok(val),
                Err(e) => Err(e),
            }
        }
        other => {
            return Some(json!({
                "jsonrpc": "2.0",
                "id": id.unwrap_or(Value::Null),
                "error": { "code": -32601, "message": format!("Method not found: {other}") }
            }));
        }
    };

    match result {
        Ok(res) => Some(json!({
            "jsonrpc": "2.0",
            "id": id.unwrap_or(Value::Null),
            "result": res
        })),
        Err(err) => Some(json!({
            "jsonrpc": "2.0",
            "id": id.unwrap_or(Value::Null),
            "error": { "code": -32000, "message": err.to_string() }
        })),
    }
}

pub async fn execute_tool_call(
    engine: &SharedEngine,
    raw_name: &str,
    args: &Value,
    actor: ActorTag,
) -> Result<Value> {
    let name = canonical_tool_name(raw_name);

    if name == "undo_last_ai_batch" {
        let mut st = engine.write().await;
        let out = st.undo_last_ai_batch()?;
        st.record_ai_activity(out.batch_id, actor, "undo_last_ai_batch", "ok", "Reverted last AI batch");
        return Ok(json!({ "reverted": true, "changed_elements": out.changed_element_ids.len() }));
    }

    // Read-only tools
    if matches!(
        name,
        "get_workspace"
            | "list_diagrams"
            | "get_diagram"
            | "run_linter"
            | "export_svg"
            | "get_valid_archimate_relations"
    ) {
        let st = engine.read().await;
        return run_readonly_tool(st.bus.project(), name, args);
    }

    // Mutating tool or batch_tools: run against cloned Project and commit through CommandBus for full atomicity + Undo AI
    let mut st = engine.write().await;
    let mut working = st.bus.project().clone();
    let mut summaries = Vec::new();
    let res = run_tool_on_working_project(&mut working, name, args, actor, 0, &mut summaries)?;
    let out = st.execute_batch(
        actor,
        name,
        vec![Command::ReplaceProject { project: working }],
    )?;
    if summaries.is_empty() {
        st.record_ai_activity(out.batch_id, actor, name, "ok", "ok");
    } else {
        for (tname, summary) in summaries {
            st.record_ai_activity(out.batch_id, actor, &tname, "ok", &summary);
        }
    }
    Ok(res)
}

/// Executes multiple tool calls in a single atomic `CommandBus` batch.
pub async fn execute_batch_calls(
    engine: &SharedEngine,
    label: &str,
    actor: ActorTag,
    calls: &[ToolCallItem],
) -> Result<Value> {
    let mut st = engine.write().await;
    let mut working = st.bus.project().clone();
    let mut results = Vec::new();
    let mut summaries = Vec::new();

    for (idx, call) in calls.iter().enumerate() {
        let val = run_tool_on_working_project(
            &mut working,
            &call.name,
            &call.arguments,
            actor,
            0,
            &mut summaries,
        )
        .map_err(|err| NodusError::Validation(format!("call #{idx} ({}) failed: {err}", call.name)))?;
        results.push(val);
    }

    let out = st.execute_batch(
        actor,
        label,
        vec![Command::ReplaceProject { project: working }],
    )?;
    for (tname, summary) in summaries {
        st.record_ai_activity(out.batch_id, actor, &tname, "ok", &summary);
    }

    Ok(json!({
        "batch_id": out.batch_id,
        "count": results.len(),
        "results": results
    }))
}

fn run_tool_on_working_project(
    working: &mut Project,
    raw_name: &str,
    args: &Value,
    actor: ActorTag,
    depth: usize,
    summaries: &mut Vec<(String, String)>,
) -> Result<Value> {
    let name = canonical_tool_name(raw_name);

    if name == "undo_last_ai_batch" {
        return Err(NodusError::Validation(
            "undo_last_ai_batch cannot be called inside a batch".into(),
        ));
    }

    if name == "batch_tools" {
        if depth > 0 {
            return Err(NodusError::Validation(
                "nested batch_tools calls are not supported".into(),
            ));
        }
        let calls: Vec<ToolCallItem> = args
            .get("calls")
            .cloned()
            .and_then(|v| serde_json::from_value(v).ok())
            .ok_or_else(|| NodusError::Validation("missing array field 'calls'".into()))?;
        if calls.len() > 200 {
            return Err(NodusError::Validation(format!(
                "batch_tools supports at most 200 calls (got {})",
                calls.len()
            )));
        }
        let mut sub_results = Vec::with_capacity(calls.len());
        for (idx, sub) in calls.iter().enumerate() {
            let val = run_tool_on_working_project(
                working,
                &sub.name,
                &sub.arguments,
                actor,
                depth + 1,
                summaries,
            )
            .map_err(|err| {
                NodusError::Validation(format!(
                    "batch_tools call #{idx} ({}) failed: {err}",
                    sub.name
                ))
            })?;
            sub_results.push(val);
        }
        return Ok(json!({
            "ok": true,
            "count": sub_results.len(),
            "results": sub_results
        }));
    }

    if matches!(
        name,
        "get_workspace" | "list_diagrams" | "get_diagram" | "run_linter" | "export_svg"
    ) {
        return run_readonly_tool(working, name, args);
    }

    let (val, summary) = apply_mutating_tool_on_project(working, name, args, actor)?;
    summaries.push((name.to_string(), summary));
    Ok(val)
}

fn canonical_tool_name(name: &str) -> &str {
    match name {
        "get_workspace_summary" => "get_workspace",
        "create_use_case_element" => "create_use_case_node",
        "create_bpmn_element" => "create_bpmn_node",
        "connect_elements" => "connect_nodes",
        other => other,
    }
}

fn run_readonly_tool(project: &Project, name: &str, args: &Value) -> Result<Value> {
    match name {
        "get_workspace" => Ok(json!({
            "id": project.id,
            "name": project.name,
            "version": project.version,
            "mode": project.mode,
            "description": project.description,
            "packages": project.packages.values().map(|p| json!({
                "id": p.id, "name": p.name, "slug": p.file_slug
            })).collect::<Vec<_>>(),
            "element_count": project.elements.len(),
            "relation_count": project.relations.len(),
            "diagrams": project.diagrams.values().map(|d| json!({
                "id": d.id, "name": d.name, "kind": d.kind, "slug": d.file_slug,
                "nodes": d.nodes.len(), "edges": d.edges.len()
            })).collect::<Vec<_>>(),
            "elements": project.elements.values().map(|e| json!({
                "id": e.id, "name": e.name, "kind": e.kind.label(), "stereotype": e.stereotype
            })).collect::<Vec<_>>(),
        })),
        "list_diagrams" => Ok(json!({
            "diagrams": project.diagrams.values().map(|d| json!({
                "id": d.id,
                "name": d.name,
                "kind": d.kind,
                "file_slug": d.file_slug,
                "node_count": d.nodes.len(),
                "edge_count": d.edges.len(),
                "supports_dsl": d.kind.supports_dsl()
            })).collect::<Vec<_>>()
        })),
        "get_diagram" => {
            let query = req_str(args, "diagram")?;
            let compact = args.get("compact").and_then(|v| v.as_bool()).unwrap_or(false);
            let diag = resolve_diagram(project, query)?;
            if compact {
                Ok(json!({
                    "diagram": {
                        "id": diag.id,
                        "name": diag.name,
                        "kind": diag.kind,
                        "nodes": diag.nodes.iter().map(|n| json!({
                            "id": n.id,
                            "element_id": n.element_id,
                            "x": n.x,
                            "y": n.y,
                            "width": n.width,
                            "height": n.height,
                            "parent_node_id": n.parent_node_id
                        })).collect::<Vec<_>>(),
                        "edges": diag.edges.iter().map(|e| json!({
                            "id": e.id,
                            "relation_id": e.relation_id,
                            "routing": e.routing,
                            "waypoints_count": e.waypoints.len()
                        })).collect::<Vec<_>>()
                    },
                    "elements": diag.nodes.iter().filter_map(|n| project.elements.get(&n.element_id)).map(|e| {
                        let mut obj = json!({
                            "id": e.id,
                            "name": e.name,
                            "kind": e.kind.label()
                        });
                        if let Some(st) = &e.stereotype {
                            obj["stereotype"] = json!(st);
                        }
                        if !e.documentation.trim().is_empty() {
                            obj["documentation"] = json!(e.documentation);
                        }
                        obj
                    }).collect::<Vec<_>>(),
                    "relations": diag.edges.iter().filter_map(|e| project.relations.get(&e.relation_id)).map(|r| {
                        let mut obj = json!({
                            "id": r.id,
                            "kind": r.kind,
                            "source_id": r.source_id,
                            "target_id": r.target_id
                        });
                        if let Some(l) = &r.label { obj["label"] = json!(l); }
                        if let Some(g) = &r.guard { obj["guard"] = json!(g); }
                        obj
                    }).collect::<Vec<_>>()
                }))
            } else {
                Ok(json!({
                    "diagram": diag,
                    "elements": diag.nodes.iter().filter_map(|n| project.elements.get(&n.element_id)).collect::<Vec<_>>(),
                    "relations": diag.edges.iter().filter_map(|e| project.relations.get(&e.relation_id)).collect::<Vec<_>>(),
                }))
            }
        }
        "run_linter" => {
            let diags = run_linter(project);
            Ok(json!({ "count": diags.len(), "diagnostics": diags }))
        }
        "export_svg" => {
            let query = req_str(args, "diagram")?;
            let diag = resolve_diagram(project, query)?;
            let theme = match args.get("theme").and_then(|v| v.as_str()).unwrap_or("dark") {
                "light" | "print_light" => SvgTheme::PrintLight,
                _ => SvgTheme::DarkStudio,
            };
            let svg = export_svg(project, diag.id, theme)?;
            Ok(json!({ "diagram": diag.name, "theme": theme, "svg": svg }))
        }
        "get_valid_archimate_relations" => {
            let src_raw = req_str(args, "source")?;
            let dst_raw = req_str(args, "target")?;
            let src_c = resolve_archi_concept_arg(project, src_raw)?;
            let dst_c = resolve_archi_concept_arg(project, dst_raw)?;
            let valid = allowed_relations(src_c, dst_c);
            Ok(json!({
                "source": src_c.slug(),
                "target": dst_c.slug(),
                "relations": valid.iter().map(|r| json!({
                    "slug": r.slug(),
                    "label": r.label(),
                    "relation_kind": r.to_relation_kind()
                })).collect::<Vec<_>>()
            }))
        }
        other => Err(NodusError::NotFound(format!("unknown tool '{other}'"))),
    }
}

fn apply_mutating_tool_on_project(
    project: &mut Project,
    name: &str,
    args: &Value,
    actor: ActorTag,
) -> Result<(Value, String)> {
    match name {
        "create_diagram" => {
            let dname = req_str(args, "name")?;
            let kind = match req_str(args, "kind")?.to_lowercase().as_str() {
                "class" => DiagramKind::Class,
                "use_case" | "usecase" => DiagramKind::UseCase,
                "sequence" => DiagramKind::Sequence,
                "activity" => DiagramKind::Activity,
                "state_machine" | "statemachine" => DiagramKind::StateMachine,
                "component" => DiagramKind::Component,
                "bpmn" => DiagramKind::Bpmn,
                "eriksson_penker" | "ep" => DiagramKind::ErikssonPenker,
                "archimate_view" | "archimate" => DiagramKind::ArchiMateView,
                "archimate_sketch" | "sketch" => DiagramKind::ArchiMateSketch,
                other => {
                    return Err(NodusError::Validation(format!(
                        "unsupported diagram kind '{other}'"
                    )))
                }
            };
            if matches!(
                kind,
                DiagramKind::ArchiMateView | DiagramKind::ArchiMateSketch
            ) {
                project.mode = ProjectMode::ArchiMate;
                project.ensure_archimate_packages();
            }
            let slug = slugify(dname);
            let mut diag = Diagram::new(dname, kind, slug);
            if let Some(vp_raw) = opt_str(args, "viewpoint") {
                diag.viewpoint = ArchiViewpoint::from_slug(vp_raw);
            }
            let id = diag.id;
            project.diagrams.insert(id, diag);
            if project.default_diagram_id.is_none() {
                project.default_diagram_id = Some(id);
            }
            let summary = format!("Created {} diagram '{}'", kind.label(), dname);
            Ok((json!({ "diagram_id": id, "name": dname, "kind": kind }), summary))
        }
        "create_class" => {
            let cname = req_str(args, "name")?;
            let kind_str = args.get("kind").and_then(|v| v.as_str()).unwrap_or("class");
            let stereo = args
                .get("stereotype")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let attrs: Vec<_> = str_array(args, "attributes")
                .into_iter()
                .map(|s| parse_attribute(&s))
                .collect::<Result<Vec<_>>>()?;
            let ops: Vec<_> = str_array(args, "operations")
                .into_iter()
                .map(|s| parse_operation(&s))
                .collect::<Result<Vec<_>>>()?;
            let literals = str_array(args, "literals");

            let el_kind = match kind_str {
                "abstract_class" | "abstract" => ElementKind::AbstractClass {
                    attributes: attrs,
                    operations: ops,
                },
                "interface" => ElementKind::Interface {
                    attributes: attrs,
                    operations: ops,
                },
                "enum" => ElementKind::Enum { literals },
                _ => ElementKind::Class {
                    is_active: false,
                    attributes: attrs,
                    operations: ops,
                },
            };

            let pkg_id = project
                .default_package_id()
                .unwrap_or_else(|| project.ensure_package("domain"));
            let mut el = Element::new(pkg_id, cname, el_kind);
            el.stereotype = stereo;
            if let Some(doc) = opt_str(args, "documentation") {
                el.documentation = doc.to_string();
            }
            el.last_actor = actor;
            let el_id = el.id;
            let (est_w, est_h) = estimate_node_size(&el);
            let (w, h) = custom_dims(args, est_w, est_h);
            project.elements.insert(el_id, el);

            let diag_id = resolve_target_diagram_id(project, args, DiagramKind::Class)?;
            let (x, y) = next_coords(project, diag_id, args);
            if let Some(d) = project.diagrams.get_mut(&diag_id) {
                d.nodes.push(DiagramNode::new(el_id, x, y, w, h));
            }
            let summary = format!("mcp.create_class({cname})");
            Ok((
                json!({ "element_id": el_id, "name": cname, "diagram_id": diag_id }),
                summary,
            ))
        }
        "add_class_member" => {
            let query = req_str(args, "element")?;
            let sig = req_str(args, "signature")?;
            let mkind = args
                .get("member_kind")
                .and_then(|v| v.as_str())
                .unwrap_or("auto");
            let el_id = resolve_element_id(project, query, false)?;
            let is_op = match mkind {
                "operation" => true,
                "attribute" => false,
                _ => sig.contains('('),
            };
            let el = project.elements.get_mut(&el_id).unwrap();
            if is_op {
                let op = parse_operation(sig)?;
                match &mut el.kind {
                    ElementKind::Class { operations, .. }
                    | ElementKind::AbstractClass { operations, .. }
                    | ElementKind::Interface { operations, .. } => operations.push(op),
                    _ => return Err(NodusError::Validation("target cannot hold operations".into())),
                }
            } else {
                let attr = parse_attribute(sig)?;
                match &mut el.kind {
                    ElementKind::Class { attributes, .. }
                    | ElementKind::AbstractClass { attributes, .. }
                    | ElementKind::Interface { attributes, .. } => attributes.push(attr),
                    _ => return Err(NodusError::Validation("target cannot hold attributes".into())),
                }
            }
            el.last_actor = actor;
            let (w, h) = estimate_node_size(el);
            grow_nodes_for_element(project, el_id, w, h);
            let summary = format!("mcp.add_class_member({query}, {sig})");
            Ok((json!({ "element_id": el_id, "added": sig }), summary))
        }
        "update_class_members" => {
            let query = req_str(args, "element")?;
            let el_id = resolve_element_id(project, query, false)?;
            let attrs: Vec<_> = str_array(args, "attributes")
                .into_iter()
                .map(|s| parse_attribute(&s))
                .collect::<Result<Vec<_>>>()?;
            let ops: Vec<_> = str_array(args, "operations")
                .into_iter()
                .map(|s| parse_operation(&s))
                .collect::<Result<Vec<_>>>()?;
            let el = project.elements.get_mut(&el_id).unwrap();
            match &mut el.kind {
                ElementKind::Class {
                    attributes,
                    operations,
                    ..
                }
                | ElementKind::AbstractClass {
                    attributes,
                    operations,
                }
                | ElementKind::Interface {
                    attributes,
                    operations,
                } => {
                    *attributes = attrs;
                    *operations = ops;
                }
                _ => return Err(NodusError::Validation("target is not a classifier".into())),
            }
            el.last_actor = actor;
            let (w, h) = estimate_node_size(el);
            grow_nodes_for_element(project, el_id, w, h);
            Ok((
                json!({ "element_id": el_id }),
                format!("mcp.update_class_members({query})"),
            ))
        }
        "create_use_case_node" => {
            let nname = req_str(args, "name")?;
            let nkind = req_str(args, "node_kind")?;
            let el_kind = match nkind {
                "actor" => ElementKind::Actor,
                "system_boundary" | "boundary" => ElementKind::SystemBoundary,
                "note" => ElementKind::Note { body: nname.to_string() },
                _ => ElementKind::UseCase {
                    extension_points: Vec::new(),
                },
            };
            let pkg_id = project
                .default_package_id()
                .unwrap_or_else(|| project.ensure_package("domain"));
            let mut el = Element::new(pkg_id, nname, el_kind);
            if let Some(doc) = opt_str(args, "documentation") {
                el.documentation = doc.to_string();
            }
            el.last_actor = actor;
            let el_id = el.id;
            let (est_w, est_h) = estimate_node_size(&el);
            let (w, h) = custom_dims(args, est_w, est_h);
            project.elements.insert(el_id, el);
            let diag_id = resolve_target_diagram_id(project, args, DiagramKind::UseCase)?;
            let (x, y) = next_coords(project, diag_id, args);
            let parent_node_id = opt_str(args, "parent")
                .and_then(|q| resolve_diagram_node_id(project, diag_id, q));
            if let Some(d) = project.diagrams.get_mut(&diag_id) {
                let mut node = DiagramNode::new(el_id, x, y, w, h);
                node.parent_node_id = parent_node_id;
                if matches!(nkind, "system_boundary" | "boundary") {
                    node.z_index = -1;
                }
                d.nodes.push(node);
            }
            Ok((
                json!({ "element_id": el_id, "diagram_id": diag_id }),
                format!("mcp.create_use_case_node({nname})"),
            ))
        }
        "create_sequence_flow" => {
            let src_name = req_str(args, "source")?;
            let dst_name = req_str(args, "target")?;
            let label = req_str(args, "label")?;
            let mkind = match args
                .get("message_kind")
                .and_then(|v| v.as_str())
                .unwrap_or("sync_message")
            {
                "async_message" | "async" => RelationKind::AsyncMessage,
                "return_message" | "return" => RelationKind::ReturnMessage,
                _ => RelationKind::SyncMessage,
            };
            let diag_id = resolve_target_diagram_id(project, args, DiagramKind::Sequence)?;
            let pkg_id = project
                .default_package_id()
                .unwrap_or_else(|| project.ensure_package("domain"));

            let src_id = ensure_lifeline(project, diag_id, pkg_id, src_name, actor)?;
            let dst_id = ensure_lifeline(project, diag_id, pkg_id, dst_name, actor)?;

            let next_order = project
                .diagrams
                .get(&diag_id)
                .map(|d| {
                    d.edges
                        .iter()
                        .filter_map(|e| project.relations.get(&e.relation_id).map(|r| r.order))
                        .max()
                        .unwrap_or(0)
                        + 1
                })
                .unwrap_or(1);

            let mut rel = Relation::new(mkind, src_id, dst_id);
            rel.label = Some(label.to_string());
            rel.order = next_order;
            rel.last_actor = actor;
            let rid = rel.id;
            project.relations.insert(rid, rel);

            if let Some(d) = project.diagrams.get_mut(&diag_id) {
                let mut edge = DiagramEdge::new(rid);
                edge.routing = EdgeRouting::Straight;
                d.edges.push(edge);
            }
            auto_layout(project, diag_id, true)?;
            Ok((
                json!({ "relation_id": rid, "diagram_id": diag_id }),
                format!("mcp.create_sequence_flow({src_name} -> {dst_name}: {label})"),
            ))
        }
        "create_bpmn_node" => {
            let nname = req_str(args, "name")?;
            let nkind = req_str(args, "node_kind")?;
            let sub = args.get("sub_kind").and_then(|v| v.as_str()).unwrap_or("");
            let trig = args.get("trigger").and_then(|v| v.as_str()).unwrap_or("");
            let attached_to_id = if nkind == "event" {
                match opt_str(args, "attached_to") {
                    Some(q) => Some(resolve_element_id(project, q, false)?),
                    None => None,
                }
            } else {
                None
            };
            let cancel_activity = args
                .get("cancel_activity")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let is_boundary_event = nkind == "event"
                && (sub.eq_ignore_ascii_case("boundary") || attached_to_id.is_some());

            let el_kind = match nkind {
                "pool" => ElementKind::Pool,
                "swimlane" | "lane" => ElementKind::Swimlane,
                "data_store" | "datastore" => ElementKind::DataStore { capacity: None },
                "gateway" => ElementKind::BpmnGateway {
                    gateway_kind: match sub.to_lowercase().as_str() {
                        "parallel" => BpmnGatewayKind::Parallel,
                        "inclusive" => BpmnGatewayKind::Inclusive,
                        _ => BpmnGatewayKind::Exclusive,
                    },
                },
                "event" => ElementKind::BpmnEvent {
                    event_kind: if is_boundary_event {
                        BpmnEventKind::Boundary
                    } else {
                        match sub.to_lowercase().as_str() {
                            "end" => BpmnEventKind::End,
                            "intermediate_catch" | "intermediate" => {
                                BpmnEventKind::IntermediateCatch
                            }
                            "intermediate_throw" => BpmnEventKind::IntermediateThrow,
                            "boundary" => BpmnEventKind::Boundary,
                            _ => BpmnEventKind::Start,
                        }
                    },
                    trigger: match trig.to_lowercase().as_str() {
                        "message" => BpmnEventTrigger::Message,
                        "timer" => BpmnEventTrigger::Timer,
                        "error" => BpmnEventTrigger::Error,
                        "signal" => BpmnEventTrigger::Signal,
                        "terminate" => BpmnEventTrigger::Terminate,
                        _ => BpmnEventTrigger::None,
                    },
                    attached_to_id,
                    cancel_activity,
                },
                _ => ElementKind::BpmnTask {
                    task_kind: match sub.to_lowercase().as_str() {
                        "user" => BpmnTaskKind::User,
                        "service" => BpmnTaskKind::Service,
                        "script" => BpmnTaskKind::Script,
                        "send" => BpmnTaskKind::Send,
                        "receive" => BpmnTaskKind::Receive,
                        "manual" => BpmnTaskKind::Manual,
                        _ => BpmnTaskKind::Generic,
                    },
                    implementation: None,
                },
            };

            let pkg_id = project
                .find_package_by_name("processes")
                .map(|p| p.id)
                .or_else(|| project.default_package_id())
                .unwrap_or_else(|| project.ensure_package("processes"));
            let mut el = Element::new(pkg_id, nname, el_kind);
            if let Some(doc) = opt_str(args, "documentation") {
                el.documentation = doc.to_string();
            }
            el.last_actor = actor;
            let el_id = el.id;
            let (est_w, est_h) = estimate_node_size(&el);
            let (w, h) = custom_dims(args, est_w, est_h);
            project.elements.insert(el_id, el);
            let diag_id = resolve_target_diagram_id(project, args, DiagramKind::Bpmn)?;
            let (x, y) = next_coords(project, diag_id, args);
            let lane_query = opt_str(args, "lane").or_else(|| opt_str(args, "parent"));
            let parent_node_id = match lane_query {
                Some(q) => Some(
                    resolve_diagram_node_id(project, diag_id, q)
                        .ok_or_else(|| NodusError::NotFound(format!("lane/parent '{q}' on diagram")))?,
                ),
                None => None,
            };
            if let Some(d) = project.diagrams.get_mut(&diag_id) {
                let mut node = DiagramNode::new(el_id, x, y, w, h);
                node.parent_node_id = parent_node_id;
                node.z_index = match nkind {
                    "pool" => -2,
                    "swimlane" | "lane" => -1,
                    _ if is_boundary_event => 5,
                    _ => 0,
                };
                d.nodes.push(node);
            }
            Ok((
                json!({ "element_id": el_id, "diagram_id": diag_id }),
                format!("mcp.create_bpmn_node({nname})"),
            ))
        }
        "create_ep_process" => {
            let nname = req_str(args, "name")?;
            let nkind = args
                .get("node_kind")
                .and_then(|v| v.as_str())
                .unwrap_or("process");
            let (el_kind, stereo) = match nkind {
                "goal" => (ElementKind::EpGoal { metric: None }, Some("goal".to_string())),
                "information" => (
                    ElementKind::EpResource {
                        resource_kind: EpResourceKind::Information,
                        is_rule: false,
                    },
                    Some("information".to_string()),
                ),
                "rule" => (
                    ElementKind::EpResource {
                        resource_kind: EpResourceKind::Information,
                        is_rule: true,
                    },
                    Some("information".to_string()),
                ),
                "physical" => (
                    ElementKind::EpResource {
                        resource_kind: EpResourceKind::Physical,
                        is_rule: false,
                    },
                    Some("physical".to_string()),
                ),
                "people" => (
                    ElementKind::EpResource {
                        resource_kind: EpResourceKind::People,
                        is_rule: false,
                    },
                    Some("people".to_string()),
                ),
                "system" => (
                    ElementKind::EpResource {
                        resource_kind: EpResourceKind::System,
                        is_rule: false,
                    },
                    Some("system".to_string()),
                ),
                _ => (
                    ElementKind::EpProcess { owner: None },
                    Some("process".to_string()),
                ),
            };
            let pkg_id = project
                .find_package_by_name("business_model")
                .map(|p| p.id)
                .or_else(|| project.default_package_id())
                .unwrap_or_else(|| project.ensure_package("business_model"));
            let mut el = Element::new(pkg_id, nname, el_kind);
            el.stereotype = stereo;
            if let Some(doc) = opt_str(args, "documentation") {
                el.documentation = doc.to_string();
            }
            el.last_actor = actor;
            let el_id = el.id;
            let (est_w, est_h) = estimate_node_size(&el);
            let (w, h) = custom_dims(args, est_w, est_h);
            project.elements.insert(el_id, el);
            let diag_id = resolve_target_diagram_id(project, args, DiagramKind::ErikssonPenker)?;
            let (x, y) = next_coords(project, diag_id, args);
            if let Some(d) = project.diagrams.get_mut(&diag_id) {
                d.nodes.push(DiagramNode::new(el_id, x, y, w, h));
            }
            Ok((
                json!({ "element_id": el_id, "diagram_id": diag_id }),
                format!("mcp.create_ep_process({nname})"),
            ))
        }
        "create_note" => {
            let body = req_str(args, "body")?;
            let nname = opt_str(args, "name").unwrap_or("Note");
            let diag_id = if let Some(dq) = opt_str(args, "diagram") {
                resolve_diagram(project, dq)?.id
            } else {
                project
                    .default_diagram_id
                    .or_else(|| project.diagrams.keys().next().copied())
                    .ok_or_else(|| NodusError::Validation("no diagram in project".into()))?
            };
            let pkg_id = project
                .default_package_id()
                .unwrap_or_else(|| project.ensure_package("domain"));
            let mut el = Element::new(
                pkg_id,
                nname,
                ElementKind::Note {
                    body: body.to_string(),
                },
            );
            el.last_actor = actor;
            let el_id = el.id;
            let (est_w, est_h) = estimate_node_size(&el);
            let (w, h) = custom_dims(args, est_w, est_h);
            project.elements.insert(el_id, el);

            let (x, y) = next_coords(project, diag_id, args);
            if let Some(d) = project.diagrams.get_mut(&diag_id) {
                let mut node = DiagramNode::new(el_id, x, y, w, h);
                node.z_index = 2;
                d.nodes.push(node);
            }

            let mut link_id: Option<Uuid> = None;
            if let Some(target_q) = opt_str(args, "attach_to") {
                let target_id = resolve_element_id(project, target_q, false)?;
                let mut rel = Relation::new(RelationKind::NoteLink, el_id, target_id);
                rel.last_actor = actor;
                validate_relation(project, &rel)?;
                let rid = rel.id;
                project.relations.insert(rid, rel);
                if let Some(d) = project.diagrams.get_mut(&diag_id) {
                    d.edges.push(DiagramEdge::new(rid));
                }
                link_id = Some(rid);
            }

            Ok((
                json!({ "element_id": el_id, "diagram_id": diag_id, "relation_id": link_id }),
                format!("mcp.create_note({nname})"),
            ))
        }
        "connect_nodes" => {
            let src_q = req_str(args, "source")?;
            let dst_q = req_str(args, "target")?;
            let rkind_str = req_str(args, "relation_kind")?;
            let rkind: RelationKind = serde_json::from_value(Value::String(rkind_str.to_string()))
                .map_err(|_| {
                    NodusError::Validation(format!("unknown relation_kind '{rkind_str}'"))
                })?;

            let is_seq = rkind.is_sequence_message();
            let src_id = resolve_element_id(project, src_q, is_seq)?;
            let dst_id = resolve_element_id(project, dst_q, is_seq)?;

            let mut rel = Relation::new(rkind, src_id, dst_id);
            rel.label = args.get("label").and_then(|v| v.as_str()).map(|s| s.to_string());
            rel.guard = args.get("guard").and_then(|v| v.as_str()).map(|s| s.to_string());
            rel.stereotype = args
                .get("stereotype")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            rel.source_multiplicity = args
                .get("source_multiplicity")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            rel.target_multiplicity = args
                .get("target_multiplicity")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            rel.last_actor = actor;

            validate_relation(project, &rel)?;
            let rid = rel.id;
            project.relations.insert(rid, rel);

            let diag_id = if let Some(dq) = args.get("diagram").and_then(|v| v.as_str()) {
                Some(resolve_diagram(project, dq)?.id)
            } else {
                project
                    .diagrams
                    .values()
                    .find(|d| {
                        d.nodes.iter().any(|n| n.element_id == src_id)
                            && d.nodes.iter().any(|n| n.element_id == dst_id)
                    })
                    .map(|d| d.id)
            };

            if let Some(did) = diag_id {
                if let Some(d) = project.diagrams.get_mut(&did) {
                    let mut edge = DiagramEdge::new(rid);
                    if let Some(routing) = opt_str(args, "routing") {
                        edge.routing = match routing {
                            "straight" => EdgeRouting::Straight,
                            _ => EdgeRouting::Orthogonal,
                        };
                    }
                    d.edges.push(edge);
                }
            }
            Ok((
                json!({ "relation_id": rid, "diagram_id": diag_id }),
                format!("mcp.connect({src_q} -> {dst_q})"),
            ))
        }
        "apply_dsl" => {
            let d_query = req_str(args, "diagram")?;
            let source = req_str(args, "dsl")?;
            let did = resolve_diagram(project, d_query)?.id;
            dsl::apply_diagram_dsl(project, did, source, actor)?;
            Ok((
                json!({ "diagram_id": did, "applied": true }),
                format!("mcp.apply_dsl({d_query})"),
            ))
        }
        "auto_layout" => {
            let d_query = req_str(args, "diagram")?;
            let keep_pinned = args
                .get("keep_pinned")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let did = resolve_diagram(project, d_query)?.id;
            let moved = auto_layout(project, did, keep_pinned)?;
            Ok((
                json!({ "diagram_id": did, "moved_nodes": moved }),
                format!("layout.arrange(keep_pinned={keep_pinned})"),
            ))
        }
        "create_archimate_element" => {
            let ename = req_str(args, "name")?;
            let c_raw = req_str(args, "concept")?;
            let concept = parse_archi_concept_slug(c_raw)?;
            project.ensure_archimate_packages();
            let pkg_id = project
                .find_package_by_name(concept.layer().label())
                .or_else(|| project.find_package_by_name(concept.layer().folder_slug()))
                .map(|p| p.id)
                .unwrap_or_else(|| project.ensure_package(concept.layer().label()));

            let mut el = Element::new(pkg_id, ename, ElementKind::ArchiMate { concept });
            el.stereotype = opt_str(args, "stereotype").map(|s| s.to_string());
            if let Some(doc) = opt_str(args, "documentation") {
                el.documentation = doc.to_string();
            }
            if let Some(obj) = args.get("tags").and_then(|v| v.as_object()) {
                let mut tags: BTreeMap<String, String> = BTreeMap::new();
                for (k, v) in obj {
                    if let Some(vs) = v.as_str() {
                        tags.insert(k.clone(), vs.to_string());
                    } else if !v.is_null() {
                        tags.insert(k.clone(), v.to_string());
                    }
                }
                el.tags = tags;
            }
            el.last_actor = actor;
            let el_id = el.id;
            let (est_w, est_h) = estimate_node_size(&el);
            let (w, h) = custom_dims(args, est_w, est_h);
            project.elements.insert(el_id, el);

            let diag_id = resolve_target_diagram_id(project, args, DiagramKind::ArchiMateView)?;
            let parent_node_id = opt_str(args, "parent")
                .and_then(|pq| resolve_diagram_node_id(project, diag_id, pq));

            let (mut x, mut y) = next_coords(project, diag_id, args);
            if args.get("x").is_none() || args.get("y").is_none() {
                if let Some(pid) = parent_node_id {
                    if let Some(diag) = project.diagrams.get(&diag_id) {
                        if let Some(pnode) = diag.nodes.iter().find(|n| n.id == pid) {
                            let child_idx = diag
                                .nodes
                                .iter()
                                .filter(|n| n.parent_node_id == Some(pid))
                                .count();
                            x = args
                                .get("x")
                                .and_then(|v| v.as_f64())
                                .unwrap_or(pnode.x + 20.0 + ((child_idx % 2) as f64) * (w + 18.0));
                            y = args
                                .get("y")
                                .and_then(|v| v.as_f64())
                                .unwrap_or(pnode.y + 42.0 + ((child_idx / 2) as f64) * (h + 16.0));
                        }
                    }
                }
            }

            if let Some(d) = project.diagrams.get_mut(&diag_id) {
                let mut dn = DiagramNode::new(el_id, x, y, w, h);
                dn.parent_node_id = parent_node_id;
                d.nodes.push(dn);
            }
            Ok((
                json!({ "element_id": el_id, "diagram_id": diag_id, "concept": concept.slug() }),
                format!("mcp.create_archimate_element({ename}, {})", concept.label()),
            ))
        }
        "connect_archimate" => {
            let src_q = req_str(args, "source")?;
            let dst_q = req_str(args, "target")?;
            let r_raw = req_str(args, "relation_kind")?;
            let cleaned = r_raw.trim().to_lowercase();
            let slug = cleaned.strip_prefix("archi_").unwrap_or(&cleaned);
            let archi_rel = ArchiRelationKind::from_slug(slug).ok_or_else(|| {
                NodusError::Validation(format!("unknown ArchiMate relation '{r_raw}'"))
            })?;

            let src_id = resolve_element_id(project, src_q, false)?;
            let dst_id = resolve_element_id(project, dst_q, false)?;
            let mut rel = Relation::new(archi_rel.to_relation_kind(), src_id, dst_id);
            rel.label = opt_str(args, "label").map(|s| s.to_string());
            rel.access_type = opt_str(args, "access_type").map(|raw| match raw.to_lowercase().as_str() {
                "read" => ArchiAccessType::Read,
                "write" => ArchiAccessType::Write,
                "read_write" | "readwrite" => ArchiAccessType::ReadWrite,
                _ => ArchiAccessType::Access,
            });
            rel.influence_strength = opt_str(args, "influence_strength").map(|s| s.to_string());
            if let Some(dir) = args.get("is_directed").and_then(|v| v.as_bool()) {
                rel.is_directed = dir;
            }
            rel.last_actor = actor;

            validate_relation(project, &rel)?;
            let rid = rel.id;
            project.relations.insert(rid, rel);

            let diag_id = if let Some(dq) = opt_str(args, "diagram") {
                Some(resolve_diagram(project, dq)?.id)
            } else {
                project
                    .diagrams
                    .values()
                    .find(|d| {
                        d.nodes.iter().any(|n| n.element_id == src_id)
                            && d.nodes.iter().any(|n| n.element_id == dst_id)
                    })
                    .map(|d| d.id)
            };

            if let Some(did) = diag_id {
                if let Some(d) = project.diagrams.get_mut(&did) {
                    let mut edge = DiagramEdge::new(rid);
                    if let Some(routing) = opt_str(args, "routing") {
                        edge.routing = match routing {
                            "straight" => EdgeRouting::Straight,
                            _ => EdgeRouting::Orthogonal,
                        };
                    }
                    d.edges.push(edge);
                }
            }
            Ok((
                json!({ "relation_id": rid, "diagram_id": diag_id, "relation": archi_rel.slug() }),
                format!("mcp.connect_archimate({src_q} -{}- {dst_q})", archi_rel.slug()),
            ))
        }
        "set_diagram_viewpoint" => {
            let d_query = req_str(args, "diagram")?;
            let did = resolve_diagram(project, d_query)?.id;
            let vp = match opt_str(args, "viewpoint") {
                Some(v) => Some(ArchiViewpoint::from_slug(v).ok_or_else(|| {
                    NodusError::Validation(format!("unknown ArchiMate viewpoint '{v}'"))
                })?),
                None => None,
            };
            if let Some(diag) = project.diagrams.get_mut(&did) {
                diag.viewpoint = vp;
            }
            Ok((
                json!({ "diagram_id": did, "viewpoint": vp.map(|v| v.slug()) }),
                format!("mcp.set_diagram_viewpoint({d_query})"),
            ))
        }
        "apply_quick_fix" => {
            let fix_id = req_str(args, "fix_id")?;
            let diags = run_linter(project);
            let fix = diags
                .into_iter()
                .filter_map(|d| {
                    let diag_id_match = d.id == fix_id;
                    d.quick_fix
                        .filter(|qf| diag_id_match || qf.id == fix_id)
                })
                .next()
                .ok_or_else(|| NodusError::NotFound(format!("quick fix '{fix_id}'")))?;
            let label = fix.label.clone();
            apply_quick_fix(project, &fix, actor)?;
            Ok((
                json!({ "applied": true, "label": label }),
                format!("mcp.apply_quick_fix({label})"),
            ))
        }
        other => Err(NodusError::NotFound(format!("unknown tool '{other}'"))),
    }
}

fn ensure_lifeline(
    project: &mut Project,
    diagram_id: Uuid,
    pkg_id: Uuid,
    name: &str,
    actor: ActorTag,
) -> Result<Uuid> {
    let diag = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
    if let Some(existing) = diag.nodes.iter().find_map(|n| {
        let el = project.elements.get(&n.element_id)?;
        if el.name.eq_ignore_ascii_case(name) {
            Some(el.id)
        } else {
            None
        }
    }) {
        return Ok(existing);
    }

    let mut el = Element::new(
        pkg_id,
        name,
        ElementKind::Lifeline {
            role: LifelineRole::Service,
            represents_element_id: None,
        },
    );
    el.last_actor = actor;
    let id = el.id;
    let (w, h) = estimate_node_size(&el);
    project.elements.insert(id, el);
    if let Some(d) = project.diagrams.get_mut(&diagram_id) {
        let count = d
            .nodes
            .iter()
            .filter(|n| {
                project
                    .elements
                    .get(&n.element_id)
                    .is_some_and(|e| matches!(e.kind, ElementKind::Lifeline { .. }))
            })
            .count();
        d.nodes
            .push(DiagramNode::new(id, 110.0 + (count as f64) * 260.0, 68.0, w, h));
    }
    Ok(id)
}

fn grow_nodes_for_element(project: &mut Project, element_id: Uuid, min_w: f64, min_h: f64) {
    for d in project.diagrams.values_mut() {
        for n in &mut d.nodes {
            if n.element_id == element_id {
                n.width = n.width.max(min_w);
                n.height = n.height.max(min_h);
            }
        }
    }
}

fn resolve_diagram<'a>(project: &'a Project, query: &str) -> Result<&'a Diagram> {
    if let Ok(uuid) = Uuid::parse_str(query) {
        if let Some(d) = project.diagrams.get(&uuid) {
            return Ok(d);
        }
    }
    project
        .find_diagram_by_name_or_slug(query)
        .ok_or_else(|| NodusError::NotFound(format!("diagram '{query}'")))
}

fn resolve_target_diagram_id(
    project: &Project,
    args: &Value,
    default_kind: DiagramKind,
) -> Result<Uuid> {
    if let Some(q) = args.get("diagram").and_then(|v| v.as_str()) {
        return Ok(resolve_diagram(project, q)?.id);
    }
    project
        .diagrams
        .values()
        .find(|d| d.kind == default_kind)
        .or_else(|| project.default_diagram_id.and_then(|id| project.diagrams.get(&id)))
        .or_else(|| project.diagrams.values().next())
        .map(|d| d.id)
        .ok_or_else(|| NodusError::NotFound("no diagram in project".into()))
}

fn resolve_element_id(project: &Project, query: &str, prefer_lifeline: bool) -> Result<Uuid> {
    if let Ok(uuid) = Uuid::parse_str(query) {
        if project.elements.contains_key(&uuid) {
            return Ok(uuid);
        }
    }
    project
        .find_element_by_name_in_kind(query, prefer_lifeline)
        .or_else(|| project.find_element_by_name(query))
        .map(|e| e.id)
        .ok_or_else(|| NodusError::NotFound(format!("element '{query}'")))
}

fn next_coords(project: &Project, diagram_id: Uuid, args: &Value) -> (f64, f64) {
    let x = args.get("x").and_then(|v| v.as_f64());
    let y = args.get("y").and_then(|v| v.as_f64());
    if let (Some(xv), Some(yv)) = (x, y) {
        return (xv, yv);
    }
    let count = project
        .diagrams
        .get(&diagram_id)
        .map(|d| d.nodes.len())
        .unwrap_or(0);
    let col = count % 4;
    let row = count / 4;
    (
        x.unwrap_or(100.0 + (col as f64) * 280.0),
        y.unwrap_or(100.0 + (row as f64) * 210.0),
    )
}

fn opt_str<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key)
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

fn custom_dims(args: &Value, default_w: f64, default_h: f64) -> (f64, f64) {
    let w = args
        .get("width")
        .and_then(|v| v.as_f64())
        .filter(|v| *v > 10.0)
        .unwrap_or(default_w);
    let h = args
        .get("height")
        .and_then(|v| v.as_f64())
        .filter(|v| *v > 10.0)
        .unwrap_or(default_h);
    (w, h)
}

fn resolve_diagram_node_id(project: &Project, diagram_id: Uuid, query: &str) -> Option<Uuid> {
    let diag = project.diagrams.get(&diagram_id)?;
    if let Ok(uuid) = Uuid::parse_str(query) {
        if let Some(node) = diag.nodes.iter().find(|n| n.id == uuid || n.element_id == uuid) {
            return Some(node.id);
        }
    }
    // Prefer Swimlane / Pool matches by name first, then any element on diagram
    diag.nodes
        .iter()
        .find(|n| {
            project.elements.get(&n.element_id).is_some_and(|e| {
                e.name.eq_ignore_ascii_case(query)
                    && matches!(e.kind, ElementKind::Swimlane | ElementKind::Pool)
            })
        })
        .or_else(|| {
            diag.nodes.iter().find(|n| {
                project
                    .elements
                    .get(&n.element_id)
                    .is_some_and(|e| e.name.eq_ignore_ascii_case(query))
            })
        })
        .map(|n| n.id)
}

fn req_str<'a>(args: &'a Value, key: &str) -> Result<&'a str> {
    args.get(key)
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| NodusError::Validation(format!("missing required string argument '{key}'")))
}

fn str_array(args: &Value, key: &str) -> Vec<String> {
    args.get(key)
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default()
}

fn parse_actor(raw: Option<&str>) -> ActorTag {
    match raw.unwrap_or("ai_agent") {
        "human" => ActorTag::Human,
        "script" => ActorTag::Script,
        _ => ActorTag::AiAgent,
    }
}

fn parse_archi_concept_slug(raw: &str) -> Result<ArchiConcept> {
    let trimmed = raw.trim();
    if let Some(c) = ArchiConcept::from_slug(trimmed) {
        return Ok(c);
    }
    let normalized = slugify(trimmed);
    ArchiConcept::from_slug(&normalized)
        .or_else(|| ArchiConcept::from_exchange_type(trimmed))
        .ok_or_else(|| NodusError::Validation(format!("unknown ArchiMate concept '{raw}'")))
}

fn resolve_archi_concept_arg(project: &Project, raw: &str) -> Result<ArchiConcept> {
    if let Ok(c) = parse_archi_concept_slug(raw) {
        return Ok(c);
    }
    let el_id = resolve_element_id(project, raw, false)?;
    let el = project
        .elements
        .get(&el_id)
        .ok_or_else(|| NodusError::NotFound(format!("element '{raw}'")))?;
    match el.kind {
        ElementKind::ArchiMate { concept } => Ok(concept),
        _ => Err(NodusError::Validation(format!(
            "element '{}' is not an ArchiMate concept",
            el.name
        ))),
    }
}
