pub mod archimate_showcase;
pub mod python_sdk;
pub mod showcase;

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::archimate::ProjectMode;
use crate::diagram::Diagram;
use crate::model::{Element, Package, Project, Relation};
use crate::{NodusError, Result};

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ProjectManifest {
    id: Uuid,
    name: String,
    version: String,
    #[serde(default)]
    mode: ProjectMode,
    #[serde(default)]
    description: String,
    #[serde(default)]
    default_diagram_id: Option<Uuid>,
    #[serde(default)]
    packages: Vec<Package>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PackageModelFile {
    package: Package,
    #[serde(default)]
    elements: BTreeMap<Uuid, Element>,
    #[serde(default)]
    relations: BTreeMap<Uuid, Relation>,
}

/// Saves a `Project` deterministically to `<dir>/nodus.toml`, `model/*.yaml`, `diagrams/*.json`, and `scripts/nodus_sdk.py`.
pub fn save_project(project: &Project, dir: &Path) -> Result<()> {
    let model_dir = dir.join("model");
    let diagrams_dir = dir.join("diagrams");
    let scripts_dir = dir.join("scripts");
    fs::create_dir_all(&model_dir)?;
    fs::create_dir_all(&diagrams_dir)?;
    fs::create_dir_all(&scripts_dir)?;

    let mut packages: Vec<Package> = project.packages.values().cloned().collect();
    packages.sort_by(|a, b| a.file_slug.cmp(&b.file_slug).then_with(|| a.id.cmp(&b.id)));

    let manifest = ProjectManifest {
        id: project.id,
        name: project.name.clone(),
        version: project.version.clone(),
        mode: project.mode,
        description: project.description.clone(),
        default_diagram_id: project.default_diagram_id,
        packages: packages.clone(),
    };
    let manifest_toml = toml::to_string_pretty(&manifest)?;
    write_if_changed(&dir.join("nodus.toml"), manifest_toml.as_bytes())?;

    // Group elements & relations by package
    let fallback_pkg_id = packages.first().map(|p| p.id);
    let mut elements_by_pkg: BTreeMap<Uuid, BTreeMap<Uuid, Element>> = BTreeMap::new();
    for (&eid, el) in &project.elements {
        let pid = if project.packages.contains_key(&el.package_id) {
            el.package_id
        } else {
            fallback_pkg_id.unwrap_or(el.package_id)
        };
        elements_by_pkg.entry(pid).or_default().insert(eid, el.clone());
    }

    let mut relations_by_pkg: BTreeMap<Uuid, BTreeMap<Uuid, Relation>> = BTreeMap::new();
    for (&rid, rel) in &project.relations {
        let pid = project
            .elements
            .get(&rel.source_id)
            .map(|e| e.package_id)
            .filter(|pid| project.packages.contains_key(pid))
            .or(fallback_pkg_id)
            .unwrap_or_else(Uuid::nil);
        relations_by_pkg
            .entry(pid)
            .or_default()
            .insert(rid, rel.clone());
    }

    let mut valid_model_files = BTreeSet::new();
    for pkg in &packages {
        let filename = format!("{}.yaml", pkg.file_slug);
        valid_model_files.insert(filename.clone());
        let model_file = PackageModelFile {
            package: pkg.clone(),
            elements: elements_by_pkg.remove(&pkg.id).unwrap_or_default(),
            relations: relations_by_pkg.remove(&pkg.id).unwrap_or_default(),
        };
        let yaml = serde_yaml::to_string(&model_file)?;
        write_if_changed(&model_dir.join(&filename), yaml.as_bytes())?;
    }
    cleanup_stale_files(&model_dir, &valid_model_files, "yaml")?;

    let mut valid_diagram_files = BTreeSet::new();
    for diag in project.diagrams.values() {
        let filename = format!("{}.json", diag.file_slug);
        valid_diagram_files.insert(filename.clone());
        let json = serde_json::to_string_pretty(diag)?;
        write_if_changed(&diagrams_dir.join(&filename), json.as_bytes())?;
    }
    cleanup_stale_files(&diagrams_dir, &valid_diagram_files, "json")?;

    write_if_changed(
        &scripts_dir.join("nodus_sdk.py"),
        python_sdk::NODUS_SDK_PY.as_bytes(),
    )?;

    Ok(())
}

/// Loads a `Project` from a Nodus workspace directory.
pub fn load_project(dir: &Path) -> Result<Project> {
    let manifest_path = dir.join("nodus.toml");
    if !manifest_path.exists() {
        return Err(NodusError::NotFound(format!(
            "nodus.toml not found in {}",
            dir.display()
        )));
    }
    let manifest_raw = fs::read_to_string(&manifest_path)?;
    let manifest: ProjectManifest = toml::from_str(&manifest_raw)?;

    let mut packages = BTreeMap::new();
    for pkg in manifest.packages {
        packages.insert(pkg.id, pkg);
    }

    let mut elements = BTreeMap::new();
    let mut relations = BTreeMap::new();
    let model_dir = dir.join("model");
    if model_dir.exists() {
        for path in sorted_files_with_ext(&model_dir, "yaml")? {
            let raw = fs::read_to_string(&path)?;
            let parsed: PackageModelFile = serde_yaml::from_str(&raw)?;
            packages.entry(parsed.package.id).or_insert(parsed.package);
            elements.extend(parsed.elements);
            relations.extend(parsed.relations);
        }
    }

    let mut diagrams = BTreeMap::new();
    let diagrams_dir = dir.join("diagrams");
    if diagrams_dir.exists() {
        for path in sorted_files_with_ext(&diagrams_dir, "json")? {
            let raw = fs::read_to_string(&path)?;
            let diag: Diagram = serde_json::from_str(&raw)?;
            diagrams.insert(diag.id, diag);
        }
    }

    Ok(Project {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        mode: manifest.mode,
        description: manifest.description,
        packages,
        elements,
        relations,
        diagrams,
        default_diagram_id: manifest.default_diagram_id,
    })
}

/// Lists all relative workspace file paths (`nodus.toml`, `model/*`, `diagrams/*`, `scripts/*`).
pub fn list_workspace_files(dir: &Path) -> Result<Vec<String>> {
    let mut out = Vec::new();
    if dir.join("nodus.toml").exists() {
        out.push("nodus.toml".to_string());
    }
    for sub in ["model", "diagrams", "scripts"] {
        let subdir = dir.join(sub);
        if subdir.exists() {
            let mut entries: Vec<String> = fs::read_dir(&subdir)?
                .filter_map(|e| e.ok())
                .filter(|e| e.path().is_file())
                .filter_map(|e| {
                    e.file_name()
                        .to_str()
                        .map(|name| format!("{sub}/{name}"))
                })
                .collect();
            entries.sort();
            out.extend(entries);
        }
    }
    Ok(out)
}

fn write_if_changed(path: &Path, bytes: &[u8]) -> Result<()> {
    if path.exists() {
        if let Ok(existing) = fs::read(path) {
            if existing == bytes {
                return Ok(());
            }
        }
    }
    fs::write(path, bytes)?;
    Ok(())
}

fn cleanup_stale_files(dir: &Path, keep: &BTreeSet<String>, ext: &str) -> Result<()> {
    if !dir.exists() {
        return Ok(());
    }
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_file() && path.extension().and_then(|s| s.to_str()) == Some(ext) {
            if let Some(name) = path.file_name().and_then(|s| s.to_str()) {
                if !keep.contains(name) {
                    fs::remove_file(path)?;
                }
            }
        }
    }
    Ok(())
}

fn sorted_files_with_ext(dir: &Path, ext: &str) -> Result<Vec<PathBuf>> {
    let mut paths: Vec<PathBuf> = fs::read_dir(dir)?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.is_file() && p.extension().and_then(|s| s.to_str()) == Some(ext))
        .collect();
    paths.sort();
    Ok(paths)
}
