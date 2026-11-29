import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { toutLire } from "@/modules/pilotage/lecture-complete";
import {
  candidatsAuRattrapage,
  entreeDansEtape,
  FENETRE_RATTRAPAGE_MS,
  identifiantDuFait,
  type CandidatRattrapage,
  type EvenementDePersonne,
  type FaitARattraper,
} from "./rattrapage";

/**
 * CE QUI PARTIRAIT, LU EN BASE avec les droits de l'administrateur (journal
 * d'audit, tâches, demandes ; « déjà partie ? » par la fonction dédiée, car le
 * journal des envois ne se lit par aucun client). Rien n'est écrit, rien n'est
 * envoyé.
 * Aucune donnée personnelle ne sort : l'écran ne reçoit que le type, la date
 * et le bien.
 */

export interface CandidatAffiche {
  eventName: CandidatRattrapage["eventName"];
  le: string;
  bien: string | null;
}

export type LectureRattrapage = { etat: "ok"; candidats: CandidatRattrapage[]; affiches: CandidatAffiche[] } | { etat: "erreur" };

type Json = Record<string, unknown> | null;

const texte = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export async function lireCandidatsAuRattrapage(supabase: SupabaseClient, maintenant: Date): Promise<LectureRattrapage> {
  const depuis = new Date(maintenant.getTime() - FENETRE_RATTRAPAGE_MS).toISOString();
  try {
    const [evenements, visites] = await Promise.all([
      toutLire<{ id: string; entity_id: string; created_at: string; old_value: Json; new_value: Json }>(
        (a, z) =>
          supabase
            .from("audit_events")
            .select("id, entity_id, created_at, old_value, new_value")
            .eq("entity_type", "buyer_profile")
            .gte("created_at", depuis)
            .order("created_at")
            .order("id")
            .range(a, z),
        "rattrapage, journal d'audit",
      ),
      toutLire<{ id: string; interest_id: string | null; created_at: string }>(
        (a, z) =>
          supabase
            .from("tasks")
            .select("id, interest_id, created_at")
            .eq("kind", "visite")
            .gte("created_at", depuis)
            .not("interest_id", "is", null)
            .order("created_at")
            .order("id")
            .range(a, z),
        "rattrapage, visites",
      ),
    ]);

    // Les entrées réelles en discussion ou en visite planifiée.
    const entrees: (EvenementDePersonne & { type: NonNullable<ReturnType<typeof entreeDansEtape>> })[] = [];
    for (const ev of evenements) {
      const e: EvenementDePersonne = {
        personne: ev.entity_id,
        le: ev.created_at,
        ancienne: texte(ev.old_value?.stage),
        nouvelle: texte(ev.new_value?.stage),
        interestId: texte(ev.new_value?.interest_id),
      };
      const type = entreeDansEtape(e);
      if (type) entrees.push({ ...e, type });
    }

    // Sans demande notée (« Général », Kanban) : la demande la plus récente de
    // la personne au moment du fait — la règle de l'envoi ordinaire.
    const sansDemande = [...new Set(entrees.filter((e) => !e.interestId).map((e) => e.personne))];
    const demandesParPersonne = new Map<string, { id: string; created_at: string }[]>();
    if (sansDemande.length > 0) {
      const demandes = await toutLire<{ id: string; buyer_profile_id: string; created_at: string }>(
        (a, z) =>
          supabase
            .from("buyer_interests")
            .select("id, buyer_profile_id, created_at")
            .in("buyer_profile_id", sansDemande)
            .order("created_at")
            .order("id")
            .range(a, z),
        "rattrapage, demandes des personnes",
      );
      for (const d of demandes) {
        demandesParPersonne.set(d.buyer_profile_id, [...(demandesParPersonne.get(d.buyer_profile_id) ?? []), d]);
      }
    }
    const demandeAuMoment = (personne: string, le: string): string | null => {
      const liste = demandesParPersonne.get(personne) ?? [];
      const avant = liste.filter((d) => d.created_at <= le);
      return (avant.at(-1) ?? liste.at(-1))?.id ?? null;
    };

    const faits: FaitARattraper[] = [];
    for (const e of entrees) {
      const interestId = e.interestId ?? demandeAuMoment(e.personne, e.le);
      if (interestId) faits.push({ type: e.type, interestId, le: e.le });
    }
    for (const v of visites) {
      if (v.interest_id) faits.push({ type: "rendez_vous", interestId: v.interest_id, le: v.created_at });
    }

    /* Ce qui est déjà parti, quelle que soit sa date. Le journal des envois
       n'est lisible par AUCUN client (pas de droit de lecture de table, relevé
       en production le 29/11/2026) : on le demande, identifiant par
       identifiant, à la fonction qui ne rend qu'un booléen. Une réponse
       impossible arrête tout : un aperçu qui montrerait des conversions déjà
       parties pousserait à les renvoyer. Le volume est minuscule (quelques
       faits sur une semaine). */
    const identifiants = [...new Set(faits.map(identifiantDuFait))];
    const dejaEnvoyes = new Set<string>();
    for (const id of identifiants) {
      const { data, error } = await supabase.rpc("crm_meta_conversion_deja_envoyee", { p_event_id: id });
      if (error) throw new Error("question « déjà partie ? » sans réponse");
      if (data === true) dejaEnvoyes.add(id);
    }

    const candidats = candidatsAuRattrapage(faits, dejaEnvoyes, maintenant);

    // Pour l'écran : le bien, rien d'autre.
    const biens = new Map<string, string | null>();
    const ids = [...new Set(candidats.map((c) => c.interestId))];
    if (ids.length > 0) {
      const { data, error } = await supabase
        .from("buyer_interests")
        .select("id, properties(commercial_title, project_name)")
        .in("id", ids);
      if (error) throw error;
      for (const d of (data ?? []) as unknown as {
        id: string;
        properties: { commercial_title: string | null; project_name: string | null } | null;
      }[]) {
        biens.set(d.id, d.properties?.commercial_title || d.properties?.project_name || null);
      }
    }

    return {
      etat: "ok",
      candidats,
      affiches: candidats.map((c) => ({ eventName: c.eventName, le: c.le, bien: biens.get(c.interestId) ?? null })),
    };
  } catch (cause) {
    console.error("rattrapage des conversions : lecture impossible", {
      erreur: cause instanceof Error ? cause.name : "inconnue",
    });
    return { etat: "erreur" };
  }
}
