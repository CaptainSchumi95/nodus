use std::collections::{BTreeMap, BTreeSet};

use chrono::Utc;
use uuid::Uuid;

use crate::command::ActorTag;
use crate::diagram::{layout, DiagramEdge, DiagramKind, DiagramNode, EdgeRouting};
use crate::model::{
    CombinedFragmentOp, Element, ElementKind, FragmentOperand, LifelineRole, Project, Relation,
    RelationKind,
};
use crate::{NodusError, Result};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedParticipant {
    pub name: String,
    pub role: LifelineRole,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedMessage {
    pub source: String,
    pub target: String,
    pub kind: RelationKind,
    pub label: String,
    pub fragment_idx: Option<usize>,
    pub operand_idx: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedFragment {
    pub operator: CombinedFragmentOp,
    pub operands: Vec<FragmentOperand>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedSequence {
    pub title: Option<String>,
    pub participants: Vec<ParsedParticipant>,
    pub fragments: Vec<ParsedFragment>,
    pub messages: Vec<ParsedMessage>,
}

/// Formats a Sequence diagram into bidirectional Live Split DSL.
pub fn format_sequence_dsl(project: &Project, diagram_id: Uuid) -> Result<String> {
    let diagram = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
    if diagram.kind != DiagramKind::Sequence {
        return Err(NodusError::Validation("not a sequence diagram".into()));
    }

    let mut lines = Vec::new();
    let seq_title = diagram.name.replace(' ', "");
    lines.push(format!("sequence {seq_title}"));
    lines.push(String::new());

    let mut lifelines: Vec<(&DiagramNode, &Element)> = diagram
        .nodes
        .iter()
        .filter_map(|n| {
            let el = project.elements.get(&n.element_id)?;
            if matches!(el.kind, ElementKind::Lifeline { .. }) {
                Some((n, el))
            } else {
                None
            }
        })
        .collect();
    lifelines.sort_by(|a, b| a.0.x.partial_cmp(&b.0.x).unwrap_or(std::cmp::Ordering::Equal));

    for (_, el) in &lifelines {
        if let ElementKind::Lifeline { role, .. } = &el.kind {
            let kw = match role {
                LifelineRole::Actor => "actor",
                LifelineRole::Service => "service",
                LifelineRole::Entity => "entity",
                LifelineRole::Boundary => "boundary",
                LifelineRole::Database => "database",
                LifelineRole::Generic => "participant",
            };
            lines.push(format!("{kw} {}", el.name));
        }
    }
    lines.push(String::new());

    let mut msgs: Vec<&Relation> = diagram
        .edges
        .iter()
        .filter_map(|e| project.relations.get(&e.relation_id))
        .filter(|r| r.kind.is_sequence_message())
        .collect();
    msgs.sort_by_key(|r| r.order);

    let mut open_fragment: Option<(Uuid, usize)> = None;
    for rel in msgs {
        let src_name = project
            .elements
            .get(&rel.source_id)
            .map(|e| e.name.as_str())
            .unwrap_or("Unknown");
        let dst_name = project
            .elements
            .get(&rel.target_id)
            .map(|e| e.name.as_str())
            .unwrap_or("Unknown");
        let arrow = match rel.kind {
            RelationKind::ReturnMessage => "-->",
            RelationKind::AsyncMessage => "->>",
            _ => "->",
        };
        let label = rel.label.as_deref().unwrap_or("");

        match (open_fragment, rel.fragment_id) {
            (Some((open_fid, open_op)), Some(fid)) if open_fid == fid => {
                let op_idx = rel.operand_index.unwrap_or(0);
                if op_idx != open_op {
                    let guard = project
                        .elements
                        .get(&fid)
                        .and_then(|el| match &el.kind {
                            ElementKind::CombinedFragment { operands, .. } => {
                                operands.get(op_idx).map(|o| o.guard.as_str())
                            }
                            _ => None,
                        })
                        .unwrap_or("else");
                    lines.push(format!("else [{guard}]"));
                    open_fragment = Some((fid, op_idx));
                }
            }
            (Some(_), Some(fid)) => {
                lines.push("end".to_string());
                open_fragment = open_frag_header(project, fid, rel.operand_index.unwrap_or(0), &mut lines);
            }
            (Some(_), None) => {
                lines.push("end".to_string());
                open_fragment = None;
            }
            (None, Some(fid)) => {
                open_fragment = open_frag_header(project, fid, rel.operand_index.unwrap_or(0), &mut lines);
            }
            (None, None) => {}
        }

        let indent = if open_fragment.is_some() { "  " } else { "" };
        lines.push(format!("{indent}{src_name} {arrow} {dst_name}: {label}"));
    }

    if open_fragment.is_some() {
        lines.push("end".to_string());
    }

    Ok(lines.join("\n"))
}

fn open_frag_header(
    project: &Project,
    fid: Uuid,
    op_idx: usize,
    lines: &mut Vec<String>,
) -> Option<(Uuid, usize)> {
    if let Some(el) = project.elements.get(&fid) {
        if let ElementKind::CombinedFragment { operator, operands } = &el.kind {
            let guard = operands
                .get(op_idx)
                .map(|o| o.guard.as_str())
                .unwrap_or("condition");
            lines.push(format!("{} [{}]", operator.keyword(), guard));
            return Some((fid, op_idx));
        }
    }
    None
}

/// Parses Sequence DSL text into structured participants, combined fragments, and ordered messages.
pub fn parse_sequence_dsl(source: &str) -> Result<ParsedSequence> {
    let mut title = None;
    let mut participants: Vec<ParsedParticipant> = Vec::new();
    let mut participant_names: BTreeSet<String> = BTreeSet::new();
    let mut fragments: Vec<ParsedFragment> = Vec::new();
    let mut messages: Vec<ParsedMessage> = Vec::new();
    let mut active_frag: Option<(usize, usize)> = None;

    for (idx, raw_line) in source.lines().enumerate() {
        let line_no = idx + 1;
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with("//") || line.starts_with('#') {
            continue;
        }

        if let Some(rest) = line.strip_prefix("sequence ") {
            let t = rest.trim();
            if !t.is_empty() {
                title = Some(t.to_string());
            }
            continue;
        }

        if let Some((role, name)) = parse_participant_decl(line) {
            if name.is_empty() {
                return Err(NodusError::DslParse {
                    line: line_no,
                    message: "participant name cannot be empty".into(),
                });
            }
            if participant_names.insert(name.to_lowercase()) {
                participants.push(ParsedParticipant {
                    name: name.to_string(),
                    role,
                });
            }
            continue;
        }

        if let Some((op, guard)) = parse_fragment_start(line) {
            if active_frag.is_some() {
                return Err(NodusError::DslParse {
                    line: line_no,
                    message: "nested combined fragments are not supported yet; close with 'end' first".into(),
                });
            }
            let f_idx = fragments.len();
            fragments.push(ParsedFragment {
                operator: op,
                operands: vec![FragmentOperand { guard }],
            });
            active_frag = Some((f_idx, 0));
            continue;
        }

        if line == "else" || line.starts_with("else ") || line.starts_with("else[") {
            let (f_idx, _) = active_frag.ok_or_else(|| NodusError::DslParse {
                line: line_no,
                message: "'else' outside of an active 'alt'/'opt'/'loop' block".into(),
            })?;
            let guard = extract_bracket_or_rest(line.strip_prefix("else").unwrap_or(""));
            let op_idx = fragments[f_idx].operands.len();
            fragments[f_idx].operands.push(FragmentOperand {
                guard: if guard.is_empty() {
                    "else".to_string()
                } else {
                    guard
                },
            });
            active_frag = Some((f_idx, op_idx));
            continue;
        }

        if line == "end" {
            if active_frag.is_none() {
                return Err(NodusError::DslParse {
                    line: line_no,
                    message: "unexpected 'end' without matching fragment header".into(),
                });
            }
            active_frag = None;
            continue;
        }

        // Message line: A -> B: msg | A ->> B: msg | A --> B: msg
        let msg = parse_message_line(line, line_no, active_frag)?;
        if participant_names.insert(msg.source.to_lowercase()) {
            participants.push(ParsedParticipant {
                name: msg.source.clone(),
                role: LifelineRole::Service,
            });
        }
        if participant_names.insert(msg.target.to_lowercase()) {
            participants.push(ParsedParticipant {
                name: msg.target.clone(),
                role: LifelineRole::Service,
            });
        }
        messages.push(msg);
    }

    if active_frag.is_some() {
        return Err(NodusError::DslParse {
            line: source.lines().count().max(1),
            message: "unclosed fragment block; missing 'end'".into(),
        });
    }

    Ok(ParsedSequence {
        title,
        participants,
        fragments,
        messages,
    })
}

/// Applies parsed Sequence DSL back into the live `Project`, preserving existing Lifeline UUIDs and pinned X coordinates.
pub fn apply_sequence_dsl(
    project: &mut Project,
    diagram_id: Uuid,
    source: &str,
    actor: ActorTag,
) -> Result<()> {
    let parsed = parse_sequence_dsl(source)?;

    let diag_snapshot = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?
        .clone();
    if diag_snapshot.kind != DiagramKind::Sequence {
        return Err(NodusError::Validation("not a sequence diagram".into()));
    }

    let pkg_id = diag_snapshot
        .nodes
        .iter()
        .find_map(|n| project.elements.get(&n.element_id).map(|e| e.package_id))
        .or_else(|| project.default_package_id())
        .unwrap_or_else(|| project.ensure_package("domain"));

    // Map existing lifelines in this diagram by lowercase name so UUIDs & pinned positions survive
    let mut existing_lifelines: BTreeMap<String, (Uuid, DiagramNode)> = BTreeMap::new();
    let mut old_frag_ids: Vec<Uuid> = Vec::new();
    let mut old_rel_ids: Vec<Uuid> = Vec::new();

    for node in &diag_snapshot.nodes {
        if let Some(el) = project.elements.get(&node.element_id) {
            match &el.kind {
                ElementKind::Lifeline { .. } => {
                    existing_lifelines.insert(el.name.to_lowercase(), (el.id, node.clone()));
                }
                ElementKind::CombinedFragment { .. } => {
                    old_frag_ids.push(el.id);
                }
                _ => {}
            }
        }
    }
    for edge in &diag_snapshot.edges {
        old_rel_ids.push(edge.relation_id);
    }

    // Remove old sequence relations and fragments belonging exclusively to this diagram
    for rid in old_rel_ids {
        project.relations.remove(&rid);
    }
    for fid in old_frag_ids {
        project.elements.remove(&fid);
    }

    let mut new_nodes: Vec<DiagramNode> = Vec::new();
    let mut lifeline_ids_by_name: BTreeMap<String, Uuid> = BTreeMap::new();
    let mut x_cursor = 110.0;

    for part in &parsed.participants {
        let key = part.name.to_lowercase();
        let (el_id, mut node) = if let Some((id, existing_node)) = existing_lifelines.remove(&key) {
            if let Some(el) = project.elements.get_mut(&id) {
                el.name = part.name.clone();
                if let ElementKind::Lifeline { role, .. } = &mut el.kind {
                    *role = part.role;
                }
                el.last_actor = actor;
                el.updated_at = Utc::now();
            }
            (id, existing_node)
        } else {
            let mut el = Element::new(
                pkg_id,
                part.name.clone(),
                ElementKind::Lifeline {
                    role: part.role,
                    represents_element_id: None,
                },
            );
            el.last_actor = actor;
            let id = el.id;
            let (w, h) = crate::diagram::estimate_node_size(&el);
            project.elements.insert(id, el);
            (id, DiagramNode::new(id, x_cursor, 68.0, w, h))
        };

        if !node.pinned {
            node.x = x_cursor;
            node.y = 68.0;
        }
        x_cursor = node.x + node.width + 115.0;
        lifeline_ids_by_name.insert(key, el_id);
        new_nodes.push(node);
    }

    // Remove lifelines that were removed from DSL (only if not referenced by another diagram)
    for (_, (old_id, _)) in existing_lifelines {
        let used_elsewhere = project
            .diagrams
            .iter()
            .any(|(&did, d)| did != diagram_id && d.nodes.iter().any(|n| n.element_id == old_id));
        if !used_elsewhere {
            project.elements.remove(&old_id);
        }
    }

    // Create CombinedFragment elements
    let mut frag_ids: Vec<Uuid> = Vec::new();
    for frag in &parsed.fragments {
        let mut el = Element::new(
            pkg_id,
            frag.operator.keyword().to_uppercase(),
            ElementKind::CombinedFragment {
                operator: frag.operator,
                operands: frag.operands.clone(),
            },
        );
        el.last_actor = actor;
        let id = el.id;
        project.elements.insert(id, el);
        frag_ids.push(id);
        new_nodes.push(DiagramNode::new(id, 90.0, 240.0, 560.0, 180.0));
    }

    // Create Sequence message relations & edges
    let mut new_edges: Vec<DiagramEdge> = Vec::new();
    for (order_idx, msg) in parsed.messages.iter().enumerate() {
        let src_id = *lifeline_ids_by_name
            .get(&msg.source.to_lowercase())
            .ok_or_else(|| NodusError::NotFound(msg.source.clone()))?;
        let dst_id = *lifeline_ids_by_name
            .get(&msg.target.to_lowercase())
            .ok_or_else(|| NodusError::NotFound(msg.target.clone()))?;

        let mut rel = Relation::new(msg.kind, src_id, dst_id);
        rel.label = Some(msg.label.clone());
        rel.order = (order_idx as i32) + 1;
        rel.fragment_id = msg.fragment_idx.and_then(|fi| frag_ids.get(fi).copied());
        rel.operand_index = msg.operand_idx;
        rel.last_actor = actor;

        let rid = rel.id;
        project.relations.insert(rid, rel);

        let mut edge = DiagramEdge::new(rid);
        edge.routing = EdgeRouting::Straight;
        edge.y_position = Some(164.0 + (order_idx as f64) * 56.0);
        new_edges.push(edge);
    }

    if let Some(diag) = project.diagrams.get_mut(&diagram_id) {
        if let Some(t) = parsed.title {
            if !t.is_empty() && diag.name.is_empty() {
                diag.name = t;
            }
        }
        diag.nodes = new_nodes;
        diag.edges = new_edges;
    }

    layout::auto_layout(project, diagram_id, true)?;
    Ok(())
}

fn parse_participant_decl(line: &str) -> Option<(LifelineRole, &str)> {
    let prefixes = [
        ("actor ", LifelineRole::Actor),
        ("service ", LifelineRole::Service),
        ("entity ", LifelineRole::Entity),
        ("boundary ", LifelineRole::Boundary),
        ("database ", LifelineRole::Database),
        ("participant ", LifelineRole::Generic),
    ];
    for (prefix, role) in prefixes {
        if let Some(rest) = line.strip_prefix(prefix) {
            return Some((role, rest.trim()));
        }
    }
    None
}

fn parse_fragment_start(line: &str) -> Option<(CombinedFragmentOp, String)> {
    let ops = [
        ("alt", CombinedFragmentOp::Alt),
        ("opt", CombinedFragmentOp::Opt),
        ("loop", CombinedFragmentOp::Loop),
        ("break", CombinedFragmentOp::Break),
        ("par", CombinedFragmentOp::Par),
    ];
    for (kw, op) in ops {
        if line == kw || line.starts_with(&format!("{kw} ")) || line.starts_with(&format!("{kw}[")) {
            let rest = line.strip_prefix(kw).unwrap_or("");
            let guard = extract_bracket_or_rest(rest);
            return Some((
                op,
                if guard.is_empty() {
                    kw.to_string()
                } else {
                    guard
                },
            ));
        }
    }
    None
}

fn extract_bracket_or_rest(s: &str) -> String {
    let t = s.trim();
    if t.starts_with('[') && t.ends_with(']') && t.len() >= 2 {
        t[1..t.len() - 1].trim().to_string()
    } else {
        t.to_string()
    }
}

fn parse_message_line(
    line: &str,
    line_no: usize,
    active_frag: Option<(usize, usize)>,
) -> Result<ParsedMessage> {
    // Check longer arrows first
    let arrows = [
        ("-->", RelationKind::ReturnMessage),
        ("->>", RelationKind::AsyncMessage),
        ("->", RelationKind::SyncMessage),
    ];
    let mut matched = None;
    for (sym, kind) in arrows {
        if let Some(pos) = line.find(sym) {
            matched = Some((pos, sym.len(), kind));
            break;
        }
    }

    let (arrow_pos, arrow_len, kind) = matched.ok_or_else(|| NodusError::DslParse {
        line: line_no,
        message: format!("unrecognized sequence DSL statement: '{line}'"),
    })?;

    let source = line[..arrow_pos].trim().to_string();
    let rhs = line[arrow_pos + arrow_len..].trim();
    let (target, label) = match rhs.split_once(':') {
        Some((t, l)) => (t.trim().to_string(), l.trim().to_string()),
        None => (rhs.to_string(), String::new()),
    };

    if source.is_empty() || target.is_empty() {
        return Err(NodusError::DslParse {
            line: line_no,
            message: format!("invalid message endpoints in '{line}'"),
        });
    }

    Ok(ParsedMessage {
        source,
        target,
        kind,
        label,
        fragment_idx: active_frag.map(|f| f.0),
        operand_idx: active_frag.map(|f| f.1),
    })
}
