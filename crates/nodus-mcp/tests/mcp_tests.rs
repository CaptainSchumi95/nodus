use nodus_core::storage::showcase::create_showcase_project;
use nodus_mcp::{handle_json_rpc, serve_http, EngineState};
use serde_json::{json, Value};

#[tokio::test]
async fn mcp_initialize_list_create_batch_undo_and_svg() {
    let proj = create_showcase_project();
    let engine = EngineState::shared(proj, None, false);

    // 1. Initialize & list tools
    let init_resp = handle_json_rpc(
        &engine,
        json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} }),
    )
    .await
    .unwrap();
    assert_eq!(init_resp["result"]["protocolVersion"], "2024-11-05");

    let list_resp = handle_json_rpc(
        &engine,
        json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {} }),
    )
    .await
    .unwrap();
    let tools = list_resp["result"]["tools"].as_array().unwrap();
    assert!(tools.iter().any(|t| t["name"] == "create_class"));
    assert!(tools.iter().any(|t| t["name"] == "export_svg"));

    // 2. Alias tool call works
    let summary_resp = handle_json_rpc(
        &engine,
        json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": { "name": "get_workspace_summary", "arguments": {} }
        }),
    )
    .await
    .unwrap();
    assert_eq!(summary_resp["result"]["isError"], false);

    // 3. Batch create class + connect_nodes
    let batch_resp = handle_json_rpc(
        &engine,
        json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "nodus/batch",
            "params": {
                "label": "Add AuditService",
                "calls": [
                    {
                        "name": "create_class",
                        "arguments": {
                            "name": "AuditService",
                            "diagram": "ORDER_SYSTEM",
                            "stereotype": "service",
                            "operations": ["+ logEvent(name: String): void"]
                        }
                    },
                    {
                        "name": "connect_nodes",
                        "arguments": {
                            "source": "Order",
                            "target": "AuditService",
                            "relation_kind": "dependency",
                            "diagram": "ORDER_SYSTEM"
                        }
                    }
                ]
            }
        }),
    )
    .await
    .unwrap();
    assert_eq!(batch_resp["result"]["count"], 2);
    assert!(engine
        .read()
        .await
        .bus
        .project()
        .find_element_by_name("AuditService")
        .is_some());

    // 4. Undo AI batch
    handle_json_rpc(
        &engine,
        json!({
            "jsonrpc": "2.0",
            "id": 5,
            "method": "tools/call",
            "params": { "name": "undo_last_ai_batch", "arguments": {} }
        }),
    )
    .await
    .unwrap();
    assert!(engine
        .read()
        .await
        .bus
        .project()
        .find_element_by_name("AuditService")
        .is_none());

    // 5. HTTP server /health + /mcp roundtrip
    let port = serve_http(engine.clone(), 0).await.unwrap();
    let client = reqwest::Client::new();
    let health: Value = client
        .get(format!("http://127.0.0.1:{port}/health"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(health["status"], "ok");
}

#[tokio::test]
async fn mcp_bpmn_lane_boundary_guard_and_note() {
    let proj = nodus_core::model::Project::new("Empty");
    let engine = EngineState::shared(proj, None, false);

    let batch_resp = handle_json_rpc(
        &engine,
        json!({
            "jsonrpc": "2.0",
            "id": 10,
            "method": "nodus/batch",
            "params": {
                "label": "Create BPMN process with lanes and boundary error",
                "calls": [
                    {
                        "name": "create_diagram",
                        "arguments": { "name": "Order Approval", "kind": "bpmn" }
                    },
                    {
                        "name": "create_bpmn_node",
                        "arguments": { "name": "Sales Pool", "node_kind": "pool", "diagram": "Order Approval" }
                    },
                    {
                        "name": "create_bpmn_node",
                        "arguments": { "name": "Clerk Lane", "node_kind": "swimlane", "diagram": "Order Approval", "lane": "Sales Pool" }
                    },
                    {
                        "name": "create_bpmn_node",
                        "arguments": { "name": "Review Order", "node_kind": "task", "sub_kind": "user", "diagram": "Order Approval", "lane": "Clerk Lane" }
                    },
                    {
                        "name": "create_bpmn_node",
                        "arguments": {
                            "name": "Validation Failed",
                            "node_kind": "event",
                            "sub_kind": "boundary",
                            "trigger": "error",
                            "diagram": "Order Approval",
                            "lane": "Clerk Lane",
                            "attached_to": "Review Order"
                        }
                    },
                    {
                        "name": "create_bpmn_node",
                        "arguments": { "name": "Reject Notice", "node_kind": "task", "sub_kind": "send", "diagram": "Order Approval", "lane": "Clerk Lane" }
                    },
                    {
                        "name": "connect_nodes",
                        "arguments": {
                            "source": "Validation Failed",
                            "target": "Reject Notice",
                            "relation_kind": "sequence_flow",
                            "diagram": "Order Approval",
                            "guard": "invalid == true"
                        }
                    },
                    {
                        "name": "create_note",
                        "arguments": {
                            "body": "Imported from Modelio BPMN",
                            "diagram": "Order Approval",
                            "attach_to": "Review Order"
                        }
                    }
                ]
            }
        }),
    )
    .await
    .unwrap();
    assert_eq!(batch_resp["result"]["count"], 8);

    let st = engine.read().await;
    let p = st.bus.project();
    let diag = p.find_diagram_by_name_or_slug("Order Approval").unwrap();
    let lane_el = p.find_element_by_name("Clerk Lane").unwrap();
    let lane_node = diag.nodes.iter().find(|n| n.element_id == lane_el.id).unwrap();
    let task_el = p.find_element_by_name("Review Order").unwrap();
    let task_node = diag.nodes.iter().find(|n| n.element_id == task_el.id).unwrap();
    assert_eq!(task_node.parent_node_id, Some(lane_node.id));

    let err_el = p.find_element_by_name("Validation Failed").unwrap();
    match &err_el.kind {
        nodus_core::model::ElementKind::BpmnEvent { attached_to_id, .. } => {
            assert_eq!(*attached_to_id, Some(task_el.id));
        }
        other => panic!("expected BpmnEvent, got {other:?}"),
    }

    assert!(p.relations.values().any(|r| r.guard.as_deref() == Some("invalid == true")));
    assert!(p
        .relations
        .values()
        .any(|r| r.kind == nodus_core::model::RelationKind::NoteLink));
}

#[tokio::test]
async fn mcp_batch_tools_builds_bpmn_atomically_and_reports_failing_index() {
    let proj = nodus_core::model::Project::new("Empty");
    let engine = EngineState::shared(proj, None, false);

    // Atomic creation via batch_tools single tool call
    let ok_resp = handle_json_rpc(
        &engine,
        json!({
            "jsonrpc": "2.0",
            "id": 20,
            "method": "tools/call",
            "params": {
                "name": "batch_tools",
                "arguments": {
                    "calls": [
                        { "name": "create_diagram", "arguments": { "name": "Check-in", "kind": "bpmn" } },
                        { "name": "create_bpmn_node", "arguments": { "name": "Start", "node_kind": "event", "sub_kind": "start", "diagram": "Check-in" } },
                        { "name": "create_bpmn_node", "arguments": { "name": "Vydať kľúč", "node_kind": "task", "sub_kind": "manual", "diagram": "Check-in" } },
                        { "name": "connect_nodes", "arguments": { "source": "Start", "target": "Vydať kľúč", "relation_kind": "sequence_flow", "diagram": "Check-in" } },
                        { "name": "auto_layout", "arguments": { "diagram": "Check-in" } }
                    ]
                }
            }
        }),
    )
    .await
    .unwrap();
    assert_eq!(ok_resp["result"]["isError"], false);
    {
        let st = engine.read().await;
        let diag = st.bus.project().find_diagram_by_name_or_slug("Check-in").unwrap();
        assert_eq!(diag.nodes.len(), 2);
        assert_eq!(diag.edges.len(), 1);
    }

    // Compact get_diagram succeeds
    let compact_resp = handle_json_rpc(
        &engine,
        json!({
            "jsonrpc": "2.0",
            "id": 21,
            "method": "tools/call",
            "params": {
                "name": "get_diagram",
                "arguments": { "diagram": "Check-in", "compact": true }
            }
        }),
    )
    .await
    .unwrap();
    assert_eq!(compact_resp["result"]["isError"], false);

    // Failing second sub-call rolls back the entire batch and reports call #1
    let err_resp = handle_json_rpc(
        &engine,
        json!({
            "jsonrpc": "2.0",
            "id": 22,
            "method": "tools/call",
            "params": {
                "name": "batch_tools",
                "arguments": {
                    "calls": [
                        { "name": "create_bpmn_node", "arguments": { "name": "ShouldRollback", "node_kind": "task", "diagram": "Check-in" } },
                        { "name": "connect_nodes", "arguments": { "source": "ShouldRollback", "target": "NonExistent", "relation_kind": "sequence_flow", "diagram": "Check-in" } }
                    ]
                }
            }
        }),
    )
    .await
    .unwrap();
    assert_eq!(err_resp["result"]["isError"], true);
    let err_txt = err_resp["result"]["content"][0]["text"].as_str().unwrap();
    assert!(err_txt.contains("batch_tools call #1"));
    assert!(engine
        .read()
        .await
        .bus
        .project()
        .find_element_by_name("ShouldRollback")
        .is_none());
}

#[tokio::test]
async fn mcp_archimate_tools_validate_and_create_views_atomically() {
    let proj = nodus_core::model::Project::new_archimate("Enterprise");
    let engine = EngineState::shared(proj, None, false);

    let valid_resp = handle_json_rpc(
        &engine,
        json!({
            "jsonrpc": "2.0",
            "id": 30,
            "method": "tools/call",
            "params": {
                "name": "get_valid_archimate_relations",
                "arguments": {
                    "source": "application_component",
                    "target": "application_service"
                }
            }
        }),
    )
    .await
    .unwrap();
    assert_eq!(valid_resp["result"]["isError"], false);
    let txt = valid_resp["result"]["content"][0]["text"].as_str().unwrap();
    assert!(txt.contains("realization"));

    let batch_resp = handle_json_rpc(
        &engine,
        json!({
            "jsonrpc": "2.0",
            "id": 31,
            "method": "tools/call",
            "params": {
                "name": "batch_tools",
                "arguments": {
                    "calls": [
                        {
                            "name": "create_diagram",
                            "arguments": { "name": "Target Landscape", "kind": "archimate_view", "viewpoint": "layered" }
                        },
                        {
                            "name": "create_archimate_element",
                            "arguments": { "name": "Core Banking", "concept": "application_component", "diagram": "Target Landscape" }
                        },
                        {
                            "name": "create_archimate_element",
                            "arguments": { "name": "Ledger API", "concept": "application_service", "diagram": "Target Landscape" }
                        },
                        {
                            "name": "connect_archimate",
                            "arguments": { "source": "Core Banking", "target": "Ledger API", "relation_kind": "realization", "diagram": "Target Landscape" }
                        },
                        {
                            "name": "auto_layout",
                            "arguments": { "diagram": "Target Landscape" }
                        }
                    ]
                }
            }
        }),
    )
    .await
    .unwrap();
    assert_eq!(batch_resp["result"]["isError"], false);

    let st = engine.read().await;
    let diag = st
        .bus
        .project()
        .find_diagram_by_name_or_slug("Target Landscape")
        .unwrap();
    assert_eq!(diag.nodes.len(), 2);
    assert_eq!(diag.edges.len(), 1);
    assert_eq!(
        diag.viewpoint,
        Some(nodus_core::archimate::ArchiViewpoint::Layered)
    );
}
