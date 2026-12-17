/**
 * Types Supabase (écrits à la main, alignés sur les migrations
 * `supabase/migrations/*.sql`).
 *
 * - Le funnel public n'interagit qu'avec la fonction `submit_mandate_funnel`.
 * - Le CRM interne (authentifié) lit les tables sous RLS et écrit UNIQUEMENT via
 *   les fonctions `crm_*` (SECURITY DEFINER). Aucune écriture directe de table.
 *
 * Une génération automatique (`supabase gen types`) pourra remplacer ce fichier ;
 * il reste ici la source de vérité typée du back-office.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

/**
 * Résultat renvoyé par la fonction SQL `submit_mandate_funnel`.
 *
 * `accepted` reste l'accusé public neutre. `created` et `opportunity_id` sont
 * destinés au **serveur uniquement** (déclenchement d'une alerte Slack sans
 * doublon) : l'action Next ne les renvoie JAMAIS au navigateur. `created=true`
 * uniquement pour l'appel qui a réellement inséré la soumission ; `opportunity_id`
 * présent seulement dans ce cas. La neutralité (existence de contact) est préservée.
 */
export interface SubmitMandateFunnelResult {
  accepted: boolean;
  created?: boolean;
  opportunity_id?: string | null;
}

// --- Lignes des tables lues par le CRM (sous RLS) ----------------------------

export type ContactRow = {
  id: string;
  created_at: string;
  updated_at: string;
  kind: "personne_physique" | "personne_morale";
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  email: string | null;
  phone: string | null;
  preferred_channel: "telephone" | "email" | "indifferent" | null;
  status: string;
  /**
   * `invalide` retire ce numéro de la file d'appels — jusqu'à correction : un
   * déclencheur en base le repasse à `ok` dès que le numéro change. Le dossier,
   * lui, reste ouvert : on a perdu un numéro, pas une personne.
   */
  phone_status: "ok" | "invalide";
  /**
   * Renseigné quand le MOBILE correspond à un contact existant mais que le nom
   * ne concorde pas. Signalement, jamais une fusion : conjoint, collègue ou
   * chiffre mal saisi sont indiscernables automatiquement.
   */
  doublon_probable_de: string | null;
}

export type OpportunityRow = {
  id: string;
  created_at: string;
  updated_at: string;
  pipeline_stage: string;
  segment: string;
  processing_status: "non_affecte" | "affecte" | "clos";
  source: string;
  property_type: string | null;
  location_city: string | null;
  location_postal_code: string | null;
  location_country: string | null;
  estimated_value_band: string | null;
  sale_horizon: string | null;
  mandate_situation: string | null;
  loss_reason: string | null;
  recommended_priority: string | null;
  compatibility_score: number | null;
  maturity_score: number | null;
  score_version: string | null;
  outcome: string | null;
  outcome_reason: string | null;
  outcome_recorded_by: string | null;
  outcome_recorded_at: string | null;
  segment_decided_by: string | null;
  segment_decided_at: string | null;
  segment_decision_reason: string | null;
  segment_is_derogation: boolean;
  // Décision d'ÉLIGIBILITÉ (distincte du segment) — voir migration estimation → mandat.
  eligibility_decision:
    | "parcours_premium_prodigio"
    | "agence_classique"
    | "non_retenu"
    | "a_completer"
    | null;
  eligibility_reason: string | null;
  eligibility_decided_by: string | null;
  eligibility_decided_at: string | null;
  eligibility_is_derogation: boolean;
  eligibility_derogation_reason: string | null;
  outcome_reason_code: string | null;
}

export type FunnelSubmissionRow = {
  id: string;
  created_at: string;
  funnel_key: string;
  funnel_version: string;
  landing: string | null;
  variant: string | null;
  property_type: string | null;
  location_city: string | null;
  location_postal_code: string | null;
  location_country: string | null;
  estimated_value_band: string | null;
  sale_horizon: string | null;
  mandate_situation: string | null;
  contact_first_name: string | null;
  contact_last_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  contact_preference: string | null;
  contact_recall_preference: string | null;
  /** `true` accordé, `false` demandé puis refusé, `null` JAMAIS demandé. */
  consent_given: boolean | null;
  consent_notice_version: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  fbclid: string | null;
  gclid: string | null;
  origin_url: string | null;
  referrer: string | null;
  first_touch: Json | null;
  last_touch: Json | null;
  processing_status: string;
  resolution: string | null;
  contact_id: string | null;
  opportunity_id: string | null;
  compatibility_score: number | null;
  maturity_score: number | null;
  operational_priority: string | null;
  public_appreciation: string | null;
  score_version: string | null;
  score_breakdown: Json | null;
  normalized_answers: Json | null;
  raw_answers: Json | null;
}

export type OpportunityContactRow = {
  id: string;
  created_at: string;
  opportunity_id: string;
  contact_id: string;
  role: string;
  is_primary: boolean;
}

export type OrganizationRow = {
  id: string;
  created_at: string;
  updated_at: string;
  slug: string;
  name: string;
  kind: "operateur_prodigio" | "agence_partenaire";
  status: "actif" | "suspendu";
}

export type OrganizationMembershipRow = {
  id: string;
  created_at: string;
  updated_at: string;
  user_id: string;
  organization_id: string;
  role:
    | "administrateur"
    | "manager"
    | "setter"
    | "agent_immobilier"
    | "partenaire_lecture";
  status: "actif" | "suspendu";
  /**
   * Reçoit-il les alertes de lead PAR E-MAIL ?
   *
   * Faux pour qui les lit ailleurs : l'agence les suit dans Slack et ne veut
   * pas les recevoir une seconde fois. Ne touche ni l'accès au CRM, ni le
   * rôle, ni les biens suivis, ni Slack — il ne coupe que l'e-mail.
   *
   * Lu par `crm_recap_recipients()`, jamais depuis un écran.
   */
  recoit_alertes_email: boolean;
  /**
   * Jour de bascule du masquage des coordonnees acquereur, heure de Paris.
   *
   * Les dossiers crees A PARTIR de ce jour ont, pour ce membre, leurs
   * coordonnees masquees (nom abrege, telephone et e-mail remplaces) et
   * deviennent en LECTURE SEULE. Les dossiers anterieurs restent entiers.
   *
   * `null` -- le cas de tout le monde -- ne masque rien. Posee par migration,
   * comme `recoit_alertes_email`. Voir `crm_dossier_hors_masquage` en base et
   * `src/modules/crm/auth/coordonnees.ts` cote ecrans.
   */
  coordonnees_masquees_depuis_le: string | null;
}

export type CrmRoleToken =
  | "administrateur"
  | "manager"
  | "setter"
  | "agent_immobilier"
  | "partenaire_lecture";

export type OrganizationInvitationRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  role: CrmRoleToken;
  status: "en_attente" | "acceptee" | "revoquee";
  invited_by: string | null;
  expires_at: string;
  sent_at: string | null;
  accepted_at: string | null;
  accepted_by: string | null;
  revoked_at: string | null;
  revoked_by: string | null;
  auth_user_id: string | null;
  metadata: Json | null;
};

/** Ligne renvoyée par `crm_list_team` (annuaire enrichi, admin only). */
export type TeamMemberRow = {
  user_id: string;
  email: string | null;
  role: CrmRoleToken;
  status: "actif" | "suspendu";
  organization_id: string;
  member_since: string;
  last_sign_in_at: string | null;
};

/** Ligne renvoyée par `crm_list_invitations` (statut effectif dérivé). */
export type InvitationListRow = {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  role: CrmRoleToken;
  status: "en_attente" | "acceptee" | "revoquee" | "expiree";
  organization_id: string;
  created_at: string;
  expires_at: string;
  sent_at: string | null;
  accepted_at: string | null;
  revoked_at: string | null;
  invited_by: string | null;
};

/** Ligne renvoyée par `crm_my_pending_invitation` (écran d'acceptation). */
export type MyPendingInvitationRow = {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  role: CrmRoleToken;
  organization_name: string;
  expires_at: string;
  status: "en_attente" | "acceptee" | "revoquee" | "expiree";
};

// --- Planification des estimations & Google Calendar (V1) --------------------

export type CalendarConnectionRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  user_id: string;
  provider: "google";
  google_account_email: string | null;
  google_calendar_id: string | null;
  google_calendar_summary: string | null;
  scope: string | null;
  status: "connecte" | "deconnecte" | "erreur" | "revoque";
  last_error: string | null;
  connected_at: string | null;
  last_synced_at: string | null;
  metadata: Json | null;
};

/**
 * Jetons Google CHIFFRÉS au repos. Lue / écrite UNIQUEMENT côté serveur via le
 * client admin (rôle de service) — jamais exposée au navigateur ni sous RLS.
 */
export type CalendarCredentialRow = {
  connection_id: string;
  updated_at: string;
  access_token_encrypted: string | null;
  refresh_token_encrypted: string | null;
  token_type: string | null;
  scope: string | null;
  access_token_expires_at: string | null;
};

export type EstimationAppointmentStatus =
  | "planifie"
  | "confirme"
  | "realise"
  | "annule"
  | "absent"
  | "a_replanifier";

export type EstimationAppointmentRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  opportunity_id: string;
  agent_user_id: string;
  created_by_user_id: string | null;
  starts_at: string;
  ends_at: string;
  timezone: string;
  address: string | null;
  owner_contact_id: string | null;
  owner_email: string | null;
  owner_name: string | null;
  status: EstimationAppointmentStatus;
  google_calendar_id: string | null;
  google_event_id: string | null;
  google_html_link: string | null;
  idempotency_key: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
  internal_notes: string | null;
  metadata: Json | null;
};

/** Ligne renvoyée par `calendar_list_bookable_agents`. */
export type BookableAgentRow = {
  user_id: string;
  email: string | null;
  role: string;
  calendar_id: string | null;
  calendar_summary: string | null;
  status: string;
};

// --- Résultat d'estimation → décision d'éligibilité → mandat → bien (V1) -----

export type EstimationReportOutcome =
  | "realisee"
  | "proprietaire_absent"
  | "rdv_annule"
  | "estimation_impossible"
  | "nouveau_rdv_necessaire";

export type EstimationReportRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  opportunity_id: string;
  appointment_id: string | null;
  outcome: EstimationReportOutcome;
  performed_at: string | null;
  performed_by: string | null;
  value_low_cents: number | null;
  value_recommended_cents: number | null;
  value_high_cents: number | null;
  owner_expected_cents: number | null;
  property_condition: string | null;
  strengths: string | null;
  risks: string | null;
  owner_project_summary: string | null;
  confidential_notes: string | null;
  agent_recommendation: string | null;
  next_action: string | null;
  next_action_at: string | null;
  created_by: string | null;
  updated_by: string | null;
};

export type EconomicRuleSetRow = {
  id: string;
  created_at: string;
  updated_at: string;
  name: string;
  segment: string;
  organization_id: string | null;
  effective_from: string;
  effective_to: string | null;
  fee_basis: "HT" | "TTC" | "a_confirmer";
  prodigio_share_pct: number | null;
  partner_share_pct: number | null;
  status: "actif" | "inactif";
  version: number;
  created_by: string | null;
  notes: string | null;
};

export type MandateStatus =
  | "brouillon"
  | "propose"
  | "en_attente_signature"
  | "signe"
  | "refuse"
  | "expire"
  | "annule";

export type MandateRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  opportunity_id: string;
  holder_organization_id: string | null;
  mandate_type: string | null;
  is_exclusive: boolean | null;
  mandate_number: string | null;
  status: MandateStatus;
  proposed_at: string | null;
  signed_at: string | null;
  start_date: string | null;
  expires_at: string | null;
  end_reason_code: string | null;
  end_reason: string | null;
  economic_snapshot: Json | null;
  signed_document_id: string | null;
  created_by: string | null;
  last_modified_by: string | null;
};

export type MandateDocumentKind =
  | "mandat_propose"
  | "mandat_signe"
  | "estimation_avis_valeur"
  | "piece_interne";

export type MandateDocumentRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  opportunity_id: string;
  mandate_id: string | null;
  kind: MandateDocumentKind;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  status: "actif" | "supprime";
  uploaded_by: string | null;
  deleted_by: string | null;
  deleted_at: string | null;
};

export type PropertyStatus =
  | "preparation_a_lancer"
  | "collecte_en_cours"
  | "strategie_en_cours"
  | "production_en_cours"
  | "validation_avant_lancement"
  | "pret_a_lancer"
  | "en_diffusion"
  | "suspendu"
  | "archive";

/** Porte d'entrée du bien dans la Fabrique — voir docs/03-DOMAIN-MODEL.md. */
export type PropertyCommercializationOrigin =
  | "mandat_prodigio"
  | "partenaire_commercialisation";

export type PropertyRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  // Nuls pour un bien partenaire (`partenaire_commercialisation`) : ce bien
  // n'est issu d'aucun mandat Prodigio. La cohérence (mandat+opportunité OU
  // organisation porteuse) est garantie par une contrainte en base.
  opportunity_id: string | null;
  mandate_id: string | null;
  holder_organization_id: string | null;
  commercialization_origin: PropertyCommercializationOrigin;
  status: PropertyStatus;
  created_by: string | null;
  // Identité (Fabrique de biens V1) — additive.
  project_name: string | null;
  commercial_title: string | null;
  property_type: string | null;
  address_line: string | null;
  location_city: string | null;
  location_postal_code: string | null;
  location_country: string | null;
  surface_m2: number | null;
  land_m2: number | null;
  rooms: number | null;
  bedrooms: number | null;
  year_built: number | null;
  arch_style: string | null;
  description: string | null;
  history: string | null;
  signature_detail: string | null;
  responsible_user_id: string | null;
  main_media_id: string | null;
  ready_at: string | null;
  ready_by: string | null;
  status_reason: string | null;
  /** Lien de l'espace de travail du bien (Drive). Le CRM mène aux documents, il ne les héberge pas. */
  workspace_url: string | null;
};

export type PropertyPositioningRow = {
  property_id: string;
  created_at: string;
  updated_at: string;
  central_promise: string | null;
  value_pillars: string | null;
  differentiators: string | null;
  emotional_details: string | null;
  ideal_buyer_profile: string | null;
  buyer_locations: string | null;
  buyer_motivation: string | null;
  target_zones: string | null;
  ad_angles: string | null;
  do_not_communicate: string | null;
  brand_name: string | null;
  validated: boolean;
  validated_by: string | null;
  validated_at: string | null;
  updated_by: string | null;
};

export type PropertyMediaKind =
  | "photo"
  | "video"
  | "drone"
  | "plan"
  | "rendu"
  | "couverture"
  | "autre";

export type PropertyMediaRightsStatus =
  | "a_verifier"
  | "libre"
  | "sous_licence"
  | "restreint";

export type PropertyMediaRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  property_id: string;
  kind: PropertyMediaKind;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  title: string | null;
  rights_status: PropertyMediaRightsStatus;
  status: "actif" | "supprime";
  uploaded_by: string | null;
  deleted_by: string | null;
  deleted_at: string | null;
};

export type PropertyDocumentCategory =
  | "mandat"
  | "diagnostic"
  | "plan"
  | "titre"
  | "legal"
  | "copropriete"
  | "autorisation"
  | "libre";

export type PropertyDocumentRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  property_id: string;
  category: PropertyDocumentCategory;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  doc_status: "a_valider" | "valide" | "obsolete";
  visibility: "interne" | "restreint";
  status: "actif" | "supprime";
  uploaded_by: string | null;
  deleted_by: string | null;
  deleted_at: string | null;
};

export type PropertyProductionKind =
  | "photographie"
  | "video"
  | "drone"
  | "redaction"
  | "positionnement"
  | "identite_visuelle"
  | "site_dedie"
  | "brochure"
  | "publicites"
  | "funnel_acquereur"
  | "validation_finale";

export type PropertyProductionStatus =
  | "a_faire"
  | "en_cours"
  | "en_revue"
  | "termine"
  | "valide"
  | "bloque";

export type PropertyProductionItemRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  property_id: string;
  kind: PropertyProductionKind;
  status: PropertyProductionStatus;
  assignee_user_id: string | null;
  due_at: string | null;
  notes: string | null;
  deliverable_url: string | null;
  blocker: string | null;
  validated_at: string | null;
  created_by: string | null;
  updated_by: string | null;
};

// --- Expérience publique & funnel acquéreur (V1) -----------------------------

export type PublicationStatus =
  | "brouillon"
  | "en_preparation"
  | "pret_a_publier"
  | "publie"
  | "depublie"
  | "archive";

/**
 * Ouverture d'une brochure par son lien court. Écrit UNIQUEMENT par la route
 * de redirection, via le rôle service ; lu par les membres de l'organisation.
 */
export type BrochureOpenRow = {
  id: string;
  occurred_at: string;
  property_id: string;
  slug: string;
  /** Vide tant que le lien ne porte qu'un code de bien, et non de personne. */
  buyer_interest_id: string | null;
  user_agent: string | null;
  referer: string | null;
};

export type PropertyPublicConfigRow = {
  property_id: string;
  /** Collecte des demandes acquéreur — INDÉPENDANTE de `publication_status`. */
  buyer_form_status: "inactif" | "actif";
  /** Destination remise après un dépôt valide ; jamais exposée avant. */
  buyer_form_brochure_url: string | null;
  /**
   * La même, pour les parcours anglais. Vide = on sert l'adresse française :
   * une brochure dans la mauvaise langue vaut mieux qu'aucune brochure, et les
   * deux villas de Cassis n'ont pas de version anglaise.
   */
  buyer_form_brochure_url_en: string | null;
  /** Message WhatsApp pré-écrit DE CE BIEN ; `[Prénom]` y est substitué. */
  whatsapp_message: string | null;
  /** Qui signe le SMS et le premier e-mail automatiques de CE bien. */
  contact_signature: string | null;
  /** Origines autorisées à embarquer le formulaire (`frame-ancestors`). */
  buyer_form_allowed_origins: string[];
  /**
   * Adresse appelée après un dépôt accepté : une automatisation externe y
   * envoie l'accusé de réception (SMS avec le lien du dossier). Une par bien,
   * pour qu'un nouveau bien se configure sans redéployer. Jamais exposée au
   * visiteur, ni par `buyer_form_context`.
   */
  buyer_form_webhook_url: string | null;
  /**
   * Code court du lien de brochure (`brochure.prodigio.fr/<code>`). Distinct
   * du slug vitrine : celui-ci sert le référencement et peut changer, alors
   * que le code est gravé dans des SMS déjà reçus et ne peut plus bouger.
   */
  brochure_slug: string | null;
  created_at: string;
  updated_at: string;
  slug: string | null;
  public_name: string | null;
  tagline: string | null;
  intro: string | null;
  story: string | null;
  experience_text: string | null;
  architecture_text: string | null;
  pillars: string | null;
  highlighted_features: string | null;
  emotional_details: string | null;
  environment_text: string | null;
  sections_config: Json | null;
  hero_media_id: string | null;
  main_public_media_id: string | null;
  social_image_media_id: string | null;
  cta_label: string | null;
  show_price: boolean;
  price_label: string | null;
  public_location: string | null;
  reference_value_cents: number | null;
  seo_index: boolean;
  seo_title: string | null;
  seo_description: string | null;
  privacy_reviewed: boolean;
  validated: boolean;
  validated_by: string | null;
  validated_at: string | null;
  publication_status: PublicationStatus;
  published_snapshot_id: string | null;
  first_published_at: string | null;
  published_at: string | null;
  published_by: string | null;
  updated_by: string | null;
};

export type PropertyPublicMediaKind =
  | "photo"
  | "video"
  | "drone"
  | "rendu"
  | "plan"
  | "couverture";

export type PropertyPublicMediaRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  property_id: string;
  source_media_id: string | null;
  kind: PropertyPublicMediaKind;
  storage_path: string;
  public_path: string | null;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  alt_text: string | null;
  caption: string | null;
  sort_order: number;
  approved: boolean;
  status: "actif" | "supprime";
  uploaded_by: string | null;
  deleted_by: string | null;
  deleted_at: string | null;
};

export type PropertyPublicSnapshotRow = {
  id: string;
  created_at: string;
  property_id: string;
  version: number;
  slug: string;
  seo_index: boolean;
  content: Json;
  published_by: string | null;
};

export type BuyerReviewStatus = "nouveau" | "consulte" | "traite";

export type BuyerInterestRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  property_id: string;
  contact_id: string | null;
  funnel_key: string;
  funnel_version: string;
  idempotency_key: string;
  raw_answers: Json;
  normalized_answers: Json;
  project_nature: string | null;
  budget_band: string | null;
  /**
   * Réponse du formulaire **universel** à « Avez-vous un projet ? Si oui, quel
   * est votre budget ? ». Le champ historique `budget_band` reste vide : il n'y
   * a aucune conversion entre les deux, et c'est voulu.
   */
  budget_choice: string | null;
  /**
   * Étape commerciale de CETTE manifestation.
   *
   * Elle a vécu sur la personne entre le 14/10/2026 et la reprise par bien :
   * caler une visite sur un projet déplaçait aussi ses autres intérêts, et
   * Philippe Richoux apparaissait « visite planifiée » sous Les Airelles alors
   * qu'il avait visité Verdun. Elle est de nouveau portée par le bien, dans le
   * MÊME vocabulaire des neuf étapes — il n'y en a qu'un.
   *
   * La personne garde la sienne : le résumé du plus avancé de ses biens. Ce
   * qui lui appartient vraiment — « à rappeler », « mauvais numéro »,
   * « vivier » — n'en est jamais délogé par un second bien.
   */
  pipeline_stage: BuyerPipelineStage;
  /**
   * L'étape que portait cette manifestation AVANT la reprise du 14/10/2026,
   * dans son vocabulaire d'origine ; `null` pour les dépôts postérieurs, les
   * seuls où la colonne n'a jamais rien décrit. Archive, en lecture seule :
   * c'est ce que `reprise.ts` présente comme de l'histoire.
   */
  etape_figee_avant_reprise: string | null;
  /**
   * Renseigné quand cette ligne redouble une autre manifestation du même
   * couple (personne, bien) : elle pointe celle qui fait foi.
   *
   * On marque, on ne supprime pas : une ligne en trop porte sa clé
   * d'idempotence, parfois une activité, et le plus souvent une conversion
   * Meta déjà envoyée. Elle ne compte ni dans les listes, ni dans le résumé
   * porté par la personne, mais elle reste vérifiable.
   */
  doublon_de: string | null;
  /**
   * Jugement commercial sur CETTE manifestation, confirmé par la personne qui
   * appelle. Il ne se déduit ni du budget déclaré, ni d'un appel sans réponse :
   * un gros potentiel injoignable reste un gros potentiel.
   *
   * À ne pas confondre avec `BuyerProfileRow.qualification_status`, dont le
   * vocabulaire est plus ancien ET de sens différent — son « non_qualifie »
   * veut dire « pas encore qualifié », celui-ci veut dire « écarté ».
   */
  qualification: BuyerQualification;
  qualification_reason: string | null;
  qualification_by: string | null;
  qualification_at: string | null;
  outcome: "gagne" | "perdu" | null;
  outcome_reason: string | null;
  outcome_recorded_by: string | null;
  outcome_recorded_at: string | null;
  financing: string | null;
  purchase_horizon: string | null;
  decision_mode: string | null;
  availability: string | null;
  residence_country: string | null;
  residence_area: string | null;
  contact_first_name: string | null;
  contact_last_name: string | null;
  contact_email: string | null;
  contact_email_raw: string | null;
  contact_phone: string | null;
  contact_phone_raw: string | null;
  contact_preference: string | null;
  contact_recall_preference: string | null;
  /** `true` accordé, `false` demandé puis refusé, `null` JAMAIS demandé. */
  consent_given: boolean | null;
  consent_notice_version: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  fbclid: string | null;
  gclid: string | null;
  origin_url: string | null;
  referrer: string | null;
  first_touch: Json | null;
  last_touch: Json | null;
  user_agent: string | null;
  budget_score: number | null;
  maturity_score: number | null;
  financing_score: number | null;
  availability_score: number | null;
  overall_score: number | null;
  priority: string | null;
  score_version: string | null;
  score_breakdown: Json | null;
  review_status: BuyerReviewStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  resolution: "nouveau_contact" | "contact_existant" | null;
  /** Dossier acquéreur consolidé auquel cet intérêt est rattaché. */
  buyer_profile_id: string | null;
};

// --- CRM Acquéreurs ----------------------------------------------------------

/**
 * Étape de TRAITEMENT d'un acquéreur (distincte du pipeline Mandats).
 *
 * Deux vocabulaires cohabitent le temps de la bascule des écrans :
 *
 *  • les SEPT valeurs du haut sont les nouvelles. Elles vivent sur la
 *    PERSONNE (`buyer_profiles.pipeline_stage`) depuis la reprise du
 *    14/10/2026, et c'est la seule source de vérité ;
 *  • les cinq suivantes sont l'ancien vocabulaire, figé sur les
 *    manifestations (`buyer_interests.pipeline_stage`) à titre d'historique.
 *    Aucun écran ne devra plus les lire une fois la bascule terminée.
 *
 * Elles sont réunies ici plutôt que séparées parce que les deux colonnes
 * portent le même type côté base, et qu'un type trop étroit ferait échouer la
 * compilation sur des lectures d'historique parfaitement légitimes.
 */
export type BuyerPipelineStage =
  // Le vocabulaire en service, porté par la personne, dans l'ordre des colonnes.
  | "a_contacter"
  | "a_rappeler"
  | "r1_planifie"
  | "en_discussion"
  | "visite_planifiee"
  | "offre_en_cours"
  | "pas_interesse"
  | "vivier"
  | "mauvais_numero"
  // Figé — historique des manifestations, antérieur au 14/10/2026.
  | "nouveau"
  | "visite"
  | "offre"
  | "gagne"
  | "perdu";

/**
 * Qualification portée par la PERSONNE. Quatre valeurs depuis la reprise du
 * 14/10/2026 : qualifier quelqu'un sur une villa le qualifie partout.
 * Jamais déduite d'un budget déclaré — c'est un jugement, posé par quelqu'un
 * qui a eu la personne au téléphone.
 */
export type BuyerQualificationPersonne =
  | "a_qualifier"
  | "qualifie"
  | "gros_potentiel"
  | "non_qualifie";

/** FIGÉ — ancienne qualification du profil, conservée pour la traçabilité. */
export type BuyerQualificationStatus = "non_qualifie" | "en_cours" | "qualifie" | "ecarte";

/**
 * Qualification portée par la MANIFESTATION (une par projet). Cinq valeurs,
 * une seule à la fois, et c'est elle — et elle seule — qui colore la ligne.
 */
export type BuyerQualification =
  | "a_qualifier"
  | "gros_potentiel"
  | "qualifie"
  | "en_reflexion"
  | "non_qualifie";

/** Recommandation opérationnelle DÉRIVÉE des scores (≠ qualification humaine). */
export type BuyerRecommendedPriority = "prioritaire" | "a_qualifier" | "a_suivre";

export type BuyerOutcome = "gagne" | "perdu";

export type BuyerProfileRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  contact_id: string;
  /** Où en est le TRAITEMENT. Source de vérité depuis la reprise du 14/10. */
  pipeline_stage: BuyerPipelineStage;
  /**
   * Ce qu'on pense du POTENTIEL de la personne. Source de vérité depuis la
   * reprise du 14/10 : qualifier quelqu'un sur une villa le qualifie partout.
   */
  qualification: BuyerQualificationPersonne;
  qualification_reason: string | null;
  qualification_by: string | null;
  qualification_at: string | null;
  /** FIGÉ — ancienne qualification, conservée pour la traçabilité. */
  qualification_status: BuyerQualificationStatus;
  qualified_by: string | null;
  qualified_at: string | null;
  recommended_priority: BuyerRecommendedPriority | null;
  best_overall_score: number | null;
  interest_count: number;
  first_interest_at: string | null;
  last_interest_at: string | null;
  last_activity_at: string | null;
  origin_funnel_key: string | null;
  first_touch: Json | null;
  last_touch: Json | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  outcome: BuyerOutcome | null;
  outcome_reason: string | null;
  outcome_recorded_by: string | null;
  outcome_recorded_at: string | null;
  offer_amount_cents: number | null;
  offer_property_id: string | null;
  offer_recorded_by: string | null;
  offer_recorded_at: string | null;
  created_by: string | null;
  /**
   * Archivage — `null` = fiche active. Les listes et les compteurs ne
   * retiennent que les fiches dont c'est `null`. Réservé à l'administrateur
   * (`crm_buyer_archive`), et réversible (`crm_buyer_desarchive`).
   */
  archive_le: string | null;
  archive_par: string | null;
  archive_motif: string | null;
  /**
   * Budget retenu par l'équipe quand la réponse au formulaire est fausse.
   * NULL = aucune correction. C'est cette valeur que lisent en priorité les
   * écrans, les filtres et les récapitulatifs ;
   * `buyer_interests.budget_choice` garde la déclaration, intacte.
   */
  budget_choice_corrige: string | null;
  budget_corrige_par: string | null;
  budget_corrige_le: string | null;
  budget_corrige_motif: string | null;
};

export type BuyerSearchCriteriaRow = {
  buyer_profile_id: string;
  created_at: string;
  updated_at: string;
  property_types: string[];
  locations: string[];
  budget_min_cents: number | null;
  budget_max_cents: number | null;
  purchase_horizon: string | null;
  financing: string | null;
  project_nature: string | null;
  decision_mode: string | null;
  notes: string | null;
  /** `funnel` = amorcé automatiquement ; `humain` = affiné par l'équipe (verrou). */
  source: "funnel" | "humain";
  updated_by: string | null;
  /* --- La fiche de recherche enrichie (migration `fiche_de_recherche_schema`).
     Toutes ces colonnes sont facultatives : une fiche vide reste valide, et
     c'est volontaire — on remplit ce qu'on apprend, au fil des appels. */
  /** Zones à EXCLURE, en minuscules comme `locations`. */
  zones_exclues: string[];
  /** « Autour de » : rayon accepté autour des zones citées. */
  rayon_km: number | null;
  neuf_ou_ancien: string | null;
  /** D'où vient le chiffre : `formulaire`, `declare`, `estime_commercial`. */
  budget_source: string | null;
  /** Doit vendre un bien avant d'acheter (orthogonal au mode de financement). */
  vente_prealable: boolean;
  bien_a_vendre: string | null;
  /** Tranche retenue par l'équipe, datée par `horizon_pose_le`. */
  horizon_tranche: string | null;
  /** Le jour où la tranche a été dite : sans lui, une tranche ne vaut rien. */
  horizon_pose_le: string | null;
  /** Date cible annoncée par la personne (« installés pour l'été »). */
  horizon_date: string | null;
  /** Échéance de rappel, calculée par `crm_reveil_echeance` ou posée à la main. */
  reveil_le: string | null;
  reveil_a_la_main: boolean;
  /** Slugs de `search_tags`, vérifiés par déclencheur. */
  tags_indispensables: string[];
  tags_eliminatoires: string[];
  surface_min_m2: number | null;
  terrain_min_m2: number | null;
  chambres_min: number | null;
  stationnements_min: number | null;
  motivation: string | null;
  decideurs: string | null;
  langue: string | null;
  canal_prefere: string | null;
  creneaux: string | null;
  /**
   * Ce qui bloque, en une valeur de `crm_freins()`. Ne remplace pas
   * `buyer_profiles.qualification_reason`, qui garde le détail en clair :
   * le frein rend la famille comptable, le texte dit quoi.
   */
  frein: string | null;
};

/**
 * Un critère normalisé, partagé entre la fiche de recherche et les biens.
 * Le `slug` est la clé métier ; `id` n'existe que parce que le journal d'audit
 * ne sait désigner une entité que par un `uuid`.
 */
export type SearchTagRow = {
  id: string;
  slug: string;
  label: string;
  famille: string;
  actif: boolean;
  created_at: string;
  created_by: string | null;
};

/**
 * La provenance d'un GROUPE de champs de la fiche de recherche.
 *
 * `valide_le` nul sur une origine `bien_clique` ou `ia` n'est pas un oubli :
 * la base l'interdit autrement. Une valeur déduite d'un clic publicitaire ou
 * proposée par un modèle n'est pas une vérité tant qu'un humain ne l'a pas
 * reprise.
 */
export type BuyerCriteriaSourceRow = {
  buyer_profile_id: string;
  champ: string;
  origine: string;
  apercu: string | null;
  renseigne_le: string;
  renseigne_par: string | null;
  valide_le: string | null;
  valide_par: string | null;
};

export type BuyerAssignmentRow = {
  id: string;
  created_at: string;
  buyer_profile_id: string;
  user_id: string;
  responsibility:
    | "setter"
    | "manager"
    | "agent_immobilier"
    | "responsable_marketing"
    | "commercial";
  assigned_by: string | null;
  /**
   * Date à laquelle le responsable a rendu le dossier ; `null` = affectation
   * active. La ligne n'est JAMAIS supprimée : qui a suivi ce dossier, et
   * quand, doit rester lisible. Toute lecture qui cherche « le responsable »
   * filtre donc sur `released_at is null`.
   */
  released_at: string | null;
};

/**
 * Un acquéreur confié à une agence partenaire, et ce qu'il en advient.
 *
 * La ligne n'est JAMAIS supprimée : une transmission posée par erreur est
 * marquée annulée (`annule_le`), avec son motif. À qui on a confié qui, et
 * quand, doit rester lisible — c'est la seule pièce qu'on puisse opposer le
 * jour où il faut décider quel partenaire garder.
 */
export type BuyerTransmissionRow = {
  id: string;
  created_at: string;
  updated_at: string;
  buyer_profile_id: string;
  /** La demande précise, quand on en confie une plutôt que la personne. */
  buyer_interest_id: string | null;
  /** Le bien concerné, recopié de la demande pour les compteurs. */
  property_id: string | null;
  /** Le partenaire : une Organisation de genre `agence_partenaire`. Il n'y a
      pas de table « partenaires » — ce serait un deuxième objet pour la même
      chose. */
  organization_id: string;
  transmis_le: string;
  transmis_par: string | null;
  /** Pourquoi on confie ce dossier. Obligatoire, et non vide. */
  motif: string;
  /** Quand réclamer un retour. `null` = on ne relance pas. */
  relance_le: string | null;
  /**
   * Le stade le plus avancé ATTEINT, et non le dernier événement en date : les
   * compteurs se lisent cumulativement (voir `modules/buyers/crm/transmissions`).
   */
  retour: "transmis" | "rappele" | "rdv" | "visite" | "vente" | "sans_suite";
  retour_le: string | null;
  retour_note: string | null;
  annule_le: string | null;
  annule_par: string | null;
  annule_motif: string | null;
};

/** Facteur de matching explicable (miroir des tokens SQL). */
export type BuyerMatchFactor = "budget" | "type_de_bien" | "localisation" | "disponibilite";

export type BuyerMatchItem = {
  property_id: string;
  name: string;
  slug: string | null;
  property_type: string | null;
  city: string | null;
  publication_status: string | null;
  score: number | null;
  evaluable_weight: number;
  positives: BuyerMatchFactor[];
  incompatibilities: BuyerMatchFactor[];
  missing: BuyerMatchFactor[];
};

/** Résultat versionné de `crm_buyer_property_matches` (recommandation, jamais décision). */
export type BuyerMatchResult = {
  version: string;
  criteria_source: "funnel" | "humain" | "absent";
  weights: Record<BuyerMatchFactor, number>;
  items: BuyerMatchItem[];
};

/** Résultat calculé en base par `crm_property_readiness` (source de vérité). */
export type PropertyReadinessChecks = {
  identity: boolean;
  positioning_validated: boolean;
  main_media: boolean;
  photos: boolean;
  mandate_document: boolean;
  deliverables: boolean;
  responsible: boolean;
};

export type PropertyReadiness = {
  ready: boolean;
  total: number;
  done: number;
  percent: number;
  blocked: boolean;
  checks: PropertyReadinessChecks;
};

export type OpportunityAssignmentRow = {
  id: string;
  created_at: string;
  opportunity_id: string;
  user_id: string;
  responsibility: "setter" | "manager" | "agent_immobilier" | "responsable_marketing";
  assigned_by: string | null;
}

export type ActivityRow = {
  id: string;
  created_at: string;
  occurred_at: string;
  /**
   * Rattachement à une opportunité de mandat. `null` pour une activité de
   * dossier acquéreur : exactement UN rattachement est renseigné (contrainte
   * `activities_owner_exactly_one` en base).
   */
  opportunity_id: string | null;
  buyer_profile_id: string | null;
  /**
   * La manifestation concernée : c'est elle qui rend l'historique lisible PAR
   * PROJET. `null` sur les activités antérieures à cette séparation.
   */
  interest_id: string | null;
  contact_id: string | null;
  author_user_id: string | null;
  type: "appel" | "tentative_appel" | "email" | "sms_whatsapp" | "rendez_vous" | "note" | "autre";
  outcome:
    | "sans_reponse"
    | "message_laisse"
    | "rappel_demande"
    | "contact_etabli"
    | "mauvais_numero"
    | null;
  body: string | null;
  metadata: Json | null;
}

export type TaskRow = {
  id: string;
  created_at: string;
  updated_at: string;
  /**
   * Rattachement à une opportunité de mandat. `null` pour une tâche de dossier
   * acquéreur : exactement UN rattachement est renseigné (contrainte
   * `tasks_owner_exactly_one` en base).
   */
  opportunity_id: string | null;
  buyer_profile_id: string | null;
  /** Manifestation d'intérêt concernée : une visite appartient à UN projet.
      `null` pour un suivi général, qui vaut pour toutes les lignes. */
  interest_id: string | null;
  author_user_id: string | null;
  assignee_user_id: string | null;
  title: string;
  /** `visite` : visite d'un bien avec un acquéreur. Elle ne vit pas dans
      `estimation_appointments`, qui ne porte que les estimations vendeur. */
  kind: "rappel" | "tache" | "visite";
  status: "a_faire" | "fait" | "annule";
  due_at: string | null;
  completed_at: string | null;
}

export type AuditEventRow = {
  id: string;
  created_at: string;
  actor_user_id: string | null;
  entity_type:
    | "opportunity"
    | "contact"
    | "membership"
    | "organization"
    | "invitation"
    | "property"
    | "buyer_interest"
    | "buyer_profile";
  event_type:
    | "creation"
    | "changement_stade"
    | "changement_segment"
    | "changement_affectation"
    | "changement_permission"
    | "resolution_doublon"
    | "resultat_commercial"
    | "invitation_creee"
    | "invitation_renvoyee"
    | "invitation_revoquee"
    | "invitation_acceptee"
    | "changement_role"
    | "activation_membre"
    | "desactivation_membre"
    | "estimation_realisee"
    | "decision_eligibilite"
    | "mandat_brouillon"
    | "mandat_propose"
    | "mandat_signe"
    | "mandat_refuse"
    | "mandat_expire"
    | "mandat_annule"
    | "document_ajoute"
    | "document_supprime"
    | "bien_cree"
    | "bien_identite"
    | "bien_positionnement"
    | "bien_statut"
    | "bien_responsable"
    | "bien_media_ajoute"
    | "bien_media_supprime"
    | "bien_media_principal"
    | "bien_document_ajoute"
    | "bien_document_supprime"
    | "bien_production_maj"
    | "bien_pret"
    | "acquereur_interet_statut"
    // CRM Acquéreurs
    | "acquereur_profil_cree"
    | "acquereur_interet_rattache"
    | "acquereur_stade"
    | "acquereur_qualification"
    | "acquereur_affectation"
    | "acquereur_criteres"
    | "acquereur_offre"
    | "acquereur_resultat";
  entity_id: string;
  old_value: Json | null;
  new_value: Json | null;
  metadata: Json | null;
}

type WithMutations<Row> = {
  Row: Row;
  Insert: Partial<Row>;
  Update: Partial<Row>;
  Relationships: [];
};

// --- Communications ---------------------------------------------------------
// Miroir TypeScript de 20260818120000_communications_v1. Aucun type ne dépend
// d'un fournisseur : `provider` est une VALEUR, jamais une structure.

export type CommunicationChannel = "email" | "sms";
export type CommunicationCategory = "transactionnel" | "marketing";
export type CommunicationTemplateStatus = "brouillon" | "actif" | "archive";
export type CommunicationBodyFormat = "markdown" | "html" | "texte";

export type CommunicationTemplateRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  template_key: string;
  version: number;
  channel: CommunicationChannel;
  category: CommunicationCategory;
  name: string;
  subject: string | null;
  body: string;
  body_format: CommunicationBodyFormat;
  preview_text: string | null;
  /** Variables AUTORISÉES : le rendu refuse toute autre variable. */
  allowed_variables: string[];
  status: CommunicationTemplateStatus;
  notes: string | null;
  created_by: string | null;
  updated_by: string | null;
};

export type CommunicationMessageStatus =
  | "planifie"
  | "en_attente"
  | "en_file_fournisseur"
  | "livre"
  | "echec"
  | "bloque"
  | "annule";

export type CommunicationErrorCode =
  | "configuration_absente"
  | "authentification_refusee"
  | "destinataire_invalide"
  | "domaine_non_verifie"
  | "limite_debit"
  | "indisponible"
  | "delai_depasse"
  | "rejet_permanent"
  | "erreur_inconnue";

export type CommunicationBlockedReason =
  | "coordonnee_absente"
  | "ne_plus_contacter"
  | "opposition_active"
  | "base_legale_insuffisante"
  | "canal_non_autorise"
  | "modele_absent"
  | "modele_inactif"
  | "google_couvre_l_envoi"
  | "envoi_desactive";

export type CommunicationMessageRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  /** Le destinataire est TOUJOURS un contact : aucune coordonnée n'est dupliquée. */
  contact_id: string;
  opportunity_id: string | null;
  buyer_profile_id: string | null;
  property_id: string | null;
  appointment_id: string | null;
  channel: CommunicationChannel;
  category: CommunicationCategory;
  event_type: string;
  template_id: string | null;
  template_key: string | null;
  template_version: number | null;
  status: CommunicationMessageStatus;
  /** Trace fournisseur, jamais une clé métier. */
  provider: "lumail" | "twilio" | "aucun" | null;
  provider_message_id: string | null;
  provider_status: string | null;
  scheduled_at: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  failed_at: string | null;
  error_code: CommunicationErrorCode | null;
  error_detail: string | null;
  /** Décision de la POLITIQUE, jamais un motif fournisseur. */
  blocked_reason: CommunicationBlockedReason | null;
  rendered_subject: string | null;
  rendered_body: string | null;
  /** Clé d'idempotence SANS PII. */
  idempotency_key: string;
  attempt_count: number;
  created_by: string | null;
};

export type CommunicationOutboxStatus =
  | "en_attente"
  | "en_cours"
  | "traite"
  | "ignore"
  | "echec"
  | "abandonne";

export type CommunicationOutboxRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  event_type: string;
  /** Clé d'idempotence de l'événement, sans PII. */
  event_key: string;
  contact_id: string | null;
  opportunity_id: string | null;
  buyer_profile_id: string | null;
  property_id: string | null;
  appointment_id: string | null;
  template_key: string;
  channel: CommunicationChannel;
  /** Charge utile MINIMALE : identifiants et horodatages uniquement. */
  payload: Json;
  available_at: string;
  attempt_count: number;
  max_attempts: number;
  locked_at: string | null;
  locked_by: string | null;
  status: CommunicationOutboxStatus;
  skip_reason: string | null;
  last_error_code: string | null;
  message_id: string | null;
};

export type CommunicationSuppressionRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  contact_id: string;
  channel: CommunicationChannel | "tout";
  scope: "marketing" | "transactionnel" | "tout";
  reason:
    | "rebond_definitif"
    | "plainte"
    | "desinscription"
    | "demande_personne"
    | "erreur_permanente"
    | "decision_interne";
  source: "fournisseur" | "humain" | "import";
  provider: "lumail" | "twilio" | null;
  evidence: Json | null;
  notes: string | null;
  active: boolean;
  created_by: string | null;
  released_at: string | null;
  released_by: string | null;
  released_reason: string | null;
};

export type CommunicationAutomationStatus = "brouillon" | "actif" | "en_pause" | "archive";

export type CommunicationAutomationRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  automation_key: string;
  version: number;
  name: string;
  trigger_event: string;
  conditions: Json;
  delay_minutes: number;
  action_type: "envoyer_message";
  template_key: string;
  channel: CommunicationChannel;
  exit_rules: Json;
  status: CommunicationAutomationStatus;
  notes: string | null;
  created_by: string | null;
  updated_by: string | null;
};

export type CommunicationAutomationRunRow = {
  id: string;
  created_at: string;
  updated_at: string;
  organization_id: string;
  automation_id: string;
  /** Version RÉELLEMENT exécutée : un changement de règle ne réinterprète rien. */
  automation_version: number;
  contact_id: string | null;
  opportunity_id: string | null;
  buyer_profile_id: string | null;
  appointment_id: string | null;
  status: "planifie" | "en_pause" | "execute" | "sorti" | "annule" | "echec";
  scheduled_at: string;
  executed_at: string | null;
  exit_reason: string | null;
  message_id: string | null;
  idempotency_key: string;
};

// --- Pilotage pub -------------------------------------------------------------
// Miroir de 20261112150000_pilotage_conditions_lots_et_couts_fixes. Lecture
// réservée aux administrateurs (RLS) ; aucune ligne ne se modifie ni ne
// s'efface. Les `numeric` arrivent en nombre JSON, ou en texte selon la
// configuration de PostgREST : `src/modules/pilotage/exact.ts` lit les deux.

export type PilotageStatutCommercial = "a_vendre" | "sous_offre" | "compromis_signe" | "vendu";
export type PilotageNaturePrix = "fai" | "ht_grille_promoteur";
export type PilotageBaseHonoraires = "TTC" | "HT" | "a_confirmer";
export type PilotageTypeCout = "production" | "montage" | "photos" | "autre";

export type PilotageConditionsRow = {
  id: string;
  property_id: string;
  date_effet: string;
  vente_par_lots: boolean;
  nature_prix: PilotageNaturePrix;
  prix_affiche_cents: number | null;
  taux_commission_pct: number | string | null;
  base_honoraires: PilotageBaseHonoraires;
  /** NULL : reprise de la photographie économique du mandat, s'il existe. */
  part_prodigio_pct: number | string | null;
  taux_tva_pct: number | string | null;
  /** NULL quand le bien se vend par lots. */
  statut_commercial: PilotageStatutCommercial | null;
  prix_vente_final_cents: number | null;
  vendu_le: string | null;
  motif: string;
  saisi_le: string;
  saisi_par: string | null;
};

export type PilotageLotRow = {
  id: string;
  property_id: string;
  numero: string;
  cree_le: string;
  cree_par: string | null;
};

/**
 * Le budget du formulaire d'un bien (20261128150000), VERSIONNÉ comme les
 * conditions : les tranches proposées et la cible. Réservé aux
 * administrateurs ; le formulaire public ne lit que les tranches, par
 * `buyer_form_budget`. Rien n'est envoyé à Meta.
 */
export type PilotageBudgetFormulaireRow = {
  id: string;
  property_id: string;
  date_effet: string;
  /** De la plus basse à la plus haute ; « pas de projet » est proposé en plus. */
  tranches: string[];
  /** Budget minimum d'une demande dans la cible, en centimes. */
  cible_min_cents: number;
  motif: string;
  saisi_le: string;
  saisi_par: string | null;
};

export type PilotageLotVersionRow = {
  id: string;
  lot_id: string;
  description: string | null;
  prix_cents: number | null;
  statut_commercial: PilotageStatutCommercial;
  prix_vente_final_cents: number | null;
  vendu_le: string | null;
  retire: boolean;
  motif: string;
  saisi_le: string;
  saisi_par: string | null;
};

export type PilotageCoutFixeRow = {
  id: string;
  property_id: string;
  type_cout: PilotageTypeCout;
  montant_ht_cents: number;
  note: string | null;
  saisi_le: string;
  saisi_par: string | null;
  cle_saisie: string | null;
  annule_le: string | null;
  annule_par: string | null;
  motif_annulation: string | null;
};

// --- Pilotage pub — lecture Meta (étape 2) -------------------------------------
// Miroir de 20261112170000_pilotage_lecture_meta. Lecture administrateur seule ;
// écritures de la lecture par le rôle de service.

export type PilotageMetaSynchroRow = {
  id: string;
  demarree_le: string;
  terminee_le: string | null;
  declencheur: "matin" | "manuel";
  demandee_par: string | null;
  statut: "en_cours" | "reussie" | "partielle" | "echec";
  periode_debut: string | null;
  periode_fin: string | null;
  couvert_jusqu_au: string | null;
  appels_api: number;
  lignes_lues: number;
  devise: string | null;
  erreur: string | null;
  details: Json | null;
};

export type PilotageMetaControleRow = {
  jour: string;
  depense_pubs_cents: number;
  depense_compte_cents: number;
  pubs: number;
  synchro_id: string | null;
  verifie_le: string;
};

export type PilotageMetaPubRow = {
  ad_id: string;
  ad_name: string | null;
  adset_id: string | null;
  campaign_id: string | null;
  statut: string | null;
  lien_apercu: string | null;
  cree_le_chez_meta: string | null;
  vue_le: string;
  synchro_id: string | null;
};

export type PilotageMetaCouvertureRow = {
  periode: string;
  property_id: string | null;
  couverture: number | null;
  impressions: number | null;
  date_debut: string | null;
  date_fin: string | null;
  pubs: number;
  raison: string | null;
  synchro_id: string | null;
  lu_le: string;
};

export type PilotageMetaRegleRow = {
  id: string;
  type_regle: "jeton" | "campagne";
  valeur: string;
  cible: "biens" | "hors_portefeuille";
  biens: string[];
  note: string | null;
  creee_le: string;
  creee_par: string | null;
  retiree_le: string | null;
  retiree_par: string | null;
  motif_retrait: string | null;
};

export type PilotageMetaInsightRow = {
  jour: string;
  ad_id: string;
  ad_name: string | null;
  adset_id: string | null;
  adset_name: string | null;
  campaign_id: string | null;
  campaign_name: string | null;
  depense_cents: number;
  impressions: number;
  couverture: number | null;
  frequence: number | string | null;
  clics: number;
  clics_lien: number;
  ctr: number | string | null;
  cpm: number | string | null;
  leads: number;
  actions: Json | null;
  cout_par_action: Json | null;
  synchro_id: string | null;
  lu_le: string;
};

export type PilotageMetaTotalPubRow = {
  ad_id: string;
  ad_name: string | null;
  adset_id: string | null;
  adset_name: string | null;
  campaign_id: string | null;
  campaign_name: string | null;
  depense_cents: number;
  impressions: number;
  clics: number;
  clics_lien: number;
  leads: number;
  premier_jour: string;
  dernier_jour: string;
};

export interface Database {
  public: {
    Tables: {
      contacts: WithMutations<ContactRow>;
      opportunities: WithMutations<OpportunityRow>;
      funnel_submissions: WithMutations<FunnelSubmissionRow>;
      opportunity_contacts: WithMutations<OpportunityContactRow>;
      organizations: WithMutations<OrganizationRow>;
      organization_memberships: WithMutations<OrganizationMembershipRow>;
      opportunity_organizations: WithMutations<{
        id: string;
        created_at: string;
        opportunity_id: string;
        organization_id: string;
        function: string;
      }>;
      opportunity_assignments: WithMutations<OpportunityAssignmentRow>;
      activities: WithMutations<ActivityRow>;
      tasks: WithMutations<TaskRow>;
      audit_events: WithMutations<AuditEventRow>;
      organization_invitations: WithMutations<OrganizationInvitationRow>;
      calendar_connections: WithMutations<CalendarConnectionRow>;
      calendar_credentials: WithMutations<CalendarCredentialRow>;
      estimation_appointments: WithMutations<EstimationAppointmentRow>;
      estimation_reports: WithMutations<EstimationReportRow>;
      economic_rule_sets: WithMutations<EconomicRuleSetRow>;
      mandates: WithMutations<MandateRow>;
      mandate_documents: WithMutations<MandateDocumentRow>;
      properties: WithMutations<PropertyRow>;
      property_positioning: WithMutations<PropertyPositioningRow>;
      property_media: WithMutations<PropertyMediaRow>;
      property_documents: WithMutations<PropertyDocumentRow>;
      property_production_items: WithMutations<PropertyProductionItemRow>;
      property_public_config: WithMutations<PropertyPublicConfigRow>;
      brochure_opens: WithMutations<BrochureOpenRow>;
      property_public_media: WithMutations<PropertyPublicMediaRow>;
      property_public_snapshots: WithMutations<PropertyPublicSnapshotRow>;
      buyer_interests: WithMutations<BuyerInterestRow>;
      buyer_profiles: WithMutations<BuyerProfileRow>;
      buyer_search_criteria: WithMutations<BuyerSearchCriteriaRow>;
      buyer_assignments: WithMutations<BuyerAssignmentRow>;
      buyer_transmissions: WithMutations<BuyerTransmissionRow>;
      search_tags: WithMutations<SearchTagRow>;
      buyer_criteria_sources: WithMutations<BuyerCriteriaSourceRow>;
      communication_templates: WithMutations<CommunicationTemplateRow>;
      communication_messages: WithMutations<CommunicationMessageRow>;
      communication_outbox: WithMutations<CommunicationOutboxRow>;
      communication_suppressions: WithMutations<CommunicationSuppressionRow>;
      communication_automations: WithMutations<CommunicationAutomationRow>;
      communication_automation_runs: WithMutations<CommunicationAutomationRunRow>;
      pilotage_conditions: WithMutations<PilotageConditionsRow>;
      pilotage_lots: WithMutations<PilotageLotRow>;
      pilotage_lot_versions: WithMutations<PilotageLotVersionRow>;
      pilotage_couts_fixes: WithMutations<PilotageCoutFixeRow>;
      pilotage_budget_formulaire: WithMutations<PilotageBudgetFormulaireRow>;
      pilotage_meta_synchros: WithMutations<PilotageMetaSynchroRow>;
      pilotage_meta_insights: WithMutations<PilotageMetaInsightRow>;
      pilotage_meta_controles: WithMutations<PilotageMetaControleRow>;
      pilotage_meta_pubs: WithMutations<PilotageMetaPubRow>;
      pilotage_meta_couverture: WithMutations<PilotageMetaCouvertureRow>;
      pilotage_meta_regles: WithMutations<PilotageMetaRegleRow>;
    };
    Views: Record<string, never>;
    Functions: {
      submit_mandate_funnel: { Args: { payload: Json }; Returns: Json };
      crm_active_roles: { Args: Record<string, never>; Returns: string[] };
      crm_session_bootstrap: {
        Args: Record<string, never>;
        Returns: {
          roles: string[];
          avatar_url: string | null;
          coordonnees_masquees_depuis_le: string | null;
        }[];
      };
      /** Jour de bascule du masquage des coordonnees, ou null. */
      crm_coordonnees_masquees_depuis: {
        Args: Record<string, never>;
        Returns: string | null;
      };
      /** Ce dossier echappe-t-il au masquage pour l'utilisateur courant ? */
      crm_dossier_hors_masquage: {
        Args: { p_buyer_profile_id: string };
        Returns: boolean;
      };
      /** Les coordonnees de CE dossier sont-elles visibles pour moi ? */
      crm_coordonnees_visibles_dossier: {
        Args: { p_buyer_profile_id: string };
        Returns: boolean;
      };
      crm_has_access: { Args: Record<string, never>; Returns: boolean };
      /** Remplacée par `crm_list_members_v2`. Conservée le temps qu'un
          `drop function` puisse être passé ; plus aucun appel ne la vise. */
      crm_list_members: {
        Args: Record<string, never>;
        Returns: {
          user_id: string;
          email: string | null;
          role: string;
          organization_id: string;
          status: string;
        }[];
      };
      /** Même contenu, plus le nom affichable du membre. Fonction distincte
          plutôt qu'élargie, pour la raison déjà retenue juste en dessous :
          changer un type de retour impose un `drop function`, donc une fenêtre
          pendant laquelle toute page qui l'appelle échoue. */
      /** Cible d'un lien court de brochure. Réservée au rôle service : elle
          renvoie une adresse que `buyer_form_context`, ouverte à l'anonyme,
          ne laisse volontairement pas sortir. */
      brochure_cible: {
        Args: { p_slug: string; p_langue?: string };
        Returns: { property_id: string; brochure_url: string }[];
      };
      /** Prendre pour soi un dossier SANS responsable. Ne réaffecte jamais :
          un dossier déjà suivi rend `ok: false` en nommant son responsable,
          pour que l'écran puisse l'afficher et se rafraîchir. */
      /** Enregistre en UNE fois l'activité, la qualification, l'étape et la
          prochaine tâche. Les quatre partaient auparavant par des chemins
          différents, ce qui obligeait à sauvegarder plusieurs fois le même
          traitement. Soit tout est écrit, soit rien ne l'est. */
      crm_buyer_enregistrer: {
        Args: {
          p_buyer_profile_id: string;
          /** Facultatif : nul = activité générale, rattachée à la personne. */
          p_interest_id: string | null;
          p_activite: string | null;
          p_occurred_at: string | null;
          p_note: string | null;
          p_qualification: string | null;
          p_qualification_reason: string | null;
          p_stage: string | null;
          p_next_action_kind: string | null;
          p_next_action_at: string | null;
          p_next_action_title: string | null;
          p_next_action_assignee: string | null;
          p_complete_task_id: string | null;
        };
        Returns: Json;
      };
      crm_buyer_claim: {
        Args: { p_buyer_profile_id: string };
        Returns: Json;
      };
      /**
       * Confier un acquéreur à une agence partenaire.
       *
       * Écrit aussi un `privacy_records` de finalité `transmission_partenaire`
       * (choix `non_demande` tant que personne n'a répondu) : la trace existe
       * avant le verrou de consentement, qui viendra à l'étape 4.
       * Retourne `{ ok, id, consentement }`.
       */
      /**
       * Écrire la fiche de recherche par PETITES TOUCHES.
       *
       * `p_patch` est un objet dont les clés sont des noms de colonnes de
       * `buyer_search_criteria` (liste blanche côté base : une clé inconnue
       * fait échouer l'appel). Seules les clés présentes sont écrites — c'est
       * ce qui permet au panneau d'appel de corriger le seul budget sans
       * effacer ce qu'un collègue vient d'ajouter.
       *
       * `p_origine` dit d'où vient l'information : `appel`, `formulaire`, ou
       * `ia` pour une proposition non validée. Retourne
       * `{ ok, champs, reveil_le, horizon_pose_le }`.
       */
      crm_buyer_criteres_enregistrer: {
        Args: {
          p_buyer_profile_id: string;
          p_patch: Json;
          p_origine?: string;
        };
        Returns: Json;
      };
      /**
       * Ajouter un critère à la liste commune, pendant l'appel. Le slug est
       * dérivé du libellé ; si le critère existe déjà, il est rendu tel quel
       * sans rien réécrire. Retourne `{ ok, slug, label, existait }`.
       */
      crm_tag_recherche_ajouter: {
        Args: { p_label: string; p_famille?: string };
        Returns: Json;
      };
      /** Les dix freins connus, dans l'ordre du menu. Miroir de `FREINS`. */
      crm_freins: {
        Args: Record<string, never>;
        Returns: string[];
      };
      /**
       * Le frein déduit d'un motif écrit en toutes lettres, ou `null`.
       *
       * Ne reconnaît que des formulations EXACTES et sans ambiguïté : « Projet
       * incompatible » rend `null`, parce qu'incompatible en budget, en taille
       * ou en secteur sont trois freins différents et qu'aucun ne se devine.
       */
      crm_frein_depuis_motif: {
        Args: { p_motif: string | null };
        Returns: string | null;
      };
      /**
       * La demande, comptée par rubrique.
       *
       * `security invoker` : chacun ne compte que les dossiers que la RLS lui
       * accorde. `sur` est le nombre de dossiers du périmètre, à afficher avec
       * `n` pour que le taux de remplissage reste visible — la plupart des
       * champs de la fiche de recherche sont encore vides, et un rapport qui
       * tait cela se cite comme une vérité.
       */
      crm_carte_demande: {
        Args: {
          p_property_id?: string | null;
          p_depuis?: string | null;
          p_jusqua?: string | null;
        };
        Returns: {
          rubrique: string;
          cle: string | null;
          n: number;
          sur: number;
        }[];
      };
      /**
       * Poser la tâche de relance à l'échéance de réveil du dossier.
       * Idempotente : deux clics ne font qu'un rappel. Retourne
       * `{ ok, inchange, tache_id, reveil_le }`.
       */
      crm_buyer_reveil_tache: {
        Args: { p_buyer_profile_id: string; p_assignee?: string | null };
        Returns: Json;
      };
      crm_buyer_transmettre: {
        Args: {
          p_buyer_profile_id: string;
          p_organization_id: string;
          p_motif: string;
          p_buyer_interest_id: string | null;
          p_relance_le: string | null;
        };
        Returns: Json;
      };
      /**
       * Noter ce que le partenaire a fait du dossier.
       *
       * Ne RECULE jamais : un stade moins avancé que le stade courant n'écrit
       * rien et retourne `{ ok, inchange: true }` — ce n'est pas une faute du
       * commercial, il n'y a simplement rien à écrire.
       */
      crm_buyer_transmission_retour: {
        Args: {
          p_transmission_id: string;
          p_retour: string;
          p_note: string | null;
          p_relance_le: string | null;
        };
        Returns: Json;
      };
      /** Annuler une transmission posée par erreur : on MARQUE la ligne
          (`annule_le`, `annule_motif`), on ne la supprime pas. */
      crm_buyer_transmission_annuler: {
        Args: { p_transmission_id: string; p_motif: string };
        Returns: Json;
      };
      /** Rendre un dossier qu'on suit soi-même. La ligne est datée comme
          rendue, jamais supprimée. */
      crm_buyer_release: {
        Args: { p_buyer_profile_id: string };
        Returns: Json;
      };
      /**
       * Qui reçoit le récapitulatif d'un bien : les administrateurs et
       * managers, plus les personnes à qui ce bien est confié. Déduite de
       * `property_assignments`, la même source que `crm_property_access` —
       * pas d'une liste écrite dans Make.
       *
       * Réservée à `service_role` : la route du récapitulatif tourne sans
       * session, et la fonction rend les adresses de toute l'organisation.
       */
      crm_recap_recipients: {
        Args: Record<string, never>;
        Returns: {
          property_id: string;
          project_name: string | null;
          email: string | null;
        }[];
      };
      crm_list_members_v2: {
        Args: Record<string, never>;
        Returns: {
          user_id: string;
          email: string | null;
          role: string;
          organization_id: string;
          status: string;
          display_name: string | null;
        }[];
      };
      /** Photos de profil des membres de l'organisation. Fonction dédiée : élargir
          `crm_list_members` aurait imposé un `drop function`, donc une fenêtre
          pendant laquelle toute page qui l'appelle échoue. */
      crm_buyer_set_interest_stage: {
        Args: { p_interest_id: string; p_stage: string };
        Returns: Json;
      };
      /**
       * Tous les paramètres sont NOMMÉS et tous obligatoires : PostgREST
       * résout la surcharge par les noms d'arguments, et une valeur par défaut
       * ajoutée plus tard créerait une seconde signature en production — dette
       * déjà payée sur `crm_buyer_create_task`.
       */
      crm_buyer_record_treatment: {
        Args: {
          p_interest_id: string;
          p_call_outcome: string | null;
          p_qualification: string | null;
          p_qualification_reason: string | null;
          p_note: string | null;
          p_stage: string | null;
          p_next_action_kind: string | null;
          p_next_action_at: string | null;
          p_next_action_title: string | null;
          p_complete_task_id: string | null;
        };
        Returns: Json;
      };
      crm_list_member_avatars: {
        Args: Record<string, never>;
        Returns: {
          user_id: string;
          avatar_url: string | null;
        }[];
      };
      crm_assign_opportunity: {
        Args: { p_opportunity_id: string; p_user_id: string; p_responsibility?: string };
        Returns: Json;
      };
      crm_self_assign: {
        Args: { p_opportunity_id: string; p_responsibility?: string };
        Returns: Json;
      };
      crm_change_stage: {
        Args: { p_opportunity_id: string; p_stage: string; p_note?: string | null };
        Returns: Json;
      };
      crm_log_activity: {
        Args: {
          p_opportunity_id: string;
          p_type: string;
          p_outcome?: string | null;
          p_body?: string | null;
          p_contact_id?: string | null;
          p_occurred_at?: string | null;
        };
        Returns: Json;
      };
      crm_create_task: {
        Args: {
          p_opportunity_id: string;
          p_title: string;
          p_kind?: string;
          p_due_at?: string | null;
          p_assignee_user_id?: string | null;
        };
        Returns: Json;
      };
      crm_set_task_status: {
        Args: { p_task_id: string; p_status: string };
        Returns: Json;
      };
      crm_decide_segment: {
        Args: {
          p_opportunity_id: string;
          p_segment: string;
          p_reason?: string | null;
          p_is_derogation?: boolean;
        };
        Returns: Json;
      };
      crm_record_outcome: {
        Args: {
          p_opportunity_id: string;
          p_outcome: string;
          p_reason?: string | null;
          p_reason_code?: string | null;
        };
        Returns: Json;
      };
      crm_bootstrap_first_admin: { Args: { p_email: string }; Returns: Json };
      crm_invite_member: {
        Args: { p_email: string; p_role: string; p_organization_slug?: string };
        Returns: Json;
      };
      // --- V1 utilisateurs & accès ---
      crm_is_operator: { Args: Record<string, never>; Returns: boolean };
      crm_role_is_assignable: { Args: { p_role: string }; Returns: boolean };
      crm_assigned_opportunity_ids: {
        Args: Record<string, never>;
        Returns: string[];
      };
      crm_create_invitation: {
        Args: {
          p_email: string;
          p_first_name: string | null;
          p_last_name: string | null;
          p_role: string;
          p_organization_slug?: string;
          p_ttl_days?: number;
        };
        Returns: Json;
      };
      crm_resend_invitation: {
        Args: { p_invitation_id: string; p_ttl_days?: number };
        Returns: Json;
      };
      crm_mark_invitation_sent: {
        Args: { p_invitation_id: string; p_auth_user_id?: string | null };
        Returns: Json;
      };
      crm_revoke_invitation: {
        Args: { p_invitation_id: string };
        Returns: Json;
      };
      crm_accept_invitation: { Args: Record<string, never>; Returns: Json };
      crm_my_pending_invitation: {
        Args: Record<string, never>;
        Returns: MyPendingInvitationRow[];
      };
      crm_change_member_role: {
        Args: { p_user_id: string; p_role: string; p_organization_slug?: string };
        Returns: Json;
      };
      crm_set_member_status: {
        Args: { p_user_id: string; p_status: string; p_organization_slug?: string };
        Returns: Json;
      };
      crm_list_team: {
        Args: Record<string, never>;
        Returns: TeamMemberRow[];
      };
      crm_list_invitations: {
        Args: Record<string, never>;
        Returns: InvitationListRow[];
      };
      // --- V1 planification des estimations & Google Calendar ---
      calendar_can_plan: { Args: Record<string, never>; Returns: boolean };
      calendar_can_connect: { Args: Record<string, never>; Returns: boolean };
      calendar_can_manage: { Args: Record<string, never>; Returns: boolean };
      crm_current_operator_org: { Args: Record<string, never>; Returns: string | null };
      calendar_upsert_connection: {
        Args: {
          p_account_email: string;
          p_scope?: string | null;
          p_calendar_id?: string | null;
          p_calendar_summary?: string | null;
        };
        Returns: Json;
      };
      calendar_select_estimation_calendar: {
        Args: { p_calendar_id: string; p_calendar_summary?: string | null };
        Returns: Json;
      };
      calendar_mark_connection_state: {
        Args: { p_user_id: string; p_status: string; p_error?: string | null };
        Returns: Json;
      };
      calendar_disconnect: { Args: Record<string, never>; Returns: Json };
      calendar_list_bookable_agents: {
        Args: Record<string, never>;
        Returns: BookableAgentRow[];
      };
      crm_reserve_estimation_appointment: {
        Args: {
          p_idempotency_key: string;
          p_opportunity_id: string;
          p_agent_user_id: string;
          p_starts_at: string;
          p_ends_at: string;
          p_timezone?: string;
          p_address?: string | null;
          p_owner_contact_id?: string | null;
          p_owner_email?: string | null;
          p_owner_name?: string | null;
          p_calendar_id?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      crm_confirm_estimation_appointment: {
        Args: {
          p_id: string;
          p_google_event_id: string;
          p_google_calendar_id?: string | null;
          p_html_link?: string | null;
        };
        Returns: Json;
      };
      crm_discard_pending_appointment: {
        Args: { p_id: string };
        Returns: Json;
      };
      crm_reschedule_estimation_appointment: {
        Args: { p_id: string; p_starts_at: string; p_ends_at: string };
        Returns: Json;
      };
      crm_cancel_estimation_appointment: {
        Args: { p_id: string; p_reason?: string | null };
        Returns: Json;
      };
      crm_set_appointment_result: {
        Args: { p_id: string; p_status: string; p_notes?: string | null };
        Returns: Json;
      };
      // --- V1 estimation → éligibilité → mandat → bien ---
      crm_can_decide: { Args: Record<string, never>; Returns: boolean };
      crm_can_report_estimation: {
        Args: { p_opportunity_id: string };
        Returns: boolean;
      };
      crm_save_estimation_report: {
        Args: {
          p_opportunity_id: string;
          p_outcome: string;
          p_performed_at?: string | null;
          p_performed_by?: string | null;
          p_value_low_cents?: number | null;
          p_value_recommended_cents?: number | null;
          p_value_high_cents?: number | null;
          p_owner_expected_cents?: number | null;
          p_property_condition?: string | null;
          p_strengths?: string | null;
          p_risks?: string | null;
          p_owner_project_summary?: string | null;
          p_confidential_notes?: string | null;
          p_agent_recommendation?: string | null;
          p_next_action?: string | null;
          p_next_action_at?: string | null;
          p_appointment_id?: string | null;
        };
        Returns: Json;
      };
      crm_validate_eligibility: {
        Args: {
          p_opportunity_id: string;
          p_decision: string;
          p_reason?: string | null;
          p_is_derogation?: boolean;
          p_derogation_reason?: string | null;
        };
        Returns: Json;
      };
      crm_upsert_economic_rule: {
        Args: {
          p_id: string | null;
          p_name: string;
          p_segment: string;
          p_effective_from: string;
          p_fee_basis?: string;
          p_prodigio_share_pct?: number | null;
          p_partner_share_pct?: number | null;
          p_organization_id?: string | null;
          p_effective_to?: string | null;
          p_status?: string;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      crm_create_mandate_draft: {
        Args: {
          p_opportunity_id: string;
          p_holder_organization_id?: string | null;
          p_mandate_type?: string | null;
          p_is_exclusive?: boolean | null;
        };
        Returns: Json;
      };
      crm_propose_mandate: {
        Args: {
          p_mandate_id: string;
          p_economic_rule_id: string;
          p_mandate_type?: string | null;
          p_is_exclusive?: boolean | null;
          p_start_date?: string | null;
          p_expires_at?: string | null;
        };
        Returns: Json;
      };
      crm_sign_mandate: {
        Args: {
          p_mandate_id: string;
          p_mandate_number: string;
          p_signed_at: string;
          p_signed_document_id: string;
          p_start_date?: string | null;
          p_expires_at?: string | null;
        };
        Returns: Json;
      };
      crm_transition_mandate: {
        Args: {
          p_mandate_id: string;
          p_status: string;
          p_reason_code?: string | null;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      crm_register_document: {
        Args: {
          p_opportunity_id: string;
          p_kind: string;
          p_storage_path: string;
          p_file_name: string;
          p_mime_type: string;
          p_size_bytes: number;
          p_mandate_id?: string | null;
        };
        Returns: Json;
      };
      crm_delete_document: {
        Args: { p_document_id: string };
        Returns: Json;
      };
      crm_handoff_create_property: {
        Args: { p_mandate_id: string };
        Returns: Json;
      };
      crm_register_partner_organization: {
        Args: { p_name: string; p_slug: string };
        Returns: Json;
      };
      /**
       * Activer ou suspendre une agence partenaire (administrateur seul).
       *
       * On SUSPEND, on ne supprime pas : les transmissions déjà posées
       * pointent sur l'organisation, et la supprimer effacerait à qui l'on a
       * confié qui. Un statut identique n'écrit rien (`{ ok, inchange }`).
       */
      crm_partenaire_statut: {
        Args: { p_organization_id: string; p_statut: string };
        Returns: Json;
      };
      // --- Formulaire acquéreur universel ---
      /** Contexte MINIMAL du formulaire ; NULL si slug inconnu ou formulaire fermé. */
      buyer_form_context: { Args: { p_slug: string }; Returns: Json };
      /** Adresse de la brochure, délivrée contre un intérêt réellement enregistré. */
      buyer_form_brochure: {
        Args: { p_slug: string; p_interest_id: string; p_langue?: string };
        Returns: string | null;
      };
      crm_property_set_buyer_form: {
        Args: {
          p_property_id: string;
          p_slug?: string | null;
          p_status?: string | null;
          p_brochure_url?: string | null;
          p_allowed_origins?: string[] | null;
          p_brochure_url_en?: string | null;
          p_whatsapp_message?: string | null;
          p_contact_signature?: string | null;
        };
        Returns: {
          ok: boolean;
          slug: string | null;
          buyer_form_status: string;
          publication_status: string;
        };
      };
      // --- V1 Fabrique de biens ---
      /**
       * Crée un bien partenaire (sans mandat ni opportunité). Idempotente par
       * (organisation porteuse, nom de projet) : `already: true` quand le bien
       * existait déjà. Réservée aux décisionnaires.
       */
      crm_property_create_partner: {
        Args: { p_holder_organization_id: string; p_project_name: string };
        Returns: { ok: boolean; id: string; already: boolean };
      };
      crm_property_access: { Args: { p_property_id: string }; Returns: boolean };
      crm_property_can_edit: { Args: { p_property_id: string }; Returns: boolean };
      crm_property_update_identity: {
        Args: {
          p_property_id: string;
          p_project_name?: string | null;
          p_commercial_title?: string | null;
          p_property_type?: string | null;
          p_address_line?: string | null;
          p_location_city?: string | null;
          p_location_postal_code?: string | null;
          p_location_country?: string | null;
          p_surface_m2?: number | null;
          p_land_m2?: number | null;
          p_rooms?: number | null;
          p_bedrooms?: number | null;
          p_year_built?: number | null;
          p_arch_style?: string | null;
          p_description?: string | null;
          p_history?: string | null;
          p_signature_detail?: string | null;
        };
        Returns: Json;
      };
      crm_property_upsert_positioning: {
        Args: {
          p_property_id: string;
          p_central_promise?: string | null;
          p_value_pillars?: string | null;
          p_differentiators?: string | null;
          p_emotional_details?: string | null;
          p_ideal_buyer_profile?: string | null;
          p_buyer_locations?: string | null;
          p_buyer_motivation?: string | null;
          p_target_zones?: string | null;
          p_ad_angles?: string | null;
          p_do_not_communicate?: string | null;
          p_brand_name?: string | null;
        };
        Returns: Json;
      };
      crm_property_validate_positioning: {
        Args: { p_property_id: string; p_validated?: boolean };
        Returns: Json;
      };
      crm_property_register_media: {
        Args: {
          p_property_id: string;
          p_kind: string;
          p_storage_path: string;
          p_file_name: string;
          p_mime_type: string;
          p_size_bytes: number;
          p_title?: string | null;
        };
        Returns: Json;
      };
      crm_property_update_media: {
        Args: {
          p_media_id: string;
          p_title?: string | null;
          p_kind?: string | null;
          p_rights_status?: string | null;
        };
        Returns: Json;
      };
      crm_property_set_primary_media: {
        Args: { p_property_id: string; p_media_id: string };
        Returns: Json;
      };
      crm_property_delete_media: {
        Args: { p_media_id: string };
        Returns: Json;
      };
      crm_property_register_document: {
        Args: {
          p_property_id: string;
          p_category: string;
          p_storage_path: string;
          p_file_name: string;
          p_mime_type: string;
          p_size_bytes: number;
          p_visibility?: string;
        };
        Returns: Json;
      };
      crm_property_delete_document: {
        Args: { p_document_id: string };
        Returns: Json;
      };
      crm_property_seed_production_plan: {
        Args: { p_property_id: string };
        Returns: Json;
      };
      crm_property_set_production: {
        Args: {
          p_item_id: string;
          p_status?: string | null;
          p_assignee_user_id?: string | null;
          p_due_at?: string | null;
          p_notes?: string | null;
          p_deliverable_url?: string | null;
          p_blocker?: string | null;
        };
        Returns: Json;
      };
      crm_property_set_responsible: {
        Args: { p_property_id: string; p_user_id: string | null };
        Returns: Json;
      };
      crm_property_set_workspace: {
        Args: { p_property_id: string; p_url: string | null };
        Returns: Json;
      };
      crm_property_readiness: {
        Args: { p_property_id: string };
        Returns: Json;
      };
      crm_property_transition_status: {
        Args: { p_property_id: string; p_status: string; p_reason?: string | null };
        Returns: Json;
      };
      // --- V1 expérience publique & funnel acquéreur ---
      submit_buyer_interest: { Args: { payload: Json }; Returns: Json };
      public_property_by_slug: { Args: { p_slug: string }; Returns: Json };
      public_indexable_properties: {
        Args: Record<string, never>;
        Returns: { slug: string; published_at: string | null }[];
      };
      crm_property_public_readiness: { Args: { p_property_id: string }; Returns: Json };
      crm_property_public_preview: { Args: { p_property_id: string }; Returns: Json };
      crm_property_upsert_public_config: {
        Args: {
          p_property_id: string;
          p_slug?: string | null;
          p_public_name?: string | null;
          p_tagline?: string | null;
          p_intro?: string | null;
          p_story?: string | null;
          p_experience_text?: string | null;
          p_architecture_text?: string | null;
          p_pillars?: string | null;
          p_highlighted_features?: string | null;
          p_emotional_details?: string | null;
          p_environment_text?: string | null;
          p_sections_config?: Json | null;
          p_cta_label?: string | null;
          p_show_price?: boolean | null;
          p_price_label?: string | null;
          p_public_location?: string | null;
          p_reference_value_cents?: number | null;
          p_seo_index?: boolean | null;
          p_seo_title?: string | null;
          p_seo_description?: string | null;
          p_privacy_reviewed?: boolean | null;
        };
        Returns: Json;
      };
      crm_property_validate_public_content: {
        Args: { p_property_id: string; p_validated?: boolean };
        Returns: Json;
      };
      crm_property_register_public_media: {
        Args: {
          p_property_id: string;
          p_kind: string;
          p_storage_path: string;
          p_file_name: string;
          p_mime_type: string;
          p_size_bytes: number;
          p_alt_text?: string | null;
          p_caption?: string | null;
          p_source_media_id?: string | null;
        };
        Returns: Json;
      };
      crm_property_update_public_media: {
        Args: {
          p_media_id: string;
          p_alt_text?: string | null;
          p_caption?: string | null;
          p_kind?: string | null;
          p_sort_order?: number | null;
          p_approved?: boolean | null;
        };
        Returns: Json;
      };
      crm_property_delete_public_media: {
        Args: { p_media_id: string };
        Returns: Json;
      };
      crm_property_set_public_media_role: {
        Args: { p_property_id: string; p_role: string; p_media_id: string | null };
        Returns: Json;
      };
      crm_property_publish: {
        Args: { p_property_id: string; p_public_paths?: Json };
        Returns: Json;
      };
      crm_property_media_to_publish: {
        Args: { p_property_id: string };
        Returns: { id: string; storage_path: string; mime_type: string }[];
      };
      crm_property_unpublish: {
        Args: { p_property_id: string; p_reason?: string | null };
        Returns: Json;
      };
      crm_property_set_publication_status: {
        Args: { p_property_id: string; p_status: string };
        Returns: Json;
      };
      crm_buyer_interest_set_status: {
        Args: { p_interest_id: string; p_status: string };
        Returns: Json;
      };
      // --- CRM Acquéreurs ----------------------------------------------------
      crm_buyer_set_stage: {
        Args: { p_buyer_profile_id: string; p_stage: string };
        Returns: Json;
      };
      crm_buyer_qualify: {
        Args: { p_buyer_profile_id: string; p_status: string; p_reason?: string | null };
        Returns: Json;
      };
      crm_buyer_assign: {
        Args: { p_buyer_profile_id: string; p_user_id: string; p_responsibility?: string };
        Returns: Json;
      };
      crm_buyer_unassign: {
        Args: { p_buyer_profile_id: string; p_user_id: string };
        Returns: Json;
      };
      crm_buyer_upsert_criteria: {
        Args: {
          p_buyer_profile_id: string;
          p_property_types?: string[] | null;
          p_locations?: string[] | null;
          p_budget_min_cents?: number | null;
          p_budget_max_cents?: number | null;
          p_purchase_horizon?: string | null;
          p_financing?: string | null;
          p_project_nature?: string | null;
          p_decision_mode?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      crm_buyer_record_offer: {
        Args: {
          p_buyer_profile_id: string;
          p_property_id?: string | null;
          p_amount_cents?: number | null;
          p_note?: string | null;
        };
        Returns: Json;
      };
      crm_buyer_record_outcome: {
        Args: { p_buyer_profile_id: string; p_outcome: string; p_reason?: string | null };
        Returns: Json;
      };
      crm_buyer_reopen: {
        Args: { p_buyer_profile_id: string; p_reason: string };
        Returns: Json;
      };
      /* Corriger un budget mal déclaré. `p_budget_choice` à null retire la
         correction et rend la déclaration. Porte : crm_buyer_can_operate —
         la même que changer l'étape, commerciaux compris. */
      crm_buyer_set_budget: {
        Args: {
          p_buyer_profile_id: string;
          p_budget_choice?: string | null;
          p_motif?: string | null;
        };
        Returns: Json;
      };
      /* Archivage — administrateur SEUL (la fonction refuse les autres rôles). */
      crm_buyer_archive: {
        Args: { p_buyer_profile_id: string; p_motif?: string | null };
        Returns: Json;
      };
      crm_buyer_desarchive: {
        Args: { p_buyer_profile_id: string };
        Returns: Json;
      };
      crm_buyer_log_activity: {
        Args: {
          p_buyer_profile_id: string;
          p_type: string;
          p_outcome?: string | null;
          p_body?: string | null;
          p_occurred_at?: string | null;
        };
        Returns: Json;
      };
      crm_buyer_create_task: {
        /**
         * Les six paramètres sont REQUIS côté application. Une surcharge à cinq
         * paramètres subsiste en base — l'outil d'administration utilisé ne sait
         * pas supprimer une fonction, et Postgres refuse de retirer une valeur
         * par défaut. Un appel partiel correspondrait aux deux signatures et
         * serait rejeté ; les typer requis rend cette faute impossible.
         */
        Args: {
          p_buyer_profile_id: string;
          p_title: string;
          p_kind: string;
          p_due_at: string | null;
          p_assignee_user_id: string | null;
          p_interest_id: string | null;
        };
        Returns: Json;
      };
      crm_buyer_set_task_status: {
        Args: { p_task_id: string; p_status: string };
        Returns: Json;
      };
      /**
       * Corrige une tâche ENCORE À FAIRE. Un paramètre nul laisse le champ
       * inchangé ; `p_effacer_echeance` distingue « enlever la date » de
       * « ne pas y toucher », que `null` seul confondrait.
       */
      crm_buyer_update_task: {
        Args: {
          p_task_id: string;
          p_title?: string | null;
          p_due_at?: string | null;
          p_assignee_user_id?: string | null;
          p_effacer_echeance?: boolean;
        };
        Returns: Json;
      };
      crm_buyer_property_matches: {
        Args: { p_buyer_profile_id: string; p_limit?: number };
        Returns: Json;
      };

      // --- Communications ---------------------------------------------------
      crm_comm_eligibility: {
        Args: { p_contact_id: string; p_channel: string; p_category: string };
        Returns: Json;
      };
      crm_comm_upsert_template: {
        Args: {
          p_template_key: string;
          p_channel: string;
          p_category: string;
          p_name: string;
          p_subject?: string | null;
          p_body: string;
          p_body_format?: string;
          p_preview_text?: string | null;
          p_allowed_variables?: string[];
          p_notes?: string | null;
        };
        Returns: Json;
      };
      crm_comm_set_template_status: {
        Args: { p_template_id: string; p_status: string };
        Returns: Json;
      };
      crm_comm_add_suppression: {
        Args: {
          p_contact_id: string;
          p_channel: string;
          p_scope: string;
          p_reason: string;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      crm_comm_release_suppression: {
        Args: { p_id: string; p_reason: string };
        Returns: Json;
      };
      crm_comm_upsert_automation: {
        Args: {
          p_automation_key: string;
          p_name: string;
          p_trigger_event: string;
          p_template_key: string;
          p_channel: string;
          p_delay_minutes?: number;
          p_conditions?: Json;
          p_exit_rules?: Json;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      crm_comm_set_automation_status: {
        Args: { p_automation_id: string; p_status: string };
        Returns: Json;
      };
      crm_comm_claim_outbox: { Args: { p_limit?: number }; Returns: Json };
      crm_comm_prepare_message: { Args: { p_outbox_id: string }; Returns: Json };
      crm_comm_record_send: {
        Args: {
          p_message_id: string;
          p_status: string;
          p_provider: string;
          p_provider_message_id?: string | null;
          p_error_code?: string | null;
          p_error_detail?: string | null;
          p_rendered_subject?: string | null;
          p_rendered_body?: string | null;
        };
        Returns: Json;
      };
      crm_comm_reconcile_status: {
        Args: {
          p_message_id: string;
          p_status: string;
          p_provider_status?: string | null;
          p_error_code?: string | null;
        };
        Returns: Json;
      };
      crm_comm_cancel_message: {
        Args: { p_message_id: string; p_reason: string };
        Returns: Json;
      };
      crm_comm_retry_message: { Args: { p_message_id: string }; Returns: Json };
      crm_comm_schedule_reminders: { Args: { p_hours_ahead?: number }; Returns: Json };
      /* Pilotage pub — administrateur SEUL (chaque fonction revérifie le rôle). */
      crm_pilotage_enregistrer_conditions: {
        Args: {
          p_property_id: string;
          p_date_effet: string;
          p_vente_par_lots: boolean;
          p_nature_prix: string;
          p_prix_affiche_cents: number | null;
          p_taux_commission_pct: number | null;
          p_base_honoraires: string;
          p_part_prodigio_pct: number | null;
          p_taux_tva_pct: number | null;
          p_statut_commercial: string | null;
          p_prix_vente_final_cents: number | null;
          p_vendu_le: string | null;
          p_motif: string;
        };
        Returns: Json;
      };
      crm_pilotage_enregistrer_lot: {
        Args: {
          p_lot_id: string | null;
          p_property_id: string | null;
          p_numero: string | null;
          p_description: string | null;
          p_prix_cents: number | null;
          p_statut_commercial: string;
          p_prix_vente_final_cents: number | null;
          p_vendu_le: string | null;
          p_retire: boolean;
          p_motif: string;
        };
        Returns: Json;
      };
      crm_pilotage_saisir_cout_fixe: {
        Args: {
          p_property_id: string;
          p_type_cout: string;
          p_montant_ht_cents: number;
          p_note: string | null;
          p_cle_saisie: string | null;
        };
        Returns: Json;
      };
      crm_pilotage_annuler_cout_fixe: {
        Args: { p_cout_id: string; p_motif: string | null };
        Returns: Json;
      };
      /* Lecture Meta — rôle de service SEUL (route du matin, bouton côté serveur). */
      crm_pilotage_meta_synchro_demarrer: {
        Args: { p_declencheur: string; p_demandee_par: string | null };
        Returns: Json;
      };
      crm_pilotage_meta_remplacer_tranche: {
        Args: { p_synchro_id: string; p_debut: string; p_fin: string; p_lignes: Json; p_controle: Json };
        Returns: Json;
      };
      crm_pilotage_meta_enregistrer_pubs: { Args: { p_synchro_id: string; p_pubs: Json }; Returns: number };
      crm_pilotage_meta_remplacer_couverture: { Args: { p_synchro_id: string; p_lignes: Json }; Returns: number };
      crm_pilotage_meta_synchro_terminer: {
        Args: {
          p_synchro_id: string;
          p_statut: string;
          p_erreur: string | null;
          p_appels_api: number;
          p_devise: string | null;
          p_details: Json;
        };
        Returns: undefined;
      };
      /* Règles de rattachement — administrateur seul. */
      crm_pilotage_meta_ajouter_regle: {
        Args: { p_type_regle: string; p_valeur: string; p_cible: string; p_biens: string[]; p_note: string | null };
        Returns: Json;
      };
      crm_pilotage_meta_retirer_regle: { Args: { p_regle_id: string; p_motif: string | null }; Returns: Json };
      /* Totaux par pub sur une période — SECURITY INVOKER, la RLS s'applique. */
      crm_pilotage_meta_totaux: {
        Args: { p_debut: string | null; p_fin: string | null };
        Returns: PilotageMetaTotalPubRow[];
      };
      /* Pilotage, étape 3b : des COMPTES seulement, jamais une ligne d'acquéreur. */
      crm_pilotage_crm_par_jour: {
        Args: { p_debut: string | null; p_fin: string };
        Returns: { property_id: string; jour: string; demandes: number }[];
      };
      crm_pilotage_crm_cohorte: {
        Args: { p_debut: string | null; p_fin: string };
        Returns: { property_id: string | null; mesures: Json }[];
      };
      crm_pilotage_crm_par_pub: {
        Args: { p_debut: string | null; p_fin: string };
        Returns: {
          property_id: string;
          niveau: "pub" | "campagne" | "aucun";
          ad_id: string | null;
          campaign_id: string | null;
          demandes: number;
          personnes: number;
          qualifies: number;
          visites: number;
          visites_faites: number;
          offres: number;
        }[];
      };
      crm_pilotage_crm_debuts: {
        Args: Record<string, never>;
        Returns: { property_id: string | null; premier_jour: string }[];
      };
      /* Budget du formulaire par bien (20261128150000). */
      crm_pilotage_enregistrer_budget: {
        Args: {
          p_property_id: string;
          p_date_effet: string;
          p_tranches: string[];
          p_cible_min_cents: number;
          p_motif: string;
        };
        Returns: Json;
      };
      crm_pilotage_crm_budget: {
        Args: { p_debut: string | null; p_fin: string };
        Returns: {
          regroupement: "bien" | "pub" | "total";
          property_id: string | null;
          niveau: "pub" | "campagne" | "aucun" | null;
          ad_id: string | null;
          campaign_id: string | null;
          reponse: string | null;
          demandes: number;
          personnes: number;
          qualifies: number;
        }[];
      };
      /* Lecture PUBLIQUE (anon) : les seules tranches en vigueur, jamais la cible. */
      buyer_form_budget: { Args: { p_slug: string }; Returns: string[] | null };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
