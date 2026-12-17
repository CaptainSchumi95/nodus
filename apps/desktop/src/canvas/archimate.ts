import type {
  ArchimateColorStyle,
  ArchiConcept,
  ArchiLayer,
  ArchiRelationKind,
  ArchiViewpoint,
  RelationKind,
} from '../types/nodus';

export type ArchiVisualAspect =
  | 'active'
  | 'behavior'
  | 'passive'
  | 'motivation'
  | 'strategy'
  | 'implementation'
  | 'composite';

export interface ArchiConceptMeta {
  concept: ArchiConcept;
  layer: ArchiLayer;
  aspect: ArchiVisualAspect;
  labelEn: string;
  labelSk: string;
  hintEn: string;
  hintSk: string;
  defaultSize: [number, number];
  containerLike?: boolean;
}

export interface ArchiRelationMeta {
  kind: ArchiRelationKind;
  relationKind: RelationKind;
  labelEn: string;
  labelSk: string;
  hintEn: string;
  hintSk: string;
  shortcut: string;
}

export interface ArchiViewpointMeta {
  id: ArchiViewpoint;
  labelEn: string;
  labelSk: string;
  hintEn: string;
  hintSk: string;
}

export interface ArchiLayerMeta {
  layer: ArchiLayer;
  labelEn: string;
  labelSk: string;
  accent: string;
  classicFill: string;
  darkTint: string;
}

export const ARCHI_LAYERS: ArchiLayerMeta[] = [
  {
    layer: 'strategy',
    labelEn: 'Strategy',
    labelSk: 'Stratégia',
    accent: '#F59E0B',
    classicFill: '#F5DEAA',
    darkTint: 'rgba(245, 158, 11, 0.14)',
  },
  {
    layer: 'business',
    labelEn: 'Business',
    labelSk: 'Biznis',
    accent: '#EAB308',
    classicFill: '#FFFFB5',
    darkTint: 'rgba(234, 179, 8, 0.14)',
  },
  {
    layer: 'application',
    labelEn: 'Application',
    labelSk: 'Aplikácie',
    accent: '#38BDF8',
    classicFill: '#B5FFFF',
    darkTint: 'rgba(56, 189, 248, 0.14)',
  },
  {
    layer: 'technology',
    labelEn: 'Technology',
    labelSk: 'Technológie',
    accent: '#34D399',
    classicFill: '#C9E7B7',
    darkTint: 'rgba(52, 211, 153, 0.14)',
  },
  {
    layer: 'physical',
    labelEn: 'Physical',
    labelSk: 'Fyzická vrstva',
    accent: '#10B981',
    classicFill: '#B8E3A3',
    darkTint: 'rgba(16, 185, 129, 0.14)',
  },
  {
    layer: 'motivation',
    labelEn: 'Motivation',
    labelSk: 'Motivácia',
    accent: '#A78BFA',
    classicFill: '#CCCCFF',
    darkTint: 'rgba(167, 139, 250, 0.14)',
  },
  {
    layer: 'implementation',
    labelEn: 'Implementation',
    labelSk: 'Implementácia',
    accent: '#FB7185',
    classicFill: '#FFE0E0',
    darkTint: 'rgba(251, 113, 133, 0.14)',
  },
  {
    layer: 'other',
    labelEn: 'Composite & Other',
    labelSk: 'Zložené a ostatné',
    accent: '#94A3B8',
    classicFill: '#E2E8F0',
    darkTint: 'rgba(148, 163, 184, 0.12)',
  },
];

export const ARCHI_LAYER_MAP: Record<ArchiLayer, ArchiLayerMeta> = Object.fromEntries(
  ARCHI_LAYERS.map((l) => [l.layer, l]),
) as Record<ArchiLayer, ArchiLayerMeta>;

export const ARCHI_CONCEPTS: ArchiConceptMeta[] = [
  // Strategy (4)
  {
    concept: 'resource',
    layer: 'strategy',
    aspect: 'strategy',
    labelEn: 'Resource',
    labelSk: 'Zdroj',
    hintEn: 'An asset owned or controlled by an individual or organization.',
    hintSk: 'Aktívum vlastnené alebo riadené organizáciou či jednotlivcom.',
    defaultSize: [164, 62],
  },
  {
    concept: 'capability',
    layer: 'strategy',
    aspect: 'strategy',
    labelEn: 'Capability',
    labelSk: 'Schopnosť (Capability)',
    hintEn: 'An ability that an active structure element (e.g. an organization or system) possesses.',
    hintSk: 'Schopnosť organizácie alebo systému vytvárať hodnotu v čase.',
    defaultSize: [176, 66],
    containerLike: true,
  },
  {
    concept: 'value_stream',
    layer: 'strategy',
    aspect: 'strategy',
    labelEn: 'Value Stream',
    labelSk: 'Hodnotový tok',
    hintEn: 'A sequence of activities that create an overall result for a customer or stakeholder.',
    hintSk: 'Postupnosť aktivít vytvárajúcich výslednú hodnotu pre zákazníka.',
    defaultSize: [188, 66],
    containerLike: true,
  },
  {
    concept: 'course_of_action',
    layer: 'strategy',
    aspect: 'strategy',
    labelEn: 'Course of Action',
    labelSk: 'Smerovanie (Course of Action)',
    hintEn: 'An approach or plan for configuring capabilities and resources to achieve a goal.',
    hintSk: 'Strategický plán konfigurácie schopností a zdrojov na dosiahnutie cieľa.',
    defaultSize: [184, 64],
  },

  // Business (13)
  {
    concept: 'business_actor',
    layer: 'business',
    aspect: 'active',
    labelEn: 'Business Actor',
    labelSk: 'Biznis aktér',
    hintEn: 'A business entity capable of performing behavior.',
    hintSk: 'Osoba, oddelenie alebo externý subjekt vykonávajúci správanie.',
    defaultSize: [164, 62],
  },
  {
    concept: 'business_role',
    layer: 'business',
    aspect: 'active',
    labelEn: 'Business Role',
    labelSk: 'Biznis rola',
    hintEn: 'The responsibility for performing specific behavior to which an actor can be assigned.',
    hintSk: 'Zodpovednosť za vykonávanie určitého biznis správania.',
    defaultSize: [164, 62],
  },
  {
    concept: 'business_collaboration',
    layer: 'business',
    aspect: 'active',
    labelEn: 'Business Collaboration',
    labelSk: 'Biznis spolupráca',
    hintEn: 'An aggregate of two or more business internal active structure elements working together.',
    hintSk: 'Spolupráca dvoch alebo viacerých biznis aktérov/rolí.',
    defaultSize: [176, 62],
  },
  {
    concept: 'business_interface',
    layer: 'business',
    aspect: 'active',
    labelEn: 'Business Interface',
    labelSk: 'Biznis rozhranie',
    hintEn: 'A point of access where a business service is made available to the environment.',
    hintSk: 'Prístupový bod (kanál), cez ktorý sa poskytuje biznis služba.',
    defaultSize: [164, 62],
  },
  {
    concept: 'business_process',
    layer: 'business',
    aspect: 'behavior',
    labelEn: 'Business Process',
    labelSk: 'Biznis proces',
    hintEn: 'A sequence of business behaviors that achieves a specific result.',
    hintSk: 'Postupnosť biznis aktivít vedúcich k definovanému produktu alebo službe.',
    defaultSize: [176, 66],
    containerLike: true,
  },
  {
    concept: 'business_function',
    layer: 'business',
    aspect: 'behavior',
    labelEn: 'Business Function',
    labelSk: 'Biznis funkcia',
    hintEn: 'A collection of business behavior grouped by shared criteria such as skills or resources.',
    hintSk: 'Skupina biznis správaní zoskupená podľa zručností alebo zdrojov.',
    defaultSize: [176, 66],
    containerLike: true,
  },
  {
    concept: 'business_interaction',
    layer: 'business',
    aspect: 'behavior',
    labelEn: 'Business Interaction',
    labelSk: 'Biznis interakcia',
    hintEn: 'A unit of collective business behavior performed by a collaboration of roles.',
    hintSk: 'Kolektívna biznis aktivita vykonávaná biznis spoluprácou.',
    defaultSize: [176, 62],
  },
  {
    concept: 'business_event',
    layer: 'business',
    aspect: 'behavior',
    labelEn: 'Business Event',
    labelSk: 'Biznis udalosť',
    hintEn: 'An organizational state change that triggers or interrupts business behavior.',
    hintSk: 'Zmena stavu v organizácii, ktorá spúšťa alebo ovplyvňuje procesy.',
    defaultSize: [158, 56],
  },
  {
    concept: 'business_service',
    layer: 'business',
    aspect: 'behavior',
    labelEn: 'Business Service',
    labelSk: 'Biznis služba',
    hintEn: 'Explicitly defined behavior that a business role, actor, or collaboration exposes.',
    hintSk: 'Navonok viditeľná biznis funkcionalita s hodnotou pre zákazníka.',
    defaultSize: [168, 62],
  },
  {
    concept: 'business_object',
    layer: 'business',
    aspect: 'passive',
    labelEn: 'Business Object',
    labelSk: 'Biznis objekt',
    hintEn: 'A concept used within a particular business domain.',
    hintSk: 'Konceptuálny informačný alebo dokumentový objekt v biznis doméne.',
    defaultSize: [160, 58],
  },
  {
    concept: 'contract',
    layer: 'business',
    aspect: 'passive',
    labelEn: 'Contract',
    labelSk: 'Zmluva (Contract)',
    hintEn: 'A formal or informal specification of an agreement between provider and consumer.',
    hintSk: 'Formálna špecifikácia dohody medzi poskytovateľom a odberateľom.',
    defaultSize: [158, 58],
  },
  {
    concept: 'representation',
    layer: 'business',
    aspect: 'passive',
    labelEn: 'Representation',
    labelSk: 'Reprezentácia',
    hintEn: 'A perceptible form of the information carried by a business object.',
    hintSk: 'Konkrétna forma vyjadrenia biznis objektu (PDF, správa, formulár).',
    defaultSize: [160, 58],
  },
  {
    concept: 'product',
    layer: 'business',
    aspect: 'composite',
    labelEn: 'Product',
    labelSk: 'Produkt',
    hintEn: 'A coherent collection of services and/or passive structure elements offered as a whole.',
    hintSk: 'Ucelený balík služieb a kontraktov ponúkaný zákazníkom.',
    defaultSize: [188, 76],
    containerLike: true,
  },

  // Application (9)
  {
    concept: 'application_component',
    layer: 'application',
    aspect: 'active',
    labelEn: 'Application Component',
    labelSk: 'Aplikačný komponent',
    hintEn: 'An encapsulation of application functionality aligned to implementation structure.',
    hintSk: 'Modulárna časť aplikačnej vrstvy (mikroslužba, systém, portál).',
    defaultSize: [180, 66],
    containerLike: true,
  },
  {
    concept: 'application_collaboration',
    layer: 'application',
    aspect: 'active',
    labelEn: 'Application Collaboration',
    labelSk: 'Aplikačná spolupráca',
    hintEn: 'An aggregate of two or more application components working together.',
    hintSk: 'Spolupráca viacerých aplikačných komponentov.',
    defaultSize: [182, 62],
  },
  {
    concept: 'application_interface',
    layer: 'application',
    aspect: 'active',
    labelEn: 'Application Interface',
    labelSk: 'Aplikačné rozhranie',
    hintEn: 'A point of access where application services are made available (API, UI, Queue).',
    hintSk: 'Technický prístupový bod aplikácie (REST API, GUI, event bus).',
    defaultSize: [176, 60],
  },
  {
    concept: 'application_function',
    layer: 'application',
    aspect: 'behavior',
    labelEn: 'Application Function',
    labelSk: 'Aplikačná funkcia',
    hintEn: 'Automated behavior that can be performed by an application component.',
    hintSk: 'Automatizovaná vnútorná funkcia aplikačného komponentu.',
    defaultSize: [176, 62],
  },
  {
    concept: 'application_interaction',
    layer: 'application',
    aspect: 'behavior',
    labelEn: 'Application Interaction',
    labelSk: 'Aplikačná interakcia',
    hintEn: 'A unit of collective application behavior performed by an application collaboration.',
    hintSk: 'Kolektívne správanie vykonávané viacerými aplikáciami spolu.',
    defaultSize: [180, 62],
  },
  {
    concept: 'application_process',
    layer: 'application',
    aspect: 'behavior',
    labelEn: 'Application Process',
    labelSk: 'Aplikačný proces',
    hintEn: 'A sequence of application behaviors that achieves a specific result.',
    hintSk: 'Orchestria/tok aplikačných krokov vedúci ku konkrétnemu výsledku.',
    defaultSize: [176, 64],
  },
  {
    concept: 'application_event',
    layer: 'application',
    aspect: 'behavior',
    labelEn: 'Application Event',
    labelSk: 'Aplikačná udalosť',
    hintEn: 'An application state change (webhook, domain event, alarm).',
    hintSk: 'Zmena stavu aplikácie (doménová udalosť, webhook, trigger).',
    defaultSize: [164, 56],
  },
  {
    concept: 'application_service',
    layer: 'application',
    aspect: 'behavior',
    labelEn: 'Application Service',
    labelSk: 'Aplikačná služba',
    hintEn: 'Explicitly defined exposed application behavior.',
    hintSk: 'Navonok poskytovaná funkcionalita aplikácie bez odkrytia vnútra.',
    defaultSize: [176, 62],
  },
  {
    concept: 'data_object',
    layer: 'application',
    aspect: 'passive',
    labelEn: 'Data Object',
    labelSk: 'Dátový objekt',
    hintEn: 'Data structured for automated processing.',
    hintSk: 'Štruktúrované dáta spracovávané aplikáciami (schéma, entita, JSON).',
    defaultSize: [160, 58],
  },

  // Technology (13)
  {
    concept: 'node',
    layer: 'technology',
    aspect: 'active',
    labelEn: 'Node',
    labelSk: 'Uzol (Node)',
    hintEn: 'A computational or physical resource that hosts, manipulates, or interacts with other resources.',
    hintSk: 'Výpočtový uzol (server, K8s cluster, cloud VM), na ktorom beží softvér.',
    defaultSize: [190, 74],
    containerLike: true,
  },
  {
    concept: 'device',
    layer: 'technology',
    aspect: 'active',
    labelEn: 'Device',
    labelSk: 'Zariadenie (Device)',
    hintEn: 'A physical IT resource upon which system software and artifacts may be stored or deployed.',
    hintSk: 'Fyzický hardvér (server, mobil, terminál, senzor).',
    defaultSize: [164, 62],
    containerLike: true,
  },
  {
    concept: 'system_software',
    layer: 'technology',
    aspect: 'active',
    labelEn: 'System Software',
    labelSk: 'Systémový softvér',
    hintEn: 'Software that provides or contributes to an environment for storing, executing, and using software.',
    hintSk: 'Operačný systém, databázový engine, kontajnerový runtime, JVM.',
    defaultSize: [168, 62],
  },
  {
    concept: 'technology_collaboration',
    layer: 'technology',
    aspect: 'active',
    labelEn: 'Technology Collaboration',
    labelSk: 'Technologická spolupráca',
    hintEn: 'An aggregate of two or more technology internal active structure elements.',
    hintSk: 'Spolupráca dvoch alebo viacerých technologických uzlov/komponentov.',
    defaultSize: [184, 62],
  },
  {
    concept: 'technology_interface',
    layer: 'technology',
    aspect: 'active',
    labelEn: 'Technology Interface',
    labelSk: 'Technologické rozhranie',
    hintEn: 'A point of access where technology services are offered.',
    hintSk: 'Technologický port alebo protokolové rozhranie (HTTPS, JDBC, SSH).',
    defaultSize: [176, 60],
  },
  {
    concept: 'path',
    layer: 'technology',
    aspect: 'active',
    labelEn: 'Path',
    labelSk: 'Komunikačná cesta',
    hintEn: 'A link between two or more nodes through which data or material can be exchanged.',
    hintSk: 'Logická prepojovacia cesta medzi uzlami.',
    defaultSize: [158, 56],
  },
  {
    concept: 'communication_network',
    layer: 'technology',
    aspect: 'active',
    labelEn: 'Communication Network',
    labelSk: 'Komunikačná sieť',
    hintEn: 'A set of structures that connects nodes for transmission, routing, and reception of data.',
    hintSk: 'Sieťová infraštruktúra (VPC, LAN, MPLS, VPN).',
    defaultSize: [180, 62],
  },
  {
    concept: 'technology_function',
    layer: 'technology',
    aspect: 'behavior',
    labelEn: 'Technology Function',
    labelSk: 'Technologická funkcia',
    hintEn: 'A collection of technology behavior performed by a node.',
    hintSk: 'Vnútorné správanie technologickej vrstvy (replikácia, šifrovanie).',
    defaultSize: [176, 62],
  },
  {
    concept: 'technology_process',
    layer: 'technology',
    aspect: 'behavior',
    labelEn: 'Technology Process',
    labelSk: 'Technologický proces',
    hintEn: 'A sequence of technology behaviors that achieves a specific result.',
    hintSk: 'Postupnosť technických krokov (CI/CD pipeline, zálohovanie).',
    defaultSize: [176, 62],
  },
  {
    concept: 'technology_interaction',
    layer: 'technology',
    aspect: 'behavior',
    labelEn: 'Technology Interaction',
    labelSk: 'Technologická interakcia',
    hintEn: 'A unit of collective technology behavior performed by a technology collaboration.',
    hintSk: 'Kolektívna interakcia technologických prvkov.',
    defaultSize: [182, 62],
  },
  {
    concept: 'technology_event',
    layer: 'technology',
    aspect: 'behavior',
    labelEn: 'Technology Event',
    labelSk: 'Technologická udalosť',
    hintEn: 'A technology state change.',
    hintSk: 'Technická udalosť (failover, timeout, cron trigger).',
    defaultSize: [164, 56],
  },
  {
    concept: 'technology_service',
    layer: 'technology',
    aspect: 'behavior',
    labelEn: 'Technology Service',
    labelSk: 'Technologická služba',
    hintEn: 'Explicitly defined exposed technology behavior (storage, messaging, compute).',
    hintSk: 'Infraštruktúrna služba poskytovaná aplikáciám.',
    defaultSize: [176, 62],
  },
  {
    concept: 'artifact',
    layer: 'technology',
    aspect: 'passive',
    labelEn: 'Artifact',
    labelSk: 'Artefakt',
    hintEn: 'A piece of data used or produced in software development or deployment.',
    hintSk: 'Spustiteľný alebo konfiguračný súbor (.jar, Docker image, YAML).',
    defaultSize: [158, 58],
  },

  // Physical (4)
  {
    concept: 'equipment',
    layer: 'physical',
    aspect: 'active',
    labelEn: 'Equipment',
    labelSk: 'Vybavenie (Equipment)',
    hintEn: 'One or more physical machines, tools, or instruments that perform physical processes.',
    hintSk: 'Fyzický stroj, nástroj, linka alebo robot.',
    defaultSize: [164, 62],
  },
  {
    concept: 'facility',
    layer: 'physical',
    aspect: 'active',
    labelEn: 'Facility',
    labelSk: 'Prevádzka / Budova (Facility)',
    hintEn: 'A physical structure or environment (factory, warehouse, data center).',
    hintSk: 'Budova, sklad, továreň alebo dátové centrum.',
    defaultSize: [176, 68],
    containerLike: true,
  },
  {
    concept: 'distribution_network',
    layer: 'physical',
    aspect: 'active',
    labelEn: 'Distribution Network',
    labelSk: 'Distribučná sieť',
    hintEn: 'A physical network used to transport materials or energy.',
    hintSk: 'Fyzická logistická alebo rozvodná sieť.',
    defaultSize: [178, 62],
  },
  {
    concept: 'material',
    layer: 'physical',
    aspect: 'passive',
    labelEn: 'Material',
    labelSk: 'Materiál',
    hintEn: 'Tangible physical matter or physical elements.',
    hintSk: 'Hmotný materiál, surovina alebo fyzický tovar.',
    defaultSize: [158, 58],
  },

  // Motivation (10)
  {
    concept: 'stakeholder',
    layer: 'motivation',
    aspect: 'motivation',
    labelEn: 'Stakeholder',
    labelSk: 'Zainteresovaná strana',
    hintEn: 'The role of an individual, team, or organization with interests in architecture outcomes.',
    hintSk: 'Osoba, tím alebo organizácia so záujmom na výsledku architektúry.',
    defaultSize: [168, 62],
  },
  {
    concept: 'driver',
    layer: 'motivation',
    aspect: 'motivation',
    labelEn: 'Driver',
    labelSk: 'Hnací faktor (Driver)',
    hintEn: 'An external or internal condition that motivates an organization to change.',
    hintSk: 'Interný alebo externý podnet motivujúci zmenu.',
    defaultSize: [160, 58],
  },
  {
    concept: 'assessment',
    layer: 'motivation',
    aspect: 'motivation',
    labelEn: 'Assessment',
    labelSk: 'Hodnotenie (Assessment)',
    hintEn: 'The result of an analysis of the state of affairs with respect to some driver.',
    hintSk: 'Výsledok analýzy stavu vo vzťahu k hnacímu faktoru.',
    defaultSize: [164, 58],
  },
  {
    concept: 'goal',
    layer: 'motivation',
    aspect: 'motivation',
    labelEn: 'Goal',
    labelSk: 'Cieľ (Goal)',
    hintEn: 'A high-level statement of intent, direction, or desired end state.',
    hintSk: 'Vysokoúrovňový želaný cieľový stav organizácie.',
    defaultSize: [160, 58],
  },
  {
    concept: 'outcome',
    layer: 'motivation',
    aspect: 'motivation',
    labelEn: 'Outcome',
    labelSk: 'Výsledok (Outcome)',
    hintEn: 'An end result, effect, or consequence of a certain state of affairs.',
    hintSk: 'Merateľný obchodný efekt alebo dopad dosiahnutý cieľom.',
    defaultSize: [160, 58],
  },
  {
    concept: 'principle',
    layer: 'motivation',
    aspect: 'motivation',
    labelEn: 'Principle',
    labelSk: 'Princíp',
    hintEn: 'A qualitative statement of intent that should be met by the architecture.',
    hintSk: 'Architektonické pravidlo alebo norma správania systému.',
    defaultSize: [164, 58],
  },
  {
    concept: 'requirement',
    layer: 'motivation',
    aspect: 'motivation',
    labelEn: 'Requirement',
    labelSk: 'Požiadavka',
    hintEn: 'A statement of need that must be met by the architecture.',
    hintSk: 'Konkrétna funkčná alebo nefunkčná požiadavka na systém.',
    defaultSize: [164, 58],
  },
  {
    concept: 'constraint',
    layer: 'motivation',
    aspect: 'motivation',
    labelEn: 'Constraint',
    labelSk: 'Obmedzenie',
    hintEn: 'A factor that prevents or restricts the realization of goals.',
    hintSk: 'Limitujúci faktor (rozpočet, legislatíva, technický dlh).',
    defaultSize: [164, 58],
  },
  {
    concept: 'meaning',
    layer: 'motivation',
    aspect: 'motivation',
    labelEn: 'Meaning',
    labelSk: 'Význam (Meaning)',
    hintEn: 'The knowledge or expertise present in or interpretation of a concept.',
    hintSk: 'Sémantický význam alebo interpretácia objektu v kontexte.',
    defaultSize: [158, 58],
  },
  {
    concept: 'value',
    layer: 'motivation',
    aspect: 'motivation',
    labelEn: 'Value',
    labelSk: 'Hodnota (Value)',
    hintEn: 'The relative worth, utility, or importance of a core element or outcome.',
    hintSk: 'Prínos, úžitok alebo ekonomická hodnota pre zainteresovanú stranu.',
    defaultSize: [158, 58],
  },

  // Implementation & Migration (5)
  {
    concept: 'work_package',
    layer: 'implementation',
    aspect: 'implementation',
    labelEn: 'Work Package',
    labelSk: 'Pracovný balík',
    hintEn: 'A series of actions identified and designed to achieve specific results within constraints.',
    hintSk: 'Projektový pracovný balík alebo implementačná iniciatíva.',
    defaultSize: [176, 62],
    containerLike: true,
  },
  {
    concept: 'deliverable',
    layer: 'implementation',
    aspect: 'implementation',
    labelEn: 'Deliverable',
    labelSk: 'Výstup (Deliverable)',
    hintEn: 'A precisely-defined outcome of a work package.',
    hintSk: 'Konkrétny výstup odovzdaný pracovným balíkom.',
    defaultSize: [164, 58],
  },
  {
    concept: 'implementation_event',
    layer: 'implementation',
    aspect: 'implementation',
    labelEn: 'Implementation Event',
    labelSk: 'Implementačná udalosť',
    hintEn: 'A state change related to implementation or migration (go-live, milestone).',
    hintSk: 'Míľnik projektu, cut-over alebo migračná udalosť.',
    defaultSize: [174, 58],
  },
  {
    concept: 'plateau',
    layer: 'implementation',
    aspect: 'implementation',
    labelEn: 'Plateau',
    labelSk: 'Architektonické plató',
    hintEn: 'A relatively stable state of the architecture that exists during a limited period of time.',
    hintSk: 'Stabilný stav architektúry (AS-IS, prechodný stav, TO-BE).',
    defaultSize: [184, 70],
    containerLike: true,
  },
  {
    concept: 'gap',
    layer: 'implementation',
    aspect: 'implementation',
    labelEn: 'Gap',
    labelSk: 'Rozdiel (Gap)',
    hintEn: 'A statement of difference between two plateaus.',
    hintSk: 'Identifikovaný rozdiel (delta) medzi dvoma stavmi architektúry.',
    defaultSize: [158, 58],
  },

  // Other / Composite & Junctions (4)
  {
    concept: 'grouping',
    layer: 'other',
    aspect: 'composite',
    labelEn: 'Grouping',
    labelSk: 'Zoskupenie (Grouping)',
    hintEn: 'Aggregates or composes concepts that belong together based on a common characteristic.',
    hintSk: 'Vizuálne a sémantické zoskupenie prvkov podľa spoločnej témy.',
    defaultSize: [280, 180],
    containerLike: true,
  },
  {
    concept: 'location',
    layer: 'other',
    aspect: 'composite',
    labelEn: 'Location',
    labelSk: 'Lokalita (Location)',
    hintEn: 'A conceptual or physical place or position where concepts are located.',
    hintSk: 'Fyzická lokalita, región alebo zóna umiestnenia prvkov.',
    defaultSize: [240, 150],
    containerLike: true,
  },
  {
    concept: 'and_junction',
    layer: 'other',
    aspect: 'composite',
    labelEn: 'And Junction',
    labelSk: 'Spojník AND',
    hintEn: 'Connects dynamic relationships where all incoming/outgoing branches apply.',
    hintSk: 'Logický uzol AND spájajúci paralelné toky alebo spúšťania.',
    defaultSize: [24, 24],
  },
  {
    concept: 'or_junction',
    layer: 'other',
    aspect: 'composite',
    labelEn: 'Or Junction',
    labelSk: 'Spojník OR',
    hintEn: 'Connects dynamic relationships where one or more branches apply.',
    hintSk: 'Logický uzol OR spájajúci alternatívne toky alebo spúšťania.',
    defaultSize: [24, 24],
  },
];

export const ARCHI_CONCEPT_MAP: Record<ArchiConcept, ArchiConceptMeta> = Object.fromEntries(
  ARCHI_CONCEPTS.map((c) => [c.concept, c]),
) as Record<ArchiConcept, ArchiConceptMeta>;

export function getArchiConceptMeta(concept: ArchiConcept): ArchiConceptMeta {
  return ARCHI_CONCEPT_MAP[concept];
}

export const ARCHI_RELATIONS: ArchiRelationMeta[] = [
  {
    kind: 'composition',
    relationKind: 'archi_composition',
    labelEn: 'Composition',
    labelSk: 'Kompozícia',
    hintEn: 'Indicates that an element consists of one or more other concepts (whole-part lifecycle).',
    hintSk: 'Silný vzťah celok–časť, kde podradené prvky patria rodičovi.',
    shortcut: '1',
  },
  {
    kind: 'aggregation',
    relationKind: 'archi_aggregation',
    labelEn: 'Aggregation',
    labelSk: 'Agregácia',
    hintEn: 'Indicates that an element combines one or more other concepts (shared membership).',
    hintSk: 'Voľnejšie zoskupenie prvkov, ktoré môžu existovať aj samostatne.',
    shortcut: '2',
  },
  {
    kind: 'assignment',
    relationKind: 'archi_assignment',
    labelEn: 'Assignment',
    labelSk: 'Priradenie (Assignment)',
    hintEn: 'Links active structure elements with behavior they perform, or nodes with artifacts.',
    hintSk: 'Priraďuje aktérovi/komponentu správanie alebo uzlu nasadený artefakt.',
    shortcut: '3',
  },
  {
    kind: 'realization',
    relationKind: 'archi_realization',
    labelEn: 'Realization',
    labelSk: 'Realizácia',
    hintEn: 'Indicates that a more concrete entity plays a critical role in realizing a more abstract one.',
    hintSk: 'Vyjadruje, že konkrétnejší prvok napĺňa službu, požiadavku alebo cieľ.',
    shortcut: '4',
  },
  {
    kind: 'serving',
    relationKind: 'archi_serving',
    labelEn: 'Serving',
    labelSk: 'Poskytovanie (Serving)',
    hintEn: 'Models that an element provides its functionality to another element.',
    hintSk: 'Zobrazuje smer poskytovania služby od zdroja k príjemcovi.',
    shortcut: '5',
  },
  {
    kind: 'access',
    relationKind: 'archi_access',
    labelEn: 'Access',
    labelSk: 'Prístup (Access)',
    hintEn: 'Models the ability of behavior and active structure elements to observe or act upon passive objects.',
    hintSk: 'Prístup procesu alebo služby k dátovému/biznis objektu (Read/Write).',
    shortcut: '6',
  },
  {
    kind: 'influence',
    relationKind: 'archi_influence',
    labelEn: 'Influence',
    labelSk: 'Vplyv (Influence)',
    hintEn: 'Models that an element affects the implementation or achievement of some motivation element.',
    hintSk: 'Pozitívny alebo negatívny vplyv (+/-) na cieľ, princíp alebo hodnotu.',
    shortcut: '7',
  },
  {
    kind: 'triggering',
    relationKind: 'archi_triggering',
    labelEn: 'Triggering',
    labelSk: 'Spúšťanie (Triggering)',
    hintEn: 'Describes a temporal or causal relationship between elements.',
    hintSk: 'Časová alebo príčinná následnosť medzi krokmi či udalosťami.',
    shortcut: '8',
  },
  {
    kind: 'flow',
    relationKind: 'archi_flow',
    labelEn: 'Flow',
    labelSk: 'Tok (Flow)',
    hintEn: 'Represents transfer from one element to another (information, goods, value, money).',
    hintSk: 'Prenos dát, informácií alebo materiálu medzi dvoma prvkami.',
    shortcut: '9',
  },
  {
    kind: 'specialization',
    relationKind: 'archi_specialization',
    labelEn: 'Specialization',
    labelSk: 'Špecializácia',
    hintEn: 'Indicates that an element is a particular kind of another element of the same concept type.',
    hintSk: 'Dedičnosť / špecializácia prvku rovnakého konceptového typu.',
    shortcut: '0',
  },
  {
    kind: 'association',
    relationKind: 'archi_association',
    labelEn: 'Association',
    labelSk: 'Asociácia',
    hintEn: 'Models an unspecified relationship, or one not represented by another ArchiMate relationship.',
    hintSk: 'Všeobecné sémantické prepojenie dvoch ľubovoľných konceptov.',
    shortcut: 'a',
  },
];

export const ARCHI_RELATION_BY_KIND: Record<RelationKind, ArchiRelationMeta | undefined> =
  Object.fromEntries(ARCHI_RELATIONS.map((r) => [r.relationKind, r])) as Record<
    RelationKind,
    ArchiRelationMeta | undefined
  >;

export const ARCHI_VIEWPOINTS: ArchiViewpointMeta[] = [
  {
    id: 'total',
    labelEn: 'Total (Unrestricted)',
    labelSk: 'Všetky koncepty (Bez obmedzenia)',
    hintEn: 'Allows all 62 ArchiMate 3.2 concepts without filtering.',
    hintSk: 'Povoľuje všetkých 62 konceptov ArchiMate 3.2 bez filtrovania.',
  },
  {
    id: 'layered',
    labelEn: 'Layered',
    labelSk: 'Vrstvový pohľad (Layered)',
    hintEn: 'Overview of Strategy, Business, Application, Technology, Motivation, and Implementation layers.',
    hintSk: 'Celkový vrstvový pohľad cez biznis, aplikačnú aj technologickú vrstvu.',
  },
  {
    id: 'organization',
    labelEn: 'Organization',
    labelSk: 'Organizačný pohľad',
    hintEn: 'Focuses on internal organization structure: Actors, Roles, Collaborations, and Interfaces.',
    hintSk: 'Vnútorná štruktúra organizácie: aktéri, roly, spolupráce a rozhrania.',
  },
  {
    id: 'business_process_cooperation',
    labelEn: 'Business Process Cooperation',
    labelSk: 'Spolupráca biznis procesov',
    hintEn: 'Relations between business processes, roles, events, objects, and supporting application services.',
    hintSk: 'Väzby medzi biznis procesmi, rolami, objektmi a podpornými službami.',
  },
  {
    id: 'product',
    labelEn: 'Product',
    labelSk: 'Produktový pohľad',
    hintEn: 'Contents of Products: services, contracts, value, and underlying objects.',
    hintSk: 'Zloženie produktov zo služieb, zmlúv a pridanej hodnoty.',
  },
  {
    id: 'application_cooperation',
    labelEn: 'Application Cooperation',
    labelSk: 'Aplikačná spolupráca',
    hintEn: 'Relations between Application Components, Interfaces, Services, and Data Flows.',
    hintSk: 'Integrácie a dátové toky medzi aplikačnými komponentmi.',
  },
  {
    id: 'application_usage',
    labelEn: 'Application Usage',
    labelSk: 'Využitie aplikácií',
    hintEn: 'How Business Processes and Actors consume Application Services and Data Objects.',
    hintSk: 'Ako biznis procesy využívajú aplikačné služby a dáta.',
  },
  {
    id: 'service_realization',
    labelEn: 'Service Realization',
    labelSk: 'Realizácia služieb',
    hintEn: 'Shows how Business and Application Services are realized by underlying processes and components.',
    hintSk: 'Ako sú služby realizované procesmi a aplikačnými komponentmi.',
  },
  {
    id: 'technology',
    labelEn: 'Technology',
    labelSk: 'Technologický pohľad',
    hintEn: 'Infrastructure building blocks: Nodes, Devices, System Software, Networks, and Services.',
    hintSk: 'Infraštruktúra: servery, sieťové cesty, systémový softvér a artefakty.',
  },
  {
    id: 'technology_usage',
    labelEn: 'Technology Usage',
    labelSk: 'Využitie technológií',
    hintEn: 'Shows how applications rely on technology services, nodes, and system software.',
    hintSk: 'Ako aplikácie využívajú technologické služby a výpočtové uzly.',
  },
  {
    id: 'physical',
    labelEn: 'Physical',
    labelSk: 'Fyzický pohľad',
    hintEn: 'Facilities, equipment, distribution networks, materials, and connected IT nodes.',
    hintSk: 'Fyzické prevádzky, zariadenia, distribučné siete a materiál.',
  },
  {
    id: 'information_structure',
    labelEn: 'Information Structure',
    labelSk: 'Informačná štruktúra',
    hintEn: 'Structure of information concepts: Business Objects, Data Objects, Contracts, Representations, Artifacts.',
    hintSk: 'Informačný model od biznis objektov až po dátové objekty a artefakty.',
  },
  {
    id: 'stakeholder',
    labelEn: 'Stakeholder',
    labelSk: 'Zainteresované strany',
    hintEn: 'Links Stakeholders to Drivers, Assessments, Goals, and Outcomes.',
    hintSk: 'Prepojenie zainteresovaných strán s cieľmi a hnacími faktormi.',
  },
  {
    id: 'goal_realization',
    labelEn: 'Goal Realization',
    labelSk: 'Realizácia cieľov',
    hintEn: 'Refinement of high-level Goals into Outcomes, Principles, Requirements, and Constraints.',
    hintSk: 'Rozpad strategických cieľov na princípy, požiadavky a obmedzenia.',
  },
  {
    id: 'requirements_realization',
    labelEn: 'Requirements Realization',
    labelSk: 'Realizácia požiadaviek',
    hintEn: 'Connects Requirements and Constraints to Capabilities, Processes, Applications, and Nodes.',
    hintSk: 'Ako architektúra a jednotlivé komponenty napĺňajú požiadavky.',
  },
  {
    id: 'motivation',
    labelEn: 'Motivation',
    labelSk: 'Motivačný pohľad',
    hintEn: 'Full motivation modeling across Stakeholders, Drivers, Goals, Principles, and Value.',
    hintSk: 'Kompletná motivačná perspektíva organizácie a dôvodov zmien.',
  },
  {
    id: 'strategy',
    labelEn: 'Strategy',
    labelSk: 'Strategický pohľad',
    hintEn: 'High-level strategic view connecting Resources, Capabilities, Value Streams, and Courses of Action.',
    hintSk: 'Prehľad schopností, hodnotových tokov, zdrojov a strategických smerov.',
  },
  {
    id: 'capability_map',
    labelEn: 'Capability Map',
    labelSk: 'Mapa schopností',
    hintEn: 'Structured hierarchy of organizational Capabilities and supporting Resources.',
    hintSk: 'Hierarchická mapa schopností organizácie a potrebných zdrojov.',
  },
  {
    id: 'outcome_realization',
    labelEn: 'Outcome Realization',
    labelSk: 'Realizácia výsledkov',
    hintEn: 'Shows how Capabilities and Value Streams realize strategic Outcomes and Value.',
    hintSk: 'Ako schopnosti a hodnotové toky prinášajú požadované výsledky.',
  },
  {
    id: 'resource_map',
    labelEn: 'Resource Map',
    labelSk: 'Mapa zdrojov',
    hintEn: 'Structured overview of Resources and their realization by architecture assets.',
    hintSk: 'Mapa strategických a realizačných zdrojov organizácie.',
  },
  {
    id: 'project',
    labelEn: 'Project',
    labelSk: 'Projektový pohľad',
    hintEn: 'Models Work Packages, Deliverables, Implementation Events, and Goals.',
    hintSk: 'Plánovanie pracovných balíkov, výstupov a projektových míľnikov.',
  },
  {
    id: 'migration',
    labelEn: 'Migration',
    labelSk: 'Migračný pohľad',
    hintEn: 'Transitions between Baseline and Target Plateaus, Gaps, and Implementation Events.',
    hintSk: 'Prechod medzi architektonickými plató a identifikovanými rozdielmi.',
  },
  {
    id: 'implementation_and_migration',
    labelEn: 'Implementation & Migration',
    labelSk: 'Implementácia a migrácia',
    hintEn: 'Connects Work Packages, Plateaus, and Gaps to target architecture elements.',
    hintSk: 'Kompletná transformačná mapa od projektových balíkov k cieľovej architektúre.',
  },
];

export function allowsConceptInViewpoint(
  viewpoint: ArchiViewpoint | null | undefined,
  concept: ArchiConcept,
): boolean {
  if (!viewpoint || viewpoint === 'total' || viewpoint === 'layered') return true;
  if (
    concept === 'grouping' ||
    concept === 'location' ||
    concept === 'and_junction' ||
    concept === 'or_junction'
  ) {
    return true;
  }
  const layer = ARCHI_CONCEPT_MAP[concept].layer;
  switch (viewpoint) {
    case 'organization':
      return (
        concept === 'business_actor' ||
        concept === 'business_role' ||
        concept === 'business_collaboration' ||
        concept === 'business_interface'
      );
    case 'application_cooperation':
      return layer === 'application' || concept === 'node' || concept === 'system_software';
    case 'application_usage':
      return (
        layer === 'application' ||
        concept === 'business_role' ||
        concept === 'business_actor' ||
        concept === 'business_process' ||
        concept === 'business_function' ||
        concept === 'business_interaction' ||
        concept === 'business_event'
      );
    case 'business_process_cooperation':
      return layer === 'business' || concept === 'application_service';
    case 'product':
      return (
        concept === 'product' ||
        concept === 'business_service' ||
        concept === 'contract' ||
        concept === 'application_service' ||
        concept === 'value' ||
        concept === 'business_object' ||
        concept === 'data_object'
      );
    case 'physical':
      return layer === 'physical' || concept === 'node' || concept === 'device' || concept === 'path';
    case 'service_realization':
      return (
        layer === 'business' ||
        layer === 'application' ||
        concept === 'technology_service'
      );
    case 'technology':
      return layer === 'technology';
    case 'technology_usage':
      return (
        layer === 'technology' ||
        concept === 'application_component' ||
        concept === 'application_function' ||
        concept === 'application_process' ||
        concept === 'data_object'
      );
    case 'information_structure':
      return (
        concept === 'business_object' ||
        concept === 'contract' ||
        concept === 'representation' ||
        concept === 'data_object' ||
        concept === 'artifact' ||
        concept === 'meaning' ||
        concept === 'material'
      );
    case 'stakeholder':
      return (
        concept === 'stakeholder' ||
        concept === 'driver' ||
        concept === 'assessment' ||
        concept === 'goal' ||
        concept === 'outcome'
      );
    case 'goal_realization':
      return layer === 'motivation' && concept !== 'meaning' && concept !== 'value';
    case 'requirements_realization':
      return (
        concept === 'goal' ||
        concept === 'outcome' ||
        concept === 'principle' ||
        concept === 'requirement' ||
        concept === 'constraint' ||
        concept === 'capability' ||
        concept === 'course_of_action' ||
        concept === 'business_service' ||
        concept === 'business_process' ||
        concept === 'application_component' ||
        concept === 'application_service' ||
        concept === 'node'
      );
    case 'motivation':
      return layer === 'motivation';
    case 'strategy':
      return layer === 'strategy' || concept === 'goal' || concept === 'outcome';
    case 'capability_map':
      return concept === 'capability' || concept === 'resource' || concept === 'outcome';
    case 'outcome_realization':
      return (
        layer === 'strategy' ||
        concept === 'outcome' ||
        concept === 'goal' ||
        concept === 'value' ||
        concept === 'business_service'
      );
    case 'resource_map':
      return (
        concept === 'resource' ||
        concept === 'capability' ||
        concept === 'application_component' ||
        concept === 'node'
      );
    case 'project':
      return (
        concept === 'work_package' ||
        concept === 'deliverable' ||
        concept === 'implementation_event' ||
        concept === 'business_actor' ||
        concept === 'business_role' ||
        concept === 'goal'
      );
    case 'migration':
      return concept === 'plateau' || concept === 'gap' || concept === 'implementation_event';
    case 'implementation_and_migration':
      return layer === 'implementation' || layer === 'motivation' || layer === 'strategy';
  }
}

export type ArchiShapeStyle =
  | 'square'
  | 'rounded'
  | 'pill'
  | 'chamfer'
  | 'cube3d'
  | 'top_band'
  | 'top_bottom_band'
  | 'half_top_band'
  | 'wavy_doc'
  | 'dog_ear'
  | 'cloud'
  | 'oval'
  | 'grouping'
  | 'junction';

export function getArchiShapeStyle(concept: ArchiConcept): ArchiShapeStyle {
  if (concept === 'and_junction' || concept === 'or_junction') return 'junction';
  if (concept === 'grouping') return 'grouping';
  if (concept === 'location') return 'square';
  if (concept === 'meaning') return 'cloud';
  if (concept === 'value') return 'oval';
  if (concept === 'representation' || concept === 'deliverable') return 'wavy_doc';
  if (concept === 'artifact') return 'dog_ear';
  if (concept === 'business_object' || concept === 'data_object') return 'top_band';
  if (concept === 'contract') return 'top_bottom_band';
  if (concept === 'product') return 'half_top_band';
  if (concept === 'node' || concept === 'device') return 'cube3d';
  if (
    concept === 'business_service' ||
    concept === 'application_service' ||
    concept === 'technology_service'
  ) {
    return 'pill';
  }
  const meta = ARCHI_CONCEPT_MAP[concept];
  if (meta.aspect === 'motivation') return 'chamfer';
  if (
    meta.aspect === 'behavior' ||
    concept === 'capability' ||
    concept === 'value_stream' ||
    concept === 'course_of_action' ||
    concept === 'work_package'
  ) {
    return 'rounded';
  }
  return 'square';
}

const DARK_LAYER_FILLS: Record<ArchiLayer, [string, string]> = {
  strategy: ['#1F1A12', '#16130E'],
  business: ['#1E1C11', '#15140D'],
  application: ['#101D26', '#0D161E'],
  technology: ['#10201A', '#0D1814'],
  physical: ['#112217', '#0D1911'],
  motivation: ['#1A1628', '#13101E'],
  implementation: ['#23141A', '#190F14'],
  other: ['#161B24', '#11151C'],
};

export function getArchiConceptColors(
  concept: ArchiConcept,
  style: ArchimateColorStyle,
): {
  accent: string;
  fillTop: string;
  fillBot: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  badgeText: string;
  isClassic: boolean;
} {
  const meta = ARCHI_CONCEPT_MAP[concept];
  const lMeta = ARCHI_LAYER_MAP[meta.layer];
  if (style === 'archi_classic') {
    const fill =
      concept === 'grouping'
        ? '#F8FAFC'
        : concept === 'location'
          ? '#FFB973'
          : lMeta.classicFill;
    return {
      accent: lMeta.accent,
      fillTop: fill,
      fillBot: fill,
      border: '#334155',
      textPrimary: '#0F172A',
      textSecondary: '#334155',
      badgeText: '#1E293B',
      isClassic: true,
    };
  }
  const [fillTop, fillBot] =
    concept === 'location' ? ['#261910', '#1B120C'] : DARK_LAYER_FILLS[meta.layer];
  return {
    accent: concept === 'location' ? '#FB923C' : lMeta.accent,
    fillTop,
    fillBot,
    border: concept === 'location' ? '#FB923C' : lMeta.accent,
    textPrimary: '#F1F5F9',
    textSecondary: '#94A3B8',
    badgeText: concept === 'location' ? '#FB923C' : lMeta.accent,
    isClassic: false,
  };
}

export function getPreferredNestingRelationsLocal(
  parentConcept: ArchiConcept,
  childConcept: ArchiConcept,
): ArchiRelationKind[] {
  const parentMeta = ARCHI_CONCEPT_MAP[parentConcept];
  const childMeta = ARCHI_CONCEPT_MAP[childConcept];
  const res: ArchiRelationKind[] = [];
  if (parentConcept === 'grouping' || parentConcept === 'location') {
    res.push('composition', 'aggregation');
  } else if (parentConcept === 'node' && childConcept === 'artifact') {
    res.push('assignment', 'composition');
  } else if (parentMeta.layer === childMeta.layer) {
    if (parentMeta.aspect === 'active' && childMeta.aspect === 'behavior') {
      res.push('assignment');
    }
    res.push('composition', 'aggregation');
  } else {
    res.push('realization', 'serving');
  }
  res.push('association');
  return Array.from(new Set(res));
}
