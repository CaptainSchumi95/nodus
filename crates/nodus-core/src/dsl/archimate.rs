use std::collections::BTreeMap;

use uuid::Uuid;

use crate::archimate::{ArchiConcept, ArchiRelationKind, ArchiViewpoint};
use crate::command::ActorTag;
use crate::diagram::{layout::ensure_diagram_node, DiagramKind};
use crate::model::{Element, ElementKind, Project, Relation};
use crate::{NodusError, Result};

/// Generates bidirectional Live Split DSL text for an ArchiMate View.
pub fn format_archimate_dsl(project: &Project, diagram_id: Uuid) -> Result<String> {
    let diag = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
    if diag.kind != DiagramKind::ArchiMateView {
        return Err(NodusError::Validation(
            "Only ArchiMate View diagrams support ArchiMate DSL".into(),
        ));
    }

    let mut lines = Vec::new();
    lines.push(format!("archimate \"{}\"", diag.name));
    if let Some(vp) = diag.viewpoint {
        lines.push(format!("viewpoint {}", vp.slug()));
    }
    lines.push(String::new());

    let mut alias_by_id: BTreeMap<Uuid, String> = BTreeMap::new();
    for (idx, node) in diag.nodes.iter().enumerate() {
        let Some(el) = project.elements.get(&node.element_id) else {
            continue;
        };
        let ElementKind::ArchiMate { concept } = el.kind else {
            continue;
        };
        let raw_slug = crate::model::slugify(&el.name);
        let alias = if alias_by_id.values().any(|a| a == &raw_slug) {
            format!("{raw_slug}_{idx}")
        } else {
            raw_slug
        };
        alias_by_id.insert(el.id, alias.clone());
        let st = el
            .stereotype
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(|s| format!(" <<{s}>>"))
            .unwrap_or_default();
        lines.push(format!(
            "{} \"{}\" as {alias}{st}",
            concept.slug(),
            el.name.replace('"', "'")
        ));
    }

    lines.push(String::new());
    for edge in &diag.edges {
        let Some(rel) = project.relations.get(&edge.relation_id) else {
            continue;
        };
        let Some(ar) = ArchiRelationKind::from_relation_kind(rel.kind) else {
            continue;
        };
        let (Some(sa), Some(da)) = (alias_by_id.get(&rel.source_id), alias_by_id.get(&rel.target_id))
        else {
            continue;
        };
        let lbl = rel
            .label
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(|l| format!(" : \"{}\"", l.replace('"', "'")))
            .unwrap_or_default();
        lines.push(format!("{sa} -{}-> {da}{lbl}", ar.slug()));
    }

    Ok(lines.join("\n"))
}

/// Parses and applies Live Split DSL text to an ArchiMate View diagram.
pub fn apply_archimate_dsl(
    project: &mut Project,
    diagram_id: Uuid,
    source: &str,
    actor: ActorTag,
) -> Result<()> {
    let diag_kind = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?
        .kind;
    if diag_kind != DiagramKind::ArchiMateView {
        return Err(NodusError::Validation(
            "Target diagram is not an ArchiMate View".into(),
        ));
    }

    let mut alias_to_el: BTreeMap<String, Uuid> = BTreeMap::new();
    let mut parsed_edges: Vec<(Uuid, Uuid, ArchiRelationKind, Option<String>)> = Vec::new();
    let mut new_viewpoint: Option<ArchiViewpoint> = None;

    for (line_idx, raw_line) in source.lines().enumerate() {
        let line_no = line_idx + 1;
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with("//") {
            continue;
        }
        if line.starts_with("archimate ") {
            continue;
        }
        if let Some(vp_raw) = line.strip_prefix("viewpoint ") {
            new_viewpoint = ArchiViewpoint::from_slug(vp_raw.trim());
            continue;
        }

        // Relation line: <src> -<rel>-> <dst> [: "<label>"]
        if let Some(arrow_pos) = line.find("->") {
            let left = line[..arrow_pos].trim();
            let right_full = line[arrow_pos + 2..].trim();
            let Some(dash_pos) = left.rfind('-') else {
                return Err(NodusError::DslParse {
                    line: line_no,
                    message: "Expected `-<relation>->` syntax".into(),
                });
            };
            let src_alias = left[..dash_pos].trim();
            let rel_slug = left[dash_pos + 1..].trim();
            let (dst_alias, label) = if let Some(colon_pos) = right_full.find(':') {
                let da = right_full[..colon_pos].trim();
                let lbl = right_full[colon_pos + 1..].trim().trim_matches('"').to_string();
                (da, if lbl.is_empty() { None } else { Some(lbl) })
            } else {
                (right_full, None)
            };

            let Some(&src_id) = alias_to_el.get(src_alias) else {
                return Err(NodusError::DslParse {
                    line: line_no,
                    message: format!("Unknown source alias '{src_alias}'"),
                });
            };
            let Some(&dst_id) = alias_to_el.get(dst_alias) else {
                return Err(NodusError::DslParse {
                    line: line_no,
                    message: format!("Unknown target alias '{dst_alias}'"),
                });
            };
            let Some(archi_rel) = ArchiRelationKind::from_slug(rel_slug) else {
                return Err(NodusError::DslParse {
                    line: line_no,
                    message: format!("Unknown ArchiMate relation '{rel_slug}'"),
                });
            };
            parsed_edges.push((src_id, dst_id, archi_rel, label));
            continue;
        }

        // Element line: <concept_slug> "<Name>" as <alias> [<<spec>>]
        let Some(first_space) = line.find(char::is_whitespace) else {
            return Err(NodusError::DslParse {
                line: line_no,
                message: "Expected `<concept> \"<Name>\" as <alias>`".into(),
            });
        };
        let concept_slug = &line[..first_space];
        let Some(concept) = ArchiConcept::from_slug(concept_slug) else {
            return Err(NodusError::DslParse {
                line: line_no,
                message: format!("Unknown ArchiMate concept '{concept_slug}'"),
            });
        };
        let rest = line[first_space..].trim();
        let (el_name, after_name) = if let Some(stripped) = rest.strip_prefix('"') {
            let Some(end_q) = stripped.find('"') else {
                return Err(NodusError::DslParse {
                    line: line_no,
                    message: "Unterminated quoted element name".into(),
                });
            };
            (stripped[..end_q].to_string(), stripped[end_q + 1..].trim())
        } else {
            return Err(NodusError::DslParse {
                line: line_no,
                message: "Element name must be quoted".into(),
            });
        };

        let mut alias = crate::model::slugify(&el_name);
        let mut stereotype: Option<String> = None;
        let mut tail = after_name;
        if let Some(after_as) = tail.strip_prefix("as ") {
            let tokens: Vec<&str> = after_as.split_whitespace().collect();
            if let Some(a) = tokens.first() {
                alias = (*a).to_string();
            }
            tail = after_as.trim();
        }
        if let (Some(st_i), Some(en_i)) = (tail.find("<<"), tail.rfind(">>")) {
            if en_i > st_i + 2 {
                stereotype = Some(tail[st_i + 2..en_i].trim().to_string());
            }
        }

        let pkg_id = project
            .find_package_by_name(concept.layer().folder_slug())
            .map(|p| p.id)
            .or_else(|| project.default_package_id())
            .unwrap_or_else(Uuid::new_v4);

        let existing_id = project
            .elements
            .values()
            .find(|e| {
                e.name.eq_ignore_ascii_case(&el_name)
                    && matches!(e.kind, ElementKind::ArchiMate { concept: c } if c == concept)
            })
            .map(|e| e.id);

        let el_id = if let Some(eid) = existing_id {
            if let Some(el) = project.elements.get_mut(&eid) {
                el.stereotype = stereotype.or(el.stereotype.clone());
                el.last_actor = actor;
            }
            eid
        } else {
            let mut el = Element::new(pkg_id, &el_name, ElementKind::ArchiMate { concept });
            el.stereotype = stereotype;
            el.last_actor = actor;
            let eid = el.id;
            project.elements.insert(eid, el);
            eid
        };

        ensure_diagram_node(project, diagram_id, el_id, 100.0, 100.0)?;
        alias_to_el.insert(alias, el_id);
    }

    if let Some(vp) = new_viewpoint {
        if let Some(diag) = project.diagrams.get_mut(&diagram_id) {
            diag.viewpoint = Some(vp);
        }
    }

    for (src_id, dst_id, archi_rel, label) in parsed_edges {
        let rk = archi_rel.to_relation_kind();
        let existing_rel = project
            .relations
            .values()
            .find(|r| r.source_id == src_id && r.target_id == dst_id && r.kind == rk)
            .map(|r| r.id);
        let rel_id = if let Some(rid) = existing_rel {
            rid
        } else {
            let mut r = Relation::new(rk, src_id, dst_id);
            r.label = label;
            r.last_actor = actor;
            crate::model::validation::validate_relation(project, &r)?;
            let rid = r.id;
            project.relations.insert(rid, r);
            rid
        };
        if let Some(diag) = project.diagrams.get_mut(&diagram_id) {
            if diag.edge_for_relation(rel_id).is_none() {
                diag.edges.push(crate::diagram::DiagramEdge::new(rel_id));
            }
        }
    }

    crate::diagram::layout::auto_layout(project, diagram_id, true)?;
    Ok(())
}
