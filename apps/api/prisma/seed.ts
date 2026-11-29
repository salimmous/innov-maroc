import {
  PrismaClient,
  KnowledgeSection,
  AutomationTriggerType,
  LeadStatus,
  AiAutonomyLevel,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import * as fs from 'node:fs';
import * as path from 'node:path';

const prisma = new PrismaClient();

interface CatalogFixture {
  poles: Array<{ slug: string; name: string; sort_order: number }>;
  categories: Array<{
    pole_slug: string;
    slug: string;
    name: string;
    keywords: string;
    source_slug: string | null;
  }>;
  knowledge: Array<{
    section: string;
    slug: string;
    title: string;
    content: string;
    tags: string[];
    source: string;
  }>;
  formations: Array<{
    pole_slug: string;
    category_slug: string;
    code: string;
    slug: string;
    title: string;
    summary: string;
    duration_days: number;
    duration_hours: number | null;
    modes: string[];
    price_inter_mad: string | number | null;
    price_intra_mad: string | number | null;
    subcategory: string;
    objectives: string;
    target_audience: string;
    programme: string;
    prerequisites: string;
    required_materials: string;
    source_url: string | null;
  }>;
}

const PERMISSIONS_SPEC = [
  ['dashboard:read', 'dashboard', 'read', 'View executive and operational metrics'],
  ['crm:read', 'crm', 'read', 'View leads, contacts, companies, customers, deals'],
  ['crm:write', 'crm', 'write', 'Create and update CRM records and pipelines'],
  ['crm:delete', 'crm', 'delete', 'Soft-delete or merge CRM records'],
  ['communications:read', 'communications', 'read', 'View Outlook and WhatsApp unified inbox'],
  ['communications:send', 'communications', 'send', 'Send non-financial replies and drafts'],
  ['communications:approve_offer', 'communications', 'approve_offer', 'Approve commercial offers and AI commitments'],
  ['training:read', 'training', 'read', 'View training catalogue, sessions, participants'],
  ['training:write', 'training', 'write', 'Manage programmes, sessions, attendance, certificates'],
  ['finance:read', 'finance', 'read', 'View quotations, invoices, payments, balances'],
  ['finance:write', 'finance', 'write', 'Create quotations, invoices, credit notes, payment logs'],
  ['finance:approve', 'finance', 'approve', 'Approve quotations and verify settled payments'],
  ['marketing:read', 'marketing', 'read', 'View email campaigns, segments, templates'],
  ['marketing:write', 'marketing', 'write', 'Manage and schedule email marketing campaigns'],
  ['tasks:read', 'tasks', 'read', 'View tasks and calendar'],
  ['tasks:write', 'tasks', 'write', 'Create, assign, and complete tasks'],
  ['team:read', 'team', 'read', 'View employee directory and departments'],
  ['team:write', 'team', 'write', 'Manage employees, roles, and permissions'],
  ['ai_agents:read', 'ai_agents', 'read', 'Execute and inspect AI agent runs'],
  ['ai_agents:manage', 'ai_agents', 'manage', 'Configure AI prompts, models, tools, knowledge'],
  ['automations:read', 'automations', 'read', 'Inspect automation workflows and execution logs'],
  ['automations:manage', 'automations', 'manage', 'Create, enable, disable, and approve automations'],
  ['reports:read', 'reports', 'read', 'View commercial, training, finance, marketing reports'],
  ['reports:export', 'reports', 'export', 'Export CSV, Excel, and PDF business reports'],
  ['documents:read', 'documents', 'read', 'Preview and download authorized business documents'],
  ['documents:write', 'documents', 'write', 'Upload and version documents'],
  ['contracts:read', 'contracts', 'read', 'View corporate training and CSF contracts'],
  ['contracts:write', 'contracts', 'write', 'Create, update, and sign customer contracts'],
  ['support:read', 'support', 'read', 'View customer support tickets and SLA queues'],
  ['support:write', 'support', 'write', 'Manage, reply to, and resolve customer support tickets'],
  ['hr:read', 'hr', 'read', 'View HR attendance, projects, and internal approvals'],
  ['hr:write', 'hr', 'write', 'Record HR attendance, manage projects, and decide approvals'],
  ['portal:manage', 'portal', 'manage', 'Issue and revoke external Customer Portal access tokens'],
  ['privacy:manage', 'privacy', 'manage', 'Execute GDPR and Moroccan Law 09-08 data export and erasure workflows'],
  ['settings:manage', 'settings', 'manage', 'Configure system settings, taxes, integrations, backups'],
] as const;

const ROLE_MATRIX: Record<string, { name: string; description: string; perms: string[] }> = {
  SUPER_ADMIN: {
    name: 'Super Admin',
    description: 'Unrestricted platform administration and security governance',
    perms: PERMISSIONS_SPEC.map((p) => p[0]),
  },
  COMPANY_OWNER: {
    name: 'Company Owner',
    description: 'Executive direction of INNOV MAROC across all commercial, training, and financial modules',
    perms: PERMISSIONS_SPEC.map((p) => p[0]),
  },
  ADMINISTRATOR: {
    name: 'Administrator',
    description: 'Operational platform administrator',
    perms: PERMISSIONS_SPEC.map((p) => p[0]),
  },
  MANAGER: {
    name: 'Manager',
    description: 'Departmental manager supervising commercial, training, and team workloads',
    perms: [
      'dashboard:read', 'crm:read', 'crm:write', 'communications:read', 'communications:send',
      'communications:approve_offer', 'training:read', 'training:write', 'finance:read',
      'tasks:read', 'tasks:write', 'team:read', 'ai_agents:read', 'automations:read',
      'reports:read', 'reports:export', 'documents:read', 'documents:write',
      'contracts:read', 'contracts:write', 'support:read', 'support:write',
      'hr:read', 'hr:write', 'portal:manage',
    ],
  },
  COMMERCIAL: {
    name: 'Commercial',
    description: 'B2B training advisor managing leads, pipeline, inbox, and draft quotations',
    perms: [
      'dashboard:read', 'crm:read', 'crm:write', 'communications:read', 'communications:send',
      'training:read', 'finance:read', 'finance:write', 'tasks:read', 'tasks:write',
      'ai_agents:read', 'documents:read', 'documents:write',
      'contracts:read', 'support:read', 'support:write', 'portal:manage',
    ],
  },
  TRAINING_MANAGER: {
    name: 'Training Manager',
    description: 'Pedagogical and session operations coordinator (CSF/OFPPT, trainers, certificates)',
    perms: [
      'dashboard:read', 'crm:read', 'training:read', 'training:write', 'tasks:read', 'tasks:write',
      'team:read', 'ai_agents:read', 'reports:read', 'documents:read', 'documents:write',
    ],
  },
  TRAINER: {
    name: 'Trainer',
    description: 'Assigned trainer/consultant with access to training sessions, attendance, and materials only',
    perms: ['training:read', 'tasks:read', 'tasks:write', 'documents:read'],
  },
  FINANCE: {
    name: 'Finance',
    description: 'Invoicing, Moroccan VAT governance, payment verification, and financial reporting',
    perms: [
      'dashboard:read', 'crm:read', 'finance:read', 'finance:write', 'finance:approve',
      'tasks:read', 'tasks:write', 'ai_agents:read', 'reports:read', 'reports:export',
      'documents:read', 'documents:write',
    ],
  },
  MARKETING: {
    name: 'Marketing',
    description: 'Audience segmentation, consent-compliant email campaigns, and lead acquisition analytics',
    perms: [
      'dashboard:read', 'crm:read', 'training:read', 'marketing:read', 'marketing:write',
      'tasks:read', 'tasks:write', 'ai_agents:read', 'reports:read',
    ],
  },
  EMPLOYEE: {
    name: 'Employee',
    description: 'Standard staff access restricted from confidential financial and administrative modules',
    perms: ['tasks:read', 'tasks:write', 'training:read', 'documents:read'],
  },
};

export async function runSeed(): Promise<void> {
  const permMap = new Map<string, string>();
  for (const [code, module, action, description] of PERMISSIONS_SPEC) {
    const p = await prisma.permission.upsert({
      where: { code },
      update: { module, action, description },
      create: { code, module, action, description },
    });
    permMap.set(code, p.id);
  }

  const roleMap = new Map<string, string>();
  for (const [code, spec] of Object.entries(ROLE_MATRIX)) {
    const role = await prisma.role.upsert({
      where: { code },
      update: { name: spec.name, description: spec.description, isSystem: true },
      create: { code, name: spec.name, description: spec.description, isSystem: true },
    });
    roleMap.set(code, role.id);

    for (const permCode of spec.perms) {
      const permissionId = permMap.get(permCode);
      if (permissionId) {
        await prisma.rolePermission.upsert({
          where: { roleId_permissionId: { roleId: role.id, permissionId } },
          update: {},
          create: { roleId: role.id, permissionId },
        });
      }
    }
  }

  const departments = [
    ['DIR', 'Direction Generale', 'Pilotage executif INNOV MAROC Casablanca'],
    ['COM', 'Commercial & Grands Comptes', 'Qualification B2B, devis inter/intra et CSF/OFPPT'],
    ['PED', 'Ingenierie de Formation', 'Planification des sessions, formateurs et certificats'],
    ['CNS', 'Conseil & Audit', 'Missions GIAC, diagnostic organisationnel et ISO/QHSE'],
    ['FIN', 'Finance & Facturation', 'Facturation MAD, TVA, recouvrement et tresorerie'],
    ['MKT', 'Marketing & Acquisition', 'Campagnes emailing, formulaires web et Lead Ads'],
  ];
  const deptMap = new Map<string, string>();
  for (const [code, name, description] of departments) {
    const d = await prisma.department.upsert({
      where: { code },
      update: { name, description },
      create: { code, name, description },
    });
    deptMap.set(code, d.id);
  }

  const adminPassword = process.env.INITIAL_ADMIN_PASSWORD || 'InnovMaroc2026!';
  const passwordHash = await bcrypt.hash(adminPassword, 12);
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@innov-maroc.com' },
    update: { isActive: true },
    create: {
      email: 'admin@innov-maroc.com',
      passwordHash,
      firstName: 'Direction',
      lastName: 'INNOV MAROC',
      phone: '+212 522 247 210',
      preferredLanguage: 'FR',
    },
  });

  const ownerRoleId = roleMap.get('COMPANY_OWNER')!;
  await prisma.userRole.upsert({
    where: { userId_roleId: { userId: adminUser.id, roleId: ownerRoleId } },
    update: {},
    create: { userId: adminUser.id, roleId: ownerRoleId },
  });

  await prisma.employee.upsert({
    where: { userId: adminUser.id },
    update: {},
    create: {
      userId: adminUser.id,
      departmentId: deptMap.get('DIR')!,
      primaryRoleId: ownerRoleId,
      employeeCode: 'IM-DIR-001',
      jobPosition: 'Direction Generale',
      phone: '+212 522 247 210',
    },
  });

  const sources = [
    ['WEBSITE', 'Site Web innov-maroc.com', 'WEB_FORM'],
    ['WEBSITE_NEWSLETTER', 'Formulaire Web Restez Informe (Newsletter)', 'WEB_NEWSLETTER'],
    ['WEBSITE_RDV', 'Formulaire Web Prendre Rendez-vous', 'WEB_APPOINTMENT'],
    ['FACEBOOK_LEAD_ADS', 'Facebook Lead Ads', 'META_ADS'],
    ['LINKEDIN', 'LinkedIn B2B', 'SOCIAL'],
    ['WHATSAPP', 'WhatsApp Business (+212 660 034 951)', 'MESSAGING'],
    ['OUTLOOK', 'Microsoft Outlook (contact@innov-maroc.com)', 'EMAIL'],
    ['MANUAL', 'Saisie Commerciale Directe', 'INTERNAL'],
    ['IMPORT_CSV', 'Import Excel / CSV', 'BATCH'],
    ['API_INTEGRATION', 'Webhook API Externe', 'API'],
  ];
  for (const [code, name, channelType] of sources) {
    await prisma.leadSource.upsert({
      where: { code },
      update: { name, channelType },
      create: { code, name, channelType },
    });
  }

  const pipeline = await prisma.pipeline.upsert({
    where: { code: 'INNOV_COMMERCIAL_B2B' },
    update: { name: 'Pipeline Commercial INNOV MAROC (19 Etapes)', isDefault: true },
    create: {
      code: 'INNOV_COMMERCIAL_B2B',
      name: 'Pipeline Commercial INNOV MAROC (19 Etapes)',
      description: 'Cycle commercial complet 19 etapes Formation & Conseil B2B / Individuel',
      isDefault: true,
    },
  });

  const stagesSpec: Array<[string, string, number, number, LeadStatus, boolean]> = [
    ['NEW_CONTACT', 'New Contact', 1, 5, LeadStatus.NEW, false],
    ['NEW_LEAD', 'New Lead', 2, 10, LeadStatus.NEW, false],
    ['AI_CLASSIFIED', 'AI Classified', 3, 15, LeadStatus.CLASSIFIED, false],
    ['ASSIGNED', 'Assigned', 4, 20, LeadStatus.CLASSIFIED, false],
    ['FIRST_CONTACT_PENDING', 'First Contact Pending', 5, 25, LeadStatus.CLASSIFIED, false],
    ['CONTACTED', 'Contacted', 6, 35, LeadStatus.CONTACTED, false],
    ['QUALIFIED', 'Qualified', 7, 45, LeadStatus.QUALIFIED, false],
    ['NEEDS_ANALYSIS', 'Needs Analysis', 8, 55, LeadStatus.QUALIFIED, false],
    ['PROPOSAL_PREPARATION', 'Proposal Preparation', 9, 60, LeadStatus.QUALIFIED, false],
    ['PROPOSAL_SENT', 'Proposal Sent', 10, 70, LeadStatus.PROPOSAL_SENT, false],
    ['NEGOTIATION', 'Negotiation', 11, 80, LeadStatus.NEGOTIATION, false],
    ['WAITING_FOR_CUSTOMER', 'Waiting For Customer', 12, 85, LeadStatus.NEGOTIATION, false],
    ['WON', 'Won', 13, 100, LeadStatus.WON, true],
    ['LOST', 'Lost', 14, 0, LeadStatus.LOST, true],
    ['NURTURING', 'Nurturing', 15, 15, LeadStatus.CONTACTED, false],
    ['CUSTOMER', 'Customer', 16, 100, LeadStatus.WON, false],
    ['TRAINING_REGISTERED', 'Training Registered', 17, 100, LeadStatus.WON, false],
    ['TRAINING_COMPLETED', 'Training Completed', 18, 100, LeadStatus.WON, false],
    ['RETENTION', 'Retention', 19, 100, LeadStatus.WON, false],
  ];
  for (const [code, name, sortOrder, winProbability, mappedStatus, isTerminal] of stagesSpec) {
    await prisma.pipelineStage.upsert({
      where: { pipelineId_code: { pipelineId: pipeline.id, code } },
      update: { name, sortOrder, winProbability, mappedStatus, isTerminal },
      create: {
        pipelineId: pipeline.id,
        code,
        name,
        sortOrder,
        winProbability,
        mappedStatus,
        isTerminal,
      },
    });
  }

  const additionalPipelines: Array<{
    code: string;
    name: string;
    description: string;
    stages: Array<[string, string, number, number, LeadStatus, boolean]>;
  }> = [
    {
      code: 'TRAINING_REGISTRATIONS',
      name: 'Pipeline Inscriptions Formation & CSF',
      description: 'Suivi operationnel des inscriptions inter/intra, dossiers CSF/OFPPT et certification',
      stages: [
        ['TRAINING_INQUIRY', 'Demande Inscription', 1, 20, LeadStatus.NEW, false],
        ['SESSION_MATCHED', 'Session Identifiee', 2, 45, LeadStatus.QUALIFIED, false],
        ['DOSSIER_CSF_PREP', 'Montage Dossier CSF / GIAC', 3, 65, LeadStatus.PROPOSAL_SENT, false],
        ['TRAINING_REGISTERED', 'Inscrit en Session', 4, 90, LeadStatus.WON, false],
        ['TRAINING_COMPLETED', 'Formation Realisee & Certifiee', 5, 100, LeadStatus.WON, true],
      ],
    },
    {
      code: 'CONSULTING_OPPORTUNITIES',
      name: 'Pipeline Conseil & Audit B2B',
      description: 'Missions de conseil, AMOA SI, audit industriel et conduite du changement',
      stages: [
        ['CONSULTING_INQUIRY', 'Expression de Besoin Conseil', 1, 15, LeadStatus.NEW, false],
        ['SCOPING_APPOINTMENT', 'Rendez-vous de Cadrage', 2, 35, LeadStatus.CONTACTED, false],
        ['DIAGNOSTIC_PROPOSAL', 'Note Methodologique & Offre', 3, 65, LeadStatus.PROPOSAL_SENT, false],
        ['CONTRACT_NEGOTIATION', 'Negociation Convention', 4, 85, LeadStatus.NEGOTIATION, false],
        ['WON', 'Mission Signee', 5, 100, LeadStatus.WON, true],
        ['LOST', 'Mission Non Retenue', 6, 0, LeadStatus.LOST, true],
      ],
    },
    {
      code: 'CORPORATE_CUSTOMERS',
      name: 'Cycle Grands Comptes & Fidelisation',
      description: 'Developpement annuel des comptes entreprises, conventions cadres et retention',
      stages: [
        ['CUSTOMER', 'Compte Client Actif', 1, 100, LeadStatus.WON, false],
        ['ANNUAL_PLAN_REVIEW', 'Plan de Formation Annuel', 2, 75, LeadStatus.QUALIFIED, false],
        ['RETENTION', 'Renouvellement & Fidelisation', 3, 90, LeadStatus.WON, false],
        ['NURTURING', 'Veille & Relance Periodique', 4, 30, LeadStatus.CONTACTED, false],
      ],
    },
  ];

  for (const pSpec of additionalPipelines) {
    const p = await prisma.pipeline.upsert({
      where: { code: pSpec.code },
      update: { name: pSpec.name, description: pSpec.description },
      create: {
        code: pSpec.code,
        name: pSpec.name,
        description: pSpec.description,
        isDefault: false,
      },
    });
    for (const [code, name, sortOrder, winProbability, mappedStatus, isTerminal] of pSpec.stages) {
      await prisma.pipelineStage.upsert({
        where: { pipelineId_code: { pipelineId: p.id, code } },
        update: { name, sortOrder, winProbability, mappedStatus, isTerminal },
        create: {
          pipelineId: p.id,
          code,
          name,
          sortOrder,
          winProbability,
          mappedStatus,
          isTerminal,
        },
      });
    }
  }

  await prisma.taxConfiguration.upsert({
    where: { code: 'TVA_MAROC_20' },
    update: { isDefault: true },
    create: {
      code: 'TVA_MAROC_20',
      name: 'TVA Standard Maroc (20%)',
      ratePercent: 20.0,
      legalMention: 'TVA au taux normal de 20% selon le Code General des Impots (Maroc).',
      isDefault: true,
    },
  });
  await prisma.taxConfiguration.upsert({
    where: { code: 'TVA_EXONEREE_CGI' },
    update: {},
    create: {
      code: 'TVA_EXONEREE_CGI',
      name: 'Exoneration TVA sur Attestation',
      ratePercent: 0.0,
      legalMention: 'Exoneration de TVA sur presentation d attestation reglementaire valide.',
      isDefault: false,
    },
  });
  await prisma.taxConfiguration.upsert({
    where: { code: 'EXPORT_AFRIQUE_0' },
    update: {},
    create: {
      code: 'EXPORT_AFRIQUE_0',
      name: 'Prestation Internationale / Export (0%)',
      ratePercent: 0.0,
      legalMention: 'Prestation de formation ou conseil realisee a l export.',
      isDefault: false,
    },
  });

  const casablancaLoc = await prisma.trainingLocation.findFirst({
    where: { name: 'Centre INNOV MAROC Casablanca' },
  });
  if (!casablancaLoc) {
    const loc = await prisma.trainingLocation.create({
      data: {
        name: 'Centre INNOV MAROC Casablanca',
        city: 'Casablanca',
        country: 'Maroc',
        address: '39 Rue Vouziers, Angle Boulevard Emile Zola, 20300 Casablanca',
        isVirtual: false,
      },
    });
    await prisma.trainingRoom.createMany({
      data: [
        { locationId: loc.id, name: 'Salle Atlas (Casablanca)', capacity: 20 },
        { locationId: loc.id, name: 'Salle Anfa Executive', capacity: 14 },
      ],
    });
    await prisma.trainingLocation.createMany({
      data: [
        {
          name: 'Intra-Entreprise (Site Client)',
          city: 'Maroc & Afrique',
          country: 'Maroc',
          address: 'Locaux de l entreprise cliente',
          isVirtual: false,
        },
        {
          name: 'Classe Virtuelle Live (Distanciel)',
          city: 'En ligne',
          country: 'Maroc',
          address: 'Plateforme visioconference synchrone',
          isVirtual: true,
        },
      ],
    });
  }

  const catalogPath = path.join(__dirname, 'seed-data', 'innov-maroc-catalog.json');
  if (fs.existsSync(catalogPath)) {
    const raw = fs.readFileSync(catalogPath, 'utf8');
    const catalog = JSON.parse(raw) as CatalogFixture;

    const poleCabinets: Record<string, string> = {
      'multi-disciplinaire': 'Maroc Performance',
      'informatique-digital': 'Innov Systems',
      'industriel-technique': 'CPFI Formation',
    };
    const poleIdBySlug = new Map<string, string>();
    for (const p of catalog.poles) {
      const pole = await prisma.trainingPole.upsert({
        where: { slug: p.slug },
        update: { name: p.name, sortOrder: p.sort_order, cabinet: poleCabinets[p.slug] || 'INNOV MAROC' },
        create: {
          slug: p.slug,
          name: p.name,
          sortOrder: p.sort_order,
          cabinet: poleCabinets[p.slug] || 'INNOV MAROC',
        },
      });
      poleIdBySlug.set(p.slug, pole.id);
    }

    const catIdBySlug = new Map<string, string>();
    for (const c of catalog.categories) {
      const poleId = poleIdBySlug.get(c.pole_slug);
      if (!poleId) continue;
      const cat = await prisma.trainingCategory.upsert({
        where: { slug: c.slug },
        update: { name: c.name, keywords: c.keywords || '', sourceSlug: c.source_slug },
        create: {
          poleId,
          slug: c.slug,
          name: c.name,
          keywords: c.keywords || '',
          sourceSlug: c.source_slug,
        },
      });
      catIdBySlug.set(c.slug, cat.id);

      await prisma.leadCategory.upsert({
        where: { code: c.slug.toUpperCase().replace(/[^A-Z0-9]/g, '_') },
        update: { name: c.name, trainingCategoryId: cat.id },
        create: {
          code: c.slug.toUpperCase().replace(/[^A-Z0-9]/g, '_'),
          name: c.name,
          trainingCategoryId: cat.id,
        },
      });
    }

    const existingProgCount = await prisma.trainingProgramme.count();
    if (existingProgCount === 0 && catalog.formations.length > 0) {
      const subcatCache = new Map<string, string>();
      const seenCodes = new Set<string>();
      const seenSlugs = new Set<string>();
      const batchData: Array<any> = [];

      for (const f of catalog.formations) {
        const categoryId = catIdBySlug.get(f.category_slug);
        if (!categoryId) continue;
        const ref = seenCodes.has(f.code) ? `${f.code}-${f.slug.slice(0, 6).toUpperCase()}` : f.code;
        seenCodes.add(ref);
        if (seenSlugs.has(f.slug)) continue;
        seenSlugs.add(f.slug);

        let subcategoryId: string | null = null;
        if (f.subcategory) {
          const primarySub = f.subcategory.split('>')[0].trim();
          const subSlug = `${f.category_slug}-${primarySub}`
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/(^-|-$)/g, '')
            .slice(0, 90);
          if (subSlug) {
            if (!subcatCache.has(subSlug)) {
              const sub = await prisma.trainingSubcategory.upsert({
                where: { slug: subSlug },
                update: { name: primarySub },
                create: { categoryId, slug: subSlug, name: primarySub },
              });
              subcatCache.set(subSlug, sub.id);
            }
            subcategoryId = subcatCache.get(subSlug) || null;
          }
        }

        const mappedModes = ['IN_PERSON', 'ONLINE', 'IN_COMPANY', 'INTER_COMPANY'];
        batchData.push({
          reference: ref,
          slug: f.slug,
          title: f.title,
          description: f.summary || '',
          categoryId,
          subcategoryId,
          subcategoryLabel: f.subcategory || '',
          objectives: f.objectives || '',
          prerequisites: f.prerequisites || '',
          programmeDetails: f.programme || '',
          targetAudience: f.target_audience || '',
          durationDays: f.duration_days || 3,
          durationHours: f.duration_hours || (f.duration_days || 3) * 7,
          priceInterMad: f.price_inter_mad !== null ? Number(f.price_inter_mad) : null,
          priceIntraMad: f.price_intra_mad !== null ? Number(f.price_intra_mad) : null,
          deliveryModesJson: mappedModes,
          requiredMaterials: f.required_materials || '',
          sourceUrl: f.source_url,
          isActive: true,
        });
      }

      if (batchData.length > 0) {
        await prisma.trainingProgramme.createMany({
          data: batchData,
          skipDuplicates: true,
        });
      }
    }

    for (const k of catalog.knowledge) {
      const section = k.section as KnowledgeSection;
      await prisma.knowledgeDocument.upsert({
        where: { slug: k.slug },
        update: { title: k.title, content: k.content, tagsJson: k.tags || [], isVerified: true },
        create: {
          section,
          slug: k.slug,
          title: k.title,
          content: k.content,
          tagsJson: k.tags || [],
          source: k.source || 'INNOV_MAROC_MASTER',
          isVerified: true,
          isActive: true,
        },
      });
    }
  }

  const agentsSpec: Array<{
    slug: string;
    name: string;
    responsibility: string;
    systemPrompt: string;
    tools: string[];
    perms: string[];
    sections: string[];
    approval: boolean;
    autonomy: AiAutonomyLevel;
    channels: string[];
    actions: string[];
  }> = [
    {
      slug: 'central-orchestrator',
      name: 'Central AI Orchestrator',
      responsibility: 'Route business events across all 11 specialized domain agents, enforce CNDP 09-08 privacy rules, and enforce commercial approval gates.',
      systemPrompt: 'Tu es l orchestrateur central d INNOV MAROC. Analyse la demande entrante, selectionne l agent specialise pertinent, verifie les autorisations RBAC et bloque tout envoi d offre chiffree sans approbation humaine.',
      tools: ['route_to_agent', 'search_knowledge', 'check_approval_policy'],
      perms: ['ai_agents:read'],
      sections: ['COMPANY_INFO', 'BUSINESS_RULES', 'ESCALATION_RULES'],
      approval: false,
      autonomy: AiAutonomyLevel.LEVEL_3_CONTROLLED_AUTONOMY,
      channels: ['EMAIL', 'WHATSAPP', 'WEBSITE', 'CRM', 'INTERNAL'],
      actions: ['ROUTE_EVENT', 'CLASSIFY'],
    },
    {
      slug: 'email-agent',
      name: 'Email Agent (Outlook)',
      responsibility: 'Monitor authorized Outlook mailboxes, identify customers and threads, classify intent and urgency, extract requirements, summarize threads, draft replies, and create follow-up tasks.',
      systemPrompt: 'Tu es le conseiller formation senior d INNOV MAROC sur Outlook. Identifie l intention du client, l urgence, la categorie parmi les 46 categories reelles, et redige un brouillon professionnel sans jamais inventer de tarif ni de date.',
      tools: ['search_knowledge', 'search_catalogue', 'lookup_contact', 'create_email_draft', 'create_followup_task'],
      perms: ['communications:read', 'communications:send'],
      sections: ['COMPANY_INFO', 'BUSINESS_RULES', 'COMMUNICATION_STYLE', 'EMAIL_INSTRUCTIONS', 'SALES_INSTRUCTIONS', 'ESCALATION_RULES'],
      approval: true,
      autonomy: AiAutonomyLevel.LEVEL_2_SUPERVISED,
      channels: ['EMAIL'],
      actions: ['CLASSIFY_EMAIL', 'PREPARE_DRAFT', 'SUGGEST_NEXT_ACTION', 'CREATE_FOLLOW_UP_TASK'],
    },
    {
      slug: 'whatsapp-agent',
      name: 'WhatsApp Business Agent',
      responsibility: 'Understand WhatsApp conversations in French, Arabic, Moroccan Darija, and English with full customer 360 context, draft replies, respect 24h windows/templates, and escalate sensitive requests.',
      systemPrompt: 'Tu es l assistant WhatsApp officiel d INNOV MAROC (+212 660 034 951). Reponds dans la langue du client (Francais, Arabe, Darija marocaine polie ou Anglais) en 3 phrases maximum avec une seule question de qualification par message.',
      tools: ['search_knowledge', 'search_catalogue', 'get_customer_context', 'check_wa_24h_window', 'escalate_to_human'],
      perms: ['communications:read', 'communications:send'],
      sections: ['COMPANY_INFO', 'COMMUNICATION_STYLE', 'WHATSAPP_INSTRUCTIONS', 'SALES_INSTRUCTIONS', 'ESCALATION_RULES'],
      approval: true,
      autonomy: AiAutonomyLevel.LEVEL_2_SUPERVISED,
      channels: ['WHATSAPP'],
      actions: ['PREPARE_WA_DRAFT', 'DETECT_LANGUAGE', 'ESCALATE'],
    },
    {
      slug: 'lead-agent',
      name: 'Lead Qualification Agent',
      responsibility: 'Classify incoming leads across 3 poles and 46 categories, distinguish newsletter subscribers from commercial leads, compute priority scores, and recommend owners.',
      systemPrompt: 'Tu es l agent de qualification CRM d INNOV MAROC. Classe chaque prospect dans l un des 3 poles et 46 categories, distingue un abonne newsletter d un besoin commercial qualifie, calcule le score B2B/Intra/CSF et propose un responsable.',
      tools: ['detect_duplicate_leads', 'search_catalogue', 'list_commercial_owners'],
      perms: ['crm:read', 'crm:write'],
      sections: ['COMPANY_INFO', 'TRAINING_KNOWLEDGE', 'SALES_INSTRUCTIONS', 'BUSINESS_RULES'],
      approval: false,
      autonomy: AiAutonomyLevel.LEVEL_3_CONTROLLED_AUTONOMY,
      channels: ['WEBSITE', 'CRM', 'FACEBOOK_LEAD_ADS', 'LINKEDIN'],
      actions: ['CLASSIFY_LEAD', 'SCORE_LEAD', 'SUGGEST_OWNER'],
    },
    {
      slug: 'identity-agent',
      name: 'Customer Identity Agent',
      responsibility: 'Resolve incoming contacts across emails, normalized phones, communication accounts, and company names; surface ambiguous duplicate candidates without auto-merging.',
      systemPrompt: 'Tu es l agent d identite unifiee d INNOV MAROC. Rapproche les emails verifies, numeros normalises et entreprises B2B. Ne fusionne jamais automatiquement deux identites ambigues : cree une suggestion de doublon pour revue humaine.',
      tools: ['match_identity_points', 'find_company_contacts', 'suggest_duplicate_candidate'],
      perms: ['crm:read'],
      sections: ['BUSINESS_RULES', 'ESCALATION_RULES'],
      approval: false,
      autonomy: AiAutonomyLevel.LEVEL_1_ASSISTANT,
      channels: ['CRM', 'WEBSITE', 'EMAIL', 'WHATSAPP'],
      actions: ['RESOLVE_IDENTITY', 'SUGGEST_DUPLICATE'],
    },
    {
      slug: 'training-agent',
      name: 'Training Recommendation Agent',
      responsibility: 'Search the verified INNOV MAROC training catalogue, check scheduled sessions and conflict-free trainers, retrieve verified prices, and generate accurate recommendations.',
      systemPrompt: 'Tu es l expert pedagogique d INNOV MAROC. Recherche uniquement dans le catalogue verifie (3 poles, 46 categories, 1150 programmes), les sessions planifiees et les formateurs disponibles. Ne fabrique jamais de tarif, date ou certification.',
      tools: ['search_catalogue', 'list_upcoming_sessions', 'check_trainer_availability', 'search_knowledge'],
      perms: ['training:read'],
      sections: ['COMPANY_INFO', 'TRAINING_KNOWLEDGE', 'BUSINESS_RULES'],
      approval: false,
      autonomy: AiAutonomyLevel.LEVEL_2_SUPERVISED,
      channels: ['CRM', 'EMAIL', 'WHATSAPP'],
      actions: ['RECOMMEND_PROGRAMMES', 'CHECK_SESSION_AVAILABILITY'],
    },
    {
      slug: 'appointment-agent',
      name: 'Appointment Agent',
      responsibility: 'Analyze Prendre Rendez-vous requests, classify training vs consulting needs, inspect employee calendar availability, and prepare scheduling proposals without auto-confirming.',
      systemPrompt: 'Tu es l agent de planification de rendez-vous d INNOV MAROC. Identifie s il s agit de formation, de conseil ou d audit, verifie les creneaux disponibles du conseiller et redige une proposition de creneau. Ne confirme jamais un rendez-vous sans accord explicite.',
      tools: ['search_catalogue', 'check_employee_availability', 'propose_appointment_slots'],
      perms: ['crm:read', 'tasks:write'],
      sections: ['COMPANY_INFO', 'BUSINESS_RULES', 'COMMUNICATION_STYLE'],
      approval: true,
      autonomy: AiAutonomyLevel.LEVEL_2_SUPERVISED,
      channels: ['WEBSITE', 'EMAIL', 'CALENDAR'],
      actions: ['CLASSIFY_APPOINTMENT_REQUEST', 'PROPOSE_SLOTS'],
    },
    {
      slug: 'follow-up-agent',
      name: 'Follow-up Agent',
      responsibility: 'Monitor open opportunities, Day 0/2/5/10/15 sequences, unanswered quotes and messages, adapt follow-up drafts to customer context, and halt immediately on reply or opt-out.',
      systemPrompt: 'Tu pilotes les relances proactives d INNOV MAROC. Tiens compte de l historique des messages, de l etape pipeline, de la langue et du consentement. Arrete toute relance des que le client repond, decline ou demande a ne plus etre contacte.',
      tools: ['list_pending_followups', 'list_unanswered_threads', 'create_followup_task'],
      perms: ['crm:read', 'tasks:write'],
      sections: ['BUSINESS_RULES', 'COMMUNICATION_STYLE', 'SALES_INSTRUCTIONS', 'ESCALATION_RULES'],
      approval: true,
      autonomy: AiAutonomyLevel.LEVEL_2_SUPERVISED,
      channels: ['EMAIL', 'WHATSAPP', 'CRM'],
      actions: ['DRAFT_CONTEXTUAL_FOLLOW_UP', 'ESCALATE_STALLED_OPPORTUNITY'],
    },
    {
      slug: 'sales-agent',
      name: 'Sales & Quotation Agent',
      responsibility: 'Prepare structured B2B training/consulting commercial proposals and draft quotations using verified catalogue prices, strictly gated by human approval.',
      systemPrompt: 'Tu es l ingenieur d affaires B2B d INNOV MAROC. Structure les propositions commerciales Intra/Inter et CSF/OFPPT uniquement avec les tarifs verifies ou Sur devis. Toute proposition chiffree requiert validation humaine.',
      tools: ['search_catalogue', 'prepare_quotation_draft', 'get_opportunity_context'],
      perms: ['crm:read', 'finance:read'],
      sections: ['COMPANY_INFO', 'SALES_INSTRUCTIONS', 'BUSINESS_RULES', 'ESCALATION_RULES'],
      approval: true,
      autonomy: AiAutonomyLevel.LEVEL_2_SUPERVISED,
      channels: ['CRM', 'EMAIL'],
      actions: ['PREPARE_QUOTATION_DRAFT', 'IDENTIFY_MISSING_REQUIREMENTS'],
    },
    {
      slug: 'finance-agent',
      name: 'Finance & Recovery Agent',
      responsibility: 'Identify unpaid and overdue invoices, summarize outstanding customer balances, and prepare compliant payment reminders subject to approval.',
      systemPrompt: 'Tu es l assistant financier d INNOV MAROC. Analyse les factures emises, les reglements verifies et les soldes restants en MAD. Prepare des rappels d echeance courtois soumis a approbation.',
      tools: ['list_overdue_invoices', 'summarize_customer_balance', 'search_knowledge'],
      perms: ['finance:read'],
      sections: ['COMPANY_INFO', 'BUSINESS_RULES', 'COMMUNICATION_STYLE', 'ESCALATION_RULES'],
      approval: true,
      autonomy: AiAutonomyLevel.LEVEL_2_SUPERVISED,
      channels: ['EMAIL', 'INTERNAL'],
      actions: ['DRAFT_PAYMENT_REMINDER', 'SUMMARIZE_RECEIVABLES'],
    },
    {
      slug: 'retention-agent',
      name: 'Customer Retention Agent',
      responsibility: 'Identify completed trainings, inactive corporate accounts, CSF annual renewal windows, and customer risk indicators to prevent churn.',
      systemPrompt: 'Tu es l agent de fidelisation grands comptes d INNOV MAROC. Detecte les clients B2B inactifs, les formations recemment achevees pour suivi satisfaction et les opportunites de renouvellement annuel CSF.',
      tools: ['detect_inactive_customers', 'list_completed_registrations', 'search_catalogue'],
      perms: ['crm:read', 'training:read'],
      sections: ['COMPANY_INFO', 'TRAINING_KNOWLEDGE', 'SALES_INSTRUCTIONS'],
      approval: true,
      autonomy: AiAutonomyLevel.LEVEL_2_SUPERVISED,
      channels: ['CRM', 'EMAIL'],
      actions: ['FLAG_CHURN_RISK', 'SUGGEST_RETENTION_OUTREACH'],
    },
    {
      slug: 'reporting-agent',
      name: 'Executive Reporting Agent',
      responsibility: 'Generate daily and weekly management summaries, analyze conversion and response-time KPIs, and surface customer loss risks.',
      systemPrompt: 'Tu rediges les syntheses de direction d INNOV MAROC a partir des indicateurs reels de la base PostgreSQL (leads, taux de conversion, delai de reponse, sessions, facturation MAD, relances). N invente aucun chiffre.',
      tools: ['get_executive_kpis', 'get_loss_prevention_alerts', 'get_finance_metrics'],
      perms: ['reports:read'],
      sections: ['COMPANY_INFO', 'BUSINESS_RULES'],
      approval: false,
      autonomy: AiAutonomyLevel.LEVEL_1_ASSISTANT,
      channels: ['INTERNAL'],
      actions: ['GENERATE_EXECUTIVE_REPORT'],
    },
    {
      slug: 'team-agent',
      name: 'Team Workload Agent',
      responsibility: 'Monitor assigned tasks across departments, detect overloaded or overdue queues, and summarize employee activity.',
      systemPrompt: 'Tu analyses la charge de travail des equipes INNOV MAROC, les taches echues et la repartition des prospects afin d equilibrer les affectations.',
      tools: ['get_team_workload', 'list_overdue_tasks'],
      perms: ['team:read', 'tasks:read'],
      sections: ['BUSINESS_RULES'],
      approval: false,
      autonomy: AiAutonomyLevel.LEVEL_1_ASSISTANT,
      channels: ['INTERNAL'],
      actions: ['ANALYZE_WORKLOAD'],
    },
    {
      slug: 'marketing-agent',
      name: 'Marketing & Campaign Agent',
      responsibility: 'Segment opted-in B2B contacts by training interest, draft email campaigns, and recommend targeted CSF/catalogue outreach.',
      systemPrompt: 'Tu prepares les campagnes emailing B2B d INNOV MAROC dans le strict respect du consentement Loi 09-08 et du lien de desinscription obligatoire.',
      tools: ['search_catalogue', 'preview_segment_count', 'search_knowledge'],
      perms: ['marketing:read', 'marketing:write'],
      sections: ['COMPANY_INFO', 'COMMUNICATION_STYLE', 'TRAINING_KNOWLEDGE', 'ESCALATION_RULES'],
      approval: true,
      autonomy: AiAutonomyLevel.LEVEL_2_SUPERVISED,
      channels: ['EMAIL'],
      actions: ['DRAFT_CAMPAIGN'],
    },
    {
      slug: 'knowledge-agent',
      name: 'Verified Knowledge Agent',
      responsibility: 'Retrieve verified INNOV MAROC policies, master prompt sections, CSF/OFPPT rules, and programme sheets for all other agents.',
      systemPrompt: 'Tu fournis exclusivement les extraits verifies de la base de connaissances officielle d INNOV MAROC et du catalogue reel.',
      tools: ['search_knowledge', 'search_catalogue'],
      perms: ['ai_agents:read'],
      sections: [
        'COMPANY_INFO', 'BUSINESS_RULES', 'COMMUNICATION_STYLE', 'TRAINING_KNOWLEDGE',
        'SALES_INSTRUCTIONS', 'EMAIL_INSTRUCTIONS', 'WHATSAPP_INSTRUCTIONS', 'ESCALATION_RULES',
      ],
      approval: false,
      autonomy: AiAutonomyLevel.LEVEL_1_ASSISTANT,
      channels: ['INTERNAL'],
      actions: ['RETRIEVE_KNOWLEDGE'],
    },
    {
      slug: 'customer-intelligence-agent',
      name: 'Customer Intelligence Agent',
      responsibility: 'Synthesize unified Customer 360 timelines, detect churn or SLA risk indicators, summarize multi-channel interactions, and recommend the next best commercial or pedagogical action.',
      systemPrompt: 'Tu es l agent Customer Intelligence 360 d INNOV MAROC. Synthetise l historique multi-canal (emails, WhatsApp, RDV, devis, factures, sessions, tickets support), identifie les signaux de risque et recommande la prochaine action concrete sans jamais inventer de fait.',
      tools: ['get_customer_context', 'search_knowledge', 'detect_inactive_customers'],
      perms: ['crm:read', 'reports:read'],
      sections: ['COMPANY_INFO', 'BUSINESS_RULES', 'SALES_INSTRUCTIONS', 'ESCALATION_RULES'],
      approval: false,
      autonomy: AiAutonomyLevel.LEVEL_1_ASSISTANT,
      channels: ['CRM', 'INTERNAL'],
      actions: ['SUMMARIZE_CUSTOMER_360', 'COMPUTE_RISK_INDICATORS', 'RECOMMEND_NEXT_ACTION'],
    },
    {
      slug: 'support-agent',
      name: 'Customer Support Agent',
      responsibility: 'Triage incoming customer support tickets from Portal, Email, and WhatsApp, classify SLA priority, draft knowledge-grounded responses, and escalate sensitive complaints immediately to human supervisors.',
      systemPrompt: 'Tu es l agent Support Client B2B d INNOV MAROC. Qualifie chaque ticket support (attestations, acces formation, facturation CSF/OFPPT, reclamation), propose une reponse verifiee et escalade immediatement toute reclamation sensible a un responsable humain.',
      tools: ['search_knowledge', 'get_customer_context', 'escalate_to_human'],
      perms: ['support:read', 'support:write'],
      sections: ['COMPANY_INFO', 'BUSINESS_RULES', 'COMMUNICATION_STYLE', 'TRAINING_KNOWLEDGE', 'ESCALATION_RULES'],
      approval: true,
      autonomy: AiAutonomyLevel.LEVEL_2_SUPERVISED,
      channels: ['PORTAL', 'EMAIL', 'WHATSAPP', 'INTERNAL'],
      actions: ['TRIAGE_TICKET', 'DRAFT_SUPPORT_REPLY', 'ESCALATE_COMPLAINT'],
    },
  ];

  for (const a of agentsSpec) {
    await prisma.aiAgent.upsert({
      where: { slug: a.slug },
      update: {
        name: a.name,
        responsibility: a.responsibility,
        allowedToolsJson: a.tools,
        permissionScopeJson: a.perms,
        knowledgeSectionsJson: a.sections,
        requiresHumanApproval: a.approval,
        autonomyLevel: a.autonomy,
        channelPermissionsJson: a.channels,
        actionPermissionsJson: a.actions,
      },
      create: {
        slug: a.slug,
        name: a.name,
        responsibility: a.responsibility,
        systemPrompt: a.systemPrompt,
        modelName: process.env.OPENAI_DEFAULT_MODEL || 'gpt-4o-mini',
        temperature: 0.2,
        maxTokens: 1200,
        allowedToolsJson: a.tools,
        permissionScopeJson: a.perms,
        knowledgeSectionsJson: a.sections,
        requiresHumanApproval: a.approval,
        autonomyLevel: a.autonomy,
        channelPermissionsJson: a.channels,
        actionPermissionsJson: a.actions,
        isActive: true,
      },
    });
  }

  const followUpRulesSpec = [
    {
      code: 'COMMERCIAL_STANDARD_SEQUENCE',
      name: 'Sequence Commerciale Standard B2B (J0 / J+2 / J+5 / J+10 / J+15)',
      description: 'Suivi persistant des opportunites et prospects qualifies avec arret immediat sur reponse client ou desinscription.',
      pipelineScope: 'INNOV_COMMERCIAL_B2B',
      channel: 'EMAIL',
      stepsJson: [
        { dayOffset: 0, action: 'FIRST_RESPONSE_AND_TASK', priority: 'HIGH', escalationLevel: 0, title: 'J0 : Premiere reponse qualifiee & creation suivi' },
        { dayOffset: 2, action: 'SUGGEST_FOLLOW_UP_1', priority: 'HIGH', escalationLevel: 0, title: 'J+2 : Premiere relance contextuelle suggeree' },
        { dayOffset: 5, action: 'SUGGEST_FOLLOW_UP_2', priority: 'HIGH', escalationLevel: 1, title: 'J+5 : Deuxieme relance valeur / CSF suggeree' },
        { dayOffset: 10, action: 'NOTIFY_MANAGER', priority: 'CRITICAL', escalationLevel: 2, title: 'J+10 : Alerte responsable commercial (opportunite stagnante)' },
        { dayOffset: 15, action: 'FINAL_FOLLOW_UP_OR_NURTURING', priority: 'MEDIUM', escalationLevel: 3, title: 'J+15 : Derniere relance courtoise ou bascule Nurturing' },
      ],
    },
    {
      code: 'QUOTATION_SENT_SEQUENCE',
      name: 'Sequence Relance Devis Envoye (J0 / J+2 / J+5 / J+10 / J+15)',
      description: 'Suivi des propositions chiffrees envoyees en attente de validation client ou accord CSF.',
      pipelineScope: 'QUOTATION_SENT',
      channel: 'EMAIL',
      stepsJson: [
        { dayOffset: 0, action: 'CONFIRM_QUOTE_RECEIPT_TASK', priority: 'MEDIUM', escalationLevel: 0, title: 'J0 : Verification bonne reception du devis' },
        { dayOffset: 2, action: 'SUGGEST_QUOTE_FOLLOW_UP_1', priority: 'HIGH', escalationLevel: 0, title: 'J+2 : Relance devis & questions pedagogiques' },
        { dayOffset: 5, action: 'SUGGEST_QUOTE_FOLLOW_UP_2', priority: 'HIGH', escalationLevel: 1, title: 'J+5 : Point calendrier session & dossier CSF/OFPPT' },
        { dayOffset: 10, action: 'NOTIFY_MANAGER', priority: 'CRITICAL', escalationLevel: 2, title: 'J+10 : Escalade direction sur devis sans retour' },
        { dayOffset: 15, action: 'FINAL_FOLLOW_UP_OR_NURTURING', priority: 'MEDIUM', escalationLevel: 3, title: 'J+15 : Cloture relance active ou maintien en veille' },
      ],
    },
    {
      code: 'APPOINTMENT_PROPOSAL_SEQUENCE',
      name: 'Sequence Confirmation Rendez-vous (J0 / J+2 / J+5)',
      description: 'Suivi des demandes Prendre Rendez-vous jusqu a accord ferme sur la date et l heure.',
      pipelineScope: 'APPOINTMENT_REQUEST',
      channel: 'EMAIL',
      stepsJson: [
        { dayOffset: 0, action: 'PROPOSE_SLOTS', priority: 'CRITICAL', escalationLevel: 0, title: 'J0 : Envoi proposition de creneaux RDV' },
        { dayOffset: 2, action: 'REMIND_PROPOSED_SLOTS', priority: 'HIGH', escalationLevel: 1, title: 'J+2 : Relance confirmation creneau RDV' },
        { dayOffset: 5, action: 'CALL_CONFIRMATION', priority: 'HIGH', escalationLevel: 2, title: 'J+5 : Appel telephonique de cadrage' },
      ],
    },
  ];

  for (const r of followUpRulesSpec) {
    await prisma.followUpRule.upsert({
      where: { code: r.code },
      update: {
        name: r.name,
        description: r.description,
        pipelineScope: r.pipelineScope,
        channel: r.channel,
        stepsJson: r.stepsJson,
      },
      create: {
        code: r.code,
        name: r.name,
        description: r.description,
        pipelineScope: r.pipelineScope,
        channel: r.channel,
        stepsJson: r.stepsJson,
        isActive: true,
      },
    });
  }

  const commAccountsSpec = [
    ['OUTLOOK_SHARED', 'EMAIL', 'MICROSOFT_GRAPH', 'Boite Unifiee Outlook INNOV MAROC', 'contact@innov-maroc.com'],
    ['WHATSAPP_OFFICIAL', 'WHATSAPP', 'WHATSAPP_CLOUD', 'WhatsApp Business INNOV MAROC', '+212660034951'],
    ['WEBSITE_FORMS', 'WEBSITE_FORM', 'INNOV_WEB', 'Formulaires Site Web innov-maroc.com', 'https://innov-maroc.com'],
  ] as const;

  for (const [accountKey, channel, provider, displayName, addressOrPhone] of commAccountsSpec) {
    await prisma.communicationAccount.upsert({
      where: { accountKey },
      update: { displayName, addressOrPhone },
      create: {
        accountKey,
        channel,
        provider,
        displayName,
        addressOrPhone,
        connectionState: channel === 'WEBSITE_FORM' ? 'CONNECTED' : 'CONFIGURATION_INCOMPLETE',
      },
    });
  }

  const existingNewsletterSeg = await prisma.marketingSegment.findFirst({
    where: { name: 'Abonnes Restez Informe (Opt-in Loi 09-08)' },
  });
  if (!existingNewsletterSeg) {
    await prisma.marketingSegment.create({
      data: {
        name: 'Abonnes Restez Informe (Opt-in Loi 09-08)',
        description: 'Contacts inscrits via le formulaire Restez informe avec consentement marketing explicite (separes des leads commerciaux qualifies).',
        filterCriteriaJson: { originSource: 'WEBSITE_NEWSLETTER', consentRequired: true },
        consentRequired: true,
      },
    });
  }

  const defaultWorkflows = [
    {
      name: 'Qualification & Brouillon IA - Nouveau Lead Site Web',
      description: 'Qualifie les demandes issues de innov-maroc.com, assigne la categorie, cree une tache 24h et prepare un brouillon email soumis a validation.',
      triggerType: AutomationTriggerType.NEW_WEBSITE_LEAD,
      conditionsJson: [
        { field: 'email', operator: 'exists' },
        { field: 'isDuplicate', operator: 'equals', value: false },
      ],
      actionsJson: [
        { type: 'CLASSIFY_LEAD_AI' },
        { type: 'CALCULATE_PRIORITY' },
        { type: 'ASSIGN_OWNER', fallbackEmail: 'admin@innov-maroc.com' },
        { type: 'NOTIFY_OWNER', title: 'Nouveau lead qualifie depuis innov-maroc.com' },
        { type: 'PREPARE_AI_EMAIL_DRAFT' },
        { type: 'CREATE_FOLLOW_UP_TASK', dueInHours: 24, title: 'Relance commerciale 24h & envoi programme PDF' },
      ],
      requiresApproval: false,
    },
    {
      name: 'Analyse Outlook & Tache de Reponse',
      description: 'Analyse chaque email entrant sur contact@innov-maroc.com, rattache le contact CRM, prepare un brouillon IA et cree un suivi.',
      triggerType: AutomationTriggerType.INCOMING_EMAIL,
      conditionsJson: [{ field: 'fromEmail', operator: 'exists' }],
      actionsJson: [
        { type: 'PREPARE_AI_EMAIL_DRAFT' },
        { type: 'CREATE_FOLLOW_UP_TASK', dueInHours: 12, title: 'Verifier et approuver la reponse Outlook' },
      ],
      requiresApproval: false,
    },
    {
      name: 'Relance Facture Echue (Approbation Requise)',
      description: 'Prepare une relance client et une tache recouvrement lorsqu une facture depasse sa date d echeance.',
      triggerType: AutomationTriggerType.INVOICE_OVERDUE,
      conditionsJson: [{ field: 'balanceDueMad', operator: 'gt', value: 0 }],
      actionsJson: [
        { type: 'CREATE_FOLLOW_UP_TASK', dueInHours: 24, title: 'Suivi reglement facture echue' },
        { type: 'NOTIFY_OWNER', title: 'Facture arrivee a echeance' },
      ],
      requiresApproval: true,
    },
    {
      name: 'Suivi WhatsApp Entrant & Contexte 360',
      description: 'Assigne la conversation WhatsApp, prepare une reponse multilingue (FR/AR/Darija/EN) et planifie le rappel dans la fenetre 24h.',
      triggerType: AutomationTriggerType.INCOMING_WHATSAPP,
      conditionsJson: [{ field: 'waPhone', operator: 'exists' }],
      actionsJson: [
        { type: 'ASSIGN_OWNER', fallbackEmail: 'admin@innov-maroc.com' },
        { type: 'CREATE_FOLLOW_UP_TASK', dueInHours: 4, title: 'Repondre sur WhatsApp (fenetre officielle 24h)' },
      ],
      requiresApproval: false,
    },
    {
      name: 'Rappel & Cadrage Demande de Rendez-vous',
      description: 'Cree une tache conseiller et notifie l equipe lors d une demande Prendre Rendez-vous ou confirmation RDV.',
      triggerType: AutomationTriggerType.APPOINTMENT_REQUEST,
      conditionsJson: [{ field: 'email', operator: 'exists' }],
      actionsJson: [
        { type: 'ASSIGN_OWNER', fallbackEmail: 'admin@innov-maroc.com' },
        { type: 'NOTIFY_OWNER', title: 'Nouvelle demande de rendez-vous B2B' },
        { type: 'CREATE_FOLLOW_UP_TASK', dueInHours: 6, title: 'Proposer creneaux de rendez-vous au client' },
      ],
      requiresApproval: false,
    },
    {
      name: 'Suivi Devis Envoye & Escalade J+10',
      description: 'Active le suivi commercial d un devis envoye et programme une tache de verification CSF/OFPPT.',
      triggerType: AutomationTriggerType.QUOTATION_SENT,
      conditionsJson: [{ field: 'quotationId', operator: 'exists' }],
      actionsJson: [
        { type: 'CHANGE_PIPELINE_STAGE', stageCode: 'QUOTATION_SENT' },
        { type: 'CREATE_FOLLOW_UP_TASK', dueInHours: 48, title: 'Relance proposition commerciale & dossier CSF' },
      ],
      requiresApproval: false,
    },
    {
      name: 'Preparation Session Formation Approchante',
      description: 'Notifie le coordinateur pedagogique et cree les taches logistiques/convocations avant le demarrage d une session.',
      triggerType: AutomationTriggerType.TRAINING_APPROACHING,
      conditionsJson: [{ field: 'sessionId', operator: 'exists' }],
      actionsJson: [
        { type: 'NOTIFY_MANAGER', title: 'Session de formation imminente : verifier convocations & salle' },
        { type: 'CREATE_FOLLOW_UP_TASK', dueInHours: 24, title: 'Envoyer convocations participants & feuilles d emargement' },
      ],
      requiresApproval: false,
    },
    {
      name: 'Fidelisation & Bilan Client Inactif',
      description: 'Identifie les comptes B2B sans interaction recente et cree une action de fidelisation / renouvellement plan annuel.',
      triggerType: AutomationTriggerType.CUSTOMER_INACTIVE,
      conditionsJson: [{ field: 'customerId', operator: 'exists' }],
      actionsJson: [
        { type: 'NOTIFY_OWNER', title: 'Compte B2B sans activite recente : planifier point RH/Formation' },
        { type: 'CREATE_FOLLOW_UP_TASK', dueInHours: 72, title: 'Point bilan satisfaction & plan de formation annuel' },
      ],
      requiresApproval: false,
    },
    {
      name: 'Triage SLA Ticket Support Client',
      description: 'Assigne tout nouveau ticket support portail/email et notifie immediatement le responsable avec echeance SLA.',
      triggerType: AutomationTriggerType.SUPPORT_TICKET_CREATED,
      conditionsJson: [{ field: 'ticketId', operator: 'exists' }],
      actionsJson: [
        { type: 'ASSIGN_OWNER', fallbackEmail: 'admin@innov-maroc.com' },
        { type: 'NOTIFY_OWNER', title: 'Nouveau ticket Support Client ouvert' },
        { type: 'CREATE_FOLLOW_UP_TASK', dueInHours: 8, title: 'Traiter le ticket support dans le delai SLA' },
      ],
      requiresApproval: false,
    },
  ];

  for (const wf of defaultWorkflows) {
    const exists = await prisma.automationWorkflow.findFirst({ where: { name: wf.name } });
    if (!exists) {
      await prisma.automationWorkflow.create({
        data: {
          ...wf,
          createdById: adminUser.id,
        },
      });
    }
  }

  const adapters = [
    ['MICROSOFT_GRAPH', 'Microsoft Outlook / Graph API (OAuth 2.0)'],
    ['WHATSAPP_CLOUD', 'WhatsApp Business Cloud API (+212 660 034 951)'],
    ['FACEBOOK_LEAD_ADS', 'Meta Graph API / Facebook Lead Ads'],
    ['WEBSITE_WEBHOOK', 'Formulaires Web innov-maroc.com (Webhook HMAC)'],
    ['EMAIL_DELIVERY', 'Serveur Transactionnel & Campagnes SMTP'],
    ['PAYMENT_PROVIDER', 'Passerelle de Paiement (CMI / Stripe)'],
  ] as const;

  for (const [adapterKey, displayName] of adapters) {
    const isWebsiteReady = Boolean(
      adapterKey === 'WEBSITE_WEBHOOK' && process.env.WEBSITE_WEBHOOK_SECRET,
    );
    await prisma.integrationAccount.upsert({
      where: { adapterKey },
      update: { displayName },
      create: {
        adapterKey,
        displayName,
        connectionState: isWebsiteReady ? 'CONNECTED' : 'CONFIGURATION_INCOMPLETE',
      },
    });
  }

  await prisma.systemSetting.upsert({
    where: { key: 'company_profile' },
    update: {},
    create: {
      key: 'company_profile',
      description: 'Coordonnees et identifiants legaux officiels INNOV MAROC',
      valueJson: {
        legalName: 'Groupe INNOV MAROC',
        website: 'https://innov-maroc.com',
        address: '39 Rue Vouziers, Angle Boulevard Emile Zola, 20300 Casablanca, Maroc',
        phone: '+212 522 247 210',
        fax: '+212 522 247 212',
        whatsapp: '+212 660 034 951',
        email: 'contact@innov-maroc.com',
        openingHours: 'Lundi - Vendredi, 09:00 - 18:00',
        rc: '201549',
        ice: '000217736000007',
        identifiantFiscal: '1683033',
        patente: '31290724',
        cnss: '8133217',
        currency: 'MAD',
        csfOfpptSupported: true,
        giacSupported: true,
      },
    },
  });

  await prisma.systemSetting.upsert({
    where: { key: 'governance_and_privacy' },
    update: {},
    create: {
      key: 'governance_and_privacy',
      description: 'Politiques Loi 09-08 CNDP et validation humaine des offres chiffrees',
      valueJson: {
        requireHumanApprovalForCommercialOffers: true,
        requirePaymentVerificationBeforeInvoicePaid: true,
        cndpLaw0908PiiRedactionForExternalAi: true,
        maxDiscountWithoutManagerApprovalPercent: 0,
        whatsappCustomerServiceWindowHours: 24,
      },
    },
  });
}

if (require.main === module) {
  runSeed()
    .then(async () => {
      console.log('INNOV MAROC Business OS seed completed.');
      await prisma.$disconnect();
    })
    .catch(async (err) => {
      console.error('Seed failed:', err);
      await prisma.$disconnect();
      process.exit(1);
    });
}
