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
  | "helper_rls"
  /** 5. Vocabulaire ferme : une liste de valeurs ou une regle pure, aucune donnee. */
  | "vocabulaire_ferme"
  /** 6. Fonction de declencheur : PostgreSQL refuse tout appel direct. */
  | "declencheur_table"
  /** 7. Reprise de donnees, lancee a la main par le service, jamais par l'interface. */
  | "reprise_service_role";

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
 * TOUTES les fonctions SQL du module CRM Acquéreurs, classées — une par
 * signature d'identité, surcharges comprises. L'exhaustivité est elle-même
 * vérifiée par un test : il relit chaque `create function` des migrations dont
 * le nom appartient au module et refuse qu'une seule manque ici. Sans ce test,
 * l'inventaire s'était troué en silence — vingt-quatre fonctions nées après
 * `buyers_crm_v1` n'y figuraient pas, dont deux écritures devenues exécutables
 * par `anon`.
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
  /* Les trois autres portes que le visiteur anonyme pousse pour de bon : elles
     servent la page du formulaire AVANT qu'il dépose quoi que ce soit, et la
     brochure APRÈS. Elles sont appelées en RPC directe depuis le funnel, pas
     depuis une fonction `security definer` : leur `anon` est nécessaire.
     Chacune ne rend que ce que la page publique montre déjà — jamais le
     webhook ni une coordonnée. */
  {
    signature: "buyer_form_context(text)",
    category: "point_entree_public",
    grants: ["anon", "authenticated"],
    callers: "Funnel public — configuration de la page du bien (public-queries, en-têtes).",
  },
  {
    signature: "buyer_form_budget(text)",
    category: "point_entree_public",
    grants: ["anon", "authenticated"],
    callers: "Funnel public — tranches de budget proposées sur le formulaire.",
  },
  {
    signature: "buyer_form_brochure(text, uuid, text)",
    category: "point_entree_public",
    grants: ["anon", "authenticated"],
    callers: "Funnel public — lien de brochure rendu après le dépôt.",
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
    /* PRENDRE UN DOSSIER, LE RELÂCHER. Le setter se déclare sur le dossier
       qu'il appelle, pour que deux personnes ne téléphonent pas à la même. */
    ["crm_buyer_claim(uuid)", "Kanban et fiche acquéreur — prendre le dossier"],
    ["crm_buyer_release(uuid)", "Fiche acquéreur — relâcher le dossier pris"],
    /* L'ÉTAPE PAR BIEN. Un même acquéreur peut être à « visite » sur un chalet
       et à « nouveau » sur un autre : le stade vit sur l'intérêt, pas sur la
       personne. `crm_buyer_set_interest_stage` écrit cette étape-là. */
    [
      "crm_buyer_set_interest_stage(uuid, text)",
      "Kanban par bien et fiche acquéreur — étape d'un dossier sur un bien",
    ],
    /* LE COMPTE RENDU D'APPEL, en un seul geste : ce qui s'est dit, le stade,
       la qualification, la prochaine échéance. Les deux surcharges de
       `crm_buyer_enregistrer` coexistent — celle à douze paramètres délègue à
       celle à treize, qui prend en plus le bien concerné. On ne remplace pas
       la première : des appels en vol la nomment encore. */
    [
      "crm_buyer_record_treatment(uuid, text, text, text, text, text, text, timestamp with time zone, text, uuid)",
      "Fiche acquéreur — compte rendu d'appel (forme historique)",
    ],
    [
      "crm_buyer_enregistrer(uuid, text, timestamp with time zone, text, text, text, text, text, timestamp with time zone, text, uuid, uuid)",
      "Fiche acquéreur — compte rendu d'appel (12 paramètres, délègue à la suivante)",
    ],
    [
      "crm_buyer_enregistrer(uuid, uuid, text, timestamp with time zone, text, text, text, text, text, timestamp with time zone, text, uuid, uuid)",
      "Fiche acquéreur — compte rendu d'appel (13 paramètres, avec le bien)",
    ],
    /* LA CARTE DE LA DEMANDE : la seule LECTURE agrégée du module. Elle est
       `security invoker`, et non `definer` : elle lit les tables sous les
       politiques RLS de celui qui la demande, si bien qu'un commercial ne voit
       la demande que de ses dossiers à lui. */
    [
      "crm_carte_demande(uuid, date, date)",
      "Écran La carte de la demande — lecture agrégée, sous RLS de l'appelant",
    ],
  ] as const).map(
    ([signature, callers]): ExecuteSurfaceEntry => ({
      signature,
      category: "action_crm_authentifiee",
      grants: ["authenticated"],
      callers,
    }),
  ),

  // --- 2 bis. Les deux écritures qui avaient fui vers `anon` -----------------
  /* Elles ont été exécutables par un visiteur anonyme, et ce n'était pas un
     choix : `create or replace function` garde les droits quand la signature ne
     bouge pas, mais une signature différente crée une fonction NEUVE, qui
     repart des privilèges par défaut de Supabase — EXECUTE pour `public`, donc
     pour `anon`. Les deux ont gagné un paramètre en cours de route ; la
     surcharge d'origine de `crm_buyer_create_task`, à cinq paramètres, était
     restée fermée, ce qui montre que la révocation avait bien été écrite une
     fois, puis oubliée en ajoutant le bien.

     Refermées le 17/12/2026 (migrations `20261217140022` et `20261217140103`).
     Elles restent ici, dans leur propre section, pour que la prochaine personne
     qui ajoute un paramètre à une fonction du module lise d'abord ce qui est
     arrivé la dernière fois. */
  {
    signature: "crm_buyer_create_task(uuid, text, text, timestamp with time zone, uuid, uuid)",
    category: "action_crm_authentifiee",
    grants: ["authenticated"],
    callers: "Fiche acquéreur et écran Tâches — poser une tâche rattachée à un bien.",
  },
  {
    signature: "crm_buyer_update_task(uuid, text, timestamp with time zone, uuid, boolean)",
    category: "action_crm_authentifiee",
    grants: ["authenticated"],
    callers: "Fiche acquéreur — correction d'une tâche ouverte.",
  },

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

  // --- 5. Vocabulaires fermés -----------------------------------------------
  /* Des listes de valeurs et des règles pures : elles ne lisent aucune table et
     ne rendent que ce que le produit a décidé d'appeler les choses. Les
     contraintes `check` les LISENT, au lieu d'en garder une copie, pour qu'une
     valeur ajoutée au produit n'ait pas à être recopiée en deux endroits. */
  ...([
    ["crm_freins()", ["authenticated"], "Contrainte buyer_search_criteria_frein_connu ; fiche de recherche."],
    [
      "crm_frein_depuis_motif(text)",
      ["authenticated"],
      "crm_buyer_enregistrer (écarter un dossier laisse un mot qui se compte) et la reprise.",
    ],
    [
      "crm_criteres_origines()",
      ["authenticated"],
      "Contrainte buyer_criteria_sources_origine_check ; crm_buyer_criteres_enregistrer.",
    ],
    [
      "crm_origine_se_valide(text)",
      ["authenticated"],
      "Contrainte buyer_criteria_sources_deduit_non_valide ; crm_buyer_criteres_enregistrer.",
    ],
    /* Les trois suivantes ont gardé `anon` jusqu'au 17/12/2026, par le même
       accident de signature. Fermées depuis : un vocabulaire ne contient aucune
       donnée, mais un inventaire qui tolère trois exceptions n'apprend plus
       rien à celui qui le relit. */
    [
      "crm_criteres_champs()",
      ["authenticated"],
      "Contrainte buyer_criteria_sources_champ_check ; crm_buyer_criteres_enregistrer.",
    ],
    ["crm_horizon_tranches()", ["authenticated"], "Fiche de recherche — tranches d'horizon."],
    [
      "crm_reveil_echeance(text, date, date)",
      ["authenticated"],
      "Écran À réveiller — échéance calculée depuis l'horizon.",
    ],
  ] as const).map(
    ([signature, grants, callers]): ExecuteSurfaceEntry => ({
      signature,
      category: "vocabulaire_ferme",
      grants,
      callers,
    }),
  ),

  // --- 6. Fonctions de déclencheur ------------------------------------------
  /* Elles ne sont appelées par personne : un déclencheur les porte. PostgreSQL
     refuse tout appel direct (« trigger functions can only be called as
     triggers », vérifié en base), si bien que le privilège EXECUTE y est sans
     portée — d'où leur exclusion du calcul des portes publiques. */
  ...([
    [
      "buyer_rouvrir_si_archive()",
      ["anon", "authenticated"],
      "Déclencheur sur buyer_interests — rouvre un dossier archivé qui redonne signe de vie.",
    ],
    [
      "buyer_transmissions_partenaire_valide()",
      ["authenticated"],
      "Déclencheur sur buyer_transmissions — refuse une agence suspendue.",
    ],
    [
      "buyer_search_criteria_tags_valides()",
      [],
      "Déclencheur sur buyer_search_criteria — refuse un critère hors de la liste commune.",
    ],
  ] as const).map(
    ([signature, grants, callers]): ExecuteSurfaceEntry => ({
      signature,
      category: "declencheur_table",
      grants,
      callers,
    }),
  ),

  // --- 7. Reprises de données ------------------------------------------------
  /* Lancées à la main, une fois, par le service, et toujours après un essai à
     blanc. Ni `anon` ni `authenticated` : l'interface ne doit jamais pouvoir
     les déclencher, même par accident. */
  {
    signature: "crm_reprise_fiche_de_recherche(boolean)",
    category: "reprise_service_role",
    grants: [],
    callers: "Reprise manuelle (service_role) — remplit la fiche depuis ce qui était déjà écrit.",
  },
  {
    signature: "crm_reprise_freins(boolean)",
    category: "reprise_service_role",
    grants: [],
    callers: "Reprise manuelle (service_role) — déduit « ce qui bloque » des motifs écrits en clair.",
  },

  // --- 8. Helpers internes fermés le 17/12/2026 ------------------------------
  /* Trois helpers internes de plus. Ils avaient gardé `authenticated` par le
     même accident de signature ; vérifié avant de refermer qu'aucune vue,
     contrainte, politique, valeur par défaut ni index ne les nomme, et que
     toutes leurs appelantes sont `security definer`. Vérifié après : le funnel
     public appelle toujours `buyer_form_budget`, qui appelle
     `buyer_choice_bounds`, et rend bien ses tranches — à l'intérieur d'une
     fonction `security definer`, les privilèges vérifiés sont ceux du
     PROPRIÉTAIRE, pas ceux de l'appelant. */
  {
    signature: "crm_buyer_interest_rank(text)",
    category: "helper_interne",
    grants: [],
    callers: "crm_buyer_set_interest_stage, crm_buyer_sync_profile_stage (SECURITY DEFINER).",
  },
  {
    signature: "buyer_choice_bounds(text)",
    category: "helper_interne",
    grants: [],
    callers: "buyer_form_budget et submit_buyer_interest (SECURITY DEFINER).",
  },
  {
    signature: "crm_buyer_sync_profile_stage(uuid)",
    category: "helper_interne",
    grants: [],
    callers: "crm_buyer_set_interest_stage, crm_buyer_record_treatment, crm_buyer_enregistrer (SECURITY DEFINER).",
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

/**
 * Fonctions exécutables par `anon`, hors fonctions de déclencheur — celles-ci
 * sont exclues parce que PostgreSQL y refuse tout appel direct : leur privilège
 * EXECUTE ne donne accès à rien.
 *
 * La liste attendue est exactement `PORTES_PUBLIQUES` suivie de
 * `ANON_A_REVOQUER` : toute autre fonction qui gagnerait `anon` fait échouer le
 * test, y compris par le détour d'un changement de signature.
 */
export const PUBLIC_ENTRY_POINTS: readonly string[] = BUYER_EXECUTE_SURFACE.filter(
  (e) => e.grants.includes("anon") && e.category !== "declencheur_table",
).map((e) => functionName(e.signature));

/**
 * Les quatre portes que le visiteur anonyme pousse POUR DE BON : le dépôt, la
 * configuration de la page du bien, les tranches de budget, la brochure. Elles
 * sont appelées en RPC directe depuis le funnel public.
 */
export const PORTES_PUBLIQUES: readonly string[] = [
  "submit_buyer_interest",
  "buyer_form_context",
  "buyer_form_budget",
  "buyer_form_brochure",
];

/**
 * Ce qui aurait gagné `anon` par accident et resterait à fermer. **Vide depuis
 * le 17/12/2026** : les huit fonctions trouvées ouvertes ce jour-là ont été
 * refermées (migrations `20261217140022` et `20261217140103`).
 *
 * La liste reste là, et vide, pour une raison : elle n'est pas un oubli à
 * remplir mais une dette à solder. Y ajouter un nom oblige à écrire pourquoi
 * on s'en accommode, et un test refuse qu'elle dépasse ce qui a déjà été
 * constaté une fois.
 */
export const ANON_A_REVOQUER: readonly string[] = [];
