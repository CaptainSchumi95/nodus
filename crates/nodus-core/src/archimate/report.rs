use std::fmt::Write as _;

use crate::diagram::DiagramKind;
use crate::export::{export_svg, SvgTheme};
use crate::model::{ElementKind, Project};
use crate::Result;

use super::{ArchiLayer, ArchiRelationKind};

fn html_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(ch),
        }
    }
    out
}

/// Generates a standalone single-file HTML architecture dossier with embedded SVG diagrams.
pub fn export_archimate_html_report(project: &Project) -> Result<String> {
    let mut html = String::new();
    let archi_els: Vec<_> = project
        .elements
        .values()
        .filter(|e| matches!(e.kind, ElementKind::ArchiMate { .. }))
        .collect();
    let archi_rels: Vec<_> = project
        .relations
        .values()
        .filter(|r| ArchiRelationKind::from_relation_kind(r.kind).is_some())
        .collect();
    let views: Vec<_> = project
        .diagrams
        .values()
        .filter(|d| matches!(d.kind, DiagramKind::ArchiMateView | DiagramKind::ArchiMateSketch))
        .collect();

    let _ = writeln!(
        html,
        r#"<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{} — Nodus ArchiMate Report</title>
<style>
  body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; background: #f8fafc; color: #0f172a; line-height: 1.5; }}
  .wrap {{ max-width: 1120px; margin: 0 auto; padding: 32px 24px; }}
  header {{ border-bottom: 2px solid #cbd5e1; padding-bottom: 16px; margin-bottom: 24px; }}
  h1 {{ margin: 0 0 6px; font-size: 26px; }}
  .meta {{ color: #475569; font-size: 13px; }}
  .stats {{ display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin: 20px 0 28px; }}
  .stat {{ background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; }}
  .stat b {{ display: block; font-size: 22px; color: #1d4ed8; }}
  .stat span {{ font-size: 12px; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em; }}
  .view-card {{ background: #ffffff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 16px; margin-bottom: 20px; }}
  .view-card svg {{ width: 100%; height: auto; max-height: 520px; border: 1px solid #e2e8f0; border-radius: 6px; }}
  table {{ width: 100%; border-collapse: collapse; background: #ffffff; border: 1px solid #e2e8f0; margin: 12px 0 24px; font-size: 13px; }}
  th, td {{ text-align: left; padding: 8px 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }}
  th {{ background: #f1f5f9; font-weight: 600; }}
  .badge {{ display: inline-block; padding: 2px 7px; border-radius: 999px; background: #e2e8f0; font-size: 11px; font-weight: 600; }}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>{}</h1>
    <div class="meta">Version {} · Nodus ArchiMate 3.2 Architecture Report</div>
    {}
  </header>
  <section class="stats">
    <div class="stat"><b>{}</b><span>Views</span></div>
    <div class="stat"><b>{}</b><span>Elements</span></div>
    <div class="stat"><b>{}</b><span>Relationships</span></div>
    <div class="stat"><b>{}</b><span>Layers Used</span></div>
  </section>"#,
        html_escape(&project.name),
        html_escape(&project.name),
        html_escape(&project.version),
        if project.description.trim().is_empty() {
            String::new()
        } else {
            format!("<p>{}</p>", html_escape(&project.description))
        },
        views.len(),
        archi_els.len(),
        archi_rels.len(),
        ArchiLayer::ALL
            .iter()
            .filter(|&&l| archi_els.iter().any(|e| matches!(e.kind, ElementKind::ArchiMate { concept } if concept.layer() == l)))
            .count()
    );

    if !views.is_empty() {
        let _ = writeln!(html, "  <h2>Architecture Views</h2>");
        for diag in &views {
            let vp = diag.viewpoint.map(|v| v.label()).unwrap_or("Total");
            let svg = export_svg(project, diag.id, SvgTheme::PrintLight).unwrap_or_default();
            let _ = writeln!(
                html,
                r#"  <div class="view-card">
    <h3>{} <span class="badge">{}</span></h3>
    {svg}
  </div>"#,
                html_escape(&diag.name),
                html_escape(vp)
            );
        }
    }

    let _ = writeln!(html, "  <h2>Elements Catalog</h2>");
    for &layer in ArchiLayer::ALL {
        let mut layer_els: Vec<_> = archi_els
            .iter()
            .copied()
            .filter(|e| matches!(e.kind, ElementKind::ArchiMate { concept } if concept.layer() == layer))
            .collect();
        if layer_els.is_empty() {
            continue;
        }
        layer_els.sort_by(|a, b| a.name.cmp(&b.name));
        let _ = writeln!(html, "  <h3>{} ({})</h3>", layer.label(), layer_els.len());
        let _ = writeln!(
            html,
            "  <table><thead><tr><th>Name</th><th>Concept</th><th>Documentation &amp; Properties</th></tr></thead><tbody>"
        );
        for el in layer_els {
            let concept_lbl = match el.kind {
                ElementKind::ArchiMate { concept } => concept.label(),
                _ => el.kind.label(),
            };
            let st = el
                .stereotype
                .as_deref()
                .map(|s| format!(" &lt;&lt;{}&gt;&gt;", html_escape(s)))
                .unwrap_or_default();
            let mut details = html_escape(&el.documentation);
            if !el.tags.is_empty() {
                let props: Vec<String> = el
                    .tags
                    .iter()
                    .map(|(k, v)| format!("<code>{}: {}</code>", html_escape(k), html_escape(v)))
                    .collect();
                if !details.is_empty() {
                    details.push_str("<br/>");
                }
                details.push_str(&props.join(" · "));
            }
            let _ = writeln!(
                html,
                "    <tr><td><b>{}</b>{st}</td><td><span class=\"badge\">{}</span></td><td>{details}</td></tr>",
                html_escape(&el.name),
                html_escape(concept_lbl)
            );
        }
        let _ = writeln!(html, "  </tbody></table>");
    }

    let _ = writeln!(html, "  <h2>Relationships ({})</h2>", archi_rels.len());
    let _ = writeln!(
        html,
        "  <table><thead><tr><th>Source</th><th>Relationship</th><th>Target</th><th>Label / Details</th></tr></thead><tbody>"
    );
    for rel in &archi_rels {
        let src_name = project
            .elements
            .get(&rel.source_id)
            .map(|e| e.name.as_str())
            .unwrap_or("?");
        let dst_name = project
            .elements
            .get(&rel.target_id)
            .map(|e| e.name.as_str())
            .unwrap_or("?");
        let mut extra = rel.label.clone().unwrap_or_default();
        if let Some(at) = rel.access_type {
            if !extra.is_empty() {
                extra.push_str(" · ");
            }
            extra.push_str(at.as_exchange_str());
        }
        if let Some(st) = &rel.influence_strength {
            if !extra.is_empty() {
                extra.push(' ');
            }
            extra.push_str(st);
        }
        let _ = writeln!(
            html,
            "    <tr><td>{}</td><td><span class=\"badge\">{}</span></td><td>{}</td><td>{}</td></tr>",
            html_escape(src_name),
            html_escape(rel.kind.label()),
            html_escape(dst_name),
            html_escape(&extra)
        );
    }
    let _ = writeln!(html, "  </tbody></table>\n</div>\n</body>\n</html>");
    Ok(html)
}

/// Generates a clean Markdown architecture dossier for an ArchiMate model.
pub fn export_archimate_markdown_report(project: &Project) -> Result<String> {
    let mut md = String::new();
    let _ = writeln!(md, "# {} (v{})\n", project.name, project.version);
    if !project.description.trim().is_empty() {
        let _ = writeln!(md, "{}\n", project.description.trim());
    }

    let _ = writeln!(md, "## Views\n");
    for diag in project.diagrams.values() {
        if !matches!(
            diag.kind,
            DiagramKind::ArchiMateView | DiagramKind::ArchiMateSketch
        ) {
            continue;
        }
        let vp = diag.viewpoint.map(|v| v.label()).unwrap_or("Total");
        let _ = writeln!(
            md,
            "- **{}** (`{}`) — {} nodes, {} connections",
            diag.name,
            vp,
            diag.nodes.len(),
            diag.edges.len()
        );
    }

    let _ = writeln!(md, "\n## Elements by Layer\n");
    for &layer in ArchiLayer::ALL {
        let mut els: Vec<_> = project
            .elements
            .values()
            .filter(|e| matches!(e.kind, ElementKind::ArchiMate { concept } if concept.layer() == layer))
            .collect();
        if els.is_empty() {
            continue;
        }
        els.sort_by(|a, b| a.name.cmp(&b.name));
        let _ = writeln!(md, "### {}\n", layer.label());
        let _ = writeln!(md, "| Element | Concept | Documentation |");
        let _ = writeln!(md, "| --- | --- | --- |");
        for el in els {
            let c_lbl = match el.kind {
                ElementKind::ArchiMate { concept } => concept.label(),
                _ => el.kind.label(),
            };
            let doc = el.documentation.replace('\n', " ");
            let _ = writeln!(md, "| {} | {} | {} |", el.name, c_lbl, doc);
        }
        let _ = writeln!(md);
    }

    let _ = writeln!(md, "## Relationships\n");
    let _ = writeln!(md, "| Source | Relation | Target | Label |");
    let _ = writeln!(md, "| --- | --- | --- | --- |");
    for rel in project.relations.values() {
        if ArchiRelationKind::from_relation_kind(rel.kind).is_none() {
            continue;
        }
        let src = project
            .elements
            .get(&rel.source_id)
            .map(|e| e.name.as_str())
            .unwrap_or("?");
        let dst = project
            .elements
            .get(&rel.target_id)
            .map(|e| e.name.as_str())
            .unwrap_or("?");
        let _ = writeln!(
            md,
            "| {} | {} | {} | {} |",
            src,
            rel.kind.label(),
            dst,
            rel.label.as_deref().unwrap_or("")
        );
    }
    Ok(md)
}
