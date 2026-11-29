import { etape as definitionEtape } from "@/modules/buyers/crm/vocabulaire";
import { jour } from "./conversions";

/**
 * LE RATTRAPAGE DES CONVERSIONS DES 7 DERNIERS JOURS — fonctions pures.
 *
 * Jusqu'à la PR #88 (28/11/2026), le panneau « Enregistrer et suivant »
 * n'envoyait rien : des entrées « en discussion » et « visite planifiée »
 * n'ont jamais été signalées à Meta. Meta n'accepte un événement que s'il a
 * moins de 7 jours ; ce qui est plus ancien est perdu.
 *
 * Ici, on calcule CE QUI PARTIRAIT : les faits du CRM de la fenêtre, avec
 * l'identifiant d'événement qu'ils auraient porté (le même qu'à l'ordinaire :
 * Meta dédoublonne, rien ne compte deux fois), moins ceux qui sont déjà
 * partis. L'envoi lui-même est un geste séparé, sur le feu vert de Victor.
 *
 * Ce qui se rattrape : les deux conversions d'origine (`CompleteRegistration`,
 * `Schedule`) et, depuis le 29/11/2026, les trois signaux du CRM
 * (`LeadQualifie`, `Contact`, `SubmitApplication`) — ceux-ci seulement quand
 * leur interrupteur est sur « envoi » (la lecture le dit). Jamais les paliers
 * de budget. Un « qualifié » ne se rattrape que si la personne l'est encore
 * aujourd'hui : l'équipe a pu revenir sur sa décision.
 */

/** 7 jours moins une heure de marge : un événement envoyé à la limite serait refusé. */
export const FENETRE_RATTRAPAGE_MS = 7 * 24 * 3600 * 1000 - 3600 * 1000;

export type TypeRattrapage = "inscription_terminee" | "rendez_vous" | "lead_qualifie" | "contact" | "offre";

export interface FaitARattraper {
  type: TypeRattrapage;
  interestId: string;
  /** Le moment du fait (ISO). */
  le: string;
  /** La personne, quand on la connaît : un « qualifié » se vérifie sur elle. */
  personne?: string;
  /** Pour un « qualifié » : le champ qui l'a porté, et sur lequel il se vérifie. */
  source?: SourceQualification;
}

/** La qualification du panneau (`qualification`), ou le statut de l'ancien bouton « Qualifier » (`qualification_status`). */
export type SourceQualification = "qualification" | "statut";

export type EvenementRattrape = "CompleteRegistration" | "Schedule" | "LeadQualifie" | "Contact" | "SubmitApplication";

export interface CandidatRattrapage extends FaitARattraper {
  eventName: EvenementRattrape;
  eventId: string;
}

const EVENEMENT: Record<TypeRattrapage, EvenementRattrape> = {
  inscription_terminee: "CompleteRegistration",
  rendez_vous: "Schedule",
  lead_qualifie: "LeadQualifie",
  contact: "Contact",
  offre: "SubmitApplication",
};

/** Les identifiants de l'envoi ordinaire, au caractère près : Meta dédoublonne. */
const IDENTIFIANT: Record<TypeRattrapage, (f: FaitARattraper) => string> = {
  inscription_terminee: (f) => `qualifie-${f.interestId}`,
  rendez_vous: (f) => `visite-${f.interestId}-${jour(new Date(f.le))}`,
  lead_qualifie: (f) => `leadqualifie-${f.interestId}`,
  contact: (f) => `contact-${f.interestId}`,
  offre: (f) => `offre-${f.interestId}`,
};

/** Un signal du CRM : il ne se rattrape que si son interrupteur est sur « envoi ». */
export function estSignalDuCrm(eventName: EvenementRattrape): boolean {
  return eventName === "LeadQualifie" || eventName === "Contact" || eventName === "SubmitApplication";
}

/** L'identifiant que la conversion aurait porté, au jour (UTC) du fait — comme à l'ordinaire. */
export function identifiantDuFait(f: FaitARattraper): string {
  return IDENTIFIANT[f.type](f);
}

/**
 * Les conversions à rattraper : dans la fenêtre, pas déjà parties, une par
 * identifiant (le fait le plus ancien), de la plus ancienne à la plus récente.
 */
export function candidatsAuRattrapage(
  faits: readonly FaitARattraper[],
  dejaEnvoyes: ReadonlySet<string>,
  maintenant: Date,
): CandidatRattrapage[] {
  const parIdentifiant = new Map<string, CandidatRattrapage>();
  for (const f of faits) {
    const at = Date.parse(f.le);
    if (!Number.isFinite(at)) continue;
    const age = maintenant.getTime() - at;
    if (age < 0 || age > FENETRE_RATTRAPAGE_MS) continue;
    const eventId = identifiantDuFait(f);
    if (dejaEnvoyes.has(eventId)) continue;
    const deja = parIdentifiant.get(eventId);
    if (deja && Date.parse(deja.le) <= at) continue;
    parIdentifiant.set(eventId, { ...f, eventId, eventName: EVENEMENT[f.type] });
  }
  return [...parIdentifiant.values()].sort((a, b) => Date.parse(a.le) - Date.parse(b.le));
}

/** Une ligne du journal d'audit d'une personne, telle qu'on la lit. */
export interface EvenementDePersonne {
  personne: string;
  le: string;
  ancienne: string | null;
  nouvelle: string | null;
  /** La demande que le panneau a notée, s'il y en a une. */
  interestId: string | null;
}

/** Une entrée réelle dans une étape : d'une autre étape vers celle-ci (anciennes clés traduites). */
export function entreeDansEtape(e: EvenementDePersonne): "inscription_terminee" | "rendez_vous" | "contact" | null {
  if (!e.nouvelle) return null;
  const apres = definitionEtape(e.nouvelle).valeur;
  const avant = e.ancienne ? definitionEtape(e.ancienne).valeur : null;
  if (apres === avant) return null;
  if (apres === "en_discussion") return "inscription_terminee";
  if (apres === "visite_planifiee") return "rendez_vous";
  if (apres === "r1_planifie") return "contact";
  return null;
}

/** « Qualifié » et « gros potentiel » : les deux qualifications qui comptent comme qualifiées. */
const QUALIFIEES = new Set(["qualifie", "gros_potentiel"]);

/** La personne DEVIENT qualifiée (panneau, ancien traitement) : la règle de l'envoi ordinaire. */
export function devientQualifiee(ancienne: string | null, nouvelle: string | null): boolean {
  return QUALIFIEES.has(nouvelle ?? "") && !QUALIFIEES.has(ancienne ?? "");
}

/**
 * Toujours qualifiée aujourd'hui, selon le champ qui a porté le fait ? Deux
 * champs déclenchent `LeadQualifie` à l'ordinaire : la qualification du
 * panneau, et le statut de l'ancien bouton « Qualifier » de la fiche. On juge
 * sur le même : une personne passée « non qualifié » au panneau n'est pas
 * sauvée par un vieux statut, ni l'inverse.
 */
export function toujoursQualifiee(
  p: { qualification: string | null; qualification_status: string | null },
  source: SourceQualification | undefined,
): boolean {
  return source === "statut" ? p.qualification_status === "qualifie" : QUALIFIEES.has(p.qualification ?? "");
}

/** Une ligne du journal d'audit d'une personne, réduite à ce que le rattrapage lit. */
export interface LigneAudit {
  personne: string;
  le: string;
  eventType: string | null;
  ancienneEtape: string | null;
  nouvelleEtape: string | null;
  /** Qualification du panneau (`qualification`). */
  ancienneQualification: string | null;
  nouvelleQualification: string | null;
  /** Statut de l'ancien bouton « Qualifier » (`qualification_status`). */
  ancienStatut: string | null;
  nouveauStatut: string | null;
  /** La demande que le panneau a notée, s'il y en a une. */
  interestId: string | null;
  /** Pour une offre : le bien de l'offre. */
  propertyId: string | null;
}

/** Un fait lu au journal d'audit, avant de savoir à quelle demande il se rattache. */
export interface FaitDeLaPersonne {
  type: "inscription_terminee" | "rendez_vous" | "contact" | "lead_qualifie" | "offre";
  personne: string;
  le: string;
  interestId: string | null;
  propertyId: string | null;
  /** Pour un « qualifié » : le champ qui l'a porté. */
  source: SourceQualification | null;
}

/**
 * Les faits d'une ligne du journal d'audit, avec les règles de l'envoi
 * ordinaire : entrées en discussion, en visite planifiée et en R1 planifié ;
 * la personne qui devient qualifiée (panneau, ou ancien bouton « Qualifier ») ;
 * une offre enregistrée. Une même ligne peut porter plusieurs faits (le
 * panneau écrit l'étape et la qualification d'un coup).
 */
export function faitsDeLaLigne(l: LigneAudit): FaitDeLaPersonne[] {
  const base = { personne: l.personne, le: l.le, interestId: l.interestId, propertyId: null, source: null };
  const faits: FaitDeLaPersonne[] = [];
  const etape = entreeDansEtape({
    personne: l.personne,
    le: l.le,
    ancienne: l.ancienneEtape,
    nouvelle: l.nouvelleEtape,
    interestId: l.interestId,
  });
  if (etape) faits.push({ type: etape, ...base });
  if (devientQualifiee(l.ancienneQualification, l.nouvelleQualification)) {
    faits.push({ type: "lead_qualifie", ...base, source: "qualification" });
  } else if (l.eventType === "acquereur_qualification" && l.nouveauStatut === "qualifie" && l.ancienStatut !== "qualifie") {
    faits.push({ type: "lead_qualifie", ...base, source: "statut" });
  }
  if (l.eventType === "acquereur_offre") faits.push({ type: "offre", ...base, propertyId: l.propertyId });
  return faits;
}

/** Une demande de la personne, telle qu'on la lit pour rattacher un fait. */
export interface DemandeDeLaPersonne {
  id: string;
  created_at: string;
  property_id: string | null;
}

/**
 * La demande d'un fait, comme à l'ordinaire : celle que le panneau a notée ;
 * pour une offre, la demande du bien de l'offre ; sinon la plus récente de la
 * personne au moment du fait (à défaut, sa plus récente).
 * `demandes` : celles de la personne, de la plus ancienne à la plus récente.
 */
export function demandeDuFait(f: FaitDeLaPersonne, demandes: readonly DemandeDeLaPersonne[]): string | null {
  if (f.interestId) return f.interestId;
  const auMoment = (liste: readonly DemandeDeLaPersonne[]) =>
    (liste.filter((d) => d.created_at <= f.le).at(-1) ?? liste.at(-1))?.id ?? null;
  if (f.type === "offre" && f.propertyId) {
    const duBien = auMoment(demandes.filter((d) => d.property_id === f.propertyId));
    if (duBien) return duBien;
  }
  return auMoment(demandes);
}
