/**
 * Les acquéreurs confiés à une agence partenaire, et ce qu'ils deviennent.
 *
 * POURQUOI CE MODULE. Les partenaires qui font les visites ne rendent pas
 * compte de leur traitement, et l'un d'eux sort les leads vers son propre CRM.
 * On confie des gens, on ne sait pas ce qu'il en advient, et on n'a donc rien à
 * opposer quand il faut décider quel partenaire garder. Ces compteurs sont la
 * réponse : transmis, rappelés, rendez-vous, visites, ventes.
 *
 * LE STADE EST CELUI LE PLUS AVANCÉ ATTEINT, et non le dernier événement en
 * date. Les compteurs se lisent donc CUMULATIVEMENT : une personne arrivée en
 * visite compte aussi dans « rappelés » et dans « rendez-vous ». Compter le
 * dernier événement ferait disparaître un lead des étapes qu'il a pourtant
 * franchies, et la preuve qu'on apporte au partenaire serait fausse — toujours
 * dans le même sens, à son désavantage.
 *
 * Module neutre (ni serveur, ni client) : la base écrit, l'écran lit, le calcul
 * vit ici et se teste sans base ni navigateur.
 */

/**
 * L'échelle, DANS L'ORDRE DE L'AVANCEMENT.
 *
 * Elle est la jumelle de `crm_transmission_stades()` en base. Deux copies d'une
 * même vérité, c'est une occasion de l'oublier : un test relit la migration et
 * refuse de les laisser diverger (`transmissions.test.ts`). C'est la leçon du
 * 10/11, où la liste des étapes recopiée dans quatre fonctions avait fait
 * refuser par un écran ce qu'un autre acceptait.
 */
export const TRANSMISSION_STADES = [
  "transmis",
  "rappele",
  "rdv",
  "visite",
  "vente",
  "sans_suite",
] as const;

export type TransmissionStade = (typeof TRANSMISSION_STADES)[number];

/** Ce que le commercial lit. Jamais le nom technique. */
export const TRANSMISSION_LABELS: Record<TransmissionStade, string> = {
  transmis: "Transmis",
  rappele: "Rappelé",
  rdv: "Rendez-vous",
  visite: "Visite",
  vente: "Vente",
  sans_suite: "Sans suite",
};

/**
 * Le rang d'un stade sur l'échelle de l'avancement.
 *
 * `sans_suite` vaut -1 : ce n'est pas un progrès, c'est une sortie. Il se pose
 * explicitement et ne peut jamais être atteint par comparaison — sans quoi une
 * transmission close serait « plus avancée » qu'une vente.
 */
export function rangTransmission(stade: string): number {
  switch (stade) {
    case "transmis":
      return 0;
    case "rappele":
      return 1;
    case "rdv":
      return 2;
    case "visite":
      return 3;
    case "vente":
      return 4;
    default:
      return -1;
  }
}

/** Une transmission close ne demande plus rien : vendue, ou sans suite. */
export function transmissionClose(stade: string): boolean {
  return stade === "vente" || stade === "sans_suite";
}

/** Le minimum dont les compteurs ont besoin. */
export interface LigneTransmission {
  organizationId: string;
  retour: string;
  annuleLe: string | null;
  relanceLe: string | null;
}

/**
 * Ce qu'on montre au partenaire : son entonnoir.
 *
 * `sansSuite` est compté à part, et n'entre dans aucun des autres : c'est la
 * seule façon de voir qu'un partenaire ferme beaucoup de dossiers sans les
 * avoir travaillés.
 */
export interface CompteursPartenaire {
  transmis: number;
  rappeles: number;
  rdv: number;
  visites: number;
  ventes: number;
  sansSuite: number;
  /** Relances dues aujourd'hui ou avant : c'est ce qu'on réclame. */
  relancesEnRetard: number;
}

const VIDE: CompteursPartenaire = {
  transmis: 0,
  rappeles: 0,
  rdv: 0,
  visites: 0,
  ventes: 0,
  sansSuite: 0,
  relancesEnRetard: 0,
};

/**
 * Les compteurs, par partenaire.
 *
 * Les transmissions ANNULÉES sont écartées : la ligne reste en base — on marque,
 * on ne supprime pas — mais une transmission posée par erreur ne compte pas au
 * débit du partenaire.
 *
 * `jour` est le jour de référence, passé par l'appelant. Lire l'horloge ici
 * donnerait un rendu différent sur le serveur et dans le navigateur, ce que
 * React refuse à juste titre.
 */
export function compteursParPartenaire(
  lignes: readonly LigneTransmission[],
  jour: string,
): Map<string, CompteursPartenaire> {
  const out = new Map<string, CompteursPartenaire>();
  for (const l of lignes) {
    if (l.annuleLe) continue;
    const c = out.get(l.organizationId) ?? { ...VIDE };
    const rang = rangTransmission(l.retour);

    /* CUMULATIF : franchir une étape, c'est avoir franchi les précédentes. */
    c.transmis += 1;
    if (rang >= rangTransmission("rappele")) c.rappeles += 1;
    if (rang >= rangTransmission("rdv")) c.rdv += 1;
    if (rang >= rangTransmission("visite")) c.visites += 1;
    if (rang >= rangTransmission("vente")) c.ventes += 1;
    if (l.retour === "sans_suite") c.sansSuite += 1;

    if (relanceEnRetard(l, jour)) c.relancesEnRetard += 1;

    out.set(l.organizationId, c);
  }
  return out;
}

/**
 * Faut-il réclamer un retour ?
 *
 * Une transmission close ne se relance pas, et une transmission sans date de
 * relance n'a pas d'échéance à dépasser. Le reste est en retard dès que le jour
 * dit est arrivé : on réclame le jour même, pas le lendemain.
 */
export function relanceEnRetard(
  ligne: Pick<LigneTransmission, "retour" | "annuleLe" | "relanceLe">,
  jour: string,
): boolean {
  if (ligne.annuleLe) return false;
  if (transmissionClose(ligne.retour)) return false;
  if (!ligne.relanceLe) return false;
  return ligne.relanceLe.slice(0, 10) <= jour.slice(0, 10);
}

/**
 * Les stades qu'on peut encore poser sur une transmission.
 *
 * On ne recule pas : la colonne garde le stade le plus avancé atteint, et noter
 * « rappelé » après une visite effacerait la visite des compteurs. `sans suite`
 * reste toujours proposé — on peut fermer à tout moment.
 */
export function stadesPosables(courant: string): TransmissionStade[] {
  const rang = rangTransmission(courant);
  return TRANSMISSION_STADES.filter(
    (s) => s === "sans_suite" || rangTransmission(s) > rang,
  );
}
