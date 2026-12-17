import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { toutesLesLignes } from "@/lib/supabase/pages";
import { contactsFictifs } from "@/modules/crm/demonstration";
import { contactsMasques } from "@/modules/crm/auth/coordonnees";
import { coordonneesMasqueesDepuis } from "@/modules/crm/auth/coordonnees.server";
import { modeDemonstrationActif } from "@/modules/crm/demonstration.server";
import { getMembersMap, memberDisplayName } from "@/modules/crm/data/queries";
import type { ContactRow } from "@/lib/supabase/types";
import {
  aReveiller,
  compteursReveil,
  horizonAPreciser,
  TITRE_RELANCE,
  type CompteursReveil,
  type LigneReveil,
} from "./reveil";

/**
 * LE VIVIER QUI REMONTE AU BON MOMENT.
 *
 * Un acquéreur qui dit « dans six mois » n'est pas un acquéreur perdu : c'est
 * un acquéreur à rappeler dans six mois. Sans cette liste, il n'est rappelé
 * que si quelqu'un se souvient de lui — c'est-à-dire s'il a marqué les
 * esprits, pas s'il est prêt à acheter.
 *
 * L'échéance est calculée en base (`crm_reveil_echeance`) à partir de
 * l'horizon daté, jamais ici : deux calculs donneraient deux listes.
 *
 * Ce module ne décide rien. Il rassemble les lignes et délègue le tri, les
 * compteurs et le « pourquoi maintenant » au module neutre `reveil.ts`, qui
 * est testé.
 */

/** Plafond de lecture, comme les autres listes du CRM. */
const PLAFOND = 20_000;

/**
 * Combien de dossiers « horizon à préciser » l'écran montre au plus.
 *
 * Ils sont 578 aujourd'hui. Les afficher tous ferait une liste que personne
 * ne descend, et une page de plusieurs centaines de kilo-octets. On montre les
 * plus anciennement contactés — ceux dont l'information s'est perdue depuis le
 * plus longtemps — et on annonce le total.
 */
export const MAX_A_PRECISER = 100;


export interface TableauReveil {
  /** Le jour de référence, décidé par le serveur. */
  jour: string;
  /** À rappeler maintenant : échéance dépassée ou dans le mois. */
  aRappeler: LigneReveil[];
  /** Horizon inconnu alors qu'on a déjà parlé à la personne. */
  aPreciser: LigneReveil[];
  /** Combien ils sont en tout, avant le plafond d'affichage. */
  aPreciserTotal: number;
  compteurs: CompteursReveil;
}

interface ResumeActivite {
  buyer_profile_id: string;
  last_call_at: string | null;
  last_note_at: string | null;
}

export async function chargerTableauReveil(): Promise<TableauReveil> {
  const supabase = await createSupabaseServerClient();

  const [
    { data: profiles },
    { data: contacts },
    { data: criteres },
    { data: affectations },
    { data: taches },
    { data: provenances },
    { data: activites },
    membres,
  ] = await Promise.all([
    /* Les fiches ARCHIVÉES sortent de cette liste comme de toutes les autres :
       on ne rappelle pas un doublon ni un mauvais numéro. */
    toutesLesLignes<{ id: string; contact_id: string; created_at: string }>(
      (de, a) =>
        supabase
          .from("buyer_profiles")
          .select("id, contact_id, created_at")
          .is("archive_le", null)
          .order("id")
          .range(de, a),
      PLAFOND,
    ),
    toutesLesLignes<ContactRow>(
      (de, a) => supabase.from("contacts").select("*").order("id").range(de, a),
      PLAFOND,
    ),
    toutesLesLignes<{
      buyer_profile_id: string;
      reveil_le: string | null;
      horizon_tranche: string | null;
      horizon_date: string | null;
      locations: string[] | null;
      budget_min_cents: number | null;
      budget_max_cents: number | null;
    }>(
      (de, a) =>
        supabase
          .from("buyer_search_criteria")
          .select(
            "buyer_profile_id, reveil_le, horizon_tranche, horizon_date, locations, budget_min_cents, budget_max_cents",
          )
          .order("buyer_profile_id")
          .range(de, a),
      PLAFOND,
    ),
    toutesLesLignes<{ buyer_profile_id: string; user_id: string }>(
      (de, a) =>
        supabase
          .from("buyer_assignments")
          .select("buyer_profile_id, user_id, released_at")
          .is("released_at", null)
          .order("buyer_profile_id")
          .order("user_id")
          .range(de, a),
      PLAFOND,
    ),
    /* La tâche de relance est reconnue à son titre figé, celui que la base
       écrit : c'est ce qui rend `crm_buyer_reveil_tache` idempotente, et c'est
       la même clé qui sert ici à ne pas reproposer un bouton déjà cliqué. */
    toutesLesLignes<{ buyer_profile_id: string | null }>(
      (de, a) =>
        supabase
          .from("tasks")
          .select("buyer_profile_id")
          .not("buyer_profile_id", "is", null)
          .eq("status", "a_faire")
          .eq("title", TITRE_RELANCE)
          /* Deux clés d'ordre : `toutesLesLignes` lit page par page, et un
             ordre non unique laisserait deux pages se chevaucher. Il ne
             devrait y avoir qu'une tâche de relance ouverte par dossier, mais
             la pagination ne doit pas dépendre de cette hypothèse. */
          .order("buyer_profile_id")
          .order("id")
          .range(de, a),
      PLAFOND,
    ),
    /* D'OÙ VIENT LA ZONE. 1 715 fiches portaient un lieu qui n'était que la
       trace du bien cliqué : l'écran dirait « cherche à Font-Romeu » de
       quelqu'un qui n'a jamais dit chercher à Font-Romeu. On ne retient donc
       la zone que si quelqu'un l'a dite. */
    toutesLesLignes<{ buyer_profile_id: string; origine: string }>(
      (de, a) =>
        supabase
          .from("buyer_criteria_sources")
          .select("buyer_profile_id, origine")
          .eq("champ", "zones")
          /* `buyer_criteria_sources` n'a pas d'`id` : sa clé est
             (dossier, champ), et c'est elle qui ordonne. */
          .order("buyer_profile_id")
          .order("champ")
          .range(de, a),
      PLAFOND,
    ),
    /* Dernier appel et dernière note, agrégés EN BASE par la vue. Rapatrier
       toutes les activités ferait grossir la charge avec le nombre d'appels
       passés, pour afficher une date. */
    toutesLesLignes<ResumeActivite>(
      (de, a) =>
        supabase
          .from("crm_buyer_profile_activity")
          .select("buyer_profile_id, last_call_at, last_note_at")
          .order("buyer_profile_id")
          .range(de, a),
      PLAFOND,
    ),
    getMembersMap(),
  ]);

  const jour = new Date().toISOString().slice(0, 10);

  /* MODE DÉMONSTRATION : la substitution a lieu ICI, à la source, comme dans
     `loadBuyerList`. Un écran de plus ne doit pas être un trou de plus. */
  const enDemonstration = await modeDemonstrationActif();
  /* LE MASQUAGE PAR DATE, LUI AUSSI A LA SOURCE.
     Le jour du dossier ne vit pas sur `contacts` : la table ignore les
     dossiers, c'est `buyer_profiles.contact_id` qui les relie. On passe donc
     la correspondance. Un contact porteur de plusieurs dossiers retient le
     PLUS ANCIEN : si la personne etait deja suivie avant la bascule, un
     nouveau clic de sa part ne doit pas faire disparaitre un travail en
     cours. */
  const jourDuDossierParContact = new Map<string, string | null>();
  for (const p of (profiles ?? []) as { contact_id: string; created_at: string }[]) {
    const connu = jourDuDossierParContact.get(p.contact_id);
    if (connu === undefined || (p.created_at ?? "") < (connu ?? "")) {
      jourDuDossierParContact.set(p.contact_id, p.created_at ?? null);
    }
  }
  const masqueesDepuis = await coordonneesMasqueesDepuis();
  const contactById = new Map(
    contactsMasques(
      contactsFictifs((contacts ?? []) as ContactRow[], enDemonstration),
      masqueesDepuis,
      jourDuDossierParContact,
    ).map((c) => [c.id, c]),
  );

  const critereParProfil = new Map((criteres ?? []).map((c) => [c.buyer_profile_id, c]));
  const activiteParProfil = new Map((activites ?? []).map((a) => [a.buyer_profile_id, a]));
  const tachePosee = new Set((taches ?? []).map((t) => t.buyer_profile_id).filter(Boolean));

  /* Une zone est fiable dès qu'UNE provenance fiable existe pour le groupe
     « zones » : c'est quelqu'un qui l'a dite, au formulaire ou au téléphone. */
  const zoneFiable = new Set(
    (provenances ?? [])
      .filter((p) => p.origine === "formulaire" || p.origine === "appel")
      .map((p) => p.buyer_profile_id),
  );

  const responsablesParProfil = new Map<string, string[]>();
  for (const a of affectations ?? []) {
    const liste = responsablesParProfil.get(a.buyer_profile_id) ?? [];
    liste.push(memberDisplayName(a.user_id, membres));
    responsablesParProfil.set(a.buyer_profile_id, liste);
  }

  const lignes: LigneReveil[] = (profiles ?? []).map((p) => {
    const c = contactById.get(p.contact_id);
    const nom = [c?.first_name, c?.last_name].filter(Boolean).join(" ").trim();
    const critere = critereParProfil.get(p.id);
    const activite = activiteParProfil.get(p.id);
    /* Le dernier échange, tous canaux confondus : la question posée est « à
       qui a-t-on déjà parlé », pas « qui a-t-on appelé ». */
    const echanges = [activite?.last_call_at, activite?.last_note_at].filter(
      (d): d is string => typeof d === "string",
    );

    return {
      buyerProfileId: p.id,
      /* Une fiche sans nom lisible reste identifiable : sinon la ligne serait
         vide et on ne saurait pas qui rappeler. */
      nom: nom || c?.company_name || c?.email || "Contact sans nom",
      reveilLe: critere?.reveil_le ?? null,
      horizonTranche: critere?.horizon_tranche ?? null,
      horizonDate: critere?.horizon_date ?? null,
      locations: zoneFiable.has(p.id) ? (critere?.locations ?? []) : [],
      zoneFiable: zoneFiable.has(p.id),
      budgetMinCents: critere?.budget_min_cents ?? null,
      budgetMaxCents: critere?.budget_max_cents ?? null,
      responsables: responsablesParProfil.get(p.id) ?? [],
      dernierEchange: echanges.length > 0 ? echanges.sort().at(-1)! : null,
      tachePosee: tachePosee.has(p.id),
    };
  });

  const aPreciserTous = horizonAPreciser(lignes);

  return {
    jour,
    aRappeler: aReveiller(lignes, jour),
    aPreciser: aPreciserTous.slice(0, MAX_A_PRECISER),
    aPreciserTotal: aPreciserTous.length,
    compteurs: compteursReveil(lignes, jour),
  };
}
