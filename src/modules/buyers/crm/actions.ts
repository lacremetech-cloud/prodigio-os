"use server";

import { revalidatePath } from "next/cache";
import { messageUtilisateur as humanize } from "./erreurs";
import { after } from "next/server";
import { z } from "zod";
import {
  etape as definitionEtape,
  ETAPES_ACCEPTEES_EN_ECRITURE,
  FREINS_VALEURS,
} from "./vocabulaire";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/types";
import { requireCrmSession } from "@/modules/crm/auth/session";
import {
  canArchiveBuyer,
  canDecideMandate,
  canViewContactDetails,
} from "@/modules/crm/auth/roles";
import { loadBuyerList, toInboxRow, type BuyerInboxRow } from "./queries";
import { evaluateBuyerMove } from "./pipeline";
import { mettreEnFormeLaNote } from "./resume-ia";
import { lireLaNotePourLaFiche } from "./extraction-fiche.server";
import {
  propositionsDepuisExtrait,
  type Proposition,
} from "./extraction-fiche";
import { LONGUEUR_MAX_MATIERE } from "./gabarit-note";
import {
  conversionInscriptionTerminee,
  conversionRendezVous,
  manifestationLaPlusRecente,
} from "@/modules/analytics/meta/conversions";
import { conversionsDuTraitement } from "./conversions-du-traitement";
import {
  BUDGET_SOURCES,
  CANAUX,
  CHAMPS_PATCH,
  DECISION_MODES,
  FAMILLES_TAG,
  FINANCEMENTS,
  HORIZON_TRANCHES,
  LONGUEURS_MAX,
  ficheDepuisLigne,
  provenancesDepuisLignes,
  NEUF_OU_ANCIEN,
  USAGES,
} from "./fiche-recherche";
import { signalContact, signalLeadQualifie, signalOffre } from "@/modules/analytics/meta/signaux";

/**
 * Actions serveur de MUTATION du CRM Acquéreurs. Elles délèguent aux fonctions
 * SQL `crm_buyer_*` (SECURITY DEFINER) qui re-vérifient le rôle, appliquent les
 * règles métier et écrivent l'AuditEvent : **la base fait autorité**.
 *
 * On ajoute ici une garde de session (défense en profondeur), la validation Zod
 * à la frontière et l'invalidation du cache. Aucune donnée technique, aucun
 * secret, aucune note interne n'est renvoyé au navigateur.
 *
 * Ce qui n'est JAMAIS accepté depuis le navigateur : un score, une priorité
 * recommandée, un résultat de matching. Ces valeurs sont calculées en base.
 */

export interface ActionResult {
  ok: boolean;
  error?: string;
  /** Action métier dédiée à ouvrir quand un déplacement est refusé. */
  requiresAction?: "offre" | "resultat" | "reouverture";
}

/* La traduction vit dans `erreurs.ts` : ce fichier porte « use server » et ne
   peut exporter que des fonctions asynchrones, donc rien d'ici n'est testable
   directement. Le nom local reste `humanize` pour ne pas toucher aux dix-huit
   appels. */

/**
 * Lance un effet de bord APRES la reponse : une remontee de conversion ne doit
 * jamais retarder l'action du commercial ni la faire echouer. Toute erreur est
 * avalee ici — c'est de la mesure, pas du metier.
 */
function enArrierePlan(travail: () => Promise<unknown>): void {
  const sur = async () => {
    try {
      await travail();
    } catch (cause) {
      console.warn("effet differe en echec", {
        name: cause instanceof Error ? cause.name : "unknown",
      });
    }
  };
  try {
    after(() => sur());
  } catch {
    void sur();
  }
}

function revalidateBuyer(buyerProfileId?: string) {
  revalidatePath("/crm/acquereurs");
  revalidatePath("/crm/acquereurs/pipeline");
  if (buyerProfileId) revalidatePath(`/crm/acquereurs/${buyerProfileId}`);
}

const uuid = z.string().uuid("Identifiant invalide.");
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

// --- Étape du pipeline --------------------------------------------------------
const stageSchema = z.object({
  buyerProfileId: uuid,
  /**
   * Manifestation concernée. L'étape vivait sur la PERSONNE : caler une visite
   * sur un projet déplaçait aussi ses autres intérêts. Elle vit désormais sur
   * la manifestation, et c'est elle qu'on déplace.
   */
  interestId: uuid,
  /* TOUTES les étapes du pipeline, lues depuis le vocabulaire commun.
     Cette ligne portait sa propre liste, figée au vocabulaire d'avant la
     reprise du 14 octobre : « a_contacter », « visite_planifiee »,
     « pas_interesse » et « mauvais_numero » n'y figuraient pas. Quatre
     colonnes sur sept refusaient donc le dépôt, en renvoyant vers une
     « action dédiée » supprimée depuis. Le commercial lisait un refus qui
     n'avait plus aucune raison d'être, et croyait l'outil ainsi conçu.
     Dériver la liste du vocabulaire rend cette dérive impossible. */
  stage: z.enum(ETAPES_ACCEPTEES_EN_ECRITURE),
});

export async function setBuyerStageAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = stageSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      /* Plus aucune étape n'est « réservée » : si l'on arrive ici, c'est que
         la valeur est réellement inconnue, pas qu'elle est protégée. */
      error: "Étape inconnue.",
    };
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_set_interest_stage", {
    p_interest_id: parsed.data.interestId,
    p_stage: parsed.data.stage,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  /* Normalisée AVANT comparaison. Les deux tests ci-dessous portaient le nom
     brut : « visite » n'existe plus depuis la reprise — l'étape s'appelle
     « visite_planifiee » — et la conversion « rendez-vous programmé » n'est
     donc plus partie une seule fois depuis le 14 octobre. Une comparaison de
     chaîne qui échoue ne lève pas : elle se tait, et c'est pour ça que
     personne ne l'a vue. */
  const etapeReelle = definitionEtape(parsed.data.stage).valeur;

  if (etapeReelle === "en_discussion") {
    /* Conversion « inscription terminee ». Elle etait accrochee a la
       qualification, retiree de la fiche : un dossier etait qualifie deux fois,
       une fois par son etape et une fois par un statut separe. L'equivalent
       honnete est l'entree en discussion — quelqu'un a repondu, c'est une vraie
       conversation, et c'est une decision humaine, jamais un score. */
    enArrierePlan(() => conversionInscriptionTerminee(supabase, parsed.data.interestId));
  }
  if (etapeReelle === "visite_planifiee") {
    // Conversion « rendez-vous programme » : le fait metier, c'est l'entree en
    // visite. L'identifiant d'evenement porte la date, si bien qu'un aller-
    // retour de carte dans la meme journee ne compte pas deux fois.
    enArrierePlan(() => conversionRendezVous(supabase, parsed.data.interestId));
  }
  if (etapeReelle === "r1_planifie") {
    // Nouveau signal `Contact` (étape 4), EN ESSAI par défaut : rien ne part.
    enArrierePlan(() => signalContact(supabase, parsed.data.interestId));
  }
  revalidateBuyer(parsed.data.buyerProfileId);
  return { ok: true };
}

/**
 * Déplacement d'une carte du Kanban Acquéreurs : ré-applique la règle de
 * progression (cibles protégées refusées) AVANT d'appeler la mutation serveur.
 * Défense en profondeur — la base re-vérifie tout — et permet d'orienter
 * l'utilisateur vers la bonne action métier plutôt que d'afficher une erreur
 * brute. Renvoie `requiresAction` à cette fin.
 */
export async function moveBuyerCardAction(input: {
  buyerProfileId: string;
  interestId: string;
  fromStage: string;
  toStage: string;
}): Promise<ActionResult> {
  const evaluation = evaluateBuyerMove(input.fromStage, input.toStage);
  if (evaluation.noop) return { ok: true };
  if (!evaluation.allowed) {
    return {
      ok: false,
      error: evaluation.reason ?? "Déplacement non autorisé.",
      requiresAction: evaluation.requiresAction,
    };
  }
  return setBuyerStageAction({
    buyerProfileId: input.buyerProfileId,
    interestId: input.interestId,
    stage: input.toStage,
  });
}

// --- Qualification HUMAINE ----------------------------------------------------
const qualifySchema = z.object({
  buyerProfileId: uuid,
  status: z.enum(["non_qualifie", "en_cours", "qualifie", "ecarte"]),
  reason: optionalText(2000),
});

export async function qualifyBuyerAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = qualifySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Saisie invalide." };
  const d = parsed.data;
  if (d.status === "ecarte" && !d.reason?.trim()) {
    return { ok: false, error: "Un motif est requis pour écarter un dossier." };
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_qualify", {
    p_buyer_profile_id: d.buyerProfileId,
    p_status: d.status,
    p_reason: d.reason ?? null,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  if (d.status === "qualifie") {
    // Nouveau signal `LeadQualifie` (étape 4), EN ESSAI par défaut ; une fois par demande.
    enArrierePlan(async () => {
      const interet = await manifestationLaPlusRecente(supabase, d.buyerProfileId);
      if (interet) await signalLeadQualifie(supabase, interet);
    });
  }
  revalidateBuyer(d.buyerProfileId);
  return { ok: true };
}

// --- Affectation --------------------------------------------------------------
const assignSchema = z.object({
  buyerProfileId: uuid,
  userId: uuid,
  responsibility: z
    .enum(["setter", "manager", "agent_immobilier", "responsable_marketing"])
    .default("setter"),
});

export async function assignBuyerAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = assignSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Saisie invalide." };
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_assign", {
    p_buyer_profile_id: d.buyerProfileId,
    p_user_id: d.userId,
    p_responsibility: d.responsibility,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(d.buyerProfileId);
  return { ok: true };
}

/**
 * « M'attribuer ce lead ».
 *
 * L'ATTRIBUTION EST LIBRE. Prendre un dossier qu'un collègue suit ne refuse
 * plus rien : le dossier change de main, et l'ancien responsable est relevé et
 * nommé dans la trace d'audit. Ils travaillent ensemble sur les mêmes biens ;
 * leur demander une autorisation pour un geste quotidien n'avait pas de sens.
 *
 * Ce qui reste vérifié n'est pas une contrainte d'attribution mais de
 * visibilité : un commercial n'agit que sur les dossiers des biens qui lui
 * sont confiés.
 *
 * Reste séparé de `crm_buyer_assign` parce que les deux gestes ne portent pas
 * la même intention — prendre pour soi, ou confier à quelqu'un — et que la
 * trace d'audit les distingue.
 */
export async function selfAssignBuyerAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = z.object({ buyerProfileId: uuid }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Saisie invalide." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_claim", {
    p_buyer_profile_id: parsed.data.buyerProfileId,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };

  /* Plus de branche de refus : `crm_buyer_claim` ne refuse plus. En garder une
     ici donnerait du code mort avec un commentaire qui ment — exactement ce
     qu'on a déjà payé ailleurs. */
  revalidateBuyer(parsed.data.buyerProfileId);
  return { ok: true };
}

/**
 * Rendre un dossier qu'on suit soi-même.
 *
 * Sans cela, un clic malheureux serait définitif pour un commercial : il
 * devrait demander à l'agence de lui retirer un dossier qu'il vient de
 * prendre. Rendre LE SIEN ne touche à l'organisation de personne, et la ligne
 * d'affectation est conservée, datée comme rendue.
 */
export async function releaseBuyerAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = z.object({ buyerProfileId: uuid }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Saisie invalide." };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("crm_buyer_release", {
    p_buyer_profile_id: parsed.data.buyerProfileId,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };

  const reponse = (data ?? {}) as { ok?: boolean };
  if (reponse.ok === false) {
    return { ok: false, error: "Ce dossier n'est pas le vôtre." };
  }
  revalidateBuyer(parsed.data.buyerProfileId);
  return { ok: true };
}

export async function unassignBuyerAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = z.object({ buyerProfileId: uuid, userId: uuid }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Saisie invalide." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_unassign", {
    p_buyer_profile_id: parsed.data.buyerProfileId,
    p_user_id: parsed.data.userId,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(parsed.data.buyerProfileId);
  return { ok: true };
}

// --- Transmission à une agence partenaire -------------------------------------
/**
 * CONFIER UN ACQUÉREUR À UN PARTENAIRE, ET SAVOIR CE QU'IL EN ADVIENT.
 *
 * Les partenaires qui font les visites ne rendent pas compte de leur
 * traitement, et l'un d'eux sort les leads vers son propre CRM : on confie des
 * gens, on ne sait pas ce qu'ils deviennent, et on n'a rien à opposer le jour
 * où il faut décider quel partenaire garder.
 *
 * LA TRANSMISSION N'EST PAS BLOQUÉE FAUTE DE CONSENTEMENT. Les formulaires ne
 * posent pas encore la question (étape 4) : exiger un consentement
 * aujourd'hui interdirait TOUTE transmission, y compris celles que
 * Jean-Charles fait déjà à la main sur Les Airelles. La base enregistre donc
 * la transmission ET un `privacy_records` de finalité
 * `transmission_partenaire` dont le choix vaut `non_demande` tant que personne
 * n'a répondu : la trace existe avant le verrou, et le jour où le verrou
 * arrive on saura exactement qui a été confié sans avoir rien demandé.
 *
 * Le motif est OBLIGATOIRE : « pourquoi celui-là chez celui-ci » est la seule
 * chose qu'on ne retrouve plus six mois après.
 */
const transmettreSchema = z.object({
  buyerProfileId: uuid,
  organizationId: uuid,
  /* Un motif vide passerait la contrainte de la base en tant que chaîne non
     nulle ; `trim().min(1)` refuse les espaces avant de faire l'aller-retour. */
  motif: z.string().trim().min(1, "Dites pourquoi.").max(500),
  buyerInterestId: uuid.nullable().optional(),
  /* Une date au format du jour, pas un horodatage : on relance un jour, pas à
     une heure. */
  relanceLe: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide.")
    .nullable()
    .optional(),
});

export async function transmettrePartenaireAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = transmettreSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Saisie invalide." };
  }
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_transmettre", {
    p_buyer_profile_id: d.buyerProfileId,
    p_organization_id: d.organizationId,
    p_motif: d.motif,
    p_buyer_interest_id: d.buyerInterestId ?? null,
    p_relance_le: d.relanceLe ?? null,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(d.buyerProfileId);
  return { ok: true };
}

/**
 * Noter ce que le partenaire a fait du dossier.
 *
 * ON NE RECULE PAS : la colonne garde le stade le plus avancé ATTEINT, et noter
 * « rappelé » après une visite effacerait la visite des compteurs. La base
 * refuse le recul en silence (`{ok, inchange}`) plutôt qu'en erreur — ce n'est
 * pas une faute du commercial, il n'y a simplement rien à écrire.
 */
const retourSchema = z.object({
  transmissionId: uuid,
  retour: z.enum(["transmis", "rappele", "rdv", "visite", "vente", "sans_suite"]),
  note: optionalText(1000),
  relanceLe: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide.")
    .nullable()
    .optional(),
  /** Sert à rafraîchir la fiche : la base n'en a pas besoin. */
  buyerProfileId: uuid,
});

export async function noterRetourTransmissionAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = retourSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Saisie invalide." };
  }
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_transmission_retour", {
    p_transmission_id: d.transmissionId,
    p_retour: d.retour,
    p_note: d.note ?? null,
    p_relance_le: d.relanceLe ?? null,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(d.buyerProfileId);
  return { ok: true };
}

/**
 * Annuler une transmission posée par erreur.
 *
 * ON MARQUE, ON NE SUPPRIME PAS : la ligne reste, datée et motivée. Supprimer
 * effacerait la preuve qu'un dossier a bien quitté la maison, ce qui est
 * exactement ce qu'on cherche à pouvoir montrer.
 */
export async function annulerTransmissionAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = z
    .object({
      transmissionId: uuid,
      motif: z.string().trim().min(1, "Dites pourquoi.").max(500),
      buyerProfileId: uuid,
    })
    .safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Saisie invalide." };
  }
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_transmission_annuler", {
    p_transmission_id: d.transmissionId,
    p_motif: d.motif,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(d.buyerProfileId);
  return { ok: true };
}

// --- Les partenaires eux-mêmes (administrateur) -------------------------------
/**
 * NOMMER UN PARTENAIRE, L'ACTIVER, LE SUSPENDRE.
 *
 * Les partenaires SONT des Organisations : il n'y a pas de table
 * « partenaires », ce serait un deuxième objet pour la même chose. Créer passe
 * par `crm_register_partner_organization`, qui existait déjà pour les mandats
 * — rien de neuf à écrire pour ça.
 *
 * ON SUSPEND, ON NE SUPPRIME JAMAIS. Les transmissions posées pointent sur
 * l'organisation : la supprimer effacerait à qui l'on a confié qui, c'est-à-dire
 * exactement ce qu'on cherche à pouvoir montrer. Un partenaire suspendu n'est
 * plus proposable, son nom reste lisible sur les transmissions passées.
 */
export async function nommerPartenaireAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = z
    .object({ nom: z.string().trim().min(1, "Donnez un nom.").max(120) })
    .safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Saisie invalide." };
  }
  /* L'identifiant lisible se dérive du nom : demander un « slug » à un
     administrateur, c'est lui demander un détail technique dont il n'a que
     faire. La base le renettoie de toute façon. */
  const slug = parsed.data.nom
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug) return { ok: false, error: "Ce nom ne donne aucun identifiant lisible." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_register_partner_organization", {
    p_name: parsed.data.nom,
    p_slug: slug,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidatePath("/crm/acquereurs/partenaires");
  return { ok: true };
}

export async function changerStatutPartenaireAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = z
    .object({ organizationId: uuid, statut: z.enum(["actif", "suspendu"]) })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Saisie invalide." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_partenaire_statut", {
    p_organization_id: parsed.data.organizationId,
    p_statut: parsed.data.statut,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidatePath("/crm/acquereurs/partenaires");
  /* La liste et la fiche proposent les partenaires actifs : les rafraîchir
     évite d'offrir un destinataire que la base vient de refuser. */
  revalidateBuyer();
  return { ok: true };
}

// --- Critères de recherche (saisie humaine) -----------------------------------
const criteriaSchema = z.object({
  buyerProfileId: uuid,
  propertyTypes: z.array(z.string().trim().min(1).max(60)).max(20).nullable().optional(),
  locations: z.array(z.string().trim().min(1).max(120)).max(30).nullable().optional(),
  // Saisie en euros côté interface, convertie en centimes ici.
  budgetMinEuros: z.number().min(0).max(1_000_000_000).nullable().optional(),
  budgetMaxEuros: z.number().min(0).max(1_000_000_000).nullable().optional(),
  purchaseHorizon: optionalText(60),
  financing: optionalText(60),
  projectNature: optionalText(60),
  decisionMode: optionalText(60),
  notes: optionalText(4000),
});

export async function upsertBuyerCriteriaAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = criteriaSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Saisie invalide." };
  }
  const d = parsed.data;
  if (
    d.budgetMinEuros != null &&
    d.budgetMaxEuros != null &&
    d.budgetMaxEuros < d.budgetMinEuros
  ) {
    return { ok: false, error: "Le budget maximal doit être supérieur au budget minimal." };
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_upsert_criteria", {
    p_buyer_profile_id: d.buyerProfileId,
    p_property_types: d.propertyTypes ?? null,
    p_locations: d.locations ?? null,
    p_budget_min_cents: d.budgetMinEuros == null ? null : Math.round(d.budgetMinEuros * 100),
    p_budget_max_cents: d.budgetMaxEuros == null ? null : Math.round(d.budgetMaxEuros * 100),
    p_purchase_horizon: d.purchaseHorizon ?? null,
    p_financing: d.financing ?? null,
    p_project_nature: d.projectNature ?? null,
    p_decision_mode: d.decisionMode ?? null,
    p_notes: d.notes ?? null,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(d.buyerProfileId);
  return { ok: true };
}

// --- Offre en cours (action métier dédiée) ------------------------------------
const offerSchema = z.object({
  buyerProfileId: uuid,
  propertyId: uuid.nullable().optional(),
  amountEuros: z.number().min(0).max(1_000_000_000).nullable().optional(),
  note: optionalText(4000),
});

export async function recordBuyerOfferAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = offerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Saisie invalide." };
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_record_offer", {
    p_buyer_profile_id: d.buyerProfileId,
    p_property_id: d.propertyId ?? null,
    p_amount_cents: d.amountEuros == null ? null : Math.round(d.amountEuros * 100),
    p_note: d.note ?? null,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  /* Nouveau signal `SubmitApplication` (étape 4), EN ESSAI par défaut : la
     demande du bien de l'offre (sinon la plus récente). Le montant ne part
     jamais. */
  enArrierePlan(async () => {
    const interet =
      (await manifestationLaPlusRecente(supabase, d.buyerProfileId, d.propertyId ?? null)) ??
      (await manifestationLaPlusRecente(supabase, d.buyerProfileId));
    if (interet) await signalOffre(supabase, interet);
  });
  revalidateBuyer(d.buyerProfileId);
  return { ok: true };
}

// --- Résultat commercial (décision sensible : admin/manager en base) ----------
const outcomeSchema = z.object({
  buyerProfileId: uuid,
  outcome: z.enum(["gagne", "perdu"]),
  reason: optionalText(2000),
});

export async function recordBuyerOutcomeAction(input: unknown): Promise<ActionResult> {
  const session = await requireCrmSession();
  if (!canDecideMandate(session.roles)) {
    return {
      ok: false,
      error: "Seul un administrateur ou un manager enregistre le résultat d’un dossier.",
    };
  }
  const parsed = outcomeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Saisie invalide." };
  const d = parsed.data;
  if (d.outcome === "perdu" && !d.reason?.trim()) {
    return { ok: false, error: "Un motif de perte est obligatoire." };
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_record_outcome", {
    p_buyer_profile_id: d.buyerProfileId,
    p_outcome: d.outcome,
    p_reason: d.reason ?? null,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(d.buyerProfileId);
  return { ok: true };
}

export async function reopenBuyerAction(input: unknown): Promise<ActionResult> {
  const session = await requireCrmSession();
  if (!canDecideMandate(session.roles)) {
    return { ok: false, error: "Seul un administrateur ou un manager rouvre un dossier." };
  }
  const parsed = z
    .object({ buyerProfileId: uuid, reason: z.string().trim().min(1).max(2000) })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Un motif est requis pour rouvrir un dossier." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_reopen", {
    p_buyer_profile_id: parsed.data.buyerProfileId,
    p_reason: parsed.data.reason,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(parsed.data.buyerProfileId);
  return { ok: true };
}

// --- Suivi opérationnel : activités, notes, tâches ----------------------------
const activitySchema = z.object({
  buyerProfileId: uuid,
  type: z.enum(["appel", "tentative_appel", "email", "sms_whatsapp", "rendez_vous", "note", "autre"]),
  outcome: z
    .enum(["sans_reponse", "message_laisse", "rappel_demande", "contact_etabli", "mauvais_numero"])
    .nullable()
    .optional(),
  body: optionalText(4000),
});

export async function logBuyerActivityAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = activitySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Saisie invalide." };
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_log_activity", {
    p_buyer_profile_id: d.buyerProfileId,
    p_type: d.type,
    p_outcome: d.outcome ?? null,
    p_body: d.body ?? null,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(d.buyerProfileId);
  return { ok: true };
}

// --- Planifier une visite -----------------------------------------------------
const visiteSchema = z.object({
  buyerProfileId: uuid,
  /** Projet visité. Une visite appartient à UN projet : sans cela, elle
      déplaçait aussi les autres intérêts de la personne. */
  interestId: uuid,
  /** Date et heure de la visite, au format ISO. */
  at: z.string().datetime("Date de visite invalide."),
  note: optionalText(300),
});

/**
 * Caler une visite, en un seul geste.
 *
 * C'est le moment le plus important du suivi, et il se jouait jusqu'ici en
 * deux temps : créer une tâche, puis déplacer la carte. Deux gestes pour un
 * seul fait, donc deux occasions d'en oublier un — et un tableau de bord qui
 * annonçait « 0 visite planifiée » alors que la visite était bien prise.
 *
 * L'ordre compte : la tâche d'abord, l'étape ensuite. Si la tâche échoue, rien
 * n'a bougé ; si c'est l'étape qui échoue, la visite reste inscrite dans
 * l'agenda du commercial plutôt que perdue.
 */
export async function planifierVisiteAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = visiteSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Saisie invalide." };
  }
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();

  const titre = d.note?.trim() ? `Visite — ${d.note.trim()}` : "Visite du bien";
  // `visite`, pas `rappel` : le fait est nomme la ou il se produit. L'agenda
  // des visites le lit directement, sans dependre de l'etape du pipeline (qui
  // avance des que la visite est passee) ni de l'intitule saisi.
  // Les SIX paramètres sont toujours transmis, même nuls : une surcharge de
  // cette fonction subsiste en base (l'outil d'administration ne sait pas
  // supprimer une fonction), et un appel partiel pourrait correspondre aux
  // deux signatures.
  const { error: erreurTache } = await supabase.rpc("crm_buyer_create_task", {
    p_buyer_profile_id: d.buyerProfileId,
    p_title: titre,
    p_kind: "visite",
    p_due_at: d.at,
    p_assignee_user_id: null,
    p_interest_id: d.interestId,
  });
  if (erreurTache) {
    return { ok: false, error: humanize(erreurTache.code, erreurTache.message) };
  }

  // Seule la manifestation visitée change d'étape. Les autres projets de la
  // même personne ne bougent pas.
  const { error: erreurStade } = await supabase.rpc("crm_buyer_set_interest_stage", {
    p_interest_id: d.interestId,
    p_stage: "visite",
  });
  if (erreurStade) {
    return {
      ok: false,
      error:
        "La visite est bien enregistrée dans l'agenda, mais le dossier n'a pas pu passer à l'étape « Visite ». Déplacez-le à la main.",
    };
  }

  // Conversion Meta « rendez-vous programmé » : le fait métier, c'est ici.
  enArrierePlan(() => conversionRendezVous(supabase, d.interestId));
  revalidateBuyer(d.buyerProfileId);
  return { ok: true };
}

const taskSchema = z.object({
  buyerProfileId: uuid,
  title: z.string().trim().min(1, "Un intitulé est requis.").max(300),
  kind: z.enum(["rappel", "tache"]).default("rappel"),
  dueAt: z.string().datetime().nullable().optional(),
  assigneeUserId: uuid.nullable().optional(),
});

export async function createBuyerTaskAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = taskSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Saisie invalide." };
  }
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  // Les six paramètres sont toujours transmis (voir `planifierVisiteAction`).
  // `p_interest_id` nul : un rappel saisi ici est un suivi général, qui vaut
  // pour tous les projets de la personne.
  const { error } = await supabase.rpc("crm_buyer_create_task", {
    p_buyer_profile_id: d.buyerProfileId,
    p_title: d.title,
    p_kind: d.kind,
    p_due_at: d.dueAt ?? null,
    p_assignee_user_id: d.assigneeUserId ?? null,
    p_interest_id: null,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(d.buyerProfileId);
  return { ok: true };
}

/**
 * Corriger une tâche ENCORE À FAIRE : intitulé, échéance, responsable.
 *
 * Le CRM savait créer une tâche et la terminer, jamais la corriger. On
 * contournait en créant une tâche de remplacement depuis un second formulaire
 * de planification — celui-là même qui faisait saisir deux fois la même
 * décision, et qui disparaît. Retirer le contournement sans offrir la
 * correction aurait enlevé une capacité au lieu d'en simplifier une.
 *
 * `effacerEcheance` est explicite parce que `null` est ambigu : sans lui,
 * « enlever la date » et « ne pas toucher à la date » s'écriraient pareil.
 */
export async function updateBuyerTaskAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = z
    .object({
      buyerProfileId: uuid,
      taskId: uuid,
      title: z.string().trim().min(1).max(300).nullable().optional(),
      dueAt: z.string().datetime().nullable().optional(),
      assigneeUserId: uuid.nullable().optional(),
      effacerEcheance: z.boolean().optional(),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Saisie invalide." };
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_update_task", {
    p_task_id: d.taskId,
    p_title: d.title ?? null,
    p_due_at: d.dueAt ?? null,
    p_assignee_user_id: d.assigneeUserId ?? null,
    p_effacer_echeance: d.effacerEcheance ?? false,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(d.buyerProfileId);
  return { ok: true };
}

export async function setBuyerTaskStatusAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = z
    .object({
      buyerProfileId: uuid,
      taskId: uuid,
      status: z.enum(["a_faire", "fait", "annule"]),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Saisie invalide." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_set_task_status", {
    p_task_id: parsed.data.taskId,
    p_status: parsed.data.status,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(parsed.data.buyerProfileId);
  return { ok: true };
}

// --- Traitement d'un appel : une seule écriture -------------------------------
/**
 * Ce que le commercial renseigne en raccrochant, en un seul geste : le résultat
 * de l'appel, sa qualification, une note, la prochaine action.
 *
 * Tout est facultatif, et c'est délibéré : on n'oblige pas à qualifier un
 * injoignable, ni à écrire une note à chaque tentative. Exiger les deux à
 * chaque appel produit des qualifications au hasard et des notes vides.
 *
 * Les quatre données restent SÉPARÉES jusqu'en base — résultat, qualification,
 * étape, prochaine action. « Gros potentiel + injoignable + rappel demain + en
 * discussion » est un état parfaitement cohérent, et le système doit savoir
 * l'écrire.
 */
/**
 * Un enregistrement de traitement : l'activité, la qualification, l'étape et
 * la prochaine tâche, en UNE fois.
 *
 * Les quatre partaient auparavant par des chemins différents — c'est ce qui
 * obligeait Antoine à sauvegarder, attendre, puis recommencer ailleurs. Un
 * seul appel, une seule transaction : soit tout est écrit, soit rien ne l'est
 * et la saisie reste à l'écran.
 */
const enregistrementSchema = z.object({
  buyerProfileId: uuid,
  /**
   * Le bien concerné, FACULTATIF.
   *
   * Nul = « Général / Tous les biens ». C'est le cas le plus fréquent : on
   * parle à quelqu'un, et seulement parfois d'un bien en particulier. Exiger
   * un bien obligeait à saisir DEUX activités pour un seul appel qui parlait
   * de deux villas — ou, plus souvent, à n'en saisir qu'une et à perdre la
   * moitié de ce qui s'était dit.
   *
   * Les visites et les offres, elles, en exigent un : la base refuse une
   * visite sans bien plutôt que d'enregistrer un rendez-vous sans adresse.
   */
  interestId: uuid.nullable().optional(),
  activite: z
    .enum([
      "appel_sans_reponse",
      "appel_echange",
      "message_vocal",
      "whatsapp",
      "sms",
      "email",
      "note",
    ])
    .nullable()
    .optional(),
  /** Quand l'échange a RÉELLEMENT eu lieu. La date de saisie est à part. */
  occurredAt: z.string().datetime({ offset: true }).nullable().optional(),
  note: optionalText(4000),
  qualification: z
    .enum(["a_qualifier", "gros_potentiel", "qualifie", "non_qualifie"])
    .nullable()
    .optional(),
  qualificationReason: optionalText(300),
  stage: z
    .enum([
      "a_contacter",
      "a_rappeler",
      "en_discussion",
      "visite_planifiee",
      "vivier",
      "pas_interesse",
      "mauvais_numero",
    ])
    .nullable()
    .optional(),
  nextActionKind: z.enum(["rappel", "tache", "visite"]).nullable().optional(),
  nextActionAt: z.string().datetime({ offset: true }).nullable().optional(),
  nextActionTitle: optionalText(200),
  nextActionAssignee: uuid.nullable().optional(),
  completeTaskId: uuid.nullable().optional(),
});

export async function enregistrerTraitementAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = enregistrementSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Saisie invalide. Vérifiez les champs." };
  const d = parsed.data;

  /* Dit ici plutôt que renvoyé par la base : « un motif est requis » est une
     phrase qu'on comprend, « violation de contrainte » non. */
  if (d.qualification === "non_qualifie" && !d.qualificationReason?.trim()) {
    return { ok: false, error: "Indiquez un motif pour écarter ce dossier." };
  }

  /* Dit ici aussi, pour la même raison : « une visite se rattache à un bien
     précis » se comprend, et on corrige sans perdre le reste de la saisie. */
  if (d.nextActionKind === "visite" && !d.interestId) {
    return { ok: false, error: "Choisissez le bien concerné pour planifier une visite." };
  }

  const supabase = await createSupabaseServerClient();

  /* L'étape AVANT, pour ne déclencher une conversion que sur une ENTRÉE
     réelle (voir plus bas). Une lecture impossible n'empêche rien : la base
     fait autorité, et une conversion déjà partie n'est pas renvoyée. */
  const { data: avant } = await supabase
    .from("buyer_profiles")
    .select("pipeline_stage, qualification")
    .eq("id", d.buyerProfileId)
    .maybeSingle();

  const { data: ecrit, error } = await supabase.rpc("crm_buyer_enregistrer", {
    p_buyer_profile_id: d.buyerProfileId,
    p_interest_id: d.interestId ?? null,
    p_activite: d.activite ?? null,
    p_occurred_at: d.occurredAt ?? null,
    p_note: d.note ?? null,
    p_qualification: d.qualification ?? null,
    p_qualification_reason: d.qualificationReason ?? null,
    p_stage: d.stage ?? null,
    p_next_action_kind: d.nextActionKind ?? null,
    p_next_action_at: d.nextActionAt ?? null,
    p_next_action_title: d.nextActionTitle ?? null,
    p_next_action_assignee: d.nextActionAssignee ?? null,
    p_complete_task_id: d.completeTaskId ?? null,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };

  /*
   * ON RELIT CE QUI A ÉTÉ ÉCRIT, et pas ce qu'on a demandé.
   *
   * Un champ proposé à l'écran et silencieusement perdu en base est la pire
   * des pannes : elle ne se voit pas. Un commercial affecte un rappel à son
   * collègue, l'écran dit « enregistré », et personne ne rappelle. La base
   * renvoie donc le responsable RÉELLEMENT posé ; s'il ne correspond pas à
   * celui qu'on a choisi, on le dit au lieu de laisser croire.
   *
   * C'est ce qui protège aussi la fenêtre entre une migration et le
   * déploiement : si la fonction en ligne ignorait ce paramètre, l'écart se
   * verrait ici au lieu de passer inaperçu.
   */
  const retour = ecrit as {
    task_id?: string | null;
    next_action_assignee?: string | null;
    stage?: string | null;
    qualification?: string | null;
  } | null;

  /*
   * LES CONVERSIONS META, AUSSI DEPUIS CE PANNEAU.
   *
   * C'est le chemin le plus utilisé pour faire avancer un dossier, et il
   * n'envoyait rien (relevé du 28/11/2026, docs/27). On suit ce que la base
   * a ÉCRIT : l'étape avant et après, et la visite inscrite. Sans bien
   * précis (« Général »), la conversion se rattache à la demande la plus
   * récente de la personne — celle de la dernière publicité qui l'a amenée.
   */
  const lu = avant as { pipeline_stage?: string | null; qualification?: string | null } | null;
  const aEnvoyer = conversionsDuTraitement({
    etapeAvant: lu?.pipeline_stage ?? null,
    etapeApres: retour?.stage ?? null,
    visiteInscrite: d.nextActionKind === "visite" && Boolean(d.nextActionAt) && Boolean(retour?.task_id),
    // Une qualification illisible avant ne déclenche rien : « qualifié » se dit une fois.
    qualificationAvant: lu ? (lu.qualification ?? null) : "qualifie",
    qualificationApres: retour?.qualification ?? null,
  });
  if (aEnvoyer.length > 0) {
    enArrierePlan(async () => {
      const interet = d.interestId ?? (await manifestationLaPlusRecente(supabase, d.buyerProfileId));
      if (!interet) return;
      for (const c of aEnvoyer) {
        if (c === "inscription_terminee") await conversionInscriptionTerminee(supabase, interet);
        else if (c === "rendez_vous") await conversionRendezVous(supabase, interet);
        // Les nouveaux signaux de l'étape 4 : EN ESSAI par défaut, rien ne part.
        else if (c === "contact") await signalContact(supabase, interet);
        else await signalLeadQualifie(supabase, interet);
      }
    });
  }
  if (d.nextActionAssignee && retour?.task_id) {
    if (retour.next_action_assignee !== d.nextActionAssignee) {
      revalidateBuyer(d.buyerProfileId);
      return {
        ok: false,
        error:
          "Le reste est enregistré, mais le responsable du rappel n'a pas pu l'être. " +
          "Vérifiez-le sur la fiche avant de passer au suivant.",
      };
    }
  }

  revalidateBuyer(d.buyerProfileId);
  return { ok: true };
}

const traitementSchema = z.object({
  buyerProfileId: uuid,
  interestId: uuid,
  callOutcome: z
    .enum(["contact_etabli", "sans_reponse", "message_laisse", "mauvais_numero"])
    .nullable()
    .optional(),
  qualification: z
    .enum(["a_qualifier", "gros_potentiel", "qualifie", "en_reflexion", "non_qualifie"])
    .nullable()
    .optional(),
  qualificationReason: optionalText(300),
  note: optionalText(4000),
  // Les étapes engageantes restent absentes : elles ont leur action dédiée.
  stage: z.enum(["nouveau", "a_rappeler", "en_discussion", "visite", "vivier"]).nullable().optional(),
  nextActionKind: z.enum(["rappel", "tache", "visite"]).nullable().optional(),
  nextActionAt: z.string().datetime({ offset: true }).nullable().optional(),
  nextActionTitle: optionalText(200),
  /** Rappel que ce traitement solde. */
  completeTaskId: uuid.nullable().optional(),
});

export async function recordBuyerTreatmentAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = traitementSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Saisie invalide. Vérifiez les champs." };
  }
  const d = parsed.data;

  // Un motif est exigé pour écarter : la base le refuserait, autant le dire
  // ici, tout de suite, plutôt que de renvoyer une erreur technique.
  if (d.qualification === "non_qualifie" && !d.qualificationReason?.trim()) {
    return { ok: false, error: "Indiquez un motif pour écarter ce dossier." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_record_treatment", {
    p_interest_id: d.interestId,
    p_call_outcome: d.callOutcome ?? null,
    p_qualification: d.qualification ?? null,
    p_qualification_reason: d.qualificationReason ?? null,
    p_note: d.note ?? null,
    p_stage: d.stage ?? null,
    p_next_action_kind: d.nextActionKind ?? null,
    p_next_action_at: d.nextActionAt ?? null,
    p_next_action_title: d.nextActionTitle ?? null,
    p_complete_task_id: d.completeTaskId ?? null,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };

  // Les conversions suivent le FAIT métier, pas le clic : seule une entrée
  // réelle en discussion ou en visite les déclenche.
  if (d.stage === "en_discussion") {
    enArrierePlan(() => conversionInscriptionTerminee(supabase, d.interestId));
  }
  if (d.stage === "visite") {
    enArrierePlan(() => conversionRendezVous(supabase, d.interestId));
  }
  if (d.qualification === "qualifie" || d.qualification === "gros_potentiel") {
    // Nouveau signal `LeadQualifie` (étape 4), EN ESSAI par défaut ; une fois par demande.
    enArrierePlan(() => signalLeadQualifie(supabase, d.interestId));
  }

  revalidateBuyer(d.buyerProfileId);
  return { ok: true };
}

// --- Archiver un contact (administrateur seul) --------------------------------
/**
 * ARCHIVER, ET NON SUPPRIMER.
 *
 * Le besoin est réel : les fiches de test, les mauvais numéros, celui qui
 * déclare n'avoir jamais rien demandé, et les doublons encombrent les listes.
 *
 * Mais un `delete` ferait l'inverse du résultat recherché. Il détruirait en
 * cascade l'historique d'appels, les tâches et les critères — le travail de
 * JC et d'Antoine — tout en CONSERVANT les données personnelles, puisque
 * `buyer_interests` porte le nom, l'e-mail et le téléphone en colonnes
 * directes et n'est pas en cascade. On perdrait l'utile et on garderait le
 * sensible. Voir la migration `20261029090000`.
 *
 * L'effacement définitif que commande une demande au titre du droit à
 * l'effacement est un autre geste, avec d'autres garanties. Il n'est pas ici.
 *
 * LA PORTE EST POSÉE DEUX FOIS. Ici, pour ne pas montrer un bouton qui serait
 * refusé ; et dans `crm_buyer_archive`, qui refuse l'appel même forgé à la
 * main. La seconde est celle qui compte.
 */
const archiveSchema = z.object({
  buyerProfileId: uuid,
  motif: optionalText(500),
});

export async function archiverContactAction(input: unknown): Promise<ActionResult> {
  const session = await requireCrmSession();
  if (!canArchiveBuyer(session.roles)) {
    return { ok: false, error: "Seul un administrateur peut archiver un contact." };
  }
  const parsed = archiveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Saisie invalide." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_archive", {
    p_buyer_profile_id: parsed.data.buyerProfileId,
    p_motif: parsed.data.motif ?? null,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(parsed.data.buyerProfileId);
  revalidatePath("/crm/acquereurs/archives");
  return { ok: true };
}

/** La porte de sortie, sans laquelle l'archivage serait une suppression déguisée. */
export async function retablirContactAction(input: unknown): Promise<ActionResult> {
  const session = await requireCrmSession();
  if (!canArchiveBuyer(session.roles)) {
    return { ok: false, error: "Seul un administrateur peut rétablir un contact." };
  }
  const parsed = z.object({ buyerProfileId: uuid }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Saisie invalide." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_desarchive", {
    p_buyer_profile_id: parsed.data.buyerProfileId,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(parsed.data.buyerProfileId);
  revalidatePath("/crm/acquereurs/archives");
  return { ok: true };
}

// --- Corriger un budget mal déclaré ------------------------------------------
/**
 * LA DÉCLARATION N'EST PAS ÉCRASÉE, LA CORRECTION S'AJOUTE À CÔTÉ.
 *
 * Le cas vient d'Yves GUENIN, le 2 novembre : il avait coché
 * « 500 000 € – 1 M€ » pour un projet au-dessus du million. Il a fallu écrire
 * en base à la main, parce qu'aucune fonction n'écrivait `budget_choice` après
 * l'envoi du formulaire.
 *
 * Ce que la personne a répondu reste sur sa manifestation : c'est une preuve
 * horodatée, et la colonne s'appelle « Budget déclaré ». Ce que l'équipe
 * retient vit sur la personne, et c'est lui que lisent les filtres, le Kanban
 * et les récapitulatifs. La fiche montre les deux.
 *
 * MÊME PORTE QUE CHANGER L'ÉTAPE (`crm_buyer_can_operate`), commerciaux
 * compris : celui qui a eu la personne au téléphone est celui qui sait que la
 * case est fausse. C'était la demande — « que ce soit pour les commerciaux ou
 * pour tout le monde ».
 */
const budgetSchema = z.object({
  buyerProfileId: uuid,
  /* `null` RETIRE la correction et rend la déclaration : sans cette sortie,
     une correction posée par erreur serait définitive. */
  budgetChoice: z
    .enum(["aucun_projet", "500k_1m", "plus_1m", "1m_2m", "2m_3m", "plus_3m"])
    .nullable(),
  motif: optionalText(2000),
});

export async function corrigerBudgetAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = budgetSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Tranche de budget inconnue." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_set_budget", {
    p_buyer_profile_id: parsed.data.buyerProfileId,
    p_budget_choice: parsed.data.budgetChoice,
    p_motif: parsed.data.motif ?? null,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(parsed.data.buyerProfileId);
  return { ok: true };
}

// --- Mettre en forme une note dictee ------------------------------------------
const noteAStructurerSchema = z.object({
  buyerProfileId: uuid,
  /** La dictee ou le transcript colle. La borne haute vit dans le gabarit. */
  brut: z.string().min(1, "Rien à mettre en forme.").max(LONGUEUR_MAX_MATIERE),
});

/**
 * Rend une note mise en forme, SANS RIEN ENREGISTRER.
 *
 * Le commercial raccroche, dicte trois phrases ou colle son transcript, et
 * récupère la note au format attendu. Il la relit, la corrige, et c'est lui
 * qui l'enregistre — par le même chemin qu'avant, `logBuyerActivityAction`.
 *
 * Pourquoi ne pas enregistrer directement : une note d'appel est relue des
 * semaines plus tard par quelqu'un qui n'était pas à l'appel, et sert à
 * décider qui rappeler. Une phrase inventée par une machine et jamais relue y
 * ferait plus de dégâts qu'une note absente. L'IA propose, l'humain signe.
 *
 * `crm_buyer_profile_access` n'est pas court-circuité : on vérifie que
 * l'appelant a bien ce dossier avant de donner le moindre texte à l'IA — une
 * action qui ne touche pas la base doit filtrer comme celles qui y touchent.
 */
export async function structurerNoteAction(
  input: unknown,
): Promise<ActionResult & { note?: string; tronquee?: boolean }> {
  await requireCrmSession();
  const parsed = noteAStructurerSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Saisie invalide." };
  }
  const d = parsed.data;

  /* La RLS fait le filtrage : une lecture du dossier ne rend une ligne que si
     l'appelant y a droit. Pas de fonction d'autorisation à appeler en plus —
     c'est la même porte que partout ailleurs, et elle ne peut pas diverger. */
  const supabase = await createSupabaseServerClient();
  const { data: dossier, error: erreurAcces } = await supabase
    .from("buyer_profiles")
    .select("id")
    .eq("id", d.buyerProfileId)
    .maybeSingle();
  if (erreurAcces) return { ok: false, error: humanize(erreurAcces.code, erreurAcces.message) };
  if (!dossier) return { ok: false, error: "Dossier introuvable." };

  const resultat = await mettreEnFormeLaNote(d.brut);
  if (!resultat.ok) {
    const messages: Record<typeof resultat.motif, string> = {
      non_configure: "La mise en forme par IA n’est pas configurée.",
      vide: "Rien à mettre en forme.",
      indisponible:
        "La mise en forme n’a pas abouti. Votre texte est intact — réessayez, ou enregistrez-le tel quel.",
      refus:
        "La mise en forme a été refusée pour ce texte. Enregistrez-le tel quel, ou reformulez.",
    };
    return { ok: false, error: messages[resultat.motif] };
  }
  return { ok: true, note: resultat.note, tronquee: resultat.tronquee };
}


/* ---------------------------------------------------------------------------
   LIRE LA NOTE ET PROPOSER LA FICHE DE RECHERCHE

   Le défaut que ça corrige tient en un chiffre : la fiche de recherche a été
   livrée hier, et sur 1 721 lignes il y a 0 chambre, 0 surface, 0 critère et
   1 budget chiffré. Non parce que les commerciaux s'en moquent, mais parce que
   l'outil demandait DEUX FOIS le même travail — écrire la note, puis retaper
   dans cinq blocs de formulaire ce qu'on venait d'y écrire en toutes lettres.

   Cette action fait le second travail et n'écrit RIEN. Elle rend des
   propositions, chacune avec le passage de la note qui la justifie ; c'est le
   commercial qui décoche ce qui est faux et qui enregistre, par
   `enregistrerFicheRechercheAction` et l'origine `appel_assiste`.

   TROIS GARDES, dans cet ordre :
     • le dossier est lu sous RLS AVANT d'envoyer quoi que ce soit au modèle —
       une action qui ne touche pas la base filtre comme celles qui y touchent ;
     • la liste des critères permis vient de la BASE, pas du navigateur : c'est
       elle qui borne ce que le modèle a le droit de proposer ;
     • la comparaison avec l'existant se fait ICI, où la fiche et ses
       provenances sont lues, et non dans le navigateur.
   --------------------------------------------------------------------------- */
const propositionFicheSchema = z.object({
  buyerProfileId: uuid,
  /* Vide = on lit la dernière note du dossier. C'est le cas courant : le
     commercial vient de l'enregistrer, il n'a pas à la recoller. */
  brut: z.string().max(LONGUEUR_MAX_MATIERE).optional(),
});

export async function proposerFicheDepuisNoteAction(input: unknown): Promise<
  ActionResult & {
    propositions?: Proposition[];
    /** Ce qui a été lu, pour que le commercial sache sur quoi il valide. */
    noteLue?: { quand: string; apercu: string } | null;
    tronquee?: boolean;
  }
> {
  await requireCrmSession();
  const parsed = propositionFicheSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Saisie invalide." };
  }
  const d = parsed.data;

  const supabase = await createSupabaseServerClient();
  const { data: dossier, error: erreurAcces } = await supabase
    .from("buyer_profiles")
    .select("id")
    .eq("id", d.buyerProfileId)
    .maybeSingle();
  if (erreurAcces) return { ok: false, error: humanize(erreurAcces.code, erreurAcces.message) };
  if (!dossier) return { ok: false, error: "Dossier introuvable." };

  const [criteres, provenances, tags, derniere] = await Promise.all([
    supabase
      .from("buyer_search_criteria")
      .select("*")
      .eq("buyer_profile_id", d.buyerProfileId)
      .maybeSingle(),
    supabase.from("buyer_criteria_sources").select("*").eq("buyer_profile_id", d.buyerProfileId),
    supabase.from("search_tags").select("slug").eq("actif", true),
    /* La dernière trace écrite, quel que soit son type : une note libre comme
       un compte rendu d'appel. On ne prend que celles qui ont un corps — une
       sonnerie dans le vide n'apprend rien sur ce que la personne cherche. */
    supabase
      .from("activities")
      .select("occurred_at, body")
      .eq("buyer_profile_id", d.buyerProfileId)
      .not("body", "is", null)
      .order("occurred_at", { ascending: false })
      .limit(1),
  ]);

  const noteDuDossier = (derniere.data ?? [])[0] ?? null;
  const matiere = (d.brut ?? "").trim() || (noteDuDossier?.body ?? "").trim();
  if (!matiere) {
    return {
      ok: false,
      error:
        "Aucune note à lire sur ce dossier. Collez le compte rendu de l’appel, ou enregistrez-le d’abord.",
    };
  }

  const criteresConnus = (tags.data ?? []).map((t) => t.slug);
  const lu = await lireLaNotePourLaFiche(matiere, criteresConnus);
  if (!lu.ok) {
    const messages: Record<typeof lu.motif, string> = {
      non_configure: "La lecture par IA n’est pas configurée.",
      vide: "Rien à lire.",
      indisponible: "La lecture n’a pas abouti. Réessayez, ou renseignez la fiche à la main.",
      refus: "La lecture a été refusée pour ce texte. Renseignez la fiche à la main.",
      illisible: "La réponse n’était pas exploitable. Réessayez.",
    };
    return { ok: false, error: messages[lu.motif] };
  }

  const propositions = propositionsDepuisExtrait(
    lu.extrait,
    ficheDepuisLigne(criteres.data),
    provenancesDepuisLignes(provenances.data),
    { criteresConnus },
  );
  if (propositions.length === 0) {
    return {
      ok: false,
      error:
        "Rien d’exploitable dans cette note : aucune valeur n’y est dite assez clairement pour être proposée.",
    };
  }

  return {
    ok: true,
    propositions,
    noteLue:
      d.brut && d.brut.trim()
        ? null
        : noteDuDossier
          ? {
              quand: noteDuDossier.occurred_at,
              apercu: (noteDuDossier.body ?? "").trim().slice(0, 160),
            }
          : null,
    tronquee: lu.tronquee,
  };
}

/* ---------------------------------------------------------------------------
   CHARGER UN DOSSIER, A L'OUVERTURE DU PANNEAU

   Le pipeline envoyait au navigateur les 506 dossiers d'avance, pour que le
   panneau de traitement s'ouvre sans attendre. Pres de 1,6 Mo de JSON a chaque
   ouverture de l'ecran, pour qu'on en lise un.

   Ce n'etait pas une faille : la RLS filtre, et les coordonnees sont masquees
   AVANT l'envoi. Mais c'etaient 281 personnes — noms, budgets, notes privees —
   deposees dans un navigateur pour en ouvrir une seule. Ni minimal au sens du
   RGPD, ni journalisable : rien ne distinguait « il a consulte un dossier » de
   « il les a tous aspires ».

   Le panneau demande donc le sien a l'ouverture. C'est le MEME `loadBuyerList`
   qui le construit, restreint a ce profil — une seule facon de fabriquer une
   ligne, donc aucun risque que le panneau et la liste divergent.
   --------------------------------------------------------------------------- */
const dossierDemandeSchema = z.object({
  buyerProfileId: z.string().uuid(),
  /** La carte ouverte : une personne sur UN projet. Absent = dossier general. */
  interestId: z.string().uuid().nullable().optional(),
});

export async function chargerDossierAction(
  input: unknown,
): Promise<ActionResult & { dossier?: BuyerInboxRow }> {
  const session = await requireCrmSession();
  const parsed = dossierDemandeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Saisie invalide." };
  }
  const { buyerProfileId, interestId } = parsed.data;

  const { items } = await loadBuyerList(
    canViewContactDetails(session.roles),
    undefined,
    buyerProfileId,
  );

  /* Une personne peut suivre deux biens : on rend la LIGNE de la carte
     ouverte, pas la premiere venue, sinon le panneau parlerait de Verdun
     devant une carte Jean Jaures. */
  const item =
    (interestId ? items.find((i) => i.interestId === interestId) : null) ?? items[0] ?? null;
  if (!item) return { ok: false, error: "Dossier introuvable." };

  return { ok: true, dossier: toInboxRow(item) };
}

/* ---------------------------------------------------------------------------
   LA FICHE DE RECHERCHE

   Jusqu'ici, personne ne pouvait remplir la fiche de recherche d'un acquéreur :
   le formulaire existait dans le code mais n'était monté sur aucun écran. D'où
   l'état de la base avant cette étape — 1 budget chiffré pour 1 715 fiches, et
   des « zones recherchées » qui n'étaient que la trace du bien cliqué.

   Trois actions, et rien de plus : enregistrer ce qu'on vient d'apprendre,
   enrichir la liste commune des critères, poser la relance à l'échéance.
   --------------------------------------------------------------------------- */

const texte = (max: number) => z.string().trim().max(max).nullable();
const jour = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date attendue au format AAAA-MM-JJ.")
  .nullable();
const mesure = (max: number) => z.number().int().min(0).max(max).nullable();
/** Un critère est un slug de la liste commune, jamais du texte libre. */
const slug = z.string().regex(/^[a-z0-9]+(_[a-z0-9]+)*$/, "Critère inconnu.").max(60);

/**
 * Le patch : UNIQUEMENT les champs transmis. Une clé absente n'est pas touchée,
 * une clé à `null` est effacée.
 *
 * Deux commerciaux travaillent le même vivier : celui qui note le budget ne
 * doit pas effacer la zone que l'autre vient d'ajouter. C'est pourquoi on
 * n'envoie pas la fiche entière (ce que fait l'ancienne
 * `crm_buyer_upsert_criteria`, laissée en place).
 */
const patchSchema = z
  .object({
    locations: z.array(z.string().trim().min(1).max(120)).max(40),
    zonesExclues: z.array(z.string().trim().min(1).max(120)).max(40),
    rayonKm: mesure(500),
    propertyTypes: z.array(z.string().trim().min(1).max(60)).max(20),
    projectNature: z.enum(USAGES).nullable(),
    neufOuAncien: z.enum(NEUF_OU_ANCIEN).nullable(),
    /* En centimes, comme toute la base. Le plafond vaut 100 millions d'euros :
       il n'est pas là pour juger d'un prix, mais pour qu'une faute de frappe
       ne parte pas en base. */
    budgetMinCents: mesure(10_000_000_000),
    budgetMaxCents: mesure(10_000_000_000),
    budgetSource: z.enum(BUDGET_SOURCES).nullable(),
    financing: z.enum(FINANCEMENTS).nullable(),
    ventePrealable: z.boolean(),
    bienAVendre: texte(LONGUEURS_MAX.bienAVendre),
    horizonTranche: z.enum(HORIZON_TRANCHES).nullable(),
    horizonDate: jour,
    reveilLe: jour,
    tagsIndispensables: z.array(slug).max(40),
    tagsEliminatoires: z.array(slug).max(40),
    surfaceMinM2: mesure(100_000),
    terrainMinM2: mesure(10_000_000),
    chambresMin: mesure(50),
    stationnementsMin: mesure(50),
    motivation: texte(LONGUEURS_MAX.motivation),
    decideurs: texte(LONGUEURS_MAX.decideurs),
    langue: texte(LONGUEURS_MAX.langue),
    canalPrefere: z.enum(CANAUX).nullable(),
    creneaux: texte(LONGUEURS_MAX.creneaux),
    decisionMode: z.enum(DECISION_MODES).nullable(),
    notes: texte(LONGUEURS_MAX.notes),
    /* Le frein se saisit pendant l'appel, au même titre qu'un budget ou une
       zone : liste fermée, et `null` pour le retirer quand on s'est trompé. */
    frein: z.enum(FREINS_VALEURS).nullable(),
  })
  .partial();

const ficheSchema = z.object({
  buyerProfileId: uuid,
  patch: patchSchema,
  /**
   * D'où vient ce qu'on enregistre. Le navigateur ne peut déclarer QUE ce
   * qu'un humain vient de dire : ni « déduit du bien cliqué », ni « proposé
   * par l'IA ». Ces deux provenances-là s'écrivent en base (reprise,
   * extraction), et la contrainte `buyer_criteria_sources_deduit_non_valide`
   * leur interdit de se dire validées.
   *
   * `appel_assiste` est la troisième valeur acceptée depuis l'écran, et elle
   * dit la vérité sur un geste précis : la personne l'a dit au téléphone, le
   * commercial l'a relu dans une proposition et coché. Ce n'est pas `ia` —
   * un humain a validé — ni `appel` tout court, qui effacerait le fait que la
   * valeur a été proposée plutôt que tapée champ par champ. Le jour où
   * quelqu'un conteste un budget, la distinction change le diagnostic.
   */
  origine: z.enum(["appel", "formulaire", "appel_assiste"]).default("appel"),
});

export async function enregistrerFicheRechercheAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = ficheSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Saisie invalide." };
  }
  const { buyerProfileId, patch, origine } = parsed.data;

  /* Traduction vers les noms de colonnes, une clé à la fois. La base refuse
     toute clé qu'elle ne connaît pas : ce tri n'est pas la garde, c'en est le
     premier étage. */
  const patchSql: Record<string, Json> = {};
  for (const [champ, colonne] of Object.entries(CHAMPS_PATCH)) {
    const valeur = patch[champ as keyof typeof patch];
    /* `undefined` vaut « non transmis », comme une clé absente : seul un
       `null` explicite efface un champ. */
    if (valeur !== undefined) patchSql[colonne] = valeur;
  }
  if (Object.keys(patchSql).length === 0) {
    return { ok: false, error: "Rien à enregistrer." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_criteres_enregistrer", {
    p_buyer_profile_id: buyerProfileId,
    p_patch: patchSql,
    p_origine: origine,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(buyerProfileId);
  revalidatePath("/crm/acquereurs/reveil");
  return { ok: true };
}

// --- Enrichir la liste commune des critères -----------------------------------
const tagSchema = z.object({
  label: z.string().trim().min(2, "Libellé trop court.").max(60),
  famille: z.enum(FAMILLES_TAG).default("autre"),
});

/**
 * Ajoute un critère à la liste commune aux acquéreurs et aux biens.
 *
 * Sans cela, chacun écrirait « vue mer », « vue-mer », « Vue Mer » : trois
 * critères qui ne se croiseront jamais avec un bien. La liste s'enrichit donc
 * depuis l'interface, mais elle reste UNE liste — c'est la base qui dérive le
 * slug, et qui rend le critère existant plutôt que d'en créer un jumeau.
 */
export async function ajouterTagRechercheAction(
  input: unknown,
): Promise<ActionResult & { slug?: string }> {
  await requireCrmSession();
  const parsed = tagSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Saisie invalide." };
  }
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("crm_tag_recherche_ajouter", {
    p_label: parsed.data.label,
    p_famille: parsed.data.famille,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidatePath("/crm/acquereurs");
  return { ok: true, slug: typeof data === "string" ? data : undefined };
}

// --- Poser la relance à l'échéance de l'horizon --------------------------------
const reveilSchema = z.object({
  buyerProfileId: uuid,
  /** À qui confier la relance. Absent : le responsable du dossier. */
  assignee: uuid.nullable().optional(),
});

/**
 * Crée la tâche de relance d'un acquéreur dont l'horizon arrive.
 *
 * Idempotente côté base : deux clics, ou un clic depuis la liste et un depuis
 * la fiche, ne font pas deux tâches. On ne remet donc pas de garde ici — la
 * seule qui tienne est celle qui est dans la fonction.
 */
export async function creerTacheReveilAction(input: unknown): Promise<ActionResult> {
  await requireCrmSession();
  const parsed = reveilSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Saisie invalide." };
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("crm_buyer_reveil_tache", {
    p_buyer_profile_id: parsed.data.buyerProfileId,
    p_assignee: parsed.data.assignee ?? null,
  });
  if (error) return { ok: false, error: humanize(error.code, error.message) };
  revalidateBuyer(parsed.data.buyerProfileId);
  revalidatePath("/crm/acquereurs/reveil");
  revalidatePath("/crm/taches");
  return { ok: true };
}
