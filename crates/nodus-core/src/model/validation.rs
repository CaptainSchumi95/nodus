use crate::archimate::{matrix::is_valid_relation, ArchiRelationKind};
use crate::model::{
    BpmnEventKind, Element, ElementKind, EpResourceKind, Project, Relation, RelationKind,
};
use crate::{NodusError, Result};

/// Validates a semantic relation against UML 2.5, BPMN 2.0, and Eriksson-Penker rules.
pub fn validate_relation(project: &Project, relation: &Relation) -> Result<()> {
    let source = project.elements.get(&relation.source_id).ok_or_else(|| {
        NodusError::Validation(format!("source element {} does not exist", relation.source_id))
    })?;
    let target = project.elements.get(&relation.target_id).ok_or_else(|| {
        NodusError::Validation(format!("target element {} does not exist", relation.target_id))
    })?;

    let same_node = relation.source_id == relation.target_id;

    match relation.kind {
        RelationKind::Generalization => {
            if same_node {
                return Err(NodusError::Validation(
                    "Generalization cannot target the same element".into(),
                ));
            }
            if !is_generalizable(source) || !is_generalizable(target) {
                return Err(NodusError::Validation(format!(
                    "Generalization invalid between {} and {}",
                    source.kind.label(),
                    target.kind.label()
                )));
            }
        }
        RelationKind::Realization => {
            if same_node {
                return Err(NodusError::Validation(
                    "Realization cannot target the same element".into(),
                ));
            }
            let src_ok = matches!(
                source.kind,
                ElementKind::Class { .. }
                    | ElementKind::AbstractClass { .. }
                    | ElementKind::Component
                    | ElementKind::ArtifactNode
            );
            let dst_ok = matches!(
                target.kind,
                ElementKind::Interface { .. } | ElementKind::Component
            );
            if !(src_ok && dst_ok) {
                return Err(NodusError::Validation(
                    "Realization requires a Class/AbstractClass/Component source and an Interface/Component target".into(),
                ));
            }
        }
        RelationKind::Association
        | RelationKind::DirectedAssociation
        | RelationKind::Aggregation
        | RelationKind::Composition => {
            if matches!(
                relation.kind,
                RelationKind::Aggregation | RelationKind::Composition
            ) && same_node
            {
                return Err(NodusError::Validation(
                    "Aggregation/Composition cannot target the same element".into(),
                ));
            }
            if !is_associable(source) || !is_associable(target) {
                return Err(NodusError::Validation(format!(
                    "{} is invalid between {} and {}",
                    relation.kind.label(),
                    source.kind.label(),
                    target.kind.label()
                )));
            }
        }
        RelationKind::Dependency => {
            // Dependency is broadly allowed between UML classifiers/packages/actors/use cases.
            if !is_dependency_endpoint(source) || !is_dependency_endpoint(target) {
                return Err(NodusError::Validation(format!(
                    "Dependency is invalid between {} and {}",
                    source.kind.label(),
                    target.kind.label()
                )));
            }
        }
        RelationKind::NoteLink => {
            if !matches!(source.kind, ElementKind::Note { .. })
                && !matches!(target.kind, ElementKind::Note { .. })
            {
                return Err(NodusError::Validation(
                    "NoteLink requires at least one Note endpoint".into(),
                ));
            }
        }
        RelationKind::Include | RelationKind::Extend => {
            if same_node {
                return Err(NodusError::Validation(format!(
                    "{} cannot be self-referential",
                    relation.kind.label()
                )));
            }
            if !matches!(source.kind, ElementKind::UseCase { .. })
                || !matches!(target.kind, ElementKind::UseCase { .. })
            {
                return Err(NodusError::Validation(format!(
                    "{} requires both source and target to be UseCase elements",
                    relation.kind.label()
                )));
            }
        }
        RelationKind::SyncMessage
        | RelationKind::AsyncMessage
        | RelationKind::ReturnMessage
        | RelationKind::CreateMessage
        | RelationKind::DestroyMessage => {
            if !matches!(source.kind, ElementKind::Lifeline { .. })
                || !matches!(target.kind, ElementKind::Lifeline { .. })
            {
                return Err(NodusError::Validation(
                    "Sequence messages require both source and target to be Lifeline elements"
                        .into(),
                ));
            }
        }
        RelationKind::ControlFlow | RelationKind::ObjectFlow => {
            if same_node && !matches!(source.kind, ElementKind::ActivityAction) {
                return Err(NodusError::Validation(format!(
                    "{} cannot self-loop on this node",
                    relation.kind.label()
                )));
            }
            let valid_src = is_activity_endpoint(source);
            let valid_dst = is_activity_endpoint(target);
            if !valid_src || !valid_dst {
                return Err(NodusError::Validation(format!(
                    "{} requires Activity or Swimlane endpoints",
                    relation.kind.label()
                )));
            }
        }
        RelationKind::Transition => {
            let valid_src = is_state_endpoint(source);
            let valid_dst = is_state_endpoint(target);
            if !valid_src || !valid_dst {
                return Err(NodusError::Validation(
                    "State Transition requires State Machine endpoints".into(),
                ));
            }
        }
        RelationKind::SequenceFlow => {
            if same_node {
                return Err(NodusError::Validation(
                    "BPMN SequenceFlow cannot target the same node".into(),
                ));
            }
            let src_ok = match &source.kind {
                ElementKind::BpmnTask { .. } | ElementKind::BpmnGateway { .. } => true,
                ElementKind::BpmnEvent { event_kind, .. } => *event_kind != BpmnEventKind::End,
                _ => false,
            };
            let dst_ok = match &target.kind {
                ElementKind::BpmnTask { .. } | ElementKind::BpmnGateway { .. } => true,
                ElementKind::BpmnEvent { event_kind, .. } => {
                    *event_kind != BpmnEventKind::Start && *event_kind != BpmnEventKind::Boundary
                }
                _ => false,
            };
            if !src_ok || !dst_ok {
                return Err(NodusError::Validation(format!(
                    "BPMN SequenceFlow invalid from {} to {}",
                    source.kind.label(),
                    target.kind.label()
                )));
            }
        }
        RelationKind::MessageFlow => {
            if same_node {
                return Err(NodusError::Validation(
                    "BPMN MessageFlow cannot target the same node".into(),
                ));
            }
            if !is_bpmn_message_endpoint(source) || !is_bpmn_message_endpoint(target) {
                return Err(NodusError::Validation(
                    "BPMN MessageFlow must connect BPMN Tasks, Events, or Pools".into(),
                ));
            }
        }
        RelationKind::DataAssociation => {
            let src_store = matches!(source.kind, ElementKind::DataStore { .. });
            let dst_store = matches!(target.kind, ElementKind::DataStore { .. });
            if src_store == dst_store {
                return Err(NodusError::Validation(
                    "BPMN DataAssociation requires exactly one DataStore endpoint".into(),
                ));
            }
            let other = if src_store { target } else { source };
            if !matches!(
                other.kind,
                ElementKind::BpmnTask { .. } | ElementKind::BpmnEvent { .. }
            ) {
                return Err(NodusError::Validation(
                    "BPMN DataAssociation must connect a DataStore with a BPMN Task or Event".into(),
                ));
            }
        }
        RelationKind::EpInput => {
            let src_ok = matches!(
                source.kind,
                ElementKind::EpResource {
                    resource_kind: EpResourceKind::Information | EpResourceKind::Physical,
                    ..
                }
            );
            let dst_ok = matches!(target.kind, ElementKind::EpProcess { .. });
            if !src_ok || !dst_ok {
                return Err(NodusError::Validation(
                    "EP Input requires an Information/Physical resource targeting an EpProcess"
                        .into(),
                ));
            }
        }
        RelationKind::EpOutput => {
            let src_ok = matches!(source.kind, ElementKind::EpProcess { .. });
            let dst_ok = matches!(
                target.kind,
                ElementKind::EpResource {
                    resource_kind: EpResourceKind::Information | EpResourceKind::Physical,
                    ..
                }
            );
            if !src_ok || !dst_ok {
                return Err(NodusError::Validation(
                    "EP Output requires an EpProcess targeting an Information/Physical resource"
                        .into(),
                ));
            }
        }
        RelationKind::EpControl => {
            let src_ok = matches!(source.kind, ElementKind::EpResource { .. });
            let dst_ok = matches!(target.kind, ElementKind::EpProcess { .. });
            if !src_ok || !dst_ok {
                return Err(NodusError::Validation(
                    "EP Control requires an EpResource rule targeting an EpProcess".into(),
                ));
            }
        }
        RelationKind::EpAchieve => {
            let src_ok = matches!(source.kind, ElementKind::EpGoal { .. });
            let dst_ok = matches!(target.kind, ElementKind::EpProcess { .. });
            if !src_ok || !dst_ok {
                return Err(NodusError::Validation(
                    "EP Achieve requires an EpGoal targeting an EpProcess".into(),
                ));
            }
        }
        RelationKind::EpSupply => {
            let src_ok = matches!(
                source.kind,
                ElementKind::EpResource {
                    resource_kind: EpResourceKind::People | EpResourceKind::System,
                    ..
                }
            );
            let dst_ok = matches!(target.kind, ElementKind::EpProcess { .. });
            if !src_ok || !dst_ok {
                return Err(NodusError::Validation(
                    "EP Supply requires a People/System EpResource targeting an EpProcess".into(),
                ));
            }
        }
        RelationKind::ArchiComposition
        | RelationKind::ArchiAggregation
        | RelationKind::ArchiAssignment
        | RelationKind::ArchiRealization
        | RelationKind::ArchiServing
        | RelationKind::ArchiAccess
        | RelationKind::ArchiInfluence
        | RelationKind::ArchiAssociation
        | RelationKind::ArchiTriggering
        | RelationKind::ArchiFlow
        | RelationKind::ArchiSpecialization => {
            if same_node {
                return Err(NodusError::Validation(format!(
                    "{} cannot target the same element",
                    relation.kind.label()
                )));
            }
            let Some(archi_rel) = ArchiRelationKind::from_relation_kind(relation.kind) else {
                return Err(NodusError::Validation("unknown ArchiMate relation".into()));
            };
            match (&source.kind, &target.kind) {
                (ElementKind::ArchiMate { concept: s }, ElementKind::ArchiMate { concept: d }) => {
                    if !is_valid_relation(*s, *d, archi_rel) {
                        return Err(NodusError::Validation(format!(
                            "ArchiMate {} is not permitted between {} and {}",
                            archi_rel.label(),
                            s.label(),
                            d.label()
                        )));
                    }
                }
                (
                    ElementKind::SketchSticky { .. }
                    | ElementKind::SketchGroup
                    | ElementKind::Actor
                    | ElementKind::ArchiMate { .. },
                    ElementKind::SketchSticky { .. }
                    | ElementKind::SketchGroup
                    | ElementKind::Actor
                    | ElementKind::ArchiMate { .. },
                ) if archi_rel == ArchiRelationKind::Association => {}
                _ => {
                    return Err(NodusError::Validation(format!(
                        "{} requires compatible ArchiMate endpoints",
                        archi_rel.label()
                    )));
                }
            }
        }
    }

    Ok(())
}

fn is_activity_endpoint(el: &Element) -> bool {
    matches!(
        el.kind,
        ElementKind::ActivityInitial
            | ElementKind::ActivityFinal
            | ElementKind::ActivityAction
            | ElementKind::ActivityDecision
            | ElementKind::ActivityFork { .. }
            | ElementKind::Swimlane
            | ElementKind::Note { .. }
    )
}

fn is_state_endpoint(el: &Element) -> bool {
    matches!(
        el.kind,
        ElementKind::StateInitial
            | ElementKind::StateFinal
            | ElementKind::StateNode { .. }
            | ElementKind::ChoicePseudo
            | ElementKind::Note { .. }
    )
}

fn is_generalizable(el: &Element) -> bool {
    matches!(
        el.kind,
        ElementKind::Class { .. }
            | ElementKind::AbstractClass { .. }
            | ElementKind::Interface { .. }
            | ElementKind::Component
            | ElementKind::Actor
            | ElementKind::UseCase { .. }
    )
}

fn is_associable(el: &Element) -> bool {
    el.kind.is_classifier() || matches!(el.kind, ElementKind::Actor | ElementKind::UseCase { .. })
}

fn is_dependency_endpoint(el: &Element) -> bool {
    is_associable(el)
        || matches!(
            el.kind,
            ElementKind::PackageNode
                | ElementKind::ArtifactNode
                | ElementKind::DeploymentNode
        )
}

fn is_bpmn_message_endpoint(el: &Element) -> bool {
    matches!(
        el.kind,
        ElementKind::BpmnTask { .. }
            | ElementKind::BpmnEvent { .. }
            | ElementKind::BpmnGateway { .. }
            | ElementKind::Pool
            | ElementKind::Swimlane
    )
}
