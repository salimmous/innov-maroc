export interface WebsiteInterestOption {
  code: string;
  label: string;
  interestType: 'TRAINING_CATEGORY' | 'CONSULTING';
}

// Verbatim checkbox options from https://innov-maroc.com/ (#form-newsletter)
export const INNOV_MAROC_WEBSITE_OPTIONS: WebsiteInterestOption[] = [
  { code: 'formation_1360', label: 'IA en Entreprise & Innovation', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_1', label: 'Achats', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_11', label: 'Logistique, transport, Supply Chain', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_29', label: 'Assistanat et Accueil', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_46', label: 'Bureautique Outils Collaboratif et GED', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_67', label: 'PAO, CAO, et DAO', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_87', label: 'Communication', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_96', label: 'Formation Professionnelle', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_102', label: 'Developpement Personnel', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_135', label: 'Droit du travail et des affaires', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_150', label: 'Finance et Assurance', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_189', label: 'Management Risk & Leadership', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_217', label: 'Marketing', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_233', label: 'Commercial', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_255', label: 'QHSE, Lean et Audit', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_286', label: 'Ressources Humaines', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_304', label: 'Secteur public', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_313', label: 'Big Data, IA', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_464', label: 'Reseaux et Telecoms', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_328', label: 'Base de Donnees', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_509', label: 'Robotique et Internet des Objets', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_349', label: 'Business Intelligence et SAP', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_517', label: 'Securite Informatique', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_363', label: 'Developpement informatique et DevOps', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_565', label: "Systeme d'Information", interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_390', label: 'Gestion de projet, Agile et MOA', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_587', label: 'Technologies Web, Digital, CRM', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_616', label: 'Tests Logiciels et Applications', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_445', label: 'Messagerie/Collaboratif', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_632', label: 'Virtualisation / Stockage / Cloud', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_670', label: 'Windows / Linux / Unix / Mac', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_412', label: 'IBM et Websphere', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_1300', label: 'CACES, Manutention et Levage', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_706', label: 'Air, Gaz et Vapeur', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_710', label: 'Automatisme et Robotique', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_729', label: 'Chimie, Sante/Medical', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_744', label: 'Electricite, Electrotechnique', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_752', label: 'Energie, Analyse industrielle et Dechets', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_766', label: 'Froid et Climatisation', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_774', label: 'Hydraulique, Maintenance', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_784', label: 'Informatique Industrielle', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_789', label: 'Instrumentation et Regulation', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_799', label: 'Mecanique et Pneumatique', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_810', label: 'Usinage et Soudage', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_824', label: 'Methodes et Mesure', interestType: 'TRAINING_CATEGORY' },
  { code: 'formation_833', label: 'Production, Risques, Securite', interestType: 'TRAINING_CATEGORY' },
  { code: 'conseil_970', label: 'Conduite du Changement', interestType: 'CONSULTING' },
  { code: 'conseil_960', label: 'Conseil en Achats', interestType: 'CONSULTING' },
  { code: 'conseil_971', label: 'Conseil en Developpement Commercial', interestType: 'CONSULTING' },
  { code: 'conseil_981', label: 'Conseil en Finance', interestType: 'CONSULTING' },
  { code: 'conseil_988', label: 'Conseil en Gestion des risques et des crises', interestType: 'CONSULTING' },
  { code: 'conseil_1031', label: 'Conseil en Ressources Humaines', interestType: 'CONSULTING' },
  { code: 'conseil_1041', label: 'Conseil en Social Media & SEO', interestType: 'CONSULTING' },
  { code: 'conseil_1045', label: 'Conseil en Supply Chain', interestType: 'CONSULTING' },
  { code: 'conseil_995', label: 'Conseil Juridique', interestType: 'CONSULTING' },
  { code: 'conseil_999', label: 'Conseil Marketing', interestType: 'CONSULTING' },
  { code: 'conseil_1006', label: 'Conseil Organisation et Strategie', interestType: 'CONSULTING' },
  { code: 'conseil_1010', label: 'Conseil Qualite, Hygiene, Securite et Environnement', interestType: 'CONSULTING' },
  { code: 'conseil_1054', label: "Audit d'application informatique", interestType: 'CONSULTING' },
  { code: 'conseil_1056', label: 'Audit de Parc Informatique', interestType: 'CONSULTING' },
  { code: 'conseil_1055', label: 'Audit Infrastructure Systemes et Reseaux', interestType: 'CONSULTING' },
  { code: 'conseil_1057', label: 'Audit Securite Informatique', interestType: 'CONSULTING' },
  { code: 'conseil_1063', label: 'Conseil Digital', interestType: 'CONSULTING' },
  { code: 'conseil_1053', label: 'Conseil en AMOA SI', interestType: 'CONSULTING' },
  { code: 'conseil_1058', label: 'Conseil en Big Data', interestType: 'CONSULTING' },
  { code: 'conseil_1059', label: 'Conseil en Business Intelligence', interestType: 'CONSULTING' },
  { code: 'conseil_1060', label: 'Conseil en DevOps et DevSecOps', interestType: 'CONSULTING' },
  { code: 'conseil_1070', label: 'Conseil en Intelligence Artificielle', interestType: 'CONSULTING' },
  { code: 'conseil_1071', label: "Conseil en Systeme d'Information", interestType: 'CONSULTING' },
  { code: 'conseil_1077', label: 'Conseil en Virtualisation et Cloud Computing', interestType: 'CONSULTING' },
  { code: 'conseil_1080', label: 'Assistance en Automatisme et Robotique', interestType: 'CONSULTING' },
  { code: 'conseil_1083', label: 'Conseil en Energie', interestType: 'CONSULTING' },
  { code: 'conseil_1092', label: 'Conseil en Froid commercial et en Froid industriel', interestType: 'CONSULTING' },
  { code: 'conseil_1095', label: 'Conseil en Gestion de Production', interestType: 'CONSULTING' },
  { code: 'conseil_1102', label: 'Conseil en Hydraulique Industrielle', interestType: 'CONSULTING' },
  { code: 'conseil_1106', label: 'Conseil en Industrialisation', interestType: 'CONSULTING' },
  { code: 'conseil_1107', label: 'Conseil en Ingenierie de Soudage', interestType: 'CONSULTING' },
  { code: 'conseil_1108', label: 'Conseil en Lean', interestType: 'CONSULTING' },
  { code: 'conseil_1111', label: 'Conseil en Maintenance Industrielle', interestType: 'CONSULTING' },
  { code: 'conseil_1119', label: 'Conseil en Metrologie et Instrumentation', interestType: 'CONSULTING' },
  { code: 'conseil_1130', label: 'Conseil en Organisation Industrielle', interestType: 'CONSULTING' },
  { code: 'conseil_1138', label: 'Conseil en Secteurs Pharmaceutique', interestType: 'CONSULTING' },
];

export const WEBSITE_OPTION_BY_CODE = new Map<string, WebsiteInterestOption>(
  INNOV_MAROC_WEBSITE_OPTIONS.map((o) => [o.code.toLowerCase(), o]),
);

export function normalizeComparableText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
