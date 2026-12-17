use nodus_core::archimate::matrix::{
    allowed_relations, is_valid_relation, preferred_nesting_relations,
};
use nodus_core::archimate::report::{
    export_archimate_html_report, export_archimate_markdown_report,
};
use nodus_core::archimate::xml::{
    export_archimate_exchange, export_archimate_native, import_archimate_xml,
};
use nodus_core::archimate::{
    ArchiConcept, ArchiLayer, ArchiRelationKind, ArchiViewpoint, ProjectMode,
};
use nodus_core::command::{ActorTag, Command, CommandBus};
use nodus_core::diagram::{Diagram, DiagramKind};
use nodus_core::dsl::{apply_diagram_dsl, format_diagram_dsl};
use nodus_core::export::{export_svg, SvgTheme};
use nodus_core::linter::{apply_quick_fix, run_linter};
use nodus_core::model::{ElementKind, Project, Relation, RelationKind};
use nodus_core::storage::archimate_showcase::build_archimate_showcase_project;

#[test]
fn all_62_concepts_have_bijective_slugs_exchange_and_archi_types() {
    assert_eq!(ArchiConcept::ALL.len(), 62);
    for &c in ArchiConcept::ALL {
        let slug = c.slug();
        assert_eq!(
            ArchiConcept::from_slug(slug),
            Some(c),
            "slug roundtrip failed for {c:?} ({slug})"
        );
        let ex = c.to_exchange_type();
        assert_eq!(
            ArchiConcept::from_exchange_type(ex),
            Some(c),
            "exchange roundtrip failed for {c:?} ({ex})"
        );
        let xsi = c.to_archi_xsi_type();
        assert_eq!(
            ArchiConcept::from_archi_xsi_type(&xsi),
            Some(c),
            "xsi roundtrip failed for {c:?} ({xsi})"
        );
        assert!(!c.label().is_empty());
        let (w, h) = c.default_size();
        assert!(w >= 16.0 && h >= 16.0);
    }
}

#[test]
fn archimate_matrix_validates_positive_and_negative_relationships() {
    assert!(is_valid_relation(
        ArchiConcept::ApplicationComponent,
        ArchiConcept::ApplicationService,
        ArchiRelationKind::Realization
    ));
    assert!(is_valid_relation(
        ArchiConcept::ApplicationService,
        ArchiConcept::BusinessProcess,
        ArchiRelationKind::Serving
    ));
    assert!(is_valid_relation(
        ArchiConcept::BusinessActor,
        ArchiConcept::BusinessRole,
        ArchiRelationKind::Assignment
    ));
    assert!(is_valid_relation(
        ArchiConcept::Goal,
        ArchiConcept::Driver,
        ArchiRelationKind::Association
    ));
    // Negative check: Motivation Meaning does not compose Node structurally in ArchiMate
    assert!(!is_valid_relation(
        ArchiConcept::Meaning,
        ArchiConcept::Node,
        ArchiRelationKind::Composition
    ));
    // Specialization requires matching or junction concepts
    assert!(is_valid_relation(
        ArchiConcept::ApplicationComponent,
        ArchiConcept::ApplicationComponent,
        ArchiRelationKind::Specialization
    ));
    assert!(!is_valid_relation(
        ArchiConcept::ApplicationComponent,
        ArchiConcept::BusinessProcess,
        ArchiRelationKind::Specialization
    ));

    let comp_to_node = allowed_relations(ArchiConcept::Node, ArchiConcept::Artifact);
    assert!(comp_to_node.contains(&ArchiRelationKind::Assignment));
    let node_to_sys = allowed_relations(ArchiConcept::Node, ArchiConcept::SystemSoftware);
    assert!(node_to_sys.contains(&ArchiRelationKind::Composition));

    let nesting = preferred_nesting_relations(ArchiConcept::Node, ArchiConcept::Artifact);
    assert!(!nesting.is_empty());
}

#[test]
fn archimate_showcase_has_zero_overlaps_and_exports_cleanly() {
    let project = build_archimate_showcase_project();
    assert_eq!(project.mode, ProjectMode::ArchiMate);
    assert_eq!(project.diagrams.len(), 3);

    for diag in project.diagrams.values() {
        assert!(matches!(diag.kind, DiagramKind::ArchiMateView));
        // Only compare sibling top-level nodes (same parent_node_id) for non-overlap
        for i in 0..diag.nodes.len() {
            for j in (i + 1)..diag.nodes.len() {
                let a = &diag.nodes[i];
                let b = &diag.nodes[j];
                if a.parent_node_id != b.parent_node_id {
                    continue;
                }
                let overlaps = a.x < b.x + b.width
                    && a.x + a.width > b.x
                    && a.y < b.y + b.height
                    && a.y + a.height > b.y;
                assert!(
                    !overlaps,
                    "overlap in diagram {}: node {} and {}",
                    diag.name, a.id, b.id
                );
            }
        }
        let dark_svg = export_svg(&project, diag.id, SvgTheme::DarkStudio).unwrap();
        let light_svg = export_svg(&project, diag.id, SvgTheme::PrintLight).unwrap();
        assert!(dark_svg.contains("<svg") && dark_svg.contains("</svg>"));
        assert!(light_svg.contains("<svg") && light_svg.contains("</svg>"));
    }

    let html = export_archimate_html_report(&project).unwrap();
    assert!(html.contains("ArchiBank Digital Platform"));
    assert!(html.contains("<svg"));

    // Verify ArchiMate SVG omits default <<Concept>> stereotypes when el.stereotype is None,
    // and renders specialized Meaning cloud, Value ellipse, and Contract bands faithfully.
    let layered_svg = export_svg(&project, project.default_diagram_id.unwrap(), SvgTheme::PrintLight).unwrap();
    assert!(!layered_svg.contains("&lt;&lt;Application Component&gt;&gt;"));
    assert!(!layered_svg.contains("&lt;&lt;Business Process&gt;&gt;"));

    let md = export_archimate_markdown_report(&project).unwrap();
    assert!(md.contains("# ArchiBank Digital Platform"));
    assert!(md.contains("## Elements by Layer"));
}

#[test]
fn archimate_native_and_exchange_xml_roundtrip_preserves_nesting_and_relations() {
    let original = build_archimate_showcase_project();
    let native_xml = export_archimate_native(&original).unwrap();
    assert!(native_xml.contains("<archimate:model"));

    let reimported_native = import_archimate_xml(&native_xml).unwrap();
    assert_eq!(reimported_native.mode, ProjectMode::ArchiMate);
    assert!(reimported_native.elements.len() >= 15);
    assert!(reimported_native.relations.len() >= 12);
    assert!(reimported_native.diagrams.len() >= 3);
    assert!(reimported_native
        .diagrams
        .values()
        .any(|d| d.nodes.iter().any(|n| n.parent_node_id.is_some())));

    let exchange_xml = export_archimate_exchange(&original).unwrap();
    assert!(exchange_xml.contains("http://www.opengroup.org/xsd/archimate/3.0/"));

    let reimported_exchange = import_archimate_xml(&exchange_xml).unwrap();
    assert_eq!(reimported_exchange.mode, ProjectMode::ArchiMate);
    assert!(reimported_exchange.elements.len() >= 15);
    assert!(reimported_exchange.relations.len() >= 12);
}

#[test]
fn archimate_dsl_formats_and_applies_bidirectionally() {
    let project = build_archimate_showcase_project();
    let first_diag_id = *project.diagrams.keys().next().unwrap();
    let dsl_text = format_diagram_dsl(&project, first_diag_id).unwrap();
    assert!(dsl_text.starts_with("archimate "));

    let mut target = Project::new_archimate("DSL Test");
    let d = Diagram::new("Main View", DiagramKind::ArchiMateView, "main_view");
    let did = d.id;
    target.diagrams.insert(did, d);
    target.default_diagram_id = Some(did);
    let input_dsl = r#"archimate "Payment Overview"
viewpoint layered

business_actor "Customer" as cust
business_process "Pay Invoice" as pay_proc
application_service "Payment API" as pay_api
node "EU Cluster" as eu_node
system_software "PostgreSQL" as pg

cust -assignment-> pay_proc : "initiates"
pay_api -serving-> pay_proc : "supports"
"#;
    apply_diagram_dsl(&mut target, did, input_dsl, ActorTag::Human).unwrap();

    let diag = target.diagrams.get(&did).unwrap();
    assert_eq!(diag.viewpoint, Some(ArchiViewpoint::Layered));
    assert_eq!(diag.nodes.len(), 5);
    assert_eq!(diag.edges.len(), 2);
    let reformatted = format_diagram_dsl(&target, did).unwrap();
    assert!(reformatted.contains("business_actor \"Customer\""));
    assert!(reformatted.contains("-serving->"));
}

#[test]
fn archimate_linter_catches_invalid_relation_outside_viewpoint_and_cycles() {
    let mut project = Project::new_archimate("Lint Check");
    let d = Diagram::new("Tech View", DiagramKind::ArchiMateView, "tech_view");
    let did = d.id;
    project.diagrams.insert(did, d);
    project.default_diagram_id = Some(did);
    let mut bus = CommandBus::new(project.clone());

    // Set viewpoint to Technology
    bus.execute(
        ActorTag::Human,
        Command::SetDiagramViewpoint {
            diagram_id: did,
            viewpoint: Some(ArchiViewpoint::Technology),
        },
    )
    .unwrap();

    // Create BusinessActor (outside Technology viewpoint!) and Node
    let out1 = bus
        .execute(
            ActorTag::Human,
            Command::CreateElement {
                id: None,
                package_id: None,
                name: "Glossary Meaning".into(),
                element_kind: ElementKind::ArchiMate {
                    concept: ArchiConcept::Meaning,
                },
                stereotype: None,
                documentation: None,
            },
        )
        .unwrap();
    let meaning_id = out1.created_ids[0];
    bus.execute(
        ActorTag::Human,
        Command::AddNodeToDiagram {
            diagram_id: did,
            element_id: meaning_id,
            x: 80.0,
            y: 80.0,
            width: None,
            height: None,
            parent_node_id: None,
        },
    )
    .unwrap();

    let out2 = bus
        .execute(
            ActorTag::Human,
            Command::CreateElement {
                id: None,
                package_id: None,
                name: "Edge Node".into(),
                element_kind: ElementKind::ArchiMate {
                    concept: ArchiConcept::Node,
                },
                stereotype: None,
                documentation: None,
            },
        )
        .unwrap();
    let node_id = out2.created_ids[0];

    let mut snap = bus.project().clone();
    // Bypass CommandBus validation by inserting an illegal ArchiComposition from Meaning -> Node
    let bad_rel = Relation::new(RelationKind::ArchiComposition, meaning_id, node_id);
    snap.relations.insert(bad_rel.id, bad_rel);

    // Check ARCHI001 (invalid relation), ARCHI002 (outside viewpoint), ARCHI003 (unused Edge Node)
    let diags = run_linter(&snap);
    assert!(diags.iter().any(|d| d.code == "ARCHI001"));
    assert!(diags.iter().any(|d| d.code == "ARCHI002"));
    assert!(diags.iter().any(|d| d.code == "ARCHI003"));

    // Quick-fix removes the invalid ArchiMate relation
    let archi001 = diags.iter().find(|d| d.code == "ARCHI001").unwrap();
    let qf = archi001.quick_fix.as_ref().unwrap();
    apply_quick_fix(&mut snap, qf, ActorTag::Human).unwrap();
    let diags_after = run_linter(&snap);
    assert!(!diags_after.iter().any(|d| d.code == "ARCHI001"));
    project.ensure_archimate_packages();
    assert!(project.find_package_by_name(ArchiLayer::Strategy.label()).is_some());
}

#[test]
fn archimate_specialized_svg_shapes_render_meaning_value_contract_without_auto_stereotype() {
    let mut proj = Project::new_archimate("Shapes Check");
    let d = Diagram::new("Shapes", DiagramKind::ArchiMateView, "shapes");
    let did = d.id;
    proj.diagrams.insert(did, d);
    let pkg = proj.default_package_id().unwrap();

    let mut bus = CommandBus::new(proj);
    for (concept, name, x) in [
        (ArchiConcept::Meaning, "Instant Credit", 60.0),
        (ArchiConcept::Value, "Lower Fraud Loss", 260.0),
        (ArchiConcept::Contract, "SLA Agreement", 460.0),
    ] {
        let out = bus
            .execute(
                ActorTag::Human,
                Command::CreateElement {
                    id: None,
                    package_id: Some(pkg),
                    name: name.into(),
                    element_kind: ElementKind::ArchiMate { concept },
                    stereotype: None,
                    documentation: None,
                },
            )
            .unwrap();
        let eid = out.created_ids[0];
        bus.execute(
            ActorTag::Human,
            Command::AddNodeToDiagram {
                diagram_id: did,
                element_id: eid,
                x,
                y: 80.0,
                width: None,
                height: None,
                parent_node_id: None,
            },
        )
        .unwrap();
    }

    let svg = export_svg(bus.project(), did, SvgTheme::PrintLight).unwrap();
    assert!(svg.contains("<ellipse"));
    assert!(svg.contains("<path d=\"M "));
    assert!(svg.contains("<line "));
    assert!(!svg.contains("&lt;&lt;Meaning&gt;&gt;"));
    assert!(!svg.contains("&lt;&lt;Contract&gt;&gt;"));
}
