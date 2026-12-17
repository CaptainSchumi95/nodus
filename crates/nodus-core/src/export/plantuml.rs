use uuid::Uuid;

use crate::diagram::DiagramKind;
use crate::dsl::signature::{format_attribute, format_operation};
use crate::model::{ElementKind, Project, RelationKind};
use crate::{NodusError, Result};

/// Exports any Nodus diagram to valid `@startuml ... @enduml` PlantUML syntax.
pub fn export_plantuml(project: &Project, diagram_id: Uuid) -> Result<String> {
    let diag = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;

    let mut lines = Vec::new();
    lines.push(format!("@startuml {}", diag.file_slug));
    lines.push(format!("title {}", diag.name));
    lines.push(String::new());

    match diag.kind {
        DiagramKind::Class => {
            for node in &diag.nodes {
                let Some(el) = project.elements.get(&node.element_id) else {
                    continue;
                };
                match &el.kind {
                    ElementKind::Class {
                        attributes,
                        operations,
                        ..
                    } => {
                        lines.push(format!("class {} {{", el.name));
                        for a in attributes {
                            lines.push(format!("  {}", format_attribute(a)));
                        }
                        for o in operations {
                            lines.push(format!("  {}", format_operation(o)));
                        }
                        lines.push("}".to_string());
                    }
                    ElementKind::AbstractClass {
                        attributes,
                        operations,
                    } => {
                        lines.push(format!("abstract class {} {{", el.name));
                        for a in attributes {
                            lines.push(format!("  {}", format_attribute(a)));
                        }
                        for o in operations {
                            lines.push(format!("  {}", format_operation(o)));
                        }
                        lines.push("}".to_string());
                    }
                    ElementKind::Interface {
                        attributes,
                        operations,
                    } => {
                        lines.push(format!("interface {} {{", el.name));
                        for a in attributes {
                            lines.push(format!("  {}", format_attribute(a)));
                        }
                        for o in operations {
                            lines.push(format!("  {}", format_operation(o)));
                        }
                        lines.push("}".to_string());
                    }
                    ElementKind::Enum { literals } => {
                        lines.push(format!("enum {} {{", el.name));
                        for lit in literals {
                            lines.push(format!("  {lit}"));
                        }
                        lines.push("}".to_string());
                    }
                    _ => {}
                }
            }
            lines.push(String::new());
            for edge in &diag.edges {
                let Some(rel) = project.relations.get(&edge.relation_id) else {
                    continue;
                };
                let (Some(src), Some(dst)) = (
                    project.elements.get(&rel.source_id),
                    project.elements.get(&rel.target_id),
                ) else {
                    continue;
                };
                let arrow = match rel.kind {
                    RelationKind::Generalization => "--|>",
                    RelationKind::Realization => "..|>",
                    RelationKind::Composition => "*--",
                    RelationKind::Aggregation => "o--",
                    RelationKind::DirectedAssociation => "-->",
                    RelationKind::Dependency => "..>",
                    _ => "--",
                };
                let lbl = rel
                    .label
                    .as_deref()
                    .map(|l| format!(" : {l}"))
                    .unwrap_or_default();
                lines.push(format!("{} {arrow} {}{lbl}", src.name, dst.name));
            }
        }
        DiagramKind::Sequence => {
            if let Ok(dsl) = crate::dsl::sequence::format_sequence_dsl(project, diagram_id) {
                for l in dsl.lines().skip(1) {
                    if !l.trim().is_empty() {
                        lines.push(l.replace("service ", "participant "));
                    }
                }
            }
        }
        DiagramKind::UseCase => {
            for node in &diag.nodes {
                if let Some(el) = project.elements.get(&node.element_id) {
                    match &el.kind {
                        ElementKind::Actor => {
                            lines.push(format!("actor \"{}\" as {}", el.name, alias(el.id)));
                        }
                        ElementKind::UseCase { .. } => {
                            lines.push(format!("usecase \"{}\" as {}", el.name, alias(el.id)));
                        }
                        _ => {}
                    }
                }
            }
            for edge in &diag.edges {
                if let Some(rel) = project.relations.get(&edge.relation_id) {
                    let arrow = match rel.kind {
                        RelationKind::Include | RelationKind::Extend => "..>",
                        _ => "-->",
                    };
                    let lbl = rel
                        .label
                        .as_deref()
                        .map(|l| format!(" : {l}"))
                        .unwrap_or_default();
                    lines.push(format!(
                        "{} {arrow} {}{lbl}",
                        alias(rel.source_id),
                        alias(rel.target_id)
                    ));
                }
            }
        }
        DiagramKind::Bpmn
        | DiagramKind::Activity
        | DiagramKind::StateMachine
        | DiagramKind::Component
        | DiagramKind::ErikssonPenker
        | DiagramKind::ArchiMateView
        | DiagramKind::ArchiMateSketch => {
            for node in &diag.nodes {
                if let Some(el) = project.elements.get(&node.element_id) {
                    if !matches!(el.kind, ElementKind::Pool | ElementKind::Swimlane) {
                        let st = el.stereotype.as_deref().unwrap_or(el.kind.label());
                        lines.push(format!(
                            "rectangle \"{}\" as {} <<{st}>>",
                            el.name,
                            alias(el.id)
                        ));
                    }
                }
            }
            for edge in &diag.edges {
                if let Some(rel) = project.relations.get(&edge.relation_id) {
                    let lbl = rel
                        .label
                        .as_deref()
                        .map(|l| format!(" : {l}"))
                        .unwrap_or_default();
                    lines.push(format!(
                        "{} --> {}{lbl}",
                        alias(rel.source_id),
                        alias(rel.target_id)
                    ));
                }
            }
        }
    }

    lines.push(String::new());
    lines.push("@enduml".to_string());
    Ok(lines.join("\n"))
}

fn alias(id: Uuid) -> String {
    format!("n_{}", id.simple())
}
