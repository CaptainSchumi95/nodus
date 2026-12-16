pub mod matrix;
pub mod report;
pub mod xml;

use serde::{Deserialize, Serialize};

use crate::model::RelationKind;

/// Project studio mode separating Modelio-style UML/BPMN/EP from ArchiMate 3.2 Enterprise Studio.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProjectMode {
    #[default]
    Modeling,
    #[serde(rename = "archimate")]
    ArchiMate,
}

impl ProjectMode {
    pub fn label(self) -> &'static str {
        match self {
            ProjectMode::Modeling => "UML / BPMN / Process",
            ProjectMode::ArchiMate => "ArchiMate 3.2",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArchiLayer {
    Strategy,
    Business,
    Application,
    Technology,
    Physical,
    Motivation,
    Implementation,
    Other,
}

impl ArchiLayer {
    pub const ALL: &'static [ArchiLayer] = &[
        ArchiLayer::Strategy,
        ArchiLayer::Business,
        ArchiLayer::Application,
        ArchiLayer::Technology,
        ArchiLayer::Physical,
        ArchiLayer::Motivation,
        ArchiLayer::Implementation,
        ArchiLayer::Other,
    ];

    pub fn label(self) -> &'static str {
        match self {
            ArchiLayer::Strategy => "Strategy",
            ArchiLayer::Business => "Business",
            ArchiLayer::Application => "Application",
            ArchiLayer::Technology => "Technology",
            ArchiLayer::Physical => "Physical",
            ArchiLayer::Motivation => "Motivation",
            ArchiLayer::Implementation => "Implementation & Migration",
            ArchiLayer::Other => "Other",
        }
    }

    pub fn folder_slug(self) -> &'static str {
        match self {
            ArchiLayer::Strategy => "strategy",
            ArchiLayer::Business => "business",
            ArchiLayer::Application => "application",
            ArchiLayer::Technology => "technology",
            ArchiLayer::Physical => "physical",
            ArchiLayer::Motivation => "motivation",
            ArchiLayer::Implementation => "implementation",
            ArchiLayer::Other => "other",
        }
    }

    pub fn order(self) -> usize {
        match self {
            ArchiLayer::Motivation => 0,
            ArchiLayer::Strategy => 1,
            ArchiLayer::Business => 2,
            ArchiLayer::Application => 3,
            ArchiLayer::Technology => 4,
            ArchiLayer::Physical => 5,
            ArchiLayer::Implementation => 6,
            ArchiLayer::Other => 7,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArchiAspect {
    ActiveStructure,
    Behavior,
    PassiveStructure,
    Composite,
    Motivation,
    Other,
    Junction,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArchiConcept {
    // Strategy
    Resource,
    Capability,
    ValueStream,
    CourseOfAction,
    // Business
    BusinessActor,
    BusinessRole,
    BusinessCollaboration,
    BusinessInterface,
    BusinessProcess,
    BusinessFunction,
    BusinessInteraction,
    BusinessEvent,
    BusinessService,
    BusinessObject,
    Contract,
    Representation,
    Product,
    // Application
    ApplicationComponent,
    ApplicationCollaboration,
    ApplicationInterface,
    ApplicationFunction,
    ApplicationInteraction,
    ApplicationProcess,
    ApplicationEvent,
    ApplicationService,
    DataObject,
    // Technology
    Node,
    Device,
    SystemSoftware,
    TechnologyCollaboration,
    TechnologyInterface,
    Path,
    CommunicationNetwork,
    TechnologyFunction,
    TechnologyProcess,
    TechnologyInteraction,
    TechnologyEvent,
    TechnologyService,
    Artifact,
    // Physical
    Equipment,
    Facility,
    DistributionNetwork,
    Material,
    // Motivation
    Stakeholder,
    Driver,
    Assessment,
    Goal,
    Outcome,
    Principle,
    Requirement,
    Constraint,
    Meaning,
    Value,
    // Implementation & Migration
    WorkPackage,
    Deliverable,
    ImplementationEvent,
    Plateau,
    Gap,
    // Other / Composite / Junctions
    Grouping,
    Location,
    AndJunction,
    OrJunction,
}

impl ArchiConcept {
    pub const ALL: &'static [ArchiConcept] = &[
        ArchiConcept::Resource,
        ArchiConcept::Capability,
        ArchiConcept::ValueStream,
        ArchiConcept::CourseOfAction,
        ArchiConcept::BusinessActor,
        ArchiConcept::BusinessRole,
        ArchiConcept::BusinessCollaboration,
        ArchiConcept::BusinessInterface,
        ArchiConcept::BusinessProcess,
        ArchiConcept::BusinessFunction,
        ArchiConcept::BusinessInteraction,
        ArchiConcept::BusinessEvent,
        ArchiConcept::BusinessService,
        ArchiConcept::BusinessObject,
        ArchiConcept::Contract,
        ArchiConcept::Representation,
        ArchiConcept::Product,
        ArchiConcept::ApplicationComponent,
        ArchiConcept::ApplicationCollaboration,
        ArchiConcept::ApplicationInterface,
        ArchiConcept::ApplicationFunction,
        ArchiConcept::ApplicationInteraction,
        ArchiConcept::ApplicationProcess,
        ArchiConcept::ApplicationEvent,
        ArchiConcept::ApplicationService,
        ArchiConcept::DataObject,
        ArchiConcept::Node,
        ArchiConcept::Device,
        ArchiConcept::SystemSoftware,
        ArchiConcept::TechnologyCollaboration,
        ArchiConcept::TechnologyInterface,
        ArchiConcept::Path,
        ArchiConcept::CommunicationNetwork,
        ArchiConcept::TechnologyFunction,
        ArchiConcept::TechnologyProcess,
        ArchiConcept::TechnologyInteraction,
        ArchiConcept::TechnologyEvent,
        ArchiConcept::TechnologyService,
        ArchiConcept::Artifact,
        ArchiConcept::Equipment,
        ArchiConcept::Facility,
        ArchiConcept::DistributionNetwork,
        ArchiConcept::Material,
        ArchiConcept::Stakeholder,
        ArchiConcept::Driver,
        ArchiConcept::Assessment,
        ArchiConcept::Goal,
        ArchiConcept::Outcome,
        ArchiConcept::Principle,
        ArchiConcept::Requirement,
        ArchiConcept::Constraint,
        ArchiConcept::Meaning,
        ArchiConcept::Value,
        ArchiConcept::WorkPackage,
        ArchiConcept::Deliverable,
        ArchiConcept::ImplementationEvent,
        ArchiConcept::Plateau,
        ArchiConcept::Gap,
        ArchiConcept::Grouping,
        ArchiConcept::Location,
        ArchiConcept::AndJunction,
        ArchiConcept::OrJunction,
    ];

    pub fn layer(self) -> ArchiLayer {
        match self {
            ArchiConcept::Resource
            | ArchiConcept::Capability
            | ArchiConcept::ValueStream
            | ArchiConcept::CourseOfAction => ArchiLayer::Strategy,
            ArchiConcept::BusinessActor
            | ArchiConcept::BusinessRole
            | ArchiConcept::BusinessCollaboration
            | ArchiConcept::BusinessInterface
            | ArchiConcept::BusinessProcess
            | ArchiConcept::BusinessFunction
            | ArchiConcept::BusinessInteraction
            | ArchiConcept::BusinessEvent
            | ArchiConcept::BusinessService
            | ArchiConcept::BusinessObject
            | ArchiConcept::Contract
            | ArchiConcept::Representation
            | ArchiConcept::Product => ArchiLayer::Business,
            ArchiConcept::ApplicationComponent
            | ArchiConcept::ApplicationCollaboration
            | ArchiConcept::ApplicationInterface
            | ArchiConcept::ApplicationFunction
            | ArchiConcept::ApplicationInteraction
            | ArchiConcept::ApplicationProcess
            | ArchiConcept::ApplicationEvent
            | ArchiConcept::ApplicationService
            | ArchiConcept::DataObject => ArchiLayer::Application,
            ArchiConcept::Node
            | ArchiConcept::Device
            | ArchiConcept::SystemSoftware
            | ArchiConcept::TechnologyCollaboration
            | ArchiConcept::TechnologyInterface
            | ArchiConcept::Path
            | ArchiConcept::CommunicationNetwork
            | ArchiConcept::TechnologyFunction
            | ArchiConcept::TechnologyProcess
            | ArchiConcept::TechnologyInteraction
            | ArchiConcept::TechnologyEvent
            | ArchiConcept::TechnologyService
            | ArchiConcept::Artifact => ArchiLayer::Technology,
            ArchiConcept::Equipment
            | ArchiConcept::Facility
            | ArchiConcept::DistributionNetwork
            | ArchiConcept::Material => ArchiLayer::Physical,
            ArchiConcept::Stakeholder
            | ArchiConcept::Driver
            | ArchiConcept::Assessment
            | ArchiConcept::Goal
            | ArchiConcept::Outcome
            | ArchiConcept::Principle
            | ArchiConcept::Requirement
            | ArchiConcept::Constraint
            | ArchiConcept::Meaning
            | ArchiConcept::Value => ArchiLayer::Motivation,
            ArchiConcept::WorkPackage
            | ArchiConcept::Deliverable
            | ArchiConcept::ImplementationEvent
            | ArchiConcept::Plateau
            | ArchiConcept::Gap => ArchiLayer::Implementation,
            ArchiConcept::Grouping
            | ArchiConcept::Location
            | ArchiConcept::AndJunction
            | ArchiConcept::OrJunction => ArchiLayer::Other,
        }
    }

    pub fn aspect(self) -> ArchiAspect {
        match self {
            ArchiConcept::Resource => ArchiAspect::Composite,
            ArchiConcept::Capability | ArchiConcept::ValueStream | ArchiConcept::CourseOfAction => {
                ArchiAspect::Behavior
            }
            ArchiConcept::BusinessActor
            | ArchiConcept::BusinessRole
            | ArchiConcept::BusinessCollaboration
            | ArchiConcept::BusinessInterface
            | ArchiConcept::ApplicationComponent
            | ArchiConcept::ApplicationCollaboration
            | ArchiConcept::ApplicationInterface
            | ArchiConcept::Node
            | ArchiConcept::Device
            | ArchiConcept::SystemSoftware
            | ArchiConcept::TechnologyCollaboration
            | ArchiConcept::TechnologyInterface
            | ArchiConcept::Path
            | ArchiConcept::CommunicationNetwork
            | ArchiConcept::Equipment
            | ArchiConcept::Facility
            | ArchiConcept::DistributionNetwork => ArchiAspect::ActiveStructure,
            ArchiConcept::BusinessProcess
            | ArchiConcept::BusinessFunction
            | ArchiConcept::BusinessInteraction
            | ArchiConcept::BusinessEvent
            | ArchiConcept::BusinessService
            | ArchiConcept::ApplicationFunction
            | ArchiConcept::ApplicationInteraction
            | ArchiConcept::ApplicationProcess
            | ArchiConcept::ApplicationEvent
            | ArchiConcept::ApplicationService
            | ArchiConcept::TechnologyFunction
            | ArchiConcept::TechnologyProcess
            | ArchiConcept::TechnologyInteraction
            | ArchiConcept::TechnologyEvent
            | ArchiConcept::TechnologyService
            | ArchiConcept::WorkPackage
            | ArchiConcept::ImplementationEvent => ArchiAspect::Behavior,
            ArchiConcept::BusinessObject
            | ArchiConcept::Contract
            | ArchiConcept::Representation
            | ArchiConcept::DataObject
            | ArchiConcept::Artifact
            | ArchiConcept::Material
            | ArchiConcept::Deliverable => ArchiAspect::PassiveStructure,
            ArchiConcept::Product | ArchiConcept::Plateau | ArchiConcept::Gap => {
                ArchiAspect::Composite
            }
            ArchiConcept::Stakeholder
            | ArchiConcept::Driver
            | ArchiConcept::Assessment
            | ArchiConcept::Goal
            | ArchiConcept::Outcome
            | ArchiConcept::Principle
            | ArchiConcept::Requirement
            | ArchiConcept::Constraint
            | ArchiConcept::Meaning
            | ArchiConcept::Value => ArchiAspect::Motivation,
            ArchiConcept::Grouping | ArchiConcept::Location => ArchiAspect::Other,
            ArchiConcept::AndJunction | ArchiConcept::OrJunction => ArchiAspect::Junction,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            ArchiConcept::Resource => "Resource",
            ArchiConcept::Capability => "Capability",
            ArchiConcept::ValueStream => "Value Stream",
            ArchiConcept::CourseOfAction => "Course of Action",
            ArchiConcept::BusinessActor => "Business Actor",
            ArchiConcept::BusinessRole => "Business Role",
            ArchiConcept::BusinessCollaboration => "Business Collaboration",
            ArchiConcept::BusinessInterface => "Business Interface",
            ArchiConcept::BusinessProcess => "Business Process",
            ArchiConcept::BusinessFunction => "Business Function",
            ArchiConcept::BusinessInteraction => "Business Interaction",
            ArchiConcept::BusinessEvent => "Business Event",
            ArchiConcept::BusinessService => "Business Service",
            ArchiConcept::BusinessObject => "Business Object",
            ArchiConcept::Contract => "Contract",
            ArchiConcept::Representation => "Representation",
            ArchiConcept::Product => "Product",
            ArchiConcept::ApplicationComponent => "Application Component",
            ArchiConcept::ApplicationCollaboration => "Application Collaboration",
            ArchiConcept::ApplicationInterface => "Application Interface",
            ArchiConcept::ApplicationFunction => "Application Function",
            ArchiConcept::ApplicationInteraction => "Application Interaction",
            ArchiConcept::ApplicationProcess => "Application Process",
            ArchiConcept::ApplicationEvent => "Application Event",
            ArchiConcept::ApplicationService => "Application Service",
            ArchiConcept::DataObject => "Data Object",
            ArchiConcept::Node => "Node",
            ArchiConcept::Device => "Device",
            ArchiConcept::SystemSoftware => "System Software",
            ArchiConcept::TechnologyCollaboration => "Technology Collaboration",
            ArchiConcept::TechnologyInterface => "Technology Interface",
            ArchiConcept::Path => "Path",
            ArchiConcept::CommunicationNetwork => "Communication Network",
            ArchiConcept::TechnologyFunction => "Technology Function",
            ArchiConcept::TechnologyProcess => "Technology Process",
            ArchiConcept::TechnologyInteraction => "Technology Interaction",
            ArchiConcept::TechnologyEvent => "Technology Event",
            ArchiConcept::TechnologyService => "Technology Service",
            ArchiConcept::Artifact => "Artifact",
            ArchiConcept::Equipment => "Equipment",
            ArchiConcept::Facility => "Facility",
            ArchiConcept::DistributionNetwork => "Distribution Network",
            ArchiConcept::Material => "Material",
            ArchiConcept::Stakeholder => "Stakeholder",
            ArchiConcept::Driver => "Driver",
            ArchiConcept::Assessment => "Assessment",
            ArchiConcept::Goal => "Goal",
            ArchiConcept::Outcome => "Outcome",
            ArchiConcept::Principle => "Principle",
            ArchiConcept::Requirement => "Requirement",
            ArchiConcept::Constraint => "Constraint",
            ArchiConcept::Meaning => "Meaning",
            ArchiConcept::Value => "Value",
            ArchiConcept::WorkPackage => "Work Package",
            ArchiConcept::Deliverable => "Deliverable",
            ArchiConcept::ImplementationEvent => "Implementation Event",
            ArchiConcept::Plateau => "Plateau",
            ArchiConcept::Gap => "Gap",
            ArchiConcept::Grouping => "Grouping",
            ArchiConcept::Location => "Location",
            ArchiConcept::AndJunction => "And Junction",
            ArchiConcept::OrJunction => "Or Junction",
        }
    }

    pub fn slug(self) -> &'static str {
        match self {
            ArchiConcept::Resource => "resource",
            ArchiConcept::Capability => "capability",
            ArchiConcept::ValueStream => "value_stream",
            ArchiConcept::CourseOfAction => "course_of_action",
            ArchiConcept::BusinessActor => "business_actor",
            ArchiConcept::BusinessRole => "business_role",
            ArchiConcept::BusinessCollaboration => "business_collaboration",
            ArchiConcept::BusinessInterface => "business_interface",
            ArchiConcept::BusinessProcess => "business_process",
            ArchiConcept::BusinessFunction => "business_function",
            ArchiConcept::BusinessInteraction => "business_interaction",
            ArchiConcept::BusinessEvent => "business_event",
            ArchiConcept::BusinessService => "business_service",
            ArchiConcept::BusinessObject => "business_object",
            ArchiConcept::Contract => "contract",
            ArchiConcept::Representation => "representation",
            ArchiConcept::Product => "product",
            ArchiConcept::ApplicationComponent => "application_component",
            ArchiConcept::ApplicationCollaboration => "application_collaboration",
            ArchiConcept::ApplicationInterface => "application_interface",
            ArchiConcept::ApplicationFunction => "application_function",
            ArchiConcept::ApplicationInteraction => "application_interaction",
            ArchiConcept::ApplicationProcess => "application_process",
            ArchiConcept::ApplicationEvent => "application_event",
            ArchiConcept::ApplicationService => "application_service",
            ArchiConcept::DataObject => "data_object",
            ArchiConcept::Node => "node",
            ArchiConcept::Device => "device",
            ArchiConcept::SystemSoftware => "system_software",
            ArchiConcept::TechnologyCollaboration => "technology_collaboration",
            ArchiConcept::TechnologyInterface => "technology_interface",
            ArchiConcept::Path => "path",
            ArchiConcept::CommunicationNetwork => "communication_network",
            ArchiConcept::TechnologyFunction => "technology_function",
            ArchiConcept::TechnologyProcess => "technology_process",
            ArchiConcept::TechnologyInteraction => "technology_interaction",
            ArchiConcept::TechnologyEvent => "technology_event",
            ArchiConcept::TechnologyService => "technology_service",
            ArchiConcept::Artifact => "artifact",
            ArchiConcept::Equipment => "equipment",
            ArchiConcept::Facility => "facility",
            ArchiConcept::DistributionNetwork => "distribution_network",
            ArchiConcept::Material => "material",
            ArchiConcept::Stakeholder => "stakeholder",
            ArchiConcept::Driver => "driver",
            ArchiConcept::Assessment => "assessment",
            ArchiConcept::Goal => "goal",
            ArchiConcept::Outcome => "outcome",
            ArchiConcept::Principle => "principle",
            ArchiConcept::Requirement => "requirement",
            ArchiConcept::Constraint => "constraint",
            ArchiConcept::Meaning => "meaning",
            ArchiConcept::Value => "value",
            ArchiConcept::WorkPackage => "work_package",
            ArchiConcept::Deliverable => "deliverable",
            ArchiConcept::ImplementationEvent => "implementation_event",
            ArchiConcept::Plateau => "plateau",
            ArchiConcept::Gap => "gap",
            ArchiConcept::Grouping => "grouping",
            ArchiConcept::Location => "location",
            ArchiConcept::AndJunction => "and_junction",
            ArchiConcept::OrJunction => "or_junction",
        }
    }

    pub fn from_slug(s: &str) -> Option<Self> {
        let norm = s.trim().to_ascii_lowercase().replace('-', "_");
        Self::ALL.iter().copied().find(|c| c.slug() == norm)
    }

    pub fn to_exchange_type(self) -> &'static str {
        match self {
            ArchiConcept::Resource => "Resource",
            ArchiConcept::Capability => "Capability",
            ArchiConcept::ValueStream => "ValueStream",
            ArchiConcept::CourseOfAction => "CourseOfAction",
            ArchiConcept::BusinessActor => "BusinessActor",
            ArchiConcept::BusinessRole => "BusinessRole",
            ArchiConcept::BusinessCollaboration => "BusinessCollaboration",
            ArchiConcept::BusinessInterface => "BusinessInterface",
            ArchiConcept::BusinessProcess => "BusinessProcess",
            ArchiConcept::BusinessFunction => "BusinessFunction",
            ArchiConcept::BusinessInteraction => "BusinessInteraction",
            ArchiConcept::BusinessEvent => "BusinessEvent",
            ArchiConcept::BusinessService => "BusinessService",
            ArchiConcept::BusinessObject => "BusinessObject",
            ArchiConcept::Contract => "Contract",
            ArchiConcept::Representation => "Representation",
            ArchiConcept::Product => "Product",
            ArchiConcept::ApplicationComponent => "ApplicationComponent",
            ArchiConcept::ApplicationCollaboration => "ApplicationCollaboration",
            ArchiConcept::ApplicationInterface => "ApplicationInterface",
            ArchiConcept::ApplicationFunction => "ApplicationFunction",
            ArchiConcept::ApplicationInteraction => "ApplicationInteraction",
            ArchiConcept::ApplicationProcess => "ApplicationProcess",
            ArchiConcept::ApplicationEvent => "ApplicationEvent",
            ArchiConcept::ApplicationService => "ApplicationService",
            ArchiConcept::DataObject => "DataObject",
            ArchiConcept::Node => "Node",
            ArchiConcept::Device => "Device",
            ArchiConcept::SystemSoftware => "SystemSoftware",
            ArchiConcept::TechnologyCollaboration => "TechnologyCollaboration",
            ArchiConcept::TechnologyInterface => "TechnologyInterface",
            ArchiConcept::Path => "Path",
            ArchiConcept::CommunicationNetwork => "CommunicationNetwork",
            ArchiConcept::TechnologyFunction => "TechnologyFunction",
            ArchiConcept::TechnologyProcess => "TechnologyProcess",
            ArchiConcept::TechnologyInteraction => "TechnologyInteraction",
            ArchiConcept::TechnologyEvent => "TechnologyEvent",
            ArchiConcept::TechnologyService => "TechnologyService",
            ArchiConcept::Artifact => "Artifact",
            ArchiConcept::Equipment => "Equipment",
            ArchiConcept::Facility => "Facility",
            ArchiConcept::DistributionNetwork => "DistributionNetwork",
            ArchiConcept::Material => "Material",
            ArchiConcept::Stakeholder => "Stakeholder",
            ArchiConcept::Driver => "Driver",
            ArchiConcept::Assessment => "Assessment",
            ArchiConcept::Goal => "Goal",
            ArchiConcept::Outcome => "Outcome",
            ArchiConcept::Principle => "Principle",
            ArchiConcept::Requirement => "Requirement",
            ArchiConcept::Constraint => "Constraint",
            ArchiConcept::Meaning => "Meaning",
            ArchiConcept::Value => "Value",
            ArchiConcept::WorkPackage => "WorkPackage",
            ArchiConcept::Deliverable => "Deliverable",
            ArchiConcept::ImplementationEvent => "ImplementationEvent",
            ArchiConcept::Plateau => "Plateau",
            ArchiConcept::Gap => "Gap",
            ArchiConcept::Grouping => "Grouping",
            ArchiConcept::Location => "Location",
            ArchiConcept::AndJunction => "AndJunction",
            ArchiConcept::OrJunction => "OrJunction",
        }
    }

    pub fn from_exchange_type(raw: &str) -> Option<Self> {
        let norm = raw
            .trim()
            .rsplit(':')
            .next()
            .unwrap_or(raw)
            .trim()
            .to_ascii_lowercase();
        match norm.as_str() {
            "junction" => Some(ArchiConcept::AndJunction),
            _ => Self::ALL
                .iter()
                .copied()
                .find(|c| c.to_exchange_type().eq_ignore_ascii_case(&norm)),
        }
    }

    pub fn to_archi_xsi_type(self) -> String {
        match self {
            ArchiConcept::AndJunction => "archimate:Junction".to_string(),
            _ => format!("archimate:{}", self.to_exchange_type()),
        }
    }

    pub fn from_archi_xsi_type(raw: &str) -> Option<Self> {
        Self::from_exchange_type(raw)
    }

    pub fn default_size(self) -> (f64, f64) {
        match self {
            ArchiConcept::AndJunction | ArchiConcept::OrJunction => (22.0, 22.0),
            ArchiConcept::Grouping => (380.0, 210.0),
            ArchiConcept::Location => (320.0, 180.0),
            ArchiConcept::Plateau | ArchiConcept::Product | ArchiConcept::ValueStream => {
                (220.0, 74.0)
            }
            _ => (164.0, 62.0),
        }
    }

    pub fn is_container_like(self) -> bool {
        matches!(
            self,
            ArchiConcept::Grouping
                | ArchiConcept::Location
                | ArchiConcept::Product
                | ArchiConcept::Plateau
                | ArchiConcept::ApplicationComponent
                | ArchiConcept::ApplicationCollaboration
                | ArchiConcept::Node
                | ArchiConcept::Device
                | ArchiConcept::SystemSoftware
                | ArchiConcept::TechnologyCollaboration
                | ArchiConcept::Facility
                | ArchiConcept::BusinessActor
                | ArchiConcept::BusinessRole
                | ArchiConcept::BusinessCollaboration
                | ArchiConcept::BusinessProcess
                | ArchiConcept::BusinessFunction
                | ArchiConcept::ApplicationFunction
                | ArchiConcept::ApplicationProcess
                | ArchiConcept::TechnologyFunction
                | ArchiConcept::TechnologyProcess
                | ArchiConcept::Capability
                | ArchiConcept::ValueStream
                | ArchiConcept::WorkPackage
        )
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArchiRelationKind {
    Composition,
    Aggregation,
    Assignment,
    Realization,
    Serving,
    Access,
    Influence,
    Association,
    Triggering,
    Flow,
    Specialization,
}

impl ArchiRelationKind {
    pub const ALL: &'static [ArchiRelationKind] = &[
        ArchiRelationKind::Composition,
        ArchiRelationKind::Aggregation,
        ArchiRelationKind::Assignment,
        ArchiRelationKind::Realization,
        ArchiRelationKind::Serving,
        ArchiRelationKind::Access,
        ArchiRelationKind::Influence,
        ArchiRelationKind::Association,
        ArchiRelationKind::Triggering,
        ArchiRelationKind::Flow,
        ArchiRelationKind::Specialization,
    ];

    pub fn label(self) -> &'static str {
        match self {
            ArchiRelationKind::Composition => "Composition",
            ArchiRelationKind::Aggregation => "Aggregation",
            ArchiRelationKind::Assignment => "Assignment",
            ArchiRelationKind::Realization => "Realization",
            ArchiRelationKind::Serving => "Serving",
            ArchiRelationKind::Access => "Access",
            ArchiRelationKind::Influence => "Influence",
            ArchiRelationKind::Association => "Association",
            ArchiRelationKind::Triggering => "Triggering",
            ArchiRelationKind::Flow => "Flow",
            ArchiRelationKind::Specialization => "Specialization",
        }
    }

    pub fn slug(self) -> &'static str {
        match self {
            ArchiRelationKind::Composition => "composition",
            ArchiRelationKind::Aggregation => "aggregation",
            ArchiRelationKind::Assignment => "assignment",
            ArchiRelationKind::Realization => "realization",
            ArchiRelationKind::Serving => "serving",
            ArchiRelationKind::Access => "access",
            ArchiRelationKind::Influence => "influence",
            ArchiRelationKind::Association => "association",
            ArchiRelationKind::Triggering => "triggering",
            ArchiRelationKind::Flow => "flow",
            ArchiRelationKind::Specialization => "specialization",
        }
    }

    pub fn to_relation_kind(self) -> RelationKind {
        match self {
            ArchiRelationKind::Composition => RelationKind::ArchiComposition,
            ArchiRelationKind::Aggregation => RelationKind::ArchiAggregation,
            ArchiRelationKind::Assignment => RelationKind::ArchiAssignment,
            ArchiRelationKind::Realization => RelationKind::ArchiRealization,
            ArchiRelationKind::Serving => RelationKind::ArchiServing,
            ArchiRelationKind::Access => RelationKind::ArchiAccess,
            ArchiRelationKind::Influence => RelationKind::ArchiInfluence,
            ArchiRelationKind::Association => RelationKind::ArchiAssociation,
            ArchiRelationKind::Triggering => RelationKind::ArchiTriggering,
            ArchiRelationKind::Flow => RelationKind::ArchiFlow,
            ArchiRelationKind::Specialization => RelationKind::ArchiSpecialization,
        }
    }

    pub fn from_relation_kind(kind: RelationKind) -> Option<Self> {
        match kind {
            RelationKind::ArchiComposition => Some(ArchiRelationKind::Composition),
            RelationKind::ArchiAggregation => Some(ArchiRelationKind::Aggregation),
            RelationKind::ArchiAssignment => Some(ArchiRelationKind::Assignment),
            RelationKind::ArchiRealization => Some(ArchiRelationKind::Realization),
            RelationKind::ArchiServing => Some(ArchiRelationKind::Serving),
            RelationKind::ArchiAccess => Some(ArchiRelationKind::Access),
            RelationKind::ArchiInfluence => Some(ArchiRelationKind::Influence),
            RelationKind::ArchiAssociation => Some(ArchiRelationKind::Association),
            RelationKind::ArchiTriggering => Some(ArchiRelationKind::Triggering),
            RelationKind::ArchiFlow => Some(ArchiRelationKind::Flow),
            RelationKind::ArchiSpecialization => Some(ArchiRelationKind::Specialization),
            _ => None,
        }
    }

    pub fn to_archi_xsi_type(self) -> &'static str {
        match self {
            ArchiRelationKind::Composition => "archimate:CompositionRelationship",
            ArchiRelationKind::Aggregation => "archimate:AggregationRelationship",
            ArchiRelationKind::Assignment => "archimate:AssignmentRelationship",
            ArchiRelationKind::Realization => "archimate:RealizationRelationship",
            ArchiRelationKind::Serving => "archimate:ServingRelationship",
            ArchiRelationKind::Access => "archimate:AccessRelationship",
            ArchiRelationKind::Influence => "archimate:InfluenceRelationship",
            ArchiRelationKind::Association => "archimate:AssociationRelationship",
            ArchiRelationKind::Triggering => "archimate:TriggeringRelationship",
            ArchiRelationKind::Flow => "archimate:FlowRelationship",
            ArchiRelationKind::Specialization => "archimate:SpecializationRelationship",
        }
    }

    pub fn from_archi_xsi_type(raw: &str) -> Option<Self> {
        let norm = raw
            .trim()
            .rsplit(':')
            .next()
            .unwrap_or(raw)
            .trim()
            .to_ascii_lowercase();
        match norm.as_str() {
            "compositionrelationship" | "composition" => Some(ArchiRelationKind::Composition),
            "aggregationrelationship" | "aggregation" => Some(ArchiRelationKind::Aggregation),
            "assignmentrelationship" | "assignment" => Some(ArchiRelationKind::Assignment),
            "realizationrelationship" | "realisationrelationship" | "realization" => {
                Some(ArchiRelationKind::Realization)
            }
            "servingrelationship" | "usedbyrelationship" | "serving" => {
                Some(ArchiRelationKind::Serving)
            }
            "accessrelationship" | "access" => Some(ArchiRelationKind::Access),
            "influencerelationship" | "influence" => Some(ArchiRelationKind::Influence),
            "associationrelationship" | "association" => Some(ArchiRelationKind::Association),
            "triggeringrelationship" | "triggering" => Some(ArchiRelationKind::Triggering),
            "flowrelationship" | "flow" => Some(ArchiRelationKind::Flow),
            "specializationrelationship" | "specialisationrelationship" | "specialization" => {
                Some(ArchiRelationKind::Specialization)
            }
            _ => None,
        }
    }

    pub fn to_exchange_type(self) -> &'static str {
        match self {
            ArchiRelationKind::Composition => "Composition",
            ArchiRelationKind::Aggregation => "Aggregation",
            ArchiRelationKind::Assignment => "Assignment",
            ArchiRelationKind::Realization => "Realization",
            ArchiRelationKind::Serving => "Serving",
            ArchiRelationKind::Access => "Access",
            ArchiRelationKind::Influence => "Influence",
            ArchiRelationKind::Association => "Association",
            ArchiRelationKind::Triggering => "Triggering",
            ArchiRelationKind::Flow => "Flow",
            ArchiRelationKind::Specialization => "Specialization",
        }
    }

    pub fn from_exchange_type(raw: &str) -> Option<Self> {
        Self::from_archi_xsi_type(raw)
    }

    pub fn from_slug(s: &str) -> Option<Self> {
        let norm = s
            .trim()
            .to_ascii_lowercase()
            .trim_start_matches("archi_")
            .to_string();
        Self::ALL.iter().copied().find(|r| r.slug() == norm)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArchiAccessType {
    #[default]
    Access,
    Read,
    Write,
    ReadWrite,
}

impl ArchiAccessType {
    pub fn as_exchange_str(self) -> &'static str {
        match self {
            ArchiAccessType::Access => "Access",
            ArchiAccessType::Read => "Read",
            ArchiAccessType::Write => "Write",
            ArchiAccessType::ReadWrite => "ReadWrite",
        }
    }

    pub fn from_str_loose(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "read" | "1" => ArchiAccessType::Read,
            "write" | "2" => ArchiAccessType::Write,
            "readwrite" | "read_write" | "3" => ArchiAccessType::ReadWrite,
            _ => ArchiAccessType::Access,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArchiViewpoint {
    #[default]
    Total,
    Organization,
    ApplicationCooperation,
    ApplicationUsage,
    BusinessProcessCooperation,
    Product,
    Layered,
    Physical,
    ServiceRealization,
    Technology,
    TechnologyUsage,
    InformationStructure,
    Stakeholder,
    GoalRealization,
    RequirementsRealization,
    Motivation,
    Strategy,
    CapabilityMap,
    OutcomeRealization,
    ResourceMap,
    Project,
    Migration,
    ImplementationAndMigration,
}

impl ArchiViewpoint {
    pub const ALL: &'static [ArchiViewpoint] = &[
        ArchiViewpoint::Total,
        ArchiViewpoint::Layered,
        ArchiViewpoint::Organization,
        ArchiViewpoint::BusinessProcessCooperation,
        ArchiViewpoint::Product,
        ArchiViewpoint::ApplicationCooperation,
        ArchiViewpoint::ApplicationUsage,
        ArchiViewpoint::ServiceRealization,
        ArchiViewpoint::InformationStructure,
        ArchiViewpoint::Technology,
        ArchiViewpoint::TechnologyUsage,
        ArchiViewpoint::Physical,
        ArchiViewpoint::Motivation,
        ArchiViewpoint::Stakeholder,
        ArchiViewpoint::GoalRealization,
        ArchiViewpoint::RequirementsRealization,
        ArchiViewpoint::Strategy,
        ArchiViewpoint::CapabilityMap,
        ArchiViewpoint::OutcomeRealization,
        ArchiViewpoint::ResourceMap,
        ArchiViewpoint::Project,
        ArchiViewpoint::Migration,
        ArchiViewpoint::ImplementationAndMigration,
    ];

    pub fn label(self) -> &'static str {
        match self {
            ArchiViewpoint::Total => "Total (Unrestricted)",
            ArchiViewpoint::Organization => "Organization",
            ArchiViewpoint::ApplicationCooperation => "Application Cooperation",
            ArchiViewpoint::ApplicationUsage => "Application Usage",
            ArchiViewpoint::BusinessProcessCooperation => "Business Process Cooperation",
            ArchiViewpoint::Product => "Product",
            ArchiViewpoint::Layered => "Layered",
            ArchiViewpoint::Physical => "Physical",
            ArchiViewpoint::ServiceRealization => "Service Realization",
            ArchiViewpoint::Technology => "Technology",
            ArchiViewpoint::TechnologyUsage => "Technology Usage",
            ArchiViewpoint::InformationStructure => "Information Structure",
            ArchiViewpoint::Stakeholder => "Stakeholder",
            ArchiViewpoint::GoalRealization => "Goal Realization",
            ArchiViewpoint::RequirementsRealization => "Requirements Realization",
            ArchiViewpoint::Motivation => "Motivation",
            ArchiViewpoint::Strategy => "Strategy",
            ArchiViewpoint::CapabilityMap => "Capability Map",
            ArchiViewpoint::OutcomeRealization => "Outcome Realization",
            ArchiViewpoint::ResourceMap => "Resource Map",
            ArchiViewpoint::Project => "Project",
            ArchiViewpoint::Migration => "Migration",
            ArchiViewpoint::ImplementationAndMigration => "Implementation & Migration",
        }
    }

    pub fn slug(self) -> &'static str {
        match self {
            ArchiViewpoint::Total => "total",
            ArchiViewpoint::Organization => "organization",
            ArchiViewpoint::ApplicationCooperation => "application_cooperation",
            ArchiViewpoint::ApplicationUsage => "application_usage",
            ArchiViewpoint::BusinessProcessCooperation => "business_process_cooperation",
            ArchiViewpoint::Product => "product",
            ArchiViewpoint::Layered => "layered",
            ArchiViewpoint::Physical => "physical",
            ArchiViewpoint::ServiceRealization => "service_realization",
            ArchiViewpoint::Technology => "technology",
            ArchiViewpoint::TechnologyUsage => "technology_usage",
            ArchiViewpoint::InformationStructure => "information_structure",
            ArchiViewpoint::Stakeholder => "stakeholder",
            ArchiViewpoint::GoalRealization => "goal_realization",
            ArchiViewpoint::RequirementsRealization => "requirements_realization",
            ArchiViewpoint::Motivation => "motivation",
            ArchiViewpoint::Strategy => "strategy",
            ArchiViewpoint::CapabilityMap => "capability_map",
            ArchiViewpoint::OutcomeRealization => "outcome_realization",
            ArchiViewpoint::ResourceMap => "resource_map",
            ArchiViewpoint::Project => "project",
            ArchiViewpoint::Migration => "migration",
            ArchiViewpoint::ImplementationAndMigration => "implementation_and_migration",
        }
    }

    pub fn from_slug(s: &str) -> Option<Self> {
        let norm = s.trim().to_ascii_lowercase().replace('-', "_");
        if norm.is_empty() || norm == "none" {
            return Some(ArchiViewpoint::Total);
        }
        Self::ALL.iter().copied().find(|v| v.slug() == norm)
    }

    pub fn allows_concept(self, c: ArchiConcept) -> bool {
        if matches!(
            c,
            ArchiConcept::Grouping
                | ArchiConcept::Location
                | ArchiConcept::AndJunction
                | ArchiConcept::OrJunction
        ) {
            return true;
        }
        match self {
            ArchiViewpoint::Total | ArchiViewpoint::Layered => true,
            ArchiViewpoint::Organization => matches!(
                c,
                ArchiConcept::BusinessActor
                    | ArchiConcept::BusinessRole
                    | ArchiConcept::BusinessCollaboration
                    | ArchiConcept::BusinessInterface
            ),
            ArchiViewpoint::ApplicationCooperation => {
                c.layer() == ArchiLayer::Application
                    || matches!(c, ArchiConcept::Node | ArchiConcept::SystemSoftware)
            }
            ArchiViewpoint::ApplicationUsage => matches!(
                c,
                ArchiConcept::ApplicationComponent
                    | ArchiConcept::ApplicationCollaboration
                    | ArchiConcept::ApplicationInterface
                    | ArchiConcept::ApplicationFunction
                    | ArchiConcept::ApplicationProcess
                    | ArchiConcept::ApplicationInteraction
                    | ArchiConcept::ApplicationEvent
                    | ArchiConcept::ApplicationService
                    | ArchiConcept::DataObject
                    | ArchiConcept::BusinessRole
                    | ArchiConcept::BusinessActor
                    | ArchiConcept::BusinessProcess
                    | ArchiConcept::BusinessFunction
                    | ArchiConcept::BusinessInteraction
                    | ArchiConcept::BusinessEvent
            ),
            ArchiViewpoint::BusinessProcessCooperation => matches!(
                c,
                ArchiConcept::BusinessActor
                    | ArchiConcept::BusinessRole
                    | ArchiConcept::BusinessCollaboration
                    | ArchiConcept::BusinessInterface
                    | ArchiConcept::BusinessProcess
                    | ArchiConcept::BusinessFunction
                    | ArchiConcept::BusinessInteraction
                    | ArchiConcept::BusinessEvent
                    | ArchiConcept::BusinessService
                    | ArchiConcept::BusinessObject
                    | ArchiConcept::Representation
                    | ArchiConcept::ApplicationService
            ),
            ArchiViewpoint::Product => matches!(
                c,
                ArchiConcept::Product
                    | ArchiConcept::BusinessService
                    | ArchiConcept::Contract
                    | ArchiConcept::ApplicationService
                    | ArchiConcept::TechnologyService
                    | ArchiConcept::BusinessActor
                    | ArchiConcept::BusinessRole
                    | ArchiConcept::Value
                    | ArchiConcept::BusinessObject
                    | ArchiConcept::DataObject
            ),
            ArchiViewpoint::Physical => {
                c.layer() == ArchiLayer::Physical
                    || matches!(c, ArchiConcept::Node | ArchiConcept::Device | ArchiConcept::Path)
            }
            ArchiViewpoint::ServiceRealization => matches!(
                c,
                ArchiConcept::BusinessActor
                    | ArchiConcept::BusinessRole
                    | ArchiConcept::BusinessCollaboration
                    | ArchiConcept::BusinessProcess
                    | ArchiConcept::BusinessFunction
                    | ArchiConcept::BusinessInteraction
                    | ArchiConcept::BusinessService
                    | ArchiConcept::BusinessObject
                    | ArchiConcept::ApplicationComponent
                    | ArchiConcept::ApplicationCollaboration
                    | ArchiConcept::ApplicationFunction
                    | ArchiConcept::ApplicationProcess
                    | ArchiConcept::ApplicationService
                    | ArchiConcept::DataObject
                    | ArchiConcept::TechnologyService
            ),
            ArchiViewpoint::Technology => c.layer() == ArchiLayer::Technology,
            ArchiViewpoint::TechnologyUsage => {
                c.layer() == ArchiLayer::Technology
                    || matches!(
                        c,
                        ArchiConcept::ApplicationComponent
                            | ArchiConcept::ApplicationFunction
                            | ArchiConcept::ApplicationProcess
                            | ArchiConcept::DataObject
                    )
            }
            ArchiViewpoint::InformationStructure => matches!(
                c,
                ArchiConcept::BusinessObject
                    | ArchiConcept::Contract
                    | ArchiConcept::Representation
                    | ArchiConcept::DataObject
                    | ArchiConcept::Artifact
                    | ArchiConcept::Meaning
                    | ArchiConcept::Material
            ),
            ArchiViewpoint::Stakeholder => matches!(
                c,
                ArchiConcept::Stakeholder
                    | ArchiConcept::Driver
                    | ArchiConcept::Assessment
                    | ArchiConcept::Goal
                    | ArchiConcept::Outcome
            ),
            ArchiViewpoint::GoalRealization => matches!(
                c,
                ArchiConcept::Stakeholder
                    | ArchiConcept::Driver
                    | ArchiConcept::Assessment
                    | ArchiConcept::Goal
                    | ArchiConcept::Outcome
                    | ArchiConcept::Principle
                    | ArchiConcept::Requirement
                    | ArchiConcept::Constraint
            ),
            ArchiViewpoint::RequirementsRealization => matches!(
                c,
                ArchiConcept::Goal
                    | ArchiConcept::Outcome
                    | ArchiConcept::Principle
                    | ArchiConcept::Requirement
                    | ArchiConcept::Constraint
                    | ArchiConcept::Capability
                    | ArchiConcept::CourseOfAction
                    | ArchiConcept::BusinessService
                    | ArchiConcept::BusinessProcess
                    | ArchiConcept::ApplicationComponent
                    | ArchiConcept::ApplicationService
                    | ArchiConcept::Node
                    | ArchiConcept::TechnologyService
            ),
            ArchiViewpoint::Motivation => c.layer() == ArchiLayer::Motivation,
            ArchiViewpoint::Strategy => {
                c.layer() == ArchiLayer::Strategy
                    || matches!(
                        c,
                        ArchiConcept::Stakeholder
                            | ArchiConcept::Driver
                            | ArchiConcept::Assessment
                            | ArchiConcept::Goal
                            | ArchiConcept::Outcome
                    )
            }
            ArchiViewpoint::CapabilityMap => matches!(
                c,
                ArchiConcept::Capability
                    | ArchiConcept::Resource
                    | ArchiConcept::ValueStream
                    | ArchiConcept::Outcome
            ),
            ArchiViewpoint::OutcomeRealization => matches!(
                c,
                ArchiConcept::Stakeholder
                    | ArchiConcept::Driver
                    | ArchiConcept::Goal
                    | ArchiConcept::Outcome
                    | ArchiConcept::Value
                    | ArchiConcept::Capability
                    | ArchiConcept::ValueStream
                    | ArchiConcept::CourseOfAction
                    | ArchiConcept::Resource
            ),
            ArchiViewpoint::ResourceMap => matches!(
                c,
                ArchiConcept::Resource
                    | ArchiConcept::Capability
                    | ArchiConcept::CourseOfAction
                    | ArchiConcept::Requirement
            ),
            ArchiViewpoint::Project => matches!(
                c,
                ArchiConcept::WorkPackage
                    | ArchiConcept::Deliverable
                    | ArchiConcept::ImplementationEvent
                    | ArchiConcept::Stakeholder
                    | ArchiConcept::Goal
                    | ArchiConcept::BusinessActor
                    | ArchiConcept::BusinessRole
            ),
            ArchiViewpoint::Migration => matches!(
                c,
                ArchiConcept::Plateau | ArchiConcept::Gap | ArchiConcept::WorkPackage
            ),
            ArchiViewpoint::ImplementationAndMigration => {
                c.layer() == ArchiLayer::Implementation
                    || matches!(
                        c,
                        ArchiConcept::Goal
                            | ArchiConcept::Requirement
                            | ArchiConcept::Constraint
                            | ArchiConcept::BusinessProcess
                            | ArchiConcept::ApplicationComponent
                            | ArchiConcept::Node
                            | ArchiConcept::Capability
                    )
            }
        }
    }
}
