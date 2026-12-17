pub mod layout;

pub use layout::auto_layout;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::archimate::ArchiViewpoint;
use crate::model::{Element, ElementKind};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiagramKind {
    #[default]
    Class,
    UseCase,
    Sequence,
    Activity,
    StateMachine,
    Component,
    Bpmn,
    ErikssonPenker,
    #[serde(rename = "archimate_view")]
    ArchiMateView,
    #[serde(rename = "archimate_sketch")]
    ArchiMateSketch,
}

impl DiagramKind {
    pub fn label(self) -> &'static str {
        match self {
            DiagramKind::Class => "UML Class",
            DiagramKind::UseCase => "UML Use Case",
            DiagramKind::Sequence => "UML Sequence",
            DiagramKind::Activity => "UML Activity",
            DiagramKind::StateMachine => "UML State Machine",
            DiagramKind::Component => "UML Component",
            DiagramKind::Bpmn => "BPMN 2.0",
            DiagramKind::ErikssonPenker => "Eriksson-Penker",
            DiagramKind::ArchiMateView => "ArchiMate View",
            DiagramKind::ArchiMateSketch => "ArchiMate Sketch",
        }
    }

    pub fn supports_dsl(self) -> bool {
        matches!(
            self,
            DiagramKind::Class | DiagramKind::Sequence | DiagramKind::ArchiMateView
        )
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PortSide {
    #[default]
    Auto,
    Top,
    Right,
    Bottom,
    Left,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EdgeRouting {
    #[default]
    Orthogonal,
    Straight,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CameraState {
    pub pan_x: f64,
    pub pan_y: f64,
    pub zoom: f64,
}

impl Default for CameraState {
    fn default() -> Self {
        Self {
            pan_x: 0.0,
            pan_y: 0.0,
            zoom: 1.0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DiagramNode {
    pub id: Uuid,
    pub element_id: Uuid,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub parent_node_id: Option<Uuid>,
    #[serde(default)]
    pub z_index: i32,
    #[serde(default)]
    pub walkthrough_step: Option<usize>,
    #[serde(default)]
    pub collapsed: bool,
    #[serde(default)]
    pub accent_override: Option<String>,
}

impl DiagramNode {
    pub fn new(element_id: Uuid, x: f64, y: f64, width: f64, height: f64) -> Self {
        Self {
            id: Uuid::new_v4(),
            element_id,
            x,
            y,
            width,
            height,
            pinned: false,
            parent_node_id: None,
            z_index: 0,
            walkthrough_step: None,
            collapsed: false,
            accent_override: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DiagramEdge {
    pub id: Uuid,
    pub relation_id: Uuid,
    #[serde(default)]
    pub routing: EdgeRouting,
    #[serde(default)]
    pub source_port: PortSide,
    #[serde(default)]
    pub target_port: PortSide,
    #[serde(default)]
    pub waypoints: Vec<Point>,
    #[serde(default)]
    pub label_offset: Option<Point>,
    #[serde(default)]
    pub y_position: Option<f64>,
}

impl DiagramEdge {
    pub fn new(relation_id: Uuid) -> Self {
        Self {
            id: Uuid::new_v4(),
            relation_id,
            routing: EdgeRouting::Orthogonal,
            source_port: PortSide::Auto,
            target_port: PortSide::Auto,
            waypoints: Vec::new(),
            label_offset: None,
            y_position: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WalkthroughStep {
    pub step: usize,
    pub title: String,
    pub description: String,
    #[serde(default)]
    pub focus_element_ids: Vec<Uuid>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Diagram {
    pub id: Uuid,
    pub name: String,
    pub kind: DiagramKind,
    pub file_slug: String,
    #[serde(default)]
    pub viewpoint: Option<ArchiViewpoint>,
    #[serde(default)]
    pub nodes: Vec<DiagramNode>,
    #[serde(default)]
    pub edges: Vec<DiagramEdge>,
    #[serde(default)]
    pub camera: CameraState,
    #[serde(default)]
    pub walkthrough: Vec<WalkthroughStep>,
}

impl Diagram {
    pub fn new(name: impl Into<String>, kind: DiagramKind, file_slug: impl Into<String>) -> Self {
        Self {
            id: Uuid::new_v4(),
            name: name.into(),
            kind,
            file_slug: file_slug.into(),
            viewpoint: None,
            nodes: Vec::new(),
            edges: Vec::new(),
            camera: CameraState::default(),
            walkthrough: Vec::new(),
        }
    }

    pub fn node_for_element(&self, element_id: Uuid) -> Option<&DiagramNode> {
        self.nodes.iter().find(|n| n.element_id == element_id)
    }

    pub fn node_for_element_mut(&mut self, element_id: Uuid) -> Option<&mut DiagramNode> {
        self.nodes.iter_mut().find(|n| n.element_id == element_id)
    }

    pub fn edge_for_relation(&self, relation_id: Uuid) -> Option<&DiagramEdge> {
        self.edges.iter().find(|e| e.relation_id == relation_id)
    }
}

/// Estimates default visual dimensions for an element based on its kind and member signatures.
pub fn estimate_node_size(element: &Element) -> (f64, f64) {
    match &element.kind {
        ElementKind::Class {
            attributes,
            operations,
            ..
        }
        | ElementKind::AbstractClass {
            attributes,
            operations,
        }
        | ElementKind::Interface {
            attributes,
            operations,
        } => {
            let mut max_chars = element.name.chars().count().max(14);
            for attr in attributes {
                let len = 4 + attr.name.chars().count() + attr.type_name.chars().count();
                max_chars = max_chars.max(len);
            }
            for op in operations {
                let params_len: usize = op
                    .params
                    .iter()
                    .map(|p| p.name.chars().count() + p.type_name.chars().count() + 4)
                    .sum();
                let ret_len = op.return_type.as_ref().map_or(0, |r| r.chars().count() + 2);
                max_chars = max_chars.max(5 + op.name.chars().count() + params_len + ret_len);
            }
            let width = ((max_chars as f64) * 7.6 + 44.0).clamp(210.0, 360.0);
            let header_h = if element.stereotype.is_some()
                || matches!(
                    element.kind,
                    ElementKind::Interface { .. } | ElementKind::AbstractClass { .. }
                ) {
                54.0
            } else {
                42.0
            };
            let attr_h = if attributes.is_empty() {
                10.0
            } else {
                (attributes.len() as f64) * 20.0 + 14.0
            };
            let op_h = if operations.is_empty() {
                10.0
            } else {
                (operations.len() as f64) * 20.0 + 14.0
            };
            (width, (header_h + attr_h + op_h).max(96.0))
        }
        ElementKind::Enum { literals } => {
            let max_lit = literals.iter().map(|s| s.chars().count()).max().unwrap_or(8);
            let width = ((max_lit.max(element.name.chars().count()) as f64) * 8.2 + 52.0).clamp(185.0, 280.0);
            let height = 56.0 + (literals.len().max(1) as f64) * 20.0 + 14.0;
            (width, height)
        }
        ElementKind::PackageNode => (280.0, 180.0),
        ElementKind::Actor => (84.0, 112.0),
        ElementKind::UseCase { .. } => {
            let w = ((element.name.chars().count() as f64) * 8.5 + 56.0).clamp(155.0, 240.0);
            (w, 64.0)
        }
        ElementKind::SystemBoundary => (520.0, 440.0),
        ElementKind::Lifeline { .. } => {
            let w = ((element.name.chars().count() as f64) * 9.0 + 56.0).clamp(146.0, 220.0);
            (w, 48.0)
        }
        ElementKind::CombinedFragment { operands, .. } => {
            let h = 90.0 + (operands.len().max(1) as f64) * 95.0;
            (540.0, h)
        }
        ElementKind::Note { body } => {
            let lines = body
                .lines()
                .map(|l| ((l.chars().count() as f64) / 28.0).ceil().max(1.0) as usize)
                .sum::<usize>()
                .max(2);
            (220.0, (44.0 + (lines as f64) * 18.0).clamp(80.0, 260.0))
        }
        ElementKind::Pool => (980.0, 520.0),
        ElementKind::Swimlane => (950.0, 170.0),
        ElementKind::BpmnEvent { event_kind, .. } => {
            if *event_kind == BpmnEventKind::Boundary {
                (34.0, 34.0)
            } else {
                (40.0, 40.0)
            }
        }
        ElementKind::BpmnTask { .. } => {
            let chars = element.name.chars().count();
            if chars <= 18 {
                (160.0, 76.0)
            } else if chars <= 36 {
                let w = (160.0 + ((chars - 18) as f64) * 3.0).clamp(168.0, 214.0);
                (w, 82.0)
            } else {
                let w = 228.0;
                let lines = ((chars as f64) / 24.0).ceil().clamp(2.0, 5.0);
                (w, (48.0 + lines * 17.0).clamp(88.0, 144.0))
            }
        }
        ElementKind::BpmnGateway { .. } => (52.0, 52.0),
        ElementKind::DataStore { .. } => (84.0, 80.0),
        ElementKind::EpProcess { .. } => (290.0, 108.0),
        ElementKind::EpResource { .. } => (206.0, 76.0),
        ElementKind::EpGoal { .. } => (214.0, 90.0),
        ElementKind::ArchiMate { concept } => {
            let (dw, dh) = concept.default_size();
            if matches!(
                concept,
                crate::archimate::ArchiConcept::AndJunction
                    | crate::archimate::ArchiConcept::OrJunction
                    | crate::archimate::ArchiConcept::Grouping
                    | crate::archimate::ArchiConcept::Location
            ) {
                (dw, dh)
            } else {
                let chars = element.name.chars().count();
                let w = ((chars as f64) * 7.6 + 58.0).clamp(dw, 238.0);
                let h = if chars > 30 { dh + 16.0 } else { dh };
                (w, h)
            }
        }
        ElementKind::ActivityInitial | ElementKind::StateInitial => (26.0, 26.0),
        ElementKind::ActivityFinal | ElementKind::StateFinal => (30.0, 30.0),
        ElementKind::ActivityAction => {
            let w = ((element.name.chars().count() as f64) * 8.2 + 44.0).clamp(150.0, 260.0);
            (w, 58.0)
        }
        ElementKind::ActivityDecision | ElementKind::ChoicePseudo => (46.0, 46.0),
        ElementKind::ActivityFork { horizontal } => {
            if *horizontal {
                (140.0, 14.0)
            } else {
                (14.0, 120.0)
            }
        }
        ElementKind::StateNode { .. } => {
            let w = ((element.name.chars().count() as f64) * 8.4 + 48.0).clamp(170.0, 270.0);
            (w, 86.0)
        }
        ElementKind::Component => {
            let w = ((element.name.chars().count() as f64) * 8.5 + 56.0).clamp(184.0, 280.0);
            (w, 76.0)
        }
        ElementKind::ArtifactNode => {
            let w = ((element.name.chars().count() as f64) * 8.2 + 48.0).clamp(170.0, 260.0);
            (w, 68.0)
        }
        ElementKind::DeploymentNode => {
            let w = ((element.name.chars().count() as f64) * 8.5 + 64.0).clamp(220.0, 340.0);
            (w, 120.0)
        }
        ElementKind::SketchSticky { .. } => (180.0, 108.0),
        ElementKind::SketchGroup => (380.0, 220.0),
    }
}

use crate::model::BpmnEventKind;
