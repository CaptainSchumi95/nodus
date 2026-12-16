pub mod archimate;
pub mod class;
pub mod sequence;
pub mod signature;

use uuid::Uuid;

use crate::command::ActorTag;
use crate::diagram::DiagramKind;
use crate::model::Project;
use crate::{NodusError, Result};

/// Generates bidirectional Live Split DSL text for a Sequence or Class diagram.
pub fn format_diagram_dsl(project: &Project, diagram_id: Uuid) -> Result<String> {
    let diagram = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;

    match diagram.kind {
        DiagramKind::Sequence => sequence::format_sequence_dsl(project, diagram_id),
        DiagramKind::Class => class::format_class_dsl(project, diagram_id),
        DiagramKind::ArchiMateView => archimate::format_archimate_dsl(project, diagram_id),
        other => Err(NodusError::Validation(format!(
            "{} diagrams do not support Live Split DSL",
            other.label()
        ))),
    }
}

/// Parses and applies Live Split DSL text to the target Sequence or Class diagram.
pub fn apply_diagram_dsl(
    project: &mut Project,
    diagram_id: Uuid,
    source: &str,
    actor: ActorTag,
) -> Result<()> {
    let kind = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?
        .kind;

    match kind {
        DiagramKind::Sequence => sequence::apply_sequence_dsl(project, diagram_id, source, actor),
        DiagramKind::Class => class::apply_class_dsl(project, diagram_id, source, actor),
        DiagramKind::ArchiMateView => {
            archimate::apply_archimate_dsl(project, diagram_id, source, actor)
        }
        other => Err(NodusError::Validation(format!(
            "{} diagrams do not support Live Split DSL",
            other.label()
        ))),
    }
}
