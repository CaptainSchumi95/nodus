use std::path::{Path, PathBuf};
use std::process::{Command as StdCommand, ExitCode};

use clap::{Parser, Subcommand, ValueEnum};
use nodus_core::diagram::DiagramKind;
use nodus_core::export::{export_plantuml, export_svg, SvgTheme};
use nodus_core::git::git_init;
use nodus_core::linter::run_linter;
use nodus_core::model::Project;
use nodus_core::storage::showcase::{create_showcase_project, init_showcase_workspace};
use nodus_core::storage::{load_project, save_project};

#[derive(Parser)]
#[command(name = "nodus", version, about = "Nodus headless modeling CLI & MCP bridge")]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Initialize a new Nodus workspace folder (optionally seeded with the showcase).
    Init {
        #[arg(default_value = ".")]
        path: PathBuf,
        #[arg(long, default_value = "Nodus Project")]
        name: String,
        #[arg(long)]
        showcase: bool,
    },
    /// Execute a Python automation script against the live Nodus MCP server or workspace.
    Exec {
        script: PathBuf,
        #[arg(long, default_value = ".")]
        workspace: PathBuf,
        #[arg(long)]
        rpc_url: Option<String>,
    },
    /// Run the live architectural linter across a Nodus workspace.
    Lint {
        #[arg(long, default_value = ".")]
        workspace: PathBuf,
        #[arg(long)]
        json: bool,
    },
    /// Export a diagram to SVG or PlantUML.
    Export {
        #[arg(long, value_enum)]
        format: ExportFormat,
        #[arg(long)]
        diagram: Option<String>,
        #[arg(long, value_enum, default_value = "dark")]
        theme: ThemeArg,
        #[arg(long)]
        output: Option<PathBuf>,
        #[arg(long, default_value = ".")]
        workspace: PathBuf,
    },
    /// Run Nodus MCP over stdio (bridges to running desktop app on :4812 or runs standalone).
    Mcp {
        #[arg(long, default_value = ".")]
        workspace: PathBuf,
        #[arg(long, default_value = "http://127.0.0.1:4812")]
        rpc_url: String,
        #[arg(long)]
        standalone: bool,
    },
    /// Start a standalone HTTP/SSE MCP server on the specified port.
    Serve {
        #[arg(long, default_value = ".")]
        workspace: PathBuf,
        #[arg(long, default_value_t = 4812)]
        port: u16,
    },
}

#[derive(Clone, Copy, ValueEnum)]
enum ExportFormat {
    Svg,
    Plantuml,
}

#[derive(Clone, Copy, ValueEnum)]
enum ThemeArg {
    Dark,
    Light,
}

#[tokio::main]
async fn main() -> ExitCode {
    tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("warn")),
        )
        .init();

    let cli = Cli::parse();
    match run_cli(cli).await {
        Ok(code) => code,
        Err(err) => {
            eprintln!("nodus error: {err}");
            ExitCode::FAILURE
        }
    }
}

async fn run_cli(cli: Cli) -> Result<ExitCode, Box<dyn std::error::Error>> {
    match cli.command {
        Commands::Init {
            path,
            name,
            showcase,
        } => {
            if showcase {
                init_showcase_workspace(&path)?;
                println!("Initialized Nodus showcase workspace at {}", path.display());
            } else {
                std::fs::create_dir_all(&path)?;
                let mut proj = Project::new(name);
                let _ = proj.diagrams.insert(
                    uuid::Uuid::new_v4(),
                    nodus_core::diagram::Diagram::new(
                        "Main Class Diagram",
                        DiagramKind::Class,
                        "main_class",
                    ),
                );
                proj.default_diagram_id = proj.diagrams.keys().next().copied();
                save_project(&proj, &path)?;
                git_init(&path)?;
                println!("Initialized empty Nodus workspace at {}", path.display());
            }
            Ok(ExitCode::SUCCESS)
        }
        Commands::Exec {
            script,
            workspace,
            rpc_url,
        } => {
            if !script.exists() {
                return Err(format!("script not found: {}", script.display()).into());
            }

            let target_url = if let Some(explicit) = rpc_url {
                explicit
            } else if is_server_healthy("http://127.0.0.1:4812/health").await {
                "http://127.0.0.1:4812/mcp".to_string()
            } else {
                let engine = if workspace.join("nodus.toml").exists() {
                    nodus_mcp::EngineState::open_from_dir(&workspace, true)?
                } else {
                    nodus_mcp::EngineState::shared(create_showcase_project(), None, false)
                };
                let port = nodus_mcp::serve_http(engine, 0).await?;
                format!("http://127.0.0.1:{port}/mcp")
            };

            let scripts_dir = workspace.join("scripts");
            let status = run_python(&script, &target_url, &scripts_dir)?;
            let code = status.code().unwrap_or(1) as u8;
            Ok(ExitCode::from(code))
        }
        Commands::Lint { workspace, json } => {
            let proj = load_project(&workspace)?;
            let diags = run_linter(&proj);
            if json {
                println!("{}", serde_json::to_string_pretty(&diags)?);
            } else if diags.is_empty() {
                println!("No architectural issues found.");
            } else {
                for d in &diags {
                    println!("[{:?}] {} — {}", d.severity, d.code, d.message);
                }
            }
            Ok(ExitCode::SUCCESS)
        }
        Commands::Export {
            format,
            diagram,
            theme,
            output,
            workspace,
        } => {
            let proj = load_project(&workspace)?;
            let diag = if let Some(q) = diagram {
                proj.find_diagram_by_name_or_slug(&q)
                    .ok_or_else(|| format!("diagram '{q}' not found"))?
            } else {
                proj.default_diagram_id
                    .and_then(|id| proj.diagrams.get(&id))
                    .or_else(|| proj.diagrams.values().next())
                    .ok_or("no diagrams in project")?
            };

            let content = match format {
                ExportFormat::Svg => {
                    let t = match theme {
                        ThemeArg::Dark => SvgTheme::DarkStudio,
                        ThemeArg::Light => SvgTheme::PrintLight,
                    };
                    export_svg(&proj, diag.id, t)?
                }
                ExportFormat::Plantuml => export_plantuml(&proj, diag.id)?,
            };

            if let Some(out_path) = output {
                if let Some(parent) = out_path.parent() {
                    if !parent.as_os_str().is_empty() {
                        std::fs::create_dir_all(parent)?;
                    }
                }
                std::fs::write(&out_path, content)?;
                println!("Exported to {}", out_path.display());
            } else {
                print!("{content}");
            }
            Ok(ExitCode::SUCCESS)
        }
        Commands::Mcp {
            workspace,
            rpc_url,
            standalone,
        } => {
            let health_url = format!("{}/health", rpc_url.trim_end_matches('/'));
            if !standalone && is_server_healthy(&health_url).await {
                let mcp_endpoint = format!("{}/mcp", rpc_url.trim_end_matches('/'));
                nodus_mcp::proxy_stdio_to_http(&mcp_endpoint).await?;
            } else {
                let engine = if workspace.join("nodus.toml").exists() {
                    nodus_mcp::EngineState::open_from_dir(&workspace, true)?
                } else {
                    nodus_mcp::EngineState::shared(create_showcase_project(), None, false)
                };
                nodus_mcp::serve_stdio(engine).await?;
            }
            Ok(ExitCode::SUCCESS)
        }
        Commands::Serve { workspace, port } => {
            let engine = if workspace.join("nodus.toml").exists() {
                nodus_mcp::EngineState::open_from_dir(&workspace, true)?
            } else {
                nodus_mcp::EngineState::shared(create_showcase_project(), None, false)
            };
            let bound = nodus_mcp::serve_http_with_fallback(engine, port).await?;
            println!("Nodus MCP HTTP server listening on http://127.0.0.1:{bound}");
            tokio::signal::ctrl_c().await?;
            Ok(ExitCode::SUCCESS)
        }
    }
}

async fn is_server_healthy(health_url: &str) -> bool {
    let Ok(client) = reqwest::Client::builder()
        .timeout(std::time::Duration::from_millis(600))
        .build()
    else {
        return false;
    };
    client
        .get(health_url)
        .send()
        .await
        .is_ok_and(|r| r.status().is_success())
}

fn run_python(
    script: &Path,
    rpc_url: &str,
    scripts_dir: &Path,
) -> std::io::Result<std::process::ExitStatus> {
    let mut python_path = scripts_dir.to_string_lossy().to_string();
    if let Ok(existing) = std::env::var("PYTHONPATH") {
        let sep = if cfg!(windows) { ";" } else { ":" };
        python_path = format!("{python_path}{sep}{existing}");
    }

    let candidates: &[(&str, &[&str])] = if cfg!(windows) {
        &[("py", &["-3"]), ("python", &[]), ("python3", &[])]
    } else {
        &[("python3", &[]), ("python", &[])]
    };

    for (bin, prefix_args) in candidates {
        let mut cmd = StdCommand::new(bin);
        for arg in *prefix_args {
            cmd.arg(arg);
        }
        cmd.arg(script)
            .env("NODUS_RPC_URL", rpc_url)
            .env("PYTHONPATH", &python_path);
        match cmd.status() {
            Ok(status) => return Ok(status),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e),
        }
    }

    Err(std::io::Error::new(
        std::io::ErrorKind::NotFound,
        "Python 3 interpreter not found (tried py -3, python, python3)",
    ))
}
