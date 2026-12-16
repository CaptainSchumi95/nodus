//! Pure Rust domain, diagram projection, CommandBus, DSL, linter, Git storage, and vector exporters.

pub mod archimate;
pub mod command;
pub mod diagram;
pub mod dsl;
pub mod export;
pub mod git;
pub mod linter;
pub mod model;
pub mod storage;

use thiserror::Error;

/// Unified error type across `nodus-core`.
#[derive(Debug, Error)]
pub enum NodusError {
    #[error("not found: {0}")]
    NotFound(String),

    #[error("validation error: {0}")]
    Validation(String),

    #[error("DSL parse error at line {line}: {message}")]
    DslParse { line: usize, message: String },

    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),

    #[error("YAML error: {0}")]
    Yaml(#[from] serde_yaml::Error),

    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),

    #[error("TOML deserialize error: {0}")]
    TomlDe(#[from] toml::de::Error),

    #[error("TOML serialize error: {0}")]
    TomlSer(#[from] toml::ser::Error),

    #[error("Git error: {0}")]
    Git(#[from] git2::Error),

    #[error("command failed: {0}")]
    Command(String),
}

pub type Result<T> = std::result::Result<T, NodusError>;
