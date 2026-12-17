use std::path::Path;

use uuid::Uuid;

use crate::archimate::{ArchiAccessType, ArchiConcept, ArchiLayer, ArchiRelationKind, ArchiViewpoint};
use crate::diagram::{Diagram, DiagramEdge, DiagramKind, DiagramNode};
use crate::model::{Element, ElementKind, Project, Relation, RelationKind, slugify};
use crate::storage::save_project;
use crate::Result;

fn pkg_for_layer(project: &Project, layer: ArchiLayer) -> Uuid {
    project
        .find_package_by_name(layer.folder_slug())
        .map(|p| p.id)
        .or_else(|| project.default_package_id())
        .unwrap_or_else(Uuid::new_v4)
}

fn add_el(project: &mut Project, concept: ArchiConcept, name: &str, doc: &str) -> Uuid {
    let pid = pkg_for_layer(project, concept.layer());
    let mut el = Element::new(pid, name, ElementKind::ArchiMate { concept });
    el.documentation = doc.to_string();
    let id = el.id;
    project.elements.insert(id, el);
    id
}

fn add_rel(project: &mut Project, kind: ArchiRelationKind, src: Uuid, dst: Uuid, label: Option<&str>) -> Uuid {
    let mut rel = Relation::new(kind.to_relation_kind(), src, dst);
    rel.label = label.map(|s| s.to_string());
    let id = rel.id;
    project.relations.insert(id, rel);
    id
}

fn place(diag: &mut Diagram, el_id: Uuid, x: f64, y: f64, w: f64, h: f64) -> Uuid {
    let mut n = DiagramNode::new(el_id, x, y, w, h);
    n.pinned = true;
    let id = n.id;
    diag.nodes.push(n);
    id
}

/// Builds the built-in **ArchiBank Digital Platform** ArchiMate 3.2 reference showcase project.
pub fn build_archimate_showcase_project() -> Project {
    let mut project = Project::new_archimate("ArchiBank Digital Platform");
    project.description = "Enterprise Architecture reference workspace across Strategy, Motivation, Business, Application, Technology, Physical, and Implementation layers (ArchiMate 3.2).".to_string();

    // Motivation & Strategy
    let st_cust = add_el(&mut project, ArchiConcept::Stakeholder, "Retail Customers", "Omnichannel banking clients.");
    let dr_dig = add_el(&mut project, ArchiConcept::Driver, "Instant Digital Banking", "Shift to mobile-first real-time onboarding.");
    let goal_onb = add_el(&mut project, ArchiConcept::Goal, "90% Straight-Through Onboarding", "Reduce onboarding time under 4 minutes.");
    let req_psd2 = add_el(&mut project, ArchiConcept::Requirement, "Zero-Trust API Security", "OAuth2 + mTLS enforcement.");
    let cap_onb = add_el(&mut project, ArchiConcept::Capability, "Digital Customer Onboarding", "Automated KYC, scoring, and account opening.");
    let vs_acct = add_el(&mut project, ArchiConcept::ValueStream, "Account Origination Stream", "End-to-end customer acquisition value stream.");

    // Business Layer
    let ba_client = add_el(&mut project, ArchiConcept::BusinessActor, "Bank Customer", "Applies for accounts and manages payments.");
    let br_under = add_el(&mut project, ArchiConcept::BusinessRole, "Credit Underwriter", "Reviews high-risk KYC exceptions.");
    let bs_open = add_el(&mut project, ArchiConcept::BusinessService, "Account Opening Service", "External banking service for account creation.");
    let bp_kyc = add_el(&mut project, ArchiConcept::BusinessProcess, "Verify Identity & KYC", "Automated identity verification and AML check.");
    let bp_iss = add_el(&mut project, ArchiConcept::BusinessProcess, "Provision Ledger Account", "Activates IBAN and card credentials.");
    let bo_cust = add_el(&mut project, ArchiConcept::BusinessObject, "Customer Dossier", "KYC identity documents and risk rating.");

    // Application Layer
    let as_onb = add_el(&mut project, ArchiConcept::ApplicationService, "KYC Verification API", "REST microservice interface for ID verification.");
    let ac_mob = add_el(&mut project, ArchiConcept::ApplicationComponent, "Mobile Banking App", "iOS/Android customer front-end.");
    let ac_core = add_el(&mut project, ArchiConcept::ApplicationComponent, "Core Banking Engine", "Ledger, IBAN issuance, and settlement core.");
    let ac_aml = add_el(&mut project, ArchiConcept::ApplicationComponent, "AML Scoring Service", "Real-time fraud and sanctions screening.");
    let do_kyc = add_el(&mut project, ArchiConcept::DataObject, "KYC Profile Record", "Normalized JSON customer verification entity.");

    // Technology Layer
    let ts_k8s = add_el(&mut project, ArchiConcept::TechnologyService, "Managed Kubernetes Hosting", "High-availability container runtime.");
    let tn_cloud = add_el(&mut project, ArchiConcept::Node, "EU-Central Cloud Cluster", "Primary Tier-4 production region.");
    let ss_pg = add_el(&mut project, ArchiConcept::SystemSoftware, "PostgreSQL 16 HA", "Encrypted primary relational datastore.");
    let ar_ledger = add_el(&mut project, ArchiConcept::Artifact, "core-banking-ledger.jar", "Containerized JVM runtime image.");

    // Relationships
    let r_inf1 = add_rel(&mut project, ArchiRelationKind::Influence, dr_dig, goal_onb, Some("++"));
    if let Some(r) = project.relations.get_mut(&r_inf1) {
        r.influence_strength = Some("++".to_string());
    }
    let r_assoc_st = add_rel(&mut project, ArchiRelationKind::Association, st_cust, dr_dig, None);
    let r_real_req = add_rel(&mut project, ArchiRelationKind::Realization, req_psd2, goal_onb, None);
    let r_real_cap = add_rel(&mut project, ArchiRelationKind::Realization, cap_onb, goal_onb, None);
    let r_real_vs = add_rel(&mut project, ArchiRelationKind::Realization, cap_onb, vs_acct, None);

    let r_serv_ba = add_rel(&mut project, ArchiRelationKind::Serving, bs_open, ba_client, None);
    let r_real_bp = add_rel(&mut project, ArchiRelationKind::Realization, bp_kyc, bs_open, None);
    let r_trig_bp = add_rel(&mut project, ArchiRelationKind::Triggering, bp_kyc, bp_iss, None);
    let r_assign_br = add_rel(&mut project, ArchiRelationKind::Assignment, br_under, bp_kyc, None);
    let r_acc_bo = add_rel(&mut project, ArchiRelationKind::Access, bp_kyc, bo_cust, None);
    if let Some(r) = project.relations.get_mut(&r_acc_bo) {
        r.access_type = Some(ArchiAccessType::ReadWrite);
    }

    let r_serv_as = add_rel(&mut project, ArchiRelationKind::Serving, as_onb, bp_kyc, None);
    let r_real_aml = add_rel(&mut project, ArchiRelationKind::Realization, ac_aml, as_onb, None);
    let r_flow_mob_core = add_rel(&mut project, ArchiRelationKind::Flow, ac_mob, ac_core, Some("Account Request"));
    let r_flow_core_aml = add_rel(&mut project, ArchiRelationKind::Flow, ac_core, ac_aml, Some("KYC Check"));
    let r_acc_do = add_rel(&mut project, ArchiRelationKind::Access, ac_core, do_kyc, None);
    let r_real_do_bo = add_rel(&mut project, ArchiRelationKind::Realization, do_kyc, bo_cust, None);

    let r_serv_ts = add_rel(&mut project, ArchiRelationKind::Serving, ts_k8s, ac_core, None);
    let r_real_tn_ts = add_rel(&mut project, ArchiRelationKind::Realization, tn_cloud, ts_k8s, None);
    let r_comp_ss = add_rel(&mut project, ArchiRelationKind::Composition, tn_cloud, ss_pg, None);
    let r_assign_art = add_rel(&mut project, ArchiRelationKind::Assignment, tn_cloud, ar_ledger, None);
    let r_real_art = add_rel(&mut project, ArchiRelationKind::Realization, ar_ledger, ac_core, None);

    // View 1: Layered Architecture
    let mut v_layered = Diagram::new(
        "Layered Architecture",
        DiagramKind::ArchiMateView,
        slugify("Layered Architecture"),
    );
    v_layered.viewpoint = Some(ArchiViewpoint::Layered);
    // Business row
    place(&mut v_layered, ba_client, 80.0, 80.0, 170.0, 62.0);
    place(&mut v_layered, bs_open, 290.0, 80.0, 184.0, 62.0);
    place(&mut v_layered, bp_kyc, 520.0, 80.0, 184.0, 62.0);
    place(&mut v_layered, bp_iss, 750.0, 80.0, 184.0, 62.0);
    place(&mut v_layered, bo_cust, 980.0, 80.0, 168.0, 62.0);
    // Application row
    place(&mut v_layered, ac_mob, 80.0, 210.0, 174.0, 62.0);
    place(&mut v_layered, as_onb, 290.0, 210.0, 184.0, 62.0);
    place(&mut v_layered, ac_aml, 520.0, 210.0, 184.0, 62.0);
    place(&mut v_layered, ac_core, 750.0, 210.0, 184.0, 62.0);
    place(&mut v_layered, do_kyc, 980.0, 210.0, 168.0, 62.0);
    // Technology row (nested PostgreSQL inside EU-Central Cloud Cluster with generous Archi spacing)
    let cloud_nid = place(&mut v_layered, tn_cloud, 520.0, 350.0, 444.0, 184.0);
    place(&mut v_layered, ts_k8s, 290.0, 368.0, 184.0, 62.0);
    let mut pg_node = DiagramNode::new(ss_pg, 544.0, 424.0, 180.0, 62.0);
    pg_node.parent_node_id = Some(cloud_nid);
    pg_node.pinned = true;
    v_layered.nodes.push(pg_node);
    let mut art_node = DiagramNode::new(ar_ledger, 754.0, 424.0, 186.0, 62.0);
    art_node.parent_node_id = Some(cloud_nid);
    art_node.pinned = true;
    v_layered.nodes.push(art_node);

    for rid in [
        r_serv_ba, r_real_bp, r_trig_bp, r_acc_bo, r_serv_as, r_real_aml,
        r_flow_mob_core, r_flow_core_aml, r_acc_do, r_real_do_bo,
        r_serv_ts, r_real_tn_ts, r_comp_ss, r_assign_art, r_real_art,
    ] {
        v_layered.edges.push(DiagramEdge::new(rid));
    }

    // View 2: Motivation & Strategy
    let mut v_mot = Diagram::new(
        "Motivation & Strategy",
        DiagramKind::ArchiMateView,
        slugify("Motivation & Strategy"),
    );
    v_mot.viewpoint = Some(ArchiViewpoint::Motivation);
    place(&mut v_mot, st_cust, 80.0, 80.0, 174.0, 62.0);
    place(&mut v_mot, dr_dig, 310.0, 80.0, 186.0, 62.0);
    place(&mut v_mot, goal_onb, 560.0, 80.0, 210.0, 62.0);
    place(&mut v_mot, req_psd2, 560.0, 200.0, 210.0, 62.0);
    place(&mut v_mot, cap_onb, 80.0, 200.0, 200.0, 62.0);
    place(&mut v_mot, vs_acct, 310.0, 200.0, 210.0, 70.0);
    for rid in [r_assoc_st, r_inf1, r_real_req, r_real_cap, r_real_vs] {
        v_mot.edges.push(DiagramEdge::new(rid));
    }

    // View 3: Business Process Cooperation
    let mut v_bpc = Diagram::new(
        "Business Process Cooperation",
        DiagramKind::ArchiMateView,
        slugify("Business Process Cooperation"),
    );
    v_bpc.viewpoint = Some(ArchiViewpoint::BusinessProcessCooperation);
    place(&mut v_bpc, br_under, 80.0, 80.0, 174.0, 62.0);
    place(&mut v_bpc, bp_kyc, 310.0, 80.0, 186.0, 62.0);
    place(&mut v_bpc, bp_iss, 560.0, 80.0, 186.0, 62.0);
    place(&mut v_bpc, bs_open, 435.0, 200.0, 186.0, 62.0);
    place(&mut v_bpc, bo_cust, 80.0, 200.0, 174.0, 62.0);
    for rid in [r_assign_br, r_trig_bp, r_real_bp, r_acc_bo] {
        v_bpc.edges.push(DiagramEdge::new(rid));
    }

    let default_id = v_layered.id;
    project.diagrams.insert(v_layered.id, v_layered);
    project.diagrams.insert(v_mot.id, v_mot);
    project.diagrams.insert(v_bpc.id, v_bpc);
    project.default_diagram_id = Some(default_id);
    project
}

/// Initializes the ArchiBank ArchiMate 3.2 showcase workspace on disk.
pub fn init_archimate_showcase_workspace(dir: &Path) -> Result<Project> {
    let project = build_archimate_showcase_project();
    save_project(&project, dir)?;
    let _ = RelationKind::ArchiComposition;
    Ok(project)
}
