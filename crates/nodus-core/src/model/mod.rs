pub mod validation;

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::archimate::{
    ArchiAccessType, ArchiConcept, ArchiLayer, ArchiRelationKind, ProjectMode,
};
use crate::command::ActorTag;
use crate::diagram::{Diagram, DiagramKind};
use crate::{NodusError, Result};

/// Root Nodus project containing packages, semantic model elements, relations, and diagram projections.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Project {
    pub id: Uuid,
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub mode: ProjectMode,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub packages: BTreeMap<Uuid, Package>,
    #[serde(default)]
    pub elements: BTreeMap<Uuid, Element>,
    #[serde(default)]
    pub relations: BTreeMap<Uuid, Relation>,
    #[serde(default)]
    pub diagrams: BTreeMap<Uuid, Diagram>,
    #[serde(default)]
    pub default_diagram_id: Option<Uuid>,
}

impl Project {
    pub fn new(name: impl Into<String>) -> Self {
        let id = Uuid::new_v4();
        let pkg_id = Uuid::new_v4();
        let mut packages = BTreeMap::new();
        packages.insert(
            pkg_id,
            Package {
                id: pkg_id,
                name: "domain".to_string(),
                parent_id: None,
                file_slug: "domain".to_string(),
            },
        );
        Self {
            id,
            name: name.into(),
            version: "0.1.0".to_string(),
            mode: ProjectMode::Modeling,
            description: String::new(),
            packages,
            elements: BTreeMap::new(),
            relations: BTreeMap::new(),
            diagrams: BTreeMap::new(),
            default_diagram_id: None,
        }
    }

    pub fn new_archimate(name: impl Into<String>) -> Self {
        let id = Uuid::new_v4();
        let mut packages = BTreeMap::new();
        for layer in ArchiLayer::ALL {
            let pid = Uuid::new_v4();
            packages.insert(
                pid,
                Package {
                    id: pid,
                    name: layer.label().to_string(),
                    parent_id: None,
                    file_slug: layer.folder_slug().to_string(),
                },
            );
        }
        Self {
            id,
            name: name.into(),
            version: "0.1.0".to_string(),
            mode: ProjectMode::ArchiMate,
            description: String::new(),
            packages,
            elements: BTreeMap::new(),
            relations: BTreeMap::new(),
            diagrams: BTreeMap::new(),
            default_diagram_id: None,
        }
    }

    pub fn ensure_archimate_packages(&mut self) {
        for layer in ArchiLayer::ALL {
            if self.find_package_by_name(layer.folder_slug()).is_none()
                && self.find_package_by_name(layer.label()).is_none()
            {
                let pid = Uuid::new_v4();
                self.packages.insert(
                    pid,
                    Package {
                        id: pid,
                        name: layer.label().to_string(),
                        parent_id: None,
                        file_slug: layer.folder_slug().to_string(),
                    },
                );
            }
        }
    }

    pub fn find_element_by_name(&self, name: &str) -> Option<&Element> {
        self.elements
            .values()
            .find(|el| el.name.eq_ignore_ascii_case(name))
    }

    pub fn find_element_by_name_in_kind(
        &self,
        name: &str,
        is_lifeline: bool,
    ) -> Option<&Element> {
        self.elements.values().find(|el| {
            el.name.eq_ignore_ascii_case(name)
                && matches!(el.kind, ElementKind::Lifeline { .. }) == is_lifeline
        })
    }

    pub fn find_package_by_name(&self, name: &str) -> Option<&Package> {
        self.packages
            .values()
            .find(|p| p.name.eq_ignore_ascii_case(name) || p.file_slug.eq_ignore_ascii_case(name))
    }

    pub fn find_diagram_by_name_or_slug(&self, query: &str) -> Option<&Diagram> {
        self.diagrams.values().find(|d| {
            d.name.eq_ignore_ascii_case(query)
                || d.file_slug.eq_ignore_ascii_case(query)
                || d.id.to_string() == query
        })
    }

    pub fn default_package_id(&self) -> Option<Uuid> {
        self.find_package_by_name("domain")
            .map(|p| p.id)
            .or_else(|| self.packages.keys().next().copied())
    }

    pub fn ensure_package(&mut self, name: &str) -> Uuid {
        if let Some(existing) = self.find_package_by_name(name) {
            return existing.id;
        }
        let id = Uuid::new_v4();
        let slug = slugify(name);
        self.packages.insert(
            id,
            Package {
                id,
                name: name.to_string(),
                parent_id: None,
                file_slug: slug,
            },
        );
        id
    }

    /// Computes incoming, outgoing, transitive impact radius, and cycle participation for an element.
    pub fn x_ray_impact(&self, element_id: Uuid) -> Result<XRayImpact> {
        if !self.elements.contains_key(&element_id) {
            return Err(NodusError::NotFound(format!("element {element_id}")));
        }

        let mut incoming_element_ids = BTreeSet::new();
        let mut outgoing_element_ids = BTreeSet::new();
        let mut adj: BTreeMap<Uuid, Vec<(Uuid, Uuid)>> = BTreeMap::new();

        for rel in self.relations.values() {
            if rel.source_id == element_id && rel.target_id != element_id {
                outgoing_element_ids.insert(rel.target_id);
            }
            if rel.target_id == element_id && rel.source_id != element_id {
                incoming_element_ids.insert(rel.source_id);
            }
            adj.entry(rel.source_id)
                .or_default()
                .push((rel.target_id, rel.id));
        }

        // BFS for transitive impact radius (both downstream and upstream neighbors).
        let mut visited = BTreeSet::new();
        let mut queue = VecDeque::new();
        visited.insert(element_id);
        for &n in incoming_element_ids.iter().chain(outgoing_element_ids.iter()) {
            if visited.insert(n) {
                queue.push_back(n);
            }
        }
        while let Some(curr) = queue.pop_front() {
            for rel in self.relations.values() {
                if rel.source_id == curr && visited.insert(rel.target_id) {
                    queue.push_back(rel.target_id);
                }
                if rel.target_id == curr && visited.insert(rel.source_id) {
                    queue.push_back(rel.source_id);
                }
            }
        }
        visited.remove(&element_id);

        // Detect directed cycles passing through element_id.
        let mut cycle_relation_ids = BTreeSet::new();
        let mut cycle_element_ids = BTreeSet::new();
        for &(next_id, first_rel_id) in adj.get(&element_id).into_iter().flatten() {
            if next_id == element_id {
                cycle_relation_ids.insert(first_rel_id);
                cycle_element_ids.insert(element_id);
                continue;
            }
            // BFS from next_id back to element_id
            let mut prev: BTreeMap<Uuid, (Uuid, Uuid)> = BTreeMap::new();
            let mut q = VecDeque::new();
            let mut seen = BTreeSet::new();
            seen.insert(next_id);
            q.push_back(next_id);
            let mut found = false;
            while let Some(u) = q.pop_front() {
                if u == element_id {
                    found = true;
                    break;
                }
                for &(v, rid) in adj.get(&u).into_iter().flatten() {
                    if seen.insert(v) {
                        prev.insert(v, (u, rid));
                        q.push_back(v);
                    }
                }
            }
            if found {
                cycle_relation_ids.insert(first_rel_id);
                cycle_element_ids.insert(element_id);
                cycle_element_ids.insert(next_id);
                let mut cur = element_id;
                while cur != next_id {
                    if let Some(&(p, rid)) = prev.get(&cur) {
                        cycle_relation_ids.insert(rid);
                        cycle_element_ids.insert(p);
                        cur = p;
                    } else {
                        break;
                    }
                }
            }
        }

        let diagram_count = self
            .diagrams
            .values()
            .filter(|d| d.nodes.iter().any(|n| n.element_id == element_id))
            .count();

        Ok(XRayImpact {
            element_id,
            incoming_count: incoming_element_ids.len(),
            outgoing_count: outgoing_element_ids.len(),
            impact_radius: visited.len(),
            diagram_count,
            incoming_element_ids: incoming_element_ids.into_iter().collect(),
            outgoing_element_ids: outgoing_element_ids.into_iter().collect(),
            cycle_element_ids: cycle_element_ids.into_iter().collect(),
            cycle_relation_ids: cycle_relation_ids.into_iter().collect(),
        })
    }

    pub fn diagrams_by_kind(&self, kind: DiagramKind) -> Vec<&Diagram> {
        self.diagrams.values().filter(|d| d.kind == kind).collect()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct XRayImpact {
    pub element_id: Uuid,
    pub incoming_count: usize,
    pub outgoing_count: usize,
    pub impact_radius: usize,
    pub diagram_count: usize,
    pub incoming_element_ids: Vec<Uuid>,
    pub outgoing_element_ids: Vec<Uuid>,
    pub cycle_element_ids: Vec<Uuid>,
    pub cycle_relation_ids: Vec<Uuid>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Package {
    pub id: Uuid,
    pub name: String,
    #[serde(default)]
    pub parent_id: Option<Uuid>,
    pub file_slug: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Visibility {
    #[default]
    Public,
    Private,
    Protected,
    Package,
}

impl Visibility {
    pub fn symbol(self) -> char {
        match self {
            Visibility::Public => '+',
            Visibility::Private => '-',
            Visibility::Protected => '#',
            Visibility::Package => '~',
        }
    }

    pub fn from_symbol(ch: char) -> Option<Self> {
        match ch {
            '+' => Some(Visibility::Public),
            '-' => Some(Visibility::Private),
            '#' => Some(Visibility::Protected),
            '~' => Some(Visibility::Package),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Attribute {
    pub id: Uuid,
    #[serde(default)]
    pub visibility: Visibility,
    pub name: String,
    #[serde(default)]
    pub type_name: String,
    #[serde(default)]
    pub default_value: Option<String>,
    #[serde(default)]
    pub is_static: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Parameter {
    pub name: String,
    #[serde(default)]
    pub type_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Operation {
    pub id: Uuid,
    #[serde(default)]
    pub visibility: Visibility,
    pub name: String,
    #[serde(default)]
    pub params: Vec<Parameter>,
    #[serde(default)]
    pub return_type: Option<String>,
    #[serde(default)]
    pub is_abstract: bool,
    #[serde(default)]
    pub is_static: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LifelineRole {
    Actor,
    #[default]
    Service,
    Entity,
    Boundary,
    Database,
    Generic,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CombinedFragmentOp {
    #[default]
    Alt,
    Opt,
    Loop,
    Break,
    Par,
}

impl CombinedFragmentOp {
    pub fn keyword(self) -> &'static str {
        match self {
            CombinedFragmentOp::Alt => "alt",
            CombinedFragmentOp::Opt => "opt",
            CombinedFragmentOp::Loop => "loop",
            CombinedFragmentOp::Break => "break",
            CombinedFragmentOp::Par => "par",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FragmentOperand {
    pub guard: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BpmnEventKind {
    #[default]
    Start,
    IntermediateCatch,
    IntermediateThrow,
    End,
    Boundary,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BpmnEventTrigger {
    #[default]
    None,
    Message,
    Timer,
    Error,
    Signal,
    Terminate,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BpmnTaskKind {
    #[default]
    Generic,
    User,
    Service,
    Script,
    Send,
    Receive,
    Manual,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BpmnGatewayKind {
    #[default]
    Exclusive,
    Parallel,
    Inclusive,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EpResourceKind {
    #[default]
    Information,
    Physical,
    People,
    System,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", content = "data", rename_all = "snake_case")]
pub enum ElementKind {
    Class {
        #[serde(default)]
        is_active: bool,
        #[serde(default)]
        attributes: Vec<Attribute>,
        #[serde(default)]
        operations: Vec<Operation>,
    },
    AbstractClass {
        #[serde(default)]
        attributes: Vec<Attribute>,
        #[serde(default)]
        operations: Vec<Operation>,
    },
    Interface {
        #[serde(default)]
        attributes: Vec<Attribute>,
        #[serde(default)]
        operations: Vec<Operation>,
    },
    Enum {
        #[serde(default)]
        literals: Vec<String>,
    },
    PackageNode,
    Actor,
    UseCase {
        #[serde(default)]
        extension_points: Vec<String>,
    },
    SystemBoundary,
    Lifeline {
        #[serde(default)]
        role: LifelineRole,
        #[serde(default)]
        represents_element_id: Option<Uuid>,
    },
    CombinedFragment {
        #[serde(default)]
        operator: CombinedFragmentOp,
        #[serde(default)]
        operands: Vec<FragmentOperand>,
    },
    Note {
        #[serde(default)]
        body: String,
    },
    Pool,
    Swimlane,
    BpmnEvent {
        #[serde(default)]
        event_kind: BpmnEventKind,
        #[serde(default)]
        trigger: BpmnEventTrigger,
        #[serde(default)]
        attached_to_id: Option<Uuid>,
        #[serde(default)]
        cancel_activity: bool,
    },
    BpmnTask {
        #[serde(default)]
        task_kind: BpmnTaskKind,
        #[serde(default)]
        implementation: Option<String>,
    },
    BpmnGateway {
        #[serde(default)]
        gateway_kind: BpmnGatewayKind,
    },
    DataStore {
        #[serde(default)]
        capacity: Option<String>,
    },
    EpProcess {
        #[serde(default)]
        owner: Option<String>,
    },
    EpResource {
        #[serde(default)]
        resource_kind: EpResourceKind,
        #[serde(default)]
        is_rule: bool,
    },
    EpGoal {
        #[serde(default)]
        metric: Option<String>,
    },
    ActivityInitial,
    ActivityFinal,
    ActivityAction,
    ActivityDecision,
    ActivityFork {
        #[serde(default)]
        horizontal: bool,
    },
    StateInitial,
    StateFinal,
    StateNode {
        #[serde(default)]
        entry_action: Option<String>,
        #[serde(default)]
        do_activity: Option<String>,
        #[serde(default)]
        exit_action: Option<String>,
    },
    ChoicePseudo,
    Component,
    ArtifactNode,
    DeploymentNode,
    #[serde(rename = "archimate")]
    ArchiMate {
        concept: ArchiConcept,
    },
    SketchSticky {
        #[serde(default)]
        color: Option<String>,
    },
    SketchGroup,
}

impl ElementKind {
    pub fn label(&self) -> &'static str {
        match self {
            ElementKind::Class { .. } => "Class",
            ElementKind::AbstractClass { .. } => "Abstract Class",
            ElementKind::Interface { .. } => "Interface",
            ElementKind::Enum { .. } => "Enum",
            ElementKind::PackageNode => "Package",
            ElementKind::Actor => "Actor",
            ElementKind::UseCase { .. } => "Use Case",
            ElementKind::SystemBoundary => "System Boundary",
            ElementKind::Lifeline { .. } => "Lifeline",
            ElementKind::CombinedFragment { .. } => "Combined Fragment",
            ElementKind::Note { .. } => "Note",
            ElementKind::Pool => "Pool",
            ElementKind::Swimlane => "Swimlane",
            ElementKind::BpmnEvent { .. } => "BPMN Event",
            ElementKind::BpmnTask { .. } => "BPMN Task",
            ElementKind::BpmnGateway { .. } => "BPMN Gateway",
            ElementKind::DataStore { .. } => "Data Store",
            ElementKind::EpProcess { .. } => "EP Process",
            ElementKind::EpResource { .. } => "EP Resource",
            ElementKind::EpGoal { .. } => "EP Goal",
            ElementKind::ActivityInitial => "Initial Node",
            ElementKind::ActivityFinal => "Activity Final",
            ElementKind::ActivityAction => "Action",
            ElementKind::ActivityDecision => "Decision / Merge",
            ElementKind::ActivityFork { .. } => "Fork / Join",
            ElementKind::StateInitial => "Initial Pseudostate",
            ElementKind::StateFinal => "Final State",
            ElementKind::StateNode { .. } => "State",
            ElementKind::ChoicePseudo => "Choice",
            ElementKind::Component => "Component",
            ElementKind::ArtifactNode => "Artifact",
            ElementKind::DeploymentNode => "Deployment Node",
            ElementKind::ArchiMate { concept } => concept.label(),
            ElementKind::SketchSticky { .. } => "Sticky Note",
            ElementKind::SketchGroup => "Sketch Group",
        }
    }

    pub fn is_classifier(&self) -> bool {
        matches!(
            self,
            ElementKind::Class { .. }
                | ElementKind::AbstractClass { .. }
                | ElementKind::Interface { .. }
                | ElementKind::Enum { .. }
                | ElementKind::Component
        )
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Element {
    pub id: Uuid,
    pub package_id: Uuid,
    pub name: String,
    #[serde(default)]
    pub stereotype: Option<String>,
    #[serde(default)]
    pub documentation: String,
    #[serde(default)]
    pub tags: BTreeMap<String, String>,
    pub kind: ElementKind,
    #[serde(default)]
    pub last_actor: ActorTag,
    #[serde(default = "Utc::now")]
    pub updated_at: DateTime<Utc>,
}

impl Element {
    pub fn new(package_id: Uuid, name: impl Into<String>, kind: ElementKind) -> Self {
        Self {
            id: Uuid::new_v4(),
            package_id,
            name: name.into(),
            stereotype: None,
            documentation: String::new(),
            tags: BTreeMap::new(),
            kind,
            last_actor: ActorTag::Human,
            updated_at: Utc::now(),
        }
    }

    pub fn attributes(&self) -> &[Attribute] {
        match &self.kind {
            ElementKind::Class { attributes, .. }
            | ElementKind::AbstractClass { attributes, .. }
            | ElementKind::Interface { attributes, .. } => attributes,
            _ => &[],
        }
    }

    pub fn operations(&self) -> &[Operation] {
        match &self.kind {
            ElementKind::Class { operations, .. }
            | ElementKind::AbstractClass { operations, .. }
            | ElementKind::Interface { operations, .. } => operations,
            _ => &[],
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RelationKind {
    // UML Class & Use Case
    Generalization,
    Realization,
    Association,
    DirectedAssociation,
    Aggregation,
    Composition,
    Dependency,
    NoteLink,
    Include,
    Extend,
    // UML Sequence
    SyncMessage,
    AsyncMessage,
    ReturnMessage,
    CreateMessage,
    DestroyMessage,
    // UML Activity & State Machine
    ControlFlow,
    ObjectFlow,
    Transition,
    // BPMN 2.0
    SequenceFlow,
    MessageFlow,
    DataAssociation,
    // Eriksson-Penker
    EpInput,
    EpOutput,
    EpControl,
    EpAchieve,
    EpSupply,
    // ArchiMate 3.2
    ArchiComposition,
    ArchiAggregation,
    ArchiAssignment,
    ArchiRealization,
    ArchiServing,
    ArchiAccess,
    ArchiInfluence,
    ArchiAssociation,
    ArchiTriggering,
    ArchiFlow,
    ArchiSpecialization,
}

impl RelationKind {
    pub fn label(self) -> &'static str {
        match self {
            RelationKind::Generalization => "Generalization",
            RelationKind::Realization => "Realization",
            RelationKind::Association => "Association",
            RelationKind::DirectedAssociation => "Directed Association",
            RelationKind::Aggregation => "Aggregation",
            RelationKind::Composition => "Composition",
            RelationKind::Dependency => "Dependency",
            RelationKind::NoteLink => "Note Link",
            RelationKind::Include => "Include",
            RelationKind::Extend => "Extend",
            RelationKind::SyncMessage => "Sync Message",
            RelationKind::AsyncMessage => "Async Message",
            RelationKind::ReturnMessage => "Return Message",
            RelationKind::CreateMessage => "Create Message",
            RelationKind::DestroyMessage => "Destroy Message",
            RelationKind::ControlFlow => "Control Flow",
            RelationKind::ObjectFlow => "Object Flow",
            RelationKind::Transition => "Transition",
            RelationKind::SequenceFlow => "Sequence Flow",
            RelationKind::MessageFlow => "Message Flow",
            RelationKind::DataAssociation => "Data Association",
            RelationKind::EpInput => "EP Input",
            RelationKind::EpOutput => "EP Output",
            RelationKind::EpControl => "EP Control",
            RelationKind::EpAchieve => "EP Achieve",
            RelationKind::EpSupply => "EP Supply",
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
            | RelationKind::ArchiSpecialization => ArchiRelationKind::from_relation_kind(self)
                .map(|r| r.label())
                .unwrap_or("ArchiMate Relation"),
        }
    }

    pub fn is_sequence_message(self) -> bool {
        matches!(
            self,
            RelationKind::SyncMessage
                | RelationKind::AsyncMessage
                | RelationKind::ReturnMessage
                | RelationKind::CreateMessage
                | RelationKind::DestroyMessage
        )
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Relation {
    pub id: Uuid,
    pub kind: RelationKind,
    pub source_id: Uuid,
    pub target_id: Uuid,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub stereotype: Option<String>,
    #[serde(default)]
    pub source_multiplicity: Option<String>,
    #[serde(default)]
    pub target_multiplicity: Option<String>,
    #[serde(default)]
    pub guard: Option<String>,
    #[serde(default)]
    pub order: i32,
    #[serde(default)]
    pub fragment_id: Option<Uuid>,
    #[serde(default)]
    pub operand_index: Option<usize>,
    #[serde(default)]
    pub access_type: Option<ArchiAccessType>,
    #[serde(default)]
    pub influence_strength: Option<String>,
    #[serde(default)]
    pub is_directed: bool,
    #[serde(default)]
    pub last_actor: ActorTag,
}

impl Relation {
    pub fn new(kind: RelationKind, source_id: Uuid, target_id: Uuid) -> Self {
        Self {
            id: Uuid::new_v4(),
            kind,
            source_id,
            target_id,
            label: None,
            stereotype: None,
            source_multiplicity: None,
            target_multiplicity: None,
            guard: None,
            order: 0,
            fragment_id: None,
            operand_index: None,
            access_type: None,
            influence_strength: None,
            is_directed: false,
            last_actor: ActorTag::Human,
        }
    }
}

/// Converts a display name to a deterministic, filesystem-safe snake_case slug.
pub fn slugify(input: &str) -> String {
    let mut out = String::new();
    let mut prev_sep = false;
    for ch in input.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_sep = false;
        } else if !prev_sep && !out.is_empty() {
            out.push('_');
            prev_sep = true;
        }
    }
    while out.ends_with('_') {
        out.pop();
    }
    if out.is_empty() {
        "item".to_string()
    } else {
        out
    }
}
