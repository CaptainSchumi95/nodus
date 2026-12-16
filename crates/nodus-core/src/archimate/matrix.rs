use super::{ArchiAspect, ArchiConcept, ArchiLayer, ArchiRelationKind};

/// Returns all ArchiMate 3.2 relationships permitted from `src` to `dst` in Archi-compatible order.
pub fn allowed_relations(src: ArchiConcept, dst: ArchiConcept) -> Vec<ArchiRelationKind> {
    ArchiRelationKind::ALL
        .iter()
        .copied()
        .filter(|&rel| is_valid_relation(src, dst, rel))
        .collect()
}

/// Validates a single ArchiMate 3.2 relationship between `src` and `dst`.
pub fn is_valid_relation(src: ArchiConcept, dst: ArchiConcept, rel: ArchiRelationKind) -> bool {
    if src == dst && rel == ArchiRelationKind::Specialization {
        // Allowed for same concept type between distinct elements (distinct elements checked at caller)
        return !matches!(
            src,
            ArchiConcept::Grouping
                | ArchiConcept::Location
                | ArchiConcept::AndJunction
                | ArchiConcept::OrJunction
        );
    }

    let is_junction = |c: ArchiConcept| matches!(c, ArchiConcept::AndJunction | ArchiConcept::OrJunction);
    if is_junction(src) || is_junction(dst) {
        return matches!(
            rel,
            ArchiRelationKind::Triggering
                | ArchiRelationKind::Flow
                | ArchiRelationKind::Association
        );
    }

    let is_other_container = |c: ArchiConcept| matches!(c, ArchiConcept::Grouping | ArchiConcept::Location);

    match rel {
        ArchiRelationKind::Association => true,

        ArchiRelationKind::Specialization => {
            src == dst && !is_other_container(src)
        }

        ArchiRelationKind::Composition | ArchiRelationKind::Aggregation => {
            if matches!(src, ArchiConcept::Grouping | ArchiConcept::Location) {
                return true;
            }
            if matches!(dst, ArchiConcept::Grouping | ArchiConcept::Location) {
                return false;
            }
            if src == ArchiConcept::Product {
                return matches!(
                    dst,
                    ArchiConcept::Product
                        | ArchiConcept::BusinessService
                        | ArchiConcept::Contract
                        | ArchiConcept::ApplicationService
                        | ArchiConcept::TechnologyService
                        | ArchiConcept::Value
                        | ArchiConcept::BusinessObject
                        | ArchiConcept::DataObject
                );
            }
            if src == ArchiConcept::Plateau {
                return dst.layer() != ArchiLayer::Motivation;
            }
            if src == ArchiConcept::Node {
                return matches!(
                    dst,
                    ArchiConcept::Node
                        | ArchiConcept::Device
                        | ArchiConcept::SystemSoftware
                        | ArchiConcept::TechnologyCollaboration
                        | ArchiConcept::TechnologyInterface
                        | ArchiConcept::Artifact
                );
            }
            if src.layer() == dst.layer() {
                // Same-layer structural, behavioral, passive, strategy, motivation, or implementation grouping
                if src.aspect() == dst.aspect() {
                    return true;
                }
                if src.aspect() == ArchiAspect::ActiveStructure && dst.aspect() == ArchiAspect::ActiveStructure {
                    return true;
                }
                if src.layer() == ArchiLayer::Motivation
                    && matches!(src, ArchiConcept::Goal | ArchiConcept::Outcome | ArchiConcept::Requirement)
                    && matches!(dst, ArchiConcept::Goal | ArchiConcept::Outcome | ArchiConcept::Requirement | ArchiConcept::Constraint)
                {
                    return true;
                }
                if src == ArchiConcept::WorkPackage
                    && matches!(dst, ArchiConcept::WorkPackage | ArchiConcept::Deliverable | ArchiConcept::ImplementationEvent)
                {
                    return true;
                }
                if src == ArchiConcept::Facility && dst.layer() == ArchiLayer::Physical {
                    return true;
                }
            }
            false
        }

        ArchiRelationKind::Assignment => {
            if src == ArchiConcept::Location {
                return !is_other_container(dst);
            }
            // BusinessActor -> BusinessRole
            if src == ArchiConcept::BusinessActor
                && matches!(
                    dst,
                    ArchiConcept::BusinessRole
                        | ArchiConcept::BusinessProcess
                        | ArchiConcept::BusinessFunction
                        | ArchiConcept::BusinessInteraction
                        | ArchiConcept::BusinessEvent
                )
            {
                return true;
            }
            // Active Structure -> Behavior within same layer
            if src.layer() == dst.layer()
                && src.aspect() == ArchiAspect::ActiveStructure
                && dst.aspect() == ArchiAspect::Behavior
            {
                return true;
            }
            // Active structure -> Interface
            if src.layer() == dst.layer()
                && matches!(
                    (src, dst),
                    (ArchiConcept::BusinessActor | ArchiConcept::BusinessRole | ArchiConcept::BusinessCollaboration, ArchiConcept::BusinessInterface)
                        | (ArchiConcept::ApplicationComponent | ArchiConcept::ApplicationCollaboration, ArchiConcept::ApplicationInterface)
                        | (ArchiConcept::Node | ArchiConcept::Device | ArchiConcept::SystemSoftware | ArchiConcept::TechnologyCollaboration, ArchiConcept::TechnologyInterface)
                )
            {
                return true;
            }
            // Technology active -> Artifact
            if matches!(
                src,
                ArchiConcept::Node | ArchiConcept::Device | ArchiConcept::SystemSoftware
            ) && dst == ArchiConcept::Artifact
            {
                return true;
            }
            // Resource -> Capability / CourseOfAction
            if src == ArchiConcept::Resource
                && matches!(dst, ArchiConcept::Capability | ArchiConcept::CourseOfAction)
            {
                return true;
            }
            false
        }

        ArchiRelationKind::Realization => {
            // Internal behavior/active -> Service/Interface within same layer
            if src.layer() == dst.layer()
                && matches!(
                    dst,
                    ArchiConcept::BusinessService
                        | ArchiConcept::ApplicationService
                        | ArchiConcept::TechnologyService
                        | ArchiConcept::Product
                )
                && matches!(
                    src.aspect(),
                    ArchiAspect::ActiveStructure | ArchiAspect::Behavior
                )
            {
                return true;
            }
            // Passive -> Passive (Artifact -> DataObject, DataObject -> BusinessObject, Deliverable -> Artifact/Object)
            if matches!(
                (src, dst),
                (ArchiConcept::DataObject, ArchiConcept::BusinessObject | ArchiConcept::Contract | ArchiConcept::Representation)
                    | (ArchiConcept::Artifact, ArchiConcept::DataObject | ArchiConcept::ApplicationComponent | ArchiConcept::SystemSoftware)
                    | (ArchiConcept::Representation, ArchiConcept::BusinessObject)
                    | (ArchiConcept::Deliverable, ArchiConcept::BusinessObject | ArchiConcept::DataObject | ArchiConcept::Artifact)
                    | (ArchiConcept::Material, ArchiConcept::BusinessObject)
            ) {
                return true;
            }
            // Cross-layer realization (concrete -> abstract)
            let src_rank = layer_rank(src.layer());
            let dst_rank = layer_rank(dst.layer());
            if let (Some(sr), Some(dr)) = (src_rank, dst_rank) {
                if sr > dr && dst.layer() != ArchiLayer::Motivation {
                    return true;
                }
            }
            // Core / Strategy / Implementation -> Motivation (Goal, Outcome, Principle, Requirement, Constraint)
            if matches!(
                dst,
                ArchiConcept::Goal
                    | ArchiConcept::Outcome
                    | ArchiConcept::Principle
                    | ArchiConcept::Requirement
                    | ArchiConcept::Constraint
                    | ArchiConcept::Value
                    | ArchiConcept::Meaning
            ) && src.layer() != ArchiLayer::Motivation
            {
                return true;
            }
            // Motivation refinement: Requirement/Principle/Constraint -> Goal/Outcome
            if matches!(
                src,
                ArchiConcept::Requirement | ArchiConcept::Constraint | ArchiConcept::Principle | ArchiConcept::Outcome
            ) && matches!(dst, ArchiConcept::Goal | ArchiConcept::Outcome | ArchiConcept::Principle)
            {
                return true;
            }
            // Strategy: Capability / CourseOfAction -> ValueStream / Goal / Outcome
            if matches!(src, ArchiConcept::Capability | ArchiConcept::CourseOfAction | ArchiConcept::Resource)
                && matches!(
                    dst,
                    ArchiConcept::ValueStream
                        | ArchiConcept::Capability
                        | ArchiConcept::Goal
                        | ArchiConcept::Outcome
                )
            {
                return true;
            }
            // Implementation: WorkPackage -> Deliverable / Plateau / Core/Strategy
            if src == ArchiConcept::WorkPackage && dst.layer() != ArchiLayer::Motivation {
                return true;
            }
            if src == ArchiConcept::Plateau && matches!(dst, ArchiConcept::Goal | ArchiConcept::Outcome | ArchiConcept::Requirement) {
                return true;
            }
            false
        }

        ArchiRelationKind::Serving => {
            let is_provider = matches!(
                src,
                ArchiConcept::BusinessService
                    | ArchiConcept::ApplicationService
                    | ArchiConcept::TechnologyService
                    | ArchiConcept::BusinessInterface
                    | ArchiConcept::ApplicationInterface
                    | ArchiConcept::TechnologyInterface
                    | ArchiConcept::BusinessActor
                    | ArchiConcept::BusinessRole
                    | ArchiConcept::BusinessCollaboration
                    | ArchiConcept::ApplicationComponent
                    | ArchiConcept::ApplicationCollaboration
                    | ArchiConcept::Node
                    | ArchiConcept::Device
                    | ArchiConcept::SystemSoftware
                    | ArchiConcept::Equipment
                    | ArchiConcept::Facility
                    | ArchiConcept::Capability
            );
            let is_consumer = matches!(
                dst.aspect(),
                ArchiAspect::ActiveStructure | ArchiAspect::Behavior | ArchiAspect::Composite
            ) && !is_other_container(dst);
            if !(is_provider && is_consumer) {
                return false;
            }
            match (layer_rank(src.layer()), layer_rank(dst.layer())) {
                (Some(sr), Some(dr)) => sr >= dr || src.layer() == dst.layer(),
                _ => dst.layer() == ArchiLayer::Strategy || src.layer() == dst.layer(),
            }
        }

        ArchiRelationKind::Access => {
            matches!(
                src.aspect(),
                ArchiAspect::ActiveStructure | ArchiAspect::Behavior | ArchiAspect::Composite
            ) && matches!(
                dst.aspect(),
                ArchiAspect::PassiveStructure
            ) || (matches!(
                src,
                ArchiConcept::BusinessProcess
                    | ArchiConcept::BusinessFunction
                    | ArchiConcept::BusinessService
                    | ArchiConcept::ApplicationComponent
                    | ArchiConcept::ApplicationFunction
                    | ArchiConcept::ApplicationProcess
            ) && matches!(dst, ArchiConcept::Meaning | ArchiConcept::Value))
        }

        ArchiRelationKind::Influence => {
            matches!(dst.layer(), ArchiLayer::Motivation) && !is_other_container(src)
        }

        ArchiRelationKind::Triggering => {
            matches!(
                src.aspect(),
                ArchiAspect::Behavior | ArchiAspect::ActiveStructure | ArchiAspect::Composite
            ) && matches!(
                dst.aspect(),
                ArchiAspect::Behavior | ArchiAspect::ActiveStructure | ArchiAspect::Composite
            ) && !is_other_container(src)
                && !is_other_container(dst)
        }

        ArchiRelationKind::Flow => {
            !matches!(
                src.aspect(),
                ArchiAspect::PassiveStructure | ArchiAspect::Motivation | ArchiAspect::Other
            ) && !matches!(
                dst.aspect(),
                ArchiAspect::PassiveStructure | ArchiAspect::Motivation | ArchiAspect::Other
            )
        }
    }
}

/// Returns candidate relationships when visually nesting `child` inside `parent`.
pub fn preferred_nesting_relations(
    parent: ArchiConcept,
    child: ArchiConcept,
) -> Vec<ArchiRelationKind> {
    let candidates = [
        ArchiRelationKind::Composition,
        ArchiRelationKind::Aggregation,
        ArchiRelationKind::Assignment,
        ArchiRelationKind::Realization,
        ArchiRelationKind::Association,
    ];
    candidates
        .into_iter()
        .filter(|&r| is_valid_relation(parent, child, r))
        .collect()
}

fn layer_rank(layer: ArchiLayer) -> Option<u8> {
    match layer {
        ArchiLayer::Strategy => Some(0),
        ArchiLayer::Business => Some(1),
        ArchiLayer::Application => Some(2),
        ArchiLayer::Technology => Some(3),
        ArchiLayer::Physical => Some(4),
        ArchiLayer::Motivation | ArchiLayer::Implementation | ArchiLayer::Other => None,
    }
}
