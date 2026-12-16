<p align="center">
  <img src="logos/rect5.png" width="128" alt="Nodus" />
</p>

# Nodus

**Nodus** is a local-first, dark-mode, AI-native desktop modeling studio built in **Rust**, **Tauri v2**, and a **High-DPI HTML5 Canvas 2D** renderer. It supports **UML 2.5** (Class, Use Case, Sequence), **BPMN 2.0**, and native **Eriksson-Penker Business Process** diagrams with Git-native directory storage, live bidirectional DSL, X-Ray dependency analysis, Git Visual Diff, Zen presentation mode, an embedded **MCP server**, and a zero-dependency **Python Automation SDK**.

---

## Launching Nodus

### Desktop App (Development)
```powershell
npm --prefix apps/desktop run tauri -- dev
```
Or, if you have `tauri-cli` (`v2`) installed globally (`cargo install tauri-cli --version "^2"`):
```powershell
cargo tauri dev
```

### Desktop App (Production Bundle)
```powershell
npm --prefix apps/desktop run tauri -- build
# or: cargo tauri build
```

On first launch, Nodus automatically initializes and opens the **E-Commerce Order Platform** showcase workspace containing all 5 diagram notations (`ORDER_SYSTEM`, `FULFILLMENT_BPMN`, `ERIKSSON_PENKER`, `CHECKOUT_SEQ`, `USE_CASES`), `scripts/nodus_sdk.py`, `scripts/demo_add_notification.py`, and an initial 2-commit Git history ready for `GIT_DIFF`.

---

## Connecting External AI Agents via MCP

When Nodus is running, its embedded Model Context Protocol (MCP) server listens on `127.0.0.1:4812` (`POST /mcp`, `POST /batch`, `GET /sse`, `GET /health`).

### Claude Desktop / Cursor / Gemini CLI (`stdio` bridge)
Build or install `nodus-cli` (`cargo build -p nodus-cli`), then add Nodus to your MCP client configuration:

```json
{
  "mcpServers": {
    "nodus": {
      "command": "nodus",
      "args": ["mcp", "--rpc-url", "http://127.0.0.1:4812"]
    }
  }
}
```

For headless `stdio` mode directly against a project folder (even when the desktop app is closed):
```powershell
nodus mcp --workspace path\to\your-project --standalone
```

Every MCP or AI Co-Pilot mutation executes atomically through `nodus-core`'s `CommandBus`, highlights affected nodes with `AI AGENT · MCP`, and can be reverted in one click via **`UNDO AI`**.

---

## Python Automation SDK (`scripts/nodus_sdk.py`)

Every Nodus workspace automatically includes `scripts/nodus_sdk.py` (zero external dependencies, Python 3 stdlib only). Run any script against the live desktop window (watching nodes appear in real time) or headlessly via `nodus exec`:

```powershell
# Runs against the live desktop window on :4812 if open, or spins up an ephemeral MCP server
nodus exec path\to\project\scripts\demo_add_notification.py --workspace path\to\project
```

You can also click the green Play button next to any `scripts/*.py` file inside the **Workspace Explorer** or **AI Co-Pilot** drawer.

---

## Headless CLI (`nodus`)

```powershell
nodus init my-arch --showcase
nodus lint --workspace my-arch --json
nodus export --workspace my-arch --diagram ORDER_SYSTEM --format svg --theme light --output order.svg
nodus export --workspace my-arch --diagram CHECKOUT_SEQ --format plantuml --output checkout.puml
nodus serve --workspace my-arch --port 4812
```

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Cmd+K` / `Ctrl+K` | Global Command Palette |
| `Cmd+J` / `Ctrl+J` | Toggle AI Co-Pilot & MCP Drawer |
| `F` | Enter / Exit Zen Presentation Mode |
| `Esc` | Exit Zen Mode / Close Modal / Return to Select |
| `Alt + Hover` | Quick X-Ray Dependency Peek |
| `Space + Drag` / `H` | Pan Canvas |
| `V` | Select Tool |
| `0` | Fit Diagram to Viewport |
| `Cmd+Z` / `Cmd+Shift+Z` | Undo / Redo |
| `Delete` / `Backspace` | Remove Selected Nodes / Edge |
