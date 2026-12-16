#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|a| a == "--mcp-stdio") {
        let mut rpc_url = "http://127.0.0.1:4812".to_string();
        let mut idx = 0usize;
        while idx < args.len() {
            if args[idx] == "--rpc-url" {
                if let Some(val) = args.get(idx + 1) {
                    rpc_url = val.clone();
                    idx += 2;
                    continue;
                }
            }
            idx += 1;
        }
        let mcp_url = if rpc_url.trim_end_matches('/').ends_with("/mcp") {
            rpc_url.trim_end_matches('/').to_string()
        } else {
            format!("{}/mcp", rpc_url.trim_end_matches('/'))
        };

        let rt = match tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
        {
            Ok(rt) => rt,
            Err(err) => {
                eprintln!("Failed to start Tokio runtime for Nodus MCP bridge: {err}");
                std::process::exit(1);
            }
        };
        if let Err(err) = rt.block_on(nodus_mcp::stdio::proxy_stdio_to_http(&mcp_url)) {
            eprintln!("Nodus MCP stdio bridge error: {err}");
            std::process::exit(1);
        }
        return;
    }

    nodus_desktop::run();
}
