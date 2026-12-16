use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::process::Command as StdCommand;

use git2::{
    BranchType, IndexAddOption, Oid, Repository, Signature, StatusOptions, Tree,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::diagram::{Diagram, DiagramNode};
use crate::dsl::signature::{format_attribute, format_operation};
use crate::model::{Element, ElementKind, Package, Project, Relation};
use crate::storage::load_project;
use crate::{NodusError, Result};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitFileStatus {
    pub path: String,
    pub status: String, // "M" | "A" | "D" | "U"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitStatusReport {
    pub initialized: bool,
    pub branch: String,
    pub ahead: usize,
    pub behind: usize,
    pub dirty_count: usize,
    pub files: Vec<GitFileStatus>,
    pub has_remote: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitCommitInfo {
    pub hash: String,
    pub short_hash: String,
    pub message: String,
    pub author: String,
    pub timestamp: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiffState {
    Added,
    Modified,
    Removed,
    Unchanged,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemberDiff {
    pub text: String,
    pub state: DiffState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NodeDiff {
    pub element_id: Uuid,
    pub name: String,
    pub state: DiffState,
    pub member_diffs: Vec<MemberDiff>,
    pub base_node: Option<DiagramNode>,
    pub head_node: Option<DiagramNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EdgeDiff {
    pub relation_id: Uuid,
    pub source_id: Uuid,
    pub target_id: Uuid,
    pub state: DiffState,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VisualDiffReport {
    pub base_ref: String,
    pub head_ref: String,
    pub diagram_id: Uuid,
    pub added_count: usize,
    pub modified_count: usize,
    pub removed_count: usize,
    pub node_diffs: Vec<NodeDiff>,
    pub edge_diffs: Vec<EdgeDiff>,
}

pub fn git_init(dir: &Path) -> Result<()> {
    if dir.join(".git").exists() {
        return Ok(());
    }
    let repo = Repository::init(dir)?;
    // Ensure default branch is named `main` on fresh init
    let _ = repo.set_head("refs/heads/main");
    let mut cfg = repo.config()?;
    if cfg.get_string("user.name").is_err() {
        let _ = cfg.set_str("user.name", "Nodus Studio");
    }
    if cfg.get_string("user.email").is_err() {
        let _ = cfg.set_str("user.email", "studio@nodus.local");
    }
    Ok(())
}

pub fn git_status(dir: &Path) -> Result<GitStatusReport> {
    let Ok(repo) = Repository::open(dir) else {
        return Ok(GitStatusReport {
            initialized: false,
            branch: "none".to_string(),
            ahead: 0,
            behind: 0,
            dirty_count: 0,
            files: Vec::new(),
            has_remote: false,
        });
    };

    let branch = repo
        .head()
        .ok()
        .and_then(|h| h.shorthand().map(|s| s.to_string()))
        .unwrap_or_else(|| "main".to_string());

    let mut opts = StatusOptions::new();
    opts.include_untracked(true).recurse_untracked_dirs(true);
    let statuses = repo.statuses(Some(&mut opts))?;

    let mut files = Vec::new();
    for entry in statuses.iter() {
        let Some(path) = entry.path() else {
            continue;
        };
        let st = entry.status();
        let code = if st.is_index_new() || st.is_wt_new() {
            "A"
        } else if st.is_index_deleted() || st.is_wt_deleted() {
            "D"
        } else if st.is_index_modified()
            || st.is_wt_modified()
            || st.is_index_renamed()
            || st.is_wt_renamed()
        {
            "M"
        } else {
            continue;
        };
        files.push(GitFileStatus {
            path: path.replace('\\', "/"),
            status: code.to_string(),
        });
    }

    let has_remote = repo.find_remote("origin").is_ok();
    let (ahead, behind) = compute_ahead_behind(&repo, &branch);

    Ok(GitStatusReport {
        initialized: true,
        branch,
        ahead,
        behind,
        dirty_count: files.len(),
        files,
        has_remote,
    })
}

pub fn git_commit(dir: &Path, message: &str) -> Result<String> {
    let repo = Repository::open(dir)?;
    let mut index = repo.index()?;
    index.add_all(["*"].iter(), IndexAddOption::DEFAULT, None)?;
    index.update_all(["*"].iter(), None)?;
    index.write()?;
    let tree_id = index.write_tree()?;
    let tree = repo.find_tree(tree_id)?;

    let sig = default_signature(&repo)?;
    let parent_commit = repo.head().ok().and_then(|h| h.peel_to_commit().ok());
    let parents: Vec<&git2::Commit<'_>> = parent_commit.iter().collect();

    let oid = repo.commit(Some("HEAD"), &sig, &sig, message, &tree, &parents)?;
    Ok(oid.to_string())
}

pub fn git_branches(dir: &Path) -> Result<Vec<String>> {
    let Ok(repo) = Repository::open(dir) else {
        return Ok(Vec::new());
    };
    let mut branches = Vec::new();
    for b in repo.branches(Some(BranchType::Local))? {
        let (branch, _) = b?;
        if let Some(name) = branch.name()? {
            branches.push(name.to_string());
        }
    }
    branches.sort();
    Ok(branches)
}

pub fn git_checkout(dir: &Path, target: &str, create_if_missing: bool) -> Result<()> {
    let repo = Repository::open(dir)?;
    if create_if_missing && repo.find_branch(target, BranchType::Local).is_err() {
        let head_commit = repo.head()?.peel_to_commit()?;
        repo.branch(target, &head_commit, false)?;
    }
    let obj = repo.revparse_single(&format!("refs/heads/{target}"))
        .or_else(|_| repo.revparse_single(target))?;
    repo.checkout_tree(&obj, None)?;
    if repo.find_branch(target, BranchType::Local).is_ok() {
        repo.set_head(&format!("refs/heads/{target}"))?;
    } else {
        repo.set_head_detached(obj.id())?;
    }
    Ok(())
}

pub fn git_log(dir: &Path, limit: usize) -> Result<Vec<GitCommitInfo>> {
    let Ok(repo) = Repository::open(dir) else {
        return Ok(Vec::new());
    };
    let Ok(head) = repo.head() else {
        return Ok(Vec::new());
    };
    let Some(target) = head.target() else {
        return Ok(Vec::new());
    };
    let mut walk = repo.revwalk()?;
    walk.push(target)?;
    let mut commits = Vec::new();
    for oid_res in walk.take(limit) {
        let oid = oid_res?;
        let commit = repo.find_commit(oid)?;
        let hash = oid.to_string();
        let short_hash = hash.chars().take(7).collect();
        commits.push(GitCommitInfo {
            hash,
            short_hash,
            message: commit.summary().unwrap_or("").to_string(),
            author: commit.author().name().unwrap_or("Nodus").to_string(),
            timestamp: commit.time().seconds(),
        });
    }
    Ok(commits)
}

/// Computes node-level and member-level Visual Diff between any two Git refs (or `"WORKDIR"`).
pub fn git_visual_diff(
    dir: &Path,
    base_ref: &str,
    head_ref: &str,
    diagram_id: Uuid,
) -> Result<VisualDiffReport> {
    let repo = Repository::open(dir)?;
    let base_proj = load_project_from_ref(&repo, dir, base_ref)?;
    let head_proj = load_project_from_ref(&repo, dir, head_ref)?;

    let base_diag = base_proj.diagrams.get(&diagram_id);
    let head_diag = head_proj.diagrams.get(&diagram_id);

    let mut node_diffs = Vec::new();
    let mut added_count = 0usize;
    let mut modified_count = 0usize;
    let mut removed_count = 0usize;

    let base_nodes: BTreeMap<Uuid, &DiagramNode> = base_diag
        .map(|d| d.nodes.iter().map(|n| (n.element_id, n)).collect())
        .unwrap_or_default();
    let head_nodes: BTreeMap<Uuid, &DiagramNode> = head_diag
        .map(|d| d.nodes.iter().map(|n| (n.element_id, n)).collect())
        .unwrap_or_default();

    let all_el_ids: BTreeSet<Uuid> = base_nodes
        .keys()
        .chain(head_nodes.keys())
        .copied()
        .collect();

    for eid in all_el_ids {
        let b_el = base_proj.elements.get(&eid);
        let h_el = head_proj.elements.get(&eid);
        let b_node = base_nodes.get(&eid).copied().cloned();
        let h_node = head_nodes.get(&eid).copied().cloned();

        match (b_el, h_el) {
            (None, Some(he)) => {
                added_count += 1;
                let members = collect_member_strings(he)
                    .into_iter()
                    .map(|text| MemberDiff {
                        text,
                        state: DiffState::Added,
                    })
                    .collect();
                node_diffs.push(NodeDiff {
                    element_id: eid,
                    name: he.name.clone(),
                    state: DiffState::Added,
                    member_diffs: members,
                    base_node: None,
                    head_node: h_node,
                });
            }
            (Some(be), None) => {
                removed_count += 1;
                let members = collect_member_strings(be)
                    .into_iter()
                    .map(|text| MemberDiff {
                        text,
                        state: DiffState::Removed,
                    })
                    .collect();
                node_diffs.push(NodeDiff {
                    element_id: eid,
                    name: be.name.clone(),
                    state: DiffState::Removed,
                    member_diffs: members,
                    base_node: b_node,
                    head_node: None,
                });
            }
            (Some(be), Some(he)) => {
                let member_diffs = diff_members(be, he);
                let has_member_change = member_diffs.iter().any(|m| m.state != DiffState::Unchanged);
                let changed = be.name != he.name
                    || be.stereotype != he.stereotype
                    || has_member_change
                    || be.kind != he.kind;
                let state = if changed {
                    modified_count += 1;
                    DiffState::Modified
                } else {
                    DiffState::Unchanged
                };
                node_diffs.push(NodeDiff {
                    element_id: eid,
                    name: he.name.clone(),
                    state,
                    member_diffs,
                    base_node: b_node,
                    head_node: h_node,
                });
            }
            (None, None) => {}
        }
    }

    let base_rels: BTreeMap<Uuid, &Relation> = base_diag
        .map(|d| {
            d.edges
                .iter()
                .filter_map(|e| base_proj.relations.get(&e.relation_id).map(|r| (r.id, r)))
                .collect()
        })
        .unwrap_or_default();
    let head_rels: BTreeMap<Uuid, &Relation> = head_diag
        .map(|d| {
            d.edges
                .iter()
                .filter_map(|e| head_proj.relations.get(&e.relation_id).map(|r| (r.id, r)))
                .collect()
        })
        .unwrap_or_default();

    let all_rel_ids: BTreeSet<Uuid> = base_rels
        .keys()
        .chain(head_rels.keys())
        .copied()
        .collect();
    let mut edge_diffs = Vec::new();
    for rid in all_rel_ids {
        match (base_rels.get(&rid), head_rels.get(&rid)) {
            (None, Some(hr)) => edge_diffs.push(EdgeDiff {
                relation_id: rid,
                source_id: hr.source_id,
                target_id: hr.target_id,
                state: DiffState::Added,
                label: hr.label.clone(),
            }),
            (Some(br), None) => edge_diffs.push(EdgeDiff {
                relation_id: rid,
                source_id: br.source_id,
                target_id: br.target_id,
                state: DiffState::Removed,
                label: br.label.clone(),
            }),
            (Some(br), Some(hr)) => edge_diffs.push(EdgeDiff {
                relation_id: rid,
                source_id: hr.source_id,
                target_id: hr.target_id,
                state: if *br != *hr {
                    DiffState::Modified
                } else {
                    DiffState::Unchanged
                },
                label: hr.label.clone(),
            }),
            (None, None) => {}
        }
    }

    Ok(VisualDiffReport {
        base_ref: base_ref.to_string(),
        head_ref: head_ref.to_string(),
        diagram_id,
        added_count,
        modified_count,
        removed_count,
        node_diffs,
        edge_diffs,
    })
}

/// Pushes to `origin`, or uses `gh` CLI to create and push a new GitHub repository if no remote exists.
pub fn git_push_or_publish_github(
    dir: &Path,
    repo_name: Option<&str>,
    private: bool,
) -> Result<String> {
    let repo = Repository::open(dir)?;
    let has_origin = repo.find_remote("origin").is_ok();
    let branch = repo
        .head()
        .ok()
        .and_then(|h| h.shorthand().map(|s| s.to_string()))
        .unwrap_or_else(|| "main".to_string());

    if has_origin {
        let out = StdCommand::new("git")
            .current_dir(dir)
            .args(["push", "-u", "origin", &branch])
            .output()?;
        if out.status.success() {
            return Ok(format!("Pushed branch '{branch}' to origin"));
        }
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(NodusError::Command(format!("git push failed: {err}")));
    }

    let name = repo_name
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string())
        .or_else(|| {
            dir.file_name()
                .and_then(|s| s.to_str())
                .map(|s| s.to_string())
        })
        .unwrap_or_else(|| "nodus-project".to_string());
    let visibility_flag = if private { "--private" } else { "--public" };

    let out = StdCommand::new("gh")
        .current_dir(dir)
        .args(["repo", "create", &name, visibility_flag, "--source=.", "--push"])
        .output();

    match out {
        Ok(o) if o.status.success() => Ok(format!(
            "Created GitHub repo '{name}' and pushed '{branch}'"
        )),
        Ok(o) => {
            let err = String::from_utf8_lossy(&o.stderr).trim().to_string();
            Err(NodusError::Command(format!(
                "gh repo create failed (ensure `gh auth login` is configured): {err}"
            )))
        }
        Err(e) => Err(NodusError::Command(format!(
            "No 'origin' remote configured and `gh` CLI could not be invoked: {e}"
        ))),
    }
}

#[derive(Deserialize)]
struct ManifestStub {
    id: Uuid,
    name: String,
    version: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    mode: crate::archimate::ProjectMode,
    #[serde(default)]
    default_diagram_id: Option<Uuid>,
    #[serde(default)]
    packages: Vec<Package>,
}

#[derive(Deserialize)]
struct PackageModelStub {
    package: Package,
    #[serde(default)]
    elements: BTreeMap<Uuid, Element>,
    #[serde(default)]
    relations: BTreeMap<Uuid, Relation>,
}

fn load_project_from_ref(repo: &Repository, dir: &Path, git_ref: &str) -> Result<Project> {
    if git_ref.eq_ignore_ascii_case("WORKDIR") {
        return load_project(dir);
    }
    let obj = repo.revparse_single(git_ref)?;
    let commit = obj.peel_to_commit()?;
    let tree = commit.tree()?;

    let manifest_raw = read_tree_text(repo, &tree, "nodus.toml")?;
    let manifest: ManifestStub = toml::from_str(&manifest_raw)?;

    let mut packages = BTreeMap::new();
    for p in manifest.packages {
        packages.insert(p.id, p);
    }

    let mut elements = BTreeMap::new();
    let mut relations = BTreeMap::new();
    if let Ok(model_entry) = tree.get_name("model").ok_or(()) {
        if let Ok(model_tree) = repo.find_tree(model_entry.id()) {
            for entry in model_tree.iter() {
                if let Some(name) = entry.name() {
                    if name.ends_with(".yaml") {
                        let blob = repo.find_blob(entry.id())?;
                        let text = std::str::from_utf8(blob.content()).map_err(|e| {
                            NodusError::Command(format!("invalid UTF-8 in {name}: {e}"))
                        })?;
                        let parsed: PackageModelStub = serde_yaml::from_str(text)?;
                        packages.entry(parsed.package.id).or_insert(parsed.package);
                        elements.extend(parsed.elements);
                        relations.extend(parsed.relations);
                    }
                }
            }
        }
    }

    let mut diagrams = BTreeMap::new();
    if let Ok(diag_entry) = tree.get_name("diagrams").ok_or(()) {
        if let Ok(diag_tree) = repo.find_tree(diag_entry.id()) {
            for entry in diag_tree.iter() {
                if let Some(name) = entry.name() {
                    if name.ends_with(".json") {
                        let blob = repo.find_blob(entry.id())?;
                        let text = std::str::from_utf8(blob.content()).map_err(|e| {
                            NodusError::Command(format!("invalid UTF-8 in {name}: {e}"))
                        })?;
                        let diag: Diagram = serde_json::from_str(text)?;
                        diagrams.insert(diag.id, diag);
                    }
                }
            }
        }
    }

    Ok(Project {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        description: manifest.description,
        mode: manifest.mode,
        packages,
        elements,
        relations,
        diagrams,
        default_diagram_id: manifest.default_diagram_id,
    })
}

fn read_tree_text(repo: &Repository, tree: &Tree<'_>, path: &str) -> Result<String> {
    let entry = tree.get_path(Path::new(path))?;
    let blob = repo.find_blob(entry.id())?;
    String::from_utf8(blob.content().to_vec())
        .map_err(|e| NodusError::Command(format!("invalid UTF-8 in {path}: {e}")))
}

fn collect_member_strings(el: &Element) -> Vec<String> {
    let mut out = Vec::new();
    for a in el.attributes() {
        out.push(format_attribute(a));
    }
    for o in el.operations() {
        out.push(format_operation(o));
    }
    if let ElementKind::Enum { literals } = &el.kind {
        for l in literals {
            out.push(l.clone());
        }
    }
    out
}

fn diff_members(base: &Element, head: &Element) -> Vec<MemberDiff> {
    let b_list = collect_member_strings(base);
    let h_list = collect_member_strings(head);
    let b_set: BTreeSet<&str> = b_list.iter().map(|s| s.as_str()).collect();
    let h_set: BTreeSet<&str> = h_list.iter().map(|s| s.as_str()).collect();

    let mut out = Vec::new();
    for item in &h_list {
        let state = if b_set.contains(item.as_str()) {
            DiffState::Unchanged
        } else {
            DiffState::Added
        };
        out.push(MemberDiff {
            text: item.clone(),
            state,
        });
    }
    for item in &b_list {
        if !h_set.contains(item.as_str()) {
            out.push(MemberDiff {
                text: item.clone(),
                state: DiffState::Removed,
            });
        }
    }
    out
}

fn default_signature(repo: &Repository) -> Result<Signature<'_>> {
    if let Ok(sig) = repo.signature() {
        return Ok(sig);
    }
    Ok(Signature::now("Nodus Studio", "studio@nodus.local")?)
}

fn compute_ahead_behind(repo: &Repository, branch: &str) -> (usize, usize) {
    let local_oid: Option<Oid> = repo
        .revparse_single(&format!("refs/heads/{branch}"))
        .ok()
        .map(|o| o.id());
    let upstream_oid: Option<Oid> = repo
        .revparse_single(&format!("refs/remotes/origin/{branch}"))
        .ok()
        .map(|o| o.id());
    match (local_oid, upstream_oid) {
        (Some(l), Some(u)) => repo.graph_ahead_behind(l, u).unwrap_or((0, 0)),
        _ => (0, 0),
    }
}
