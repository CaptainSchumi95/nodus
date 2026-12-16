# Nodus — Technical & Product Specification (v1.0)

## 1. Product Vision
**Nodus** is a blazing-fast, local-first, AI-native desktop modeling studio built in **Rust**. It replaces legacy Java/Eclipse-based tools like Modelio with an instant native engine, a fluid high-DPI infinite canvas, a Git-native folder project format, and real-time Human + AI co-editing.

### Core Design & Engineering Pillars
1. **Instant Performance:** Sub-second startup, 60–120 FPS pan/zoom on an HTML5 Canvas 2D renderer with `devicePixelRatio` scaling, zero UI freezes even on large multi-lane diagrams.
2. **True Model-Diagram Separation:** Domain entities (`Class`, `Interface`, `Enum`, `Actor`, `UseCase`, `Lifeline`, `BpmnTask`, `EpProcess`) live once in `model/*.yaml`; visual projections live in `diagrams/*.json`. Renaming or updating an entity updates every diagram referencing it automatically.
3. **Human + AI Simultaneous Co-Editing:** The GUI is just one client of the Rust `CommandBus`. External AI agents (Claude, Gemini, Cursor via built-in **MCP server**), **Python automation scripts**, or external file edits modify the live model concurrently while the user works on the canvas — with atomic updates, live visual badges, and single-click **`UNDO AI`**.
4. **Git & GitHub Native Workflow:** Projects are clean, human-readable directory structures (`nodus.toml`, `model/*.yaml`, `diagrams/*.json`, `scripts/*.py`) with built-in Git status, commit, branch switching, **Visual Diff** on the canvas, and GitHub repository publish/push support.

---

## 2. Visual & Design Reference Policy

### UI Mockup Inspiration (`./design-refs/`)
Visual concept mockups are provided in `./design-refs/`. Inspect them before implementing the frontend:
- Treat `./design-refs/` as **design, spacing, typography, color, and layout inspiration** — not a rigid pixel-for-pixel constraint. Adapt panel proportions, icon details, and secondary controls naturally where practical while preserving the cohesive dark obsidian studio aesthetic, generous negative space, crisp 1px hairline borders, and tactile feel shown in the mockups.

### Modelio Domain Reference (`./reference/modelio`)
A shallow clone of Modelio Open Source is located at `./reference/modelio`.
- **Extract ONLY domain semantics:** UML 2.5 metamodel entities, visibility/multiplicity syntax, valid relationship rules, and BPMN 2.0 element taxonomy. Summarize findings in `docs/metamodel-reference.md`.
- **Strictly Reject:** Eclipse RCP, OSGi, Java plugin architecture, XMI 1.x monoliths, heavy embedded databases, modal property wizards, and 2005 Swing/SWT styling.

---

## 3. Visual Design System & Typography

### Typography (Condensed Engineering Aesthetic)
Load/bundle open-source fonts matching the tall, narrow, high-impact visual identity:
- **Logo, Top Tabs, Panel Headers & Node Titles:** `'Oswald'`, fallback `'Barlow Condensed'`, `sans-serif` (tall, narrow, uppercase/high-contrast condensed grotesque).
- **Compact UI Controls, Inspector Fields, Badges & Tooltips:** `'Roboto Condensed'`, `sans-serif`.
- **Attributes, Method Signatures, DSL Code, MCP Logs & Multiplicities:** `'Iosevka'`, fallback `'JetBrains Mono'`, monospace (tall, narrow monospace so long signatures fit cleanly inside compact cards without awkward wrapping).

### Color Palette (Obsidian Precision Studio — Dark Mode Default)
- **Canvas Background:** `#0B0D12` with subtle dot grid (`#1B202C`, 20px spacing, smooth opacity fade on zoom-out).
- **Elevated Panels (Workspace Explorer, Inspector, Live DSL, AI Co-Pilot, Floating Docks, Modals):** `rgba(17, 20, 28, 0.86)` with `backdrop-filter: blur(16px)` and `1px solid #232938` borders.
- **Diagram Node Cards:** Vertical gradient `#161B26` to `#121620`, border `1px solid #2A3244`, `8px` corner radius, drop shadow `0 8px 24px rgba(0, 0, 0, 0.45)`.
- **Typography Colors:** Primary `#F1F5F9`, Secondary `#94A3B8`, Muted `#64748B`.
- **Semantic Accents:**
  - Primary / Selection / Active Tab / Human Focus (`YOU`): `#4F8CFF` (Electric Cobalt) with subtle outer glow `rgba(79, 140, 255, 0.25)` and 4 magnetic anchor dots.
  - Interface / Incoming X-Ray / Information / AI Agent Live (`AI AGENT · MCP`): `#38BDF8` (Cyan).
  - Enum / Exclusive Gateway / Rules: `#A78BFA` (Muted Violet).
  - Actor / Use Case / BPMN Start & End / Goal / Git `+ ADDED` / MCP Live Dot: `#34D399` (Emerald).
  - Physical Input / Git `~ MODIFIED`: `#F59E0B` (Amber).
  - BPMN Error / Git `- REMOVED` / Linter Cyclic Error: `#F87171` (Soft Coral).

### Workspace Layout
- **Top Bar (40px):** Nodus geometric N-node logo + `NODUS` wordmark, diagram & mode tabs (`+` menu to add Class, Use Case, Sequence, BPMN 2.0, Eriksson-Penker, X-Ray Map, Git Diff), right-side status pills (`MCP :4812` live dot, Git branch & push status `main +2 · PUSH`, `DSL SPLIT` toggle when applicable, Zoom `%`, `CMD+K`, and primary cobalt `EXPORT` button).
- **Left Panel (Collapsible, 240px — `WORKSPACE` / `EXPLORER`):** Git-aware project directory tree (`nodus.toml`, `model/`, `diagrams/`, `scripts/`) with Git status dots (`M`, `A`, `D`), search filter, and drag-onto-canvas element reuse.
- **Center Viewport:** Dominant infinite canvas (or split `LIVE DSL` code editor + canvas).
- **Right Panel (Collapsible, 280–320px):** Switches smoothly between **Properties Inspector** (`INSPECTOR`) and **AI Co-Pilot & MCP Drawer** (`AI CO-PILOT · MCP`, toggled via `CMD+J`).
- **Bottom-Center Floating Tool Dock:** Glassmorphic pill bar adapting dynamically to the active diagram notation (or step controls in Zen Mode / commit scrubber in Git Diff).

---

## 4. Cargo Workspace & System Architecture

```text
nodus/
├── Cargo.toml                      # Workspace root
├── SPEC.md                         # This specification
├── design-refs/                    # Visual UI concept references
├── docs/
│   └── metamodel-reference.md      # Extracted UML 2.5, BPMN 2.0 & EP semantics
├── crates/
│   ├── nodus-core/                 # 100% pure Rust domain, CommandBus, DSL, Git, SVG/PlantUML
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── model/              # Unified metamodel (UML, BPMN 2.0, Eriksson-Penker)
│   │       ├── diagram/            # Visual nodes, lanes, ports, waypoints, walkthrough steps
│   │       ├── command/            # Transactional CommandBus, Undo/Redo, AI batch grouping
│   │       ├── dsl/                # Two-way Live Split DSL parser & formatter (Sequence & Class)
│   │       ├── linter/             # Live architectural analyzer + 1-click Quick-Fix transforms
│   │       ├── storage/            # Folder project loader/saver (nodus.toml, model/*.yaml, diagrams/*.json)
│   │       ├── git/                # Native Git repo ops (init, status, diff, commit, branch, push/gh)
│   │       └── export/             # Pure Rust Dark & Print-Light SVG + PlantUML exporters
│   ├── nodus-mcp/                  # Embedded MCP Server (stdio + local HTTP/JSON-RPC on :4812)
│   └── nodus-cli/                  # Headless CLI (`nodus exec`, `nodus lint`, `nodus export`, `nodus mcp`)
├── src-tauri/                      # Tauri v2 desktop app, live file watcher (`notify`), IPC bridge
└── apps/
    └── desktop/                    # Vite + strict TypeScript + High-DPI Canvas 2D + minimal UI
```

---

## 5. Complete Functional Scope (v1.0)

### 5.1 Supported Diagram Notations (5 Notations)
1. **UML 2.5 Class Diagram:**
   - Nodes: `Class`, `AbstractClass`, `Interface` (`<<interface>>`), `Enum` (`<<enum>>`), `Package`, `Note`.
   - Inline signature parser (`+ findById(id: UUID): Option<User>`, `- total: Decimal = 0`) with visibility color coding (`+`, `-`, `#`, `~`).
   - Relations: Generalization, Interface Realization, Association, Directed Association, Aggregation, Composition, Dependency, Note Link, multiplicities (`1`, `0..1`, `0..*`, `1..*`).
2. **UML 2.5 Use Case Diagram:**
   - Nodes: `SystemBoundary` container, vector `Actor`, `UseCase` pill/ellipse, `Note`.
   - Relations: Association, `<<include>>`, `<<extend>>`, Generalization.
3. **UML 2.5 Sequence Diagram:**
   - Nodes: `Lifeline` header + vertical dashed line, `ActivationBar`, `CombinedFragment` (`alt`, `opt`, `loop` with guard conditions).
   - Messages: Synchronous Call, Asynchronous Call, Return Message, Self-Call, vertical drag reordering.
4. **BPMN 2.0 Process Diagram:**
   - Nodes: `Pool` with horizontal `Swimlane` partitions and vertical rotated lane titles; `StartEvent`, `IntermediateEvent`, `EndEvent` (Message, Timer, Error); `BoundaryEvent` attached to task edges (e.g., Error Boundary Event); `Task` (User, Service, Script, Send/Receive with top-left icon); `Gateway` (`Exclusive X`, `Parallel +`, `Inclusive O`); `DataStore` cylinder.
   - Relations: Orthogonal `SequenceFlow` (with condition labels), cross-lane dashed `MessageFlow`, dotted `DataAssociation`.
5. **Eriksson-Penker Business Process Diagram (Native Support):**
   - Authentic notation unavailable natively in Modelio:
   - Center right-pointing pentagon process block-arrow (`<<process>>`).
   - Left incoming Input cards (`<<information>>`, `<<physical>>`).
   - Right outgoing Output cards (`<<physical>>`, `<<information>>`).
   - Top downward Goal cloud nodes (`<<goal>>` with dashed `<<achieve>>` arrow) and Controlling Rules (`<<information>>` with solid `<<control>>` arrow).
   - Bottom upward Supporting Resources (`<<people>>`, `<<system>>` with solid `<<supply>>` arrows).

### 5.2 Signature UX & Productivity Modes
1. **Live Split DSL (`DSL SPLIT`):**
   - Toggleable side-by-side code editor (`LIVE DSL`) synced bidirectionally in real time with the active Sequence or Class diagram. Editing DSL text updates the diagram instantaneously; moving or editing elements on the canvas updates the DSL text cleanly.
2. **X-Ray Dependency Map & Live Linter (`XRAY_MAP` + `Alt + Hover`):**
   - Dims unrelated elements to ~25% opacity and illuminates incoming dependencies (cyan), outgoing dependencies (cobalt), and architectural warnings (coral).
   - Displays Impact Radius metrics in Inspector, a bottom-right interactive **Minimap**, and floating **Quick-Fix** cards for live linter findings (e.g. *Cyclic Dependency* -> 1-click *Extract Interface*, *God Class*, *Unreachable BPMN Step*).
3. **Git-Native Visual Diff (`GIT_DIFF`):**
   - Compares any two Git branches or commits directly on the diagram canvas:
     - `+ ADDED` nodes/edges glow emerald green (`#34D399`).
     - `~ MODIFIED` nodes show an amber border (`#F59E0B`) with inline green/red diff bars on changed attributes/methods.
     - `- REMOVED` nodes render as faded dashed coral ghost cards (`#F87171`) toggleable via `SHOW GHOSTS`.
   - Bottom **Commit Timeline Scrubber** lets the user step through recent commits visually.
4. **Zen Presentation Mode (`F`):**
   - Hides all sidebars, tabs, and toolbars (`ESC` to exit). Steps through architectural walkthrough stages (`01 / 05`), spotlighting active nodes/arrows with a floating explanation card, dimmed surrounding context, and a cursor laser pointer.
5. **Global Command Palette (`CMD+K` / `CTRL+K`):**
   - Raycast/Linear-style fuzzy command search with keyboard navigation and shortcut badges for creating diagrams/elements, switching modes, running Python/MCP scripts, Git commit/push, and exporting.

### 5.3 AI-Native Co-Editing, MCP Server, Python SDK & Git Workflow
1. **Unified Transactional `CommandBus` + Live File Watcher:**
   - Every mutation — from GUI pointer events, MCP tool calls, Python scripts, or external `.yaml`/`.json` file changes watched via `notify` — executes atomically through `nodus-core`'s `CommandBus`, emits live delta events to the frontend without resetting user selection or camera viewport, and tags AI actions (`AI AGENT · MCP`) so a single **`UNDO AI`** button reverts the entire agent operation.
2. **Embedded MCP Server (`nodus-mcp`):**
   - Implements the Model Context Protocol over `stdio` (for Claude Desktop / Gemini CLI / Antigravity / Cursor) and local HTTP/JSON-RPC (`127.0.0.1:4812`).
   - Exposes structured tools: `get_workspace_summary`, `list_diagrams`, `get_diagram`, `create_class`, `update_class_members`, `create_use_case_element`, `create_sequence_flow`, `create_bpmn_element`, `create_ep_process`, `connect_elements`, `apply_dsl`, `auto_layout`, `run_linter`, `export_svg`.
3. **Python Automation SDK & Headless CLI:**
   - Every Nodus project folder automatically includes `scripts/nodus_sdk.py` (a clean, zero-external-dependency Python client communicating with Nodus over `127.0.0.1:4812` or headless `nodus exec`), allowing ChatGPT or any Python script to programmatically build or refactor diagrams while the user watches live updates in the desktop window.
4. **Collapsible AI Co-Pilot Sidebar (`CMD+J`):**
   - Built-in right-hand drawer connecting to configurable LLM APIs (Gemini, Claude, OpenAI, or local Ollama), displaying natural-language chat, real-time MCP tool call execution logs, and a 1-click **`UNDO AI`** rollback button.
5. **Git & GitHub Folder Integration:**
   - Native Git operations (`git2` crate + optional `gh` CLI integration for creating/pushing GitHub repos): initialize repo, view file status badges (`M`, `A`, `D`) in the Workspace Explorer, commit changes, switch branches, and push/publish to GitHub directly from the top bar or Command Palette.

---

## 6. Quality Bar & Definition of Done
1. `cargo test --workspace` passes 100% across `nodus-core`, `nodus-mcp`, and `nodus-cli`.
2. `cargo clippy --workspace -- -D warnings` passes with zero warnings.
3. `npm run typecheck` and `npm run build` in `apps/desktop` pass with zero errors.
4. `cargo check --manifest-path src-tauri/Cargo.toml` passes cleanly, and launching Nodus loads a rich multi-diagram showcase workspace (*E-Commerce Order Platform* with Class, Sequence, BPMN 2.0, and Eriksson-Penker diagrams) ready to edit, present, diff, script via MCP/Python, and export.
5. Zero `todo!()`, `unimplemented!()`, or dead UI buttons.