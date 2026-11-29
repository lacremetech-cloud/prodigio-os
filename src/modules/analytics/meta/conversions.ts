import type { SupabaseClient } from "@supabase/supabase-js";
import { envoyerConversionMeta, type MetaIdentity, type MetaSendOutcome } from "./capi";

/**
 * Les trois conversions suivies par Prodigio, dans le vocabulaire Meta :
 *
 *   • prospect                → `Lead`
 *   • inscription terminée    → `CompleteRegistration`  (entrée en discussion)
 *   • rendez-vous programmé   → `Schedule`              (visite)
 *
 * Chacune est émise **à l'instant du fait métier**, pas à l'affichage d'une
 * page : une demande déposée, une qualification validée par une personne, une
 * visite planifiée. C'est ce qui donne à Meta une conversion comparable d'une
 * campagne à l'autre.
 *
 * Les coordonnées du prospect ne sont jamais envoyées en clair : `capi.ts` les
 * normalise puis les hache. Le but n'est pas d'identifier quelqu'un chez Meta,
 * mais de rattacher une conversion à la publicité qui l'a produite.
 */

/** Un seul jour de granularité : rejouer le même fait le même jour ne compte qu'une fois. */
export function jour(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Coordonnées, attribution et bien d'UNE manifestation précise.
 *
 * C'est elle qui porte le `fbclid` de la publicité d'origine : sans lui, une
 * conversion survenue des semaines plus tard ne serait rattachée à aucune
 * campagne.
 *
 * Elle était auparavant relue sur la manifestation la plus RÉCENTE de la
 * personne. Pour un acquéreur intéressé par deux biens — un par campagne — une
 * visite sur Villa Jean Jaurès partait donc avec le clic d'une publicité Villa
 * Verdun : les deux campagnes se volaient leurs conversions. On lit désormais
 * la manifestation concernée, et elle seule.
 */
interface LigneInteret {
  contact_email: string | null;
  contact_phone: string | null;
  contact_first_name: string | null;
  contact_last_name: string | null;
  fbclid: string | null;
  origin_url: string | null;
  created_at: string | null;
  property_id: string | null;
  buyer_profile_id: string | null;
}

interface ContexteInteret {
  identity: MetaIdentity;
  sourceUrl: string | null;
  customData: Record<string, unknown> | undefined;
}

export async function contexteDeLaManifestation(
  supabase: SupabaseClient,
  interestId: string,
): Promise<ContexteInteret | null> {
  const { data } = await supabase
    .from("buyer_interests")
    .select(
      "contact_email, contact_phone, contact_first_name, contact_last_name, fbclid, origin_url, created_at, property_id, buyer_profile_id",
    )
    .eq("id", interestId)
    .maybeSingle();
  const ligne = data as LigneInteret | null;
  if (!ligne) return null;

  const bien = await bienDeLaManifestation(supabase, interestId);

  return {
    identity: {
      email: ligne.contact_email,
      phone: ligne.contact_phone,
      firstName: ligne.contact_first_name,
      lastName: ligne.contact_last_name,
      externalId: ligne.buyer_profile_id,
      fbclid: ligne.fbclid,
      clickedAt: ligne.created_at,
      // Ni IP ni user-agent ici : la conversion est déclenchée depuis le CRM,
      // le navigateur présent est celui du commercial. L'envoyer dégraderait
      // la correspondance au lieu de l'améliorer.
    },
    sourceUrl: ligne.origin_url,
    customData: donneesDuBien(bien?.nom ?? null, bien?.id ?? null),
  };
}

/**
 * Le bien d'une manifestation. Lu en base plutôt que transmis par l'appelant :
 * c'est la même règle de libellé partout (titre commercial, sinon nom de
 * projet), et le dépôt du formulaire n'a pas à la connaître.
 */
export async function bienDeLaManifestation(
  supabase: SupabaseClient,
  interestId: string,
): Promise<{ id: string; nom: string | null } | null> {
  const { data } = await supabase
    .from("buyer_interests")
    .select("property_id, properties(commercial_title, project_name)")
    .eq("id", interestId)
    .maybeSingle();
  const ligne = data as {
    property_id: string | null;
    properties: { commercial_title: string | null; project_name: string | null } | null;
  } | null;
  if (!ligne?.property_id) return null;
  return {
    id: ligne.property_id,
    nom: ligne.properties?.commercial_title || ligne.properties?.project_name || null,
  };
}

/**
 * Le bien concerné, dans le vocabulaire de Meta.
 *
 * Il permet de ventiler les conversions PAR BIEN dans le Gestionnaire de
 * publicités, sans dépendre du nom donné aux campagnes. L'identifiant du bien
 * accompagne le libellé : un nom commercial peut changer, pas lui.
 */
export function donneesDuBien(
  nom: string | null,
  propertyId: string | null,
): Record<string, unknown> | undefined {
  const data: Record<string, unknown> = {};
  if (nom) data.content_name = nom;
  if (propertyId) data.content_ids = [propertyId];
  if (nom || propertyId) data.content_category = "bien_immobilier";
  return Object.keys(data).length > 0 ? data : undefined;
}

/**
 * ENREGISTRE LE RESULTAT. C'est tout l'objet de ce journal.
 *
 * Le resultat d'un envoi etait deja connu et type — envoye, ou non envoye
 * avec son motif — et il etait simplement JETE par `enArrierePlan`. C'est
 * pour cela que la conversion « rendez-vous programme » est restee cassee du
 * 14 au 19 octobre sans que personne le voie : cinq jours pendant lesquels
 * l'optimisation des campagnes travaillait sans ses meilleurs signaux.
 *
 * Le journal ne doit JAMAIS faire echouer ce qu'il observe : une visite
 * planifiee reste planifiee, meme si sa trace ne s'ecrit pas. D'ou le
 * `catch` muet ici, et le `exception when others` cote base.
 */
export async function tracer(
  supabase: SupabaseClient | null | undefined,
  eventName: string,
  eventId: string | null,
  interestId: string | null,
  resultat: MetaSendOutcome,
): Promise<MetaSendOutcome> {
  if (!supabase) return resultat;
  try {
    await supabase.rpc("crm_meta_conversion_log", {
      p_event_name: eventName,
      p_resultat: resultat.sent ? "envoyee" : resultat.reason,
      p_interest_id: interestId,
      p_event_id: eventId,
      p_detail: null,
    });
  } catch {
    /* Volontairement muet : voir ci-dessus. */
  }
  return resultat;
}

/** `Lead` — une demande vient d'être déposée depuis un tunnel. */
export async function conversionProspect(input: {
  interestId: string;
  identity: MetaIdentity;
  sourceUrl?: string | null;
  propertyName?: string | null;
  propertyId?: string | null;
  /** Pour la trace. Facultatif : un appelant sans client reste fonctionnel. */
  supabase?: SupabaseClient | null;
}): Promise<MetaSendOutcome> {
  const eventId = `lead-${input.interestId}`;
  const envoi = await envoyerConversionMeta({
    eventName: "Lead",
    eventId,
    eventSourceUrl: input.sourceUrl ?? null,
    identity: input.identity,
    customData: donneesDuBien(input.propertyName ?? null, input.propertyId ?? null),
  });
  /* C'est la conversion la plus FREQUENTE : celle dont la panne couterait le
     plus cher, et donc celle qu'il faut le plus surveiller. */
  return tracer(input.supabase, "Lead", eventId, input.interestId, envoi);
}

/**
 * La même conversion est-elle déjà partie ? Meta ne dédoublonne un même
 * `event_id` que sur 48 heures : un dossier revenu « en discussion » une
 * semaine plus tard aurait compté deux fois. Le journal le sait, par une
 * fonction qui ne rend qu'un booléen (il n'est lisible que de l'encadrement).
 * Une lecture impossible n'empêche pas l'envoi : mieux vaut un doublon
 * qu'une conversion perdue.
 */
export async function dejaEnvoyee(supabase: SupabaseClient, eventId: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc("crm_meta_conversion_deja_envoyee", { p_event_id: eventId });
    return !error && data === true;
  } catch {
    return false;
  }
}

/**
 * La manifestation à laquelle rattacher une conversion quand le fait concerne
 * la personne sans bien précis (panneau de traitement, « Général ») : la plus
 * récente, celle de la dernière publicité qui l'a amenée.
 */
export async function manifestationLaPlusRecente(
  supabase: SupabaseClient,
  buyerProfileId: string,
  /** Seulement les demandes de ce bien (une offre porte sur un bien). */
  propertyId: string | null = null,
): Promise<string | null> {
  let requete = supabase.from("buyer_interests").select("id").eq("buyer_profile_id", buyerProfileId);
  if (propertyId) requete = requete.eq("property_id", propertyId);
  const { data } = await requete
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

/**
 * `CompleteRegistration` — le dossier entre en discussion : quelqu'un a répondu
 * et la conversation est réelle. C'est une décision humaine, jamais un score.
 * Une seule fois par manifestation : si elle est déjà partie, on le note et on
 * n'envoie rien.
 */
export async function conversionInscriptionTerminee(
  supabase: SupabaseClient,
  interestId: string,
  /** Le moment du fait ; maintenant par défaut. Le rattrapage passe l'heure réelle. */
  at: Date = new Date(),
): Promise<MetaSendOutcome> {
  const eventId = `qualifie-${interestId}`;
  if (await dejaEnvoyee(supabase, eventId)) {
    return tracer(supabase, "CompleteRegistration", eventId, interestId, { sent: false, reason: "deja_envoyee" });
  }
  const contexte = await contexteDeLaManifestation(supabase, interestId);
  if (!contexte) {
    return tracer(supabase, "CompleteRegistration", eventId, interestId, {
      sent: false,
      reason: "sans_correspondance",
    });
  }
  const envoi = await envoyerConversionMeta({
    eventName: "CompleteRegistration",
    // Une manifestation n'entre en discussion qu'une fois. L'identifiant porte
    // la MANIFESTATION et non la personne : quelqu'un qui entre en discussion
    // sur deux biens produit deux conversions, une par campagne, ce qui est
    // bien ce qui s'est passé.
    eventId,
    eventTime: at,
    eventSourceUrl: contexte.sourceUrl,
    identity: contexte.identity,
    customData: contexte.customData,
  });
  return tracer(supabase, "CompleteRegistration", eventId, interestId, envoi);
}

/** `Schedule` — une visite est programmée pour ce dossier. */
export async function conversionRendezVous(
  supabase: SupabaseClient,
  interestId: string,
  at: Date = new Date(),
): Promise<MetaSendOutcome> {
  const eventId = `visite-${interestId}-${jour(at)}`;
  // Le même jour, la même visite ne part qu'une fois (Kanban, puis panneau).
  if (await dejaEnvoyee(supabase, eventId)) {
    return tracer(supabase, "Schedule", eventId, interestId, { sent: false, reason: "deja_envoyee" });
  }
  const contexte = await contexteDeLaManifestation(supabase, interestId);
  if (!contexte) {
    return tracer(supabase, "Schedule", eventId, interestId, {
      sent: false,
      reason: "sans_correspondance",
    });
  }
  const envoi = await envoyerConversionMeta({
    eventName: "Schedule",
    // Une manifestation peut revenir en visite plus tard — c'est alors une
    // vraie seconde conversion. Mais glisser la carte deux fois le même jour
    // n'en est pas une : la date entre dans l'identifiant, l'heure non.
    eventId,
    eventTime: at,
    eventSourceUrl: contexte.sourceUrl,
    identity: contexte.identity,
    customData: contexte.customData,
  });
  return tracer(supabase, "Schedule", eventId, interestId, envoi);
}

/**
 * `PageView` — une page d'un bien vient d'être vue.
 *
 * Seul événement émis pour quelqu'un qui n'a encore rien laissé. Il n'ouvre
 * aucune audience de reciblage : un visiteur anonyme ne donne pas de quoi en
 * construire une. Ce qu'il donne, et c'est tout ce qu'on lui demande, c'est le
 * nombre de visites en face du nombre de demandes.
 *
 * L'identifiant vient de la page et non du serveur : si la balise part deux
 * fois (reprise réseau, onglet restauré), Meta dédoublonne de lui-même. Deux
 * visites réelles portent, elles, deux identifiants différents.
 */
export function conversionVisite(input: {
  eventId: string;
  identity: MetaIdentity;
  sourceUrl?: string | null;
  propertyName?: string | null;
}): Promise<MetaSendOutcome> {
  return envoyerConversionMeta({
    eventName: "PageView",
    eventId: input.eventId,
    eventSourceUrl: input.sourceUrl ?? null,
    identity: input.identity,
    customData: donneesDuBien(input.propertyName ?? null, null),
  });
}
