use std::collections::{BTreeMap, BTreeSet};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::archimate::{matrix as archi_matrix, ArchiRelationKind, ProjectMode};
use crate::command::ActorTag;
use crate::diagram::{estimate_node_size, layout, DiagramEdge, DiagramKind, DiagramNode};
use crate::model::{
    BpmnEventKind, Element, ElementKind, EpResourceKind, Project, Relation, RelationKind,
};
use crate::{NodusError, Result};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    Error,
    Warning,
    Info,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum QuickFixKind {
    ExtractInterface {
        source_id: Uuid,
        target_id: Uuid,
        interface_name: String,
    },
    ReverseDependency {
        relation_id: Uuid,
    },
    RemoveRelation {
        relation_id: Uuid,
    },
    RemoveElement {
        element_id: Uuid,
    },
    AddEpPlaceholder {
        diagram_id: Uuid,
        process_id: Uuid,
        missing_role: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QuickFix {
    pub id: String,
    pub label: String,
    pub kind: QuickFixKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Diagnostic {
    pub id: String,
    pub code: String,
    pub severity: Severity,
    pub message: String,
    #[serde(default)]
    pub diagram_id: Option<Uuid>,
    #[serde(default)]
    pub element_ids: Vec<Uuid>,
    #[serde(default)]
    pub relation_ids: Vec<Uuid>,
    #[serde(default)]
    pub quick_fix: Option<QuickFix>,
}

/// Runs all architectural, BPMN, Eriksson-Penker, and ArchiMate checks across the project.
pub fn run_linter(project: &Project) -> Vec<Diagnostic> {
    let mut diags = Vec::new();
    check_inheritance_cycles(project, &mut diags);
    check_dependency_cycles(project, &mut diags);
    check_god_classes(project, &mut diags);
    check_bpmn_diagrams(project, &mut diags);
    check_ep_diagrams(project, &mut diags);
    check_archimate_project(project, &mut diags);
    diags
}

fn check_inheritance_cycles(project: &Project, out: &mut Vec<Diagnostic>) {
    let mut adj: BTreeMap<Uuid, Vec<(Uuid, Uuid)>> = BTreeMap::new();
    for rel in project.relations.values() {
        if matches!(
            rel.kind,
            RelationKind::Generalization | RelationKind::Realization
        ) {
            adj.entry(rel.source_id)
                .or_default()
                .push((rel.target_id, rel.id));
        }
    }

    if let Some((cycle_els, cycle_rels)) = find_any_cycle(&adj) {
        let names: Vec<String> = cycle_els
            .iter()
            .filter_map(|id| project.elements.get(id).map(|e| e.name.clone()))
            .collect();
        let fix_rel = cycle_rels.first().copied();
        out.push(Diagnostic {
            id: format!("UML001:{}", cycle_els[0]),
            code: "UML001".to_string(),
            severity: Severity::Error,
            message: format!("Cyclic inheritance detected: {}", names.join(" -> ")),
            diagram_id: find_diagram_containing(project, &cycle_els),
            element_ids: cycle_els,
            relation_ids: cycle_rels,
            quick_fix: fix_rel.map(|rid| QuickFix {
                id: format!("fix:rm:{rid}"),
                label: "Remove Cycle Link".to_string(),
                kind: QuickFixKind::RemoveRelation { relation_id: rid },
            }),
        });
    }
}

fn check_dependency_cycles(project: &Project, out: &mut Vec<Diagnostic>) {
    // Check mutual 2-cycles and longer cycles among Class/AbstractClass/Interface dependencies/associations
    let mut adj: BTreeMap<Uuid, Vec<(Uuid, Uuid)>> = BTreeMap::new();
    for rel in project.relations.values() {
        if matches!(
            rel.kind,
            RelationKind::Dependency
                | RelationKind::DirectedAssociation
                | RelationKind::Association
                | RelationKind::Aggregation
                | RelationKind::Composition
        ) {
            let src_ok = project
                .elements
                .get(&rel.source_id)
                .is_some_and(|e| e.kind.is_classifier());
            let dst_ok = project
                .elements
                .get(&rel.target_id)
                .is_some_and(|e| e.kind.is_classifier());
            if src_ok && dst_ok && rel.source_id != rel.target_id {
                adj.entry(rel.source_id)
                    .or_default()
                    .push((rel.target_id, rel.id));
            }
        }
    }

    let mut reported_pairs: BTreeSet<(Uuid, Uuid)> = BTreeSet::new();
    // First report direct mutual cycles (A <-> B) cleanly
    for (&u, edges) in &adj {
        for &(v, _uv_rid) in edges {
            if let Some(back_edges) = adj.get(&v) {
                if let Some(&(_, _vu_rid)) = back_edges.iter().find(|&&(w, _)| w == u) {
                    let key = if u < v { (u, v) } else { (v, u) };
                    if reported_pairs.insert(key) {
                        let u_name = project
                            .elements
                            .get(&u)
                            .map(|e| e.name.as_str())
                            .unwrap_or("A");
                        let v_name = project
                            .elements
                            .get(&v)
                            .map(|e| e.name.as_str())
                            .unwrap_or("B");
                        let mut rel_ids = Vec::new();
                        for r in project.relations.values() {
                            if (r.source_id == u && r.target_id == v)
                                || (r.source_id == v && r.target_id == u)
                            {
                                rel_ids.push(r.id);
                            }
                        }
                        let els = vec![u, v];
                        let iface_name = format!("I{v_name}");
                        out.push(Diagnostic {
                            id: format!("UML002:{}:{}", key.0, key.1),
                            code: "UML002".to_string(),
                            severity: Severity::Warning,
                            message: format!("Cyclic dependency: {u_name} <-> {v_name}"),
                            diagram_id: find_diagram_containing(project, &els),
                            element_ids: els,
                            relation_ids: rel_ids,
                            quick_fix: Some(QuickFix {
                                id: format!("fix:extract:{u}:{v}"),
                                label: "Extract Interface".to_string(),
                                kind: QuickFixKind::ExtractInterface {
                                    source_id: u,
                                    target_id: v,
                                    interface_name: iface_name,
                                },
                            }),
                        });
                    }
                }
            }
        }
    }

    // Also report 3+ node cycles if none of their edges were already flagged
    if reported_pairs.is_empty() {
        if let Some((cycle_els, cycle_rels)) = find_any_cycle(&adj) {
            if cycle_els.len() >= 2 {
                let names: Vec<String> = cycle_els
                    .iter()
                    .filter_map(|id| project.elements.get(id).map(|e| e.name.clone()))
                    .collect();
                let target_id = cycle_els[1];
                let t_name = project
                    .elements
                    .get(&target_id)
                    .map(|e| e.name.as_str())
                    .unwrap_or("Contract");
                out.push(Diagnostic {
                    id: format!("UML002:cycle:{}", cycle_els[0]),
                    code: "UML002".to_string(),
                    severity: Severity::Warning,
                    message: format!("Cyclic dependency: {}", names.join(" -> ")),
                    diagram_id: find_diagram_containing(project, &cycle_els),
                    element_ids: cycle_els.clone(),
                    relation_ids: cycle_rels,
                    quick_fix: Some(QuickFix {
                        id: format!("fix:extract:{}:{}", cycle_els[0], target_id),
                        label: "Extract Interface".to_string(),
                        kind: QuickFixKind::ExtractInterface {
                            source_id: cycle_els[0],
                            target_id,
                            interface_name: format!("I{t_name}"),
                        },
                    }),
                });
            }
        }
    }
}

fn check_god_classes(project: &Project, out: &mut Vec<Diagnostic>) {
    for el in project.elements.values() {
        if !matches!(
            el.kind,
            ElementKind::Class { .. } | ElementKind::AbstractClass { .. }
        ) {
            continue;
        }
        let member_count = el.attributes().len() + el.operations().len();
        let out_deps: Vec<Uuid> = project
            .relations
            .values()
            .filter(|r| r.source_id == el.id && r.target_id != el.id)
            .map(|r| r.target_id)
            .collect();
        if member_count >= 12 || out_deps.len() >= 6 {
            let first_target = out_deps.first().copied();
            let iface_name = format!("I{}Contract", el.name);
            out.push(Diagnostic {
                id: format!("UML003:{}", el.id),
                code: "UML003".to_string(),
                severity: Severity::Warning,
                message: format!(
                    "God Class candidate '{}': {} members, {} outgoing dependencies",
                    el.name,
                    member_count,
                    out_deps.len()
                ),
                diagram_id: find_diagram_containing(project, &[el.id]),
                element_ids: vec![el.id],
                relation_ids: Vec::new(),
                quick_fix: first_target.map(|tid| QuickFix {
                    id: format!("fix:god:{}:{}", el.id, tid),
                    label: "Extract Interface".to_string(),
                    kind: QuickFixKind::ExtractInterface {
                        source_id: el.id,
                        target_id: tid,
                        interface_name: iface_name,
                    },
                }),
            });
        }
    }
}

fn check_bpmn_diagrams(project: &Project, out: &mut Vec<Diagnostic>) {
    for diag in project.diagrams.values() {
        if diag.kind != DiagramKind::Bpmn {
            continue;
        }

        let mut incoming: BTreeMap<Uuid, usize> = BTreeMap::new();
        let mut outgoing: BTreeMap<Uuid, usize> = BTreeMap::new();
        let mut lane_by_elem: BTreeMap<Uuid, Option<Uuid>> = BTreeMap::new();

        for node in &diag.nodes {
            lane_by_elem.insert(node.element_id, node.parent_node_id);
        }

        for edge in &diag.edges {
            if let Some(rel) = project.relations.get(&edge.relation_id) {
                *outgoing.entry(rel.source_id).or_insert(0) += 1;
                *incoming.entry(rel.target_id).or_insert(0) += 1;

                if rel.kind == RelationKind::MessageFlow {
                    // Check if both endpoints are inside the same pool
                    let src_lane = lane_by_elem.get(&rel.source_id).copied().flatten();
                    let dst_lane = lane_by_elem.get(&rel.target_id).copied().flatten();
                    if src_lane != dst_lane && src_lane.is_some() && dst_lane.is_some() {
                        let pool_count = diag
                            .nodes
                            .iter()
                            .filter(|n| {
                                project
                                    .elements
                                    .get(&n.element_id)
                                    .is_some_and(|e| matches!(e.kind, ElementKind::Pool))
                            })
                            .count();
                        if pool_count <= 1 {
                            out.push(Diagnostic {
                                id: format!("BPMN002:{}", rel.id),
                                code: "BPMN002".to_string(),
                                severity: Severity::Info,
                                message: "Cross-lane Message Flow shares a single Pool; consider separate Pools for strict BPMN 2.0 collaboration.".to_string(),
                                diagram_id: Some(diag.id),
                                element_ids: vec![rel.source_id, rel.target_id],
                                relation_ids: vec![rel.id],
                                quick_fix: None,
                            });
                        }
                    }
                }
            }
        }

        for node in &diag.nodes {
            let Some(el) = project.elements.get(&node.element_id) else {
                continue;
            };
            let inc = incoming.get(&el.id).copied().unwrap_or(0);
            let outg = outgoing.get(&el.id).copied().unwrap_or(0);

            match &el.kind {
                ElementKind::BpmnEvent {
                    event_kind: BpmnEventKind::Start,
                    ..
                } => {
                    if outg == 0 {
                        out.push(Diagnostic {
                            id: format!("BPMN001:start:{}", el.id),
                            code: "BPMN001".to_string(),
                            severity: Severity::Warning,
                            message: format!("BPMN Start Event '{}' has no outgoing flow", el.name),
                            diagram_id: Some(diag.id),
                            element_ids: vec![el.id],
                            relation_ids: Vec::new(),
                            quick_fix: None,
                        });
                    }
                }
                ElementKind::BpmnEvent {
                    event_kind: BpmnEventKind::End,
                    ..
                } => {
                    if inc == 0 {
                        out.push(Diagnostic {
                            id: format!("BPMN001:end:{}", el.id),
                            code: "BPMN001".to_string(),
                            severity: Severity::Warning,
                            message: format!("BPMN End Event '{}' is unreachable (no incoming flow)", el.name),
                            diagram_id: Some(diag.id),
                            element_ids: vec![el.id],
                            relation_ids: Vec::new(),
                            quick_fix: None,
                        });
                    }
                }
                ElementKind::BpmnEvent {
                    event_kind: BpmnEventKind::Boundary,
                    attached_to_id,
                    ..
                } => {
                    if attached_to_id.is_none_or(|tid| !project.elements.contains_key(&tid)) {
                        out.push(Diagnostic {
                            id: format!("BPMN001:boundary:{}", el.id),
                            code: "BPMN001".to_string(),
                            severity: Severity::Error,
                            message: format!(
                                "BPMN Boundary Event '{}' is not attached to a valid Task",
                                el.name
                            ),
                            diagram_id: Some(diag.id),
                            element_ids: vec![el.id],
                            relation_ids: Vec::new(),
                            quick_fix: Some(QuickFix {
                                id: format!("fix:rm-el:{}", el.id),
                                label: "Remove Detached Event".to_string(),
                                kind: QuickFixKind::RemoveElement { element_id: el.id },
                            }),
                        });
                    }
                }
                ElementKind::BpmnTask { .. } | ElementKind::BpmnGateway { .. }
                    if inc == 0 && outg == 0 =>
                {
                    out.push(Diagnostic {
                        id: format!("BPMN001:isolated:{}", el.id),
                        code: "BPMN001".to_string(),
                        severity: Severity::Warning,
                        message: format!(
                            "BPMN node '{}' is disconnected from the process flow",
                            el.name
                        ),
                        diagram_id: Some(diag.id),
                        element_ids: vec![el.id],
                        relation_ids: Vec::new(),
                        quick_fix: Some(QuickFix {
                            id: format!("fix:rm-el:{}", el.id),
                            label: "Remove Isolated Node".to_string(),
                            kind: QuickFixKind::RemoveElement { element_id: el.id },
                        }),
                    });
                }
                _ => {}
            }
        }
    }
}

fn check_ep_diagrams(project: &Project, out: &mut Vec<Diagnostic>) {
    for diag in project.diagrams.values() {
        if diag.kind != DiagramKind::ErikssonPenker {
            continue;
        }
        let processes: Vec<Uuid> = diag
            .nodes
            .iter()
            .filter_map(|n| {
                let el = project.elements.get(&n.element_id)?;
                if matches!(el.kind, ElementKind::EpProcess { .. }) {
                    Some(el.id)
                } else {
                    None
                }
            })
            .collect();

        for pid in processes {
            let pname = project
                .elements
                .get(&pid)
                .map(|e| e.name.as_str())
                .unwrap_or("Process");
            let mut has_input = false;
            let mut has_output = false;
            let mut has_goal = false;

            for edge in &diag.edges {
                if let Some(rel) = project.relations.get(&edge.relation_id) {
                    if rel.target_id == pid && rel.kind == RelationKind::EpInput {
                        has_input = true;
                    }
                    if rel.source_id == pid && rel.kind == RelationKind::EpOutput {
                        has_output = true;
                    }
                    if rel.target_id == pid && rel.kind == RelationKind::EpAchieve {
                        has_goal = true;
                    }
                }
            }

            let missing = if !has_input {
                Some("input")
            } else if !has_output {
                Some("output")
            } else if !has_goal {
                Some("goal")
            } else {
                None
            };

            if let Some(role) = missing {
                out.push(Diagnostic {
                    id: format!("EP001:{pid}:{role}"),
                    code: "EP001".to_string(),
                    severity: Severity::Warning,
                    message: format!("Eriksson-Penker process '{pname}' is missing an {role} link"),
                    diagram_id: Some(diag.id),
                    element_ids: vec![pid],
                    relation_ids: Vec::new(),
                    quick_fix: Some(QuickFix {
                        id: format!("fix:ep:{pid}:{role}"),
                        label: format!("Add Missing {}", capitalize(role)),
                        kind: QuickFixKind::AddEpPlaceholder {
                            diagram_id: diag.id,
                            process_id: pid,
                            missing_role: role.to_string(),
                        },
                    }),
                });
            }
        }
    }
}

fn check_archimate_project(project: &Project, out: &mut Vec<Diagnostic>) {
    // 1. ARCHI001: Relationship legality against ArchiMate 3.2 matrix
    for rel in project.relations.values() {
        let Some(archi_rel) = ArchiRelationKind::from_relation_kind(rel.kind) else {
            continue;
        };
        let (Some(src), Some(dst)) = (
            project.elements.get(&rel.source_id),
            project.elements.get(&rel.target_id),
        ) else {
            continue;
        };
        if let (
            ElementKind::ArchiMate { concept: sc },
            ElementKind::ArchiMate { concept: tc },
        ) = (&src.kind, &dst.kind)
        {
            if !archi_matrix::is_valid_relation(*sc, *tc, archi_rel) {
                let diag_id = project
                    .diagrams
                    .values()
                    .find(|d| d.edges.iter().any(|e| e.relation_id == rel.id))
                    .map(|d| d.id);
                out.push(Diagnostic {
                    id: format!("ARCHI001:{}", rel.id),
                    code: "ARCHI001".to_string(),
                    severity: Severity::Error,
                    message: format!(
                        "Invalid ArchiMate relation '{}' from {} ({}) to {} ({})",
                        archi_rel.label(),
                        src.name,
                        sc.label(),
                        dst.name,
                        tc.label()
                    ),
                    diagram_id: diag_id,
                    element_ids: vec![src.id, dst.id],
                    relation_ids: vec![rel.id],
                    quick_fix: Some(QuickFix {
                        id: format!("fix:archi:rel:{}", rel.id),
                        label: "Remove invalid ArchiMate relation".to_string(),
                        kind: QuickFixKind::RemoveRelation {
                            relation_id: rel.id,
                        },
                    }),
                });
            }
        }
    }

    // 2. ARCHI002: Viewpoint concept conformance
    for diag in project.diagrams.values() {
        if diag.kind != DiagramKind::ArchiMateView {
            continue;
        }
        let Some(vp) = diag.viewpoint else {
            continue;
        };
        for node in &diag.nodes {
            let Some(el) = project.elements.get(&node.element_id) else {
                continue;
            };
            if let ElementKind::ArchiMate { concept } = &el.kind {
                if !vp.allows_concept(*concept) {
                    out.push(Diagnostic {
                        id: format!("ARCHI002:{}:{}", diag.id, el.id),
                        code: "ARCHI002".to_string(),
                        severity: Severity::Warning,
                        message: format!(
                            "Element '{}' ({}) is outside the '{}' viewpoint",
                            el.name,
                            concept.label(),
                            vp.label()
                        ),
                        diagram_id: Some(diag.id),
                        element_ids: vec![el.id],
                        relation_ids: Vec::new(),
                        quick_fix: None,
                    });
                }
            }
        }
    }

    // 3. ARCHI003: Unused ArchiMate elements (when project is in ArchiMate mode)
    if project.mode == ProjectMode::ArchiMate {
        let mut used: BTreeSet<Uuid> = BTreeSet::new();
        for diag in project.diagrams.values() {
            for node in &diag.nodes {
                used.insert(node.element_id);
            }
        }
        for el in project.elements.values() {
            if matches!(el.kind, ElementKind::ArchiMate { .. }) && !used.contains(&el.id) {
                out.push(Diagnostic {
                    id: format!("ARCHI003:{}", el.id),
                    code: "ARCHI003".to_string(),
                    severity: Severity::Info,
                    message: format!(
                        "ArchiMate element '{}' is not placed on any view",
                        el.name
                    ),
                    diagram_id: None,
                    element_ids: vec![el.id],
                    relation_ids: Vec::new(),
                    quick_fix: Some(QuickFix {
                        id: format!("fix:archi:unused:{}", el.id),
                        label: format!("Remove unused element '{}'", el.name),
                        kind: QuickFixKind::RemoveElement { element_id: el.id },
                    }),
                });
            }
        }
    }

    // 4. ARCHI004: Composition / Aggregation / Specialization cycles
    let mut adj: BTreeMap<Uuid, Vec<(Uuid, Uuid)>> = BTreeMap::new();
    for rel in project.relations.values() {
        if matches!(
            rel.kind,
            RelationKind::ArchiComposition
                | RelationKind::ArchiAggregation
                | RelationKind::ArchiSpecialization
        ) {
            adj.entry(rel.source_id)
                .or_default()
                .push((rel.target_id, rel.id));
        }
    }
    if let Some((cycle_els, cycle_rels)) = find_any_cycle(&adj) {
        if let Some(&edge_id) = cycle_rels.last() {
            let names: Vec<String> = cycle_els
                .iter()
                .filter_map(|id| project.elements.get(id).map(|e| e.name.clone()))
                .collect();
            out.push(Diagnostic {
                id: format!("ARCHI004:{edge_id}"),
                code: "ARCHI004".to_string(),
                severity: Severity::Warning,
                message: format!(
                    "Cyclic ArchiMate structural hierarchy detected: {}",
                    names.join(" -> ")
                ),
                diagram_id: None,
                element_ids: cycle_els,
                relation_ids: cycle_rels,
                quick_fix: Some(QuickFix {
                    id: format!("fix:archi:cycle:{edge_id}"),
                    label: "Break structural cycle".to_string(),
                    kind: QuickFixKind::RemoveRelation {
                        relation_id: edge_id,
                    },
                }),
            });
        }
    }
}

/// Applies a QuickFix transform atomically to the `Project`.
pub fn apply_quick_fix(project: &mut Project, fix: &QuickFix, actor: ActorTag) -> Result<()> {
    match &fix.kind {
        QuickFixKind::ExtractInterface {
            source_id,
            target_id,
            interface_name,
        } => {
            let target = project
                .elements
                .get(target_id)
                .ok_or_else(|| NodusError::NotFound(format!("element {target_id}")))?
                .clone();

            // Reuse existing interface or create a new one in target's package
            let iface_id = if let Some(existing) = project.find_element_by_name(interface_name) {
                existing.id
            } else {
                let ops = target.operations().to_vec();
                let mut iface = Element::new(
                    target.package_id,
                    interface_name.clone(),
                    ElementKind::Interface {
                        attributes: Vec::new(),
                        operations: ops,
                    },
                );
                iface.stereotype = Some("interface".to_string());
                iface.last_actor = actor;
                iface.updated_at = Utc::now();
                let id = iface.id;
                project.elements.insert(id, iface);
                id
            };

            // Add Target ..|> Interface (Realization)
            let has_realization = project.relations.values().any(|r| {
                r.kind == RelationKind::Realization
                    && r.source_id == *target_id
                    && r.target_id == iface_id
            });
            let real_id = if !has_realization {
                let mut r = Relation::new(RelationKind::Realization, *target_id, iface_id);
                r.last_actor = actor;
                let id = r.id;
                project.relations.insert(id, r);
                Some(id)
            } else {
                None
            };

            // Re-target Source -> Target dependencies/associations to Source -> Interface
            let mut retargeted_rels = Vec::new();
            for rel in project.relations.values_mut() {
                if rel.source_id == *source_id
                    && rel.target_id == *target_id
                    && matches!(
                        rel.kind,
                        RelationKind::Dependency
                            | RelationKind::DirectedAssociation
                            | RelationKind::Association
                    )
                {
                    rel.target_id = iface_id;
                    rel.kind = RelationKind::Dependency;
                    rel.last_actor = actor;
                    retargeted_rels.push(rel.id);
                }
            }

            // Remove direct back-edge Target -> Source if it existed to break the cycle cleanly
            let back_rel_ids: Vec<Uuid> = project
                .relations
                .values()
                .filter(|r| {
                    r.source_id == *target_id
                        && r.target_id == *source_id
                        && matches!(
                            r.kind,
                            RelationKind::Dependency
                                | RelationKind::DirectedAssociation
                                | RelationKind::Association
                        )
                })
                .map(|r| r.id)
                .collect();
            for rid in &back_rel_ids {
                project.relations.remove(rid);
            }

            // Update diagrams containing source & target
            let iface_el = project.elements.get(&iface_id).cloned();
            for diag in project.diagrams.values_mut() {
                diag.edges.retain(|e| !back_rel_ids.contains(&e.relation_id));
                let target_pos = diag
                    .nodes
                    .iter()
                    .find(|n| n.element_id == *target_id)
                    .map(|n| (n.x, n.y));
                if let Some((tx, ty)) = target_pos {
                    if !diag.nodes.iter().any(|n| n.element_id == iface_id) {
                        let (w, h) = iface_el
                            .as_ref()
                            .map(estimate_node_size)
                            .unwrap_or((220.0, 120.0));
                        diag.nodes
                            .push(DiagramNode::new(iface_id, tx, (ty - 170.0).max(40.0), w, h));
                    }
                    if let Some(rid) = real_id {
                        if !diag.edges.iter().any(|e| e.relation_id == rid) {
                            diag.edges.push(DiagramEdge::new(rid));
                        }
                    }
                }
            }
            Ok(())
        }
        QuickFixKind::ReverseDependency { relation_id } => {
            let rel = project
                .relations
                .get_mut(relation_id)
                .ok_or_else(|| NodusError::NotFound(format!("relation {relation_id}")))?;
            std::mem::swap(&mut rel.source_id, &mut rel.target_id);
            rel.last_actor = actor;
            Ok(())
        }
        QuickFixKind::RemoveRelation { relation_id } => {
            project.relations.remove(relation_id);
            for diag in project.diagrams.values_mut() {
                diag.edges.retain(|e| e.relation_id != *relation_id);
            }
            Ok(())
        }
        QuickFixKind::RemoveElement { element_id } => {
            project.elements.remove(element_id);
            let rel_ids: Vec<Uuid> = project
                .relations
                .values()
                .filter(|r| r.source_id == *element_id || r.target_id == *element_id)
                .map(|r| r.id)
                .collect();
            for rid in &rel_ids {
                project.relations.remove(rid);
            }
            for diag in project.diagrams.values_mut() {
                diag.nodes.retain(|n| n.element_id != *element_id);
                diag.edges.retain(|e| !rel_ids.contains(&e.relation_id));
            }
            Ok(())
        }
        QuickFixKind::AddEpPlaceholder {
            diagram_id,
            process_id,
            missing_role,
        } => {
            let pkg_id = project
                .elements
                .get(process_id)
                .map(|e| e.package_id)
                .or_else(|| project.default_package_id())
                .unwrap_or_else(|| project.ensure_package("business_model"));

            let (el_name, kind, rel_kind, src_is_new) = match missing_role.as_str() {
                "input" => (
                    "Process Input",
                    ElementKind::EpResource {
                        resource_kind: EpResourceKind::Information,
                        is_rule: false,
                    },
                    RelationKind::EpInput,
                    true,
                ),
                "output" => (
                    "Process Output",
                    ElementKind::EpResource {
                        resource_kind: EpResourceKind::Information,
                        is_rule: false,
                    },
                    RelationKind::EpOutput,
                    false,
                ),
                _ => (
                    "Business Goal",
                    ElementKind::EpGoal {
                        metric: Some("Target KPI".to_string()),
                    },
                    RelationKind::EpAchieve,
                    true,
                ),
            };

            let mut el = Element::new(pkg_id, el_name, kind);
            el.last_actor = actor;
            let new_id = el.id;
            let (w, h) = estimate_node_size(&el);
            project.elements.insert(new_id, el);

            let (src, dst) = if src_is_new {
                (new_id, *process_id)
            } else {
                (*process_id, new_id)
            };
            let mut rel = Relation::new(rel_kind, src, dst);
            rel.last_actor = actor;
            let rid = rel.id;
            project.relations.insert(rid, rel);

            if let Some(diag) = project.diagrams.get_mut(diagram_id) {
                diag.nodes.push(DiagramNode::new(new_id, 120.0, 120.0, w, h));
                diag.edges.push(DiagramEdge::new(rid));
            }
            layout::auto_layout(project, *diagram_id, true)?;
            Ok(())
        }
    }
}

fn find_any_cycle(adj: &BTreeMap<Uuid, Vec<(Uuid, Uuid)>>) -> Option<(Vec<Uuid>, Vec<Uuid>)> {
    let mut state: BTreeMap<Uuid, u8> = BTreeMap::new(); // 0=unvisited, 1=visiting, 2=done
    let mut stack: Vec<(Uuid, Option<Uuid>)> = Vec::new();

    for &start in adj.keys() {
        if state.get(&start).copied().unwrap_or(0) != 0 {
            continue;
        }
        if let Some(res) = dfs_cycle(start, adj, &mut state, &mut stack) {
            return Some(res);
        }
    }
    None
}

fn dfs_cycle(
    u: Uuid,
    adj: &BTreeMap<Uuid, Vec<(Uuid, Uuid)>>,
    state: &mut BTreeMap<Uuid, u8>,
    stack: &mut Vec<(Uuid, Option<Uuid>)>,
) -> Option<(Vec<Uuid>, Vec<Uuid>)> {
    state.insert(u, 1);
    for &(v, rid) in adj.get(&u).into_iter().flatten() {
        match state.get(&v).copied().unwrap_or(0) {
            0 => {
                stack.push((u, Some(rid)));
                if let Some(found) = dfs_cycle(v, adj, state, stack) {
                    return Some(found);
                }
                stack.pop();
            }
            1 => {
                // Found cycle back to v
                let mut els = vec![v];
                let mut rels = vec![rid];
                for &(node, opt_r) in stack.iter().rev() {
                    els.push(node);
                    if node == v {
                        break;
                    }
                    if let Some(r) = opt_r {
                        rels.push(r);
                    }
                }
                els.reverse();
                return Some((els, rels));
            }
            _ => {}
        }
    }
    state.insert(u, 2);
    None
}

fn find_diagram_containing(project: &Project, elements: &[Uuid]) -> Option<Uuid> {
    project
        .diagrams
        .values()
        .find(|d| {
            elements
                .iter()
                .all(|eid| d.nodes.iter().any(|n| n.element_id == *eid))
        })
        .or_else(|| {
            project.diagrams.values().find(|d| {
                elements
                    .iter()
                    .any(|eid| d.nodes.iter().any(|n| n.element_id == *eid))
            })
        })
        .map(|d| d.id)
}

fn capitalize(s: &str) -> String {
    let mut c = s.chars();
    match c.next() {
        None => String::new(),
        Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
    }
}
