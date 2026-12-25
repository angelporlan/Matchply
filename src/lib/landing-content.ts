import type { Language } from '@/lib/i18n/types';

const es = {
  metadata: {
    title: 'Matchply | Adapta tu CV a cada oferta',
    description:
      'Importa tu CV, añade una oferta y revisa cada cambio sugerido antes de descargar tu PDF Harvard. Prueba gratis sin cuenta.',
  },
  nav: {
    features: 'Características',
    how: 'Cómo funciona',
    pricing: 'Precios',
    faq: 'Preguntas',
    blog: 'Blog',
    login: 'Entrar',
    workspace: 'Mi espacio',
    ctaFree: 'Probar gratis',
    menu: 'Abrir navegación',
    close: 'Cerrar navegación',
    label: 'Navegación principal',
    skip: 'Ir al contenido',
    home: 'Matchply, inicio',
  },
  hero: {
    eyebrow: 'Una oferta concreta. Tu trayectoria real.',
    headlines: {
      A: {
        lead: 'Currículums que',
        accent: 'encajan a la primera.',
      },
      B: {
        lead: 'Tu experiencia,',
        accent: 'adaptada a cada oferta.',
      },
    },
    description:
      'Importa tu CV, pega una oferta y revisa la propuesta línea a línea antes de descargar tu PDF Harvard. Mide tu encaje y controla cada candidatura.',
    cta: 'Probar gratis',
    workspaceCta: 'Abrir mi espacio',
    secondaryCta: 'Ver PRO · 10 €/mes',
    secondaryWorkspaceCta: 'Gestionar PRO',
    reassurance: 'Sin cuenta · sin tarjeta · {pdfs} PDF de prueba · Plantilla Harvard A4 · Seguimiento CRM',
    accountReassurance: 'Tu CV base, versiones adaptadas y candidaturas en un mismo lugar',
    filmLabel: 'Cómo funciona Matchply',
    playFilm: 'Reproducir demostración',
    pauseFilm: 'Pausar demostración',
    muteFilm: 'Silenciar vídeo',
    unmuteFilm: 'Activar sonido del vídeo',
    fallbackFilm: 'Ver vídeo de demostración',
  },
  marquee: {
    pause: 'Pausar barra de características',
    play: 'Reanudar barra de características',
    items: [
      'CV adaptado por IA',
      'Comparativa línea a línea',
      'Plantilla Harvard A4',
      'Score de encaje real',
      'Extensión de LinkedIn',
      'Tablero CRM de postulaciones',
      'Búsqueda IA de ofertas',
      'Empresas y contactos',
      'Sin inventar experiencia',
      'Compara dos ofertas sin subir tu CV',
    ],
  },
  pillarTailor: {
    eyebrow: 'Adaptación',
    titleLead: 'Un CV a medida.',
    titleAccent: 'Antes de postularte.',
    description:
      'Pega la oferta o importa el enlace. Matchply alinea tu experiencia real con los requisitos clave y te muestra cada cambio antes de guardarlo.',
    badge: 'Revisado · Sin datos inventados',
    fileName: 'cv-stripe-backend-engineer.pdf',
    modes: ['Fiel', 'Equilibrado', 'Máximo matching'],
    removedLine: 'Trabajé en la API de pagos con Go y escribí consultas en PostgreSQL.',
    addedLine: 'Desarrollé en Go la API de pagos y escribí sus consultas en PostgreSQL.',
    actions: ['Aplicar', 'Editar', 'Comparar', 'PDF A4', 'Guardar'],
    renames: [
      { old: 'cv-generico-2026.pdf', next: 'cv-stripe-backend-engineer.pdf' },
      { old: 'curriculum-sin-keywords.pdf', next: 'cv-datadog-platform-lead.pdf' },
      { old: 'mi-cv-definitivo-v4.pdf', next: 'cv-linear-product-engineer.pdf' },
    ],
  },
  pillarPipeline: {
    eyebrow: 'Seguimiento',
    titleLead: 'Cada candidatura,',
    titleAccent: 'bajo control.',
    description:
      'Calcula tu encaje con la vacante, conserva el CV exacto que enviaste, investiga la empresa y gestiona tus entrevistas sin hojas de cálculo.',
    windowTitle: 'Matchply · Espacio de trabajo',
    sidebarItems: [
      { label: 'Postulaciones', count: '12', active: true },
      { label: 'Mis CVs', count: '4', active: false },
      { label: 'Empresas', count: '8', active: false },
      { label: 'Contactos', count: '6', active: false },
    ],
    dateFilterLabel: 'ESTADO',
    dateFilters: ['Interesado', 'Postulado', 'Entrevista'],
    sidebarFooterTitle: 'Solo tu experiencia real',
    sidebarFooterBody: 'Original conservado en cada versión',
    headerTitleLead: 'Tus',
    headerTitleAccent: 'candidaturas.',
    searchQuery: 'Backend',
    searchCount: '3 ofertas',
    bestMatches: 'MEJOR ENCAJE',
    dragHint: 'Vista tabla, tablero Kanban y notas en un clic',
    offers: [
      {
        title: 'Senior Backend Engineer',
        company: 'Stripe',
        fit: '88 % encaje',
        status: 'Entrevista',
        file: 'cv-stripe-backend',
        date: 'Hoy · Remoto EU',
        active: true,
      },
      {
        title: 'Product Engineer',
        company: 'Linear',
        fit: '82 % encaje',
        status: 'Postulado',
        file: 'cv-linear-product',
        date: 'Ayer · Híbrido',
        active: false,
      },
      {
        title: 'Cloud Platform Lead',
        company: 'Datadog',
        fit: '76 % encaje',
        status: 'Interesado',
        file: 'cv-datadog-cloud',
        date: 'Hace 3 días',
        active: false,
      },
    ],
    inspectorFile: 'cv-stripe-backend.pdf',
    inspectorHint: 'Versión Equilibrado vinculada a esta candidatura.',
    inspectorMeta: [
      { k: 'Estado', v: 'Entrevista · Jue 11:00' },
      { k: 'Empresa', v: 'Stripe' },
      { k: 'Encaje', v: '88 % (requisitos clave)' },
    ],
    inspectorPrimary: 'Descargar PDF Harvard',
    inspectorActions: ['Adaptar CV', 'Investigar', 'Carta', 'Entrevista'],
    inspectorTextTitle: 'REQUISITOS DETECTADOS',
    inspectorTextLines: [
      '• APIs distribuidas en Go / TypeScript',
      '• PostgreSQL, colas y observabilidad',
      '• Experiencia en sistemas de pagos',
      '• Colaboración con producto y SRE',
    ],
  },
  pillarEditor: {
    eyebrow: 'Editor y PDF',
    titleLead: 'Edita a tu manera.',
    titleAccent: 'Exacto al PDF final.',
    description:
      'Elige el nivel de adaptación que prefieras y previsualiza la hoja A4 Harvard con los mismos saltos de página que el documento exportado.',
    tiles: [
      {
        badge: 'Fiel',
        title: 'Conserva tu voz',
        description: 'Mantiene tu estructura y logros intactos; afina hasta seis viñetas clave.',
      },
      {
        badge: 'Equilibrado',
        title: 'Prioriza la oferta',
        description: 'Reordena el impacto relevante conservando tus fechas, roles y hechos.',
      },
      {
        badge: 'A4 PDF',
        title: 'Corte Harvard exacto',
        description: 'Misma tipografía, márgenes y saltos de página entre editor y descarga.',
      },
    ],
  },
  privacy: {
    eyebrow: 'Control y rigor',
    titleLead: 'Tu trayectoria',
    titleAccent: 'siempre es tuya.',
    description:
      'La IA reorganiza y redacta mejor lo que ya has hecho; nunca inventa cargos, estudios ni cifras. Revisa cada cambio añadido o eliminado antes de aplicarlo.',
    pill: 'Tu CV real',
    steps: [
      {
        title: 'Lee tu CV y la oferta',
        subtitle: 'Extrae requisitos sin sobrescribir tu base',
      },
      {
        title: 'Detecta requisitos sin respaldo',
        subtitle: 'Señala huecos antes de sugerir cambios',
      },
      {
        title: 'Propone con comparativa clara',
        subtitle: 'Ves cada + añadido y − eliminado para decidir',
      },
      {
        title: 'Compila en PDF Harvard A4',
        subtitle: 'Documento limpio, editable y listo para enviar',
      },
    ],
    boundary: 'Nada se inventa ni se publica sin tu revisión',
    checks: [
      'Original conservado',
      'Cero experiencia inventada',
      'Sin tarjeta al probar',
      'Exportación PDF directa',
    ],
  },
  explore: {
    eyebrow: 'Funcionalidades',
    titleLead: 'Y todo',
    titleAccent: 'lo demás.',
    description:
      'Desde capturar una oferta de LinkedIn hasta preparar la entrevista y gestionar contactos. Todo en el mismo flujo.',
    cta: 'Probar gratis ahora',
    note: 'Importación desde PDF o texto · Modos Fiel, Equilibrado y Máximo matching · Foto opcional en cabecera · Español e Inglés.',
    previews: {
      diffHeader: 'Diff · Equilibrado',
      diffOld: '− Tareas backend y consultas SQL',
      diffNew: '+ APIs en Go y PostgreSQL',
      diffKeep: 'Lideré equipo de pagos (4 personas)',
      batchTitle: 'Score en lote',
      linkedinTitle: 'Captura LinkedIn',
      linkedinRole: 'Senior Product Engineer',
      linkedinMeta: 'Linear · Remoto EU',
      linkedinSaved: '✓ Guardada en tablero',
      discoveryTitle: 'Radar IA de ofertas',
      researchTitle: 'Informe profundo',
      researchBody: 'Stack: Next.js, Go, Postgres. Foco en fiabilidad y producto.',
      researchTag1: 'Cultura',
      researchTag2: 'Señales clave',
      lettersTitle: 'Carta y entrevista',
      lettersReady: '✓ 5 preguntas de entrevista listas',
      crmTitle: 'Stripe · CRM',
      crmStatus: 'Entrevista',
      crmContact: 'Elena Ruiz · Tech Recruiter',
      crmFollowup: 'Seguimiento: Jue 10:00',
      crmNotes: '2 notas privadas adjuntas',
      apiTitle: 'API y servidor MCP',
      apiStatus: 'Activa',
      apiFooter: 'Claves con hash · 60 req/min',
    },
    cards: [
      {
        id: 'diff',
        title: 'Comparativa línea a línea',
        description: 'Contrasta tu original con la propuesta en verde y rojo antes de guardar.',
        action: 'Probar flujo',
        href: '/try',
      },
      {
        id: 'matching',
        title: 'Compara dos ofertas',
        description: 'Elige qué requisitos puedes demostrar antes de adaptar tu CV. Con PRO puedes analizar hasta {proBatch} ofertas por lote.',
        action: 'Comparar sin subir el CV',
        href: '/comparar-ofertas',
      },
      {
        id: 'extension',
        title: 'Extensión de LinkedIn',
        description: 'Guarda ofertas desde LinkedIn directo a tu tablero en un clic.',
        action: 'Empezar gratis',
        href: '/try',
      },
      {
        id: 'discovery',
        title: 'Búsqueda IA de ofertas',
        description: 'Encuentra vacantes activas compatibles con tu perfil y añádelas con su scoring.',
        action: 'Probar ahora',
        href: '/try',
      },
      {
        id: 'research',
        title: 'Investigación profunda',
        description: 'Analiza contexto de la empresa y requisitos clave en segundo plano.',
        action: 'Ver detalles',
        href: '#pricing',
      },
      {
        id: 'letters',
        title: 'Cartas y entrevistas',
        description: 'Genera cartas de presentación y preguntas frecuentes para preparar tu entrevista.',
        action: 'Probar flujo',
        href: '/try',
      },
      {
        id: 'crm',
        title: 'Empresas y contactos CRM',
        description: 'Centraliza notas privadas, reclutadores, entrevistas y recordatorios.',
        action: 'Ver tablero',
        href: '/try',
      },
      {
        id: 'api',
        title: 'API y servidor MCP',
        description: 'Conecta tus flujos con agentes externos mediante claves API controladas.',
        action: 'Ver plan PRO',
        href: '#pricing',
      },
    ],
  },
  pricing: {
    eyebrow: 'Precios',
    titleLead: 'Empieza gratis.',
    titleAccent: 'Escala con PRO.',
    description:
      'Prueba todo el flujo con tu propia oferta antes de decidir. Pasa a PRO cuando busques empleo de forma activa.',
    free: {
      name: 'Cuenta gratuita',
      subtitle: 'Para adaptar tu CV y seguir tus primeras candidaturas.',
      price: '0 €',
      period: 'sin suscripción',
      hint: 'Prueba inicial sin cuenta: {cvs} CV y {pdfs} PDF',
      features: [
        '{freeCvs} CVs guardados ({freeBaseCvs} base + {freeAdaptedCvs} adaptados)',
        '{freeAi} acciones de IA al mes',
        '{freeMatching} análisis de encaje al mes',
        '{freeDiscovery} candidaturas encontradas por IA al mes',
        'Editor A4 Harvard y tablero CRM incluidos',
      ],
      cta: 'Empezar gratis',
    },
    pro: {
      badge: 'Más completo',
      name: 'Plan PRO',
      subtitle: 'Para procesos activos, lotes de ofertas y máximo ritmo.',
      price: '10 €',
      period: 'al mes',
      annualHint: 'o {annualPrice}/año ({annualMonthly}/mes · ahorra {discount} %)',
      features: [
        'CVs guardados: {proCvs}',
        '{proAi} acciones de IA al mes',
        '{proMatching} análisis de encaje al mes (lotes de {proBatch})',
        '{proDiscovery} candidaturas encontradas por IA al mes',
        'Hasta {proApiKeys} claves API, servidor MCP y extensión LinkedIn',
      ],
      cta: 'Elegir PRO · 10 €/mes',
      manageCta: 'Gestionar PRO',
    },
    trialBanner: {
      title: '¿Prefieres probarlo primero con tu propia oferta?',
      subtitle:
        'Empieza sin registrarte ({cvs} CV y {pdfs} PDF gratis). Al pasar a PRO, disfruta de prueba de {trialDays} días cuando corresponda según Stripe.',
      cta: 'Probar sin cuenta',
    },
    trust: [
      'Mismo motor IA en ambos planes',
      'Plantilla Harvard A4 incluida',
      'Cancela cuando quieras',
      'Pago seguro con Stripe',
    ],
    footnote: '¿Tienes dudas sobre planes, facturación o privacidad? Escríbenos a matchplyapp@gmail.com',
  },
  faq: {
    eyebrow: 'Antes de empezar',
    titleLead: 'Antes de tu',
    titleAccent: 'próxima oferta.',
    items: [
      {
        question: '¿Qué puedo hacer gratis y sin registrarme?',
        answer:
          'Puedes importar o crear tu CV, añadir una oferta, revisar la adaptación y descargar {pdfs} PDF. La prueba admite hasta {cvs} CV y dura siete días. Si creas una cuenta gratuita conservas hasta {freeCvs} CVs: {freeBaseCvs} base y {freeAdaptedCvs} versiones adaptadas.',
      },
      {
        question: '¿Qué añade PRO por 10 €/mes?',
        answer:
          'CVs guardados: {proCvs}. PRO amplía a {proAi} acciones de IA, {proMatching} análisis de encaje (con lotes de hasta {proBatch} ofertas) y {proDiscovery} candidaturas encontradas por IA al mes, además de {proApiKeys} claves API. Ambos planes usan el mismo motor de IA.',
      },
      {
        question: '¿Puedo cancelar PRO cuando quiera?',
        answer:
          'Sí. PRO ofrece suscripción mensual (10 €/mes) o anual (96 €/año). Puedes gestionar el cambio de frecuencia o la cancelación directamente desde el apartado de suscripción de tu cuenta.',
      },
      {
        question: '¿La IA inventa experiencia, títulos o habilidades?',
        answer:
          'No. La adaptación trabaja únicamente con la trayectoria que aportas. Puedes comparar la propuesta línea a línea frente a tu CV original, detectar requisitos sin evidencia y decidir qué cambios aceptar.',
      },
      {
        question: '¿Voy a superar todos los filtros ATS automáticamente?',
        answer:
          'Ninguna herramienta puede garantizar superar un ATS, conseguir entrevistas o ser contratado. Matchply te ayuda a presentar tu experiencia con claridad, alinear palabras clave reales y comprobar tu encaje con los requisitos de la oferta.',
      },
      {
        question: '¿En qué se diferencian los modos Fiel, Equilibrado y Máximo matching?',
        answer:
          'Fiel conserva estructura y logros afinando hasta seis viñetas; Equilibrado prioriza los requisitos de la oferta respetando fechas y hechos; Máximo matching reestructura para destacar la máxima afinidad siempre respaldada por tu experiencia.',
      },
      {
        question: '¿El PDF exportado coincide con la vista previa del editor?',
        answer:
          'Sí. El editor muestra el documento paginado en formato A4 Harvard con la misma fuente, márgenes, iconos y cortes de página que el PDF compilado en el servidor.',
      },
      {
        question: '¿Cómo funciona la extensión de Chrome para LinkedIn?',
        answer:
          'Con una cuenta registrada puedes conectar la extensión de Matchply y guardar ofertas desde LinkedIn directamente a tu tablero de postulaciones con un clic, listas para medir encaje o adaptar tu CV.',
      },
      {
        question: '¿Qué ocurre con los datos de mi CV?',
        answer:
          'Tu CV y la oferta se utilizan exclusivamente para las adaptaciones y análisis que solicitas mediante los proveedores de IA configurados en Matchply. Consulta la política de privacidad para conocer el detalle del tratamiento y eliminación.',
        linkLabel: 'Consultar política de privacidad',
      },
    ],
  },
  footerGame: {
    hintIdle: 'Haz clic en el cielo para volar · atrapa ofertas, esquiva nubes',
    hintPlay: 'Clic o Espacio para elevar el avión',
    scoreLabel: 'Encajes',
    bestLabel: 'Récord',
    titleLead: 'Cada candidatura,',
    titleAccent: 'bajo control.',
    primaryCta: 'Probar gratis',
    workspaceCta: 'Abrir mi espacio',
    secondaryCta: 'Ver precios',
    tagline: 'Tu experiencia, bien presentada. Cada candidatura, bajo control.',
    rights: 'Todos los derechos reservados.',
    supportLabel: 'Contacto',
    offersPool: ['Stripe · 92%', 'Linear · 89%', 'Vercel · 94%', 'Datadog · 87%', 'Figma · 91%', 'Notion · 88%'],
  },
};

const en: typeof es = {
  metadata: {
    title: 'Matchply | Tailor your resume to each job',
    description:
      'Import your resume, add a job post and review every suggested edit before downloading your Harvard PDF. Try free with no account.',
  },
  nav: {
    features: 'Features',
    how: 'How it works',
    pricing: 'Pricing',
    faq: 'FAQ',
    blog: 'Blog',
    login: 'Log in',
    workspace: 'My workspace',
    ctaFree: 'Try free',
    menu: 'Open navigation',
    close: 'Close navigation',
    label: 'Main navigation',
    skip: 'Skip to content',
    home: 'Matchply, home',
  },
  hero: {
    eyebrow: 'A specific role. Your real experience.',
    headlines: {
      A: {
        lead: 'Resumes that',
        accent: 'fit every role.',
      },
      B: {
        lead: 'Your experience,',
        accent: 'tailored to each job.',
      },
    },
    description:
      'Import your resume, paste a job post and review every suggestion line by line before exporting your Harvard PDF. Score your fit and track every application.',
    cta: 'Try free',
    workspaceCta: 'Open workspace',
    secondaryCta: 'View PRO · €10/mo',
    secondaryWorkspaceCta: 'Manage PRO',
    reassurance: 'No account · no card · {pdfs} trial PDF · A4 Harvard · Job CRM',
    accountReassurance: 'Your base resume, tailored versions and applications in one place',
    filmLabel: 'How Matchply works',
    playFilm: 'Play demo video',
    pauseFilm: 'Pause demo video',
    muteFilm: 'Mute video',
    unmuteFilm: 'Unmute video',
    fallbackFilm: 'Watch demo video',
  },
  marquee: {
    pause: 'Pause features ticker',
    play: 'Resume features ticker',
    items: [
      'AI resume tailoring',
      'Line-by-line diff review',
      'A4 Harvard PDF',
      'Real fit scoring',
      'LinkedIn extension',
      'Application CRM board',
      'AI job discovery',
      'Companies & contacts CRM',
      'Zero invented claims',
      'Compare two jobs before uploading a resume',
    ],
  },
  pillarTailor: {
    eyebrow: 'Tailoring',
    titleLead: 'A tailored resume.',
    titleAccent: 'Before you apply.',
    description:
      'Paste a job description or drop its link. Matchply aligns your real experience with key requirements and shows every change before you save.',
    badge: 'Reviewed · Facts preserved',
    fileName: 'resume-stripe-backend-engineer.pdf',
    modes: ['Honest', 'Balanced', 'Max match'],
    removedLine: 'Worked on the payments API in Go and wrote PostgreSQL queries.',
    addedLine: 'Wrote PostgreSQL queries and contributed to the payments API in Go.',
    actions: ['Apply', 'Edit', 'Compare', 'A4 PDF', 'Save'],
    renames: [
      { old: 'generic-resume-2026.pdf', next: 'resume-stripe-backend-engineer.pdf' },
      { old: 'cv-missing-keywords.pdf', next: 'resume-datadog-platform-lead.pdf' },
      { old: 'my-resume-final-v4.pdf', next: 'resume-linear-product-engineer.pdf' },
    ],
  },
  pillarPipeline: {
    eyebrow: 'Pipeline',
    titleLead: 'Every application,',
    titleAccent: 'in one view.',
    description:
      'Score how well you fit each role, keep the exact resume version you sent, research the company and track interviews without messy spreadsheets.',
    windowTitle: 'Matchply · Workspace',
    sidebarItems: [
      { label: 'Applications', count: '12', active: true },
      { label: 'My Resumes', count: '4', active: false },
      { label: 'Companies', count: '8', active: false },
      { label: 'Contacts', count: '6', active: false },
    ],
    dateFilterLabel: 'STATUS',
    dateFilters: ['Interested', 'Applied', 'Interview'],
    sidebarFooterTitle: 'Only your real experience',
    sidebarFooterBody: 'Original preserved on every tailored version',
    headerTitleLead: 'Your',
    headerTitleAccent: 'applications.',
    searchQuery: 'Backend',
    searchCount: '3 matches',
    bestMatches: 'TOP FIT',
    dragHint: 'Table view, Kanban board and notes in one click',
    offers: [
      {
        title: 'Senior Backend Engineer',
        company: 'Stripe',
        fit: '88% fit',
        status: 'Interview',
        file: 'resume-stripe-backend',
        date: 'Today · Remote EU',
        active: true,
      },
      {
        title: 'Product Engineer',
        company: 'Linear',
        fit: '82% fit',
        status: 'Applied',
        file: 'resume-linear-product',
        date: 'Yesterday · Hybrid',
        active: false,
      },
      {
        title: 'Cloud Platform Lead',
        company: 'Datadog',
        fit: '76% fit',
        status: 'Interested',
        file: 'resume-datadog-cloud',
        date: '3 days ago',
        active: false,
      },
    ],
    inspectorFile: 'resume-stripe-backend.pdf',
    inspectorHint: 'Balanced version linked to this application.',
    inspectorMeta: [
      { k: 'Status', v: 'Interview · Thu 11:00' },
      { k: 'Company', v: 'Stripe' },
      { k: 'Fit score', v: '88% (key requirements)' },
    ],
    inspectorPrimary: 'Download Harvard PDF',
    inspectorActions: ['Tailor CV', 'Research', 'Cover letter', 'Interview'],
    inspectorTextTitle: 'DETECTED REQUIREMENTS',
    inspectorTextLines: [
      '• Distributed APIs in Go / TypeScript',
      '• PostgreSQL, queues & observability',
      '• Payment systems experience',
      '• Cross-team work with Product & SRE',
    ],
  },
  pillarEditor: {
    eyebrow: 'Editor & PDF',
    titleLead: 'Edit your way.',
    titleAccent: 'Pixel-exact A4 PDF.',
    description:
      'Pick how deeply to tailor and preview your A4 Harvard document page by page, with the exact breaks of the PDF you download.',
    tiles: [
      {
        badge: 'Honest',
        title: 'Keep your voice',
        description: 'Preserves your layout and wins; refines up to six key bullet points.',
      },
      {
        badge: 'Balanced',
        title: 'Prioritize the role',
        description: 'Reorders relevant impact while keeping your dates, titles and facts.',
      },
      {
        badge: 'A4 PDF',
        title: 'Exact Harvard breaks',
        description: 'Identical typography, margins and page breaks between editor and PDF.',
      },
    ],
  },
  privacy: {
    eyebrow: 'Control & honesty',
    titleLead: 'Your story',
    titleAccent: 'stays yours.',
    description:
      'AI restructures and sharpens what you have actually done; it never fabricates titles, degrees or metrics. Review every addition and removal before applying.',
    pill: 'Your real profile',
    steps: [
      {
        title: 'Reads your resume & job post',
        subtitle: 'Extracts requirements without altering your base CV',
      },
      {
        title: 'Flags unsupported requirements',
        subtitle: 'Highlights evidence gaps before proposing edits',
      },
      {
        title: 'Proposes with clear diff review',
        subtitle: 'Inspect every + added and − removed line yourself',
      },
      {
        title: 'Compiles A4 Harvard PDF',
        subtitle: 'Clean format built for recruiters and ATS',
      },
    ],
    boundary: 'Nothing is fabricated or saved without your approval',
    checks: [
      'Original preserved',
      'Zero invented experience',
      'No card to try',
      'Direct PDF export',
    ],
  },
  explore: {
    eyebrow: 'Features',
    titleLead: 'And',
    titleAccent: 'everything else.',
    description:
      'From capturing a LinkedIn job link to interview prep, company notes and recruiter contacts. All in one workflow.',
    cta: 'Try free now',
    note: 'PDF or pasted resume import · Honest, Balanced & Max-match modes · Optional portrait header · English & Spanish.',
    previews: {
      diffHeader: 'Diff · Balanced',
      diffOld: '− Backend developer tasks',
      diffNew: '+ Designed Go & Postgres APIs',
      diffKeep: 'Led 4-person payments squad',
      batchTitle: 'Batch fit score',
      linkedinTitle: 'LinkedIn Capture',
      linkedinRole: 'Senior Product Engineer',
      linkedinMeta: 'Linear · Remote EU',
      linkedinSaved: '✓ Saved to Board',
      discoveryTitle: 'AI Job Match',
      researchTitle: 'Deep Offer Brief',
      researchBody: 'Stack: Next.js, Go, Postgres. Focus on reliability & velocity.',
      researchTag1: 'Culture',
      researchTag2: 'Key signals',
      lettersTitle: 'Cover Letter & Prep',
      lettersReady: '✓ 5 interview questions ready',
      crmTitle: 'Stripe · CRM',
      crmStatus: 'Interview',
      crmContact: 'Elena Ruiz · Tech Recruiter',
      crmFollowup: 'Follow up: Thu 10:00',
      crmNotes: '2 private notes attached',
      apiTitle: 'MCP & REST API',
      apiStatus: 'Active',
      apiFooter: 'Hashed scopes · 60 req/min',
    },
    cards: [
      {
        id: 'diff',
        title: 'Line-by-line diff',
        description: 'Compare your original with AI suggestions in green and red before applying.',
        action: 'Try workflow',
        href: '/try',
      },
      {
        id: 'matching',
        title: 'Compare two jobs',
        description: 'Decide which requirements you can demonstrate before tailoring your resume. PRO can assess up to {proBatch} jobs per batch.',
        action: 'Compare without a resume',
        href: '/compare-jobs',
      },
      {
        id: 'extension',
        title: 'LinkedIn extension',
        description: 'Capture job posts directly from LinkedIn into your board in one click.',
        action: 'Start free',
        href: '/try',
      },
      {
        id: 'discovery',
        title: 'AI job discovery',
        description: 'Find active openings matching your profile and add them with fit scores.',
        action: 'Try now',
        href: '/try',
      },
      {
        id: 'research',
        title: 'Deep job research',
        description: 'Analyze company context and key role expectations in the background.',
        action: 'View details',
        href: '#pricing',
      },
      {
        id: 'letters',
        title: 'Letters & interview prep',
        description: 'Generate cover letters and tailored interview questions for each application.',
        action: 'Try workflow',
        href: '/try',
      },
      {
        id: 'crm',
        title: 'Companies & contacts CRM',
        description: 'Organize companies, private notes, recruiters and follow-up reminders.',
        action: 'Open board',
        href: '/try',
      },
      {
        id: 'api',
        title: 'API & MCP server',
        description: 'Connect external workflows and AI agents with scoped API keys.',
        action: 'See PRO plan',
        href: '#pricing',
      },
    ],
  },
  pricing: {
    eyebrow: 'Pricing',
    titleLead: 'Start free.',
    titleAccent: 'Upgrade when ready.',
    description:
      'Test the complete workflow with your own job post before deciding. Switch to PRO when your job search ramps up.',
    free: {
      name: 'Free account',
      subtitle: 'For tailoring your resume and tracking initial applications.',
      price: '€0',
      period: 'no subscription',
      hint: 'Guest trial without account: {cvs} resumes & {pdfs} PDF',
      features: [
        '{freeCvs} saved resumes ({freeBaseCvs} base + {freeAdaptedCvs} tailored)',
        '{freeAi} AI actions per month',
        '{freeMatching} job fit analyses per month',
        '{freeDiscovery} AI-discovered jobs per month',
        'A4 Harvard PDF editor & CRM board included',
      ],
      cta: 'Start free',
    },
    pro: {
      badge: 'Best value',
      name: 'PRO Plan',
      subtitle: 'For active searches, batch scoring and maximum momentum.',
      price: '€10',
      period: 'per month',
      annualHint: 'or {annualPrice}/year ({annualMonthly}/mo · save {discount}%)',
      features: [
        'Saved resumes: {proCvs}',
        '{proAi} AI actions per month',
        '{proMatching} job fit analyses per month ({proBatch}-job batches)',
        '{proDiscovery} AI-discovered jobs per month',
        'Up to {proApiKeys} API keys, MCP server & LinkedIn extension',
      ],
      cta: 'Choose PRO · €10/mo',
      manageCta: 'Manage PRO',
    },
    trialBanner: {
      title: 'Want to try it first with your own job post?',
      subtitle:
        'Start with no account ({cvs} resumes and {pdfs} free PDF). When upgrading to PRO, enjoy a {trialDays}-day trial when eligible via Stripe.',
      cta: 'Try without account',
    },
    trust: [
      'Same AI engine on both plans',
      'Harvard A4 template included',
      'Cancel anytime',
      'Secure Stripe checkout',
    ],
    footnote: 'Questions about plans, billing or privacy? Email matchplyapp@gmail.com',
  },
  faq: {
    eyebrow: 'Before you start',
    titleLead: 'Before your',
    titleAccent: 'next application.',
    items: [
      {
        question: 'What can I do free without an account?',
        answer:
          'You can import or build your resume, add a job post, review the tailored proposal and download {pdfs} PDF. The guest trial supports up to {cvs} resumes for seven days. Creating a free account keeps up to {freeCvs} resumes: {freeBaseCvs} base and {freeAdaptedCvs} tailored versions.',
      },
      {
        question: 'What does PRO add for €10/month?',
        answer:
          'Saved resumes: {proCvs}. PRO expands your limits to {proAi} AI actions, {proMatching} fit analyses (with batches of up to {proBatch} jobs) and {proDiscovery} AI-discovered jobs per month, plus {proApiKeys} API keys. Both plans use the same AI engine.',
      },
      {
        question: 'Can I cancel PRO whenever I want?',
        answer:
          'Yes. PRO offers monthly (€10/mo) or annual (€96/yr) billing. You can switch intervals or cancel anytime directly from your account subscription page.',
      },
      {
        question: 'Does AI invent experience, titles or skills?',
        answer:
          'No. Tailoring works strictly with the trajectory you provide. You can compare the proposal line by line against your original resume, spot missing evidence and decide which edits to accept.',
      },
      {
        question: 'Will I automatically pass every ATS filter?',
        answer:
          'No tool can guarantee passing an ATS, landing interviews or getting hired. Matchply helps you present your real experience clearly, align relevant terminology and evaluate how well your profile fits a job’s requirements.',
      },
      {
        question: 'How do Honest, Balanced and Max-match modes differ?',
        answer:
          'Honest preserves structure and achievements while refining up to six bullets; Balanced prioritizes role requirements while keeping facts and chronology; Max-match restructures emphasis for peak alignment backed by your experience.',
      },
      {
        question: 'Does the exported PDF match the editor preview?',
        answer:
          'Yes. The editor renders your document paginated in A4 Harvard format with the exact font, margins, icons and page breaks produced by the server PDF compiler.',
      },
      {
        question: 'How does the Chrome extension for LinkedIn work?',
        answer:
          'With a registered account you can connect the Matchply Chrome extension and capture LinkedIn job posts straight to your applications board in one click.',
      },
      {
        question: 'What happens to my resume data?',
        answer:
          'Your resume and job descriptions are used solely for the tailoring and analyses you request through the AI providers configured in Matchply. Check the privacy policy for data handling and deletion options.',
        linkLabel: 'Read the privacy policy',
      },
    ],
  },
  footerGame: {
    hintIdle: 'Click the sky to fly · catch job offers, dodge clouds',
    hintPlay: 'Click or press Space to climb',
    scoreLabel: 'Matched',
    bestLabel: 'Best',
    titleLead: 'Every application,',
    titleAccent: 'under control.',
    primaryCta: 'Try free',
    workspaceCta: 'Open workspace',
    secondaryCta: 'View pricing',
    tagline: 'Your experience, well presented. Every application, under control.',
    rights: 'All rights reserved.',
    supportLabel: 'Contact',
    offersPool: ['Stripe · 92%', 'Linear · 89%', 'Vercel · 94%', 'Datadog · 87%', 'Figma · 91%', 'Notion · 88%'],
  },
};

export type LandingContent = typeof es;
export const landingContent: Record<Language, LandingContent> = { es, en };

export function landingLimitText(text: string, limits: Record<string, string | number>) {
  return text.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (placeholder, key: string) =>
    key in limits ? String(limits[key]) : placeholder
  );
}
