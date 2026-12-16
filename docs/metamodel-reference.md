# Nodus Metamodel Reference (UML 2.5, BPMN 2.0 & Eriksson-Penker)

This document defines the clean, strongly-typed metamodel subset implemented by `crates/nodus-core`, derived from the UML 2.5 and BPMN 2.0 domain semantics verified against `./reference/modelio` (`HEAD` commit `d3c773fe`) plus native Eriksson-Penker Business Process modeling.

## 1. Architectural Rejection Policy

From `./reference/modelio`, **only** domain semantics (metaclass taxonomy, visibility/aggregation/interaction enums, and relationship creation rules) were extracted. Nodus explicitly **rejects**:
- Eclipse RCP / OSGi plugin manifests and service registries
- EMF/JDBM binary persistence and XMI 1.x/2.x monolithic serialization
- Java Swing/SWT/GEF edit-part hierarchies and modal property wizards

Instead, Nodus stores models as deterministic, Git-native text files (`nodus.toml`, `model/*.yaml`, `diagrams/*.json`, `scripts/*.py`) mutated exclusively via the Rust `CommandBus`.

---

## 2. UML 2.5 Subset

### 2.1 Classifiers, Containers & Annotations
Verified against `org.modelio.metamodel.uml.statik.*`:
- **`Class`**: Concrete classifier with `is_active`, `attributes`, and `operations`.
- **`AbstractClass`**: Abstract classifier (`is_abstract = true` semantics), rendered with italic/muted header cue.
- **`Interface`**: Contract classifier (`<<interface>>`), attributes (constants) and operation signatures.
- **`Enum`**: `Enumeration` with ordered `literals: Vec<String>` (`<<enum>>`).
- **`PackageNode`**: Visual namespace container (`Package`).
- **`Note`**: Documentation annotation attachable via `NoteLink`.

### 2.2 Visibility & Member Signatures
Verified against `VisibilityMode.java`:
- `+` `Public` (`PUBLIC`)
- `-` `Private` (`PRIVATE`)
- `#` `Protected` (`PROTECTED`)
- `~` `Package` (`PACKAGEVISIBILITY`)

Attribute syntax: `[+|-|#|~] name: Type [= defaultValue]`
Operation syntax: `[+|-|#|~] name(param1: Type1, param2: Type2): ReturnType`

### 2.3 Class Diagram Relations & Validation
Verified against `AggregationKind.java`, `Generalization.java`, `InterfaceRealization.java`:
- `Generalization` (hollow triangle, solid): `Class|AbstractClass|Interface|Actor|UseCase` -> matching/compatible classifier; no self-loops.
- `Realization` (hollow triangle, dashed): `Class|AbstractClass` -> `Interface`; no self-loops.
- `Association` / `DirectedAssociation`: Any two classifiers (`Class`, `AbstractClass`, `Interface`, `Enum`, `Actor`, `UseCase`); supports `source_multiplicity` / `target_multiplicity` (`1`, `0..1`, `0..*`, `1..*`, `*`).
- `Aggregation` (hollow diamond, `KINDISAGGREGATION`) / `Composition` (filled diamond, `KINDISCOMPOSITION`): Classifier -> Classifier; no self-loops.
- `Dependency` (open arrow, dashed): Any classifier/package -> any classifier/package.
- `NoteLink` (dashed line): At least one endpoint must be `Note`.

### 2.4 Use Case Model
Verified against `org.modelio.metamodel.uml.behavior.usecaseModel.*`:
- **`Actor`**: External human or system role (`Actor.java`).
- **`UseCase`**: System capability (`UseCase.java`) with optional `extension_points`.
- **`SystemBoundary`**: Visual system scope container enclosing `UseCase`s.
- Relations (`UseCaseDependency.java`):
  - `Association`: `Actor` <-> `UseCase` (or `Actor` <-> `Actor` via `Generalization`).
  - `Include` (`<<include>>`, dashed arrow): `UseCase` -> `UseCase`, no self-loops.
  - `Extend` (`<<extend>>`, dashed arrow): `UseCase` -> `UseCase`, no self-loops.

### 2.5 Interaction / Sequence Model
Verified against `org.modelio.metamodel.uml.behavior.interactionModel.*`:
- **`Lifeline`**: Participant with `role` (`Actor`, `Service`, `Entity`, `Boundary`, `Database`, `Generic`) and optional `represents_element_id` linking to a domain `Class`/`Interface`/`Actor`.
- **`CombinedFragment`**: Interaction operator (`InteractionOperator.java` subset: `Alt`, `Opt`, `Loop`, `Break`, `Par`) with ordered `operands: Vec<FragmentOperand>` carrying guard conditions (e.g., `[approved]`, `[declined]`).
- **Messages** (`MessageSort.java` subset):
  - `SyncMessage` (`SYNCCALL`, solid line, filled arrowhead)
  - `AsyncMessage` (`ASYNCCALL`, solid line, open arrowhead)
  - `ReturnMessage` (`RETURNMESSAGE`, dashed line, open arrowhead)
  - `CreateMessage` (`CREATEMESSAGE`), `DestroyMessage` (`DESTROYMESSAGE`)
  - Ordered vertically by `order: i32`, with optional `fragment_id` & `operand_index`.

---

## 3. BPMN 2.0 Subset

Verified against `org.modelio.metamodel.bpmn.*`:
- **Containers** (`processCollaboration/`): `Pool` (`BpmnParticipant`/`BpmnProcess`), `Swimlane` (`BpmnLane`, partitioned inside a `Pool` with `parent_node_id`).
- **Events** (`events/`): `BpmnEvent` with `event_kind`: `Start`, `IntermediateCatch`, `IntermediateThrow`, `End`, `Boundary` (with `attached_to_id` referencing a `BpmnTask`), and `trigger`: `None`, `Message`, `Timer`, `Error`, `Signal`, `Terminate`.
- **Activities** (`activities/`): `BpmnTask` with `task_kind`: `Generic`, `User`, `Service`, `Script`, `Send`, `Receive`, `Manual`, plus optional `implementation`, `timeout_ms`, `error_code`, `retry_policy`.
- **Gateways** (`gateways/`): `BpmnGateway` with `gateway_kind`: `Exclusive` (`X`), `Parallel` (`+`), `Inclusive` (`O`).
- **Data** (`objects/`): `DataStore` (`BpmnDataStore` cylinder).

### BPMN Link Validation Rules
Verified against Modelio's `BpmnSequenceFlowCreationExpert`, `BpmnMessageFlowCreationExpert`, and `BpmnDataAssociationCreationExpert`:
1. **`SequenceFlow`**:
   - No self-loops (`source_id != target_id`).
   - Source must be a BPMN flow node (`BpmnTask`, `BpmnGateway`, or `BpmnEvent` where `event_kind != End`).
   - Target must be a BPMN flow node (`BpmnTask`, `BpmnGateway`, or `BpmnEvent` where `event_kind != Start && event_kind != Boundary`).
   - Cannot connect directly to/from `DataStore`, `Pool`, or `Swimlane`.
   - May cross `Swimlane`s within the same `Pool`.
2. **`MessageFlow`**:
   - No self-loops.
   - Modelio's strict `BpmnMessageFlowCreationExpert` requires crossing distinct `BpmnProcess`/`BpmnParticipant` (`Pool`) contexts.
   - **Nodus pragmatic extension:** Because single-pool collaboration diagrams commonly depict cross-lane message handoffs (e.g., Customer lane to Order Engine lane), Nodus permits `MessageFlow` between elements in **different `Pool`s OR different `Swimlane`s**, and emits a non-blocking `Info` diagnostic (`BPMN002`) when both endpoints share the same `Pool`.
3. **`DataAssociation`**:
   - Strictly XOR: exactly one endpoint must be `DataStore` (`BpmnItemAwareElement`), and the other must be a `BpmnTask` or `BpmnEvent`.

---

## 4. Eriksson-Penker Business Process Notation (Native)

Unavailable natively in Modelio; implemented first-class in Nodus:
- **`EpProcess`** (`<<process>>`): Central right-pointing pentagon block-arrow representing a business process.
- **`EpResource`**:
  - `Information` (`<<information>>`) — incoming/outgoing data, or controlling rule when `is_rule = true`
  - `Physical` (`<<physical>>`) — physical material/goods input or output
  - `People` (`<<people>>`) — human/team supporting resource
  - `System` (`<<system>>`) — IT/software supporting resource
- **`EpGoal`** (`<<goal>>`): Business objective cloud with optional `metric` target.
- **EP Relations**:
  - `EpInput`: `EpResource` (`Information`|`Physical`) -> `EpProcess`
  - `EpOutput`: `EpProcess` -> `EpResource` (`Information`|`Physical`)
  - `EpControl` (`<<control>>`, solid downward arrow): `EpResource` (rule) -> `EpProcess`
  - `EpAchieve` (`<<achieve>>`, dashed downward arrow): `EpGoal` -> `EpProcess`
  - `EpSupply` (`<<supply>>`, solid upward arrow): `EpResource` (`People`|`System`) -> `EpProcess`

---

## 5. Git-Native Project Layout

Every Nodus project directory uses deterministic, diff-friendly files:
```text
<project-root>/
├── nodus.toml                 # Project metadata, IDs, default_diagram_id, package manifest
├── model/
│   └── <package-slug>.yaml    # Deterministic BTreeMap-sorted elements & relations per package
├── diagrams/
│   └── <diagram-slug>.json    # Visual projection: nodes (x,y,w,h,pinned), edges (ports,waypoints), walkthrough steps
└── scripts/
    ├── nodus_sdk.py           # Auto-generated zero-dependency Python 3 client for 127.0.0.1:4812
    └── *.py                   # User/AI automation scripts runnable via UI or `nodus exec`
```
