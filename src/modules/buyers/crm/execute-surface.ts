/**
 * Surface **EXECUTE** du CRM Acquéreurs : classification explicite et
 * intentionnelle de chaque fonction SQL du module.
 *
 * Ce fichier n'est pas de la documentation décorative : il est **vérifié par un
 * test** (`execute-surface.test.ts`) qui relit les migrations SQL et refuse
 * toute divergence. Un helper interne ne peut donc pas acquérir silencieusement
 * `EXECUTE` pour `authenticated` au détour d'une future migration.
 *
 * Convention appliquée (voir docs/20 § surface EXECUTE) :
 *   1. `REVOKE ALL` sur chaque nouvelle fonction (`public`, `anon`,
 *      `authenticated`) — ne jamais se reposer sur les privilèges par défaut,
 *      car Supabase accorde `EXECUTE` par défaut aux rôles du schéma `public` ;
 *   2. `GRANT EXECUTE` explicite aux seuls rôles réellement nécessaires.
 */

/** Catégories de la surface d'exécution. */
export type ExecuteCategory =
  /** 1. Point d'entrée public anonyme (funnel). */
  | "point_entree_public"
  /** 2. Action CRM destinée aux utilisateurs authentifiés. */
  | "action_crm_authentifiee"
  /** 3. Helper interne, appelé uniquement par une autre fonction SECURITY DEFINER. */
  | "helper_interne"
  /** 4. Helper requis DIRECTEMENT par une politique RLS. */
  | "helper_rls";

export interface ExecuteSurfaceEntry {
  /** Signature d'identité exacte, telle que renvoyée par `pg_proc`. */
  signature: string;
  category: ExecuteCategory;
  /** Rôles devant disposer de `EXECUTE` (hors `postgres` / `service_role`). */
  grants: readonly ("anon" | "authenticated")[];
  /** Appelants connus — sert de justification à la catégorie. */
  callers: string;
}

/**
 * Les 21 fonctions SQL du module CRM Acquéreurs, classées : les 17 créées par
 * `buyers_crm_v1`, plus `crm_buyer_interest_set_status` héritée de la migration
 * de l'expérience publique du bien.
 *
 * ⚠️ `crm_buyer_profile_access` est le SEUL helper appelé directement par les
 * politiques RLS. L'expression d'une politique est évaluée avec les privilèges
 * du rôle appelant : lui retirer `EXECUTE` casse la lecture autorisée (vérifié
 * par un test contrefactuel en base). Il conserve donc `authenticated`.
 */
export const BUYER_EXECUTE_SURFACE: readonly ExecuteSurfaceEntry[] = [
  // --- 1. Point d'entrée public ---------------------------------------------
  {
    signature: "submit_buyer_interest(jsonb)",
    category: "point_entree_public",
    grants: ["anon", "authenticated"],
    callers: "Funnel Acquéreur public (action serveur Next).",
  },

  // --- 2. Actions CRM authentifiées -----------------------------------------
  ...([
    ["crm_buyer_set_stage(uuid, text)", "Kanban et fiche acquéreur"],
    ["crm_buyer_qualify(uuid, text, text)", "Fiche acquéreur — qualification humaine"],
    ["crm_buyer_assign(uuid, uuid, text)", "Fiche acquéreur — affectation"],
    ["crm_buyer_unassign(uuid, uuid)", "Fiche acquéreur — retrait d'affectation"],
    [
      "crm_buyer_upsert_criteria(uuid, text[], text[], bigint, bigint, text, text, text, text, text)",
      "Fiche acquéreur — critères de recherche",
    ],
    ["crm_buyer_record_offer(uuid, uuid, bigint, text)", "Fiche acquéreur — action offre"],
    ["crm_buyer_record_outcome(uuid, text, text)", "Fiche acquéreur — résultat commercial"],
    ["crm_buyer_reopen(uuid, text)", "Fiche acquéreur — réouverture"],
    ["crm_buyer_log_activity(uuid, text, text, text, timestamp with time zone)", "Fiche acquéreur — activités"],
    ["crm_buyer_create_task(uuid, text, text, timestamp with time zone, uuid)", "Fiche acquéreur — tâches"],
    ["crm_buyer_set_task_status(uuid, text)", "Fiche acquéreur et écran Tâches"],
    [
      "crm_buyer_update_task(uuid, text, timestamp with time zone, uuid, boolean)",
      "Fiche acquéreur — correction d'une tâche ouverte",
    ],
    ["crm_buyer_property_matches(uuid, integer)", "Fiche acquéreur — biens suggérés"],
    ["crm_buyer_interest_set_status(uuid, text)", "Fabrique de biens — réception des intérêts"],
    /* Les deux seules actions du module réservées au rôle `administrateur`
       SEUL. `authenticated` leur est accordé parce que PostgreSQL n'a pas de
       rôle « administrateur » : la porte est DANS la fonction
       (`crm_has_role('administrateur')`), et c'est elle qui refuse un manager,
       un setter ou un commercial. Le GRANT dit « un utilisateur connecté peut
       frapper à la porte », pas « peut entrer ». */
    /* Corriger un budget mal déclaré. Porte ordinaire du traitement
       (`crm_buyer_can_operate`), commerciaux compris : c'est au téléphone
       qu'on s'aperçoit que la case est fausse. N'écrase jamais la
       déclaration — voir la migration `20261102100000`. */
    ["crm_buyer_set_budget(uuid, text, text)", "Fiche acquéreur — correction du budget"],
    ["crm_buyer_archive(uuid, text)", "Fiche acquéreur — archivage (administrateur)"],
    ["crm_buyer_desarchive(uuid)", "Fiche acquéreur — rétablissement (administrateur)"],
    /* CONFIER UN ACQUÉREUR À UNE AGENCE PARTENAIRE, et suivre ce qu'il en
       advient. Porte ordinaire du traitement (`crm_buyer_can_operate`),
       commerciaux compris : c'est celui qui a la personne au téléphone qui
       décide de la confier. */
    [
      "crm_buyer_transmettre(uuid, uuid, text, uuid, date)",
      "Fiche acquéreur — transmission à un partenaire",
    ],
    [
      "crm_buyer_transmission_retour(uuid, text, text, date)",
      "Fiche acquéreur — retour du partenaire",
    ],
    [
      "crm_buyer_transmission_annuler(uuid, text)",
      "Fiche acquéreur — annulation d'une transmission",
    ],
    /* Activer ou suspendre une agence partenaire. Administrateur SEUL : la
       porte est DANS la fonction (`crm_require_role('administrateur')`), le
       GRANT dit seulement qu'un utilisateur connecté peut y frapper. */
    [
      "crm_partenaire_statut(uuid, text)",
      "Écran Partenaires — activer ou suspendre (administrateur)",
    ],
    /* LA FICHE DE RECHERCHE, et ce qui la fait remonter au bon moment.
       Porte ordinaire du traitement, commerciaux compris : c'est pendant
       l'appel qu'on apprend la zone, le budget et l'échéance, et c'est
       l'appelant qui les note.

       `crm_buyer_criteres_enregistrer` écrit PAR PATCH : elle ne touche que
       les champs transmis, pour qu'un commercial qui note le budget
       n'efface pas la zone qu'un autre venait d'ajouter.

       `crm_tag_recherche_ajouter` enrichit la liste commune des critères
       depuis l'interface — sans elle, « vue mer » et « vue-mer » ne se
       croiseraient jamais avec un bien. Interdite au seul
       `partenaire_lecture`.

       `crm_buyer_reveil_tache` pose la relance à l'échéance de l'horizon.
       Idempotente : deux clics ne font pas deux tâches. */
    [
      "crm_buyer_criteres_enregistrer(uuid, jsonb, text)",
      "Fiche acquéreur — fiche de recherche (écriture par patch)",
    ],
    [
      "crm_tag_recherche_ajouter(text, text)",
      "Fiche de recherche — ajouter un critère à la liste commune",
    ],
    [
      "crm_buyer_reveil_tache(uuid, uuid)",
      "Écran À réveiller et fiche acquéreur — poser la relance d'horizon",
    ],
  ] as const).map(
    ([signature, callers]): ExecuteSurfaceEntry => ({
      signature,
      category: "action_crm_authentifiee",
      grants: ["authenticated"],
      callers,
    }),
  ),

  // --- 3. Helpers internes (aucun droit public/anon/authenticated) ----------
  {
    signature: "buyer_attach_interest(uuid)",
    category: "helper_interne",
    grants: [],
    callers: "submit_buyer_interest (SECURITY DEFINER) uniquement.",
  },
  {
    signature: "buyer_band_bounds(text)",
    category: "helper_interne",
    grants: [],
    callers: "buyer_attach_interest (SECURITY DEFINER) uniquement.",
  },
  {
    signature: "crm_buyer_can_operate(uuid)",
    category: "helper_interne",
    grants: [],
    callers:
      "crm_buyer_create_task, crm_buyer_log_activity, crm_buyer_qualify, crm_buyer_record_offer, crm_buyer_set_stage, crm_buyer_set_task_status, crm_buyer_update_task, crm_buyer_upsert_criteria (toutes SECURITY DEFINER).",
  },

  // --- 4. Helper requis par les politiques RLS ------------------------------
  {
    signature: "crm_buyer_profile_access(uuid)",
    category: "helper_rls",
    grants: ["authenticated"],
    callers:
      "Politiques RLS buyer_profiles_read, buyer_search_criteria_read, buyer_assignments_read, buyer_interests_profile_read, tasks_crm_read, activities_crm_read — évaluées avec les privilèges du rôle appelant.",
  },
] as const;

/** Nom de fonction extrait d'une signature d'identité. */
export function functionName(signature: string): string {
  const i = signature.indexOf("(");
  return i === -1 ? signature : signature.slice(0, i);
}

/** Fonctions ne devant JAMAIS être exécutables par `authenticated`. */
export const INTERNAL_HELPERS: readonly string[] = BUYER_EXECUTE_SURFACE.filter(
  (e) => e.category === "helper_interne",
).map((e) => functionName(e.signature));

/** Fonctions devant rester exécutables par `anon` (points d'entrée publics). */
export const PUBLIC_ENTRY_POINTS: readonly string[] = BUYER_EXECUTE_SURFACE.filter((e) =>
  e.grants.includes("anon"),
).map((e) => functionName(e.signature));
