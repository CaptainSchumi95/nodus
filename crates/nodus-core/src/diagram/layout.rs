use std::collections::{BTreeMap, BTreeSet, VecDeque};

use uuid::Uuid;

use crate::diagram::{estimate_node_size, DiagramKind, DiagramNode};
use crate::model::{ElementKind, EpResourceKind, Project, RelationKind};
use crate::{NodusError, Result};

/// Performs clean, overlap-free auto-layout for any diagram kind while respecting pinned nodes.
/// Returns the number of nodes repositioned.
pub fn auto_layout(project: &mut Project, diagram_id: Uuid, keep_pinned: bool) -> Result<usize> {
    let kind = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?
        .kind;

    match kind {
        DiagramKind::Class | DiagramKind::Component => {
            layout_class_diagram(project, diagram_id, keep_pinned)
        }
        DiagramKind::UseCase => layout_use_case_diagram(project, diagram_id, keep_pinned),
        DiagramKind::Sequence => layout_sequence_diagram(project, diagram_id, keep_pinned),
        DiagramKind::Bpmn | DiagramKind::Activity | DiagramKind::StateMachine => {
            layout_bpmn_diagram(project, diagram_id, keep_pinned)
        }
        DiagramKind::ErikssonPenker => layout_ep_diagram(project, diagram_id, keep_pinned),
        DiagramKind::ArchiMateView | DiagramKind::ArchiMateSketch => {
            layout_archimate_view(project, diagram_id, keep_pinned)
        }
    }
}

fn layout_class_diagram(project: &mut Project, diagram_id: Uuid, keep_pinned: bool) -> Result<usize> {
    let diagram = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?
        .clone();

    let node_ids: BTreeSet<Uuid> = diagram.nodes.iter().map(|n| n.element_id).collect();
    let mut in_deg: BTreeMap<Uuid, usize> = node_ids.iter().map(|&id| (id, 0)).collect();
    let mut adj: BTreeMap<Uuid, Vec<Uuid>> = BTreeMap::new();

    for edge in &diagram.edges {
        if let Some(rel) = project.relations.get(&edge.relation_id) {
            if node_ids.contains(&rel.source_id)
                && node_ids.contains(&rel.target_id)
                && rel.source_id != rel.target_id
            {
                // For inheritance/realization, parent sits above child.
                let (u, v) = match rel.kind {
                    RelationKind::Generalization | RelationKind::Realization => {
                        (rel.target_id, rel.source_id)
                    }
                    _ => (rel.source_id, rel.target_id),
                };
                adj.entry(u).or_default().push(v);
                *in_deg.entry(v).or_insert(0) += 1;
            }
        }
    }

    // Kahn's topological layering with cycle fallback
    let mut rank: BTreeMap<Uuid, usize> = BTreeMap::new();
    let mut queue = VecDeque::new();
    for (&id, &deg) in &in_deg {
        if deg == 0 {
            rank.insert(id, 0);
            queue.push_back(id);
        }
    }
    if queue.is_empty() && !node_ids.is_empty() {
        if let Some(&first) = node_ids.iter().next() {
            rank.insert(first, 0);
            queue.push_back(first);
        }
    }
    let mut visited = BTreeSet::new();
    while let Some(u) = queue.pop_front() {
        if !visited.insert(u) {
            continue;
        }
        let u_rank = rank.get(&u).copied().unwrap_or(0);
        for &v in adj.get(&u).into_iter().flatten() {
            if !visited.contains(&v) {
                let entry = rank.entry(v).or_insert(0);
                *entry = (*entry).max(u_rank + 1);
                if let Some(d) = in_deg.get_mut(&v) {
                    *d = d.saturating_sub(1);
                    if *d == 0 {
                        queue.push_back(v);
                    }
                }
            }
        }
    }
    // Assign any remaining cycle nodes
    let mut next_fallback = rank.values().copied().max().unwrap_or(0);
    for &id in &node_ids {
        rank.entry(id).or_insert_with(|| {
            let r = next_fallback;
            next_fallback = (next_fallback + 1) % 3;
            r
        });
    }

    let mut layers: BTreeMap<usize, Vec<Uuid>> = BTreeMap::new();
    for (&id, &r) in &rank {
        layers.entry(r).or_default().push(id);
    }

    let mut new_positions: BTreeMap<Uuid, (f64, f64, f64, f64)> = BTreeMap::new();
    let mut y_cursor = 80.0;
    for elems in layers.values() {
        let mut x_cursor = 80.0;
        let mut max_h = 120.0_f64;
        for &eid in elems {
            let (w, h) = project
                .elements
                .get(&eid)
                .map(estimate_node_size)
                .unwrap_or((220.0, 130.0));
            new_positions.insert(eid, (x_cursor, y_cursor, w, h));
            x_cursor += w + 76.0;
            max_h = max_h.max(h);
        }
        y_cursor += max_h + 76.0;
    }

    apply_positions(project, diagram_id, &new_positions, keep_pinned)
}

fn layout_use_case_diagram(
    project: &mut Project,
    diagram_id: Uuid,
    keep_pinned: bool,
) -> Result<usize> {
    let diagram = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?
        .clone();

    let mut actors = Vec::new();
    let mut use_cases = Vec::new();
    let mut boundaries = Vec::new();
    let mut notes = Vec::new();

    for node in &diagram.nodes {
        match project.elements.get(&node.element_id).map(|e| &e.kind) {
            Some(ElementKind::Actor) => actors.push(node.element_id),
            Some(ElementKind::UseCase { .. }) => use_cases.push(node.element_id),
            Some(ElementKind::SystemBoundary) => boundaries.push(node.element_id),
            _ => notes.push(node.element_id),
        }
    }

    let mut positions = BTreeMap::new();
    let mut uc_y = 120.0;
    let uc_x = 340.0;
    let cols = if use_cases.len() > 4 { 2 } else { 1 };
    let mut max_uc_y = uc_y;
    for (idx, &eid) in use_cases.iter().enumerate() {
        let col = idx % cols;
        let row = idx / cols;
        let (w, h) = project
            .elements
            .get(&eid)
            .map(estimate_node_size)
            .unwrap_or((180.0, 64.0));
        let x = uc_x + (col as f64) * 240.0;
        let y = uc_y + (row as f64) * 104.0;
        positions.insert(eid, (x, y, w, h));
        max_uc_y = max_uc_y.max(y + h);
    }

    for &bid in &boundaries {
        let bw = if cols > 1 { 510.0 } else { 300.0 };
        let bh = (max_uc_y - 60.0 + 48.0).max(320.0);
        positions.insert(bid, (280.0, 60.0, bw, bh));
    }

    for (idx, &aid) in actors.iter().enumerate() {
        let (w, h) = project
            .elements
            .get(&aid)
            .map(estimate_node_size)
            .unwrap_or((84.0, 112.0));
        let on_right = idx % 2 == 1 && actors.len() > 2;
        let x = if on_right { 860.0 } else { 90.0 };
        let y = 130.0 + ((idx / if actors.len() > 2 { 2 } else { 1 }) as f64) * 165.0;
        positions.insert(aid, (x, y, w, h));
    }

    uc_y = max_uc_y + 40.0;
    for &nid in &notes {
        let (w, h) = project
            .elements
            .get(&nid)
            .map(estimate_node_size)
            .unwrap_or((210.0, 90.0));
        positions.insert(nid, (90.0, uc_y, w, h));
        uc_y += h + 24.0;
    }

    apply_positions(project, diagram_id, &positions, keep_pinned)
}

fn layout_archimate_view(
    project: &mut Project,
    diagram_id: Uuid,
    keep_pinned: bool,
) -> Result<usize> {
    let diag = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?
        .clone();

    let node_ids_set: BTreeSet<Uuid> = diag.nodes.iter().map(|n| n.id).collect();
    let mut rows: BTreeMap<usize, Vec<(Uuid, f64, f64)>> = BTreeMap::new();

    for node in &diag.nodes {
        // Keep nested children relative to their parent container; only auto-arrange top-level nodes.
        if let Some(pid) = node.parent_node_id {
            if node_ids_set.contains(&pid) {
                continue;
            }
        }
        let el = project.elements.get(&node.element_id);
        let layer_idx = match el.map(|e| &e.kind) {
            Some(ElementKind::ArchiMate { concept }) => concept.layer().order(),
            _ => 8,
        };
        let (dw, dh) = el.map(estimate_node_size).unwrap_or((164.0, 62.0));
        let w = node.width.max(dw);
        let h = node.height.max(dh);
        rows.entry(layer_idx).or_default().push((node.element_id, w, h));
    }

    let mut positions: BTreeMap<Uuid, (f64, f64, f64, f64)> = BTreeMap::new();
    let mut y_cursor = 80.0;
    for elems in rows.values() {
        let mut x_cursor = 80.0;
        let mut max_h = 64.0_f64;
        for &(eid, w, h) in elems {
            positions.insert(eid, (x_cursor, y_cursor, w, h));
            x_cursor += w + 64.0;
            max_h = max_h.max(h);
        }
        y_cursor += max_h + 72.0;
    }

    apply_positions(project, diagram_id, &positions, keep_pinned)
}

fn layout_sequence_diagram(
    project: &mut Project,
    diagram_id: Uuid,
    keep_pinned: bool,
) -> Result<usize> {
    let diagram = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?
        .clone();

    let mut lifelines = Vec::new();
    let mut fragments = Vec::new();

    for node in &diagram.nodes {
        match project.elements.get(&node.element_id).map(|e| &e.kind) {
            Some(ElementKind::Lifeline { .. }) => lifelines.push(node.clone()),
            Some(ElementKind::CombinedFragment { .. }) => fragments.push(node.clone()),
            _ => {}
        }
    }
    lifelines.sort_by(|a, b| a.x.partial_cmp(&b.x).unwrap_or(std::cmp::Ordering::Equal));

    let mut positions = BTreeMap::new();
    let mut x_cursor = 110.0;
    for node in &lifelines {
        let (w, h) = project
            .elements
            .get(&node.element_id)
            .map(estimate_node_size)
            .unwrap_or((164.0, 48.0));
        positions.insert(node.element_id, (x_cursor, 68.0, w, h));
        x_cursor += w + 115.0;
    }

    // Sort sequence edges by order and assign clean vertical slots
    let mut seq_edges: Vec<(usize, i32, Uuid)> = diagram
        .edges
        .iter()
        .enumerate()
        .filter_map(|(idx, e)| {
            let rel = project.relations.get(&e.relation_id)?;
            if rel.kind.is_sequence_message() {
                Some((idx, rel.order, rel.id))
            } else {
                None
            }
        })
        .collect();
    seq_edges.sort_by_key(|&(_, ord, _)| ord);

    let msg_start_y = 164.0;
    let msg_step = 56.0;
    let mut msg_y_map: BTreeMap<Uuid, f64> = BTreeMap::new();
    let mut frag_ranges: BTreeMap<Uuid, (f64, f64)> = BTreeMap::new();

    for (slot, (_, _, rel_id)) in seq_edges.iter().enumerate() {
        let y = msg_start_y + (slot as f64) * msg_step;
        msg_y_map.insert(*rel_id, y);
        if let Some(rel) = project.relations.get(rel_id) {
            if let Some(fid) = rel.fragment_id {
                let entry = frag_ranges.entry(fid).or_insert((y - 34.0, y + 32.0));
                entry.0 = entry.0.min(y - 34.0);
                entry.1 = entry.1.max(y + 32.0);
            }
        }
    }

    let left_x = 90.0;
    let right_x = (x_cursor - 95.0).max(left_x + 420.0);
    for frag in &fragments {
        let (fy, fy2) = frag_ranges
            .get(&frag.element_id)
            .copied()
            .unwrap_or((250.0, 430.0));
        positions.insert(frag.element_id, (left_x, fy, right_x - left_x, (fy2 - fy).max(120.0)));
    }

    let moved = apply_positions(project, diagram_id, &positions, keep_pinned)?;

    if let Some(diag) = project.diagrams.get_mut(&diagram_id) {
        for edge in &mut diag.edges {
            if let Some(&y) = msg_y_map.get(&edge.relation_id) {
                edge.y_position = Some(y);
            }
        }
    }
    Ok(moved)
}

fn layout_bpmn_diagram(project: &mut Project, diagram_id: Uuid, keep_pinned: bool) -> Result<usize> {
    let diagram = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?
        .clone();

    // Identify pools, lanes, flow nodes, boundary events, and data stores
    let mut pools = Vec::new();
    let mut lanes = Vec::new();
    let mut flow_nodes = Vec::new();
    let mut boundary_events = Vec::new();
    let mut data_stores = Vec::new();

    for node in &diagram.nodes {
        match project.elements.get(&node.element_id).map(|e| &e.kind) {
            Some(ElementKind::Pool) => pools.push(node.clone()),
            Some(ElementKind::Swimlane) => lanes.push(node.clone()),
            Some(ElementKind::BpmnEvent {
                event_kind: crate::model::BpmnEventKind::Boundary,
                attached_to_id,
                ..
            }) => boundary_events.push((node.clone(), *attached_to_id)),
            Some(ElementKind::DataStore { .. }) => data_stores.push(node.clone()),
            Some(
                ElementKind::BpmnEvent { .. }
                | ElementKind::BpmnTask { .. }
                | ElementKind::BpmnGateway { .. },
            ) => flow_nodes.push(node.clone()),
            _ => {}
        }
    }

    // Topological column assignment over SequenceFlow
    let flow_set: BTreeSet<Uuid> = flow_nodes.iter().map(|n| n.element_id).collect();
    let mut in_deg: BTreeMap<Uuid, usize> = flow_set.iter().map(|&id| (id, 0)).collect();
    let mut adj: BTreeMap<Uuid, Vec<Uuid>> = BTreeMap::new();
    for edge in &diagram.edges {
        if let Some(rel) = project.relations.get(&edge.relation_id) {
            if flow_set.contains(&rel.source_id) && flow_set.contains(&rel.target_id) {
                adj.entry(rel.source_id).or_default().push(rel.target_id);
                *in_deg.entry(rel.target_id).or_insert(0) += 1;
            }
        }
    }

    let mut col: BTreeMap<Uuid, usize> = BTreeMap::new();
    let mut q = VecDeque::new();
    for (&id, &deg) in &in_deg {
        if deg == 0 {
            col.insert(id, 0);
            q.push_back(id);
        }
    }
    let mut seen = BTreeSet::new();
    while let Some(u) = q.pop_front() {
        if !seen.insert(u) {
            continue;
        }
        let uc = col.get(&u).copied().unwrap_or(0);
        for &v in adj.get(&u).into_iter().flatten() {
            if !seen.contains(&v) {
                let c = col.entry(v).or_insert(0);
                *c = (*c).max(uc + 1);
                if let Some(d) = in_deg.get_mut(&v) {
                    *d = d.saturating_sub(1);
                    if *d == 0 {
                        q.push_back(v);
                    }
                }
            }
        }
    }
    for &id in &flow_set {
        col.entry(id).or_insert(0);
    }

    let max_col = col.values().copied().max().unwrap_or(0);
    let lane_x = 120.0;
    let header_w = 44.0;
    let col_step = 236.0;
    let pool_w = ((max_col + 1) as f64 * col_step + 160.0).max(960.0);

    lanes.sort_by(|a, b| a.y.partial_cmp(&b.y).unwrap_or(std::cmp::Ordering::Equal));
    let mut positions = BTreeMap::new();
    let mut lane_bounds: BTreeMap<Uuid, (f64, f64)> = BTreeMap::new();
    let mut y_cursor = 80.0;

    if lanes.is_empty() {
        let mut lane_col_count: BTreeMap<usize, usize> = BTreeMap::new();
        for node in &flow_nodes {
            let c = col.get(&node.element_id).copied().unwrap_or(0);
            let row = *lane_col_count.entry(c).and_modify(|v| *v += 1).or_insert(0);
            let (w, h) = project
                .elements
                .get(&node.element_id)
                .map(estimate_node_size)
                .unwrap_or((160.0, 76.0));
            let x = 140.0 + (c as f64) * col_step + (184.0 - w).max(0.0) * 0.5;
            let y = 140.0 + (row as f64) * 132.0 + (76.0 - h) * 0.5;
            positions.insert(node.element_id, (x, y, w, h));
        }
    } else {
        for lane in &lanes {
            let lh = lane.height.max(172.0);
            positions.insert(lane.element_id, (lane_x, y_cursor, pool_w, lh));
            lane_bounds.insert(lane.id, (y_cursor, lh));
            y_cursor += lh;
        }
        if let Some(pool) = pools.first() {
            positions.insert(pool.element_id, (lane_x, 80.0, pool_w, y_cursor - 80.0));
        }

        let mut per_lane_col: BTreeMap<(Option<Uuid>, usize), usize> = BTreeMap::new();
        for node in &flow_nodes {
            let c = col.get(&node.element_id).copied().unwrap_or(0);
            let sub_row = *per_lane_col
                .entry((node.parent_node_id, c))
                .and_modify(|v| *v += 1)
                .or_insert(0);
            let (ly, lh) = node
                .parent_node_id
                .and_then(|pid| lane_bounds.get(&pid).copied())
                .unwrap_or((80.0, 172.0));
            let (w, h) = project
                .elements
                .get(&node.element_id)
                .map(estimate_node_size)
                .unwrap_or((160.0, 76.0));
            let x = lane_x + header_w + 36.0 + (c as f64) * col_step + (184.0 - w).max(0.0) * 0.5;
            let y = ly + (lh - h) * 0.5 + (sub_row as f64) * 104.0 - if sub_row > 0 { 36.0 } else { 0.0 };
            positions.insert(node.element_id, (x, y, w, h));
        }
    }

    // Snap boundary events to bottom-right edge of attached task
    for (bnode, attached) in boundary_events {
        let (bw, bh) = project
            .elements
            .get(&bnode.element_id)
            .map(estimate_node_size)
            .unwrap_or((34.0, 34.0));
        if let Some(target_id) = attached {
            if let Some(&(tx, ty, tw, th)) = positions.get(&target_id) {
                positions.insert(
                    bnode.element_id,
                    (tx + tw * 0.72 - bw * 0.5, ty + th - bh * 0.5, bw, bh),
                );
                continue;
            }
        }
        positions.insert(bnode.element_id, (bnode.x, bnode.y, bw, bh));
    }

    for ds in data_stores {
        let (w, h) = project
            .elements
            .get(&ds.element_id)
            .map(estimate_node_size)
            .unwrap_or((84.0, 80.0));
        positions.insert(ds.element_id, (ds.x, ds.y, w, h));
    }

    apply_positions(project, diagram_id, &positions, keep_pinned)
}

fn layout_ep_diagram(project: &mut Project, diagram_id: Uuid, keep_pinned: bool) -> Result<usize> {
    let diagram = project
        .diagrams
        .get(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?
        .clone();

    let mut processes = Vec::new();
    let mut inputs = Vec::new();
    let mut outputs = Vec::new();
    let mut goals = Vec::new();
    let mut rules = Vec::new();
    let mut supplies = Vec::new();

    // Classify EP nodes by incoming/outgoing relation roles
    let mut role_by_id: BTreeMap<Uuid, &'static str> = BTreeMap::new();
    for edge in &diagram.edges {
        if let Some(rel) = project.relations.get(&edge.relation_id) {
            match rel.kind {
                RelationKind::EpInput => {
                    role_by_id.insert(rel.source_id, "input");
                }
                RelationKind::EpOutput => {
                    role_by_id.insert(rel.target_id, "output");
                }
                RelationKind::EpControl => {
                    role_by_id.insert(rel.source_id, "rule");
                }
                RelationKind::EpAchieve => {
                    role_by_id.insert(rel.source_id, "goal");
                }
                RelationKind::EpSupply => {
                    role_by_id.insert(rel.source_id, "supply");
                }
                _ => {}
            }
        }
    }

    for node in &diagram.nodes {
        let eid = node.element_id;
        match project.elements.get(&eid).map(|e| &e.kind) {
            Some(ElementKind::EpProcess { .. }) => processes.push(eid),
            Some(ElementKind::EpGoal { .. }) => goals.push(eid),
            Some(ElementKind::EpResource {
                resource_kind,
                is_rule,
            }) => {
                if *is_rule || role_by_id.get(&eid) == Some(&"rule") {
                    rules.push(eid);
                } else if matches!(
                    resource_kind,
                    EpResourceKind::People | EpResourceKind::System
                ) || role_by_id.get(&eid) == Some(&"supply")
                {
                    supplies.push(eid);
                } else if role_by_id.get(&eid) == Some(&"output") {
                    outputs.push(eid);
                } else {
                    inputs.push(eid);
                }
            }
            _ => {}
        }
    }

    let mut positions = BTreeMap::new();
    let center_x = 420.0;
    let center_y = 260.0;

    for (idx, &pid) in processes.iter().enumerate() {
        let (w, h) = project
            .elements
            .get(&pid)
            .map(estimate_node_size)
            .unwrap_or((290.0, 108.0));
        positions.insert(pid, (center_x, center_y + (idx as f64) * 140.0, w, h));
    }

    for (idx, &iid) in inputs.iter().enumerate() {
        let (w, h) = project
            .elements
            .get(&iid)
            .map(estimate_node_size)
            .unwrap_or((206.0, 76.0));
        positions.insert(iid, (100.0, 210.0 + (idx as f64) * 112.0, w, h));
    }

    for (idx, &oid) in outputs.iter().enumerate() {
        let (w, h) = project
            .elements
            .get(&oid)
            .map(estimate_node_size)
            .unwrap_or((206.0, 76.0));
        positions.insert(oid, (810.0, 210.0 + (idx as f64) * 112.0, w, h));
    }

    let mut top_items = Vec::new();
    for g in goals {
        top_items.push(g);
    }
    for r in rules {
        top_items.push(r);
    }
    for (idx, &tid) in top_items.iter().enumerate() {
        let (w, h) = project
            .elements
            .get(&tid)
            .map(estimate_node_size)
            .unwrap_or((210.0, 84.0));
        positions.insert(tid, (330.0 + (idx as f64) * 260.0, 78.0, w, h));
    }

    for (idx, &sid) in supplies.iter().enumerate() {
        let (w, h) = project
            .elements
            .get(&sid)
            .map(estimate_node_size)
            .unwrap_or((206.0, 76.0));
        positions.insert(sid, (330.0 + (idx as f64) * 260.0, 460.0, w, h));
    }

    apply_positions(project, diagram_id, &positions, keep_pinned)
}

fn apply_positions(
    project: &mut Project,
    diagram_id: Uuid,
    positions: &BTreeMap<Uuid, (f64, f64, f64, f64)>,
    keep_pinned: bool,
) -> Result<usize> {
    let diag = project
        .diagrams
        .get_mut(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;

    let mut moved = 0;
    for node in &mut diag.nodes {
        if keep_pinned && node.pinned {
            continue;
        }
        if let Some(&(x, y, w, h)) = positions.get(&node.element_id) {
            node.x = x;
            node.y = y;
            node.width = w;
            node.height = h;
            moved += 1;
        }
    }

    // Clear stale manual waypoints when laying out automatically
    for edge in &mut diag.edges {
        edge.waypoints.clear();
    }

    Ok(moved)
}

/// Ensures a diagram contains a node for `element_id` if not already present, returning its node ID.
pub fn ensure_diagram_node(
    project: &mut Project,
    diagram_id: Uuid,
    element_id: Uuid,
    x: f64,
    y: f64,
) -> Result<Uuid> {
    let element = project
        .elements
        .get(&element_id)
        .ok_or_else(|| NodusError::NotFound(format!("element {element_id}")))?
        .clone();
    let (w, h) = estimate_node_size(&element);

    let diag = project
        .diagrams
        .get_mut(&diagram_id)
        .ok_or_else(|| NodusError::NotFound(format!("diagram {diagram_id}")))?;
    if let Some(existing) = diag.nodes.iter().find(|n| n.element_id == element_id) {
        return Ok(existing.id);
    }
    let node = DiagramNode::new(element_id, x, y, w, h);
    let id = node.id;
    diag.nodes.push(node);
    Ok(id)
}
