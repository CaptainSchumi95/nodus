use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use chrono::{DateTime, Utc};
use uuid::Uuid;

use crate::command::ActorTag;
use crate::diagram::{
    CameraState, Diagram, DiagramEdge, DiagramKind, DiagramNode, EdgeRouting, PortSide,
    WalkthroughStep,
};
use crate::dsl::signature::{parse_attribute, parse_operation};
use crate::git;
use crate::model::{
    BpmnEventKind, BpmnEventTrigger, BpmnGatewayKind, BpmnTaskKind, CombinedFragmentOp, Element,
    ElementKind, EpResourceKind, FragmentOperand, LifelineRole, Package, Project, Relation,
    RelationKind,
};
use crate::storage::{python_sdk, save_project};
use crate::Result;

const SHOWCASE_NS: Uuid = Uuid::from_bytes([
    0x6b, 0xa7, 0xb8, 0x10, 0x9d, 0xad, 0x11, 0xd1, 0x80, 0xb4, 0x00, 0xc0, 0x4f, 0xd4, 0x30,
    0xc8,
]);

fn det_id(key: &str) -> Uuid {
    Uuid::new_v5(&SHOWCASE_NS, key.as_bytes())
}

fn fixed_ts() -> DateTime<Utc> {
    DateTime::parse_from_rfc3339("2026-01-15T10:00:00Z")
        .expect("valid timestamp")
        .with_timezone(&Utc)
}

/// Builds the full *E-Commerce Order Platform* showcase workspace with all 5 diagram notations cleanly laid out.
pub fn create_showcase_project() -> Project {
    build_showcase(false)
}

/// Builds the initial Git baseline commit version of the showcase (with LegacyTaxCalc and before instant refund flow)
/// so `GIT_DIFF` displays realistic `+ ADDED`, `~ MODIFIED`, and `- REMOVED` visual diffs out of the box.
pub fn create_showcase_baseline_project() -> Project {
    build_showcase(true)
}

/// Initializes a showcase workspace directory with Git commit history (`baseline` -> `full showcase`) and `scripts/demo_add_notification.py`.
pub fn init_showcase_workspace(dir: &Path) -> Result<Project> {
    fs::create_dir_all(dir)?;
    git::git_init(dir)?;

    let baseline = create_showcase_baseline_project();
    save_project(&baseline, dir)?;
    fs::write(
        dir.join("scripts").join("demo_add_notification.py"),
        python_sdk::DEMO_ADD_NOTIFICATION_PY,
    )?;
    git::git_commit(dir, "feat: initial order platform model")?;

    let full = create_showcase_project();
    save_project(&full, dir)?;
    git::git_commit(dir, "feat: add instant refund flow and replace legacy tax")?;

    Ok(full)
}

fn build_showcase(baseline: bool) -> Project {
    let ts = fixed_ts();
    let domain_pkg_id = det_id("pkg:domain");
    let processes_pkg_id = det_id("pkg:processes");
    let business_pkg_id = det_id("pkg:business_model");

    let mut packages = BTreeMap::new();
    packages.insert(
        domain_pkg_id,
        Package {
            id: domain_pkg_id,
            name: "domain".to_string(),
            parent_id: None,
            file_slug: "domain".to_string(),
        },
    );
    packages.insert(
        processes_pkg_id,
        Package {
            id: processes_pkg_id,
            name: "processes".to_string(),
            parent_id: None,
            file_slug: "processes".to_string(),
        },
    );
    packages.insert(
        business_pkg_id,
        Package {
            id: business_pkg_id,
            name: "business_model".to_string(),
            parent_id: None,
            file_slug: "business_model".to_string(),
        },
    );

    let mut elements = BTreeMap::new();
    let mut relations = BTreeMap::new();

    // =========================================================================
    // 1. UML CLASS DIAGRAM (ORDER_SYSTEM)
    // =========================================================================
    let customer_id = insert_el(
        &mut elements,
        "el:Customer",
        domain_pkg_id,
        "Customer",
        None,
        ElementKind::Class {
            is_active: false,
            attributes: vec![
                parse_attr("attr:cust:id", "+ id: UUID"),
                parse_attr("attr:cust:name", "+ name: String"),
                parse_attr("attr:cust:email", "+ email: String"),
            ],
            operations: vec![parse_op("op:cust:place", "+ placeOrder(order: Order): Receipt")],
        },
        ts,
    );

    let mut order_ops = vec![parse_op("op:order:total", "+ calculateTotal(): Decimal")];
    if baseline {
        order_ops.push(parse_op("op:order:legacy", "- applyLegacyTax(): Decimal"));
    } else {
        order_ops.push(parse_op("op:order:refund", "+ refundOrder(reason: String): Receipt"));
    }
    let order_id = insert_el(
        &mut elements,
        "el:Order",
        domain_pkg_id,
        "Order",
        None,
        ElementKind::Class {
            is_active: false,
            attributes: vec![
                parse_attr("attr:order:id", "+ id: UUID"),
                parse_attr("attr:order:total", "+ total: Decimal"),
                parse_attr("attr:order:status", "- status: OrderStatus"),
            ],
            operations: order_ops,
        },
        ts,
    );

    let ipayment_id = insert_el(
        &mut elements,
        "el:IPayment",
        domain_pkg_id,
        "IPayment",
        Some("interface".to_string()),
        ElementKind::Interface {
            attributes: Vec::new(),
            operations: vec![parse_op("op:ipay:proc", "+ process(amount: Decimal): Bool")],
        },
        ts,
    );

    let order_status_id = insert_el(
        &mut elements,
        "el:OrderStatus",
        domain_pkg_id,
        "OrderStatus",
        Some("enum".to_string()),
        ElementKind::Enum {
            literals: vec![
                "PENDING".to_string(),
                "PROCESSING".to_string(),
                "COMPLETED".to_string(),
                "CANCELLED".to_string(),
            ],
        },
        ts,
    );

    let checkout_ctrl_id = insert_el(
        &mut elements,
        "el:CheckoutCtrl",
        domain_pkg_id,
        "CheckoutCtrl",
        Some("controller".to_string()),
        ElementKind::Class {
            is_active: false,
            attributes: vec![parse_attr("attr:ctrl:svc", "- orderService: OrderService")],
            operations: vec![parse_op("op:ctrl:sub", "+ submitCheckout(cart: Cart): Receipt")],
        },
        ts,
    );

    let order_service_id = insert_el(
        &mut elements,
        "el:OrderService",
        domain_pkg_id,
        "OrderService",
        Some("service".to_string()),
        ElementKind::Class {
            is_active: false,
            attributes: Vec::new(),
            operations: vec![
                parse_op("op:os:create", "+ createOrder(cart: Cart): Order"),
                parse_op("op:os:proc", "+ processOrder(orderId: UUID): Bool"),
                parse_op("op:os:val", "- validateOrder(order: Order): Bool"),
                parse_op("op:os:bill", "+ notifyBilling(orderId: UUID): void"),
            ],
        },
        ts,
    );

    let billing_engine_id = insert_el(
        &mut elements,
        "el:BillingEngine",
        domain_pkg_id,
        "BillingEngine",
        Some("service".to_string()),
        ElementKind::Class {
            is_active: false,
            attributes: vec![parse_attr("attr:bill:curr", "- currency: String = \"USD\"")],
            operations: vec![
                parse_op("op:bill:inv", "+ createInvoice(orderId: UUID): Invoice"),
                parse_op("op:bill:recalc", "+ syncOrderStatus(orderId: UUID): void"),
            ],
        },
        ts,
    );

    let inventory_repo_id = insert_el(
        &mut elements,
        "el:InventoryRepo",
        domain_pkg_id,
        "InventoryRepo",
        Some("repository".to_string()),
        ElementKind::Class {
            is_active: false,
            attributes: Vec::new(),
            operations: vec![
                parse_op("op:inv:res", "+ reserveStock(sku: String, qty: i32): Bool"),
                parse_op("op:inv:rel", "+ releaseStock(sku: String, qty: i32): void"),
            ],
        },
        ts,
    );

    let logger_id = insert_el(
        &mut elements,
        "el:Logger",
        domain_pkg_id,
        "Logger",
        Some("utility".to_string()),
        ElementKind::Class {
            is_active: false,
            attributes: Vec::new(),
            operations: vec![parse_op("op:log:info", "+ info(msg: String): void")],
        },
        ts,
    );

    let mut class_nodes = vec![
        mk_node("nd:cls:customer", customer_id, 60.0, 60.0, 250.0, 152.0),
        mk_node("nd:cls:order", order_id, 380.0, 56.0, 270.0, 174.0),
        mk_node("nd:cls:status", order_status_id, 730.0, 60.0, 200.0, 156.0),
        mk_node("nd:cls:ipayment", ipayment_id, 380.0, 300.0, 270.0, 118.0),
        mk_node("nd:cls:ctrl", checkout_ctrl_id, 50.0, 330.0, 260.0, 134.0),
        mk_node("nd:cls:ordersvc", order_service_id, 370.0, 480.0, 290.0, 184.0),
        mk_node("nd:cls:billing", billing_engine_id, 740.0, 485.0, 280.0, 150.0),
        mk_node("nd:cls:inv", inventory_repo_id, 375.0, 725.0, 280.0, 132.0),
        mk_node("nd:cls:logger", logger_id, 60.0, 520.0, 230.0, 118.0),
    ];

    let mut class_edges = Vec::new();
    let r1 = insert_rel(
        &mut relations,
        "rel:cust_order",
        RelationKind::Aggregation,
        customer_id,
        order_id,
        None,
        None,
        Some("1"),
        Some("0..*"),
    );
    let r2 = insert_rel(
        &mut relations,
        "rel:order_status",
        RelationKind::Dependency,
        order_id,
        order_status_id,
        Some("status"),
        None,
        None,
        None,
    );
    let r3 = insert_rel(
        &mut relations,
        "rel:order_ipay",
        RelationKind::Realization,
        order_id,
        ipayment_id,
        None,
        None,
        None,
        None,
    );
    let r4 = insert_rel(
        &mut relations,
        "rel:ctrl_os",
        RelationKind::Dependency,
        checkout_ctrl_id,
        order_service_id,
        Some("<<calls>>"),
        Some("calls"),
        None,
        None,
    );
    let r5 = insert_rel(
        &mut relations,
        "rel:os_ipay",
        RelationKind::Dependency,
        order_service_id,
        ipayment_id,
        Some("<<uses>>"),
        Some("uses"),
        None,
        None,
    );
    let r6 = insert_rel(
        &mut relations,
        "rel:os_inv",
        RelationKind::Dependency,
        order_service_id,
        inventory_repo_id,
        Some("<<updates>>"),
        Some("updates"),
        None,
        None,
    );
    let r7 = insert_rel(
        &mut relations,
        "rel:os_log",
        RelationKind::Dependency,
        order_service_id,
        logger_id,
        Some("<<logs>>"),
        Some("logs"),
        None,
        None,
    );
    // Intentional mutual cycle for X-Ray + ExtractInterface demo
    let r8 = insert_rel(
        &mut relations,
        "rel:os_bill",
        RelationKind::Dependency,
        order_service_id,
        billing_engine_id,
        Some("<<bills>>"),
        Some("bills"),
        None,
        None,
    );
    let r9 = insert_rel(
        &mut relations,
        "rel:bill_os",
        RelationKind::Dependency,
        billing_engine_id,
        order_service_id,
        Some("<<syncs>>"),
        Some("syncs"),
        None,
        None,
    );

    for (key, rid) in [
        ("ed:1", r1),
        ("ed:2", r2),
        ("ed:3", r3),
        ("ed:4", r4),
        ("ed:5", r5),
        ("ed:6", r6),
        ("ed:7", r7),
        ("ed:8", r8),
        ("ed:9", r9),
    ] {
        class_edges.push(mk_edge(key, rid));
    }

    let mut walkthrough = vec![
        WalkthroughStep {
            step: 1,
            title: "Customer & Order Aggregate".to_string(),
            description: "Customer places an Order aggregate holding monetary totals and OrderStatus lifecycle state.".to_string(),
            focus_element_ids: vec![customer_id, order_id, order_status_id],
        },
        WalkthroughStep {
            step: 2,
            title: "Payment Contract & Authorization".to_string(),
            description: "OrderService authorizes card tokens via IPayment abstraction before committing fulfillment.".to_string(),
            focus_element_ids: vec![checkout_ctrl_id, order_service_id, ipayment_id],
        },
        WalkthroughStep {
            step: 3,
            title: "Inventory & Billing Cycle Warning".to_string(),
            description: "OrderService reserves stock in InventoryRepo; notice the live cyclic dependency with BillingEngine.".to_string(),
            focus_element_ids: vec![order_service_id, inventory_repo_id, billing_engine_id],
        },
    ];

    if baseline {
        let legacy_tax_id = insert_el(
            &mut elements,
            "el:LegacyTaxCalc",
            domain_pkg_id,
            "LegacyTaxCalc",
            Some("deprecated".to_string()),
            ElementKind::Class {
                is_active: false,
                attributes: Vec::new(),
                operations: vec![parse_op("op:tax:calc", "- calculateTax(): Decimal")],
            },
            ts,
        );
        class_nodes.push(mk_node(
            "nd:cls:legacy_tax",
            legacy_tax_id,
            730.0,
            265.0,
            235.0,
            110.0,
        ));
        let r_tax = insert_rel(
            &mut relations,
            "rel:order_legacy_tax",
            RelationKind::Dependency,
            order_id,
            legacy_tax_id,
            Some("tax"),
            None,
            None,
            None,
        );
        class_edges.push(mk_edge("ed:legacy_tax", r_tax));
    } else {
        let refund_svc_id = insert_el(
            &mut elements,
            "el:RefundService",
            domain_pkg_id,
            "RefundService",
            Some("service".to_string()),
            ElementKind::Class {
                is_active: false,
                attributes: vec![
                    parse_attr("attr:ref:id", "+ refundId: UUID"),
                    parse_attr("attr:ref:ord", "+ orderId: UUID"),
                ],
                operations: vec![
                    parse_op("op:ref:proc", "+ processRefund(orderId: UUID): Receipt"),
                    parse_op("op:ref:cred", "+ issueCredit(amount: Decimal): void"),
                ],
            },
            ts,
        );
        let refund_status_id = insert_el(
            &mut elements,
            "el:RefundStatus",
            domain_pkg_id,
            "RefundStatus",
            Some("enum".to_string()),
            ElementKind::Enum {
                literals: vec![
                    "PENDING".to_string(),
                    "APPROVED".to_string(),
                    "FAILED".to_string(),
                ],
            },
            ts,
        );
        class_nodes.push(mk_node(
            "nd:cls:refund_svc",
            refund_svc_id,
            720.0,
            265.0,
            285.0,
            152.0,
        ));
        class_nodes.push(mk_node(
            "nd:cls:refund_status",
            refund_status_id,
            1060.0,
            265.0,
            195.0,
            138.0,
        ));
        let r_ref1 = insert_rel(
            &mut relations,
            "rel:order_refund",
            RelationKind::DirectedAssociation,
            order_id,
            refund_svc_id,
            Some("refunds"),
            None,
            None,
            None,
        );
        let r_ref2 = insert_rel(
            &mut relations,
            "rel:refund_status",
            RelationKind::Dependency,
            refund_svc_id,
            refund_status_id,
            None,
            None,
            None,
            None,
        );
        class_edges.push(mk_edge("ed:ref1", r_ref1));
        class_edges.push(mk_edge("ed:ref2", r_ref2));

        walkthrough.push(WalkthroughStep {
            step: 4,
            title: "Instant Refund Service".to_string(),
            description: "RefundService handles immediate reversals and tracks RefundStatus independently of LegacyTaxCalc.".to_string(),
            focus_element_ids: vec![order_id, refund_svc_id, refund_status_id],
        });
    }

    let order_system_id = det_id("diag:ORDER_SYSTEM");
    let order_system_diag = Diagram {
        id: order_system_id,
        name: "ORDER_SYSTEM".to_string(),
        kind: DiagramKind::Class,
        viewpoint: None,
        file_slug: "order_system".to_string(),
        nodes: class_nodes,
        edges: class_edges,
        camera: CameraState {
            pan_x: 24.0,
            pan_y: 20.0,
            zoom: 0.92,
        },
        walkthrough,
    };

    // =========================================================================
    // 2. BPMN 2.0 PROCESS DIAGRAM (FULFILLMENT_BPMN)
    // =========================================================================
    let pool_id = insert_el(
        &mut elements,
        "el:bpmn:pool",
        processes_pkg_id,
        "Order Fulfillment",
        None,
        ElementKind::Pool,
        ts,
    );
    let lane_cust_id = insert_el(
        &mut elements,
        "el:bpmn:lane:cust",
        processes_pkg_id,
        "CUSTOMER",
        None,
        ElementKind::Swimlane,
        ts,
    );
    let lane_engine_id = insert_el(
        &mut elements,
        "el:bpmn:lane:engine",
        processes_pkg_id,
        "ORDER ENGINE",
        None,
        ElementKind::Swimlane,
        ts,
    );
    let lane_wh_id = insert_el(
        &mut elements,
        "el:bpmn:lane:wh",
        processes_pkg_id,
        "WAREHOUSE",
        None,
        ElementKind::Swimlane,
        ts,
    );

    let ev_start_id = insert_el(
        &mut elements,
        "el:bpmn:start",
        processes_pkg_id,
        "Order Placed",
        None,
        ElementKind::BpmnEvent {
            event_kind: BpmnEventKind::Start,
            trigger: BpmnEventTrigger::None,
            attached_to_id: None,
            cancel_activity: true,
        },
        ts,
    );
    let task_submit_id = insert_el(
        &mut elements,
        "el:bpmn:submit",
        processes_pkg_id,
        "Submit Order",
        None,
        ElementKind::BpmnTask {
            task_kind: BpmnTaskKind::User,
            implementation: Some("CheckoutUI".to_string()),
        },
        ts,
    );
    let gw_par_split_id = insert_el(
        &mut elements,
        "el:bpmn:par_split",
        processes_pkg_id,
        "Fork Fulfillment",
        None,
        ElementKind::BpmnGateway {
            gateway_kind: BpmnGatewayKind::Parallel,
        },
        ts,
    );
    let task_reserve_id = insert_el(
        &mut elements,
        "el:bpmn:reserve",
        processes_pkg_id,
        "Reserve Stock",
        None,
        ElementKind::BpmnTask {
            task_kind: BpmnTaskKind::Service,
            implementation: Some("InventoryAPI".to_string()),
        },
        ts,
    );
    let gw_excl_id = insert_el(
        &mut elements,
        "el:bpmn:excl",
        processes_pkg_id,
        "Stock Check",
        None,
        ElementKind::BpmnGateway {
            gateway_kind: BpmnGatewayKind::Exclusive,
        },
        ts,
    );
    let task_backorder_id = insert_el(
        &mut elements,
        "el:bpmn:backorder",
        processes_pkg_id,
        "Notify Backorder",
        None,
        ElementKind::BpmnTask {
            task_kind: BpmnTaskKind::Send,
            implementation: Some("NotificationSvc".to_string()),
        },
        ts,
    );
    let ev_backorder_end_id = insert_el(
        &mut elements,
        "el:bpmn:backorder_end",
        processes_pkg_id,
        "Backordered",
        None,
        ElementKind::BpmnEvent {
            event_kind: BpmnEventKind::End,
            trigger: BpmnEventTrigger::None,
            attached_to_id: None,
            cancel_activity: true,
        },
        ts,
    );
    let task_charge_id = insert_el(
        &mut elements,
        "el:bpmn:charge",
        processes_pkg_id,
        "Charge Card",
        None,
        ElementKind::BpmnTask {
            task_kind: BpmnTaskKind::Service,
            implementation: Some("PaymentAPI".to_string()),
        },
        ts,
    );
    let ev_err_boundary_id = insert_el(
        &mut elements,
        "el:bpmn:err_boundary",
        processes_pkg_id,
        "ERR_PAYMENT_FAILED",
        None,
        ElementKind::BpmnEvent {
            event_kind: BpmnEventKind::Boundary,
            trigger: BpmnEventTrigger::Error,
            attached_to_id: Some(task_charge_id),
            cancel_activity: true,
        },
        ts,
    );
    let gw_par_join_id = insert_el(
        &mut elements,
        "el:bpmn:par_join",
        processes_pkg_id,
        "Join Fulfillment",
        None,
        ElementKind::BpmnGateway {
            gateway_kind: BpmnGatewayKind::Parallel,
        },
        ts,
    );
    let task_cancel_id = insert_el(
        &mut elements,
        "el:bpmn:cancel",
        processes_pkg_id,
        "Cancel & Refund",
        None,
        ElementKind::BpmnTask {
            task_kind: BpmnTaskKind::Send,
            implementation: Some("RefundService".to_string()),
        },
        ts,
    );
    let ev_cancelled_id = insert_el(
        &mut elements,
        "el:bpmn:cancelled",
        processes_pkg_id,
        "Cancelled",
        None,
        ElementKind::BpmnEvent {
            event_kind: BpmnEventKind::End,
            trigger: BpmnEventTrigger::Error,
            attached_to_id: None,
            cancel_activity: true,
        },
        ts,
    );
    let task_pack_id = insert_el(
        &mut elements,
        "el:bpmn:pack",
        processes_pkg_id,
        "Pack & Dispatch",
        None,
        ElementKind::BpmnTask {
            task_kind: BpmnTaskKind::Manual,
            implementation: Some("WarehouseWMS".to_string()),
        },
        ts,
    );
    let store_order_db_id = insert_el(
        &mut elements,
        "el:bpmn:order_db",
        processes_pkg_id,
        "Order DB",
        None,
        ElementKind::DataStore {
            capacity: Some("PostgreSQL".to_string()),
        },
        ts,
    );
    let ev_dispatch_msg_id = insert_el(
        &mut elements,
        "el:bpmn:dispatch_sent",
        processes_pkg_id,
        "Dispatch Sent",
        None,
        ElementKind::BpmnEvent {
            event_kind: BpmnEventKind::IntermediateThrow,
            trigger: BpmnEventTrigger::Message,
            attached_to_id: None,
            cancel_activity: true,
        },
        ts,
    );
    let ev_fulfilled_id = insert_el(
        &mut elements,
        "el:bpmn:fulfilled",
        processes_pkg_id,
        "Fulfilled",
        None,
        ElementKind::BpmnEvent {
            event_kind: BpmnEventKind::End,
            trigger: BpmnEventTrigger::None,
            attached_to_id: None,
            cancel_activity: true,
        },
        ts,
    );

    let nd_pool = mk_node("nd:bpmn:pool", pool_id, 60.0, 60.0, 1155.0, 590.0);
    let nd_lane_cust = mk_node("nd:bpmn:lc", lane_cust_id, 60.0, 60.0, 1155.0, 130.0);
    let nd_lane_eng = mk_node("nd:bpmn:le", lane_engine_id, 60.0, 190.0, 1155.0, 260.0);
    let nd_lane_wh = mk_node("nd:bpmn:lw", lane_wh_id, 60.0, 450.0, 1155.0, 200.0);

    let mut nd_start = mk_node("nd:bpmn:st", ev_start_id, 145.0, 105.0, 38.0, 38.0);
    nd_start.parent_node_id = Some(nd_lane_cust.id);
    let mut nd_submit = mk_node("nd:bpmn:sub", task_submit_id, 240.0, 88.0, 142.0, 70.0);
    nd_submit.parent_node_id = Some(nd_lane_cust.id);

    let mut nd_par_split = mk_node("nd:bpmn:ps", gw_par_split_id, 285.0, 294.0, 52.0, 52.0);
    nd_par_split.parent_node_id = Some(nd_lane_eng.id);
    let mut nd_reserve = mk_node("nd:bpmn:res", task_reserve_id, 405.0, 218.0, 148.0, 72.0);
    nd_reserve.parent_node_id = Some(nd_lane_eng.id);
    let mut nd_excl = mk_node("nd:bpmn:ex", gw_excl_id, 610.0, 228.0, 52.0, 52.0);
    nd_excl.parent_node_id = Some(nd_lane_eng.id);
    let mut nd_backorder = mk_node("nd:bpmn:bo", task_backorder_id, 690.0, 315.0, 148.0, 70.0);
    nd_backorder.parent_node_id = Some(nd_lane_eng.id);
    let mut nd_bo_end = mk_node("nd:bpmn:boe", ev_backorder_end_id, 880.0, 331.0, 38.0, 38.0);
    nd_bo_end.parent_node_id = Some(nd_lane_eng.id);
    let mut nd_charge = mk_node("nd:bpmn:chg", task_charge_id, 405.0, 345.0, 148.0, 74.0);
    nd_charge.parent_node_id = Some(nd_lane_eng.id);
    let mut nd_err = mk_node("nd:bpmn:err", ev_err_boundary_id, 502.0, 402.0, 34.0, 34.0);
    nd_err.parent_node_id = Some(nd_lane_eng.id);
    nd_err.z_index = 5;
    let mut nd_par_join = mk_node("nd:bpmn:pj", gw_par_join_id, 935.0, 356.0, 52.0, 52.0);
    nd_par_join.parent_node_id = Some(nd_lane_eng.id);

    let mut nd_cancel = mk_node("nd:bpmn:can", task_cancel_id, 570.0, 545.0, 148.0, 70.0);
    nd_cancel.parent_node_id = Some(nd_lane_wh.id);
    let mut nd_cancelled = mk_node("nd:bpmn:cnd", ev_cancelled_id, 775.0, 561.0, 38.0, 38.0);
    nd_cancelled.parent_node_id = Some(nd_lane_wh.id);
    let mut nd_pack = mk_node("nd:bpmn:pck", task_pack_id, 888.0, 545.0, 148.0, 70.0);
    nd_pack.parent_node_id = Some(nd_lane_wh.id);
    let mut nd_db = mk_node("nd:bpmn:db", store_order_db_id, 1048.0, 462.0, 78.0, 62.0);
    nd_db.parent_node_id = Some(nd_lane_wh.id);
    nd_db.z_index = 4;
    let mut nd_disp = mk_node("nd:bpmn:dsp", ev_dispatch_msg_id, 1068.0, 561.0, 38.0, 38.0);
    nd_disp.parent_node_id = Some(nd_lane_wh.id);
    let mut nd_ful = mk_node("nd:bpmn:ful", ev_fulfilled_id, 1140.0, 561.0, 38.0, 38.0);
    nd_ful.parent_node_id = Some(nd_lane_wh.id);

    let bpmn_rels = [
        ("rb:1", RelationKind::SequenceFlow, ev_start_id, task_submit_id, None),
        ("rb:2", RelationKind::MessageFlow, task_submit_id, gw_par_split_id, None),
        ("rb:3", RelationKind::SequenceFlow, gw_par_split_id, task_reserve_id, None),
        ("rb:4", RelationKind::SequenceFlow, gw_par_split_id, task_charge_id, None),
        ("rb:5", RelationKind::SequenceFlow, task_reserve_id, gw_excl_id, None),
        ("rb:6", RelationKind::SequenceFlow, gw_excl_id, gw_par_join_id, Some("In Stock")),
        ("rb:7", RelationKind::SequenceFlow, gw_excl_id, task_backorder_id, Some("Backorder")),
        ("rb:8", RelationKind::SequenceFlow, task_backorder_id, ev_backorder_end_id, None),
        ("rb:9", RelationKind::SequenceFlow, task_charge_id, gw_par_join_id, None),
        ("rb:10", RelationKind::SequenceFlow, ev_err_boundary_id, task_cancel_id, None),
        ("rb:11", RelationKind::SequenceFlow, task_cancel_id, ev_cancelled_id, None),
        ("rb:12", RelationKind::SequenceFlow, gw_par_join_id, task_pack_id, None),
        ("rb:13", RelationKind::SequenceFlow, task_pack_id, ev_dispatch_msg_id, None),
        ("rb:14", RelationKind::SequenceFlow, ev_dispatch_msg_id, ev_fulfilled_id, None),
        ("rb:15", RelationKind::DataAssociation, ev_dispatch_msg_id, store_order_db_id, None),
    ];

    let mut bpmn_edges = Vec::new();
    for (idx, (key, rkind, src, dst, lbl)) in bpmn_rels.iter().enumerate() {
        let rid = insert_rel(&mut relations, key, *rkind, *src, *dst, *lbl, None, None, None);
        let mut edge = mk_edge(&format!("edb:{idx}"), rid);
        if *key == "rb:15" {
            edge.source_port = PortSide::Top;
            edge.target_port = PortSide::Bottom;
        }
        bpmn_edges.push(edge);
    }

    let bpmn_diag_id = det_id("diag:FULFILLMENT_BPMN");
    let bpmn_diag = Diagram {
        id: bpmn_diag_id,
        name: "FULFILLMENT_BPMN".to_string(),
        kind: DiagramKind::Bpmn,
        viewpoint: None,
        file_slug: "fulfillment_bpmn".to_string(),
        nodes: vec![
            nd_pool,
            nd_lane_cust,
            nd_lane_eng,
            nd_lane_wh,
            nd_start,
            nd_submit,
            nd_par_split,
            nd_reserve,
            nd_excl,
            nd_backorder,
            nd_bo_end,
            nd_charge,
            nd_err,
            nd_par_join,
            nd_cancel,
            nd_cancelled,
            nd_pack,
            nd_db,
            nd_disp,
            nd_ful,
        ],
        edges: bpmn_edges,
        camera: CameraState {
            pan_x: 16.0,
            pan_y: 40.0,
            zoom: 0.9,
        },
        walkthrough: Vec::new(),
    };

    // =========================================================================
    // 3. ERIKSSON-PENKER BUSINESS PROCESS DIAGRAM (ERIKSSON_PENKER)
    // =========================================================================
    let ep_proc_id = insert_el(
        &mut elements,
        "el:ep:proc",
        business_pkg_id,
        "Fulfill Customer Order",
        Some("process".to_string()),
        ElementKind::EpProcess {
            owner: Some("Fulfillment Ops".to_string()),
        },
        ts,
    );
    let ep_in1_id = insert_el(
        &mut elements,
        "el:ep:in1",
        business_pkg_id,
        "Customer Order",
        Some("information".to_string()),
        ElementKind::EpResource {
            resource_kind: EpResourceKind::Information,
            is_rule: false,
        },
        ts,
    );
    let ep_in2_id = insert_el(
        &mut elements,
        "el:ep:in2",
        business_pkg_id,
        "Warehouse Stock",
        Some("physical".to_string()),
        ElementKind::EpResource {
            resource_kind: EpResourceKind::Physical,
            is_rule: false,
        },
        ts,
    );
    let ep_out1_id = insert_el(
        &mut elements,
        "el:ep:out1",
        business_pkg_id,
        "Dispatched Parcel",
        Some("physical".to_string()),
        ElementKind::EpResource {
            resource_kind: EpResourceKind::Physical,
            is_rule: false,
        },
        ts,
    );
    let ep_out2_id = insert_el(
        &mut elements,
        "el:ep:out2",
        business_pkg_id,
        "Tax Invoice",
        Some("information".to_string()),
        ElementKind::EpResource {
            resource_kind: EpResourceKind::Information,
            is_rule: false,
        },
        ts,
    );
    let ep_goal_id = insert_el(
        &mut elements,
        "el:ep:goal",
        business_pkg_id,
        "99% On-Time Delivery",
        Some("goal".to_string()),
        ElementKind::EpGoal {
            metric: Some(">= 99.0% SLA".to_string()),
        },
        ts,
    );
    let ep_rule_id = insert_el(
        &mut elements,
        "el:ep:rule",
        business_pkg_id,
        "SLA & Shipping Rules",
        Some("information".to_string()),
        ElementKind::EpResource {
            resource_kind: EpResourceKind::Information,
            is_rule: true,
        },
        ts,
    );
    let ep_sup1_id = insert_el(
        &mut elements,
        "el:ep:sup1",
        business_pkg_id,
        "Warehouse Team",
        Some("people".to_string()),
        ElementKind::EpResource {
            resource_kind: EpResourceKind::People,
            is_rule: false,
        },
        ts,
    );
    let ep_sup2_id = insert_el(
        &mut elements,
        "el:ep:sup2",
        business_pkg_id,
        "Payment & ERP Engine",
        Some("system".to_string()),
        ElementKind::EpResource {
            resource_kind: EpResourceKind::System,
            is_rule: false,
        },
        ts,
    );

    let ep_rels = [
        ("rep:1", RelationKind::EpInput, ep_in1_id, ep_proc_id, None),
        ("rep:2", RelationKind::EpInput, ep_in2_id, ep_proc_id, None),
        ("rep:3", RelationKind::EpOutput, ep_proc_id, ep_out1_id, None),
        ("rep:4", RelationKind::EpOutput, ep_proc_id, ep_out2_id, None),
        ("rep:5", RelationKind::EpAchieve, ep_goal_id, ep_proc_id, Some("<<achieve>>")),
        ("rep:6", RelationKind::EpControl, ep_rule_id, ep_proc_id, Some("<<control>>")),
        ("rep:7", RelationKind::EpSupply, ep_sup1_id, ep_proc_id, Some("<<supply>>")),
        ("rep:8", RelationKind::EpSupply, ep_sup2_id, ep_proc_id, Some("<<supply>>")),
    ];

    let mut ep_edges = Vec::new();
    for (idx, (key, rkind, src, dst, lbl)) in ep_rels.iter().enumerate() {
        let rid = insert_rel(&mut relations, key, *rkind, *src, *dst, *lbl, None, None, None);
        ep_edges.push(mk_edge(&format!("edep:{idx}"), rid));
    }

    let ep_diag_id = det_id("diag:ERIKSSON_PENKER");
    let ep_diag = Diagram {
        id: ep_diag_id,
        name: "ERIKSSON_PENKER".to_string(),
        kind: DiagramKind::ErikssonPenker,
        viewpoint: None,
        file_slug: "eriksson_penker".to_string(),
        nodes: vec![
            mk_node("nd:ep:goal", ep_goal_id, 355.0, 68.0, 224.0, 92.0),
            mk_node("nd:ep:rule", ep_rule_id, 640.0, 78.0, 218.0, 74.0),
            mk_node("nd:ep:in1", ep_in1_id, 90.0, 212.0, 210.0, 76.0),
            mk_node("nd:ep:in2", ep_in2_id, 90.0, 326.0, 210.0, 76.0),
            mk_node("nd:ep:proc", ep_proc_id, 415.0, 254.0, 320.0, 112.0),
            mk_node("nd:ep:out1", ep_out1_id, 845.0, 212.0, 210.0, 76.0),
            mk_node("nd:ep:out2", ep_out2_id, 845.0, 326.0, 210.0, 76.0),
            mk_node("nd:ep:sup1", ep_sup1_id, 350.0, 470.0, 212.0, 76.0),
            mk_node("nd:ep:sup2", ep_sup2_id, 610.0, 470.0, 224.0, 76.0),
        ],
        edges: ep_edges,
        camera: CameraState {
            pan_x: 30.0,
            pan_y: 35.0,
            zoom: 0.96,
        },
        walkthrough: Vec::new(),
    };

    // =========================================================================
    // 4. UML SEQUENCE DIAGRAM (CHECKOUT_SEQ)
    // =========================================================================
    let ll_cust_id = insert_el(
        &mut elements,
        "el:seq:cust",
        domain_pkg_id,
        "Customer",
        None,
        ElementKind::Lifeline {
            role: LifelineRole::Actor,
            represents_element_id: Some(customer_id),
        },
        ts,
    );
    let ll_api_id = insert_el(
        &mut elements,
        "el:seq:api",
        domain_pkg_id,
        "OrderAPI",
        None,
        ElementKind::Lifeline {
            role: LifelineRole::Service,
            represents_element_id: Some(order_service_id),
        },
        ts,
    );
    let ll_gw_id = insert_el(
        &mut elements,
        "el:seq:gw",
        domain_pkg_id,
        "PaymentGW",
        None,
        ElementKind::Lifeline {
            role: LifelineRole::Service,
            represents_element_id: Some(ipayment_id),
        },
        ts,
    );
    let frag_alt_id = insert_el(
        &mut elements,
        "el:seq:alt",
        domain_pkg_id,
        "ALT",
        None,
        ElementKind::CombinedFragment {
            operator: CombinedFragmentOp::Alt,
            operands: vec![
                FragmentOperand {
                    guard: "approved".to_string(),
                },
                FragmentOperand {
                    guard: "declined".to_string(),
                },
            ],
        },
        ts,
    );

    let seq_msgs = [
        ("rs:1", RelationKind::SyncMessage, ll_cust_id, ll_api_id, "submitOrder()", 1, None, None, 170.0),
        ("rs:2", RelationKind::SyncMessage, ll_api_id, ll_gw_id, "authorize(card)", 2, None, None, 226.0),
        ("rs:3", RelationKind::ReturnMessage, ll_gw_id, ll_api_id, "200 OK", 3, Some(frag_alt_id), Some(0), 304.0),
        ("rs:4", RelationKind::ReturnMessage, ll_api_id, ll_cust_id, "confirmation", 4, Some(frag_alt_id), Some(0), 360.0),
        ("rs:5", RelationKind::ReturnMessage, ll_gw_id, ll_api_id, "402 Error", 5, Some(frag_alt_id), Some(1), 444.0),
    ];

    let mut seq_edges = Vec::new();
    for (idx, (key, rkind, src, dst, lbl, ord, fid, op_idx, ypos)) in seq_msgs.iter().enumerate() {
        let mut rel = Relation::new(*rkind, *src, *dst);
        rel.id = det_id(key);
        rel.label = Some((*lbl).to_string());
        rel.order = *ord;
        rel.fragment_id = *fid;
        rel.operand_index = *op_idx;
        let rid = rel.id;
        relations.insert(rid, rel);
        let mut edge = mk_edge(&format!("eds:{idx}"), rid);
        edge.routing = EdgeRouting::Straight;
        edge.y_position = Some(*ypos);
        seq_edges.push(edge);
    }

    let seq_diag_id = det_id("diag:CHECKOUT_SEQ");
    let seq_diag = Diagram {
        id: seq_diag_id,
        name: "CHECKOUT_SEQ".to_string(),
        kind: DiagramKind::Sequence,
        viewpoint: None,
        file_slug: "checkout_seq".to_string(),
        nodes: vec![
            mk_node("nd:seq:cust", ll_cust_id, 120.0, 72.0, 166.0, 48.0),
            mk_node("nd:seq:api", ll_api_id, 390.0, 72.0, 166.0, 48.0),
            mk_node("nd:seq:gw", ll_gw_id, 660.0, 72.0, 166.0, 48.0),
            mk_node("nd:seq:alt", frag_alt_id, 95.0, 260.0, 755.0, 224.0),
        ],
        edges: seq_edges,
        camera: CameraState {
            pan_x: 40.0,
            pan_y: 28.0,
            zoom: 1.0,
        },
        walkthrough: Vec::new(),
    };

    // =========================================================================
    // 5. UML USE CASE DIAGRAM (USE_CASES)
    // =========================================================================
    let uc_boundary_id = insert_el(
        &mut elements,
        "el:uc:boundary",
        domain_pkg_id,
        "E-Commerce Platform",
        None,
        ElementKind::SystemBoundary,
        ts,
    );
    let uc_actor_cust_id = insert_el(
        &mut elements,
        "el:uc:actor:cust",
        domain_pkg_id,
        "Shopper",
        None,
        ElementKind::Actor,
        ts,
    );
    let uc_actor_staff_id = insert_el(
        &mut elements,
        "el:uc:actor:staff",
        domain_pkg_id,
        "Warehouse Staff",
        None,
        ElementKind::Actor,
        ts,
    );
    let uc_actor_pgw_id = insert_el(
        &mut elements,
        "el:uc:actor:pgw",
        domain_pkg_id,
        "Payment Gateway",
        None,
        ElementKind::Actor,
        ts,
    );

    let uc_place_id = insert_el(
        &mut elements,
        "el:uc:place",
        domain_pkg_id,
        "Place Order",
        None,
        ElementKind::UseCase {
            extension_points: vec!["discount applied".to_string()],
        },
        ts,
    );
    let uc_coupon_id = insert_el(
        &mut elements,
        "el:uc:coupon",
        domain_pkg_id,
        "Apply Coupon",
        None,
        ElementKind::UseCase {
            extension_points: Vec::new(),
        },
        ts,
    );
    let uc_pay_id = insert_el(
        &mut elements,
        "el:uc:pay",
        domain_pkg_id,
        "Process Payment",
        None,
        ElementKind::UseCase {
            extension_points: Vec::new(),
        },
        ts,
    );
    let uc_verify_id = insert_el(
        &mut elements,
        "el:uc:verify",
        domain_pkg_id,
        "Verify 3DS Card",
        None,
        ElementKind::UseCase {
            extension_points: Vec::new(),
        },
        ts,
    );
    let uc_track_id = insert_el(
        &mut elements,
        "el:uc:track",
        domain_pkg_id,
        "Track Shipment",
        None,
        ElementKind::UseCase {
            extension_points: Vec::new(),
        },
        ts,
    );
    let uc_inv_id = insert_el(
        &mut elements,
        "el:uc:inv",
        domain_pkg_id,
        "Manage Inventory",
        None,
        ElementKind::UseCase {
            extension_points: Vec::new(),
        },
        ts,
    );

    let uc_rels = [
        ("ruc:1", RelationKind::Association, uc_actor_cust_id, uc_place_id, None),
        ("ruc:2", RelationKind::Association, uc_actor_cust_id, uc_track_id, None),
        ("ruc:3", RelationKind::Include, uc_place_id, uc_pay_id, Some("<<include>>")),
        ("ruc:4", RelationKind::Extend, uc_coupon_id, uc_place_id, Some("<<extend>>")),
        ("ruc:5", RelationKind::Include, uc_pay_id, uc_verify_id, Some("<<include>>")),
        ("ruc:6", RelationKind::Association, uc_pay_id, uc_actor_pgw_id, None),
        ("ruc:7", RelationKind::Association, uc_actor_staff_id, uc_inv_id, None),
        ("ruc:8", RelationKind::Association, uc_actor_staff_id, uc_track_id, None),
    ];

    let mut uc_edges = Vec::new();
    for (idx, (key, rkind, src, dst, lbl)) in uc_rels.iter().enumerate() {
        let rid = insert_rel(&mut relations, key, *rkind, *src, *dst, *lbl, None, None, None);
        let mut edge = mk_edge(&format!("educ:{idx}"), rid);
        edge.routing = EdgeRouting::Straight;
        uc_edges.push(edge);
    }

    let uc_diag_id = det_id("diag:USE_CASES");
    let uc_diag = Diagram {
        id: uc_diag_id,
        name: "USE_CASES".to_string(),
        kind: DiagramKind::UseCase,
        viewpoint: None,
        file_slug: "use_cases".to_string(),
        nodes: vec![
            mk_node("nd:uc:bnd", uc_boundary_id, 270.0, 55.0, 520.0, 470.0),
            mk_node("nd:uc:cust", uc_actor_cust_id, 85.0, 125.0, 86.0, 112.0),
            mk_node("nd:uc:staff", uc_actor_staff_id, 85.0, 345.0, 94.0, 112.0),
            mk_node("nd:uc:pgw", uc_actor_pgw_id, 860.0, 230.0, 96.0, 112.0),
            mk_node("nd:uc:place", uc_place_id, 315.0, 105.0, 175.0, 62.0),
            mk_node("nd:uc:coupon", uc_coupon_id, 555.0, 105.0, 175.0, 62.0),
            mk_node("nd:uc:pay", uc_pay_id, 315.0, 235.0, 180.0, 62.0),
            mk_node("nd:uc:verify", uc_verify_id, 555.0, 235.0, 180.0, 62.0),
            mk_node("nd:uc:track", uc_track_id, 315.0, 365.0, 180.0, 62.0),
            mk_node("nd:uc:inv", uc_inv_id, 555.0, 365.0, 185.0, 62.0),
        ],
        edges: uc_edges,
        camera: CameraState {
            pan_x: 36.0,
            pan_y: 28.0,
            zoom: 0.96,
        },
        walkthrough: Vec::new(),
    };

    let mut diagrams = BTreeMap::new();
    diagrams.insert(order_system_id, order_system_diag);
    diagrams.insert(bpmn_diag_id, bpmn_diag);
    diagrams.insert(ep_diag_id, ep_diag);
    diagrams.insert(seq_diag_id, seq_diag);
    diagrams.insert(uc_diag_id, uc_diag);

    Project {
        id: det_id("project:ecommerce_order_platform"),
        name: "E-Commerce Order Platform".to_string(),
        version: "0.1.0".to_string(),
        description: "Multi-notation showcase architecture across UML Class, Use Case, Sequence, BPMN 2.0, and Eriksson-Penker.".to_string(),
        mode: crate::archimate::ProjectMode::Modeling,
        packages,
        elements,
        relations,
        diagrams,
        default_diagram_id: Some(order_system_id),
    }
}

fn parse_attr(key: &str, sig: &str) -> crate::model::Attribute {
    let mut a = parse_attribute(sig).expect("valid showcase attribute");
    a.id = det_id(key);
    a
}

fn parse_op(key: &str, sig: &str) -> crate::model::Operation {
    let mut o = parse_operation(sig).expect("valid showcase operation");
    o.id = det_id(key);
    o
}

fn insert_el(
    elements: &mut BTreeMap<Uuid, Element>,
    key: &str,
    package_id: Uuid,
    name: &str,
    stereotype: Option<String>,
    kind: ElementKind,
    ts: DateTime<Utc>,
) -> Uuid {
    let id = det_id(key);
    elements.insert(
        id,
        Element {
            id,
            package_id,
            name: name.to_string(),
            stereotype,
            documentation: String::new(),
            tags: BTreeMap::new(),
            kind,
            last_actor: ActorTag::Human,
            updated_at: ts,
        },
    );
    id
}

#[allow(clippy::too_many_arguments)]
fn insert_rel(
    relations: &mut BTreeMap<Uuid, Relation>,
    key: &str,
    kind: RelationKind,
    source_id: Uuid,
    target_id: Uuid,
    label: Option<&str>,
    stereotype: Option<&str>,
    source_mult: Option<&str>,
    target_mult: Option<&str>,
) -> Uuid {
    let id = det_id(key);
    relations.insert(
        id,
        Relation {
            id,
            kind,
            source_id,
            target_id,
            label: label.map(|s| s.to_string()),
            stereotype: stereotype.map(|s| s.to_string()),
            source_multiplicity: source_mult.map(|s| s.to_string()),
            target_multiplicity: target_mult.map(|s| s.to_string()),
            guard: None,
            order: 0,
            fragment_id: None,
            operand_index: None,
            access_type: None,
            influence_strength: None,
            is_directed: false,
            last_actor: ActorTag::Human,
        },
    );
    id
}

fn mk_node(key: &str, element_id: Uuid, x: f64, y: f64, width: f64, height: f64) -> DiagramNode {
    DiagramNode {
        id: det_id(key),
        element_id,
        x,
        y,
        width,
        height,
        pinned: false,
        parent_node_id: None,
        z_index: 0,
        walkthrough_step: None,
        collapsed: false,
        accent_override: None,
    }
}

fn mk_edge(key: &str, relation_id: Uuid) -> DiagramEdge {
    DiagramEdge {
        id: det_id(key),
        relation_id,
        routing: EdgeRouting::Orthogonal,
        source_port: PortSide::Auto,
        target_port: PortSide::Auto,
        waypoints: Vec::new(),
        label_offset: None,
        y_position: None,
    }
}
