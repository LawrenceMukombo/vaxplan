/**
 * Curated 6-language WHO EPI & VaxPlan UI Phrase Dictionary
 * Locales: English (source), French (fr), Portuguese (pt), Spanish (es), Swahili (sw), Arabic (ar)
 *
 * Used by both direct `t()` / `translatePhrase()` calls and the lossless
 * `AutoTranslateController` so every sidebar item, header, button, form label,
 * and WHO EPI module translates immediately offline without external APIs.
 */

export type TargetLocale = "fr" | "pt" | "es" | "sw" | "ar";

export interface PhraseEntry {
  en: string;
  fr: string;
  pt: string;
  es: string;
  sw: string;
  ar: string;
}

export const PHRASE_ENTRIES: PhraseEntry[] = [
  // ─── Sidebar Categories ──────────────────────────────────────────────────
  { en: "Overview & GIS", fr: "Vue d'ensemble & SIG", pt: "Visão Geral e SIG", es: "Resumen y SIG", sw: "Muhtasari na GIS", ar: "نظرة عامة ونظم المعلومات الجغرافية" },
  { en: "Routine Microplanning & Sessions", fr: "Microplanification de routine", pt: "Microplaneamento de Rotina", es: "Microplanificación de Rutina", sw: "Mipango ya Kawaida na Vipindi", ar: "التخطيط الجزئي الروتيني والجلسات" },
  { en: "SIA Campaigns", fr: "Campagnes AVS", pt: "Campanhas SIA", es: "Campañas SIA", sw: "Kampeni za Chanjo (SIA)", ar: "حملات التطعيم التكميلية" },
  { en: "Coverage & EPI", fr: "Couverture & PEV", pt: "Cobertura e PAV", es: "Cobertura y PAI", sw: "Ufikiaji na EPI", ar: "التغطية وبرنامج التحصين" },
  { en: "Supply & Cold Chain", fr: "Stocks & Chaîne du froid", pt: "Stock e Cadeia de Frio", es: "Insumos y Cadena de Frío", sw: "Hifadhi na Mnyororo wa Baridi", ar: "الإمدادات وسلسلة التبريد" },
  { en: "Field & Offline", fr: "Terrain & Hors ligne", pt: "Campo e Offline", es: "Campo y Sin Conexión", sw: "Uwanjani na Nje ya Mtandao", ar: "العمل الميداني ودون اتصال" },
  { en: "Surveillance & Supervision", fr: "Surveillance & Supervision", pt: "Vigilância e Supervisão", es: "Vigilancia y Supervisión", sw: "Ufuatiliaji na Usimamizi", ar: "الترصد والإشراف" },
  { en: "Analytics & Reports", fr: "Analyses & Rapports", pt: "Análises e Relatórios", es: "Análisis e Informes", sw: "Takwimu na Ripoti", ar: "التحليلات والتقارير" },
  { en: "Workflow", fr: "Flux de validation", pt: "Fluxo de Trabalho", es: "Flujo de Trabajo", sw: "Mtiririko wa Kazi", ar: "سير العمل" },
  { en: "Administration", fr: "Administration", pt: "Administração", es: "Administración", sw: "Utawala", ar: "الإدارة" },

  // ─── Sidebar Navigation Items ────────────────────────────────────────────
  { en: "Dashboard", fr: "Tableau de bord", pt: "Painel", es: "Panel principal", sw: "Dashibodi", ar: "لوحة التحكم" },
  { en: "Map View", fr: "Vue cartographique", pt: "Mapa", es: "Vista de mapa", sw: "Mwonekano wa Ramani", ar: "عرض الخريطة" },
  { en: "Outreach Map", fr: "Carte des stratégies avancées", pt: "Mapa de Brigadas Móveis", es: "Mapa de Brigadas", sw: "Ramani ya Huduma za Mkoba", ar: "خريطة التوعية الميدانية" },
  { en: "Facilities", fr: "Formations sanitaires", pt: "Unidades de Saúde", es: "Establecimientos de Salud", sw: "Vituo vya Afya", ar: "المرافق الصحية" },
  { en: "Population Hub", fr: "Centre démographique", pt: "Centro Demográfico", es: "Centro de Población", sw: "Kituo cha Idadi ya Watu", ar: "مركز البيانات السكانية" },
  { en: "Routine Microplan", fr: "Microplan de routine", pt: "Microplano de Rotina", es: "Microplan de Rutina", sw: "Mpango wa Kawaida", ar: "الخطة الجزئية الروتينية" },
  { en: "Immunization Schedule", fr: "Calendrier vaccinal", pt: "Calendário Vacinal", es: "Esquema de Vacunación", sw: "Ratiba ya Chanjo", ar: "جدول التطعيم" },
  { en: "Calendar", fr: "Calendrier", pt: "Calendário", es: "Calendario", sw: "Kalenda", ar: "التقويم" },
  { en: "Sessions Hub", fr: "Centre des séances", pt: "Centro de Sessões", es: "Centro de Sesiones", sw: "Kituo cha Vipindi", ar: "مركز الجلسات" },
  { en: "Planning Actions", fr: "Actions de planification", pt: "Ações de Planeamento", es: "Acciones de Planificación", sw: "Hatua za Mipango", ar: "إجراءات التخطيط" },
  { en: "Planning Evidence", fr: "Preuves de planification", pt: "Evidências de Planeamento", es: "Evidencia de Planificación", sw: "Ushahidi wa Mipango", ar: "أدلة التخطيط" },
  { en: "SIA Microplans", fr: "Microplans AVS", pt: "Microplanos SIA", es: "Microplanes SIA", sw: "Mipango ya Kampeni SIA", ar: "خطط حملات التطعيم" },
  { en: "Readiness Assessment", fr: "Évaluation de préparation", pt: "Avaliação de Prontidão", es: "Evaluación de Preparación", sw: "Tathmini ya Utayari", ar: "تقييم الجاهزية" },
  { en: "Supervision Checklist", fr: "Liste de supervision", pt: "Lista de Supervisão", es: "Lista de Supervisión", sw: "Orodha ya Usimamizi", ar: "قائمة التحقق الإشرافية" },
  { en: "House-to-House", fr: "Porte-à-porte", pt: "Casa a Casa", es: "Casa por Casa", sw: "Nyumba kwa Nyumba", ar: "من منزل إلى منزل" },
  { en: "PCE (Post-Campaign)", fr: "EPC (Post-campagne)", pt: "PCE (Pós-Campanha)", es: "PCE (Post-Campaña)", sw: "Tathmini Baada ya Kampeni", ar: "تقييم ما بعد الحملة" },
  { en: "Summary Sheets", fr: "Fiches de synthèse", pt: "Folhas de Resumo", es: "Hojas de Resumen", sw: "Karatasi za Muhtasari", ar: "أوراق الملخص" },
  { en: "Real-Time Dashboard", fr: "Tableau de bord temps réel", pt: "Painel em Tempo Real", es: "Panel en Tiempo Real", sw: "Dashibodi ya Moja kwa Moja", ar: "لوحة المتابعة الفورية" },
  { en: "Client Logbook", fr: "Registre des clients", pt: "Registo de Utentes", es: "Registro de Pacientes", sw: "Daftari la Wateja", ar: "سجل المراجعين" },
  { en: "Defaulter List", fr: "Liste des perdus de vue", pt: "Lista de Faltosos", es: "Lista de Desertores", sw: "Orodha ya Waliokosa Chanjo", ar: "قائمة المتخلفين عن التطعيم" },
  { en: "Dropout Rates", fr: "Taux d'abandon", pt: "Taxas de Abandono", es: "Tasas de Deserción", sw: "Viwango vya Kuacha Chanjo", ar: "معدلات التسرب" },
  { en: "Zero-Dose Villages", fr: "Villages zéro-dose", pt: "Aldeias Zero-Dose", es: "Aldeas Cero Dosis", sw: "Vijiji vya Dozi Sifuri", ar: "قرى الجرعة الصفرية" },
  { en: "Missed Communities", fr: "Communautés manquées", pt: "Comunidades Não Alcançadas", es: "Comunidades No Alcanzadas", sw: "Jamii Zilizokosa Huduma", ar: "المجتمعات غير المخدومة" },
  { en: "Stock Ledger", fr: "Registre des stocks", pt: "Livro de Stock", es: "Registro de Inventario", sw: "Daftari la Hifadhi", ar: "دفتر المخزون" },
  { en: "Cold Chain Inventory", fr: "Inventaire chaîne du froid", pt: "Inventário Cadeia de Frio", es: "Inventario Cadena de Frío", sw: "Orodha ya Vifaa vya Baridi", ar: "جرد سلسلة التبريد" },
  { en: "Cold Chain Temp Logs", fr: "Relevés de température", pt: "Registos de Temperatura", es: "Registros de Temperatura", sw: "Kumbukumbu za Joto la Baridi", ar: "سجلات حرارة سلسلة التبريد" },
  { en: "VPD Risk Assessment", fr: "Évaluation des risques MEV", pt: "Avaliação de Risco DPV", es: "Evaluación de Riesgo EPV", sw: "Tathmini ya Hatari ya Magonjwa", ar: "تقييم مخاطر الأمراض" },
  { en: "Surveillance", fr: "Surveillance", pt: "Vigilância", es: "Vigilancia", sw: "Ufuatiliaji wa Magonjwa", ar: "الترصد الوبائي" },
  { en: "AEFI Safety", fr: "Sécurité MAPI", pt: "Segurança EAPV", es: "Seguridad ESAVI", sw: "Usalama wa Chanjo (AEFI)", ar: "سلامة التطعيم (AEFI)" },
  { en: "WHO DQA (Data Quality)", fr: "OMS DQA (Qualité des données)", pt: "OMS DQA (Qualidade de Dados)", es: "OMS DQA (Calidad de Datos)", sw: "WHO DQA (Ubora wa Takwimu)", ar: "ضمان جودة البيانات (WHO DQA)" },
  { en: "WHO LQAS & RCM Suite", fr: "Suite OMS LQAS & RCM", pt: "Suite OMS LQAS e RCM", es: "Suite OMS LQAS y RCM", sw: "Mfumo wa WHO LQAS na RCM", ar: "نظام LQAS و RCM" },
  { en: "GIS Spatial Intelligence", fr: "Intelligence spatiale SIG", pt: "Inteligência Espacial SIG", es: "Inteligencia Espacial SIG", sw: "Uchambuzi wa Ramani (GIS)", ar: "الذكاء المكاني (GIS)" },
  { en: "Supervision Tools", fr: "Outils de supervision", pt: "Ferramentas de Supervisão", es: "Herramientas de Supervisión", sw: "Zana za Usimamizi", ar: "أدوات الإشراف" },
  { en: "Supportive Supervision", fr: "Supervision formative", pt: "Supervisão de Apoio", es: "Supervisión de Apoyo", sw: "Usimamizi Shirikishi", ar: "الإشراف الداعم" },
  { en: "Research Module", fr: "Module de recherche", pt: "Módulo de Investigação", es: "Módulo de Investigación", sw: "Moduli ya Utafiti", ar: "وحدة الأبحاث" },
  { en: "Reports Hub", fr: "Centre des rapports", pt: "Centro de Relatórios", es: "Centro de Informes", sw: "Kituo cha Ripoti", ar: "مركز التقارير" },
  { en: "Rollout Plan Calculator", fr: "Calculateur de déploiement", pt: "Calculadora de Implementação", es: "Calculadora de Despliegue", sw: "Kikokotoo cha Mpango wa Usambazaji", ar: "حاسبة خطة التنفيذ والميزانية" },
  { en: "Indicator Manual", fr: "Manuel des indicateurs", pt: "Manual de Indicadores", es: "Manual de Indicadores", sw: "Mwongozo wa Viashiria", ar: "دليل المؤشرات" },
  { en: "Temporal History", fr: "Historique temporel", pt: "Histórico Temporal", es: "Historial Temporal", sw: "Historia ya Mabadiliko", ar: "السجل الزمني" },
  { en: "Standards Alignment", fr: "Alignement aux normes", pt: "Alinhamento de Normas", es: "Alineación de Estándares", sw: "Uwiano na Viwango vya Kimataifa", ar: "التوافق مع المعايير العالمية" },
  { en: "Approvals", fr: "Approbations", pt: "Aprovações", es: "Aprobaciones", sw: "Uidhinishaji", ar: "الموافقات" },
  { en: "Partnership Enquiries", fr: "Demandes de partenariat", pt: "Pedidos de Parceria", es: "Consultas de Alianzas", sw: "Maombi ya Ushirikiano", ar: "استفسارات الشراكة" },
  { en: "User Management", fr: "Gestion des utilisateurs", pt: "Gestão de Utilizadores", es: "Gestión de Usuarios", sw: "Usimamizi wa Watumiaji", ar: "إدارة المستخدمين" },
  { en: "Access Requests", fr: "Demandes d'accès", pt: "Pedidos de Acesso", es: "Solicitudes de Acceso", sw: "Maombi ya Ufikiaji", ar: "طلبات الوصول" },
  { en: "Manage Staff", fr: "Gestion du personnel", pt: "Gestão de Pessoal", es: "Gestión de Personal", sw: "Usimamizi wa Wafanyakazi", ar: "إدارة الموظفين" },
  { en: "HIS Integrations", fr: "Intégrations SIS", pt: "Integrações SIS", es: "Integraciones HIS", sw: "Muunganisho wa Mifumo (HIS)", ar: "تكامل الأنظمة الصحية" },
  { en: "Country Onboarding", fr: "Intégration pays", pt: "Integração de Países", es: "Incorporación de Países", sw: "Usajili wa Nchi", ar: "إعداد الدول" },
  { en: "Custom Layers", fr: "Couches personnalisées", pt: "Camadas Personalizadas", es: "Capas Personalizadas", sw: "Tabaka Maalum za Ramani", ar: "الطبقات المخصصة" },
  { en: "Catalogue", fr: "Catalogue", pt: "Catálogo", es: "Catálogo", sw: "Katalogi", ar: "الدليل" },
  { en: "Wiki / Docs", fr: "Wiki / Documentation", pt: "Wiki / Documentação", es: "Wiki / Documentación", sw: "Nyaraka / Mwongozo", ar: "الوثائق والموسوعة" },
  { en: "Reconcile Vaccines", fr: "Rapprocher les vaccins", pt: "Reconciliar Vacinas", es: "Conciliar Vacunas", sw: "Uwianishaji wa Chanjo", ar: "مطابقة اللقاحات" },
  { en: "Data Sources", fr: "Sources de données", pt: "Fontes de Dados", es: "Fuentes de Datos", sw: "Vyanzo vya Takwimu", ar: "مصادر البيانات" },
  { en: "Settings", fr: "Paramètres", pt: "Definições", es: "Configuración", sw: "Mipangilio", ar: "الإعدادات" },
  { en: "Help", fr: "Aide", pt: "Ajuda", es: "Ayuda", sw: "Msaada", ar: "المساعدة" },
  { en: "Customize Sidebar", fr: "Personnaliser le menu", pt: "Personalizar Barra Lateral", es: "Personalizar Barra Lateral", sw: "Badilisha Menyu ya Pembeni", ar: "تخصيص القائمة الجانبية" },
  { en: "Help & User Guide", fr: "Aide & Guide utilisateur", pt: "Ajuda e Guia do Utilizador", es: "Ayuda y Guía de Usuario", sw: "Msaada na Mwongozo", ar: "المساعدة ودليل المستخدم" },
  { en: "Sync Conflicts", fr: "Conflits de synchronisation", pt: "Conflitos de Sincronização", es: "Conflictos de Sincronización", sw: "Migongano ya Usawazishaji", ar: "تعارضات المزامنة" },
  { en: "Field Teams", fr: "Équipes de terrain", pt: "Equipas de Campo", es: "Equipos de Campo", sw: "Timu za Uwanjani", ar: "الفرق الميدانية" },

  // ─── Location Cascade & Filters ──────────────────────────────────────────
  { en: "Filter by location", fr: "Filtrer par zone", pt: "Filtrar por localização", es: "Filtrar por ubicación", sw: "Chuja kwa eneo", ar: "تصفية حسب الموقع" },
  { en: "Province", fr: "Province", pt: "Província", es: "Provincia", sw: "Mkoa", ar: "المحافظة" },
  { en: "District", fr: "District", pt: "Distrito", es: "Distrito", sw: "Wilaya", ar: "المديرية" },
  { en: "Facility", fr: "Formation sanitaire", pt: "Unidade de Saúde", es: "Establecimiento", sw: "Kituo cha Afya", ar: "المرفق الصحي" },
  { en: "Health Facility", fr: "Formation sanitaire", pt: "Unidade de Saúde", es: "Establecimiento de Salud", sw: "Kituo cha Afya", ar: "المرفق الصحي" },
  { en: "Community", fr: "Communauté", pt: "Comunidade", es: "Comunidad", sw: "Jamii", ar: "المجتمع" },
  { en: "Village", fr: "Village", pt: "Aldeia", es: "Aldea", sw: "Kijiji", ar: "القرية" },
  { en: "All Provinces", fr: "Toutes les provinces", pt: "Todas as Províncias", es: "Todas las Provincias", sw: "Mikoa Yote", ar: "جميع المحافظات" },
  { en: "All Districts", fr: "Tous les districts", pt: "Todos os Distritos", es: "Todos los Distritos", sw: "Wilaya Zote", ar: "جميع المديريات" },
  { en: "All Facilities", fr: "Toutes les formations", pt: "Todas as Unidades", es: "Todos los Establecimientos", sw: "Vituo Vyote", ar: "جميع المرافق" },
  { en: "All Communities", fr: "Toutes les communautés", pt: "Todas as Comunidades", es: "Todas las Comunidades", sw: "Jamii Zote", ar: "جميع المجتمعات" },
  { en: "All Villages", fr: "Tous les villages", pt: "Todas as Aldeias", es: "Todas las Aldeas", sw: "Vijiji Vyote", ar: "جميع القرى" },
  { en: "All Years", fr: "Toutes les années", pt: "Todos os Anos", es: "Todos los Años", sw: "Miaka Yote", ar: "جميع السنوات" },
  { en: "All Roles", fr: "Tous les rôles", pt: "Todas as Funções", es: "Todos los Roles", sw: "Majukumu Yote", ar: "جميع الأدوار" },
  { en: "All Status", fr: "Tous les statuts", pt: "Todos os Estados", es: "Todos los Estados", sw: "Hali Zote", ar: "جميع الحالات" },
  { en: "Clear", fr: "Effacer", pt: "Limpar", es: "Limpiar", sw: "Futa", ar: "مسح" },
  { en: "Reset Filters", fr: "Réinitialiser les filtres", pt: "Repor Filtros", es: "Restablecer Filtros", sw: "Weka Upya Vichujio", ar: "إعادة تعيين الفلاتر" },

  // ─── Common Actions & Buttons ────────────────────────────────────────────
  { en: "Save", fr: "Enregistrer", pt: "Guardar", es: "Guardar", sw: "Hifadhi", ar: "حفظ" },
  { en: "Cancel", fr: "Annuler", pt: "Cancelar", es: "Cancelar", sw: "Ghairi", ar: "إلغاء" },
  { en: "Delete", fr: "Supprimer", pt: "Eliminar", es: "Eliminar", sw: "Futa", ar: "حذف" },
  { en: "Edit", fr: "Modifier", pt: "Editar", es: "Editar", sw: "Hariri", ar: "تعديل" },
  { en: "Refresh", fr: "Actualiser", pt: "Atualizar", es: "Actualizar", sw: "Onyesha Upya", ar: "تحديث" },
  { en: "Export", fr: "Exporter", pt: "Exportar", es: "Exportar", sw: "Hamisha", ar: "تصدير" },
  { en: "Export CSV", fr: "Exporter CSV", pt: "Exportar CSV", es: "Exportar CSV", sw: "Hamisha CSV", ar: "تصدير CSV" },
  { en: "Export Excel (.xlsx)", fr: "Exporter Excel (.xlsx)", pt: "Exportar Excel (.xlsx)", es: "Exportar Excel (.xlsx)", sw: "Hamisha Excel (.xlsx)", ar: "تصدير إكسل (.xlsx)" },
  { en: "Download Excel (.xlsx)", fr: "Télécharger Excel (.xlsx)", pt: "Transferir Excel (.xlsx)", es: "Descargar Excel (.xlsx)", sw: "Pakua Excel (.xlsx)", ar: "تنزيل إكسل (.xlsx)" },
  { en: "Print / PDF", fr: "Imprimer / PDF", pt: "Imprimir / PDF", es: "Imprimir / PDF", sw: "Chapisha / PDF", ar: "طباعة / PDF" },
  { en: "Import CSV", fr: "Importer CSV", pt: "Importar CSV", es: "Importar CSV", sw: "Ingiza CSV", ar: "استيراد CSV" },
  { en: "Template", fr: "Modèle", pt: "Modelo", es: "Plantilla", sw: "Kiolezo", ar: "قالب" },
  { en: "Columns", fr: "Colonnes", pt: "Colunas", es: "Columnas", sw: "Safu", ar: "الأعمدة" },
  { en: "Search...", fr: "Rechercher...", pt: "Pesquisar...", es: "Buscar...", sw: "Tafuta...", ar: "بحث..." },
  { en: "Search features...", fr: "Rechercher une fonction...", pt: "Pesquisar funcionalidades...", es: "Buscar funciones...", sw: "Tafuta vipengele...", ar: "البحث في الميزات..." },
  { en: "Sign In", fr: "Connexion", pt: "Iniciar Sessão", es: "Iniciar Sesión", sw: "Ingia", ar: "تسجيل الدخول" },
  { en: "Sign in to VaxPlan", fr: "Se connecter à VaxPlan", pt: "Entrar no VaxPlan", es: "Iniciar sesión en VaxPlan", sw: "Ingia VaxPlan", ar: "تسجيل الدخول إلى VaxPlan" },
  { en: "Request access", fr: "Demander un accès", pt: "Pedir acesso", es: "Solicitar acceso", sw: "Omba ufikiaji", ar: "طلب الوصول" },
  { en: "Free Demo", fr: "Démo gratuite", pt: "Demo Gratuita", es: "Demo Gratis", sw: "Onyesho la Bure", ar: "عرض تجريبي مجاني" },
  { en: "Request a Free Demo", fr: "Demander une démo gratuite", pt: "Pedir Demonstração Gratuita", es: "Solicitar una Demo Gratis", sw: "Omba Onyesho la Bure", ar: "اطلب عرضًا تجريبيًا مجانيًا" },
  { en: "Free Rollout Budget Calculator", fr: "Calculateur gratuit de déploiement", pt: "Calculadora Gratuita de Orçamento", es: "Calculadora Gratuita de Presupuesto", sw: "Kikokotoo cha Bure cha Bajeti", ar: "حاسبة ميزانية التنفيذ المجانية" },
  { en: "Rollout Calculator", fr: "Calculateur de déploiement", pt: "Calculadora de Implementação", es: "Calculadora de Despliegue", sw: "Kikokotoo cha Usambazaji", ar: "حاسبة التنفيذ" },
  { en: "Welcome back", fr: "Bon retour", pt: "Bem-vindo de volta", es: "Bienvenido de nuevo", sw: "Karibu tena", ar: "مرحبًا بعودتك" },
  { en: "Email address", fr: "Adresse e-mail", pt: "Endereço de email", es: "Correo electrónico", sw: "Barua pepe", ar: "البريد الإلكتروني" },
  { en: "Password", fr: "Mot de passe", pt: "Palavra-passe", es: "Contraseña", sw: "Nenosiri", ar: "كلمة المرور" },
  { en: "Forgot password?", fr: "Mot de passe oublié ?", pt: "Esqueceu a palavra-passe?", es: "¿Olvidó su contraseña?", sw: "Umesahau nenosiri?", ar: "هل نسيت كلمة المرور؟" },
  { en: "Add Staff", fr: "Ajouter du personnel", pt: "Adicionar Pessoal", es: "Agregar Personal", sw: "Ongeza Mfanyakazi", ar: "إضافة موظف" },
  { en: "Delete Staff", fr: "Supprimer le personnel", pt: "Eliminar Pessoal", es: "Eliminar Personal", sw: "Futa Mfanyakazi", ar: "حذف الموظف" },
  { en: "Staff Roster Management", fr: "Gestion du personnel", pt: "Gestão da Equipa", es: "Gestión de Personal", sw: "Usimamizi wa Orodha ya Wafanyakazi", ar: "إدارة كادر الموظفين" },

  // ─── Global Standards, DQA, LQAS, AEFI, Rollout & Statuses ───────────────
  { en: "WHO Global Standards Workspace", fr: "Espace Normes Mondiales OMS", pt: "Espaço Normas Globais OMS", es: "Espacio Estándares Globales OMS", sw: "Viwango vya Kimataifa vya WHO", ar: "مساحة المعايير العالمية لمنظمة الصحة العالمية" },
  { en: "Suspect Vaccine", fr: "Vaccin suspect", pt: "Vacina Suspeita", es: "Vacuna Sospechosa", sw: "Chanjo Inayoshukiwa", ar: "اللقاح المشتبه به" },
  { en: "Batch / Lot Number", fr: "Numéro de lot", pt: "Número do Lote", es: "Número de Lote", sw: "Namba ya Kundi / Loti", ar: "رقم التشغيلة / الدفعة" },
  { en: "Onset Date", fr: "Date d'apparition", pt: "Data de Início", es: "Fecha de Inicio", sw: "Tarehe ya Kuanza", ar: "تاريخ البدء" },
  { en: "Outcome", fr: "Issue clinique", pt: "Desfecho", es: "Desenlace", sw: "Matokeo", ar: "النتيجة" },
  { en: "Clinical Reaction Description", fr: "Description de la réaction clinique", pt: "Descrição da Reação Clínica", es: "Descripción de la Reacción Clínica", sw: "Maelezo ya Dalili", ar: "وصف التفاعل السريري" },
  { en: "Submit AEFI Report", fr: "Soumettre le rapport MAPI", pt: "Submeter Relatório EAPV", es: "Enviar Informe ESAVI", sw: "Wasilisha Ripoti ya AEFI", ar: "إرسال تقرير AEFI" },
  { en: "Single-Site Mode", fr: "Mode site unique", pt: "Modo Unidade Única", es: "Modo Sitio Único", sw: "Hali ya Kituo Kimoja", ar: "وضع الموقع الواحد" },
  { en: "Multi-Site / Multi-Level", fr: "Multi-sites / Multi-niveaux", pt: "Multi-Unidades / Multi-Nível", es: "Multisitio / Multinivel", sw: "Vituo Vingi / Ngazi Nyingi", ar: "متعدد المواقع / المستويات" },
  { en: "Single-Lot Mode", fr: "Mode lot unique", pt: "Modo Lote Único", es: "Modo Lote Único", sw: "Hali ya Loti Moja", ar: "وضع الدفعة الواحدة" },
  { en: "Multi-Lot / Multi-District", fr: "Multi-lots / Multi-districts", pt: "Multi-Lotes / Multi-Distritos", es: "Multilote / Multidistrito", sw: "Loti Nyingi / Wilaya Nyingi", ar: "متعدد الدفعات / المديريات" },
  { en: "Save Assessment to DB", fr: "Enregistrer l'évaluation", pt: "Guardar Avaliação", es: "Guardar Evaluación", sw: "Hifadhi Tathmini", ar: "حفظ التقييم في قاعدة البيانات" },
  { en: "Send Broadcast SMS", fr: "Envoyer le SMS groupé", pt: "Enviar SMS em Massa", es: "Enviar SMS Masivo", sw: "Tuma Ujumbe wa SMS kwa Wote", ar: "إرسال رسالة SMS جماعية" },
  { en: "Broadcast SMS Studio", fr: "Studio de diffusion SMS", pt: "Estúdio de Difusão SMS", es: "Estudio de Difusión SMS", sw: "Kituo cha Utangazaji wa SMS", ar: "استوديو البث النصي SMS" },
  { en: "Active", fr: "Actif", pt: "Ativo", es: "Activo", sw: "Hai", ar: "نشط" },
  { en: "Inactive", fr: "Inactif", pt: "Inativo", es: "Inactivo", sw: "Haifanyi kazi", ar: "غير نشط" },
  { en: "Draft", fr: "Brouillon", pt: "Rascunho", es: "Borrador", sw: "Rasimu", ar: "مسودة" },
  { en: "Approved", fr: "Approuvé", pt: "Aprovado", es: "Aprobado", sw: "Imeidhinishwa", ar: "معتمد" },
  { en: "Pending", fr: "En attente", pt: "Pendente", es: "Pendiente", sw: "Inasubiri", ar: "قيد الانتظار" },
  { en: "Completed", fr: "Terminé", pt: "Concluído", es: "Completado", sw: "Imekamilika", ar: "مكتمل" },
  { en: "Watchlist", fr: "À surveiller", pt: "Em Observação", es: "En Observación", sw: "Chini ya Uangalizi", ar: "قائمة المراقبة" },
  { en: "Critical", fr: "Critique", pt: "Crítico", es: "Crítico", sw: "Hatari Kubwa", ar: "حرج" },
  { en: "Online", fr: "En ligne", pt: "Online", es: "En línea", sw: "Mtandaoni", ar: "متصل" },
  { en: "Offline Mode", fr: "Mode hors ligne", pt: "Modo Offline", es: "Modo sin conexión", sw: "Nje ya mtandao", ar: "وضع عدم الاتصال" },
];

// Build fast case-insensitive lookup maps per locale
const LOOKUP_BY_LOCALE: Record<TargetLocale, Map<string, string>> = {
  fr: new Map(),
  pt: new Map(),
  es: new Map(),
  sw: new Map(),
  ar: new Map(),
};

for (const entry of PHRASE_ENTRIES) {
  const key = entry.en.trim().toLowerCase();
  LOOKUP_BY_LOCALE.fr.set(key, entry.fr);
  LOOKUP_BY_LOCALE.pt.set(key, entry.pt);
  LOOKUP_BY_LOCALE.es.set(key, entry.es);
  LOOKUP_BY_LOCALE.sw.set(key, entry.sw);
  LOOKUP_BY_LOCALE.ar.set(key, entry.ar);
}

const PREFIX_RULES: Record<TargetLocale, Array<{ prefix: string; replacement: string }>> = {
  fr: [
    { prefix: "active country:", replacement: "Pays actif :" },
    { prefix: "search ", replacement: "Rechercher " },
    { prefix: "select ", replacement: "Sélectionner " },
    { prefix: "all ", replacement: "Tous les " },
    { prefix: "add ", replacement: "Ajouter " },
  ],
  pt: [
    { prefix: "active country:", replacement: "País ativo:" },
    { prefix: "search ", replacement: "Pesquisar " },
    { prefix: "select ", replacement: "Selecionar " },
    { prefix: "all ", replacement: "Todos " },
    { prefix: "add ", replacement: "Adicionar " },
  ],
  es: [
    { prefix: "active country:", replacement: "País activo:" },
    { prefix: "search ", replacement: "Buscar " },
    { prefix: "select ", replacement: "Seleccionar " },
    { prefix: "all ", replacement: "Todos " },
    { prefix: "add ", replacement: "Agregar " },
  ],
  sw: [
    { prefix: "active country:", replacement: "Nchi inayotumika:" },
    { prefix: "search ", replacement: "Tafuta " },
    { prefix: "select ", replacement: "Chagua " },
    { prefix: "all ", replacement: "Zote " },
    { prefix: "add ", replacement: "Ongeza " },
  ],
  ar: [
    { prefix: "active country:", replacement: "الدولة النشطة:" },
    { prefix: "search ", replacement: "بحث " },
    { prefix: "select ", replacement: "اختر " },
    { prefix: "all ", replacement: "جميع " },
    { prefix: "add ", replacement: "إضافة " },
  ],
};

/**
 * Translates an English UI phrase into the target locale if present in the
 * curated WHO EPI & VaxPlan dictionary (or matching a safe UI prefix).
 * Preserves leading/trailing whitespace and returns the original string
 * untouched for proper nouns, vaccine codes, and numeric values.
 */
export function translateUiPhrase(text: string, locale: string): string {
  if (!text || locale === "en") return text;
  if (!(locale in LOOKUP_BY_LOCALE)) return text;

  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 140) return text;

  const leading = text.slice(0, text.indexOf(trimmed));
  const trailing = text.slice(text.indexOf(trimmed) + trimmed.length);
  const lower = trimmed.toLowerCase();

  const map = LOOKUP_BY_LOCALE[locale as TargetLocale];
  const exact = map.get(lower);
  if (exact) {
    return `${leading}${exact}${trailing}`;
  }

  // Match safe UI prefixes (e.g. "Active country: Republic of Zambia...")
  const rules = PREFIX_RULES[locale as TargetLocale];
  for (const rule of rules) {
    if (lower.startsWith(rule.prefix)) {
      const rest = trimmed.slice(rule.prefix.length);
      const trimmedRest = rest.trim();
      const translatedRest = map.get(trimmedRest.toLowerCase()) ?? trimmedRest;
      const spacer = rule.replacement.endsWith(" ") ? "" : rest.startsWith(" ") ? " " : "";
      return `${leading}${rule.replacement}${spacer}${translatedRest}${trailing}`;
    }
  }

  return text;
}
