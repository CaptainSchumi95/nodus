use std::process::Command;

#[test]
fn cli_init_lint_and_export_svg() {
    let bin = env!("CARGO_BIN_EXE_nodus");
    let temp = tempfile::tempdir().unwrap();
    let ws = temp.path().join("demo");

    // 1. nodus init --showcase
    let out_init = Command::new(bin)
        .args(["init", ws.to_str().unwrap(), "--showcase"])
        .output()
        .unwrap();
    assert!(
        out_init.status.success(),
        "init failed: {}",
        String::from_utf8_lossy(&out_init.stderr)
    );
    assert!(ws.join("nodus.toml").exists());
    assert!(ws.join("scripts").join("nodus_sdk.py").exists());

    // 2. nodus lint --json
    let out_lint = Command::new(bin)
        .args(["lint", "--workspace", ws.to_str().unwrap(), "--json"])
        .output()
        .unwrap();
    assert!(out_lint.status.success());
    let lint_json: serde_json::Value = serde_json::from_slice(&out_lint.stdout).unwrap();
    assert!(lint_json.is_array());
    assert!(!lint_json.as_array().unwrap().is_empty());

    // 3. nodus export --format svg
    let svg_path = temp.path().join("order_system.svg");
    let out_exp = Command::new(bin)
        .args([
            "export",
            "--format",
            "svg",
            "--diagram",
            "ORDER_SYSTEM",
            "--theme",
            "light",
            "--workspace",
            ws.to_str().unwrap(),
            "--output",
            svg_path.to_str().unwrap(),
        ])
        .output()
        .unwrap();
    assert!(out_exp.status.success());
    let svg = std::fs::read_to_string(&svg_path).unwrap();
    assert!(svg.contains("<svg") && svg.contains("#FFFFFF"));
}
