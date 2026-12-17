use std::collections::{BTreeMap, BTreeSet};
use std::sync::mpsc::{self, Receiver, Sender};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::archimate::{ArchiAccessType, ArchiViewpoint, ProjectMode};
use crate::diagram::{
    estimate_node_size, layout, CameraState, Diagram, DiagramEdge, DiagramKind, DiagramNode,
    EdgeRouting, Point, PortSide, WalkthroughStep,
};
use crate::dsl;
use crate::dsl::signature::{parse_attribute, parse_operation};
use crate::linter::{self, QuickFix};
use crate::model::{
    validation::validate_relation, Attribute, Element, ElementKind, Operation, Package, Project,
    Relation, RelationKind, slugify,
};
use crate::{NodusError, Result};

const MAX_HISTORY: usize = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ActorTag {
    #[default]
    Human,
    AiAgent,
    Script,
    FileWatcher,
    System,
}

impl ActorTag {
    pub fn is_ai_or_script(self) -> bool {
        matches!(self, ActorTag::AiAgent | ActorTag::Script)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiAttribution {
    pub element_id: Uuid,
    pub actor: ActorTag,
    pub batch_id: Uuid,
    pub summary: String,
    pub timestamp: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum BusEvent {
    StateDelta {
        batch_id: Uuid,
        actor: ActorTag,
        label: String,
        changed_element_ids: Vec<Uuid>,
        changed_diagram_ids: Vec<Uuid>,
    },
    AiActivity {
        batch_id: Uuid,
        actor: ActorTag,
        tool_name: String,
        status: String,
        summary: String,
        timestamp: DateTime<Utc>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Command {
    RenameProject {
        name: String,
    },
    SetProjectMode {
        mode: ProjectMode,
    },
    SetDiagramViewpoint {
        diagram_id: Uuid,
        #[serde(default)]
        viewpoint: Option<ArchiViewpoint>,
    },
    UpdateProjectMetadata {
        #[serde(default)]
        name: Option<String>,
        #[serde(default)]
        description: Option<String>,
        #[serde(default)]
        version: Option<String>,
        #[serde(default)]
        default_diagram_id: Option<Uuid>,
        #[serde(default)]
        clear_default_diagram: bool,
    },
    CreatePackage {
        name: String,
        parent_id: Option<Uuid>,
    },
    RenamePackage {
        package_id: Uuid,
        name: String,
    },
    DeletePackage {
        package_id: Uuid,
    },
    CreateDiagram {
        id: Option<Uuid>,
        name: String,
        diagram_kind: DiagramKind,
    },
    RenameDiagram {
        diagram_id: Uuid,
        name: String,
    },
    DeleteDiagram {
        diagram_id: Uuid,
    },
    UpdateCamera {
        diagram_id: Uuid,
        camera: CameraState,
    },
    CreateElement {
        id: Option<Uuid>,
        package_id: Option<Uuid>,
        name: String,
        element_kind: ElementKind,
        stereotype: Option<String>,
        documentation: Option<String>,
    },
    UpdateElement {
        element_id: Uuid,
        #[serde(default)]
        name: Option<String>,
        #[serde(default)]
        stereotype: Option<String>,
        #[serde(default)]
        documentation: Option<String>,
        #[serde(default)]
        element_kind: Option<ElementKind>,
        #[serde(default)]
        tags: Option<BTreeMap<String, String>>,
    },
    DeleteElement {
        element_id: Uuid,
    },
    AddAttributeSignature {
        element_id: Uuid,
        signature: String,
    },
    AddOperationSignature {
        element_id: Uuid,
        signature: String,
    },
    ReplaceMembers {
        element_id: Uuid,
        attributes: Vec<Attribute>,
        operations: Vec<Operation>,
    },
    SetEnumLiterals {
        element_id: Uuid,
        literals: Vec<String>,
    },
    AddNodeToDiagram {
        diagram_id: Uuid,
        element_id: Uuid,
        x: f64,
        y: f64,
        width: Option<f64>,
        height: Option<f64>,
        parent_node_id: Option<Uuid>,
    },
    MoveResizeNode {
        diagram_id: Uuid,
        node_id: Uuid,
        x: f64,
        y: f64,
        width: Option<f64>,
        height: Option<f64>,
        pinned: Option<bool>,
        #[serde(default)]
        parent_node_id: Option<Option<Uuid>>,
    },
    SetNodePinned {
        diagram_id: Uuid,
        node_id: Uuid,
        pinned: bool,
    },
    SetNodeStyle {
        diagram_id: Uuid,
        node_id: Uuid,
        #[serde(default)]
        accent_override: Option<String>,
    },
    RemoveNodeFromDiagram {
        diagram_id: Uuid,
        node_id: Uuid,
    },
    CreateRelation {
        id: Option<Uuid>,
        diagram_id: Option<Uuid>,
        relation_kind: RelationKind,
        source_id: Uuid,
        target_id: Uuid,
        label: Option<String>,
        stereotype: Option<String>,
        source_multiplicity: Option<String>,
        target_multiplicity: Option<String>,
        guard: Option<String>,
        order: Option<i32>,
        fragment_id: Option<Uuid>,
        operand_index: Option<usize>,
        #[serde(default)]
        access_type: Option<ArchiAccessType>,
        #[serde(default)]
        influence_strength: Option<String>,
        #[serde(default)]
        is_directed: Option<bool>,
    },
    UpdateRelation {
        relation_id: Uuid,
        #[serde(default)]
        label: Option<String>,
        #[serde(default)]
        stereotype: Option<String>,
        #[serde(default)]
        source_multiplicity: Option<String>,
        #[serde(default)]
        target_multiplicity: Option<String>,
        #[serde(default)]
        guard: Option<String>,
        #[serde(default)]
        order: Option<i32>,
        #[serde(default)]
        access_type: Option<ArchiAccessType>,
        #[serde(default)]
        influence_strength: Option<String>,
        #[serde(default)]
        is_directed: Option<bool>,
    },
    UpdateDiagramEdge {
        diagram_id: Uuid,
        edge_id: Uuid,
        routing: Option<EdgeRouting>,
        source_port: Option<PortSide>,
        target_port: Option<PortSide>,
        waypoints: Option<Vec<Point>>,
        y_position: Option<Option<f64>>,
    },
    DeleteRelation {
        relation_id: Uuid,
    },
    ReorderSequenceMessage {
        diagram_id: Uuid,
        relation_id: Uuid,
        new_order: i32,
    },
    ApplyDsl {
        diagram_id: Uuid,
        source: String,
    },
    AutoLayout {
        diagram_id: Uuid,
        keep_pinned: bool,
    },
    ApplyQuickFix {
        quick_fix: QuickFix,
    },
    SetWalkthrough {
        diagram_id: Uuid,
        steps: Vec<WalkthroughStep>,
    },
    ReplaceProject {
        project: Project,
    },
}

#[derive(Debug, Clone)]
struct HistoryEntry {
    batch_id: Uuid,
    actor: ActorTag,
    label: String,
    before: Project,
    after: Project,
    changed_element_ids: Vec<Uuid>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CommandOutcome {
    pub batch_id: Uuid,
    pub created_ids: Vec<Uuid>,
    pub changed_element_ids: Vec<Uuid>,
    pub changed_diagram_ids: Vec<Uuid>,
}

/// Transactional CommandBus powering GUI, MCP, Python SDK, and file-watcher mutations.
pub struct CommandBus {
    project: Project,
    undo_stack: Vec<HistoryEntry>,
    redo_stack: Vec<HistoryEntry>,
    ai_attributions: BTreeMap<Uuid, AiAttribution>,
    subscribers: Vec<Sender<BusEvent>>,
}

impl CommandBus {
    pub fn new(project: Project) -> Self {
        Self {
            project,
            undo_stack: Vec::new(),
            redo_stack: Vec::new(),
            ai_attributions: BTreeMap::new(),
            subscribers: Vec::new(),
        }
    }

    pub fn project(&self) -> &Project {
        &self.project
    }

    pub fn project_mut_unchecked(&mut self) -> &mut Project {
        &mut self.project
    }

    pub fn can_undo(&self) -> bool {
        !self.undo_stack.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.redo_stack.is_empty()
    }

    pub fn can_undo_ai(&self) -> bool {
        self.undo_stack
            .iter()
            .any(|e| e.actor.is_ai_or_script())
    }

    pub fn last_ai_label(&self) -> Option<&str> {
        self.undo_stack
            .iter()
            .rev()
            .find(|e| e.actor.is_ai_or_script())
            .map(|e| e.label.as_str())
    }

    pub fn ai_attributions(&self) -> &BTreeMap<Uuid, AiAttribution> {
        &self.ai_attributions
    }

    pub fn subscribe(&mut self) -> Receiver<BusEvent> {
        let (tx, rx) = mpsc::channel();
        self.subscribers.push(tx);
        rx
    }

    pub fn emit_event(&mut self, event: BusEvent) {
        self.subscribers.retain(|tx| tx.send(event.clone()).is_ok());
    }

    pub fn execute(&mut self, actor: ActorTag, cmd: Command) -> Result<CommandOutcome> {
        let label = format!("{:?}", cmd_name(&cmd));
        self.execute_batch(actor, label, vec![cmd])
    }

    /// Executes a batch of commands atomically; if any command fails, nothing is committed.
    pub fn execute_batch(
        &mut self,
        actor: ActorTag,
        label: impl Into<String>,
        commands: Vec<Command>,
    ) -> Result<CommandOutcome> {
        let label = label.into();
        if commands.is_empty() {
            return Ok(CommandOutcome {
                batch_id: Uuid::new_v4(),
                ..Default::default()
            });
        }

        let is_camera_only = commands
            .iter()
            .all(|c| matches!(c, Command::UpdateCamera { .. }));

        let before = self.project.clone();
        let mut working = self.project.clone();
        let mut created_ids = Vec::new();
        let mut touched_diagrams = BTreeSet::new();

        for cmd in commands {
            let res = apply_single(&mut working, actor, cmd)?;
            created_ids.extend(res.created_ids);
            touched_diagrams.extend(res.changed_diagram_ids);
        }

        let changed_element_ids = diff_changed_elements(&before, &working);
        for d in diff_changed_diagrams(&before, &working) {
            touched_diagrams.insert(d);
        }
        let changed_diagram_ids: Vec<Uuid> = touched_diagrams.into_iter().collect();

        let batch_id = Uuid::new_v4();
        self.project = working.clone();

        if !is_camera_only && actor != ActorTag::System {
            self.undo_stack.push(HistoryEntry {
                batch_id,
                actor,
                label: label.clone(),
                before,
                after: working,
                changed_element_ids: changed_element_ids.clone(),
            });
            if self.undo_stack.len() > MAX_HISTORY {
                self.undo_stack.remove(0);
            }
            self.redo_stack.clear();
        }

        if actor.is_ai_or_script() {
            let now = Utc::now();
            for &eid in &changed_element_ids {
                self.ai_attributions.insert(
                    eid,
                    AiAttribution {
                        element_id: eid,
                        actor,
                        batch_id,
                        summary: label.clone(),
                        timestamp: now,
                    },
                );
            }
        } else if actor == ActorTag::Human {
            for eid in &changed_element_ids {
                self.ai_attributions.remove(eid);
            }
        }

        if !is_camera_only {
            self.emit_event(BusEvent::StateDelta {
                batch_id,
                actor,
                label,
                changed_element_ids: changed_element_ids.clone(),
                changed_diagram_ids: changed_diagram_ids.clone(),
            });
        }

        Ok(CommandOutcome {
            batch_id,
            created_ids,
            changed_element_ids,
            changed_diagram_ids,
        })
    }

    pub fn undo(&mut self) -> Result<CommandOutcome> {
        let entry = self
            .undo_stack
            .pop()
            .ok_or_else(|| NodusError::Command("nothing to undo".into()))?;
        let changed_diagram_ids = diff_changed_diagrams(&self.project, &entry.before);
        let changed_element_ids = diff_changed_elements(&self.project, &entry.before);
        self.project = entry.before.clone();
        if entry.actor.is_ai_or_script() {
            for eid in &entry.changed_element_ids {
                self.ai_attributions.remove(eid);
            }
        }
        self.redo_stack.push(entry.clone());
        self.emit_event(BusEvent::StateDelta {
            batch_id: entry.batch_id,
            actor: ActorTag::System,
            label: format!("Undo: {}", entry.label),
            changed_element_ids: changed_element_ids.clone(),
            changed_diagram_ids: changed_diagram_ids.clone(),
        });
        Ok(CommandOutcome {
            batch_id: entry.batch_id,
            created_ids: Vec::new(),
            changed_element_ids,
            changed_diagram_ids,
        })
    }

    pub fn redo(&mut self) -> Result<CommandOutcome> {
        let entry = self
            .redo_stack
            .pop()
            .ok_or_else(|| NodusError::Command("nothing to redo".into()))?;
        let changed_diagram_ids = diff_changed_diagrams(&self.project, &entry.after);
        let changed_element_ids = diff_changed_elements(&self.project, &entry.after);
        self.project = entry.after.clone();
        self.undo_stack.push(entry.clone());
        self.emit_event(BusEvent::StateDelta {
            batch_id: entry.batch_id,
            actor: ActorTag::System,
            label: format!("Redo: {}", entry.label),
            changed_element_ids: changed_element_ids.clone(),
            changed_diagram_ids: changed_diagram_ids.clone(),
        });
        Ok(CommandOutcome {
            batch_id: entry.batch_id,
            created_ids: Vec::new(),
            changed_element_ids,
            changed_diagram_ids,
        })
    }

    /// Reverts the most recent AI/Script batch cleanly.
    /// If the AI batch is at the top of the undo stack, pops it directly; otherwise performs a
    /// selective 3-way revert so subsequent human edits on untouched items are preserved.
    pub fn undo_last_ai_batch(&mut self) -> Result<CommandOutcome> {
        let Some(pos) = self
            .undo_stack
            .iter()
            .rposition(|e| e.actor.is_ai_or_script())
        else {
            return Err(NodusError::Command("no AI batch to undo".into()));
        };

        if pos + 1 == self.undo_stack.len() {
            return self.undo();
        }

        let target = self.undo_stack.remove(pos);
        let before_snapshot = self.project.clone();
        let mut working = self.project.clone();

        // Selective revert for elements: restore/delete only elements unchanged since target.after
        let all_el_ids: BTreeSet<Uuid> = target
            .before
            .elements
            .keys()
            .chain(target.after.elements.keys())
            .copied()
            .collect();
        for eid in all_el_ids {
            let b = target.before.elements.get(&eid);
            let a = target.after.elements.get(&eid);
            let cur = working.elements.get(&eid);
            if b != a && cur == a {
                match b {
                    Some(prev_el) => {
                        working.elements.insert(eid, prev_el.clone());
                    }
                    None => {
                        working.elements.remove(&eid);
                    }
                }
            }
        }

        // Selective revert for relations
        let all_rel_ids: BTreeSet<Uuid> = target
            .before
            .relations
            .keys()
            .chain(target.after.relations.keys())
            .copied()
            .collect();
        for rid in all_rel_ids {
            let b = target.before.relations.get(&rid);
            let a = target.after.relations.get(&rid);
            let cur = working.relations.get(&rid);
            if b != a && cur == a {
                match b {
                    Some(prev_rel) => {
                        working.relations.insert(rid, prev_rel.clone());
                    }
                    None => {
                        working.relations.remove(&rid);
                    }
                }
            }
        }

        // Selective revert for diagram nodes/edges added or removed by the AI batch
        for (did, after_diag) in &target.after.diagrams {
            if let Some(cur_diag) = working.diagrams.get_mut(did) {
                let before_diag = target.before.diagrams.get(did);
                // Remove nodes added by AI that still exist untouched
                let before_node_ids: BTreeSet<Uuid> = before_diag
                    .map(|d| d.nodes.iter().map(|n| n.id).collect())
                    .unwrap_or_default();
                let after_node_ids: BTreeSet<Uuid> = after_diag.nodes.iter().map(|n| n.id).collect();
                cur_diag.nodes.retain(|n| {
                    !(after_node_ids.contains(&n.id) && !before_node_ids.contains(&n.id))
                        && working.elements.contains_key(&n.element_id)
                });
                // Restore nodes deleted by AI
                if let Some(bd) = before_diag {
                    for bn in &bd.nodes {
                        if !after_node_ids.contains(&bn.id)
                            && working.elements.contains_key(&bn.element_id)
                            && !cur_diag.nodes.iter().any(|n| n.id == bn.id)
                        {
                            cur_diag.nodes.push(bn.clone());
                        }
                    }
                }
                // Clean edges whose relations were removed and restore deleted edges
                let before_edge_ids: BTreeSet<Uuid> = before_diag
                    .map(|d| d.edges.iter().map(|e| e.id).collect())
                    .unwrap_or_default();
                let after_edge_ids: BTreeSet<Uuid> = after_diag.edges.iter().map(|e| e.id).collect();
                cur_diag.edges.retain(|e| {
                    !(after_edge_ids.contains(&e.id) && !before_edge_ids.contains(&e.id))
                        && working.relations.contains_key(&e.relation_id)
                });
                if let Some(bd) = before_diag {
                    for be in &bd.edges {
                        if !after_edge_ids.contains(&be.id)
                            && working.relations.contains_key(&be.relation_id)
                            && !cur_diag.edges.iter().any(|e| e.id == be.id)
                        {
                            cur_diag.edges.push(be.clone());
                        }
                    }
                }
            }
        }

        for eid in &target.changed_element_ids {
            self.ai_attributions.remove(eid);
        }

        let changed_element_ids = diff_changed_elements(&before_snapshot, &working);
        let changed_diagram_ids = diff_changed_diagrams(&before_snapshot, &working);
        let batch_id = Uuid::new_v4();
        self.project = working.clone();
        self.undo_stack.push(HistoryEntry {
            batch_id,
            actor: ActorTag::Human,
            label: format!("Undo AI: {}", target.label),
            before: before_snapshot,
            after: working,
            changed_element_ids: changed_element_ids.clone(),
        });
        self.redo_stack.clear();

        self.emit_event(BusEvent::StateDelta {
            batch_id,
            actor: ActorTag::System,
            label: format!("Undo AI: {}", target.label),
            changed_element_ids: changed_element_ids.clone(),
            changed_diagram_ids: changed_diagram_ids.clone(),
        });

        Ok(CommandOutcome {
            batch_id,
            created_ids: Vec::new(),
            changed_element_ids,
            changed_diagram_ids,
        })
    }
}

fn apply_single(
    project: &mut Project,
    actor: ActorTag,
    cmd: Command,
) -> Result<CommandOutcome> {
    let mut created_ids = Vec::new();
    let mut changed_diagram_ids = Vec::new();

    match cmd {
        Command::RenameProject { name } => {
            if name.trim().is_empty() {
                return Err(NodusError::Validation("project name cannot be empty".into()));
            }
            project.name = name;
        }
        Command::SetProjectMode { mode } => {
            project.mode = mode;
            if mode == ProjectMode::ArchiMate {
                project.ensure_archimate_packages();
            }
            changed_diagram_ids.extend(project.diagrams.keys().copied());
        }
        Command::SetDiagramViewpoint {
            diagram_id,
            viewpoint,
        } => {
            let diag = project
                .diagrams
                .get_mut(&diagram_id)
                .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
            diag.viewpoint = viewpoint;
            changed_diagram_ids.push(diagram_id);
        }
        Command::UpdateProjectMetadata {
            name,
            description,
            version,
            default_diagram_id,
            clear_default_diagram,
        } => {
            if let Some(n) = name {
                let t = n.trim();
                if t.is_empty() {
                    return Err(NodusError::Validation("project name cannot be empty".into()));
                }
                project.name = t.to_string();
            }
            if let Some(d) = description {
                project.description = d;
            }
            if let Some(v) = version {
                let t = v.trim();
                if !t.is_empty() {
                    project.version = t.to_string();
                }
            }
            if clear_default_diagram {
                project.default_diagram_id = None;
            } else if let Some(did) = default_diagram_id {
                if !project.diagrams.contains_key(&did) {
                    return Err(NodusError::Validation(format!(
                        "diagram {did} not found in project"
                    )));
                }
                project.default_diagram_id = Some(did);
            }
        }
        Command::CreatePackage { name, parent_id } => {
            let id = Uuid::new_v4();
            let slug = unique_package_slug(project, &slugify(&name));
            project.packages.insert(
                id,
                Package {
                    id,
                    name,
                    parent_id,
                    file_slug: slug,
                },
            );
            created_ids.push(id);
        }
        Command::RenamePackage { package_id, name } => {
            if name.trim().is_empty() {
                return Err(NodusError::Validation("package name cannot be empty".into()));
            }
            if !project.packages.contains_key(&package_id) {
                return Err(NodusError::NotFound(format!("package {package_id}")));
            }
            let base_slug = slugify(&name);
            let existing: BTreeSet<String> = project
                .packages
                .iter()
                .filter(|(&id, _)| id != package_id)
                .map(|(_, p)| p.file_slug.clone())
                .collect();
            let mut slug = base_slug.clone();
            let mut i = 2;
            while existing.contains(&slug) {
                slug = format!("{base_slug}_{i}");
                i += 1;
            }
            if let Some(pkg) = project.packages.get_mut(&package_id) {
                pkg.name = name;
                pkg.file_slug = slug;
            }
        }
        Command::DeletePackage { package_id } => {
            if project.packages.len() <= 1 {
                return Err(NodusError::Validation(
                    "cannot delete the last remaining package in a project".into(),
                ));
            }
            if !project.packages.contains_key(&package_id) {
                return Err(NodusError::NotFound(format!("package {package_id}")));
            }
            let fallback_pkg_id = project
                .packages
                .keys()
                .copied()
                .find(|&id| id != package_id)
                .ok_or_else(|| NodusError::Validation("no fallback package".into()))?;
            for el in project.elements.values_mut() {
                if el.package_id == package_id {
                    el.package_id = fallback_pkg_id;
                }
            }
            for pkg in project.packages.values_mut() {
                if pkg.parent_id == Some(package_id) {
                    pkg.parent_id = None;
                }
            }
            project.packages.remove(&package_id);
        }
        Command::CreateDiagram {
            id,
            name,
            diagram_kind,
        } => {
            let did = id.unwrap_or_else(Uuid::new_v4);
            let slug = unique_diagram_slug(project, &slugify(&name));
            let mut diag = Diagram::new(name, diagram_kind, slug);
            diag.id = did;
            project.diagrams.insert(did, diag);
            if project.default_diagram_id.is_none() {
                project.default_diagram_id = Some(did);
            }
            created_ids.push(did);
            changed_diagram_ids.push(did);
        }
        Command::RenameDiagram { diagram_id, name } => {
            let diag = project
                .diagrams
                .get_mut(&diagram_id)
                .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
            diag.name = name;
            changed_diagram_ids.push(diagram_id);
        }
        Command::DeleteDiagram { diagram_id } => {
            project
                .diagrams
                .remove(&diagram_id)
                .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
            if project.default_diagram_id == Some(diagram_id) {
                project.default_diagram_id = project.diagrams.keys().next().copied();
            }
            changed_diagram_ids.push(diagram_id);
        }
        Command::UpdateCamera { diagram_id, camera } => {
            let diag = project
                .diagrams
                .get_mut(&diagram_id)
                .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
            diag.camera = camera;
        }
        Command::CreateElement {
            id,
            package_id,
            name,
            element_kind,
            stereotype,
            documentation,
        } => {
            let pkg_id = package_id
                .or_else(|| {
                    if project.mode == ProjectMode::ArchiMate {
                        match &element_kind {
                            ElementKind::ArchiMate { concept } => {
                                Some(project.ensure_package(concept.layer().label()))
                            }
                            ElementKind::SketchSticky { .. } | ElementKind::SketchGroup => {
                                Some(project.ensure_package("Other"))
                            }
                            _ => None,
                        }
                    } else {
                        None
                    }
                })
                .or_else(|| project.default_package_id())
                .unwrap_or_else(|| project.ensure_package("domain"));
            let mut el = Element::new(pkg_id, name, element_kind);
            if let Some(eid) = id {
                el.id = eid;
            }
            el.stereotype = stereotype;
            if let Some(doc) = documentation {
                el.documentation = doc;
            }
            el.last_actor = actor;
            el.updated_at = Utc::now();
            let eid = el.id;
            project.elements.insert(eid, el);
            created_ids.push(eid);
        }
        Command::UpdateElement {
            element_id,
            name,
            stereotype,
            documentation,
            element_kind,
            tags,
        } => {
            let el = project
                .elements
                .get_mut(&element_id)
                .ok_or_else(|| NodusError::NotFound(format!("element {element_id}")))?;
            if let Some(n) = name {
                el.name = n;
            }
            if let Some(st) = stereotype {
                let trimmed = st.trim();
                el.stereotype = if trimmed.is_empty() {
                    None
                } else {
                    Some(trimmed.to_string())
                };
            }
            if let Some(doc) = documentation {
                el.documentation = doc;
            }
            if let Some(k) = element_kind {
                el.kind = k;
            }
            if let Some(t) = tags {
                el.tags = t;
            }
            el.last_actor = actor;
            el.updated_at = Utc::now();
            let (w, h) = estimate_node_size(el);
            let skip_auto_grow = matches!(
                el.kind,
                ElementKind::Pool
                    | ElementKind::Swimlane
                    | ElementKind::SystemBoundary
                    | ElementKind::SketchGroup
            ) || matches!(
                el.kind,
                ElementKind::ArchiMate { concept } if concept.is_container_like()
            );
            for diag in project.diagrams.values_mut() {
                for node in &mut diag.nodes {
                    if node.element_id == element_id && !skip_auto_grow {
                        node.width = node.width.max(w);
                        node.height = node.height.max(h);
                    }
                }
            }
        }
        Command::DeleteElement { element_id } => {
            project
                .elements
                .remove(&element_id)
                .ok_or_else(|| NodusError::NotFound(format!("element {element_id}")))?;
            let rel_ids: Vec<Uuid> = project
                .relations
                .values()
                .filter(|r| r.source_id == element_id || r.target_id == element_id)
                .map(|r| r.id)
                .collect();
            for rid in &rel_ids {
                project.relations.remove(rid);
            }
            for (&did, diag) in &mut project.diagrams {
                let before_n = diag.nodes.len();
                let before_e = diag.edges.len();
                diag.nodes.retain(|n| n.element_id != element_id);
                diag.edges.retain(|e| !rel_ids.contains(&e.relation_id));
                if diag.nodes.len() != before_n || diag.edges.len() != before_e {
                    changed_diagram_ids.push(did);
                }
            }
        }
        Command::AddAttributeSignature {
            element_id,
            signature,
        } => {
            let attr = parse_attribute(&signature)?;
            let attr_id = attr.id;
            let el = project
                .elements
                .get_mut(&element_id)
                .ok_or_else(|| NodusError::NotFound(format!("element {element_id}")))?;
            match &mut el.kind {
                ElementKind::Class { attributes, .. }
                | ElementKind::AbstractClass { attributes, .. }
                | ElementKind::Interface { attributes, .. } => attributes.push(attr),
                _ => {
                    return Err(NodusError::Validation(format!(
                        "{} does not support attributes",
                        el.kind.label()
                    )))
                }
            }
            el.last_actor = actor;
            el.updated_at = Utc::now();
            let (w, h) = estimate_node_size(el);
            resize_nodes_to_fit(project, element_id, w, h);
            created_ids.push(attr_id);
        }
        Command::AddOperationSignature {
            element_id,
            signature,
        } => {
            let op = parse_operation(&signature)?;
            let op_id = op.id;
            let el = project
                .elements
                .get_mut(&element_id)
                .ok_or_else(|| NodusError::NotFound(format!("element {element_id}")))?;
            match &mut el.kind {
                ElementKind::Class { operations, .. }
                | ElementKind::AbstractClass { operations, .. }
                | ElementKind::Interface { operations, .. } => operations.push(op),
                _ => {
                    return Err(NodusError::Validation(format!(
                        "{} does not support operations",
                        el.kind.label()
                    )))
                }
            }
            el.last_actor = actor;
            el.updated_at = Utc::now();
            let (w, h) = estimate_node_size(el);
            resize_nodes_to_fit(project, element_id, w, h);
            created_ids.push(op_id);
        }
        Command::ReplaceMembers {
            element_id,
            attributes,
            operations,
        } => {
            let el = project
                .elements
                .get_mut(&element_id)
                .ok_or_else(|| NodusError::NotFound(format!("element {element_id}")))?;
            match &mut el.kind {
                ElementKind::Class {
                    attributes: a,
                    operations: o,
                    ..
                }
                | ElementKind::AbstractClass {
                    attributes: a,
                    operations: o,
                }
                | ElementKind::Interface {
                    attributes: a,
                    operations: o,
                } => {
                    *a = attributes;
                    *o = operations;
                }
                _ => {
                    return Err(NodusError::Validation(format!(
                        "{} does not support attributes/operations",
                        el.kind.label()
                    )))
                }
            }
            el.last_actor = actor;
            el.updated_at = Utc::now();
            let (w, h) = estimate_node_size(el);
            resize_nodes_to_fit(project, element_id, w, h);
        }
        Command::SetEnumLiterals {
            element_id,
            literals,
        } => {
            let el = project
                .elements
                .get_mut(&element_id)
                .ok_or_else(|| NodusError::NotFound(format!("element {element_id}")))?;
            match &mut el.kind {
                ElementKind::Enum { literals: lits } => *lits = literals,
                _ => return Err(NodusError::Validation("element is not an Enum".into())),
            }
            el.last_actor = actor;
            el.updated_at = Utc::now();
            let (w, h) = estimate_node_size(el);
            resize_nodes_to_fit(project, element_id, w, h);
        }
        Command::AddNodeToDiagram {
            diagram_id,
            element_id,
            x,
            y,
            width,
            height,
            parent_node_id,
        } => {
            let el = project
                .elements
                .get(&element_id)
                .ok_or_else(|| NodusError::NotFound(format!("element {element_id}")))?;
            let (est_w, est_h) = estimate_node_size(el);
            let diag = project
                .diagrams
                .get_mut(&diagram_id)
                .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
            if let Some(existing) = diag.nodes.iter().find(|n| n.element_id == element_id) {
                created_ids.push(existing.id);
            } else {
                let mut node = DiagramNode::new(
                    element_id,
                    x,
                    y,
                    width.unwrap_or(est_w),
                    height.unwrap_or(est_h),
                );
                node.parent_node_id = parent_node_id;
                let nid = node.id;
                diag.nodes.push(node);
                created_ids.push(nid);
            }
            changed_diagram_ids.push(diagram_id);
        }
        Command::MoveResizeNode {
            diagram_id,
            node_id,
            x,
            y,
            width,
            height,
            pinned,
            parent_node_id,
        } => {
            let diag = project
                .diagrams
                .get_mut(&diagram_id)
                .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
            let node = diag
                .nodes
                .iter_mut()
                .find(|n| n.id == node_id)
                .ok_or_else(|| NodusError::NotFound(format!("node {node_id}")))?;
            node.x = x;
            node.y = y;
            if let Some(w) = width {
                node.width = w.max(24.0);
            }
            if let Some(h) = height {
                node.height = h.max(24.0);
            }
            if let Some(p) = pinned {
                node.pinned = p;
            }
            if let Some(parent_opt) = parent_node_id {
                if parent_opt != Some(node_id) {
                    node.parent_node_id = parent_opt;
                }
            }
            changed_diagram_ids.push(diagram_id);
        }
        Command::SetNodePinned {
            diagram_id,
            node_id,
            pinned,
        } => {
            let diag = project
                .diagrams
                .get_mut(&diagram_id)
                .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
            let node = diag
                .nodes
                .iter_mut()
                .find(|n| n.id == node_id)
                .ok_or_else(|| NodusError::NotFound(format!("node {node_id}")))?;
            node.pinned = pinned;
            changed_diagram_ids.push(diagram_id);
        }
        Command::SetNodeStyle {
            diagram_id,
            node_id,
            accent_override,
        } => {
            let diag = project
                .diagrams
                .get_mut(&diagram_id)
                .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
            let node = diag
                .nodes
                .iter_mut()
                .find(|n| n.id == node_id)
                .ok_or_else(|| NodusError::NotFound(format!("node {node_id}")))?;
            node.accent_override = accent_override.and_then(|s| {
                let t = s.trim();
                if t.is_empty() {
                    None
                } else {
                    Some(t.to_string())
                }
            });
            changed_diagram_ids.push(diagram_id);
        }
        Command::RemoveNodeFromDiagram {
            diagram_id,
            node_id,
        } => {
            let diag = project
                .diagrams
                .get_mut(&diagram_id)
                .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
            let elem_id = diag
                .nodes
                .iter()
                .find(|n| n.id == node_id)
                .map(|n| n.element_id)
                .ok_or_else(|| NodusError::NotFound(format!("node {node_id}")))?;
            diag.nodes.retain(|n| n.id != node_id);
            let rels_to_drop: BTreeSet<Uuid> = project
                .relations
                .values()
                .filter(|r| r.source_id == elem_id || r.target_id == elem_id)
                .map(|r| r.id)
                .collect();
            diag.edges.retain(|e| !rels_to_drop.contains(&e.relation_id));
            changed_diagram_ids.push(diagram_id);
        }
        Command::CreateRelation {
            id,
            diagram_id,
            relation_kind,
            source_id,
            target_id,
            label,
            stereotype,
            source_multiplicity,
            target_multiplicity,
            guard,
            order,
            fragment_id,
            operand_index,
            access_type,
            influence_strength,
            is_directed,
        } => {
            let mut rel = Relation::new(relation_kind, source_id, target_id);
            if let Some(rid) = id {
                rel.id = rid;
            }
            rel.label = label;
            rel.stereotype = stereotype;
            rel.source_multiplicity = source_multiplicity;
            rel.target_multiplicity = target_multiplicity;
            rel.guard = guard;
            rel.access_type = access_type;
            rel.influence_strength = influence_strength.and_then(non_empty_opt);
            rel.is_directed = is_directed.unwrap_or(false);
            rel.order = order.unwrap_or_else(|| {
                if relation_kind.is_sequence_message() {
                    project
                        .relations
                        .values()
                        .filter(|r| r.kind.is_sequence_message())
                        .map(|r| r.order)
                        .max()
                        .unwrap_or(0)
                        + 1
                } else {
                    0
                }
            });
            rel.fragment_id = fragment_id;
            rel.operand_index = operand_index;
            rel.last_actor = actor;

            validate_relation(project, &rel)?;
            let rid = rel.id;
            project.relations.insert(rid, rel);
            created_ids.push(rid);

            if let Some(did) = diagram_id {
                let diag = project
                    .diagrams
                    .get_mut(&did)
                    .ok_or_else(|| NodusError::NotFound(format!("diagram {did}")))?;
                let mut edge = DiagramEdge::new(rid);
                if relation_kind.is_sequence_message() {
                    edge.routing = EdgeRouting::Straight;
                    let max_y = diag
                        .edges
                        .iter()
                        .filter_map(|e| e.y_position)
                        .fold(110.0_f64, f64::max);
                    edge.y_position = Some(max_y + 56.0);
                }
                diag.edges.push(edge);
                changed_diagram_ids.push(did);
            }
        }
        Command::UpdateRelation {
            relation_id,
            label,
            stereotype,
            source_multiplicity,
            target_multiplicity,
            guard,
            order,
            access_type,
            influence_strength,
            is_directed,
        } => {
            let rel = project
                .relations
                .get_mut(&relation_id)
                .ok_or_else(|| NodusError::NotFound(format!("relation {relation_id}")))?;
            if let Some(l) = label {
                rel.label = non_empty_opt(l);
            }
            if let Some(s) = stereotype {
                rel.stereotype = non_empty_opt(s);
            }
            if let Some(sm) = source_multiplicity {
                rel.source_multiplicity = non_empty_opt(sm);
            }
            if let Some(tm) = target_multiplicity {
                rel.target_multiplicity = non_empty_opt(tm);
            }
            if let Some(g) = guard {
                rel.guard = non_empty_opt(g);
            }
            if let Some(o) = order {
                rel.order = o;
            }
            if let Some(at) = access_type {
                rel.access_type = Some(at);
            }
            if let Some(inf) = influence_strength {
                rel.influence_strength = non_empty_opt(inf);
            }
            if let Some(dir) = is_directed {
                rel.is_directed = dir;
            }
            rel.last_actor = actor;
        }
        Command::UpdateDiagramEdge {
            diagram_id,
            edge_id,
            routing,
            source_port,
            target_port,
            waypoints,
            y_position,
        } => {
            let diag = project
                .diagrams
                .get_mut(&diagram_id)
                .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
            let edge = diag
                .edges
                .iter_mut()
                .find(|e| e.id == edge_id)
                .ok_or_else(|| NodusError::NotFound(format!("edge {edge_id}")))?;
            if let Some(r) = routing {
                edge.routing = r;
            }
            if let Some(sp) = source_port {
                edge.source_port = sp;
            }
            if let Some(tp) = target_port {
                edge.target_port = tp;
            }
            if let Some(wp) = waypoints {
                edge.waypoints = wp;
            }
            if let Some(yp) = y_position {
                edge.y_position = yp;
            }
            changed_diagram_ids.push(diagram_id);
        }
        Command::DeleteRelation { relation_id } => {
            project
                .relations
                .remove(&relation_id)
                .ok_or_else(|| NodusError::NotFound(format!("relation {relation_id}")))?;
            for (&did, diag) in &mut project.diagrams {
                let before = diag.edges.len();
                diag.edges.retain(|e| e.relation_id != relation_id);
                if diag.edges.len() != before {
                    changed_diagram_ids.push(did);
                }
            }
        }
        Command::ReorderSequenceMessage {
            diagram_id,
            relation_id,
            new_order,
        } => {
            let diag_edge_rels: Vec<Uuid> = project
                .diagrams
                .get(&diagram_id)
                .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?
                .edges
                .iter()
                .map(|e| e.relation_id)
                .collect();

            let mut ordered: Vec<(Uuid, i32)> = diag_edge_rels
                .into_iter()
                .filter_map(|rid| {
                    let r = project.relations.get(&rid)?;
                    if r.kind.is_sequence_message() {
                        Some((rid, r.order))
                    } else {
                        None
                    }
                })
                .collect();
            ordered.sort_by_key(|&(_, o)| o);

            if let Some(cur_pos) = ordered.iter().position(|&(rid, _)| rid == relation_id) {
                let item = ordered.remove(cur_pos);
                let target_idx = (new_order.max(1) as usize - 1).min(ordered.len());
                ordered.insert(target_idx, item);
                for (idx, (rid, _)) in ordered.iter().enumerate() {
                    if let Some(r) = project.relations.get_mut(rid) {
                        r.order = (idx as i32) + 1;
                        r.last_actor = actor;
                    }
                }
            }
            layout::auto_layout(project, diagram_id, true)?;
            changed_diagram_ids.push(diagram_id);
        }
        Command::ApplyDsl { diagram_id, source } => {
            dsl::apply_diagram_dsl(project, diagram_id, &source, actor)?;
            changed_diagram_ids.push(diagram_id);
        }
        Command::AutoLayout {
            diagram_id,
            keep_pinned,
        } => {
            layout::auto_layout(project, diagram_id, keep_pinned)?;
            changed_diagram_ids.push(diagram_id);
        }
        Command::ApplyQuickFix { quick_fix } => {
            linter::apply_quick_fix(project, &quick_fix, actor)?;
        }
        Command::SetWalkthrough { diagram_id, steps } => {
            let diag = project
                .diagrams
                .get_mut(&diagram_id)
                .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
            diag.walkthrough = steps;
            changed_diagram_ids.push(diagram_id);
        }
        Command::ReplaceProject { project: new_proj } => {
            *project = new_proj;
            changed_diagram_ids.extend(project.diagrams.keys().copied());
        }
    }

    Ok(CommandOutcome {
        batch_id: Uuid::nil(),
        created_ids,
        changed_element_ids: Vec::new(),
        changed_diagram_ids,
    })
}

fn resize_nodes_to_fit(project: &mut Project, element_id: Uuid, min_w: f64, min_h: f64) {
    for diag in project.diagrams.values_mut() {
        for node in &mut diag.nodes {
            if node.element_id == element_id {
                node.width = node.width.max(min_w);
                node.height = node.height.max(min_h);
            }
        }
    }
}

fn unique_package_slug(project: &Project, base: &str) -> String {
    let existing: BTreeSet<&str> = project
        .packages
        .values()
        .map(|p| p.file_slug.as_str())
        .collect();
    if !existing.contains(base) {
        return base.to_string();
    }
    let mut i = 2;
    loop {
        let candidate = format!("{base}_{i}");
        if !existing.contains(candidate.as_str()) {
            return candidate;
        }
        i += 1;
    }
}

fn unique_diagram_slug(project: &Project, base: &str) -> String {
    let existing: BTreeSet<&str> = project
        .diagrams
        .values()
        .map(|d| d.file_slug.as_str())
        .collect();
    if !existing.contains(base) {
        return base.to_string();
    }
    let mut i = 2;
    loop {
        let candidate = format!("{base}_{i}");
        if !existing.contains(candidate.as_str()) {
            return candidate;
        }
        i += 1;
    }
}

fn diff_changed_elements(before: &Project, after: &Project) -> Vec<Uuid> {
    let mut ids = BTreeSet::new();
    for (&id, el) in &after.elements {
        if before.elements.get(&id) != Some(el) {
            ids.insert(id);
        }
    }
    for &id in before.elements.keys() {
        if !after.elements.contains_key(&id) {
            ids.insert(id);
        }
    }
    ids.into_iter().collect()
}

fn non_empty_opt(s: String) -> Option<String> {
    let t = s.trim();
    if t.is_empty() {
        None
    } else {
        Some(t.to_string())
    }
}

fn diff_changed_diagrams(before: &Project, after: &Project) -> Vec<Uuid> {
    let mut ids = BTreeSet::new();
    for (&id, d) in &after.diagrams {
        if before.diagrams.get(&id) != Some(d) {
            ids.insert(id);
        }
    }
    for &id in before.diagrams.keys() {
        if !after.diagrams.contains_key(&id) {
            ids.insert(id);
        }
    }
    ids.into_iter().collect()
}

fn cmd_name(cmd: &Command) -> &'static str {
    match cmd {
        Command::RenameProject { .. } => "RenameProject",
        Command::SetProjectMode { .. } => "SetProjectMode",
        Command::SetDiagramViewpoint { .. } => "SetDiagramViewpoint",
        Command::UpdateProjectMetadata { .. } => "UpdateProjectMetadata",
        Command::CreatePackage { .. } => "CreatePackage",
        Command::RenamePackage { .. } => "RenamePackage",
        Command::DeletePackage { .. } => "DeletePackage",
        Command::CreateDiagram { .. } => "CreateDiagram",
        Command::RenameDiagram { .. } => "RenameDiagram",
        Command::DeleteDiagram { .. } => "DeleteDiagram",
        Command::UpdateCamera { .. } => "UpdateCamera",
        Command::CreateElement { .. } => "CreateElement",
        Command::UpdateElement { .. } => "UpdateElement",
        Command::DeleteElement { .. } => "DeleteElement",
        Command::AddAttributeSignature { .. } => "AddAttributeSignature",
        Command::AddOperationSignature { .. } => "AddOperationSignature",
        Command::ReplaceMembers { .. } => "ReplaceMembers",
        Command::SetEnumLiterals { .. } => "SetEnumLiterals",
        Command::AddNodeToDiagram { .. } => "AddNodeToDiagram",
        Command::MoveResizeNode { .. } => "MoveResizeNode",
        Command::SetNodePinned { .. } => "SetNodePinned",
        Command::SetNodeStyle { .. } => "SetNodeStyle",
        Command::RemoveNodeFromDiagram { .. } => "RemoveNodeFromDiagram",
        Command::CreateRelation { .. } => "CreateRelation",
        Command::UpdateRelation { .. } => "UpdateRelation",
        Command::UpdateDiagramEdge { .. } => "UpdateDiagramEdge",
        Command::DeleteRelation { .. } => "DeleteRelation",
        Command::ReorderSequenceMessage { .. } => "ReorderSequenceMessage",
        Command::ApplyDsl { .. } => "ApplyDsl",
        Command::AutoLayout { .. } => "AutoLayout",
        Command::ApplyQuickFix { .. } => "ApplyQuickFix",
        Command::SetWalkthrough { .. } => "SetWalkthrough",
        Command::ReplaceProject { .. } => "ReplaceProject",
    }
}
