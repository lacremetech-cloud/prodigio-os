import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { modeNouveauxSignaux } from "@/config";
import { toutLire } from "@/modules/pilotage/lecture-complete";
import {
  candidatsAuRattrapage,
  demandeDuFait,
  estSignalDuCrm,
  faitsDeLaLigne,
  FENETRE_RATTRAPAGE_MS,
  identifiantDuFait,
  toujoursQualifiee,
  type CandidatRattrapage,
  type DemandeDeLaPersonne,
  type FaitARattraper,
  type FaitDeLaPersonne,
} from "./rattrapage";

/**
 * CE QUI PARTIRAIT, LU EN BASE avec les droits de l'administrateur (journal
 * d'audit, tâches, demandes, qualification actuelle des personnes ; « déjà
 * partie ? » par la fonction dédiée, car le journal des envois ne se lit par
 * aucun client). Rien n'est écrit, rien n'est envoyé.
 * Aucune donnée personnelle ne sort : l'écran ne reçoit que le type, la date
 * et le bien. Le montant d'une offre, lu avec sa ligne d'audit, ne sort pas
 * d'ici.
 */

export interface CandidatAffiche {
  eventName: CandidatRattrapage["eventName"];
  le: string;
  bien: string | null;
  /** Faux pour un signal du CRM dont l'interrupteur est en essai : affiché, jamais envoyé. */
  partira: boolean;
}

export interface CandidatLu extends CandidatRattrapage {
  partira: boolean;
}

export type LectureRattrapage = { etat: "ok"; candidats: CandidatLu[]; affiches: CandidatAffiche[] } | { etat: "erreur" };

type Json = Record<string, unknown> | null;

const texte = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export async function lireCandidatsAuRattrapage(supabase: SupabaseClient, maintenant: Date): Promise<LectureRattrapage> {
  const depuis = new Date(maintenant.getTime() - FENETRE_RATTRAPAGE_MS).toISOString();
  try {
    const [evenements, visites] = await Promise.all([
      toutLire<{ id: string; entity_id: string; created_at: string; event_type: string | null; old_value: Json; new_value: Json }>(
        (a, z) =>
          supabase
            .from("audit_events")
            .select("id, entity_id, created_at, event_type, old_value, new_value")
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

    // Les faits du journal d'audit, avec les règles de l'envoi ordinaire.
    const faitsDesPersonnes: FaitDeLaPersonne[] = evenements.flatMap((ev) =>
      faitsDeLaLigne({
        personne: ev.entity_id,
        le: ev.created_at,
        eventType: ev.event_type,
        ancienneEtape: texte(ev.old_value?.stage),
        nouvelleEtape: texte(ev.new_value?.stage),
        ancienneQualification: texte(ev.old_value?.qualification),
        nouvelleQualification: texte(ev.new_value?.qualification),
        ancienStatut: texte(ev.old_value?.status),
        nouveauStatut: texte(ev.new_value?.status),
        interestId: texte(ev.new_value?.interest_id),
        propertyId: texte(ev.new_value?.property_id),
      }),
    );

    // Les demandes des personnes dont un fait n'a pas de demande notée.
    const aRattacher = [...new Set(faitsDesPersonnes.filter((f) => !f.interestId).map((f) => f.personne))];
    const demandesParPersonne = new Map<string, DemandeDeLaPersonne[]>();
    if (aRattacher.length > 0) {
      const demandes = await toutLire<DemandeDeLaPersonne & { buyer_profile_id: string }>(
        (a, z) =>
          supabase
            .from("buyer_interests")
            .select("id, buyer_profile_id, created_at, property_id")
            .in("buyer_profile_id", aRattacher)
            .order("created_at")
            .order("id")
            .range(a, z),
        "rattrapage, demandes des personnes",
      );
      for (const d of demandes) {
        demandesParPersonne.set(d.buyer_profile_id, [...(demandesParPersonne.get(d.buyer_profile_id) ?? []), d]);
      }
    }

    const faits: FaitARattraper[] = [];
    for (const f of faitsDesPersonnes) {
      const interestId = demandeDuFait(f, demandesParPersonne.get(f.personne) ?? []);
      if (interestId) faits.push({ type: f.type, interestId, le: f.le, personne: f.personne, source: f.source ?? undefined });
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

    let candidats = candidatsAuRattrapage(faits, dejaEnvoyes, maintenant);

    /* Un « qualifié » ne se rattrape que si la personne l'est encore, selon le
       champ qui a porté le fait : l'équipe a pu revenir sur sa décision
       depuis, et Meta apprendrait d'un signal qu'elle a retiré. Une personne
       illisible n'est pas rattrapée. */
    const aVerifier = [
      ...new Set(candidats.filter((c) => c.eventName === "LeadQualifie" && c.personne).map((c) => c.personne!)),
    ];
    if (aVerifier.length > 0) {
      const { data, error } = await supabase
        .from("buyer_profiles")
        .select("id, qualification, qualification_status")
        .in("id", aVerifier);
      if (error) throw error;
      const profils = new Map(
        ((data ?? []) as { id: string; qualification: string | null; qualification_status: string | null }[]).map((p) => [
          p.id,
          p,
        ]),
      );
      candidats = candidats.filter((c) => {
        if (c.eventName !== "LeadQualifie") return true;
        const profil = c.personne ? profils.get(c.personne) : undefined;
        return profil != null && toujoursQualifiee(profil, c.source);
      });
    }

    // Les signaux du CRM ne partent que si leur interrupteur est sur « envoi ».
    const signauxEnEnvoi = modeNouveauxSignaux() === "envoi";
    const lus: CandidatLu[] = candidats.map((c) => ({ ...c, partira: !estSignalDuCrm(c.eventName) || signauxEnEnvoi }));

    // Pour l'écran : le bien, rien d'autre.
    const biens = new Map<string, string | null>();
    const ids = [...new Set(lus.map((c) => c.interestId))];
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
      candidats: lus,
      affiches: lus.map((c) => ({
        eventName: c.eventName,
        le: c.le,
        bien: biens.get(c.interestId) ?? null,
        partira: c.partira,
      })),
    };
  } catch (cause) {
    console.error("rattrapage des conversions : lecture impossible", {
      erreur: cause instanceof Error ? cause.name : "inconnue",
    });
    return { etat: "erreur" };
  }
}
