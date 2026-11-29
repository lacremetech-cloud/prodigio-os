"use server";

import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireCrmSession } from "@/modules/crm/auth/session";
import { canPiloter } from "@/modules/crm/auth/roles";
import { conversionInscriptionTerminee, conversionRendezVous } from "./conversions";
import { lireCandidatsAuRattrapage, type CandidatAffiche } from "./rattrapage-lecture";

/**
 * Le rattrapage des conversions des 7 derniers jours, en DEUX gestes séparés,
 * réservés à l'administrateur :
 *  1. l'aperçu : ce qui partirait, sans rien envoyer ;
 *  2. l'envoi : seulement avec la confirmation explicite, et seulement si la
 *     liste n'a pas changé depuis l'aperçu (sinon, on le dit et on refait
 *     l'aperçu). Le serveur recalcule tout : il ne croit pas la liste du
 *     navigateur.
 * L'envoi passe par les fonctions ordinaires : production seulement, une
 * conversion déjà partie ne repart pas, tout s'écrit au journal.
 */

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
  if (lu.candidats.length !== parsed.data.nombre) {
    return {
      ok: false,
      error: `La liste a changé depuis l'aperçu (${lu.candidats.length} au lieu de ${parsed.data.nombre}). Rien n'a été envoyé : refaites l'aperçu.`,
    };
  }

  let envoyees = 0;
  const nonEnvoyees: Record<string, number> = {};
  for (const c of lu.candidats) {
    const at = new Date(c.le);
    const res =
      c.eventName === "CompleteRegistration"
        ? await conversionInscriptionTerminee(supabase, c.interestId, at)
        : await conversionRendezVous(supabase, c.interestId, at);
    if (res.sent) envoyees += 1;
    else nonEnvoyees[res.reason] = (nonEnvoyees[res.reason] ?? 0) + 1;
  }
  return { ok: true, envoyees, nonEnvoyees };
}
