/**
 * LE RÉVEIL DU VIVIER : qui rappeler ce mois-ci, et dans quel ordre.
 *
 * Module NEUTRE — ni serveur, ni client.
 *
 * POURQUOI CET ÉCRAN EXISTE. Mille sept cents acquéreurs en base, et la seule
 * chose qui fait remonter un dossier aujourd'hui, c'est un rappel que
 * quelqu'un a pensé à poser. Une personne qui dit « pas avant l'été prochain »
 * sort donc de la file d'appels et n'y revient jamais : elle est perdue non
 * parce qu'elle n'achètera pas, mais parce que personne ne s'en souviendra en
 * juin. Ce module répond à une seule question, celle qu'on doit pouvoir poser
 * tous les premiers du mois : « à qui ai-je promis de revenir maintenant ? »
 *
 * CE QU'IL NE FAIT PAS. Il ne classe pas par « intérêt » ni par score. Une
 * échéance est une échéance : la trier par un jugement commercial reviendrait
 * à ne jamais rappeler ceux qu'on a mal jugés la première fois.
 */

import { formatCents } from "./criteria";
import { HORIZON_LABELS, type HorizonTranche } from "./fiche-recherche";

/** Trois degrés, parce qu'un retard ne se lit pas comme une échéance à venir. */
/**
 * Le titre figé de la tâche de relance, RECOPIÉ CARACTÈRE POUR CARACTÈRE sur
 * ce que `crm_buyer_reveil_tache` écrit — apostrophe droite comprise.
 *
 * C'est lui qui sert de clé des deux côtés : à la base pour ne pas créer deux
 * fois la même tâche, à l'écran « À réveiller » pour ne pas reproposer un
 * bouton déjà cliqué. Un seul caractère d'écart et le bouton se reproposerait
 * indéfiniment devant une tâche déjà posée. Un test le compare au SQL.
 */
export const TITRE_RELANCE = "Relancer, son horizon d'achat arrive";

export type UrgenceReveil = "en_retard" | "ce_mois" | "plus_tard";

export const URGENCE_LABELS: Record<UrgenceReveil, string> = {
  en_retard: "En retard",
  ce_mois: "Ce mois-ci",
  plus_tard: "Plus tard",
};

/** Une ligne de l'écran « À réveiller ». */
export interface LigneReveil {
  buyerProfileId: string;
  nom: string;
  /** Échéance calculée depuis l'horizon, ou posée à la main. */
  reveilLe: string | null;
  horizonTranche: string | null;
  horizonDate: string | null;
  /** Ce que la personne a dit chercher, et si on peut s'y fier. */
  locations: string[];
  zoneFiable: boolean;
  budgetMinCents: number | null;
  budgetMaxCents: number | null;
  responsables: string[];
  /** Dernier échange enregistré, tous canaux confondus. */
  dernierEchange: string | null;
  /** Une tâche de relance est-elle DÉJÀ posée pour ce dossier ? */
  tachePosee: boolean;
}

/** Le dernier jour du mois de `jour`, en ISO. */
export function finDuMois(jour: string): string {
  const [a, m] = jour.split("-").map((v) => Number.parseInt(v, 10));
  if (!Number.isFinite(a!) || !Number.isFinite(m!)) return jour;
  const dernier = new Date(Date.UTC(a!, m!, 0)).getUTCDate();
  return `${a}-${m! < 10 ? `0${m}` : m}-${dernier}`;
}

/**
 * Où en est cette échéance par rapport à aujourd'hui.
 *
 * Le jour même n'est PAS en retard : une relance due aujourd'hui est une
 * relance à faire aujourd'hui, et l'afficher en rouge dès le matin ferait
 * passer pour une faute ce qui est le travail de la journée.
 */
export function urgenceReveil(reveilLe: string | null, jour: string): UrgenceReveil | null {
  if (!reveilLe) return null;
  if (reveilLe < jour) return "en_retard";
  if (reveilLe <= finDuMois(jour)) return "ce_mois";
  return "plus_tard";
}

/**
 * Les dossiers à rappeler maintenant : échéance dépassée ou tombant dans le
 * mois courant. Un mois, et pas une semaine : les relances se préparent par
 * lots, et une liste qui change tous les lundis ne se termine jamais.
 */
export function aReveiller(lignes: readonly LigneReveil[], jour: string): LigneReveil[] {
  return trierParEcheance(
    lignes.filter((l) => {
      const u = urgenceReveil(l.reveilLe, jour);
      return u === "en_retard" || u === "ce_mois";
    }),
  );
}

/** Le plus ancien d'abord : c'est celui qui attend depuis le plus longtemps. */
export function trierParEcheance(lignes: readonly LigneReveil[]): LigneReveil[] {
  return [...lignes].sort((a, b) => {
    const ea = a.reveilLe ?? "9999-12-31";
    const eb = b.reveilLe ?? "9999-12-31";
    if (ea !== eb) return ea < eb ? -1 : 1;
    return a.nom.localeCompare(b.nom, "fr");
  });
}

/**
 * Les dossiers dont on ne connaît pas l'horizon ALORS QU'ON A DÉJÀ PARLÉ À LA
 * PERSONNE.
 *
 * La restriction compte autant que la liste. Sans échange enregistré, il y
 * aurait 1 700 lignes, c'est-à-dire aucune liste : on ne demande pas son
 * horizon à quelqu'un qu'on n'a jamais eu au téléphone, on l'appelle, et c'est
 * la file d'appels qui s'en charge. Avec un échange mais pas d'horizon, c'est
 * une information qu'on a laissé passer, et une seule question suffit à la
 * récupérer au prochain contact.
 */
export function horizonAPreciser(lignes: readonly LigneReveil[]): LigneReveil[] {
  return [...lignes]
    .filter((l) => !l.reveilLe && !l.horizonTranche && !l.horizonDate && l.dernierEchange !== null)
    .sort((a, b) => {
      const da = a.dernierEchange ?? "";
      const db = b.dernierEchange ?? "";
      if (da !== db) return da < db ? -1 : 1;
      return a.nom.localeCompare(b.nom, "fr");
    });
}

/** De quoi écrire le bandeau de tête sans parcourir la liste trois fois. */
export interface CompteursReveil {
  enRetard: number;
  ceMois: number;
  plusTard: number;
  sansHorizon: number;
  /** Combien, parmi ceux à rappeler, n'ont pas encore de tâche posée. */
  sansTache: number;
}

export function compteursReveil(lignes: readonly LigneReveil[], jour: string): CompteursReveil {
  const compteurs: CompteursReveil = {
    enRetard: 0,
    ceMois: 0,
    plusTard: 0,
    sansHorizon: 0,
    sansTache: 0,
  };
  for (const ligne of lignes) {
    const u = urgenceReveil(ligne.reveilLe, jour);
    if (u === "en_retard") compteurs.enRetard += 1;
    else if (u === "ce_mois") compteurs.ceMois += 1;
    else if (u === "plus_tard") compteurs.plusTard += 1;
    else if (!ligne.horizonTranche && !ligne.horizonDate) compteurs.sansHorizon += 1;
    if ((u === "en_retard" || u === "ce_mois") && !ligne.tachePosee) compteurs.sansTache += 1;
  }
  return compteurs;
}

/**
 * La raison, en une phrase, pour laquelle ce dossier remonte aujourd'hui.
 *
 * Elle est affichée telle quelle sur la ligne : un commercial qui voit un nom
 * remonter sans savoir pourquoi n'appelle pas, il ouvre la fiche — et le gain
 * de la liste est perdu.
 */
export function pourquoiMaintenant(ligne: LigneReveil, jour: string): string {
  const urgence = urgenceReveil(ligne.reveilLe, jour);
  if (!urgence) return "Horizon inconnu";
  const tranche = ligne.horizonTranche
    ? HORIZON_LABELS[ligne.horizonTranche as HorizonTranche]
    : null;
  if (ligne.horizonDate) {
    return urgence === "en_retard"
      ? `Visait ${ligne.horizonDate}, échéance dépassée`
      : `Vise ${ligne.horizonDate}`;
  }
  if (tranche) {
    return urgence === "en_retard"
      ? `Avait dit « ${tranche} », la fenêtre est ouverte`
      : `Avait dit « ${tranche} »`;
  }
  return urgence === "en_retard" ? "Relance en retard" : "Relance prévue";
}

/**
 * La fourchette de budget, en une phrase lisible.
 *
 * `formatCents` rend `null` pour une borne absente : les écrire côte à côte
 * donnait « – 1 200 000 € », un tiret orphelin qui se lit comme une erreur
 * d'affichage. Une borne seule est pourtant une information — « à partir de »
 * est ce que la personne a dit.
 */
export function fourchetteBudget(
  minCents: number | null,
  maxCents: number | null,
): string {
  const min = formatCents(minCents);
  const max = formatCents(maxCents);
  if (min && max) return `${min} – ${max}`;
  if (min) return `À partir de ${min}`;
  if (max) return `Jusqu’à ${max}`;
  return "Budget inconnu";
}
