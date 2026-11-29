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
 * Seules les deux conversions d'origine sont rattrapées. Les nouveaux signaux
 * ne partent que des gestes faits depuis leur passage à l'envoi (pour les trois
 * signaux du CRM, le 29/11/2026) ; les paliers restent en essai (docs/27).
 */

/** 7 jours moins une heure de marge : un événement envoyé à la limite serait refusé. */
export const FENETRE_RATTRAPAGE_MS = 7 * 24 * 3600 * 1000 - 3600 * 1000;

export type TypeRattrapage = "inscription_terminee" | "rendez_vous";

export interface FaitARattraper {
  type: TypeRattrapage;
  interestId: string;
  /** Le moment du fait (ISO). */
  le: string;
}

export interface CandidatRattrapage extends FaitARattraper {
  eventName: "CompleteRegistration" | "Schedule";
  eventId: string;
}

/** L'identifiant que la conversion aurait porté, au jour (UTC) du fait — comme à l'ordinaire. */
export function identifiantDuFait(f: FaitARattraper): string {
  return f.type === "inscription_terminee" ? `qualifie-${f.interestId}` : `visite-${f.interestId}-${jour(new Date(f.le))}`;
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
    parIdentifiant.set(eventId, {
      ...f,
      eventId,
      eventName: f.type === "inscription_terminee" ? "CompleteRegistration" : "Schedule",
    });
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
export function entreeDansEtape(e: EvenementDePersonne): TypeRattrapage | null {
  if (!e.nouvelle) return null;
  const apres = definitionEtape(e.nouvelle).valeur;
  const avant = e.ancienne ? definitionEtape(e.ancienne).valeur : null;
  if (apres === avant) return null;
  if (apres === "en_discussion") return "inscription_terminee";
  if (apres === "visite_planifiee") return "rendez_vous";
  return null;
}
