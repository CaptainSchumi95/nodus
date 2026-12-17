import { ARCHI_CONCEPT_MAP, ARCHI_RELATIONS } from '../canvas/archimate';
import {
  DIAGRAM_TYPE_CATALOG,
  findToolHint,
  getDockTools,
  getPaletteSections,
  RELATION_OPTIONS,
  type DiagramTypeInfo,
  type PaletteSection,
  type RelationOption,
  type ToolSpec,
} from '../canvas/palette';
import type { Locale } from '../settings/types';
import type { ActiveTool, DiagramKind, RelationKind } from '../types/nodus';

const SK_DIAGRAM_CATALOG: Record<
  DiagramKind,
  { group: DiagramTypeInfo['group']; title: string; defaultName: string; description: string }
> = {
  class: {
    group: 'UML 2.5',
    title: 'Diagram tried (Class)',
    defaultName: 'Diagram tried',
    description:
      'Modeluje doménové entity, triedy, rozhrania, enumy, atribúty, operácie a štrukturálne vzťahy (dedičnosť, kompozícia, závislosti).',
  },
  use_case: {
    group: 'UML 2.5',
    title: 'Diagram prípadov použitia',
    defaultName: 'Prípady použitia',
    description:
      'Zachytáva externých aktérov, hranice systému, funkčné prípady použitia a závislosti <<include>> / <<extend>>.',
  },
  sequence: {
    group: 'UML 2.5',
    title: 'Sekvenčný diagram',
    defaultName: 'Sekvenčný diagram',
    description:
      'Vizualizuje chronologickú výmenu správ medzi účastníkmi (lifelines), aktivačné bloky a kombinované fragmenty alt / opt / loop.',
  },
  activity: {
    group: 'UML 2.5',
    title: 'Diagram aktivít (Activity)',
    defaultName: 'Diagram aktivít',
    description:
      'Modeluje tok aktivít, rozhodovacie uzly, paralelné vetvenie (Fork/Join) a zodpovednostné dráhy.',
  },
  state_machine: {
    group: 'UML 2.5',
    title: 'Stavový diagram (State Machine)',
    defaultName: 'Stavový diagram',
    description:
      'Zachytáva životný cyklus stavov (entry / do / exit), počiatočný/koncový stav a prechody s podmienkami.',
  },
  component: {
    group: 'UML 2.5',
    title: 'Diagram komponentov a nasadenia',
    defaultName: 'Diagram komponentov',
    description:
      'Modeluje modulárne UML komponenty, rozhrania, artefakty a 3D uzly nasadenia (Deployment Nodes).',
  },
  bpmn: {
    group: 'BPMN 2.0',
    title: 'BPMN procesný diagram',
    defaultName: 'BPMN proces',
    description:
      'Modeluje biznis procesy naprieč bazénmi, dráhami, udalosťami, úlohami, bránami a dátovými úložiskami.',
  },
  eriksson_penker: {
    group: 'Business Modeling',
    title: 'Eriksson-Penker proces',
    defaultName: 'Eriksson-Penker proces',
    description:
      'Modeluje procesy na vysokej úrovni so vstupmi, výstupmi, riadiacimi pravidlami, cieľmi (<<achieve>>) a podpornými zdrojmi.',
  },
  archimate_view: {
    group: 'ArchiMate 3.2',
    title: 'ArchiMate 3.2 pohľad (View)',
    defaultName: 'Vrstvový pohľad architektúry',
    description:
      'Podniková architektúra podľa štandardu ArchiMate 3.2 cez stratégie, biznis, aplikácie, technológie, motiváciu a migráciu.',
  },
  archimate_sketch: {
    group: 'ArchiMate 3.2',
    title: 'Architektonický náčrt (Sketch)',
    defaultName: 'Architektonický náčrt',
    description:
      'Voľná workshopová tabuľa s lepiacimi lístkami, zoskupeniami a ľahkými väzbami.',
  },
};

const SK_RELATIONS: Record<RelationKind, { label: string; description: string }> = {
  association: { label: 'Asociácia', description: 'Štrukturálny vzťah medzi dvoma prvkami' },
  directed_association: { label: 'Smerovaná asoc.', description: 'Navigovateľná asociácia smerom k cieľu' },
  aggregation: { label: 'Agregácia', description: 'Zdieľané vlastníctvo celok–časť (prázdny kosoštvorec)' },
  composition: { label: 'Kompozícia', description: 'Výlučné životné vlastníctvo (plný kosoštvorec)' },
  generalization: { label: 'Generalizácia', description: 'Dedičnosť triedy alebo rozhrania (plná šípka)' },
  realization: { label: 'Realizácia', description: 'Trieda implementuje rozhranie (čiarkovaná šípka)' },
  dependency: { label: 'Závislosť', description: 'Použitie alebo závislosť medzi prvkami (čiarkovaná)' },
  note_link: { label: 'Prepojenie pozn.', description: 'Pripája dokumentačnú poznámku k prvku modelu' },
  include: { label: '<<include>>', description: 'Základný prípad použitia vždy volá cieľový prípad' },
  extend: { label: '<<extend>>', description: 'Voliteľné rozšírenie pripojené k základnému prípadu' },
  sync_message: { label: 'Synchrónne volanie', description: 'Blokujúce synchrónne volanie (plná šípka)' },
  async_message: { label: 'Asynchrónne volanie', description: 'Asynchrónny signál / správa (otvorená šípka)' },
  return_message: { label: 'Návratová správa', description: 'Odpoveď späť volajúcemu (čiarkovaná šípka)' },
  create_message: { label: 'Vytvorenie', description: 'Inštancuje cieľového účastníka' },
  destroy_message: { label: 'Zničenie', description: 'Ukončí životnosť cieľového účastníka' },
  control_flow: { label: 'Riadiaci tok', description: 'Prechod riadenia medzi akciami a uzlami' },
  object_flow: { label: 'Dátový tok', description: 'Čiarkovaný tok dát alebo objektu medzi akciami' },
  transition: { label: 'Prechod (Transition)', description: 'Prechod medzi stavmi pri udalosti alebo podmienke' },
  sequence_flow: { label: 'Sekvenčný tok', description: 'Poradie riadenia medzi úlohami, bránami a udalosťami' },
  message_flow: { label: 'Tok správ', description: 'Komunikácia medzi bazénmi alebo dráhami (čiarkovaná)' },
  data_association: { label: 'Dátová väzba', description: 'Číta alebo zapisuje do dátového úložiska' },
  ep_input: { label: 'Vstup', description: 'Informačný alebo fyzický vstup spracovaný procesom' },
  ep_output: { label: 'Výstup', description: 'Fyzický alebo informačný výstup vytvorený procesom' },
  ep_control: { label: '<<control>>', description: 'Pravidlo alebo politika riadiaca proces' },
  ep_achieve: { label: '<<achieve>>', description: 'Cieľ dosiahnutý vykonaním procesu (čiarkovaná)' },
  ep_supply: { label: '<<supply>>', description: 'Ľudia alebo IT systém podporujúci proces' },
  archi_composition: { label: 'Kompozícia', description: 'Silný vzťah celok–časť v ArchiMate' },
  archi_aggregation: { label: 'Agregácia', description: 'Voľnejšie združené zoskupenie prvkov' },
  archi_assignment: { label: 'Priradenie', description: 'Priraďuje aktívnemu prvku správanie alebo artefakt' },
  archi_realization: { label: 'Realizácia', description: 'Konkrétnejší prvok realizuje službu alebo požiadavku' },
  archi_serving: { label: 'Poskytovanie', description: 'Poskytuje službu cieľovému prvku' },
  archi_access: { label: 'Prístup', description: 'Prístup procesu alebo funkcie k dátam/objektu' },
  archi_influence: { label: 'Vplyv', description: 'Pozitívny alebo negatívny vplyv na motiváciu' },
  archi_association: { label: 'Asociácia', description: 'Všeobecné sémantické prepojenie' },
  archi_triggering: { label: 'Spúšťanie', description: 'Časová alebo príčinná postupnosť' },
  archi_flow: { label: 'Tok', description: 'Prenos dát, hodnoty alebo materiálu' },
  archi_specialization: { label: 'Špecializácia', description: 'Dedičnosť rovnakého konceptového typu' },
};

const SK_TOOLS: Partial<
  Record<ActiveTool, { label: string; shortLabel: string; description: string; hint: string }>
> = {
  create_class: {
    label: 'Trieda',
    shortLabel: 'Trieda',
    description: 'Vytvoriť konkrétnu UML triedu',
    hint: 'TRIEDA · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_abstract_class: {
    label: 'Abstraktná trieda',
    shortLabel: 'Abstr.',
    description: 'Vytvoriť abstraktnú UML triedu',
    hint: 'ABSTRAKTNÁ TRIEDA · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_interface: {
    label: 'Rozhranie',
    shortLabel: 'Rozhr.',
    description: 'Vytvoriť UML <<interface>> kontrakt',
    hint: 'ROZHRANIE · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_enum: {
    label: 'Enumerácia',
    shortLabel: 'Enum',
    description: 'Vytvoriť UML <<enum>> so zoznamom hodnôt',
    hint: 'ENUM · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_package_node: {
    label: 'Balík (Package)',
    shortLabel: 'Balík',
    description: 'Vložiť UML kontajner balíka',
    hint: 'BALÍK · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_note: {
    label: 'Poznámka',
    shortLabel: 'Pozn.',
    description: 'Vložiť dokumentačnú poznámku',
    hint: 'POZNÁMKA · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  add_attribute: {
    label: 'Atribút',
    shortLabel: 'Atrib.',
    description: 'Kliknutím na Triedu/Rozhranie pridáte atribút',
    hint: 'ATRIBÚT · Kliknite na Triedu alebo Rozhranie na plátne · Esc zrušiť',
  },
  add_operation: {
    label: 'Operácia',
    shortLabel: 'Metóda()',
    description: 'Kliknutím na Triedu/Rozhranie pridáte metódu',
    hint: 'OPERÁCIA · Kliknite na Triedu alebo Rozhranie na plátne · Esc zrušiť',
  },
  add_literal: {
    label: 'Hodnota enumu',
    shortLabel: 'Hodnota',
    description: 'Kliknutím na Enum pridáte konštantu',
    hint: 'HODNOTA ENUMU · Kliknite na uzol Enum na plátne · Esc zrušiť',
  },
  create_actor: {
    label: 'Aktér',
    shortLabel: 'Aktér',
    description: 'Vytvoriť externú rolu aktéra',
    hint: 'AKTÉR · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_use_case: {
    label: 'Prípad použitia',
    shortLabel: 'Use Case',
    description: 'Vytvoriť elipsu prípadu použitia',
    hint: 'PRÍPAD POUŽITIA · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_boundary: {
    label: 'Hranica systému',
    shortLabel: 'Hranica',
    description: 'Vložiť rám hranice systému',
    hint: 'HRANICA SYSTÉMU · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_lifeline_actor: {
    label: 'Aktér (Lifeline)',
    shortLabel: 'Aktér',
    description: 'Pridať účastníka typu Aktér',
    hint: 'AKTÉR (LIFELINE) · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_lifeline: {
    label: 'Služba (Lifeline)',
    shortLabel: 'Účastník',
    description: 'Pridať účastníka typu Služba / Objekt',
    hint: 'ÚČASTNÍK · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_lifeline_db: {
    label: 'Databáza (Lifeline)',
    shortLabel: 'Databáza',
    description: 'Pridať účastníka typu Databáza',
    hint: 'DATABÁZA · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_fragment_alt: {
    label: 'ALT fragment',
    shortLabel: 'Alt',
    description: 'Vložiť podmienený fragment ALT [if / else]',
    hint: 'ALT FRAGMENT · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_fragment_opt: {
    label: 'OPT fragment',
    shortLabel: 'Opt',
    description: 'Vložiť voliteľný fragment OPT',
    hint: 'OPT FRAGMENT · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_fragment_loop: {
    label: 'LOOP fragment',
    shortLabel: 'Loop',
    description: 'Vložiť opakovací fragment LOOP',
    hint: 'LOOP FRAGMENT · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_bpmn_pool: {
    label: 'Bazén (2 dráhy)',
    shortLabel: 'Bazén',
    description: 'Vytvoriť kontajner Pool s dvoma dráhami',
    hint: 'BPMN BAZÉN · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_bpmn_lane: {
    label: 'Dráha (Swimlane)',
    shortLabel: 'Dráha',
    description: 'Pridať vodorovnú dráhu (Swimlane)',
    hint: 'DRÁHA (SWIMLANE) · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_bpmn_start: {
    label: 'Začiatok (Start)',
    shortLabel: 'Start',
    description: 'BPMN počiatočná udalosť',
    hint: 'POČIATOČNÁ UDALOSŤ · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_bpmn_intermediate: {
    label: 'Správa (Event)',
    shortLabel: 'Správa',
    description: 'Priebežná udalosť zachytenia/odoslania správy',
    hint: 'UDALOSŤ SPRÁVY · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_bpmn_boundary_error: {
    label: 'Chybová hranica',
    shortLabel: 'Chyba',
    description: 'Kliknutím na Úlohu pripojíte chybovú hraničnú udalosť',
    hint: 'CHYBOVÁ HRANICA · Kliknite na BPMN Úlohu pre pripojenie · Esc zrušiť',
  },
  create_bpmn_end: {
    label: 'Koniec (End)',
    shortLabel: 'Koniec',
    description: 'BPMN koncová udalosť procesu',
    hint: 'KONCOVÁ UDALOSŤ · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_bpmn_task: {
    label: 'Servisná úloha',
    shortLabel: 'Úloha',
    description: 'Automatizovaná servisná úloha BPMN',
    hint: 'BPMN ÚLOHA · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_bpmn_task_user: {
    label: 'Používateľská úloha',
    shortLabel: 'User',
    description: 'Úloha vyžadujúca ľudskú interakciu',
    hint: 'USER ÚLOHA · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_bpmn_task_send: {
    label: 'Odosielacia úloha',
    shortLabel: 'Odoslať',
    description: 'Úloha odoslania odchádzajúcej správy',
    hint: 'SEND ÚLOHA · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_bpmn_task_script: {
    label: 'Skriptová úloha',
    shortLabel: 'Skript',
    description: 'Úloha vykonávajúca skript',
    hint: 'SCRIPT ÚLOHA · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_bpmn_gateway_xor: {
    label: 'Výlučná brána (X)',
    shortLabel: 'XOR',
    description: 'BPMN exkluzívne vetvenie (X)',
    hint: 'XOR BRÁNA · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_bpmn_gateway_and: {
    label: 'Paralelná brána (+)',
    shortLabel: 'AND',
    description: 'Paralelné vetvenie a spojenie (+)',
    hint: 'AND BRÁNA · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_bpmn_gateway_or: {
    label: 'Inkluzívna brána (O)',
    shortLabel: 'OR',
    description: 'Inkluzívna podmienená brána (O)',
    hint: 'OR BRÁNA · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_bpmn_datastore: {
    label: 'Dátové úložisko',
    shortLabel: 'Úložisko',
    description: 'Valec perzistentného dátového úložiska BPMN',
    hint: 'DÁTOVÉ ÚLOŽISKO · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_ep_process: {
    label: 'Proces',
    shortLabel: 'Proces',
    description: 'Eriksson-Penker <<process>> šípka',
    hint: 'EP PROCES · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_ep_goal: {
    label: 'Cieľ',
    shortLabel: 'Cieľ',
    description: 'Biznis <<goal>> obláčik',
    hint: 'EP CIEĽ · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_ep_info: {
    label: 'Informácia',
    shortLabel: 'Info',
    description: 'Informačný vstup/výstup',
    hint: 'EP INFORMÁCIA · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_ep_rule: {
    label: 'Riadiace pravidlo',
    shortLabel: 'Pravidlo',
    description: 'Riadiace pravidlo alebo SLA politika',
    hint: 'EP PRAVIDLO · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_ep_people: {
    label: 'Ľudia / Tím',
    shortLabel: 'Ľudia',
    description: 'Podporný tím alebo ľudská rola',
    hint: 'EP ĽUDIA · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_ep_physical: {
    label: 'Fyzický objekt',
    shortLabel: 'Fyzický',
    description: 'Fyzický materiál alebo zásielka',
    hint: 'EP FYZICKÝ OBJEKT · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_ep_system: {
    label: 'IT systém',
    shortLabel: 'Systém',
    description: 'Podporný softvérový / ERP systém',
    hint: 'EP IT SYSTÉM · Kliknite na plátno pre umiestnenie · Esc zrušiť',
  },
  create_activity_initial: {
    label: 'Počiatočný uzol',
    shortLabel: 'Štart',
    description: 'Počiatočný bod diagramu aktivít',
    hint: 'POČIATOČNÝ UZOL · Kliknite na plátno · Esc zrušiť',
  },
  create_activity_final: {
    label: 'Koncový uzol',
    shortLabel: 'Koniec',
    description: 'Ukončenie toku aktivít',
    hint: 'KONCOVÝ UZOL · Kliknite na plátno · Esc zrušiť',
  },
  create_activity_action: {
    label: 'Akcia',
    shortLabel: 'Akcia',
    description: 'Krok / činnosť v diagrame aktivít',
    hint: 'AKCIA · Kliknite na plátno · Esc zrušiť',
  },
  create_activity_decision: {
    label: 'Rozhodnutie',
    shortLabel: 'Vetvenie',
    description: 'Podmienený kosoštvorec rozhodnutia/zlúčenia',
    hint: 'ROZHODNUTIE · Kliknite na plátno · Esc zrušiť',
  },
  create_activity_fork: {
    label: 'Fork / Join',
    shortLabel: 'Fork',
    description: 'Synchronizačná lišta paralelného toku',
    hint: 'FORK / JOIN · Kliknite na plátno · Esc zrušiť',
  },
  create_state_initial: {
    label: 'Počiatočný stav',
    shortLabel: 'Štart',
    description: 'Počiatočný pseudostav automatu',
    hint: 'POČIATOČNÝ STAV · Kliknite na plátno · Esc zrušiť',
  },
  create_state_final: {
    label: 'Koncový stav',
    shortLabel: 'Koniec',
    description: 'Koncový stav životného cyklu',
    hint: 'KONCOVÝ STAV · Kliknite na plátno · Esc zrušiť',
  },
  create_state_node: {
    label: 'Stav',
    shortLabel: 'Stav',
    description: 'Stav so sekciou entry / do / exit',
    hint: 'STAV · Kliknite na plátno · Esc zrušiť',
  },
  create_choice_pseudo: {
    label: 'Voľba (Choice)',
    shortLabel: 'Voľba',
    description: 'Dynamický bod vetvenia stavu',
    hint: 'VOĽBA · Kliknite na plátno · Esc zrušiť',
  },
  create_component: {
    label: 'Komponent',
    shortLabel: 'Komp.',
    description: 'Modulárny UML <<component>>',
    hint: 'KOMPONENT · Kliknite na plátno · Esc zrušiť',
  },
  create_artifact_node: {
    label: 'Artefakt',
    shortLabel: 'Artefakt',
    description: 'Nasadený súbor / balík / kontajner',
    hint: 'ARTEFAKT · Kliknite na plátno · Esc zrušiť',
  },
  create_deployment_node: {
    label: 'Uzol nasadenia',
    shortLabel: 'Uzol',
    description: '3D hardvérový alebo cloudový uzol',
    hint: 'UZOL NASADENIA · Kliknite na plátno · Esc zrušiť',
  },
};

const SK_SECTIONS: Record<string, string> = {
  'Links & Relations': 'Väzby a prepojenia',
  'Class Model': 'Model tried',
  'Class Features': 'Členy triedy',
  'Use Case Elements': 'Prvky prípadov použitia',
  'Participants & Fragments': 'Účastníci a fragmenty',
  'Activity Nodes': 'Uzly aktivít',
  'States & Pseudostates': 'Stavy a pseudostavy',
  'Components & Nodes': 'Komponenty a uzly',
  'Containers & Data': 'Kontajnery a dáta',
  Events: 'Udalosti',
  'Tasks & Gateways': 'Úlohy a brány',
  'Business Process Elements': 'Prvky biznis procesu',
  'ArchiMate Core': 'Základné prvky ArchiMate',
  'Architecture Sketch': 'Architektonický náčrt',
  Common: 'Spoločné',
};

function localizeTool(locale: Locale, spec: ToolSpec): ToolSpec {
  if (locale !== 'sk') return spec;
  if (spec.tool === 'connect' && spec.relationKind) {
    const rel = SK_RELATIONS[spec.relationKind];
    if (rel) {
      return {
        ...spec,
        label: rel.label,
        shortLabel: rel.label,
        description: rel.description,
        hint: `${rel.label.toUpperCase()} · Potiahnite zo zdrojového uzla na cieľový · Esc zrušiť`,
      };
    }
  }
  const tr = SK_TOOLS[spec.tool];
  return tr ? { ...spec, ...tr } : spec;
}

export function getLocalizedDiagramCatalog(locale: Locale): DiagramTypeInfo[] {
  if (locale !== 'sk') return DIAGRAM_TYPE_CATALOG;
  return DIAGRAM_TYPE_CATALOG.map((item) => {
    const tr = SK_DIAGRAM_CATALOG[item.kind];
    return { ...item, ...tr };
  });
}

export function getLocalizedRelationOptions(locale: Locale, kind: DiagramKind): RelationOption[] {
  const opts = RELATION_OPTIONS[kind];
  if (locale !== 'sk') return opts;
  return opts.map((opt) => {
    const tr = SK_RELATIONS[opt.kind];
    return tr ? { ...opt, ...tr } : opt;
  });
}

export function getLocalizedDockTools(locale: Locale, kind: DiagramKind): ToolSpec[] {
  return getDockTools(kind).map((t) => localizeTool(locale, t));
}

export function getLocalizedPaletteSections(locale: Locale, kind: DiagramKind): PaletteSection[] {
  const sections = getPaletteSections(kind);
  if (locale !== 'sk') return sections;
  return sections.map((sec) => ({
    title: SK_SECTIONS[sec.title] ?? sec.title,
    items: sec.items.map((item) => localizeTool(locale, item)),
  }));
}

export function getLocalizedToolHint(
  locale: Locale,
  kind: DiagramKind,
  tool: ActiveTool,
  relationKind: RelationKind,
): string | null {
  if (locale !== 'sk') return findToolHint(kind, tool, relationKind);
  if (tool === 'select' || tool === 'pan') return null;
  if (tool === 'magic_connect') {
    return 'MAGICKÉ PREPOJENIE · Potiahnite zo zdroja na cieľ a vyberte platný vzťah ArchiMate · Esc zrušiť';
  }
  if (tool === 'connect') {
    const rel = SK_RELATIONS[relationKind];
    const lbl = rel?.label ?? relationKind;
    return `${lbl.toUpperCase()} · Potiahnite zo zdrojového uzla na cieľový · Esc zrušiť`;
  }
  if (tool.startsWith('create_archi_')) {
    const slug = tool.slice('create_archi_'.length) as keyof typeof ARCHI_CONCEPT_MAP;
    const meta = ARCHI_CONCEPT_MAP[slug];
    if (meta) {
      return `${meta.labelSk.toUpperCase()} · Kliknite na plátno (alebo do kontajnera) pre umiestnenie · Esc zrušiť`;
    }
  }
  if (tool === 'create_sketch_sticky') {
    return 'LEPIACI LÍSTOK · Kliknite na plátno pre pridanie poznámky · Esc zrušiť';
  }
  if (tool === 'create_sketch_group') {
    return 'SKUPINA NÁČRTU · Kliknite na plátno pre vytvorenie rámca · Esc zrušiť';
  }
  const tr = SK_TOOLS[tool];
  if (tr) return tr.hint;
  return findToolHint(kind, tool, relationKind);
}

export function getLocalizedArchiRelationLabel(
  locale: Locale,
  kind: RelationKind | string,
): string {
  const relMeta = ARCHI_RELATIONS.find((r) => r.relationKind === kind || r.kind === kind);
  if (!relMeta) return kind;
  return locale === 'sk' ? relMeta.labelSk : relMeta.labelEn;
}
