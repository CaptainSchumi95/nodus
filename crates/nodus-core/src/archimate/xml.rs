use std::collections::{BTreeMap, HashMap};
use std::fmt::Write as _;

use uuid::Uuid;

use crate::diagram::{CameraState, Diagram, DiagramEdge, DiagramKind, DiagramNode, Point};
use crate::model::{slugify, Element, ElementKind, Project, Relation};
use crate::{NodusError, Result};

use super::{
    ArchiAccessType, ArchiConcept, ArchiLayer, ArchiRelationKind, ArchiViewpoint, ProjectMode,
};

#[derive(Debug, Clone)]
struct XmlNode {
    name: String,
    attrs: BTreeMap<String, String>,
    children: Vec<XmlNode>,
    text: String,
}

impl XmlNode {
    fn attr(&self, key: &str) -> Option<&str> {
        self.attrs.get(key).map(|s| s.as_str()).or_else(|| {
            // Also try suffix match without namespace prefix when needed
            let suffix = key.rsplit(':').next().unwrap_or(key);
            self.attrs
                .iter()
                .find(|(k, _)| *k == suffix)
                .map(|(_, v)| v.as_str())
        })
    }

    fn local_name(&self) -> &str {
        self.name.rsplit(':').next().unwrap_or(&self.name)
    }

    fn child_text(&self, local: &str) -> Option<String> {
        self.children
            .iter()
            .find(|c| c.local_name() == local)
            .map(|c| c.text.trim().to_string())
            .filter(|s| !s.is_empty())
    }
}

fn xml_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            c => out.push(c),
        }
    }
    out
}

fn xml_unescape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'&' {
            if let Some(semi) = input[i..].find(';') {
                let entity = &input[i + 1..i + semi];
                let replaced = match entity {
                    "amp" => Some('&'),
                    "lt" => Some('<'),
                    "gt" => Some('>'),
                    "quot" => Some('"'),
                    "apos" => Some('\''),
                    _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                        u32::from_str_radix(&entity[2..], 16)
                            .ok()
                            .and_then(char::from_u32)
                    }
                    _ if entity.starts_with('#') => {
                        entity[1..].parse::<u32>().ok().and_then(char::from_u32)
                    }
                    _ => None,
                };
                if let Some(ch) = replaced {
                    out.push(ch);
                    i += semi + 1;
                    continue;
                }
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn parse_xml(raw: &str) -> Result<XmlNode> {
    let s = raw.trim_start_matches('\u{feff}');
    let mut idx = 0usize;
    let bytes = s.as_bytes();
    let mut stack: Vec<XmlNode> = Vec::new();
    let mut root: Option<XmlNode> = None;

    while idx < bytes.len() {
        if bytes[idx] == b'<' {
            if s[idx..].starts_with("<!--") {
                if let Some(end) = s[idx + 4..].find("-->") {
                    idx += 4 + end + 3;
                    continue;
                } else {
                    return Err(NodusError::Validation("unterminated XML comment".into()));
                }
            }
            if s[idx..].starts_with("<?") {
                if let Some(end) = s[idx + 2..].find("?>") {
                    idx += 2 + end + 2;
                    continue;
                } else {
                    return Err(NodusError::Validation("unterminated XML PI".into()));
                }
            }
            if s[idx..].starts_with("<![CDATA[") {
                if let Some(end) = s[idx + 9..].find("]]>") {
                    if let Some(top) = stack.last_mut() {
                        top.text.push_str(&s[idx + 9..idx + 9 + end]);
                    }
                    idx += 9 + end + 3;
                    continue;
                } else {
                    return Err(NodusError::Validation("unterminated CDATA".into()));
                }
            }
            if s[idx..].starts_with("<!") {
                if let Some(end) = s[idx + 2..].find('>') {
                    idx += 2 + end + 1;
                    continue;
                }
            }
            if s[idx..].starts_with("</") {
                let Some(end_rel) = s[idx + 2..].find('>') else {
                    return Err(NodusError::Validation("unterminated closing XML tag".into()));
                };
                let close_name = s[idx + 2..idx + 2 + end_rel].trim().to_string();
                idx += 2 + end_rel + 1;
                if let Some(finished) = stack.pop() {
                    if finished.name != close_name
                        && finished.local_name()
                            != close_name.rsplit(':').next().unwrap_or(&close_name)
                    {
                        return Err(NodusError::Validation(format!(
                            "mismatched closing tag </{close_name}> for <{}>",
                            finished.name
                        )));
                    }
                    if let Some(parent) = stack.last_mut() {
                        parent.children.push(finished);
                    } else {
                        root = Some(finished);
                    }
                }
                continue;
            }

            // Opening or self-closing tag
            let tag_start = idx + 1;
            let mut pos = tag_start;
            let mut in_quote: Option<u8> = None;
            while pos < bytes.len() {
                let b = bytes[pos];
                if let Some(q) = in_quote {
                    if b == q {
                        in_quote = None;
                    }
                } else if b == b'"' || b == b'\'' {
                    in_quote = Some(b);
                } else if b == b'>' {
                    break;
                }
                pos += 1;
            }
            if pos >= bytes.len() {
                return Err(NodusError::Validation("unterminated opening XML tag".into()));
            }
            let raw_inside = s[tag_start..pos].trim_end();
            let self_closing = raw_inside.ends_with('/');
            let inside = if self_closing {
                raw_inside[..raw_inside.len() - 1].trim_end()
            } else {
                raw_inside
            };
            let (tag_name, attrs) = parse_tag_header(inside)?;
            let node = XmlNode {
                name: tag_name,
                attrs,
                children: Vec::new(),
                text: String::new(),
            };
            idx = pos + 1;
            if self_closing {
                if let Some(parent) = stack.last_mut() {
                    parent.children.push(node);
                } else {
                    root = Some(node);
                }
            } else {
                stack.push(node);
            }
        } else {
            let next_lt = s[idx..].find('<').map(|o| idx + o).unwrap_or(s.len());
            if let Some(top) = stack.last_mut() {
                let txt = &s[idx..next_lt];
                if !txt.trim().is_empty() || !top.text.is_empty() {
                    top.text.push_str(&xml_unescape(txt));
                }
            }
            idx = next_lt;
        }
    }

    root.ok_or_else(|| NodusError::Validation("empty or invalid XML document".into()))
}

fn parse_tag_header(inside: &str) -> Result<(String, BTreeMap<String, String>)> {
    let mut chars = inside.char_indices().peekable();
    while let Some(&(_, c)) = chars.peek() {
        if c.is_whitespace() {
            chars.next();
        } else {
            break;
        }
    }
    let name_start = chars.peek().map(|&(i, _)| i).unwrap_or(0);
    let mut name_end = inside.len();
    for &(i, c) in &inside[name_start..].char_indices().collect::<Vec<_>>() {
        if c.is_whitespace() {
            name_end = name_start + i;
            break;
        }
    }
    let tag_name = inside[name_start..name_end].to_string();
    let mut attrs = BTreeMap::new();
    let rest = &inside[name_end..];
    let bytes = rest.as_bytes();
    let mut p = 0;
    while p < bytes.len() {
        while p < bytes.len() && bytes[p].is_ascii_whitespace() {
            p += 1;
        }
        if p >= bytes.len() {
            break;
        }
        let k_start = p;
        while p < bytes.len() && bytes[p] != b'=' && !bytes[p].is_ascii_whitespace() {
            p += 1;
        }
        let key = rest[k_start..p].trim().to_string();
        while p < bytes.len() && bytes[p].is_ascii_whitespace() {
            p += 1;
        }
        if p < bytes.len() && bytes[p] == b'=' {
            p += 1;
            while p < bytes.len() && bytes[p].is_ascii_whitespace() {
                p += 1;
            }
            if p < bytes.len() && (bytes[p] == b'"' || bytes[p] == b'\'') {
                let q = bytes[p];
                p += 1;
                let v_start = p;
                while p < bytes.len() && bytes[p] != q {
                    p += 1;
                }
                let val = xml_unescape(&rest[v_start..p]);
                if p < bytes.len() {
                    p += 1;
                }
                if !key.is_empty() {
                    attrs.insert(key, val);
                }
            }
        }
    }
    Ok((tag_name, attrs))
}

fn stable_uuid(raw: &str) -> Uuid {
    let trimmed = raw.trim().strip_prefix("id-").unwrap_or(raw.trim());
    Uuid::parse_str(trimmed)
        .unwrap_or_else(|_| Uuid::new_v5(&Uuid::NAMESPACE_OID, raw.as_bytes()))
}

fn layer_package_id(project: &Project, layer: ArchiLayer) -> Uuid {
    project
        .find_package_by_name(layer.folder_slug())
        .map(|p| p.id)
        .or_else(|| project.default_package_id())
        .unwrap_or_else(Uuid::new_v4)
}

/// Imports either an Archi `.archimate` native model file or an Open Group ArchiMate Exchange `.xml` file.
pub fn import_archimate_xml(xml: &str) -> Result<Project> {
    let root = parse_xml(xml)?;
    let local = root.local_name();
    let is_native = root.name.contains("archimate:model")
        || root.attrs.values().any(|v| v.contains("archimatetool.com"))
        || root.children.iter().any(|c| c.local_name() == "folder");

    if is_native {
        import_archi_native(&root)
    } else if local == "model" {
        import_exchange_xml(&root)
    } else {
        Err(NodusError::Validation(format!(
            "unrecognized ArchiMate XML root element <{}>",
            root.name
        )))
    }
}

fn import_archi_native(root: &XmlNode) -> Result<Project> {
    let name = root
        .attr("name")
        .filter(|s| !s.is_empty())
        .unwrap_or("Imported Archi Model");
    let mut project = Project::new_archimate(name);
    if let Some(id_raw) = root.attr("id") {
        project.id = stable_uuid(id_raw);
    }
    if let Some(purpose) = root.child_text("purpose") {
        project.description = purpose;
    }

    let mut id_map: HashMap<String, Uuid> = HashMap::new();
    let mut pending_diagrams: Vec<&XmlNode> = Vec::new();
    let mut pending_rels: Vec<&XmlNode> = Vec::new();

    fn walk_folder<'a>(
        node: &'a XmlNode,
        project: &mut Project,
        id_map: &mut HashMap<String, Uuid>,
        pending_rels: &mut Vec<&'a XmlNode>,
        pending_diagrams: &mut Vec<&'a XmlNode>,
    ) {
        for child in &node.children {
            match child.local_name() {
                "folder" => walk_folder(child, project, id_map, pending_rels, pending_diagrams),
                "element" => {
                    let xsi = child.attr("xsi:type").or_else(|| child.attr("type")).unwrap_or("");
                    if xsi.contains("DiagramModel") || xsi.contains("SketchModel") {
                        pending_diagrams.push(child);
                    } else if xsi.ends_with("Relationship") {
                        pending_rels.push(child);
                    } else if let Some(concept) = ArchiConcept::from_archi_xsi_type(xsi) {
                        let raw_id = child.attr("id").unwrap_or("");
                        let eid = if raw_id.is_empty() {
                            Uuid::new_v4()
                        } else {
                            *id_map.entry(raw_id.to_string()).or_insert_with(|| stable_uuid(raw_id))
                        };
                        let el_name = child
                            .attr("name")
                            .filter(|s| !s.is_empty())
                            .unwrap_or_else(|| concept.label())
                            .to_string();
                        let pkg_id = layer_package_id(project, concept.layer());
                        let mut el = Element::new(pkg_id, el_name, ElementKind::ArchiMate { concept });
                        el.id = eid;
                        if let Some(doc) = child.child_text("documentation") {
                            el.documentation = doc;
                        }
                        for prop in child.children.iter().filter(|c| c.local_name() == "property") {
                            if let (Some(k), Some(v)) = (prop.attr("key"), prop.attr("value")) {
                                if k.eq_ignore_ascii_case("stereotype") && el.stereotype.is_none() {
                                    el.stereotype = Some(v.to_string());
                                } else {
                                    el.tags.insert(k.to_string(), v.to_string());
                                }
                            }
                        }
                        project.elements.insert(el.id, el);
                    }
                }
                _ => {}
            }
        }
    }

    for folder in root.children.iter().filter(|c| c.local_name() == "folder") {
        walk_folder(
            folder,
            &mut project,
            &mut id_map,
            &mut pending_rels,
            &mut pending_diagrams,
        );
    }

    // Parse relationships
    for rel_node in pending_rels {
        let xsi = rel_node.attr("xsi:type").or_else(|| rel_node.attr("type")).unwrap_or("");
        let Some(archi_rel) = ArchiRelationKind::from_archi_xsi_type(xsi) else {
            continue;
        };
        let Some(src_raw) = rel_node.attr("source") else { continue };
        let Some(dst_raw) = rel_node.attr("target") else { continue };
        let Some(&src_id) = id_map.get(src_raw) else { continue };
        let Some(&dst_id) = id_map.get(dst_raw) else { continue };
        if !project.elements.contains_key(&src_id) || !project.elements.contains_key(&dst_id) {
            continue;
        }
        let rid = rel_node
            .attr("id")
            .map(|r| *id_map.entry(r.to_string()).or_insert_with(|| stable_uuid(r)))
            .unwrap_or_else(Uuid::new_v4);
        let mut rel = Relation::new(archi_rel.to_relation_kind(), src_id, dst_id);
        rel.id = rid;
        rel.label = rel_node
            .attr("name")
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        if archi_rel == ArchiRelationKind::Access {
            if let Some(at) = rel_node.attr("accessType") {
                rel.access_type = Some(match at {
                    "1" => ArchiAccessType::Write,
                    "2" => ArchiAccessType::ReadWrite,
                    "3" => ArchiAccessType::Read,
                    other => ArchiAccessType::from_str_loose(other),
                });
            }
        }
        if let Some(strg) = rel_node.attr("strength") {
            rel.influence_strength = Some(strg.to_string());
        }
        if rel_node.attr("directed") == Some("true") {
            rel.is_directed = true;
        }
        project.relations.insert(rel.id, rel);
    }

    // Parse diagrams
    for diag_node in pending_diagrams {
        let xsi = diag_node.attr("xsi:type").or_else(|| diag_node.attr("type")).unwrap_or("");
        let is_sketch = xsi.contains("SketchModel");
        let kind = if is_sketch {
            DiagramKind::ArchiMateSketch
        } else {
            DiagramKind::ArchiMateView
        };
        let d_name = diag_node
            .attr("name")
            .filter(|s| !s.is_empty())
            .unwrap_or("Imported View")
            .to_string();
        let did = diag_node
            .attr("id")
            .map(stable_uuid)
            .unwrap_or_else(Uuid::new_v4);
        let mut diag = Diagram::new(d_name.clone(), kind, slugify(&d_name));
        diag.id = did;
        if let Some(vp) = diag_node.attr("viewpoint") {
            diag.viewpoint = ArchiViewpoint::from_slug(vp);
        }

        let mut diag_obj_to_node: HashMap<String, (Uuid, f64, f64, f64, f64)> = HashMap::new();
        let mut raw_conns: Vec<(&XmlNode, String)> = Vec::new();

        #[allow(clippy::too_many_arguments)]
        fn collect_children<'a>(
            parent_xml: &'a XmlNode,
            parent_abs_x: f64,
            parent_abs_y: f64,
            parent_node_id: Option<Uuid>,
            project: &mut Project,
            diag: &mut Diagram,
            id_map: &HashMap<String, Uuid>,
            diag_obj_to_node: &mut HashMap<String, (Uuid, f64, f64, f64, f64)>,
            raw_conns: &mut Vec<(&'a XmlNode, String)>,
        ) {
            for ch in parent_xml.children.iter().filter(|c| c.local_name() == "child") {
                let bounds = ch.children.iter().find(|b| b.local_name() == "bounds");
                let rx = bounds
                    .and_then(|b| b.attr("x"))
                    .and_then(|v| v.parse::<f64>().ok())
                    .unwrap_or(40.0);
                let ry = bounds
                    .and_then(|b| b.attr("y"))
                    .and_then(|v| v.parse::<f64>().ok())
                    .unwrap_or(40.0);
                let rw = bounds
                    .and_then(|b| b.attr("width"))
                    .and_then(|v| v.parse::<f64>().ok())
                    .filter(|&v| v > 1.0);
                let rh = bounds
                    .and_then(|b| b.attr("height"))
                    .and_then(|v| v.parse::<f64>().ok())
                    .filter(|&v| v > 1.0);

                let abs_x = parent_abs_x + rx;
                let abs_y = parent_abs_y + ry;
                let ch_xsi = ch.attr("xsi:type").or_else(|| ch.attr("type")).unwrap_or("");
                let obj_id = ch.attr("id").unwrap_or("").to_string();

                let el_id_opt = if let Some(ref_raw) = ch.attr("archimateElement") {
                    id_map.get(ref_raw).copied()
                } else if ch_xsi.contains("Note") || ch_xsi.contains("SketchModelSticky") {
                    let body = ch
                        .child_text("content")
                        .or_else(|| ch.attr("content").map(|s| s.to_string()))
                        .unwrap_or_else(|| ch.attr("name").unwrap_or("Note").to_string());
                    let pkg = layer_package_id(project, ArchiLayer::Other);
                    let kind = if ch_xsi.contains("Sketch") {
                        ElementKind::SketchSticky { color: None }
                    } else {
                        ElementKind::Note { body: body.clone() }
                    };
                    let mut note_el = Element::new(pkg, ch.attr("name").unwrap_or("Note"), kind);
                    if !body.is_empty() {
                        note_el.documentation = body;
                    }
                    let nid = note_el.id;
                    project.elements.insert(nid, note_el);
                    Some(nid)
                } else if ch_xsi.contains("Group") {
                    let pkg = layer_package_id(project, ArchiLayer::Other);
                    let g_name = ch.attr("name").unwrap_or("Group");
                    let grp = Element::new(
                        pkg,
                        g_name,
                        ElementKind::ArchiMate {
                            concept: ArchiConcept::Grouping,
                        },
                    );
                    let gid = grp.id;
                    project.elements.insert(gid, grp);
                    Some(gid)
                } else {
                    None
                };

                let mut this_node_id = parent_node_id;
                let mut final_w = rw.unwrap_or(164.0);
                let mut final_h = rh.unwrap_or(62.0);
                if let Some(el_id) = el_id_opt {
                    if let Some(el) = project.elements.get(&el_id) {
                        let (dw, dh) = crate::diagram::estimate_node_size(el);
                        final_w = rw.unwrap_or(dw);
                        final_h = rh.unwrap_or(dh);
                    }
                    let mut dn = DiagramNode::new(el_id, abs_x, abs_y, final_w, final_h);
                    if !obj_id.is_empty() {
                        dn.id = stable_uuid(&format!("{}:{}", diag.id, obj_id));
                        diag_obj_to_node.insert(obj_id.clone(), (dn.id, abs_x, abs_y, final_w, final_h));
                    }
                    dn.parent_node_id = parent_node_id;
                    dn.pinned = true;
                    this_node_id = Some(dn.id);
                    diag.nodes.push(dn);
                }

                for sc in ch.children.iter().filter(|c| c.local_name() == "sourceConnection") {
                    raw_conns.push((sc, obj_id.clone()));
                }

                collect_children(
                    ch,
                    abs_x,
                    abs_y,
                    this_node_id,
                    project,
                    diag,
                    id_map,
                    diag_obj_to_node,
                    raw_conns,
                );
            }
        }

        collect_children(
            diag_node,
            0.0,
            0.0,
            None,
            &mut project,
            &mut diag,
            &id_map,
            &mut diag_obj_to_node,
            &mut raw_conns,
        );

        for (conn, fallback_src_obj) in raw_conns {
            let Some(rel_raw) = conn.attr("archimateRelationship") else {
                continue;
            };
            let Some(&rel_id) = id_map.get(rel_raw) else {
                continue;
            };
            if !project.relations.contains_key(&rel_id) {
                continue;
            }
            let mut edge = DiagramEdge::new(rel_id);
            let src_obj = conn.attr("source").unwrap_or(&fallback_src_obj);
            let dst_obj = conn.attr("target").unwrap_or("");
            if let (Some(&(_, sx, sy, sw, sh)), Some(&(_, dx, dy, dw, dh))) =
                (diag_obj_to_node.get(src_obj), diag_obj_to_node.get(dst_obj))
            {
                let scx = sx + sw * 0.5;
                let scy = sy + sh * 0.5;
                let dcx = dx + dw * 0.5;
                let dcy = dy + dh * 0.5;
                for bp in conn.children.iter().filter(|c| c.local_name() == "bendpoint") {
                    let stx = bp.attr("startX").and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0);
                    let sty = bp.attr("startY").and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0);
                    let enx = bp.attr("endX").and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0);
                    let eny = bp.attr("endY").and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0);
                    edge.waypoints.push(Point {
                        x: ((scx + stx) + (dcx + enx)) * 0.5,
                        y: ((scy + sty) + (dcy + eny)) * 0.5,
                    });
                }
            }
            diag.edges.push(edge);
        }

        if project.default_diagram_id.is_none() {
            project.default_diagram_id = Some(diag.id);
        }
        project.diagrams.insert(diag.id, diag);
    }

    Ok(project)
}

fn import_exchange_xml(root: &XmlNode) -> Result<Project> {
    let name = root
        .child_text("name")
        .or_else(|| root.attr("name").map(|s| s.to_string()))
        .unwrap_or_else(|| "Imported ArchiMate Model".to_string());
    let mut project = Project::new_archimate(name);
    if let Some(id_raw) = root.attr("identifier") {
        project.id = stable_uuid(id_raw);
    }
    if let Some(doc) = root.child_text("documentation") {
        project.description = doc;
    }

    let mut prop_defs: HashMap<String, String> = HashMap::new();
    if let Some(pds) = root.children.iter().find(|c| c.local_name() == "propertyDefinitions") {
        for pd in pds.children.iter().filter(|c| c.local_name() == "propertyDefinition") {
            if let (Some(pid), Some(pname)) = (pd.attr("identifier"), pd.child_text("name")) {
                prop_defs.insert(pid.to_string(), pname);
            }
        }
    }

    let mut id_map: HashMap<String, Uuid> = HashMap::new();

    if let Some(els) = root.children.iter().find(|c| c.local_name() == "elements") {
        for el_node in els.children.iter().filter(|c| c.local_name() == "element") {
            let xsi = el_node.attr("xsi:type").or_else(|| el_node.attr("type")).unwrap_or("");
            let Some(concept) = ArchiConcept::from_exchange_type(xsi) else {
                continue;
            };
            let raw_id = el_node.attr("identifier").unwrap_or("");
            let eid = if raw_id.is_empty() {
                Uuid::new_v4()
            } else {
                *id_map.entry(raw_id.to_string()).or_insert_with(|| stable_uuid(raw_id))
            };
            let el_name = el_node
                .child_text("name")
                .unwrap_or_else(|| concept.label().to_string());
            let pkg_id = layer_package_id(&project, concept.layer());
            let mut el = Element::new(pkg_id, el_name, ElementKind::ArchiMate { concept });
            el.id = eid;
            if let Some(doc) = el_node.child_text("documentation") {
                el.documentation = doc;
            }
            if let Some(props) = el_node.children.iter().find(|c| c.local_name() == "properties") {
                for p in props.children.iter().filter(|c| c.local_name() == "property") {
                    if let (Some(pref), Some(val)) = (p.attr("propertyDefinitionRef"), p.child_text("value")) {
                        let key = prop_defs.get(pref).cloned().unwrap_or_else(|| pref.to_string());
                        el.tags.insert(key, val);
                    }
                }
            }
            project.elements.insert(el.id, el);
        }
    }

    if let Some(rels) = root.children.iter().find(|c| c.local_name() == "relationships") {
        for r_node in rels.children.iter().filter(|c| c.local_name() == "relationship") {
            let xsi = r_node.attr("xsi:type").or_else(|| r_node.attr("type")).unwrap_or("");
            let Some(archi_rel) = ArchiRelationKind::from_exchange_type(xsi) else {
                continue;
            };
            let Some(src_raw) = r_node.attr("source") else { continue };
            let Some(dst_raw) = r_node.attr("target") else { continue };
            let Some(&src_id) = id_map.get(src_raw) else { continue };
            let Some(&dst_id) = id_map.get(dst_raw) else { continue };
            let raw_id = r_node.attr("identifier").unwrap_or("");
            let rid = if raw_id.is_empty() {
                Uuid::new_v4()
            } else {
                *id_map.entry(raw_id.to_string()).or_insert_with(|| stable_uuid(raw_id))
            };
            let mut rel = Relation::new(archi_rel.to_relation_kind(), src_id, dst_id);
            rel.id = rid;
            rel.label = r_node.child_text("name");
            if archi_rel == ArchiRelationKind::Access {
                if let Some(at) = r_node.attr("accessType") {
                    rel.access_type = Some(ArchiAccessType::from_str_loose(at));
                }
            }
            if let Some(modf) = r_node.attr("modifier") {
                rel.influence_strength = Some(modf.to_string());
            }
            if r_node.attr("isDirected") == Some("true") {
                rel.is_directed = true;
            }
            project.relations.insert(rel.id, rel);
        }
    }

    // Views (supports <views><diagrams><view> or <views><view>)
    let mut view_nodes: Vec<&XmlNode> = Vec::new();
    if let Some(views) = root.children.iter().find(|c| c.local_name() == "views") {
        if let Some(diags) = views.children.iter().find(|c| c.local_name() == "diagrams") {
            view_nodes.extend(diags.children.iter().filter(|c| c.local_name() == "view"));
        }
        view_nodes.extend(views.children.iter().filter(|c| c.local_name() == "view"));
    }

    for v in view_nodes {
        let v_name = v.child_text("name").unwrap_or_else(|| "ArchiMate View".to_string());
        let did = v
            .attr("identifier")
            .map(stable_uuid)
            .unwrap_or_else(Uuid::new_v4);
        let mut diag = Diagram::new(v_name.clone(), DiagramKind::ArchiMateView, slugify(&v_name));
        diag.id = did;
        if let Some(vp) = v.attr("viewpoint") {
            diag.viewpoint = ArchiViewpoint::from_slug(vp);
        }
        let mut node_ref_map: HashMap<String, Uuid> = HashMap::new();

        fn walk_view_nodes(
            parent: &XmlNode,
            parent_node_id: Option<Uuid>,
            diag: &mut Diagram,
            project: &Project,
            id_map: &HashMap<String, Uuid>,
            node_ref_map: &mut HashMap<String, Uuid>,
        ) {
            for vn in parent.children.iter().filter(|c| c.local_name() == "node") {
                let x = vn.attr("x").and_then(|s| s.parse::<f64>().ok()).unwrap_or(60.0);
                let y = vn.attr("y").and_then(|s| s.parse::<f64>().ok()).unwrap_or(60.0);
                let w = vn.attr("w").and_then(|s| s.parse::<f64>().ok()).unwrap_or(164.0);
                let h = vn.attr("h").and_then(|s| s.parse::<f64>().ok()).unwrap_or(62.0);
                let mut cur_parent = parent_node_id;
                if let Some(el_ref) = vn.attr("elementRef") {
                    if let Some(&el_id) = id_map.get(el_ref) {
                        if project.elements.contains_key(&el_id) {
                            let mut dn = DiagramNode::new(el_id, x, y, w, h);
                            if let Some(vid) = vn.attr("identifier") {
                                dn.id = stable_uuid(&format!("{}:{}", diag.id, vid));
                                node_ref_map.insert(vid.to_string(), dn.id);
                            }
                            dn.parent_node_id = parent_node_id;
                            dn.pinned = true;
                            cur_parent = Some(dn.id);
                            diag.nodes.push(dn);
                        }
                    }
                }
                walk_view_nodes(vn, cur_parent, diag, project, id_map, node_ref_map);
            }
        }

        walk_view_nodes(v, None, &mut diag, &project, &id_map, &mut node_ref_map);

        for c in v.children.iter().filter(|c| c.local_name() == "connection") {
            let Some(rel_ref) = c.attr("relationshipRef") else { continue };
            let Some(&rel_id) = id_map.get(rel_ref) else { continue };
            if !project.relations.contains_key(&rel_id) {
                continue;
            }
            let mut edge = DiagramEdge::new(rel_id);
            for bp in c.children.iter().filter(|b| b.local_name() == "bendpoint") {
                if let (Some(bx), Some(by)) = (
                    bp.attr("x").and_then(|s| s.parse::<f64>().ok()),
                    bp.attr("y").and_then(|s| s.parse::<f64>().ok()),
                ) {
                    edge.waypoints.push(Point { x: bx, y: by });
                }
            }
            diag.edges.push(edge);
        }

        if project.default_diagram_id.is_none() {
            project.default_diagram_id = Some(diag.id);
        }
        project.diagrams.insert(diag.id, diag);
    }

    Ok(project)
}

/// Exports the project as an Archi 5.x compatible `.archimate` XML model.
pub fn export_archimate_native(project: &Project) -> Result<String> {
    if project.mode != ProjectMode::ArchiMate
        && !project
            .elements
            .values()
            .any(|e| matches!(e.kind, ElementKind::ArchiMate { .. }))
    {
        return Err(NodusError::Validation(
            "project does not contain ArchiMate elements".into(),
        ));
    }

    let mut out = String::new();
    let _ = writeln!(out, r#"<?xml version="1.0" encoding="UTF-8"?>"#);
    let _ = writeln!(
        out,
        r#"<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="{}" id="id-{}" version="5.0.0">"#,
        xml_escape(&project.name),
        project.id
    );

    let folder_specs: &[(&str, &str, Option<ArchiLayer>)] = &[
        ("Strategy", "strategy", Some(ArchiLayer::Strategy)),
        ("Business", "business", Some(ArchiLayer::Business)),
        ("Application", "application", Some(ArchiLayer::Application)),
        ("Technology & Physical", "technology", Some(ArchiLayer::Technology)),
        ("Motivation", "motivation", Some(ArchiLayer::Motivation)),
        ("Implementation & Migration", "implementation_migration", Some(ArchiLayer::Implementation)),
        ("Other", "other", Some(ArchiLayer::Other)),
    ];

    for (fname, ftype, layer_opt) in folder_specs {
        let fid = Uuid::new_v5(&project.id, ftype.as_bytes());
        let _ = writeln!(
            out,
            r#"  <folder name="{fname}" id="id-{fid}" type="{ftype}">"#
        );
        for el in project.elements.values() {
            let ElementKind::ArchiMate { concept } = el.kind else {
                continue;
            };
            let matches_folder = match layer_opt {
                Some(ArchiLayer::Technology) => {
                    matches!(concept.layer(), ArchiLayer::Technology | ArchiLayer::Physical)
                }
                Some(l) => concept.layer() == *l,
                None => false,
            };
            if !matches_folder {
                continue;
            }
            let xsi = concept.to_archi_xsi_type();
            let _ = writeln!(
                out,
                r#"    <element xsi:type="{xsi}" name="{}" id="id-{}"{}>"#,
                xml_escape(&el.name),
                el.id,
                if matches!(concept, ArchiConcept::OrJunction) {
                    r#" type="or""#
                } else {
                    ""
                }
            );
            if !el.documentation.trim().is_empty() {
                let _ = writeln!(
                    out,
                    "      <documentation>{}</documentation>",
                    xml_escape(&el.documentation)
                );
            }
            if let Some(st) = &el.stereotype {
                let _ = writeln!(
                    out,
                    r#"      <property key="stereotype" value="{}"/>"#,
                    xml_escape(st)
                );
            }
            for (k, v) in &el.tags {
                let _ = writeln!(
                    out,
                    r#"      <property key="{}" value="{}"/>"#,
                    xml_escape(k),
                    xml_escape(v)
                );
            }
            let _ = writeln!(out, "    </element>");
        }
        let _ = writeln!(out, "  </folder>");
    }

    // Relations folder
    let rel_fid = Uuid::new_v5(&project.id, b"relations");
    let _ = writeln!(
        out,
        r#"  <folder name="Relations" id="id-{rel_fid}" type="relations">"#
    );
    for rel in project.relations.values() {
        let Some(ar) = ArchiRelationKind::from_relation_kind(rel.kind) else {
            continue;
        };
        let xsi = ar.to_archi_xsi_type();
        let name_attr = rel
            .label
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(|l| format!(r#" name="{}""#, xml_escape(l)))
            .unwrap_or_default();
        let access_attr = if ar == ArchiRelationKind::Access {
            match rel.access_type.unwrap_or_default() {
                ArchiAccessType::Access => String::new(),
                ArchiAccessType::Write => r#" accessType="1""#.to_string(),
                ArchiAccessType::ReadWrite => r#" accessType="2""#.to_string(),
                ArchiAccessType::Read => r#" accessType="3""#.to_string(),
            }
        } else {
            String::new()
        };
        let strength_attr = rel
            .influence_strength
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(|s| format!(r#" strength="{}""#, xml_escape(s)))
            .unwrap_or_default();
        let dir_attr = if rel.is_directed {
            r#" directed="true""#
        } else {
            ""
        };
        let _ = writeln!(
            out,
            r#"    <element xsi:type="{xsi}" id="id-{}"{name_attr}{access_attr}{strength_attr}{dir_attr} source="id-{}" target="id-{}"/>"#,
            rel.id, rel.source_id, rel.target_id
        );
    }
    let _ = writeln!(out, "  </folder>");

    // Views folder
    let views_fid = Uuid::new_v5(&project.id, b"diagrams");
    let _ = writeln!(
        out,
        r#"  <folder name="Views" id="id-{views_fid}" type="diagrams">"#
    );
    for diag in project.diagrams.values() {
        if !matches!(
            diag.kind,
            DiagramKind::ArchiMateView | DiagramKind::ArchiMateSketch
        ) {
            continue;
        }
        let xsi = if diag.kind == DiagramKind::ArchiMateSketch {
            "archimate:SketchModel"
        } else {
            "archimate:ArchimateDiagramModel"
        };
        let vp_attr = diag
            .viewpoint
            .filter(|vp| *vp != ArchiViewpoint::Total)
            .map(|vp| format!(r#" viewpoint="{}""#, vp.slug()))
            .unwrap_or_default();
        let _ = writeln!(
            out,
            r#"    <element xsi:type="{xsi}" name="{}" id="id-{}"{vp_attr}>"#,
            xml_escape(&diag.name),
            diag.id
        );

        let node_by_id: HashMap<Uuid, &DiagramNode> =
            diag.nodes.iter().map(|n| (n.id, n)).collect();
        let node_by_el: HashMap<Uuid, &DiagramNode> =
            diag.nodes.iter().map(|n| (n.element_id, n)).collect();

        #[allow(clippy::too_many_arguments)]
        fn write_native_node(
            out: &mut String,
            indent: usize,
            node: &DiagramNode,
            parent_abs_x: f64,
            parent_abs_y: f64,
            diag: &Diagram,
            project: &Project,
            node_by_el: &HashMap<Uuid, &DiagramNode>,
        ) {
            let pad = " ".repeat(indent);
            let rel_x = (node.x - parent_abs_x).round() as i64;
            let rel_y = (node.y - parent_abs_y).round() as i64;
            let w = node.width.round() as i64;
            let h = node.height.round() as i64;
            let Some(el) = project.elements.get(&node.element_id) else {
                return;
            };
            match &el.kind {
                ElementKind::ArchiMate { .. } => {
                    let _ = writeln!(
                        out,
                        r#"{pad}<child xsi:type="archimate:DiagramObject" id="id-{}" archimateElement="id-{}">"#,
                        node.id, node.element_id
                    );
                }
                ElementKind::Note { .. } | ElementKind::SketchSticky { .. } => {
                    let _ = writeln!(
                        out,
                        r#"{pad}<child xsi:type="archimate:Note" id="id-{}">"#,
                        node.id
                    );
                }
                _ => return,
            }
            let _ = writeln!(
                out,
                r#"{pad}  <bounds x="{rel_x}" y="{rel_y}" width="{w}" height="{h}"/>"#
            );

            // Connections originating at this node
            for edge in &diag.edges {
                let Some(rel) = project.relations.get(&edge.relation_id) else {
                    continue;
                };
                if rel.source_id != node.element_id {
                    continue;
                }
                let Some(dst_node) = node_by_el.get(&rel.target_id) else {
                    continue;
                };
                if edge.waypoints.is_empty() {
                    let _ = writeln!(
                        out,
                        r#"{pad}  <sourceConnection xsi:type="archimate:Connection" id="id-{}" source="id-{}" target="id-{}" archimateRelationship="id-{}"/>"#,
                        edge.id, node.id, dst_node.id, rel.id
                    );
                } else {
                    let _ = writeln!(
                        out,
                        r#"{pad}  <sourceConnection xsi:type="archimate:Connection" id="id-{}" source="id-{}" target="id-{}" archimateRelationship="id-{}">"#,
                        edge.id, node.id, dst_node.id, rel.id
                    );
                    let scx = node.x + node.width * 0.5;
                    let scy = node.y + node.height * 0.5;
                    let dcx = dst_node.x + dst_node.width * 0.5;
                    let dcy = dst_node.y + dst_node.height * 0.5;
                    for wp in &edge.waypoints {
                        let _ = writeln!(
                            out,
                            r#"{pad}    <bendpoint startX="{}" startY="{}" endX="{}" endY="{}"/>"#,
                            (wp.x - scx).round() as i64,
                            (wp.y - scy).round() as i64,
                            (wp.x - dcx).round() as i64,
                            (wp.y - dcy).round() as i64,
                        );
                    }
                    let _ = writeln!(out, "{pad}  </sourceConnection>");
                }
            }

            // Nested children
            for child in diag
                .nodes
                .iter()
                .filter(|c| c.parent_node_id == Some(node.id))
            {
                write_native_node(
                    out,
                    indent + 2,
                    child,
                    node.x,
                    node.y,
                    diag,
                    project,
                    node_by_el,
                );
            }
            let _ = writeln!(out, "{pad}</child>");
        }

        for root_node in diag
            .nodes
            .iter()
            .filter(|n| n.parent_node_id.is_none_or(|pid| !node_by_id.contains_key(&pid)))
        {
            write_native_node(
                &mut out,
                6,
                root_node,
                0.0,
                0.0,
                diag,
                project,
                &node_by_el,
            );
        }
        let _ = writeln!(out, "    </element>");
    }
    let _ = writeln!(out, "  </folder>");

    if !project.description.trim().is_empty() {
        let _ = writeln!(
            out,
            "  <purpose>{}</purpose>",
            xml_escape(&project.description)
        );
    }
    let _ = writeln!(out, "</archimate:model>");
    Ok(out)
}

/// Exports the project in Open Group ArchiMate Model Exchange File Format (`.xml`).
pub fn export_archimate_exchange(project: &Project) -> Result<String> {
    let mut out = String::new();
    let _ = writeln!(out, r#"<?xml version="1.0" encoding="UTF-8"?>"#);
    let _ = writeln!(
        out,
        r#"<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-{}">"#,
        project.id
    );
    let _ = writeln!(
        out,
        r#"  <name xml:lang="en">{}</name>"#,
        xml_escape(&project.name)
    );
    if !project.description.trim().is_empty() {
        let _ = writeln!(
            out,
            r#"  <documentation xml:lang="en">{}</documentation>"#,
            xml_escape(&project.description)
        );
    }

    // Collect distinct property keys
    let mut prop_keys: BTreeMap<String, String> = BTreeMap::new();
    for el in project.elements.values() {
        for k in el.tags.keys() {
            prop_keys
                .entry(k.clone())
                .or_insert_with(|| format!("propdef-{}", slugify(k)));
        }
    }

    let _ = writeln!(out, "  <elements>");
    for el in project.elements.values() {
        let ElementKind::ArchiMate { concept } = el.kind else {
            continue;
        };
        let _ = writeln!(
            out,
            r#"    <element identifier="id-{}" xsi:type="{}">"#,
            el.id,
            concept.to_exchange_type()
        );
        let _ = writeln!(
            out,
            r#"      <name xml:lang="en">{}</name>"#,
            xml_escape(&el.name)
        );
        if !el.documentation.trim().is_empty() {
            let _ = writeln!(
                out,
                r#"      <documentation xml:lang="en">{}</documentation>"#,
                xml_escape(&el.documentation)
            );
        }
        if !el.tags.is_empty() {
            let _ = writeln!(out, "      <properties>");
            for (k, v) in &el.tags {
                if let Some(pid) = prop_keys.get(k) {
                    let _ = writeln!(
                        out,
                        r#"        <property propertyDefinitionRef="{pid}"><value xml:lang="en">{}</value></property>"#,
                        xml_escape(v)
                    );
                }
            }
            let _ = writeln!(out, "      </properties>");
        }
        let _ = writeln!(out, "    </element>");
    }
    let _ = writeln!(out, "  </elements>");

    let _ = writeln!(out, "  <relationships>");
    for rel in project.relations.values() {
        let Some(ar) = ArchiRelationKind::from_relation_kind(rel.kind) else {
            continue;
        };
        let access_attr = if ar == ArchiRelationKind::Access {
            format!(
                r#" accessType="{}""#,
                rel.access_type.unwrap_or_default().as_exchange_str()
            )
        } else {
            String::new()
        };
        let mod_attr = rel
            .influence_strength
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(|s| format!(r#" modifier="{}""#, xml_escape(s)))
            .unwrap_or_default();
        let dir_attr = if rel.is_directed {
            r#" isDirected="true""#
        } else {
            ""
        };
        let _ = writeln!(
            out,
            r#"    <relationship identifier="id-{}" source="id-{}" target="id-{}" xsi:type="{}"{access_attr}{mod_attr}{dir_attr}>"#,
            rel.id,
            rel.source_id,
            rel.target_id,
            ar.to_exchange_type()
        );
        if let Some(lbl) = rel.label.as_deref().filter(|s| !s.is_empty()) {
            let _ = writeln!(
                out,
                r#"      <name xml:lang="en">{}</name>"#,
                xml_escape(lbl)
            );
        }
        let _ = writeln!(out, "    </relationship>");
    }
    let _ = writeln!(out, "  </relationships>");

    if !prop_keys.is_empty() {
        let _ = writeln!(out, "  <propertyDefinitions>");
        for (k, pid) in &prop_keys {
            let _ = writeln!(
                out,
                r#"    <propertyDefinition identifier="{pid}" type="string"><name>{}</name></propertyDefinition>"#,
                xml_escape(k)
            );
        }
        let _ = writeln!(out, "  </propertyDefinitions>");
    }

    let _ = writeln!(out, "  <views>\n    <diagrams>");
    for diag in project.diagrams.values() {
        if diag.kind != DiagramKind::ArchiMateView {
            continue;
        }
        let vp_attr = diag
            .viewpoint
            .filter(|vp| *vp != ArchiViewpoint::Total)
            .map(|vp| format!(r#" viewpoint="{}""#, vp.label()))
            .unwrap_or_default();
        let _ = writeln!(
            out,
            r#"      <view identifier="id-{}" xsi:type="Diagram"{vp_attr}>"#,
            diag.id
        );
        let _ = writeln!(
            out,
            r#"        <name xml:lang="en">{}</name>"#,
            xml_escape(&diag.name)
        );
        let node_by_el: HashMap<Uuid, &DiagramNode> =
            diag.nodes.iter().map(|n| (n.element_id, n)).collect();
        for node in &diag.nodes {
            if !matches!(
                project.elements.get(&node.element_id).map(|e| &e.kind),
                Some(ElementKind::ArchiMate { .. })
            ) {
                continue;
            }
            let _ = writeln!(
                out,
                r#"        <node identifier="vn-{}" elementRef="id-{}" xsi:type="Element" x="{}" y="{}" w="{}" h="{}"/>"#,
                node.id,
                node.element_id,
                node.x.round() as i64,
                node.y.round() as i64,
                node.width.round() as i64,
                node.height.round() as i64
            );
        }
        for edge in &diag.edges {
            let Some(rel) = project.relations.get(&edge.relation_id) else {
                continue;
            };
            let (Some(sn), Some(dn)) = (node_by_el.get(&rel.source_id), node_by_el.get(&rel.target_id)) else {
                continue;
            };
            if edge.waypoints.is_empty() {
                let _ = writeln!(
                    out,
                    r#"        <connection identifier="vc-{}" relationshipRef="id-{}" xsi:type="Relationship" source="vn-{}" target="vn-{}"/>"#,
                    edge.id, rel.id, sn.id, dn.id
                );
            } else {
                let _ = writeln!(
                    out,
                    r#"        <connection identifier="vc-{}" relationshipRef="id-{}" xsi:type="Relationship" source="vn-{}" target="vn-{}">"#,
                    edge.id, rel.id, sn.id, dn.id
                );
                for wp in &edge.waypoints {
                    let _ = writeln!(
                        out,
                        r#"          <bendpoint x="{}" y="{}"/>"#,
                        wp.x.round() as i64,
                        wp.y.round() as i64
                    );
                }
                let _ = writeln!(out, "        </connection>");
            }
        }
        let _ = writeln!(out, "      </view>");
    }
    let _ = writeln!(out, "    </diagrams>\n  </views>\n</model>");
    Ok(out)
}

#[allow(dead_code)]
fn _default_cam() -> CameraState {
    CameraState::default()
}
