/**
 * LA FICHE DE RECHERCHE : vocabulaires, libellés, et la seule règle de calcul.
 *
 * Module NEUTRE — ni serveur, ni client. Un test doit pouvoir le lire sans base
 * ni réseau, et c'est ce test qui le confronte mot pour mot au SQL.
 *
 * CE QUE CE MODULE SERT À FAIRE, ET RIEN D'AUTRE : mettre le bon bien en face
 * du bon acheteur. Chaque champ décrit ici existe parce qu'il entre soit dans
 * un filtre strict (zone, budget, critère éliminatoire), soit dans l'ordre
 * d'appel (horizon), soit dans la façon de parler à la personne (canal,
 * créneaux, langue). Un champ qui ne servirait ni à filtrer, ni à prioriser, ni
 * à appeler n'a rien à faire dans une fiche de recherche : il irait dans la
 * note.
 *
 * ⚠️ MIROIRS À TENIR. Trois listes sont dupliquées en base, volontairement :
 * les contraintes `check` doivent rester lisibles dans un dump sans dépendre
 * d'une fonction. `fiche-recherche.test.ts` relit les migrations et refuse
 * toute divergence — si vous ajoutez une valeur ici, ajoutez-la là-bas.
 */

/* ------------------------------------------------------------------ Horizon */

/**
 * Les tranches d'horizon d'achat.
 *
 * Elles ne remplacent PAS `purchase_horizon`, la réponse donnée au formulaire
 * (« dès que possible », « sous trois mois », « sous six mois », « en
 * réflexion ») : celle-ci reste la déclaration d'origine, et on n'écrase
 * jamais une déclaration. La tranche est ce que l'équipe en retient, et c'est
 * elle qui porte une échéance.
 */
export const HORIZON_TRANCHES = [
  "moins_3_mois",
  "3_6_mois",
  "6_12_mois",
  "12_24_mois",
  "plus_24_mois",
] as const;

export type HorizonTranche = (typeof HORIZON_TRANCHES)[number];

export const HORIZON_LABELS: Record<HorizonTranche, string> = {
  moins_3_mois: "Moins de 3 mois",
  "3_6_mois": "3 à 6 mois",
  "6_12_mois": "6 à 12 mois",
  "12_24_mois": "12 à 24 mois",
  plus_24_mois: "Plus de 24 mois",
};

/**
 * Le DÉBUT de la fenêtre, en mois. On rappelle quand elle s'ouvre, pas quand
 * elle se ferme : « six à douze mois » dit en décembre se rappelle en juin.
 * Attendre la fin de la fenêtre, c'est arriver après le concurrent.
 */
export const MOIS_DEBUT_TRANCHE: Record<HorizonTranche, number> = {
  moins_3_mois: 0,
  "3_6_mois": 3,
  "6_12_mois": 6,
  "12_24_mois": 12,
  plus_24_mois: 24,
};

/**
 * Le SEUL nombre arbitraire de toute l'étape.
 *
 * Quand la personne donne une date cible (« installés pour l'été 2027 »), on
 * la rappelle trois mois avant : un achat de ce montant ne se décide pas la
 * semaine où l'on veut emménager. Si ce délai doit changer, il change ici et
 * dans `crm_reveil_echeance`, nulle part ailleurs.
 */
export const ANTICIPATION_DATE_CIBLE_MOIS = 3;

/**
 * La réponse du formulaire, traduite en tranche.
 *
 * « En réflexion » ne donne RIEN : on ne devine pas un horizon, on le demande.
 * Un dossier sans horizon apparaît dans « Horizon à préciser », ce qui est une
 * tâche claire ; un dossier à qui on aurait inventé « plus de 24 mois » serait,
 * lui, silencieusement enterré pour deux ans.
 */
export function trancheDepuisFunnel(horizon: string | null | undefined): HorizonTranche | null {
  switch (horizon) {
    case "immediat":
    case "trois_mois":
      return "moins_3_mois";
    case "six_mois":
      return "3_6_mois";
    default:
      return null;
  }
}

function deuxChiffres(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * Décale une date ISO de N mois, en RABOTANT le jour comme PostgreSQL.
 *
 * `date + interval '1 month'` sur le 31 janvier donne le 28 février en SQL,
 * et le 3 mars en JavaScript si l'on se contente de `setMonth`. Deux écrans
 * afficheraient alors deux échéances différentes pour la même fiche.
 */
export function decalerMois(iso: string, mois: number): string {
  const [a, m, j] = iso.split("-").map((v) => Number.parseInt(v, 10));
  if (!Number.isFinite(a!) || !Number.isFinite(m!) || !Number.isFinite(j!)) return iso;
  const total = a! * 12 + (m! - 1) + mois;
  const annee = Math.floor(total / 12);
  const moisCible = ((total % 12) + 12) % 12;
  const dernierJour = new Date(Date.UTC(annee, moisCible + 1, 0)).getUTCDate();
  return `${annee}-${deuxChiffres(moisCible + 1)}-${deuxChiffres(Math.min(j!, dernierJour))}`;
}

/**
 * Quand faut-il rappeler cette personne. Miroir EXACT de
 * `public.crm_reveil_echeance(text, date, date)`.
 *
 *  1. Une date cible l'emporte, moins l'anticipation, jamais avant le jour où
 *     elle a été dite.
 *  2. Sinon la tranche, comptée depuis le jour où elle a été dite.
 *  3. Sinon rien : un horizon inconnu n'invente pas d'échéance.
 */
export function echeanceReveil(
  tranche: string | null | undefined,
  poseLe: string | null | undefined,
  dateCible: string | null | undefined,
): string | null {
  if (dateCible) {
    const echeance = decalerMois(dateCible, -ANTICIPATION_DATE_CIBLE_MOIS);
    return poseLe && echeance < poseLe ? poseLe : echeance;
  }
  if (!tranche || !poseLe) return null;
  const mois = MOIS_DEBUT_TRANCHE[tranche as HorizonTranche];
  if (mois === undefined) return null;
  return decalerMois(poseLe, mois);
}

/* -------------------------------------------------------------- Provenance */

/**
 * D'où vient une valeur. L'ordre n'est pas alphabétique : il va du moins au
 * plus fiable, et c'est cet ordre qui est lu à l'écran.
 */
export const ORIGINES = ["bien_clique", "formulaire", "appel", "appel_assiste", "ia"] as const;
export type Origine = (typeof ORIGINES)[number];

export const ORIGINE_LABELS: Record<Origine, string> = {
  bien_clique: "Déduit du bien cliqué",
  formulaire: "Dit au formulaire",
  appel: "Dit au téléphone",
  appel_assiste: "Dit au téléphone, saisi avec l’aide de l’IA",
  ia: "Proposé par l’IA",
};

/**
 * Peut-on s'APPUYER sur cette valeur pour proposer un bien ?
 *
 * Deux cas, et un seul compte : la personne l'a dit elle-même, au formulaire
 * ou au téléphone. Une zone déduite d'un clic publicitaire n'est pas une zone
 * recherchée (811 fiches portent « font-romeu » sans que personne ait dit
 * chercher à Font-Romeu), et une proposition d'IA n'est pas un fait tant
 * qu'un humain ne l'a pas reprise.
 *
 * `appel_assiste` compte comme `appel`, et c'est tout l'objet de cette
 * cinquième origine : la valeur a été PROPOSÉE par le modèle depuis la note,
 * puis cochée par un commercial qui a relu la citation. Ce qu'il a validé vaut
 * ce qu'il aurait tapé ; ce qui reste tracé, c'est qu'il l'a validé plutôt que
 * saisi — utile le jour où quelqu'un conteste un chiffre.
 *
 * La base pose la même règle : une provenance « bien cliqué » ou « IA » ne
 * peut pas porter de validation (contrainte `buyer_criteria_sources_deduit_non_valide`),
 * et `crm_origine_se_valide()` est ce que lisent la contrainte ET la fonction
 * d'enregistrement.
 */
export function origineFiable(origine: string | null | undefined): boolean {
  return origine === "formulaire" || origine === "appel" || origine === "appel_assiste";
}

/** Les groupes de champs, qui sont exactement les blocs de l'écran. */
export const CHAMPS_FICHE = [
  "zones",
  "types",
  "usage",
  "budget",
  "financement",
  "horizon",
  "indispensables",
  "eliminatoires",
  "minimums",
  "contexte",
  "notes",
  "frein",
] as const;
export type ChampFiche = (typeof CHAMPS_FICHE)[number];

export const CHAMP_LABELS: Record<ChampFiche, string> = {
  zones: "Zones",
  types: "Types de bien",
  usage: "Usage",
  budget: "Budget",
  financement: "Financement",
  horizon: "Horizon",
  indispensables: "Critères indispensables",
  eliminatoires: "Critères éliminatoires",
  minimums: "Minimums",
  contexte: "Contexte humain",
  notes: "Notes",
  frein: "Ce qui bloque",
};

/* ---------------------------------------------------------- Usage et budget */

export const USAGES = [
  "residence_principale",
  "residence_secondaire",
  "investissement",
  "location_saisonniere",
  "autre",
] as const;
export type Usage = (typeof USAGES)[number];

export const USAGE_LABELS: Record<Usage, string> = {
  residence_principale: "Résidence principale",
  residence_secondaire: "Résidence secondaire",
  investissement: "Investissement",
  location_saisonniere: "Location saisonnière",
  autre: "Autre projet",
};

export const NEUF_OU_ANCIEN = ["neuf", "ancien", "indifferent"] as const;
export const NEUF_OU_ANCIEN_LABELS: Record<string, string> = {
  neuf: "Neuf",
  ancien: "Ancien",
  indifferent: "Peu importe",
};

/**
 * D'où vient le chiffre du budget. Un budget estimé par le commercial et un
 * budget annoncé par la personne ne se défendent pas de la même façon devant
 * un vendeur : la distinction est donc portée par la donnée, pas par la note.
 */
export const BUDGET_SOURCES = ["formulaire", "declare", "estime_commercial"] as const;
export const BUDGET_SOURCE_LABELS: Record<string, string> = {
  formulaire: "Tranche cochée au formulaire",
  declare: "Annoncé par la personne",
  estime_commercial: "Estimé par le commercial",
};

export const FINANCEMENTS = ["fonds_propres", "accord_bancaire", "financement_a_organiser"] as const;
export const FINANCEMENT_LABELS: Record<string, string> = {
  fonds_propres: "Fonds disponibles",
  accord_bancaire: "Accord bancaire obtenu",
  financement_a_organiser: "Financement à organiser",
};

/* ------------------------------------------------------------ Contexte humain */

export const CANAUX = ["appel", "whatsapp", "email"] as const;
export const CANAL_LABELS: Record<string, string> = {
  appel: "Appel",
  whatsapp: "WhatsApp",
  email: "E-mail",
};

export const DECISION_MODES = ["seul", "avec_autres"] as const;
export const DECISION_MODE_LABELS: Record<string, string> = {
  seul: "Décide seul",
  avec_autres: "Plusieurs décideurs",
};

/* ------------------------------------------------------------------- Tags */

export const FAMILLES_TAG = [
  "vue",
  "exterieur",
  "interieur",
  "environnement",
  "acces",
  "services",
  "autre",
] as const;
export type FamilleTag = (typeof FAMILLES_TAG)[number];

export const FAMILLE_TAG_LABELS: Record<FamilleTag, string> = {
  vue: "Vue et exposition",
  exterieur: "Extérieur",
  interieur: "Intérieur",
  environnement: "Environnement",
  acces: "Accès",
  services: "Services",
  autre: "Autre",
};

/**
 * Le slug d'un critère, dérivé de son libellé. Miroir de ce que fait
 * `crm_tag_recherche_ajouter` : la base reste l'autorité (c'est elle qui
 * écrit), cette fonction sert à prévenir un doublon AVANT l'aller-retour,
 * pour que l'écran puisse dire « ce critère existe déjà » sans attendre.
 */
export function slugCritere(label: string): string {
  return label
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/* --------------------------------------------------------- Ce qu'on en lit */

/** Une fiche telle que l'écran la reçoit, bornée à ce qu'il affiche. */
export interface FicheRecherche {
  locations: string[];
  zonesExclues: string[];
  rayonKm: number | null;
  propertyTypes: string[];
  projectNature: string | null;
  neufOuAncien: string | null;
  budgetMinCents: number | null;
  budgetMaxCents: number | null;
  budgetSource: string | null;
  financing: string | null;
  ventePrealable: boolean;
  bienAVendre: string | null;
  horizonTranche: string | null;
  horizonPoseLe: string | null;
  horizonDate: string | null;
  reveilLe: string | null;
  reveilALaMain: boolean;
  tagsIndispensables: string[];
  tagsEliminatoires: string[];
  surfaceMinM2: number | null;
  terrainMinM2: number | null;
  chambresMin: number | null;
  stationnementsMin: number | null;
  motivation: string | null;
  decideurs: string | null;
  langue: string | null;
  canalPrefere: string | null;
  creneaux: string | null;
  notes: string | null;
  decisionMode: string | null;
  purchaseHorizon: string | null;
  /** Une valeur de `FREINS`, ou `null` tant que personne ne l'a dit. */
  frein: string | null;
}

/** La provenance d'un groupe de champs, telle que l'écran la reçoit. */
export interface ProvenanceChamp {
  champ: string;
  origine: string;
  apercu: string | null;
  renseigneLe: string;
  renseignePar: string | null;
  valideLe: string | null;
}

/**
 * CE QUI MANQUE POUR POUVOIR PROPOSER UN BIEN.
 *
 * Trois choses, et seulement trois : sans zone dite, sans budget chiffré et
 * sans horizon, aucune correspondance ne tient debout — on proposerait au
 * hasard. Le reste (critères, minimums, contexte) affine le classement, il ne
 * conditionne pas la possibilité de proposer.
 *
 * Une zone DÉDUITE du bien cliqué ne compte pas : c'est tout l'objet de cette
 * étape.
 */
export function ceQuiManque(
  fiche: Pick<FicheRecherche, "locations" | "budgetMinCents" | "budgetMaxCents" | "horizonTranche" | "horizonDate">,
  provenances: readonly Pick<ProvenanceChamp, "champ" | "origine">[],
): string[] {
  const manque: string[] = [];
  const zoneDite =
    fiche.locations.length > 0 &&
    origineFiable(provenances.find((p) => p.champ === "zones")?.origine);
  if (!zoneDite) manque.push("la zone recherchée");
  if (fiche.budgetMinCents === null && fiche.budgetMaxCents === null) manque.push("le budget");
  if (!fiche.horizonTranche && !fiche.horizonDate) manque.push("l’horizon");
  return manque;
}

/* ---------------------------------------------------------------------------
   CE QUE L'ÉCRAN A LE DROIT D'ÉCRIRE

   `crm_buyer_criteres_enregistrer` n'accepte qu'un patch dont CHAQUE clé est
   un nom de colonne connu : une clé inconnue fait échouer l'appel. Cette table
   est la traduction, et la seule : l'écran parle en noms d'ici, l'action
   serveur traduit, la base vérifie à son tour.

   Pourquoi la dupliquer plutôt que lire les colonnes : un champ ajouté à la
   table ne doit pas devenir modifiable depuis le navigateur du seul fait
   qu'il existe. `horizon_pose_le`, `reveil_a_la_main`, `source`,
   `updated_by` et `purchase_horizon` en sont absents exprès — ils sont
   calculés par la base, jamais dictés par le formulaire.

   Un test (`fiche-recherche.test.ts`) vérifie que cette liste est exactement
   celle de la liste blanche SQL : si l'une bouge sans l'autre, il échoue.
   --------------------------------------------------------------------------- */
export const CHAMPS_PATCH = {
  locations: "locations",
  zonesExclues: "zones_exclues",
  rayonKm: "rayon_km",
  propertyTypes: "property_types",
  projectNature: "project_nature",
  neufOuAncien: "neuf_ou_ancien",
  budgetMinCents: "budget_min_cents",
  budgetMaxCents: "budget_max_cents",
  budgetSource: "budget_source",
  financing: "financing",
  ventePrealable: "vente_prealable",
  bienAVendre: "bien_a_vendre",
  horizonTranche: "horizon_tranche",
  horizonDate: "horizon_date",
  reveilLe: "reveil_le",
  tagsIndispensables: "tags_indispensables",
  tagsEliminatoires: "tags_eliminatoires",
  surfaceMinM2: "surface_min_m2",
  terrainMinM2: "terrain_min_m2",
  chambresMin: "chambres_min",
  stationnementsMin: "stationnements_min",
  motivation: "motivation",
  decideurs: "decideurs",
  langue: "langue",
  canalPrefere: "canal_prefere",
  creneaux: "creneaux",
  decisionMode: "decision_mode",
  notes: "notes",
  frein: "frein",
} as const;

export type ChampPatch = keyof typeof CHAMPS_PATCH;

/** Bornes de longueur des champs libres, les mêmes qu'en base. */
export const LONGUEURS_MAX = {
  notes: 4000,
  motivation: 1000,
  decideurs: 200,
  creneaux: 200,
  bienAVendre: 300,
  langue: 8,
} as const;

/* ---------------------------------------------------------------------------
   DES LIGNES DE LA BASE À LA FICHE

   Une seule traduction, ici, pour que l'écran et les tests parlent de la même
   fiche. Les noms sont ceux des colonnes, en camelCase : on ne renomme pas au
   passage, sinon il faudrait tenir une table de correspondance de plus.
   --------------------------------------------------------------------------- */

/** La fiche vide : ce qu'on affiche quand personne n'a encore rien renseigné. */
export const FICHE_VIDE: FicheRecherche = {
  locations: [],
  zonesExclues: [],
  rayonKm: null,
  propertyTypes: [],
  projectNature: null,
  neufOuAncien: null,
  budgetMinCents: null,
  budgetMaxCents: null,
  budgetSource: null,
  financing: null,
  ventePrealable: false,
  bienAVendre: null,
  horizonTranche: null,
  horizonPoseLe: null,
  horizonDate: null,
  reveilLe: null,
  reveilALaMain: false,
  tagsIndispensables: [],
  tagsEliminatoires: [],
  surfaceMinM2: null,
  terrainMinM2: null,
  chambresMin: null,
  stationnementsMin: null,
  motivation: null,
  decideurs: null,
  langue: null,
  canalPrefere: null,
  creneaux: null,
  notes: null,
  decisionMode: null,
  purchaseHorizon: null,
  frein: null,
};

/** La ligne `buyer_search_criteria`, telle que l'écran en a besoin. */
export interface LigneCriteres {
  locations?: string[] | null;
  zones_exclues?: string[] | null;
  rayon_km?: number | null;
  property_types?: string[] | null;
  project_nature?: string | null;
  neuf_ou_ancien?: string | null;
  budget_min_cents?: number | null;
  budget_max_cents?: number | null;
  budget_source?: string | null;
  financing?: string | null;
  vente_prealable?: boolean | null;
  bien_a_vendre?: string | null;
  horizon_tranche?: string | null;
  horizon_pose_le?: string | null;
  horizon_date?: string | null;
  reveil_le?: string | null;
  reveil_a_la_main?: boolean | null;
  tags_indispensables?: string[] | null;
  tags_eliminatoires?: string[] | null;
  surface_min_m2?: number | null;
  terrain_min_m2?: number | null;
  chambres_min?: number | null;
  stationnements_min?: number | null;
  motivation?: string | null;
  decideurs?: string | null;
  langue?: string | null;
  canal_prefere?: string | null;
  creneaux?: string | null;
  notes?: string | null;
  decision_mode?: string | null;
  purchase_horizon?: string | null;
  frein?: string | null;
}

export function ficheDepuisLigne(ligne: LigneCriteres | null | undefined): FicheRecherche {
  if (!ligne) return { ...FICHE_VIDE };
  return {
    locations: ligne.locations ?? [],
    zonesExclues: ligne.zones_exclues ?? [],
    rayonKm: ligne.rayon_km ?? null,
    propertyTypes: ligne.property_types ?? [],
    projectNature: ligne.project_nature ?? null,
    neufOuAncien: ligne.neuf_ou_ancien ?? null,
    budgetMinCents: ligne.budget_min_cents ?? null,
    budgetMaxCents: ligne.budget_max_cents ?? null,
    budgetSource: ligne.budget_source ?? null,
    financing: ligne.financing ?? null,
    ventePrealable: ligne.vente_prealable ?? false,
    bienAVendre: ligne.bien_a_vendre ?? null,
    horizonTranche: ligne.horizon_tranche ?? null,
    horizonPoseLe: ligne.horizon_pose_le ?? null,
    horizonDate: ligne.horizon_date ?? null,
    reveilLe: ligne.reveil_le ?? null,
    reveilALaMain: ligne.reveil_a_la_main ?? false,
    tagsIndispensables: ligne.tags_indispensables ?? [],
    tagsEliminatoires: ligne.tags_eliminatoires ?? [],
    surfaceMinM2: ligne.surface_min_m2 ?? null,
    terrainMinM2: ligne.terrain_min_m2 ?? null,
    chambresMin: ligne.chambres_min ?? null,
    stationnementsMin: ligne.stationnements_min ?? null,
    motivation: ligne.motivation ?? null,
    decideurs: ligne.decideurs ?? null,
    langue: ligne.langue ?? null,
    canalPrefere: ligne.canal_prefere ?? null,
    creneaux: ligne.creneaux ?? null,
    notes: ligne.notes ?? null,
    decisionMode: ligne.decision_mode ?? null,
    purchaseHorizon: ligne.purchase_horizon ?? null,
    frein: ligne.frein ?? null,
  };
}

/** La ligne `buyer_criteria_sources`, telle que l'écran en a besoin. */
export interface LigneProvenance {
  champ: string;
  origine: string;
  apercu?: string | null;
  /** Non nul en base : une provenance sans date ne dit rien. */
  renseigne_le: string;
  renseigne_par?: string | null;
  valide_le?: string | null;
}

export function provenancesDepuisLignes(
  lignes: readonly LigneProvenance[] | null | undefined,
): Map<string, ProvenanceChamp> {
  const parChamp = new Map<string, ProvenanceChamp>();
  for (const l of lignes ?? []) {
    parChamp.set(l.champ, {
      champ: l.champ,
      origine: l.origine,
      apercu: l.apercu ?? null,
      renseigneLe: l.renseigne_le,
      renseignePar: l.renseigne_par ?? null,
      valideLe: l.valide_le ?? null,
    });
  }
  return parChamp;
}
