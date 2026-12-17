use nodus_core::command::{ActorTag, Command, CommandBus};
use nodus_core::diagram::{auto_layout, DiagramKind};
use nodus_core::dsl::signature::{
    format_attribute, format_operation, parse_attribute, parse_operation,
};
use nodus_core::dsl::{apply_diagram_dsl, format_diagram_dsl};
use nodus_core::export::{export_plantuml, export_svg, SvgTheme};
use nodus_core::git::{git_log, git_status, git_visual_diff, DiffState};
use nodus_core::linter::{apply_quick_fix, run_linter};
use nodus_core::model::validation::validate_relation;
use nodus_core::model::{
    BpmnEventKind, BpmnEventTrigger, BpmnTaskKind, Element, ElementKind, EpResourceKind, Project,
    Relation, RelationKind, Visibility,
};
use nodus_core::storage::showcase::{create_showcase_project, init_showcase_workspace};
use nodus_core::storage::{list_workspace_files, load_project, save_project};

#[test]
fn signature_parser_handles_generics_defaults_and_visibility() {
    let attr = parse_attribute("- total: Decimal = 0").unwrap();
    assert_eq!(attr.visibility, Visibility::Private);
    assert_eq!(attr.name, "total");
    assert_eq!(attr.type_name, "Decimal");
    assert_eq!(attr.default_value.as_deref(), Some("0"));
    assert_eq!(format_attribute(&attr), "- total: Decimal = 0");

    let op = parse_operation("+ findById(id: UUID, filter: Map<String, Vec<Item>>): Option<User>")
        .unwrap();
    assert_eq!(op.visibility, Visibility::Public);
    assert_eq!(op.name, "findById");
    assert_eq!(op.params.len(), 2);
    assert_eq!(op.params[1].type_name, "Map<String, Vec<Item>>");
    assert_eq!(op.return_type.as_deref(), Some("Option<User>"));
    assert_eq!(
        format_operation(&op),
        "+ findById(id: UUID, filter: Map<String, Vec<Item>>): Option<User>"
    );

    let prot = parse_attribute("# retries: i32").unwrap();
    assert_eq!(prot.visibility, Visibility::Protected);
    let pkg = parse_operation("~ reset()").unwrap();
    assert_eq!(pkg.visibility, Visibility::Package);
    assert!(pkg.return_type.is_none());
}

#[test]
fn metamodel_validation_enforces_uml_bpmn_and_ep_rules() {
    let mut proj = Project::new("ValidationTest");
    let pkg = proj.default_package_id().unwrap();

    let c1 = Element::new(
        pkg,
        "Order",
        ElementKind::Class {
            is_active: false,
            attributes: vec![],
            operations: vec![],
        },
    );
    let c1_id = c1.id;
    proj.elements.insert(c1_id, c1);

    // Self-generalization rejected
    let bad_gen = Relation::new(RelationKind::Generalization, c1_id, c1_id);
    assert!(validate_relation(&proj, &bad_gen).is_err());

    // Realization onto non-Interface rejected
    let bad_real = Relation::new(RelationKind::Realization, c1_id, c1_id);
    assert!(validate_relation(&proj, &bad_real).is_err());

    // BPMN EndEvent cannot source SequenceFlow
    let end_ev = Element::new(
        pkg,
        "Done",
        ElementKind::BpmnEvent {
            event_kind: BpmnEventKind::End,
            trigger: BpmnEventTrigger::None,
            attached_to_id: None,
            cancel_activity: true,
        },
    );
    let task = Element::new(
        pkg,
        "Work",
        ElementKind::BpmnTask {
            task_kind: BpmnTaskKind::Service,
            implementation: None,
        },
    );
    let store = Element::new(pkg, "DB", ElementKind::DataStore { capacity: None });
    let (end_id, task_id, store_id) = (end_ev.id, task.id, store.id);
    proj.elements.insert(end_id, end_ev);
    proj.elements.insert(task_id, task);
    proj.elements.insert(store_id, store);

    assert!(validate_relation(
        &proj,
        &Relation::new(RelationKind::SequenceFlow, end_id, task_id)
    )
    .is_err());
    assert!(validate_relation(
        &proj,
        &Relation::new(RelationKind::DataAssociation, task_id, store_id)
    )
    .is_ok());
    assert!(validate_relation(
        &proj,
        &Relation::new(RelationKind::DataAssociation, task_id, task_id)
    )
    .is_err());

    // EP Input rule
    let ep_proc = Element::new(pkg, "Process", ElementKind::EpProcess { owner: None });
    let ep_res = Element::new(
        pkg,
        "OrderData",
        ElementKind::EpResource {
            resource_kind: EpResourceKind::Information,
            is_rule: false,
        },
    );
    let (proc_id, res_id) = (ep_proc.id, ep_res.id);
    proj.elements.insert(proc_id, ep_proc);
    proj.elements.insert(res_id, ep_res);
    assert!(validate_relation(&proj, &Relation::new(RelationKind::EpInput, res_id, proc_id)).is_ok());
    assert!(validate_relation(&proj, &Relation::new(RelationKind::EpInput, proc_id, res_id)).is_err());
}

#[test]
fn sequence_and_class_dsl_roundtrip_and_uuid_preservation() {
    let mut proj = create_showcase_project();
    let seq_diag_id = proj
        .find_diagram_by_name_or_slug("CHECKOUT_SEQ")
        .unwrap()
        .id;

    let dsl = format_diagram_dsl(&proj, seq_diag_id).unwrap();
    assert!(dsl.contains("sequence CHECKOUT_SEQ"));
    assert!(dsl.contains("actor Customer"));
    assert!(dsl.contains("alt [approved]"));
    assert!(dsl.contains("else [declined]"));

    let cust_ll_id = proj
        .diagrams
        .get(&seq_diag_id)
        .unwrap()
        .nodes
        .iter()
        .find(|n| proj.elements.get(&n.element_id).unwrap().name == "Customer")
        .unwrap()
        .element_id;

    let updated_dsl = format!("{dsl}\n");
    let modified_dsl = updated_dsl.replace("else [declined]", "else [timeout]");
    apply_diagram_dsl(&mut proj, seq_diag_id, &modified_dsl, ActorTag::Human).unwrap();

    // Verify existing Lifeline UUID survived
    let cust_ll_after = proj
        .diagrams
        .get(&seq_diag_id)
        .unwrap()
        .nodes
        .iter()
        .find(|n| proj.elements.get(&n.element_id).unwrap().name == "Customer")
        .unwrap()
        .element_id;
    assert_eq!(cust_ll_id, cust_ll_after);

    let regenerated = format_diagram_dsl(&proj, seq_diag_id).unwrap();
    assert!(regenerated.contains("else [timeout]"));

    // Syntax error reports line number
    let err = apply_diagram_dsl(
        &mut proj,
        seq_diag_id,
        "sequence Bad\nactor A\nthis is invalid",
        ActorTag::Human,
    )
    .unwrap_err();
    assert!(err.to_string().contains("line 3"));

    // Class DSL round-trip + pinned preservation
    let cls_diag_id = proj
        .find_diagram_by_name_or_slug("ORDER_SYSTEM")
        .unwrap()
        .id;
    {
        let d = proj.diagrams.get_mut(&cls_diag_id).unwrap();
        let ord_node = d
            .nodes
            .iter_mut()
            .find(|n| n.x > 300.0 && n.y < 100.0)
            .unwrap();
        ord_node.pinned = true;
        ord_node.x = 411.0;
    }
    let cls_dsl = format_diagram_dsl(&proj, cls_diag_id).unwrap();
    assert!(cls_dsl.contains("class Order"));
    apply_diagram_dsl(&mut proj, cls_diag_id, &cls_dsl, ActorTag::Human).unwrap();
    let order_el_id = proj.find_element_by_name("Order").unwrap().id;
    let pinned_node = proj
        .diagrams
        .get(&cls_diag_id)
        .unwrap()
        .node_for_element(order_el_id)
        .unwrap();
    assert_eq!(pinned_node.x, 411.0);
}

#[test]
fn command_bus_atomicity_and_selective_ai_undo() {
    let proj = create_showcase_project();
    let mut bus = CommandBus::new(proj);
    let cls_diag_id = bus
        .project()
        .find_diagram_by_name_or_slug("ORDER_SYSTEM")
        .unwrap()
        .id;

    let initial_count = bus.project().elements.len();

    // Failing second command must roll back the entire batch
    let bad_batch = bus.execute_batch(
        ActorTag::AiAgent,
        "Atomic fail test",
        vec![
            Command::CreateElement {
                id: None,
                package_id: None,
                name: "TempShouldRollback".into(),
                element_kind: ElementKind::Class {
                    is_active: false,
                    attributes: vec![],
                    operations: vec![],
                },
                stereotype: None,
                documentation: None,
            },
            Command::DeleteElement {
                element_id: uuid::Uuid::new_v4(),
            },
        ],
    );
    assert!(bad_batch.is_err());
    assert_eq!(bus.project().elements.len(), initial_count);

    // AI creates NotificationService, then Human adds an unrelated Note afterward
    let out = bus
        .execute_batch(
            ActorTag::AiAgent,
            "Add NotificationService",
            vec![Command::CreateElement {
                id: None,
                package_id: None,
                name: "NotificationService".into(),
                element_kind: ElementKind::Class {
                    is_active: false,
                    attributes: vec![],
                    operations: vec![],
                },
                stereotype: Some("service".into()),
                documentation: None,
            }],
        )
        .unwrap();
    let ai_el_id = out.created_ids[0];
    assert!(bus.ai_attributions().contains_key(&ai_el_id));

    let human_out = bus
        .execute(
            ActorTag::Human,
            Command::CreateElement {
                id: None,
                package_id: None,
                name: "HumanAuditNote".into(),
                element_kind: ElementKind::Note {
                    body: "Keep this note".into(),
                },
                stereotype: None,
                documentation: None,
            },
        )
        .unwrap();
    let human_note_id = human_out.created_ids[0];
    bus.execute(
        ActorTag::Human,
        Command::AddNodeToDiagram {
            diagram_id: cls_diag_id,
            element_id: human_note_id,
            x: 20.0,
            y: 20.0,
            width: None,
            height: None,
            parent_node_id: None,
        },
    )
    .unwrap();

    // Undo AI batch selectively: removes NotificationService while preserving HumanAuditNote!
    bus.undo_last_ai_batch().unwrap();
    assert!(bus.project().find_element_by_name("NotificationService").is_none());
    assert!(bus.project().find_element_by_name("HumanAuditNote").is_some());
    assert!(!bus.ai_attributions().contains_key(&ai_el_id));
}

#[test]
fn linter_detects_cycle_and_extract_interface_resolves_it() {
    let mut proj = create_showcase_project();
    let diags = run_linter(&proj);
    let cycle = diags
        .iter()
        .find(|d| d.code == "UML002" && d.message.contains("OrderService"))
        .expect("expected OrderService <-> BillingEngine cycle warning");
    let fix = cycle.quick_fix.clone().expect("expected ExtractInterface quick fix");
    apply_quick_fix(&mut proj, &fix, ActorTag::Human).unwrap();

    let after = run_linter(&proj);
    assert!(
        !after
            .iter()
            .any(|d| d.code == "UML002" && d.message.contains("OrderService")),
        "cycle should be resolved after Extract Interface"
    );
}

#[test]
fn showcase_contains_five_notations_and_no_node_overlaps_on_class_ep_usecase() {
    let mut proj = create_showcase_project();
    assert_eq!(proj.diagrams.len(), 5);

    for kind in [
        DiagramKind::Class,
        DiagramKind::UseCase,
        DiagramKind::Sequence,
        DiagramKind::Bpmn,
        DiagramKind::ErikssonPenker,
    ] {
        assert!(
            !proj.diagrams_by_kind(kind).is_empty(),
            "missing showcase diagram for {:?}",
            kind
        );
    }

    // Every showcase relation must satisfy validate_relation
    for rel in proj.relations.values() {
        validate_relation(&proj, rel).unwrap_or_else(|e| {
            panic!("showcase relation {} ({:?}) failed validation: {e}", rel.id, rel.kind)
        });
    }

    // Check pairwise non-overlap for Class, Eriksson-Penker, Use Case (non-container), and BPMN (non-container, non-boundary)
    for name in ["ORDER_SYSTEM", "ERIKSSON_PENKER", "USE_CASES", "FULFILLMENT_BPMN"] {
        let diag = proj.find_diagram_by_name_or_slug(name).unwrap();
        let filtered: Vec<_> = diag
            .nodes
            .iter()
            .filter(|n| {
                let kind = &proj.elements.get(&n.element_id).unwrap().kind;
                !matches!(
                    kind,
                    ElementKind::Pool
                        | ElementKind::Swimlane
                        | ElementKind::SystemBoundary
                        | ElementKind::PackageNode
                        | ElementKind::CombinedFragment { .. }
                ) && !matches!(
                    kind,
                    ElementKind::BpmnEvent {
                        event_kind: BpmnEventKind::Boundary,
                        ..
                    }
                )
            })
            .collect();
        for i in 0..filtered.len() {
            for j in (i + 1)..filtered.len() {
                let a = filtered[i];
                let b = filtered[j];
                let overlap_x = a.x < b.x + b.width && a.x + a.width > b.x;
                let overlap_y = a.y < b.y + b.height && a.y + a.height > b.y;
                assert!(
                    !(overlap_x && overlap_y),
                    "nodes overlapped in {name}: {:?} vs {:?}",
                    proj.elements.get(&a.element_id).unwrap().name,
                    proj.elements.get(&b.element_id).unwrap().name,
                );
            }
        }
    }

    // Auto-layout runs cleanly on all 5 diagrams
    let ids: Vec<_> = proj.diagrams.keys().copied().collect();
    for did in ids {
        auto_layout(&mut proj, did, true).unwrap();
    }
}

#[test]
fn storage_roundtrip_git_history_visual_diff_and_exports() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path();

    let proj = init_showcase_workspace(dir).unwrap();
    let files = list_workspace_files(dir).unwrap();
    assert!(files.contains(&"nodus.toml".to_string()));
    assert!(files.contains(&"scripts/nodus_sdk.py".to_string()));
    assert!(files.contains(&"scripts/demo_add_notification.py".to_string()));

    let reloaded = load_project(dir).unwrap();
    assert_eq!(proj.name, reloaded.name);
    assert_eq!(proj.elements.len(), reloaded.elements.len());
    assert_eq!(proj.diagrams.len(), reloaded.diagrams.len());

    // Re-saving unchanged project succeeds deterministically
    save_project(&reloaded, dir).unwrap();

    let status = git_status(dir).unwrap();
    assert!(status.initialized);
    assert_eq!(status.dirty_count, 0);

    let log = git_log(dir, 10).unwrap();
    assert!(log.len() >= 2);

    let cls_diag_id = proj
        .find_diagram_by_name_or_slug("ORDER_SYSTEM")
        .unwrap()
        .id;
    let diff = git_visual_diff(dir, "HEAD~1", "HEAD", cls_diag_id).unwrap();
    assert_eq!(diff.added_count, 2); // RefundService + RefundStatus
    assert_eq!(diff.modified_count, 1); // Order
    assert_eq!(diff.removed_count, 1); // LegacyTaxCalc

    let order_diff = diff
        .node_diffs
        .iter()
        .find(|n| n.name == "Order")
        .unwrap();
    assert_eq!(order_diff.state, DiffState::Modified);
    assert!(order_diff
        .member_diffs
        .iter()
        .any(|m| m.state == DiffState::Added && m.text.contains("refundOrder")));
    assert!(order_diff
        .member_diffs
        .iter()
        .any(|m| m.state == DiffState::Removed && m.text.contains("applyLegacyTax")));

    // Export all 5 diagrams in DarkStudio, PrintLight, and PlantUML
    for diag in proj.diagrams.values() {
        let dark = export_svg(&proj, diag.id, SvgTheme::DarkStudio).unwrap();
        let light = export_svg(&proj, diag.id, SvgTheme::PrintLight).unwrap();
        let puml = export_plantuml(&proj, diag.id).unwrap();
        assert!(dark.contains("<svg") && dark.contains("#0B0D12"));
        assert!(light.contains("<svg") && light.contains("#FFFFFF"));
        assert!(puml.starts_with("@startuml") && puml.trim_end().ends_with("@enduml"));
    }
}

#[test]
fn package_create_rename_and_delete_reassigns_elements() {
    let mut bus = CommandBus::new(Project::new("PkgTest"));
    let default_pkg = bus.project().default_package_id().unwrap();

    // Deleting the only package must fail
    assert!(bus
        .execute(
            ActorTag::Human,
            Command::DeletePackage {
                package_id: default_pkg,
            },
        )
        .is_err());

    let out = bus
        .execute(
            ActorTag::Human,
            Command::CreatePackage {
                name: "Services".to_string(),
                parent_id: None,
            },
        )
        .unwrap();
    let svc_pkg = out.created_ids[0];

    bus.execute(
        ActorTag::Human,
        Command::RenamePackage {
            package_id: svc_pkg,
            name: "Application Services".to_string(),
        },
    )
    .unwrap();
    assert_eq!(
        bus.project().packages.get(&svc_pkg).unwrap().name,
        "Application Services"
    );
    assert_eq!(
        bus.project().packages.get(&svc_pkg).unwrap().file_slug,
        "application_services"
    );

    let el_out = bus
        .execute(
            ActorTag::Human,
            Command::CreateElement {
                id: None,
                package_id: Some(svc_pkg),
                name: "OrderAppService".to_string(),
                element_kind: ElementKind::Class {
                    is_active: false,
                    attributes: vec![],
                    operations: vec![],
                },
                stereotype: None,
                documentation: None,
            },
        )
        .unwrap();
    let el_id = el_out.created_ids[0];

    bus.execute(
        ActorTag::Human,
        Command::DeletePackage {
            package_id: svc_pkg,
        },
    )
    .unwrap();
    assert!(!bus.project().packages.contains_key(&svc_pkg));
    assert_eq!(
        bus.project().elements.get(&el_id).unwrap().package_id,
        default_pkg
    );
}

#[test]
fn project_metadata_update_and_undo() {
    let mut proj = Project::new("Initial Studio");
    assert_eq!(proj.version, "0.1.0");
    let diag = nodus_core::diagram::Diagram::new(
        "Core Class",
        nodus_core::diagram::DiagramKind::Class,
        "core_class",
    );
    let diag_id = diag.id;
    proj.diagrams.insert(diag_id, diag);

    let mut bus = CommandBus::new(proj);
    let orig_name = bus.project().name.clone();
    let orig_version = bus.project().version.clone();

    // Reject empty project name
    let err = bus.execute(
        ActorTag::Human,
        Command::UpdateProjectMetadata {
            name: Some("   ".into()),
            description: None,
            version: None,
            default_diagram_id: None,
            clear_default_diagram: false,
        },
    );
    assert!(err.is_err());

    // Update name, description, version and set default diagram
    bus.execute(
        ActorTag::Human,
        Command::UpdateProjectMetadata {
            name: Some("  Nodus Beta Workspace  ".into()),
            description: Some("Unified domain and process architecture".into()),
            version: Some("0.1.0-beta.1".into()),
            default_diagram_id: Some(diag_id),
            clear_default_diagram: false,
        },
    )
    .unwrap();

    assert_eq!(bus.project().name, "Nodus Beta Workspace");
    assert_eq!(
        bus.project().description,
        "Unified domain and process architecture"
    );
    assert_eq!(bus.project().version, "0.1.0-beta.1");
    assert_eq!(bus.project().default_diagram_id, Some(diag_id));

    // Clear default diagram
    bus.execute(
        ActorTag::Human,
        Command::UpdateProjectMetadata {
            name: None,
            description: None,
            version: None,
            default_diagram_id: None,
            clear_default_diagram: true,
        },
    )
    .unwrap();
    assert_eq!(bus.project().default_diagram_id, None);

    // Undo restores default_diagram_id, second undo restores original metadata
    bus.undo().unwrap();
    assert_eq!(bus.project().default_diagram_id, Some(diag_id));
    bus.undo().unwrap();
    assert_eq!(bus.project().name, orig_name);
    assert_eq!(bus.project().version, orig_version);
    assert_eq!(bus.project().default_diagram_id, None);
}

#[test]
fn uml_activity_state_component_diagrams_and_node_style_undo() {
    let proj = Project::new("Modelio Expansion");
    let pkg_id = proj.default_package_id().unwrap();
    let mut bus = CommandBus::new(proj);

    for (name, kind) in [
        ("Checkout Flow", nodus_core::diagram::DiagramKind::Activity),
        ("Order Lifecycle", nodus_core::diagram::DiagramKind::StateMachine),
        ("Platform Components", nodus_core::diagram::DiagramKind::Component),
    ] {
        let d_out = bus
            .execute(
                ActorTag::Human,
                Command::CreateDiagram {
                    id: None,
                    name: name.into(),
                    diagram_kind: kind,
                },
            )
            .unwrap();
        let did = d_out.created_ids[0];
        let el_kind = match kind {
            nodus_core::diagram::DiagramKind::Activity => ElementKind::ActivityAction,
            nodus_core::diagram::DiagramKind::StateMachine => ElementKind::StateNode {
                entry_action: Some("lockOrder()".into()),
                do_activity: None,
                exit_action: None,
            },
            _ => ElementKind::Component,
        };
        let e_out = bus
            .execute(
                ActorTag::Human,
                Command::CreateElement {
                    id: None,
                    package_id: Some(pkg_id),
                    name: format!("{name} Node"),
                    element_kind: el_kind,
                    stereotype: None,
                    documentation: None,
                },
            )
            .unwrap();
        let eid = e_out.created_ids[0];
        let n_out = bus
            .execute(
                ActorTag::Human,
                Command::AddNodeToDiagram {
                    diagram_id: did,
                    element_id: eid,
                    x: 120.0,
                    y: 90.0,
                    width: None,
                    height: None,
                    parent_node_id: None,
                },
            )
            .unwrap();
        let nid = n_out.created_ids[0];

        bus.execute(
            ActorTag::Human,
            Command::SetNodeStyle {
                diagram_id: did,
                node_id: nid,
                accent_override: Some("#38BDF8".into()),
            },
        )
        .unwrap();
        assert_eq!(
            bus.project().diagrams.get(&did).unwrap().nodes[0]
                .accent_override
                .as_deref(),
            Some("#38BDF8")
        );

        let svg = nodus_core::export::export_svg(
            bus.project(),
            did,
            nodus_core::export::SvgTheme::DarkStudio,
        )
        .unwrap();
        assert!(svg.contains("<svg") && svg.contains("</svg>"));

        let puml = nodus_core::export::export_plantuml(bus.project(), did).unwrap();
        assert!(puml.contains("@startuml"));

        bus.undo().unwrap();
        assert_eq!(
            bus.project().diagrams.get(&did).unwrap().nodes[0].accent_override,
            None
        );
    }
}
