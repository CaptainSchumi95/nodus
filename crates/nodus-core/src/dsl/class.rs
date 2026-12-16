use std::collections::{BTreeMap, BTreeSet};

use chrono::Utc;
use uuid::Uuid;

use crate::command::ActorTag;
use crate::diagram::{estimate_node_size, layout, DiagramEdge, DiagramKind, DiagramNode};
use crate::dsl::signature::{format_attribute, format_operation, parse_attribute, parse_operation};
use crate::model::{Attribute, Element, ElementKind, Operation, Project, Relation, RelationKind};
use crate::{NodusError, Result};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ParsedClassifierKind {
    Class,
    AbstractClass,
    Interface,
    Enum,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedClassifier {
    pub kind: ParsedClassifierKind,
    pub name: String,
    pub stereotype: Option<String>,
    pub attributes: Vec<Attribute>,
    pub operations: Vec<Operation>,
    pub literals: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedClassRelation {
    pub source: String,
    pub target: String,
    pub kind: RelationKind,
    pub source_multiplicity: Option<String>,
    pub target_multiplicity: Option<String>,
    pub label: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedClassDiagram {
    pub classifiers: Vec<ParsedClassifier>,
    pub relations: Vec<ParsedClassRelation>,
}

/// Formats a Class diagram into bidirectional Live Split DSL.
pub fn format_class_dsl(project: &Project, diagram_id: Uuid) -> Result<String> {
    let diagram = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
    if diagram.kind != DiagramKind::Class {
        return Err(NodusError::Validation("not a class diagram".into()));
    }

    let mut lines = Vec::new();
    lines.push(format!("// {}", diagram.name));
    lines.push(String::new());

    let mut classifiers: Vec<&Element> = diagram
        .nodes
        .iter()
        .filter_map(|n| project.elements.get(&n.element_id))
        .filter(|e| e.kind.is_classifier())
        .collect();
    classifiers.sort_by(|a, b| a.name.cmp(&b.name));

    for el in &classifiers {
        let header = match &el.kind {
            ElementKind::Class { .. } => format!("class {}", el.name),
            ElementKind::AbstractClass { .. } => format!("abstract class {}", el.name),
            ElementKind::Interface { .. } => format!("interface {}", el.name),
            ElementKind::Enum { .. } => format!("enum {}", el.name),
            _ => continue,
        };
        let stereo = el
            .stereotype
            .as_deref()
            .map(|s| format!(" <<{s}>>"))
            .unwrap_or_default();
        lines.push(format!("{header}{stereo} {{"));
        match &el.kind {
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
                for a in attributes {
                    lines.push(format!("  {}", format_attribute(a)));
                }
                for o in operations {
                    lines.push(format!("  {}", format_operation(o)));
                }
            }
            ElementKind::Enum { literals } => {
                for lit in literals {
                    lines.push(format!("  {lit}"));
                }
            }
            _ => {}
        }
        lines.push("}".to_string());
        lines.push(String::new());
    }

    let mut rels: Vec<&Relation> = diagram
        .edges
        .iter()
        .filter_map(|e| project.relations.get(&e.relation_id))
        .collect();
    rels.sort_by(|a, b| {
        let sa = project.elements.get(&a.source_id).map(|e| e.name.as_str()).unwrap_or("");
        let sb = project.elements.get(&b.source_id).map(|e| e.name.as_str()).unwrap_or("");
        sa.cmp(sb).then_with(|| a.id.cmp(&b.id))
    });

    for rel in rels {
        let Some(src) = project.elements.get(&rel.source_id) else {
            continue;
        };
        let Some(dst) = project.elements.get(&rel.target_id) else {
            continue;
        };
        let sym = match rel.kind {
            RelationKind::Generalization => "--|>",
            RelationKind::Realization => "..|>",
            RelationKind::Composition => "*--",
            RelationKind::Aggregation => "o--",
            RelationKind::DirectedAssociation => "-->",
            RelationKind::Association => "--",
            RelationKind::Dependency => "..>",
            RelationKind::NoteLink => "..",
            _ => "-->",
        };
        let sm = rel
            .source_multiplicity
            .as_deref()
            .map(|m| format!(" \"{m}\""))
            .unwrap_or_default();
        let tm = rel
            .target_multiplicity
            .as_deref()
            .map(|m| format!(" \"{m}\""))
            .unwrap_or_default();
        let lbl = rel
            .label
            .as_deref()
            .map(|l| format!(" : {l}"))
            .unwrap_or_default();
        lines.push(format!("{}{} {}{} {}{}", src.name, sm, sym, tm, dst.name, lbl));
    }

    Ok(lines.join("\n"))
}

/// Parses Class Diagram DSL text.
pub fn parse_class_dsl(source: &str) -> Result<ParsedClassDiagram> {
    let mut classifiers = Vec::new();
    let mut relations = Vec::new();
    let mut current: Option<ParsedClassifier> = None;

    for (idx, raw_line) in source.lines().enumerate() {
        let line_no = idx + 1;
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with("//") || line.starts_with('#') {
            continue;
        }

        if let Some(ref mut clf) = current {
            if line == "}" {
                classifiers.push(current.take().unwrap());
                continue;
            }
            if clf.kind == ParsedClassifierKind::Enum {
                clf.literals.push(line.trim_end_matches(',').to_string());
            } else if line.contains('(') {
                let op = parse_operation(line).map_err(|e| NodusError::DslParse {
                    line: line_no,
                    message: e.to_string(),
                })?;
                clf.operations.push(op);
            } else {
                let attr = parse_attribute(line).map_err(|e| NodusError::DslParse {
                    line: line_no,
                    message: e.to_string(),
                })?;
                clf.attributes.push(attr);
            }
            continue;
        }

        if let Some((kind, header_rest)) = parse_classifier_header(line) {
            let open_brace = line.ends_with('{');
            let clean = header_rest.trim_end_matches('{').trim();
            let (name, stereotype) = extract_name_and_stereotype(clean);
            if name.is_empty() {
                return Err(NodusError::DslParse {
                    line: line_no,
                    message: "missing classifier name".into(),
                });
            }
            let clf = ParsedClassifier {
                kind,
                name,
                stereotype,
                attributes: Vec::new(),
                operations: Vec::new(),
                literals: Vec::new(),
            };
            if open_brace {
                current = Some(clf);
            } else {
                classifiers.push(clf);
            }
            continue;
        }

        if let Some(rel) = parse_class_relation(line, line_no)? {
            relations.push(rel);
            continue;
        }

        return Err(NodusError::DslParse {
            line: line_no,
            message: format!("unrecognized class DSL syntax: '{line}'"),
        });
    }

    if current.is_some() {
        return Err(NodusError::DslParse {
            line: source.lines().count().max(1),
            message: "unclosed '{' block in class DSL".into(),
        });
    }

    Ok(ParsedClassDiagram {
        classifiers,
        relations,
    })
}

/// Applies Class DSL back into the target Class diagram while preserving existing element UUIDs and pinned coordinates.
pub fn apply_class_dsl(
    project: &mut Project,
    diagram_id: Uuid,
    source: &str,
    actor: ActorTag,
) -> Result<()> {
    let parsed = parse_class_dsl(source)?;
    let diag_snapshot = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?
        .clone();
    if diag_snapshot.kind != DiagramKind::Class {
        return Err(NodusError::Validation("not a class diagram".into()));
    }

    let pkg_id = diag_snapshot
        .nodes
        .iter()
        .find_map(|n| project.elements.get(&n.element_id).map(|e| e.package_id))
        .or_else(|| project.default_package_id())
        .unwrap_or_else(|| project.ensure_package("domain"));

    let mut node_by_name: BTreeMap<String, DiagramNode> = BTreeMap::new();
    for n in &diag_snapshot.nodes {
        if let Some(el) = project.elements.get(&n.element_id) {
            node_by_name.insert(el.name.to_lowercase(), n.clone());
        }
    }

    let mut resolved_ids: BTreeMap<String, Uuid> = BTreeMap::new();
    let mut next_nodes: Vec<DiagramNode> = Vec::new();
    let mut keep_element_ids: BTreeSet<Uuid> = BTreeSet::new();

    for (idx, clf) in parsed.classifiers.iter().enumerate() {
        let key = clf.name.to_lowercase();
        let new_kind = match clf.kind {
            ParsedClassifierKind::Class => ElementKind::Class {
                is_active: false,
                attributes: clf.attributes.clone(),
                operations: clf.operations.clone(),
            },
            ParsedClassifierKind::AbstractClass => ElementKind::AbstractClass {
                attributes: clf.attributes.clone(),
                operations: clf.operations.clone(),
            },
            ParsedClassifierKind::Interface => ElementKind::Interface {
                attributes: clf.attributes.clone(),
                operations: clf.operations.clone(),
            },
            ParsedClassifierKind::Enum => ElementKind::Enum {
                literals: clf.literals.clone(),
            },
        };

        let existing_el_id = node_by_name
            .get(&key)
            .map(|n| n.element_id)
            .or_else(|| project.find_element_by_name(&clf.name).map(|e| e.id));

        let el_id = if let Some(eid) = existing_el_id {
            if let Some(el) = project.elements.get_mut(&eid) {
                el.name = clf.name.clone();
                el.stereotype = clf.stereotype.clone();
                el.kind = new_kind;
                el.last_actor = actor;
                el.updated_at = Utc::now();
            }
            eid
        } else {
            let mut el = Element::new(pkg_id, clf.name.clone(), new_kind);
            el.stereotype = clf.stereotype.clone();
            el.last_actor = actor;
            let id = el.id;
            project.elements.insert(id, el);
            id
        };

        let (w, h) = project
            .elements
            .get(&el_id)
            .map(estimate_node_size)
            .unwrap_or((220.0, 120.0));

        let mut node = if let Some(mut existing_node) = node_by_name.remove(&key) {
            existing_node.width = w;
            existing_node.height = h;
            existing_node
        } else {
            let col = idx % 3;
            let row = idx / 3;
            DiagramNode::new(
                el_id,
                90.0 + (col as f64) * 310.0,
                90.0 + (row as f64) * 230.0,
                w,
                h,
            )
        };
        node.element_id = el_id;
        resolved_ids.insert(key, el_id);
        keep_element_ids.insert(el_id);
        next_nodes.push(node);
    }

    // Preserve non-classifier nodes (like Notes) that were already in the diagram
    for n in &diag_snapshot.nodes {
        if let Some(el) = project.elements.get(&n.element_id) {
            if !el.kind.is_classifier() && keep_element_ids.insert(el.id) {
                next_nodes.push(n.clone());
                resolved_ids.insert(el.name.to_lowercase(), el.id);
            }
        }
    }

    // Remove stale diagram edges (and relations not used by other diagrams)
    for edge in &diag_snapshot.edges {
        let used_elsewhere = project.diagrams.iter().any(|(&did, d)| {
            did != diagram_id && d.edges.iter().any(|e| e.relation_id == edge.relation_id)
        });
        if !used_elsewhere {
            project.relations.remove(&edge.relation_id);
        }
    }

    let mut next_edges: Vec<DiagramEdge> = Vec::new();
    for prel in &parsed.relations {
        let src_id = ensure_named_class(project, pkg_id, &prel.source, &mut resolved_ids, &mut next_nodes, actor);
        let dst_id = ensure_named_class(project, pkg_id, &prel.target, &mut resolved_ids, &mut next_nodes, actor);

        let mut rel = Relation::new(prel.kind, src_id, dst_id);
        rel.source_multiplicity = prel.source_multiplicity.clone();
        rel.target_multiplicity = prel.target_multiplicity.clone();
        rel.label = prel.label.clone();
        rel.last_actor = actor;
        let rid = rel.id;
        project.relations.insert(rid, rel);
        next_edges.push(DiagramEdge::new(rid));
    }

    if let Some(diag) = project.diagrams.get_mut(&diagram_id) {
        diag.nodes = next_nodes;
        diag.edges = next_edges;
    }

    layout::auto_layout(project, diagram_id, true)?;
    Ok(())
}

fn ensure_named_class(
    project: &mut Project,
    pkg_id: Uuid,
    name: &str,
    resolved_ids: &mut BTreeMap<String, Uuid>,
    next_nodes: &mut Vec<DiagramNode>,
    actor: ActorTag,
) -> Uuid {
    let key = name.to_lowercase();
    if let Some(&id) = resolved_ids.get(&key) {
        return id;
    }
    if let Some(el) = project.find_element_by_name(name) {
        let id = el.id;
        let (w, h) = estimate_node_size(el);
        resolved_ids.insert(key, id);
        next_nodes.push(DiagramNode::new(id, 120.0, 120.0, w, h));
        return id;
    }
    let mut el = Element::new(
        pkg_id,
        name.to_string(),
        ElementKind::Class {
            is_active: false,
            attributes: Vec::new(),
            operations: Vec::new(),
        },
    );
    el.last_actor = actor;
    let id = el.id;
    let (w, h) = estimate_node_size(&el);
    project.elements.insert(id, el);
    resolved_ids.insert(key, id);
    next_nodes.push(DiagramNode::new(id, 120.0, 120.0, w, h));
    id
}

fn parse_classifier_header(line: &str) -> Option<(ParsedClassifierKind, &str)> {
    let prefixes = [
        ("abstract class ", ParsedClassifierKind::AbstractClass),
        ("class ", ParsedClassifierKind::Class),
        ("interface ", ParsedClassifierKind::Interface),
        ("enum ", ParsedClassifierKind::Enum),
    ];
    for (p, kind) in prefixes {
        if let Some(rest) = line.strip_prefix(p) {
            return Some((kind, rest));
        }
    }
    None
}

fn extract_name_and_stereotype(s: &str) -> (String, Option<String>) {
    if let (Some(start), Some(end)) = (s.find("<<"), s.find(">>")) {
        if end > start + 2 {
            let stereo = s[start + 2..end].trim().to_string();
            let before = s[..start].trim();
            let after = s[end + 2..].trim();
            let name = if !before.is_empty() { before } else { after };
            return (name.to_string(), Some(stereo));
        }
    }
    (s.trim().to_string(), None)
}

fn parse_class_relation(line: &str, line_no: usize) -> Result<Option<ParsedClassRelation>> {
    let operators = [
        ("--|>", RelationKind::Generalization),
        ("..|>", RelationKind::Realization),
        ("*--", RelationKind::Composition),
        ("o--", RelationKind::Aggregation),
        ("-->", RelationKind::DirectedAssociation),
        ("..>", RelationKind::Dependency),
        ("--", RelationKind::Association),
    ];

    let mut found = None;
    for (sym, kind) in operators {
        if let Some(pos) = line.find(sym) {
            found = Some((pos, sym.len(), kind));
            break;
        }
    }
    let Some((pos, len, kind)) = found else {
        return Ok(None);
    };

    let lhs = line[..pos].trim();
    let rhs_full = line[pos + len..].trim();
    let (rhs, label) = match rhs_full.split_once(':') {
        Some((r, l)) => (r.trim(), Some(l.trim().to_string())),
        None => (rhs_full, None),
    };

    let (source, source_multiplicity) = split_endpoint_and_mult(lhs, true).ok_or_else(|| {
        NodusError::DslParse {
            line: line_no,
            message: format!("invalid left endpoint in '{line}'"),
        }
    })?;
    let (target, target_multiplicity) = split_endpoint_and_mult(rhs, false).ok_or_else(|| {
        NodusError::DslParse {
            line: line_no,
            message: format!("invalid right endpoint in '{line}'"),
        }
    })?;

    Ok(Some(ParsedClassRelation {
        source,
        target,
        kind,
        source_multiplicity,
        target_multiplicity,
        label,
    }))
}

fn split_endpoint_and_mult(raw: &str, mult_at_end: bool) -> Option<(String, Option<String>)> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(q1) = trimmed.find('"') {
        if let Some(rel_q2) = trimmed[q1 + 1..].find('"') {
            let q2 = q1 + 1 + rel_q2;
            let mult = trimmed[q1 + 1..q2].trim().to_string();
            let name = if mult_at_end {
                trimmed[..q1].trim()
            } else {
                trimmed[q2 + 1..].trim()
            };
            if name.is_empty() {
                return None;
            }
            return Some((name.to_string(), Some(mult)));
        }
    }
    Some((trimmed.to_string(), None))
}
