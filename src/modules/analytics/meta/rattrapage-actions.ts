"use server";

import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireCrmSession } from "@/modules/crm/auth/session";
import { canPiloter } from "@/modules/crm/auth/roles";
import type { MetaSendOutcome } from "./capi";
import { conversionInscriptionTerminee, conversionRendezVous } from "./conversions";
import type { EvenementRattrape } from "./rattrapage";
import { lireCandidatsAuRattrapage, type CandidatAffiche } from "./rattrapage-lecture";
import { signalContact, signalLeadQualifie, signalOffre } from "./signaux";

/**
 * Le rattrapage des conversions des 7 derniers jours, en DEUX gestes séparés,
 * réservés à l'administrateur :
 *  1. l'aperçu : ce qui partirait, sans rien envoyer ;
 *  2. l'envoi : seulement avec la confirmation explicite, et seulement si la
 *     liste n'a pas changé depuis l'aperçu (sinon, on le dit et on refait
 *     l'aperçu). Le serveur recalcule tout : il ne croit pas la liste du
 *     navigateur.
 * L'envoi passe par les fonctions ordinaires : production seulement, une
 * conversion déjà partie ne repart pas, tout s'écrit au journal. Un signal du
 * CRM dont l'interrupteur est en essai s'affiche, mais ne part jamais d'ici.
 */

/** Chaque conversion par sa fonction ordinaire, avec l'heure réelle du fait. */
const ENVOI: Record<EvenementRattrape, (s: SupabaseServer, interestId: string, at: Date) => Promise<MetaSendOutcome>> = {
  CompleteRegistration: conversionInscriptionTerminee,
  Schedule: conversionRendezVous,
  LeadQualifie: signalLeadQualifie,
  Contact: signalContact,
  SubmitApplication: signalOffre,
};

type SupabaseServer = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export type ResultatApercu = { ok: true; candidats: CandidatAffiche[] } | { ok: false; error: string };

export type ResultatEnvoi =
  | { ok: true; envoyees: number; nonEnvoyees: Record<string, number> }
  | { ok: false; error: string };

const REFUS = "Le rattrapage des conversions est réservé aux administrateurs.";

async function garde(): Promise<string | null> {
  const session = await requireCrmSession();
  return canPiloter(session.roles) ? null : REFUS;
}

export async function apercuRattrapageAction(): Promise<ResultatApercu> {
  const refus = await garde();
  if (refus) return { ok: false, error: refus };
  const supabase = await createSupabaseServerClient();
  const lu = await lireCandidatsAuRattrapage(supabase, new Date());
  if (lu.etat !== "ok") return { ok: false, error: "La liste n'a pas pu être lue. Rien n'a été envoyé." };
  return { ok: true, candidats: lu.affiches };
}

const envoiSchema = z.object({
  /** La case « feu vert de Victor », cochée. */
  confirmation: z.literal(true, { error: "Cochez la confirmation avant d'envoyer." }),
  /** Le nombre vu à l'aperçu : si la liste a changé depuis, on n'envoie rien. */
  nombre: z.number().int().nonnegative(),
});

export async function lancerRattrapageAction(input: unknown): Promise<ResultatEnvoi> {
  const refus = await garde();
  if (refus) return { ok: false, error: refus };
  const parsed = envoiSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Saisie invalide." };

  const supabase = await createSupabaseServerClient();
  const lu = await lireCandidatsAuRattrapage(supabase, new Date());
  if (lu.etat !== "ok") return { ok: false, error: "La liste n'a pas pu être relue. Rien n'a été envoyé." };
  // Seulement ce qui partira : un signal du CRM en essai ne part jamais d'ici.
  const aEnvoyer = lu.candidats.filter((c) => c.partira);
  if (aEnvoyer.length !== parsed.data.nombre) {
    return {
      ok: false,
      error: `La liste a changé depuis l'aperçu (${aEnvoyer.length} au lieu de ${parsed.data.nombre}). Rien n'a été envoyé : refaites l'aperçu.`,
    };
  }

  let envoyees = 0;
  const nonEnvoyees: Record<string, number> = {};
  for (const c of aEnvoyer) {
    const res = await ENVOI[c.eventName](supabase, c.interestId, new Date(c.le));
    if (res.sent) envoyees += 1;
    else nonEnvoyees[res.reason] = (nonEnvoyees[res.reason] ?? 0) + 1;
  }
  return { ok: true, envoyees, nonEnvoyees };
}
