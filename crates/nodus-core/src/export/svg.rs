use std::collections::BTreeMap;
use std::fmt::Write as _;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::archimate::{ArchiAspect, ArchiConcept, ArchiLayer};
use crate::diagram::{Diagram, DiagramKind, DiagramNode, EdgeRouting, Point, PortSide};
use crate::dsl::signature::{format_attribute, format_operation};
use crate::model::{
    BpmnEventKind, BpmnEventTrigger, BpmnGatewayKind, BpmnTaskKind, Element, ElementKind,
    EpResourceKind, Project, Relation, RelationKind, Visibility,
};
use crate::{NodusError, Result};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SvgTheme {
    #[default]
    DarkStudio,
    PrintLight,
}

struct Palette {
    bg: &'static str,
    dot: &'static str,
    card_top: &'static str,
    card_bot: &'static str,
    card_border: &'static str,
    divider: &'static str,
    text_primary: &'static str,
    text_secondary: &'static str,
    text_muted: &'static str,
    cobalt: &'static str,
    cyan: &'static str,
    violet: &'static str,
    emerald: &'static str,
    amber: &'static str,
    coral: &'static str,
    edge_stroke: &'static str,
    label_bg: &'static str,
}

const DARK: Palette = Palette {
    bg: "#0B0D12",
    dot: "#1B202C",
    card_top: "#161B26",
    card_bot: "#121620",
    card_border: "#2A3244",
    divider: "#232938",
    text_primary: "#F1F5F9",
    text_secondary: "#94A3B8",
    text_muted: "#64748B",
    cobalt: "#4F8CFF",
    cyan: "#38BDF8",
    violet: "#A78BFA",
    emerald: "#34D399",
    amber: "#F59E0B",
    coral: "#F87171",
    edge_stroke: "#64748B",
    label_bg: "#0F131C",
};

const LIGHT: Palette = Palette {
    bg: "#FFFFFF",
    dot: "#E2E8F0",
    card_top: "#FFFFFF",
    card_bot: "#F8FAFC",
    card_border: "#CBD5E1",
    divider: "#E2E8F0",
    text_primary: "#0F172A",
    text_secondary: "#334155",
    text_muted: "#64748B",
    cobalt: "#2563EB",
    cyan: "#0284C7",
    violet: "#7C3AED",
    emerald: "#059669",
    amber: "#D97706",
    coral: "#DC2626",
    edge_stroke: "#475569",
    label_bg: "#FFFFFF",
};

/// Exports any diagram in the `Project` to a crisp vector SVG string.
pub fn export_svg(project: &Project, diagram_id: Uuid, theme: SvgTheme) -> Result<String> {
    let diag = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
    let pal = match theme {
        SvgTheme::DarkStudio => &DARK,
        SvgTheme::PrintLight => &LIGHT,
    };

    let (min_x, min_y, max_x, max_y) = compute_bounds(diag);
    let pad = 60.0;
    let vx = (min_x - pad).floor();
    let vy = (min_y - pad).floor();
    let vw = (max_x - min_x + pad * 2.0).max(480.0).ceil();
    let vh = (max_y - min_y + pad * 2.0).max(320.0).ceil();

    let mut svg = String::with_capacity(16 * 1024);
    let _ = writeln!(
        svg,
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vx} {vy} {vw} {vh}" width="{vw}" height="{vh}">"#,
    );
    let _ = writeln!(
        svg,
        r##"<defs>
  <linearGradient id="nodusCardGrad" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="{top}" />
    <stop offset="100%" stop-color="{bot}" />
  </linearGradient>
  <pattern id="nodusDotGrid" width="20" height="20" patternUnits="userSpaceOnUse">
    <circle cx="1" cy="1" r="1" fill="{dot}" />
  </pattern>
</defs>"##,
        top = pal.card_top,
        bot = pal.card_bot,
        dot = pal.dot
    );

    let _ = writeln!(
        svg,
        r#"<rect x="{vx}" y="{vy}" width="{vw}" height="{vh}" fill="{bg}" />"#,
        bg = pal.bg
    );
    if theme == SvgTheme::DarkStudio {
        let _ = writeln!(
            svg,
            r#"<rect x="{vx}" y="{vy}" width="{vw}" height="{vh}" fill="url(#nodusDotGrid)" opacity="0.7" />"#,
        );
    }

    let node_by_el: BTreeMap<Uuid, &DiagramNode> =
        diag.nodes.iter().map(|n| (n.element_id, n)).collect();

    let parent_depth = |mut nid: Uuid| -> i32 {
        let mut d = 0;
        let mut guard = 0;
        while guard < 16 {
            guard += 1;
            let Some(cur) = diag.nodes.iter().find(|n| n.id == nid) else {
                break;
            };
            let Some(pid) = cur.parent_node_id else {
                break;
            };
            d += 1;
            nid = pid;
        }
        d
    };

    // Sort nodes by z-order: pools, lanes, boundaries, groups first; nested depth ascending; boundary events last
    let mut ordered_nodes: Vec<&DiagramNode> = diag.nodes.iter().collect();
    ordered_nodes.sort_by_key(|n| {
        let kind_rank = match project.elements.get(&n.element_id).map(|e| &e.kind) {
            Some(ElementKind::Pool) => -20,
            Some(ElementKind::Swimlane) => -15,
            Some(ElementKind::SketchGroup) => -12,
            Some(ElementKind::SystemBoundary | ElementKind::PackageNode) => -10,
            Some(ElementKind::ArchiMate { concept }) if concept.is_container_like() => -8,
            Some(ElementKind::CombinedFragment { .. }) => -5,
            Some(ElementKind::BpmnEvent {
                event_kind: BpmnEventKind::Boundary,
                ..
            }) => 10,
            _ => 0,
        };
        (kind_rank, parent_depth(n.id), n.z_index)
    });

    // Draw background container nodes first (Pools, Swimlanes, Boundaries, Fragments, Sketch Groups)
    for node in &ordered_nodes {
        if let Some(el) = project.elements.get(&node.element_id) {
            if is_background_container(&el.kind) {
                render_node_svg(&mut svg, project, diag, node, el, pal, theme);
            }
        }
    }

    // Draw Sequence vertical dashed lifelines and activation bars before message arrows
    if diag.kind == DiagramKind::Sequence {
        render_sequence_lifelines_svg(&mut svg, project, diag, &node_by_el, pal, vy + vh - 36.0);
    }

    // Draw non-container nodes and edges
    if diag.kind == DiagramKind::Sequence {
        for node in &ordered_nodes {
            if let Some(el) = project.elements.get(&node.element_id) {
                if !is_background_container(&el.kind) {
                    render_node_svg(&mut svg, project, diag, node, el, pal, theme);
                }
            }
        }
        for edge in &diag.edges {
            if let Some(rel) = project.relations.get(&edge.relation_id) {
                render_edge_svg(&mut svg, diag, edge, rel, &node_by_el, pal);
            }
        }
    } else if matches!(
        diag.kind,
        DiagramKind::ArchiMateView | DiagramKind::ArchiMateSketch
    ) {
        for node in &ordered_nodes {
            if let Some(el) = project.elements.get(&node.element_id) {
                if !is_background_container(&el.kind) {
                    render_node_svg(&mut svg, project, diag, node, el, pal, theme);
                }
            }
        }
        for edge in &diag.edges {
            if let Some(rel) = project.relations.get(&edge.relation_id) {
                if is_hidden_nested_edge(&node_by_el, rel) {
                    continue;
                }
                render_edge_svg(&mut svg, diag, edge, rel, &node_by_el, pal);
            }
        }
    } else {
        for node in &ordered_nodes {
            if let Some(el) = project.elements.get(&node.element_id) {
                if !is_background_container(&el.kind)
                    && matches!(&el.kind, ElementKind::ArchiMate { concept } if concept.is_container_like())
                {
                    render_node_svg(&mut svg, project, diag, node, el, pal, theme);
                }
            }
        }
        for edge in &diag.edges {
            if let Some(rel) = project.relations.get(&edge.relation_id) {
                if is_hidden_nested_edge(&node_by_el, rel) {
                    continue;
                }
                render_edge_svg(&mut svg, diag, edge, rel, &node_by_el, pal);
            }
        }
        for node in &ordered_nodes {
            if let Some(el) = project.elements.get(&node.element_id) {
                if !is_background_container(&el.kind)
                    && !matches!(&el.kind, ElementKind::ArchiMate { concept } if concept.is_container_like())
                {
                    render_node_svg(&mut svg, project, diag, node, el, pal, theme);
                }
            }
        }
    }

    svg.push_str("</svg>\n");
    Ok(svg)
}

fn is_background_container(kind: &ElementKind) -> bool {
    matches!(
        kind,
        ElementKind::Pool
            | ElementKind::Swimlane
            | ElementKind::SystemBoundary
            | ElementKind::PackageNode
            | ElementKind::DeploymentNode
            | ElementKind::CombinedFragment { .. }
            | ElementKind::SketchGroup
    )
}

fn is_hidden_nested_edge(
    node_by_el: &BTreeMap<Uuid, &DiagramNode>,
    rel: &Relation,
) -> bool {
    if !matches!(
        rel.kind,
        RelationKind::ArchiComposition
            | RelationKind::ArchiAggregation
            | RelationKind::ArchiAssignment
            | RelationKind::ArchiRealization
    ) {
        return false;
    }
    let (Some(src), Some(dst)) = (node_by_el.get(&rel.source_id), node_by_el.get(&rel.target_id))
    else {
        return false;
    };
    dst.parent_node_id == Some(src.id) || src.parent_node_id == Some(dst.id)
}

fn compute_bounds(diag: &Diagram) -> (f64, f64, f64, f64) {
    if diag.nodes.is_empty() {
        return (0.0, 0.0, 800.0, 500.0);
    }
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    for n in &diag.nodes {
        min_x = min_x.min(n.x);
        min_y = min_y.min(n.y);
        max_x = max_x.max(n.x + n.width);
        max_y = max_y.max(n.y + n.height);
    }
    for e in &diag.edges {
        if let Some(y) = e.y_position {
            max_y = max_y.max(y + 44.0);
        }
        for wp in &e.waypoints {
            min_x = min_x.min(wp.x);
            min_y = min_y.min(wp.y);
            max_x = max_x.max(wp.x);
            max_y = max_y.max(wp.y);
        }
    }
    (min_x, min_y, max_x, max_y)
}

fn render_sequence_lifelines_svg(
    svg: &mut String,
    project: &Project,
    diag: &Diagram,
    node_by_el: &BTreeMap<Uuid, &DiagramNode>,
    pal: &Palette,
    bottom_y: f64,
) {
    let mut max_msg_y = 260.0_f64;
    for e in &diag.edges {
        if let Some(y) = e.y_position {
            max_msg_y = max_msg_y.max(y + 40.0);
        }
    }
    let line_bottom = bottom_y.max(max_msg_y);

    for n in &diag.nodes {
        if let Some(el) = project.elements.get(&n.element_id) {
            if matches!(el.kind, ElementKind::Lifeline { .. }) {
                let cx = n.x + n.width * 0.5;
                let y1 = n.y + n.height;
                let _ = writeln!(
                    svg,
                    r#"<line x1="{cx}" y1="{y1}" x2="{cx}" y2="{line_bottom}" stroke="{stroke}" stroke-width="1.5" stroke-dasharray="5 5" />"#,
                    stroke = pal.card_border
                );
            }
        }
    }

    // Activation bars inferred from message pairs
    let mut msgs: Vec<(&Relation, f64)> = diag
        .edges
        .iter()
        .filter_map(|e| {
            let r = project.relations.get(&e.relation_id)?;
            Some((r, e.y_position.unwrap_or(180.0)))
        })
        .collect();
    msgs.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));

    for (idx, (rel, y_start)) in msgs.iter().enumerate() {
        if matches!(rel.kind, RelationKind::SyncMessage | RelationKind::AsyncMessage) {
            if let Some(target_node) = node_by_el.get(&rel.target_id) {
                let cx = target_node.x + target_node.width * 0.5;
                let y_end = msgs
                    .iter()
                    .skip(idx + 1)
                    .find(|(r2, _)| r2.source_id == rel.target_id && r2.kind == RelationKind::ReturnMessage)
                    .map(|(_, y2)| *y2)
                    .unwrap_or(y_start + 54.0);
                let h = (y_end - y_start).max(34.0);
                let _ = writeln!(
                    svg,
                    r#"<rect x="{x}" y="{y_start}" width="12" height="{h}" rx="3" fill="{fill}" fill-opacity="0.22" stroke="{cobalt}" stroke-width="1.5" />"#,
                    x = cx - 6.0,
                    fill = pal.cobalt,
                    cobalt = pal.cobalt
                );
            }
        }
    }
}

fn render_node_svg(
    svg: &mut String,
    _project: &Project,
    _diag: &Diagram,
    node: &DiagramNode,
    el: &Element,
    pal: &Palette,
    theme: SvgTheme,
) {
    let x = node.x;
    let y = node.y;
    let w = node.width;
    let h = node.height;
    let name = esc(&el.name);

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
            let is_iface = matches!(el.kind, ElementKind::Interface { .. });
            let is_abs = matches!(el.kind, ElementKind::AbstractClass { .. });
            let accent = if is_iface {
                pal.cyan
            } else if is_abs {
                pal.violet
            } else {
                pal.cobalt
            };
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="url(#nodusCardGrad)" stroke="{border}" stroke-width="1.2" />"#,
                border = pal.card_border
            );
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{w}" height="3" rx="1.5" fill="{accent}" />"#,
            );
            let stereo = el.stereotype.as_deref().or(if is_iface {
                Some("interface")
            } else if is_abs {
                Some("abstract")
            } else {
                None
            });
            let title_y = if let Some(st) = stereo {
                let st_esc = esc(st);
                let _ = writeln!(
                    svg,
                    r#"<text x="{cx}" y="{sy}" text-anchor="middle" fill="{muted}" font-family="'Roboto Condensed', sans-serif" font-size="11">&lt;&lt;{st_esc}&gt;&gt;</text>"#,
                    cx = x + w * 0.5,
                    sy = y + 18.0,
                    muted = pal.text_muted
                );
                y + 36.0
            } else {
                y + 27.0
            };
            let font_style = if is_abs { "italic" } else { "normal" };
            let _ = writeln!(
                svg,
                r#"<text x="{cx}" y="{title_y}" text-anchor="middle" fill="{fg}" font-family="'Oswald', 'Barlow Condensed', sans-serif" font-size="15" font-weight="600" font-style="{font_style}">{name}</text>"#,
                cx = x + w * 0.5,
                fg = pal.text_primary
            );
            let mut cy = title_y + 12.0;
            let _ = writeln!(
                svg,
                r#"<line x1="{x}" y1="{cy}" x2="{x2}" y2="{cy}" stroke="{div}" stroke-width="1" />"#,
                x2 = x + w,
                div = pal.divider
            );
            cy += 18.0;
            for a in attributes {
                let sig = esc(&format_attribute(a));
                let vc = vis_color(a.visibility, pal);
                let (head, rest) = sig.split_at(1.min(sig.len()));
                let _ = writeln!(
                    svg,
                    r#"<text x="{tx}" y="{cy}" font-family="'Iosevka', 'JetBrains Mono', monospace" font-size="11.5"><tspan fill="{vc}">{head}</tspan><tspan fill="{sec}">{rest}</tspan></text>"#,
                    tx = x + 14.0,
                    sec = pal.text_secondary
                );
                cy += 19.0;
            }
            if attributes.is_empty() {
                cy += 6.0;
            }
            let _ = writeln!(
                svg,
                r#"<line x1="{x}" y1="{cy}" x2="{x2}" y2="{cy}" stroke="{div}" stroke-width="1" />"#,
                x2 = x + w,
                div = pal.divider
            );
            cy += 18.0;
            for o in operations {
                let sig = esc(&format_operation(o));
                let vc = vis_color(o.visibility, pal);
                let (head, rest) = sig.split_at(1.min(sig.len()));
                let _ = writeln!(
                    svg,
                    r#"<text x="{tx}" y="{cy}" font-family="'Iosevka', 'JetBrains Mono', monospace" font-size="11.5"><tspan fill="{vc}">{head}</tspan><tspan fill="{sec}">{rest}</tspan></text>"#,
                    tx = x + 14.0,
                    sec = pal.text_secondary
                );
                cy += 19.0;
            }
        }
        ElementKind::Enum { literals } => {
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="url(#nodusCardGrad)" stroke="{border}" stroke-width="1.2" />"#,
                border = pal.card_border
            );
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{w}" height="3" rx="1.5" fill="{violet}" />"#,
                violet = pal.violet
            );
            let _ = writeln!(
                svg,
                r#"<text x="{cx}" y="{sy}" text-anchor="middle" fill="{muted}" font-family="'Roboto Condensed', sans-serif" font-size="11">&lt;&lt;enum&gt;&gt;</text>"#,
                cx = x + w * 0.5,
                sy = y + 18.0,
                muted = pal.text_muted
            );
            let _ = writeln!(
                svg,
                r#"<text x="{cx}" y="{ty}" text-anchor="middle" fill="{fg}" font-family="'Oswald', sans-serif" font-size="15" font-weight="600">{name}</text>"#,
                cx = x + w * 0.5,
                ty = y + 36.0,
                fg = pal.text_primary
            );
            let div_y = y + 48.0;
            let _ = writeln!(
                svg,
                r#"<line x1="{x}" y1="{div_y}" x2="{x2}" y2="{div_y}" stroke="{div}" stroke-width="1" />"#,
                x2 = x + w,
                div = pal.divider
            );
            let mut cy = div_y + 18.0;
            for lit in literals {
                let l = esc(lit);
                let _ = writeln!(
                    svg,
                    r#"<text x="{tx}" y="{cy}" fill="{sec}" font-family="'Iosevka', monospace" font-size="11.5">{l}</text>"#,
                    tx = x + 14.0,
                    sec = pal.text_secondary
                );
                cy += 19.0;
            }
        }
        ElementKind::Note { body } => {
            let fold = 14.0;
            let pts = format!(
                "{x},{y} {x2},{y} {x3},{y2} {x3},{y3} {x},{y3}",
                x2 = x + w - fold,
                x3 = x + w,
                y2 = y + fold,
                y3 = y + h
            );
            let _ = writeln!(
                svg,
                r#"<polygon points="{pts}" fill="url(#nodusCardGrad)" stroke="{amber}" stroke-width="1.2" />"#,
                amber = pal.amber
            );
            let mut cy = y + 22.0;
            let _ = writeln!(
                svg,
                r#"<text x="{tx}" y="{cy}" fill="{fg}" font-family="'Roboto Condensed', sans-serif" font-size="12" font-weight="700">{name}</text>"#,
                tx = x + 12.0,
                fg = pal.text_primary
            );
            cy += 16.0;
            for line in body.lines().take(5) {
                let l = esc(line);
                let _ = writeln!(
                    svg,
                    r#"<text x="{tx}" y="{cy}" fill="{sec}" font-family="'Roboto Condensed', sans-serif" font-size="11">{l}</text>"#,
                    tx = x + 12.0,
                    sec = pal.text_secondary
                );
                cy += 15.0;
            }
        }
        ElementKind::SystemBoundary | ElementKind::PackageNode => {
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="{bg}" fill-opacity="0.35" stroke="{border}" stroke-width="1.2" stroke-dasharray="6 4" />"#,
                bg = pal.card_top,
                border = pal.card_border
            );
            let _ = writeln!(
                svg,
                r#"<text x="{tx}" y="{ty}" fill="{sec}" font-family="'Oswald', sans-serif" font-size="14" font-weight="600">{name}</text>"#,
                tx = x + 16.0,
                ty = y + 24.0,
                sec = pal.text_secondary
            );
        }
        ElementKind::Actor => {
            let cx = x + w * 0.5;
            let _ = writeln!(
                svg,
                r#"<circle cx="{cx}" cy="{cy}" r="12" fill="none" stroke="{em}" stroke-width="2" />
<line x1="{cx}" y1="{b1}" x2="{cx}" y2="{b2}" stroke="{em}" stroke-width="2" />
<line x1="{ax1}" y1="{ay}" x2="{ax2}" y2="{ay}" stroke="{em}" stroke-width="2" />
<line x1="{cx}" y1="{b2}" x2="{lx1}" y2="{ly}" stroke="{em}" stroke-width="2" />
<line x1="{cx}" y1="{b2}" x2="{lx2}" y2="{ly}" stroke="{em}" stroke-width="2" />
<text x="{cx}" y="{ty}" text-anchor="middle" fill="{fg}" font-family="'Oswald', sans-serif" font-size="13" font-weight="600">{name}</text>"#,
                cy = y + 18.0,
                b1 = y + 30.0,
                b2 = y + 60.0,
                ax1 = cx - 18.0,
                ax2 = cx + 18.0,
                ay = y + 42.0,
                lx1 = cx - 14.0,
                lx2 = cx + 14.0,
                ly = y + 82.0,
                ty = y + h - 6.0,
                em = pal.emerald,
                fg = pal.text_primary
            );
        }
        ElementKind::UseCase { .. } => {
            let cx = x + w * 0.5;
            let cy = y + h * 0.5;
            let _ = writeln!(
                svg,
                r#"<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="url(#nodusCardGrad)" stroke="{em}" stroke-width="1.5" />
<text x="{cx}" y="{ty}" text-anchor="middle" fill="{fg}" font-family="'Roboto Condensed', sans-serif" font-size="13" font-weight="600">{name}</text>"#,
                rx = w * 0.5,
                ry = h * 0.5,
                ty = cy + 4.0,
                em = pal.emerald,
                fg = pal.text_primary
            );
        }
        ElementKind::Lifeline { role, .. } => {
            let accent = match role {
                crate::model::LifelineRole::Actor => pal.emerald,
                crate::model::LifelineRole::Database => pal.violet,
                crate::model::LifelineRole::Service => pal.cobalt,
                _ => pal.cyan,
            };
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="url(#nodusCardGrad)" stroke="{border}" stroke-width="1.2" />
<rect x="{x}" y="{y}" width="{w}" height="3" rx="1.5" fill="{accent}" />
<text x="{cx}" y="{ty}" text-anchor="middle" fill="{fg}" font-family="'Oswald', sans-serif" font-size="14" font-weight="600">{name}</text>"#,
                border = pal.card_border,
                cx = x + w * 0.5,
                ty = y + h * 0.5 + 6.0,
                fg = pal.text_primary
            );
        }
        ElementKind::CombinedFragment { operator, operands } => {
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="{bg}" fill-opacity="0.32" stroke="{border}" stroke-width="1.2" />"#,
                bg = pal.card_top,
                border = pal.card_border
            );
            let op_label = operator.keyword().to_uppercase();
            let _ = writeln!(
                svg,
                r#"<polygon points="{x},{y} {tx2},{y} {tx2},{ty1} {tx1},{ty2} {x},{ty2}" fill="{bg}" stroke="{border}" stroke-width="1" />
<text x="{tx}" y="{tty}" fill="{fg}" font-family="'Oswald', sans-serif" font-size="11" font-weight="600">{op_label}</text>"#,
                tx2 = x + 52.0,
                ty1 = y + 16.0,
                tx1 = x + 42.0,
                ty2 = y + 24.0,
                bg = pal.card_bot,
                border = pal.card_border,
                tx = x + 12.0,
                tty = y + 16.0,
                fg = pal.text_primary
            );
            if let Some(first) = operands.first() {
                let g = esc(&first.guard);
                let _ = writeln!(
                    svg,
                    r#"<text x="{gx}" y="{gy}" fill="{sec}" font-family="'Iosevka', monospace" font-size="11">[{g}]</text>"#,
                    gx = x + 64.0,
                    gy = y + 16.0,
                    sec = pal.text_secondary
                );
            }
            if operands.len() > 1 {
                let step_h = h / (operands.len() as f64);
                for (i, op) in operands.iter().enumerate().skip(1) {
                    let dy = y + step_h * (i as f64);
                    let g = esc(&op.guard);
                    let _ = writeln!(
                        svg,
                        r#"<line x1="{x}" y1="{dy}" x2="{x2}" y2="{dy}" stroke="{border}" stroke-width="1" stroke-dasharray="5 4" />
<text x="{gx}" y="{gy}" fill="{sec}" font-family="'Iosevka', monospace" font-size="11">[{g}]</text>"#,
                        x2 = x + w,
                        border = pal.card_border,
                        gx = x + 14.0,
                        gy = dy + 16.0,
                        sec = pal.text_secondary
                    );
                }
            }
        }
        ElementKind::Pool => {
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="{bg}" fill-opacity="0.45" stroke="{border}" stroke-width="1.3" />"#,
                bg = pal.card_bot,
                border = pal.card_border
            );
        }
        ElementKind::Swimlane => {
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="none" stroke="{border}" stroke-width="1" />
<line x1="{hx}" y1="{y}" x2="{hx}" y2="{y2}" stroke="{border}" stroke-width="1" />
<text x="{tx}" y="{ty}" text-anchor="middle" fill="{sec}" font-family="'Oswald', sans-serif" font-size="12" font-weight="600" transform="rotate(-90 {tx} {ty})">{name}</text>"#,
                border = pal.card_border,
                hx = x + 42.0,
                y2 = y + h,
                tx = x + 24.0,
                ty = y + h * 0.5,
                sec = pal.text_secondary
            );
        }
        ElementKind::BpmnEvent {
            event_kind,
            trigger,
            ..
        } => {
            let cx = x + w * 0.5;
            let cy = y + h * 0.5;
            let r = w.min(h) * 0.5;
            let (stroke, sw) = match event_kind {
                BpmnEventKind::Start => (pal.emerald, 2.2),
                BpmnEventKind::End => (
                    if *trigger == BpmnEventTrigger::Error {
                        pal.coral
                    } else {
                        pal.emerald
                    },
                    3.6,
                ),
                BpmnEventKind::Boundary => (pal.coral, 2.0),
                _ => (pal.cyan, 2.0),
            };
            let _ = writeln!(
                svg,
                r#"<circle cx="{cx}" cy="{cy}" r="{r}" fill="{bg}" stroke="{stroke}" stroke-width="{sw}" />"#,
                bg = pal.card_top
            );
            if matches!(
                event_kind,
                BpmnEventKind::IntermediateCatch
                    | BpmnEventKind::IntermediateThrow
                    | BpmnEventKind::Boundary
            ) {
                let _ = writeln!(
                    svg,
                    r#"<circle cx="{cx}" cy="{cy}" r="{ri}" fill="none" stroke="{stroke}" stroke-width="1.3" />"#,
                    ri = r - 4.0
                );
            }
            if *trigger == BpmnEventTrigger::Error {
                let _ = writeln!(
                    svg,
                    r#"<polyline points="{x1},{y1} {x2},{y2} {x3},{y3} {x4},{y4}" fill="none" stroke="{stroke}" stroke-width="1.8" />"#,
                    x1 = cx - 5.0,
                    y1 = cy + 5.0,
                    x2 = cx - 1.0,
                    y2 = cy - 4.0,
                    x3 = cx + 2.0,
                    y3 = cy + 2.0,
                    x4 = cx + 6.0,
                    y4 = cy - 6.0
                );
            } else if *trigger == BpmnEventTrigger::Message {
                let _ = writeln!(
                    svg,
                    r#"<rect x="{mx}" y="{my}" width="14" height="10" rx="1" fill="none" stroke="{stroke}" stroke-width="1.3" />
<polyline points="{mx},{my} {cx},{mcy} {mx2},{my}" fill="none" stroke="{stroke}" stroke-width="1.3" />"#,
                    mx = cx - 7.0,
                    my = cy - 5.0,
                    mcy = cy + 1.0,
                    mx2 = cx + 7.0
                );
            }
            if *event_kind != BpmnEventKind::Boundary {
                let _ = writeln!(
                    svg,
                    r#"<text x="{cx}" y="{ty}" text-anchor="middle" fill="{sec}" font-family="'Roboto Condensed', sans-serif" font-size="11">{name}</text>"#,
                    ty = y + h + 15.0,
                    sec = pal.text_secondary
                );
            }
        }
        ElementKind::BpmnTask { task_kind, .. } => {
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="url(#nodusCardGrad)" stroke="{border}" stroke-width="1.4" />"#,
                border = pal.card_border
            );
            let badge = match task_kind {
                BpmnTaskKind::User => "USER",
                BpmnTaskKind::Service => "SVC",
                BpmnTaskKind::Send => "SEND",
                BpmnTaskKind::Receive => "RECV",
                BpmnTaskKind::Script => "SCR",
                BpmnTaskKind::Manual => "MAN",
                BpmnTaskKind::Generic => "TASK",
            };
            let _ = writeln!(
                svg,
                r#"<text x="{bx}" y="{by}" fill="{cobalt}" font-family="'Iosevka', monospace" font-size="9.5">{badge}</text>
<text x="{cx}" y="{cy}" text-anchor="middle" fill="{fg}" font-family="'Roboto Condensed', sans-serif" font-size="13" font-weight="600">{name}</text>"#,
                bx = x + 10.0,
                by = y + 16.0,
                cobalt = pal.cobalt,
                cx = x + w * 0.5,
                cy = y + h * 0.5 + 5.0,
                fg = pal.text_primary
            );
        }
        ElementKind::BpmnGateway { gateway_kind } => {
            let cx = x + w * 0.5;
            let cy = y + h * 0.5;
            let hw = w * 0.5;
            let hh = h * 0.5;
            let (stroke, sym) = match gateway_kind {
                BpmnGatewayKind::Exclusive => (pal.violet, "X"),
                BpmnGatewayKind::Parallel => (pal.cyan, "+"),
                BpmnGatewayKind::Inclusive => (pal.amber, "O"),
            };
            let pts = format!(
                "{cx},{yt} {xr},{cy} {cx},{yb} {xl},{cy}",
                yt = cy - hh,
                xr = cx + hw,
                yb = cy + hh,
                xl = cx - hw
            );
            let _ = writeln!(
                svg,
                r#"<polygon points="{pts}" fill="url(#nodusCardGrad)" stroke="{stroke}" stroke-width="2" />
<text x="{cx}" y="{ty}" text-anchor="middle" fill="{stroke}" font-family="'Oswald', sans-serif" font-size="18" font-weight="700">{sym}</text>"#,
                ty = cy + 6.0
            );
        }
        ElementKind::DataStore { .. } => {
            let cx = x + w * 0.5;
            let rx = w * 0.5;
            let ry = 10.0;
            let _ = writeln!(
                svg,
                r#"<path d="M {x} {y1} L {x} {y2} A {rx} {ry} 0 0 0 {x2} {y2} L {x2} {y1}" fill="url(#nodusCardGrad)" stroke="{border}" stroke-width="1.3" />
<ellipse cx="{cx}" cy="{y1}" rx="{rx}" ry="{ry}" fill="{top}" stroke="{border}" stroke-width="1.3" />
<text x="{cx}" y="{ty}" text-anchor="middle" fill="{sec}" font-family="'Roboto Condensed', sans-serif" font-size="11">{name}</text>"#,
                y1 = y + ry,
                y2 = y + h - ry,
                x2 = x + w,
                border = pal.card_border,
                top = pal.card_top,
                ty = y + h + 14.0,
                sec = pal.text_secondary
            );
        }
        ElementKind::EpProcess { .. } => {
            let tip = 26.0;
            let pts = format!(
                "{x},{y} {x1},{y} {x2},{cy} {x1},{y2} {x},{y2}",
                x1 = x + w - tip,
                x2 = x + w,
                cy = y + h * 0.5,
                y2 = y + h
            );
            let _ = writeln!(
                svg,
                r#"<polygon points="{pts}" fill="url(#nodusCardGrad)" stroke="{cobalt}" stroke-width="2" />
<text x="{cx}" y="{sy}" text-anchor="middle" fill="{cyan}" font-family="'Roboto Condensed', sans-serif" font-size="11">&lt;&lt;process&gt;&gt;</text>
<text x="{cx}" y="{ty}" text-anchor="middle" fill="{fg}" font-family="'Oswald', sans-serif" font-size="16" font-weight="600">{name}</text>"#,
                cobalt = pal.cobalt,
                cx = x + (w - tip * 0.5) * 0.5,
                sy = y + h * 0.5 - 8.0,
                cyan = pal.cyan,
                ty = y + h * 0.5 + 14.0,
                fg = pal.text_primary
            );
        }
        ElementKind::EpResource {
            resource_kind,
            is_rule,
        } => {
            let (accent, stereo) = if *is_rule {
                (pal.violet, "information")
            } else {
                match resource_kind {
                    EpResourceKind::Information => (pal.cyan, "information"),
                    EpResourceKind::Physical => (pal.amber, "physical"),
                    EpResourceKind::People => (pal.cobalt, "people"),
                    EpResourceKind::System => (pal.cobalt, "system"),
                }
            };
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="url(#nodusCardGrad)" stroke="{border}" stroke-width="1.2" />
<rect x="{x}" y="{y}" width="{w}" height="3" rx="1.5" fill="{accent}" />
<text x="{cx}" y="{sy}" text-anchor="middle" fill="{muted}" font-family="'Roboto Condensed', sans-serif" font-size="11">&lt;&lt;{stereo}&gt;&gt;</text>
<text x="{cx}" y="{ty}" text-anchor="middle" fill="{fg}" font-family="'Oswald', sans-serif" font-size="14" font-weight="600">{name}</text>"#,
                border = pal.card_border,
                cx = x + w * 0.5,
                sy = y + 24.0,
                muted = pal.text_muted,
                ty = y + 48.0,
                fg = pal.text_primary
            );
        }
        ElementKind::EpGoal { .. } => {
            let cx = x + w * 0.5;
            let cy = y + h * 0.5;
            let cloud_d = ep_goal_cloud_path(x, y, w, h);
            let _ = writeln!(
                svg,
                r#"<path d="{cloud_d}" fill="url(#nodusCardGrad)" stroke="{em}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" />
<text x="{cx}" y="{sy}" text-anchor="middle" fill="{em}" font-family="'Roboto Condensed', sans-serif" font-size="11">&lt;&lt;goal&gt;&gt;</text>
<text x="{cx}" y="{ty}" text-anchor="middle" fill="{fg}" font-family="'Oswald', sans-serif" font-size="14" font-weight="600">{name}</text>"#,
                em = pal.emerald,
                sy = cy - 8.0,
                ty = cy + 12.0,
                fg = pal.text_primary
            );
        }
        ElementKind::ActivityInitial | ElementKind::StateInitial => {
            let cx = x + w * 0.5;
            let cy = y + h * 0.5;
            let r = w.min(h) * 0.44;
            let fill = node.accent_override.as_deref().unwrap_or(pal.text_primary);
            let _ = writeln!(svg, r#"<circle cx="{cx}" cy="{cy}" r="{r}" fill="{fill}" />"#);
        }
        ElementKind::ActivityFinal | ElementKind::StateFinal => {
            let cx = x + w * 0.5;
            let cy = y + h * 0.5;
            let r = w.min(h) * 0.46;
            let col = node.accent_override.as_deref().unwrap_or(pal.text_primary);
            let _ = writeln!(
                svg,
                r#"<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{col}" stroke-width="2" />
<circle cx="{cx}" cy="{cy}" r="{ri}" fill="{col}" />"#,
                ri = r * 0.58
            );
        }
        ElementKind::ActivityAction => {
            let accent = node.accent_override.as_deref().unwrap_or(pal.cobalt);
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="14" fill="url(#nodusCardGrad)" stroke="{accent}" stroke-width="1.5" />
<text x="{cx}" y="{cy}" text-anchor="middle" fill="{fg}" font-family="'Roboto Condensed', sans-serif" font-size="13" font-weight="600">{name}</text>"#,
                cx = x + w * 0.5,
                cy = y + h * 0.5 + 4.5,
                fg = pal.text_primary
            );
        }
        ElementKind::ActivityDecision | ElementKind::ChoicePseudo => {
            let cx = x + w * 0.5;
            let cy = y + h * 0.5;
            let hw = w * 0.5;
            let hh = h * 0.5;
            let col = node.accent_override.as_deref().unwrap_or(pal.violet);
            let pts = format!(
                "{cx},{yt} {xr},{cy} {cx},{yb} {xl},{cy}",
                yt = cy - hh,
                xr = cx + hw,
                yb = cy + hh,
                xl = cx - hw
            );
            let _ = writeln!(
                svg,
                r#"<polygon points="{pts}" fill="url(#nodusCardGrad)" stroke="{col}" stroke-width="1.8" />"#
            );
        }
        ElementKind::ActivityFork { .. } => {
            let col = node.accent_override.as_deref().unwrap_or(pal.text_primary);
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="3" fill="{col}" />"#
            );
        }
        ElementKind::StateNode {
            entry_action,
            do_activity,
            exit_action,
        } => {
            let accent = node.accent_override.as_deref().unwrap_or(pal.cobalt);
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="12" fill="url(#nodusCardGrad)" stroke="{accent}" stroke-width="1.5" />
<text x="{cx}" y="{ty}" text-anchor="middle" fill="{fg}" font-family="'Oswald', sans-serif" font-size="14" font-weight="600">{name}</text>
<line x1="{x}" y1="{dy}" x2="{x2}" y2="{dy}" stroke="{div}" stroke-width="1" />"#,
                cx = x + w * 0.5,
                ty = y + 22.0,
                fg = pal.text_primary,
                dy = y + 32.0,
                x2 = x + w,
                div = pal.divider
            );
            let mut cy = y + 50.0;
            for (prefix, val) in [
                ("entry", entry_action),
                ("do", do_activity),
                ("exit", exit_action),
            ] {
                if let Some(txt) = val.as_deref().filter(|s| !s.trim().is_empty()) {
                    let e = esc(txt.trim());
                    let _ = writeln!(
                        svg,
                        r#"<text x="{tx}" y="{cy}" fill="{sec}" font-family="'Iosevka', monospace" font-size="11">{prefix} / {e}</text>"#,
                        tx = x + 12.0,
                        sec = pal.text_secondary
                    );
                    cy += 16.0;
                }
            }
        }
        ElementKind::Component => {
            let accent = node.accent_override.as_deref().unwrap_or(pal.cyan);
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="6" fill="url(#nodusCardGrad)" stroke="{accent}" stroke-width="1.5" />
<rect x="{ix}" y="{iy}" width="12" height="14" fill="none" stroke="{accent}" stroke-width="1.3" />
<rect x="{tx1}" y="{ty1}" width="6" height="4" fill="{bg}" stroke="{accent}" stroke-width="1.2" />
<rect x="{tx1}" y="{ty2}" width="6" height="4" fill="{bg}" stroke="{accent}" stroke-width="1.2" />
<text x="{cx}" y="{sy}" text-anchor="middle" fill="{cyan}" font-family="'Roboto Condensed', sans-serif" font-size="10.5">&lt;&lt;component&gt;&gt;</text>
<text x="{cx}" y="{ny}" text-anchor="middle" fill="{fg}" font-family="'Oswald', sans-serif" font-size="14" font-weight="600">{name}</text>"#,
                ix = x + w - 22.0,
                iy = y + 10.0,
                tx1 = x + w - 25.0,
                ty1 = y + 12.0,
                ty2 = y + 18.0,
                bg = pal.card_top,
                cx = x + w * 0.5,
                sy = y + 26.0,
                cyan = pal.cyan,
                ny = y + 48.0,
                fg = pal.text_primary
            );
        }
        ElementKind::ArtifactNode => {
            let accent = node.accent_override.as_deref().unwrap_or(pal.amber);
            let fold = 12.0;
            let pts = format!(
                "{x},{y} {fx},{y} {x2},{fy} {x2},{y2} {x},{y2}",
                fx = x + w - fold,
                x2 = x + w,
                fy = y + fold,
                y2 = y + h
            );
            let _ = writeln!(
                svg,
                r#"<polygon points="{pts}" fill="url(#nodusCardGrad)" stroke="{accent}" stroke-width="1.4" />
<polyline points="{fx},{y} {fx},{fy} {x2},{fy}" fill="none" stroke="{accent}" stroke-width="1.1" />
<text x="{cx}" y="{sy}" text-anchor="middle" fill="{muted}" font-family="'Roboto Condensed', sans-serif" font-size="10.5">&lt;&lt;artifact&gt;&gt;</text>
<text x="{cx}" y="{ny}" text-anchor="middle" fill="{fg}" font-family="'Oswald', sans-serif" font-size="14" font-weight="600">{name}</text>"#,
                fx = x + w - fold,
                fy = y + fold,
                x2 = x + w,
                cx = x + w * 0.5,
                sy = y + 26.0,
                muted = pal.text_muted,
                ny = y + 46.0,
                fg = pal.text_primary
            );
        }
        ElementKind::DeploymentNode => {
            let d = 9.0;
            let accent = node.accent_override.as_deref().unwrap_or(pal.emerald);
            let pts = format!(
                "{x},{y1} {xd},{y} {x2},{y} {x2},{y2d} {x2d},{y2} {x},{y2}",
                xd = x + d,
                y1 = y + d,
                x2 = x + w,
                y2d = y + h - d,
                x2d = x + w - d,
                y2 = y + h
            );
            let _ = writeln!(
                svg,
                r#"<polygon points="{pts}" fill="url(#nodusCardGrad)" fill-opacity="0.72" stroke="{accent}" stroke-width="1.4" />
<polyline points="{x},{y1} {x2d},{y1} {x2},{y} M {x2d},{y1} L {x2d},{y2}" fill="none" stroke="{accent}" stroke-width="1.1" />
<text x="{tx}" y="{ty}" fill="{fg}" font-family="'Oswald', sans-serif" font-size="13.5" font-weight="600">&lt;&lt;node&gt;&gt; {name}</text>"#,
                y1 = y + d,
                x2 = x + w,
                x2d = x + w - d,
                y2 = y + h,
                tx = x + 12.0,
                ty = y + d + 20.0,
                fg = pal.text_primary
            );
        }
        ElementKind::ArchiMate { concept } => {
            render_archimate_node_svg(svg, x, y, w, h, &name, el, *concept, pal, theme);
        }
        ElementKind::SketchSticky { color } => {
            let color_key = color.as_deref().unwrap_or("");
            let fill = match (theme, color_key) {
                (SvgTheme::PrintLight, "emerald") => "#D1FAE5",
                (SvgTheme::PrintLight, "cyan") => "#CFFAFE",
                (SvgTheme::PrintLight, "violet") => "#EDE9FE",
                (SvgTheme::PrintLight, "rose") => "#FFE4E6",
                (SvgTheme::PrintLight, _) => "#FEF3C7",
                (SvgTheme::DarkStudio, "emerald") => "#122620",
                (SvgTheme::DarkStudio, "cyan") => "#102432",
                (SvgTheme::DarkStudio, "violet") => "#1F1833",
                (SvgTheme::DarkStudio, "rose") => "#2C161D",
                (SvgTheme::DarkStudio, _) => "#272112",
            };
            let accent = match color_key {
                "emerald" => pal.emerald,
                "cyan" => pal.cyan,
                "violet" => pal.violet,
                "rose" => pal.coral,
                _ => pal.amber,
            };
            let fold = 14.0;
            let pts = format!(
                "{x},{y} {fx},{y} {x2},{fy} {x2},{y2} {x},{y2}",
                fx = x + w - fold,
                x2 = x + w,
                fy = y + fold,
                y2 = y + h
            );
            let _ = writeln!(
                svg,
                r#"<polygon points="{pts}" fill="{fill}" stroke="{accent}" stroke-width="1.4" />
<text x="{tx}" y="{ty}" fill="{fg}" font-family="'Roboto Condensed', sans-serif" font-size="13" font-weight="600">{name}</text>"#,
                tx = x + 12.0,
                ty = y + 24.0,
                fg = pal.text_primary
            );
            if !el.documentation.trim().is_empty() {
                let doc = esc(el.documentation.lines().next().unwrap_or(""));
                let _ = writeln!(
                    svg,
                    r#"<text x="{tx}" y="{dy}" fill="{sec}" font-family="'Roboto Condensed', sans-serif" font-size="11">{doc}</text>"#,
                    tx = x + 12.0,
                    dy = y + 44.0,
                    sec = pal.text_secondary
                );
            }
        }
        ElementKind::SketchGroup => {
            let tab_w = (w * 0.36).clamp(110.0, 210.0);
            let _ = writeln!(
                svg,
                r#"<rect x="{x}" y="{y}" width="{tab_w}" height="22" rx="4" fill="{bg}" fill-opacity="0.7" stroke="{border}" stroke-width="1.2" stroke-dasharray="5 3" />
<rect x="{x}" y="{by}" width="{w}" height="{bh}" rx="6" fill="{bg}" fill-opacity="0.28" stroke="{border}" stroke-width="1.2" stroke-dasharray="5 3" />
<text x="{tx}" y="{ty}" fill="{sec}" font-family="'Oswald', sans-serif" font-size="12" font-weight="600">{name}</text>"#,
                bg = pal.card_bot,
                border = pal.card_border,
                by = y + 20.0,
                bh = (h - 20.0).max(24.0),
                tx = x + 10.0,
                ty = y + 15.0,
                sec = pal.text_secondary
            );
        }
    }
}

fn archi_layer_accent(layer: ArchiLayer) -> &'static str {
    match layer {
        ArchiLayer::Strategy => "#F59E0B",
        ArchiLayer::Business => "#EAB308",
        ArchiLayer::Application => "#38BDF8",
        ArchiLayer::Technology => "#34D399",
        ArchiLayer::Physical => "#10B981",
        ArchiLayer::Motivation => "#A78BFA",
        ArchiLayer::Implementation => "#FB7185",
        ArchiLayer::Other => "#94A3B8",
    }
}

fn archi_layer_classic_fill(concept: ArchiConcept) -> &'static str {
    match concept {
        ArchiConcept::Grouping => "#F8FAFC",
        ArchiConcept::Location => "#FFB973",
        _ => match concept.layer() {
            ArchiLayer::Strategy => "#F5DEAA",
            ArchiLayer::Business => "#FFFFB5",
            ArchiLayer::Application => "#B5FFFF",
            ArchiLayer::Technology => "#C9E7B7",
            ArchiLayer::Physical => "#B8E3A3",
            ArchiLayer::Motivation => "#CCCCFF",
            ArchiLayer::Implementation => "#FFE0E0",
            ArchiLayer::Other => "#E2E8F0",
        },
    }
}

#[allow(clippy::too_many_arguments)]
fn render_archimate_node_svg(
    svg: &mut String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    name: &str,
    el: &Element,
    concept: ArchiConcept,
    pal: &Palette,
    theme: SvgTheme,
) {
    if matches!(concept, ArchiConcept::AndJunction | ArchiConcept::OrJunction) {
        let cx = x + w * 0.5;
        let cy = y + h * 0.5;
        let r = (w.min(h) * 0.42).max(8.0);
        let fill = if concept == ArchiConcept::AndJunction {
            pal.text_primary
        } else {
            pal.bg
        };
        let _ = writeln!(
            svg,
            r#"<circle cx="{cx}" cy="{cy}" r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="2" />"#,
            stroke = pal.text_primary
        );
        return;
    }

    let accent = archi_layer_accent(concept.layer());
    let classic = theme == SvgTheme::PrintLight;
    let fill = if classic {
        archi_layer_classic_fill(concept)
    } else {
        "url(#nodusCardGrad)"
    };
    let fg = if classic { "#0F172A" } else { pal.text_primary };
    let sec = if classic { "#334155" } else { pal.text_muted };
    let stroke = if classic { "#334155" } else { accent };
    let aspect = concept.aspect();

    if concept == ArchiConcept::Grouping {
        let tab_w = (w * 0.42).clamp(110.0, 220.0);
        let _ = writeln!(
            svg,
            r#"<rect x="{x}" y="{y}" width="{tab_w}" height="22" fill="{fill}" fill-opacity="0.72" stroke="{stroke}" stroke-width="1.4" stroke-dasharray="5 3" />
<rect x="{x}" y="{by}" width="{w}" height="{bh}" fill="{fill}" fill-opacity="0.45" stroke="{stroke}" stroke-width="1.4" stroke-dasharray="5 3" />
<text x="{tx}" y="{ty}" fill="{fg}" font-family="'Oswald', sans-serif" font-size="13" font-weight="600">{name}</text>"#,
            by = y + 22.0,
            bh = (h - 22.0).max(24.0),
            tx = x + 10.0,
            ty = y + 15.0
        );
        return;
    }

    if concept == ArchiConcept::Meaning {
        let cloud_d = ep_goal_cloud_path(x, y, w, h);
        let _ = writeln!(
            svg,
            r#"<path d="{cloud_d}" fill="{fill}" stroke="{stroke}" stroke-width="1.4" />"#
        );
    } else if concept == ArchiConcept::Value {
        let cx = x + w * 0.5;
        let cy = y + h * 0.5;
        let _ = writeln!(
            svg,
            r#"<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{fill}" stroke="{stroke}" stroke-width="1.4" />"#,
            rx = w * 0.5,
            ry = h * 0.5
        );
    } else if matches!(concept, ArchiConcept::Representation | ArchiConcept::Deliverable) {
        let wave_y = y + h - 8.0;
        let _ = writeln!(
            svg,
            r#"<path d="M {x} {y} L {x2} {y} L {x2} {wy} Q {q1x} {q1y} {mx} {wy} T {x} {wy} Z" fill="{fill}" stroke="{stroke}" stroke-width="1.4" />"#,
            x2 = x + w,
            wy = wave_y,
            q1x = x + w * 0.75,
            q1y = wave_y + 8.0,
            mx = x + w * 0.5
        );
    } else if concept == ArchiConcept::Artifact {
        let fold = 12.0;
        let pts = format!(
            "{x},{y} {fx},{y} {x2},{fy} {x2},{y2} {x},{y2}",
            fx = x + w - fold,
            x2 = x + w,
            fy = y + fold,
            y2 = y + h
        );
        let _ = writeln!(
            svg,
            r#"<polygon points="{pts}" fill="{fill}" stroke="{stroke}" stroke-width="1.4" />
<polyline points="{fx},{y} {fx},{fy} {x2},{fy}" fill="none" stroke="{stroke}" stroke-width="1.1" />"#,
            fx = x + w - fold,
            fy = y + fold,
            x2 = x + w
        );
    } else if matches!(concept, ArchiConcept::Node | ArchiConcept::Device) {
        let d = 7.0;
        let pts = format!(
            "{x},{yd} {xd},{y} {x2},{y} {x2},{y2d} {x2d},{y2} {x},{y2}",
            yd = y + d,
            xd = x + d,
            x2 = x + w,
            y2d = y + h - d,
            x2d = x + w - d,
            y2 = y + h
        );
        let _ = writeln!(
            svg,
            r#"<polygon points="{pts}" fill="{fill}" stroke="{stroke}" stroke-width="1.4" />
<polyline points="{x},{yd} {x2d},{yd} {x2},{y} M {x2d},{yd} L {x2d},{y2}" fill="none" stroke="{stroke}" stroke-width="1" />"#,
            yd = y + d,
            x2 = x + w,
            x2d = x + w - d,
            y2 = y + h
        );
    } else if aspect == ArchiAspect::Motivation {
        let c = 8.0;
        let pts = format!(
            "{x0},{y} {x1},{y} {x2},{y1} {x2},{y2} {x1},{y3} {x0},{y3} {x},{y2} {x},{y1}",
            x0 = x + c,
            x1 = x + w - c,
            x2 = x + w,
            y1 = y + c,
            y2 = y + h - c,
            y3 = y + h
        );
        let _ = writeln!(
            svg,
            r#"<polygon points="{pts}" fill="{fill}" stroke="{stroke}" stroke-width="1.4" />"#,
        );
    } else {
        let rx = if matches!(
            concept,
            ArchiConcept::BusinessService
                | ArchiConcept::ApplicationService
                | ArchiConcept::TechnologyService
        ) {
            (h * 0.45).min(22.0)
        } else if matches!(aspect, ArchiAspect::Behavior) {
            10.0
        } else {
            1.5
        };
        let fill_op = if concept.is_container_like() && !classic {
            "0.78"
        } else {
            "1"
        };
        let _ = writeln!(
            svg,
            r#"<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" fill-opacity="{fill_op}" stroke="{stroke}" stroke-width="1.4" />"#,
        );
        if matches!(
            concept,
            ArchiConcept::BusinessObject | ArchiConcept::DataObject
        ) {
            let _ = writeln!(
                svg,
                r#"<line x1="{x}" y1="{by}" x2="{x2}" y2="{by}" stroke="{stroke}" stroke-width="1" />"#,
                by = y + 11.0,
                x2 = x + w
            );
        } else if concept == ArchiConcept::Contract {
            let _ = writeln!(
                svg,
                r#"<line x1="{x}" y1="{t}" x2="{x2}" y2="{t}" stroke="{stroke}" stroke-width="1" />
<line x1="{x}" y1="{b}" x2="{x2}" y2="{b}" stroke="{stroke}" stroke-width="1" />"#,
                t = y + 10.0,
                b = y + h - 10.0,
                x2 = x + w
            );
        } else if concept == ArchiConcept::Product {
            let _ = writeln!(
                svg,
                r#"<polyline points="{x},{by} {mx},{by} {mx},{y}" fill="none" stroke="{stroke}" stroke-width="1" />"#,
                by = y + 10.0,
                mx = x + w * 0.5
            );
        }
    }

    let custom_stereo = el
        .stereotype
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let is_hdr = concept.is_container_like() && (w >= 230.0 || h >= 120.0);
    let tx = if is_hdr { x + 12.0 } else { x + w * 0.5 };
    let anchor = if is_hdr { "start" } else { "middle" };

    if let Some(st) = custom_stereo {
        let st_esc = esc(st);
        let sy = if is_hdr { y + 18.0 } else { y + h * 0.5 - 6.0 };
        let ny = if is_hdr { y + 34.0 } else { y + h * 0.5 + 14.0 };
        let _ = writeln!(
            svg,
            r#"<text x="{tx}" y="{sy}" text-anchor="{anchor}" fill="{sec}" font-family="'Roboto Condensed', sans-serif" font-size="10">&lt;&lt;{st_esc}&gt;&gt;</text>
<text x="{tx}" y="{ny}" text-anchor="{anchor}" fill="{fg}" font-family="'Oswald', sans-serif" font-size="13.5" font-weight="600">{name}</text>"#
        );
    } else {
        let ny = if is_hdr { y + 26.0 } else { y + h * 0.5 + 5.0 };
        let _ = writeln!(
            svg,
            r#"<text x="{tx}" y="{ny}" text-anchor="{anchor}" fill="{fg}" font-family="'Oswald', sans-serif" font-size="13.5" font-weight="600">{name}</text>"#
        );
    }
}

fn ep_goal_cloud_path(x: f64, y: f64, w: f64, h: f64) -> String {
    const START: (f64, f64) = (0.1184, 0.3224);
    const SEGMENTS: [(f64, f64, f64, f64, f64, f64); 8] = [
        (0.0814, 0.1755, 0.2171, 0.0832, 0.3304, 0.1782),
        (0.3914, -0.0327, 0.6086, -0.0327, 0.6696, 0.1782),
        (0.7829, 0.0832, 0.9186, 0.1755, 0.8816, 0.3224),
        (1.0195, 0.3864, 1.0195, 0.6136, 0.8816, 0.6776),
        (0.9186, 0.8245, 0.7829, 0.9168, 0.6696, 0.8218),
        (0.6086, 1.0327, 0.3914, 1.0327, 0.3304, 0.8218),
        (0.2171, 0.9168, 0.0814, 0.8245, 0.1184, 0.6776),
        (-0.0195, 0.6136, -0.0195, 0.3864, 0.1184, 0.3224),
    ];
    let mut d = format!("M {:.2} {:.2}", x + START.0 * w, y + START.1 * h);
    for (c1x, c1y, c2x, c2y, ex, ey) in SEGMENTS {
        let _ = write!(
            d,
            " C {:.2} {:.2}, {:.2} {:.2}, {:.2} {:.2}",
            x + c1x * w,
            y + c1y * h,
            x + c2x * w,
            y + c2y * h,
            x + ex * w,
            y + ey * h
        );
    }
    d.push_str(" Z");
    d
}

fn render_edge_svg(
    svg: &mut String,
    diag: &Diagram,
    edge: &crate::diagram::DiagramEdge,
    rel: &Relation,
    node_by_el: &BTreeMap<Uuid, &DiagramNode>,
    pal: &Palette,
) {
    let Some(src) = node_by_el.get(&rel.source_id) else {
        return;
    };
    let Some(dst) = node_by_el.get(&rel.target_id) else {
        return;
    };

    let (pts, p_end, prev) = if diag.kind == DiagramKind::Sequence || rel.kind.is_sequence_message()
    {
        let y = edge.y_position.unwrap_or(src.y + 80.0);
        let x1 = src.x + src.width * 0.5;
        let x2 = dst.x + dst.width * 0.5;
        let p1 = Point { x: x1, y };
        let p2 = Point { x: x2, y };
        (vec![p1, p2], p2, p1)
    } else {
        let pts = compute_edge_points(src, dst, edge.source_port, edge.target_port, edge.routing, &edge.waypoints);
        let p_end = *pts.last().unwrap_or(&Point { x: dst.x, y: dst.y });
        let prev = if pts.len() >= 2 {
            pts[pts.len() - 2]
        } else {
            Point {
                x: src.x + src.width * 0.5,
                y: src.y + src.height * 0.5,
            }
        };
        (pts, p_end, prev)
    };

    let dotted = rel.kind == RelationKind::ArchiAccess;
    let dashed = matches!(
        rel.kind,
        RelationKind::Realization
            | RelationKind::Dependency
            | RelationKind::NoteLink
            | RelationKind::Include
            | RelationKind::Extend
            | RelationKind::ReturnMessage
            | RelationKind::ObjectFlow
            | RelationKind::MessageFlow
            | RelationKind::DataAssociation
            | RelationKind::EpAchieve
            | RelationKind::ArchiRealization
            | RelationKind::ArchiFlow
            | RelationKind::ArchiInfluence
    );
    let dash_attr = if dotted {
        r#" stroke-dasharray="2 3""#
    } else if dashed {
        r#" stroke-dasharray="5 4""#
    } else {
        ""
    };
    let path_d = build_rounded_polyline(&pts, 6.0);
    let stroke = if rel.kind.is_sequence_message() {
        pal.text_secondary
    } else {
        pal.edge_stroke
    };

    let _ = writeln!(
        svg,
        r#"<path d="{path_d}" fill="none" stroke="{stroke}" stroke-width="1.6"{dash_attr} />"#
    );

    // Draw target arrowhead
    draw_arrowhead_svg(svg, prev, p_end, rel, stroke, pal);

    // Draw source diamond for Aggregation / Composition
    if matches!(
        rel.kind,
        RelationKind::Aggregation
            | RelationKind::Composition
            | RelationKind::ArchiAggregation
            | RelationKind::ArchiComposition
    ) && pts.len() >= 2
    {
        draw_diamond_svg(
            svg,
            pts[0],
            pts[1],
            matches!(
                rel.kind,
                RelationKind::Composition | RelationKind::ArchiComposition
            ),
            stroke,
            pal,
        );
    } else if rel.kind == RelationKind::ArchiAssignment && pts.len() >= 2 {
        let _ = writeln!(
            svg,
            r#"<circle cx="{cx}" cy="{cy}" r="3.5" fill="{stroke}" />"#,
            cx = pts[0].x,
            cy = pts[0].y
        );
    } else if rel.kind == RelationKind::ArchiAccess
        && matches!(
            rel.access_type,
            Some(crate::archimate::ArchiAccessType::ReadWrite)
        )
        && pts.len() >= 2
    {
        draw_open_arrow_svg(svg, pts[1], pts[0], stroke);
    }

    // Label at midpoint
    if let Some(lbl) = &rel.label {
        if !lbl.is_empty() {
            let mid = polyline_midpoint(&pts);
            let esc_lbl = esc(lbl);
            let lw = (lbl.len() as f64) * 6.8 + 12.0;
            let _ = writeln!(
                svg,
                r#"<rect x="{rx}" y="{ry}" width="{lw}" height="18" rx="4" fill="{lbg}" fill-opacity="0.9" />
<text x="{mx}" y="{my}" text-anchor="middle" fill="{sec}" font-family="'Roboto Condensed', sans-serif" font-size="11">{esc_lbl}</text>"#,
                rx = mid.x - lw * 0.5,
                ry = mid.y - 12.0,
                lbg = pal.label_bg,
                mx = mid.x,
                my = mid.y + 1.0,
                sec = pal.text_secondary
            );
        }
    }
}

fn compute_edge_points(
    src: &DiagramNode,
    dst: &DiagramNode,
    sp: PortSide,
    tp: PortSide,
    routing: EdgeRouting,
    waypoints: &[Point],
) -> Vec<Point> {
    if !waypoints.is_empty() {
        let mut pts = Vec::with_capacity(waypoints.len() + 2);
        pts.push(port_point(src, auto_port(src, dst, sp)));
        pts.extend_from_slice(waypoints);
        pts.push(port_point(dst, auto_port(dst, src, tp)));
        return pts;
    }

    let s_side = auto_port(src, dst, sp);
    let t_side = auto_port(dst, src, tp);
    let p1 = port_point(src, s_side);
    let p2 = port_point(dst, t_side);

    if routing == EdgeRouting::Straight {
        return vec![p1, p2];
    }

    if (p1.x - p2.x).abs() < 4.0 || (p1.y - p2.y).abs() < 4.0 {
        return vec![p1, p2];
    }

    match (s_side, t_side) {
        (PortSide::Left | PortSide::Right, PortSide::Left | PortSide::Right) => {
            let mid_x = (p1.x + p2.x) * 0.5;
            vec![p1, Point { x: mid_x, y: p1.y }, Point { x: mid_x, y: p2.y }, p2]
        }
        (PortSide::Top | PortSide::Bottom, PortSide::Top | PortSide::Bottom) => {
            let mid_y = (p1.y + p2.y) * 0.5;
            vec![p1, Point { x: p1.x, y: mid_y }, Point { x: p2.x, y: mid_y }, p2]
        }
        (PortSide::Left | PortSide::Right, PortSide::Top | PortSide::Bottom) => {
            vec![p1, Point { x: p2.x, y: p1.y }, p2]
        }
        _ => vec![p1, Point { x: p1.x, y: p2.y }, p2],
    }
}

fn auto_port(from: &DiagramNode, to: &DiagramNode, explicit: PortSide) -> PortSide {
    if explicit != PortSide::Auto {
        return explicit;
    }
    let dx = (to.x + to.width * 0.5) - (from.x + from.width * 0.5);
    let dy = (to.y + to.height * 0.5) - (from.y + from.height * 0.5);
    if dx.abs() >= dy.abs() {
        if dx >= 0.0 {
            PortSide::Right
        } else {
            PortSide::Left
        }
    } else if dy >= 0.0 {
        PortSide::Bottom
    } else {
        PortSide::Top
    }
}

fn port_point(node: &DiagramNode, side: PortSide) -> Point {
    match side {
        PortSide::Top => Point {
            x: node.x + node.width * 0.5,
            y: node.y,
        },
        PortSide::Right | PortSide::Auto => Point {
            x: node.x + node.width,
            y: node.y + node.height * 0.5,
        },
        PortSide::Bottom => Point {
            x: node.x + node.width * 0.5,
            y: node.y + node.height,
        },
        PortSide::Left => Point {
            x: node.x,
            y: node.y + node.height * 0.5,
        },
    }
}

fn build_rounded_polyline(pts: &[Point], radius: f64) -> String {
    if pts.is_empty() {
        return String::new();
    }
    if pts.len() == 1 {
        return format!("M {} {}", pts[0].x, pts[0].y);
    }
    let mut d = format!("M {} {}", pts[0].x, pts[0].y);
    for i in 1..pts.len() - 1 {
        let p0 = pts[i - 1];
        let p1 = pts[i];
        let p2 = pts[i + 1];
        let d1 = ((p1.x - p0.x).hypot(p1.y - p0.y)).max(1.0);
        let d2 = ((p2.x - p1.x).hypot(p2.y - p1.y)).max(1.0);
        let r = radius.min(d1 * 0.4).min(d2 * 0.4);
        let ax = p1.x - ((p1.x - p0.x) / d1) * r;
        let ay = p1.y - ((p1.y - p0.y) / d1) * r;
        let bx = p1.x + ((p2.x - p1.x) / d2) * r;
        let by = p1.y + ((p2.y - p1.y) / d2) * r;
        let _ = write!(d, " L {ax:.2} {ay:.2} Q {:.2} {:.2} {bx:.2} {by:.2}", p1.x, p1.y);
    }
    let last = pts[pts.len() - 1];
    let _ = write!(d, " L {:.2} {:.2}", last.x, last.y);
    d
}

fn draw_open_arrow_svg(svg: &mut String, from: Point, tip: Point, stroke: &str) {
    let angle = (tip.y - from.y).atan2(tip.x - from.x);
    let len = 9.0;
    let spread = 0.45;
    let p1x = tip.x - len * (angle - spread).cos();
    let p1y = tip.y - len * (angle - spread).sin();
    let p2x = tip.x - len * (angle + spread).cos();
    let p2y = tip.y - len * (angle + spread).sin();
    let _ = writeln!(
        svg,
        r#"<polyline points="{p1x},{p1y} {tx},{ty} {p2x},{p2y}" fill="none" stroke="{stroke}" stroke-width="1.6" />"#,
        tx = tip.x,
        ty = tip.y
    );
}

fn draw_arrowhead_svg(
    svg: &mut String,
    from: Point,
    tip: Point,
    rel: &Relation,
    stroke: &str,
    pal: &Palette,
) {
    let kind = rel.kind;
    if matches!(
        kind,
        RelationKind::Association
            | RelationKind::Aggregation
            | RelationKind::Composition
            | RelationKind::NoteLink
            | RelationKind::ArchiAggregation
            | RelationKind::ArchiComposition
    ) {
        return;
    }
    if kind == RelationKind::ArchiAssociation {
        if rel.is_directed {
            let angle = (tip.y - from.y).atan2(tip.x - from.x);
            let len = 9.0;
            let spread = 0.45;
            let p1x = tip.x - len * (angle - spread).cos();
            let p1y = tip.y - len * (angle - spread).sin();
            let _ = writeln!(
                svg,
                r#"<polyline points="{p1x},{p1y} {tx},{ty}" fill="none" stroke="{stroke}" stroke-width="1.6" />"#,
                tx = tip.x,
                ty = tip.y
            );
        }
        return;
    }
    if kind == RelationKind::ArchiAccess {
        if matches!(
            rel.access_type,
            None | Some(crate::archimate::ArchiAccessType::Write)
                | Some(crate::archimate::ArchiAccessType::ReadWrite)
        ) {
            draw_open_arrow_svg(svg, from, tip, stroke);
        }
        return;
    }
    let angle = (tip.y - from.y).atan2(tip.x - from.x);
    let len = 10.0;
    let spread = 0.45;
    let p1x = tip.x - len * (angle - spread).cos();
    let p1y = tip.y - len * (angle - spread).sin();
    let p2x = tip.x - len * (angle + spread).cos();
    let p2y = tip.y - len * (angle + spread).sin();

    match kind {
        RelationKind::Generalization
        | RelationKind::Realization
        | RelationKind::ArchiRealization
        | RelationKind::ArchiSpecialization => {
            let _ = writeln!(
                svg,
                r#"<polygon points="{tx},{ty} {p1x},{p1y} {p2x},{p2y}" fill="{bg}" stroke="{stroke}" stroke-width="1.6" />"#,
                tx = tip.x,
                ty = tip.y,
                bg = pal.bg
            );
        }
        RelationKind::SyncMessage
        | RelationKind::SequenceFlow
        | RelationKind::EpInput
        | RelationKind::EpOutput
        | RelationKind::EpControl
        | RelationKind::EpSupply
        | RelationKind::ArchiAssignment
        | RelationKind::ArchiTriggering
        | RelationKind::ArchiFlow => {
            let _ = writeln!(
                svg,
                r#"<polygon points="{tx},{ty} {p1x},{p1y} {p2x},{p2y}" fill="{stroke}" />"#,
                tx = tip.x,
                ty = tip.y
            );
        }
        _ => {
            draw_open_arrow_svg(svg, from, tip, stroke);
        }
    }
}

fn draw_diamond_svg(
    svg: &mut String,
    base: Point,
    next: Point,
    filled: bool,
    stroke: &str,
    pal: &Palette,
) {
    let angle = (next.y - base.y).atan2(next.x - base.x);
    let d = 7.0;
    let w = 4.5;
    let tip = Point {
        x: base.x + d * 2.0 * angle.cos(),
        y: base.y + d * 2.0 * angle.sin(),
    };
    let mid = Point {
        x: base.x + d * angle.cos(),
        y: base.y + d * angle.sin(),
    };
    let nx = -angle.sin() * w;
    let ny = angle.cos() * w;
    let fill = if filled { stroke } else { pal.bg };
    let _ = writeln!(
        svg,
        r#"<polygon points="{bx},{by} {lx},{ly} {tx},{ty} {rx},{ry}" fill="{fill}" stroke="{stroke}" stroke-width="1.5" />"#,
        bx = base.x,
        by = base.y,
        lx = mid.x + nx,
        ly = mid.y + ny,
        tx = tip.x,
        ty = tip.y,
        rx = mid.x - nx,
        ry = mid.y - ny
    );
}

fn polyline_midpoint(pts: &[Point]) -> Point {
    if pts.is_empty() {
        return Point { x: 0.0, y: 0.0 };
    }
    if pts.len() == 1 {
        return pts[0];
    }
    let idx = pts.len() / 2;
    let a = pts[idx - 1];
    let b = pts[idx];
    Point {
        x: (a.x + b.x) * 0.5,
        y: (a.y + b.y) * 0.5,
    }
}

fn vis_color(v: Visibility, pal: &Palette) -> &'static str {
    match v {
        Visibility::Public => pal.emerald,
        Visibility::Private => pal.coral,
        Visibility::Protected => pal.amber,
        Visibility::Package => pal.cyan,
    }
}

fn esc(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
