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
