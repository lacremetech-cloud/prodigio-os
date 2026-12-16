-- La transmission d'un acquereur a un partenaire : tracee, datee, comptee.
--
-- POURQUOI CETTE TABLE EXISTE. Les partenaires qui font les visites ne rendent
-- pas compte de leur traitement, et l'un d'eux sort les leads vers son propre
-- CRM. On ne sait donc ni ce que deviennent les personnes qu'on leur confie, ni
-- lequel travaille vraiment. Ces lignes sont la preuve qu'on leur apportera :
-- transmis, rappeles, rendez-vous, visites, ventes.
--
-- UNE LIGNE PAR TRANSMISSION, jamais ecrasee. Une meme personne peut etre
-- confiee a deux partenaires, ou deux fois au meme a six mois d'ecart : ce sont
-- deux faits distincts, pas une valeur a remplacer. Une transmission posee par
-- erreur s'annule avec un motif, elle ne se supprime pas -- la convention de la
-- maison depuis `contacts.doublon_probable_de`.
--
-- CE N'EST PAS UNE ETAPE DU PIPELINE. La constitution interdit de melanger les
-- notions : l'etape dit ou en est NOTRE travail, le retour du partenaire dit ou
-- en est le SIEN. Une transmission s'affiche en pastille ; elle ne deplace
-- aucune carte et ne touche a aucun `pipeline_stage`.
--
-- LE PARTENAIRE EST UNE ORGANISATION, pas un referentiel de plus.
-- `organizations` porte deja HERITAGE, JCA, LV Immobilier et Cimalpes en
-- `kind = 'agence_partenaire'`. Une table « partenaires » aurait duplique
-- l'objet Organisation du modele de domaine, ce que la constitution refuse.
--
-- CONSENTEMENT : ENREGISTRE, PAS BLOQUE. La regle « sans consentement, pas de
-- transmission » attend la question posee dans le formulaire des landings
-- (etape 4 de la mission). La bloquer des aujourd'hui empecherait toute
-- transmission : aucune ligne de `privacy_records` ne porte la finalite
-- `transmission_partenaire`, et les 823 leads du tableur sont en
-- `non_demande`. D'ici la, chaque transmission ECRIT sa trace de finalite
-- `transmission_partenaire` et l'ecran avertit quand le consentement manque.
-- Decide par Rayyan le 16/12/2026 (docs/05-OPEN-QUESTIONS.md n° 53).

create table if not exists public.buyer_transmissions (
  id                uuid primary key default gen_random_uuid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  -- La personne : toujours. Le bien et la demande : quand la transmission porte
  -- sur un bien precis, ce qui est le cas courant mais pas le seul (on peut
  -- confier quelqu'un a un partenaire pour son projet, sans bien identifie).
  buyer_profile_id  uuid not null references public.buyer_profiles(id) on delete cascade,
  buyer_interest_id uuid references public.buyer_interests(id) on delete set null,
  property_id       uuid references public.properties(id) on delete set null,

  organization_id   uuid not null references public.organizations(id),

  transmis_le       timestamptz not null default now(),
  transmis_par      uuid,
  motif             text not null,

  -- L'echeance du rappel : c'est elle qui fait exister le suivi. Sans date, une
  -- transmission est un envoi sans retour.
  relance_le        date,

  -- LE STADE LE PLUS AVANCE ATTEINT CHEZ LE PARTENAIRE, et non le dernier
  -- evenement en date. Les compteurs se lisent cumulativement : une personne
  -- arrivee en visite compte aussi dans « rappeles » et « rendez-vous ». Garder
  -- le dernier evenement ferait disparaitre un lead des compteurs qu'il a
  -- pourtant franchis, et la preuve qu'on apporte au partenaire serait fausse.
  retour            text not null default 'transmis',
  retour_le         timestamptz,
  retour_note       text,

  annule_le         timestamptz,
  annule_par        uuid,
  annule_motif      text,

  constraint buyer_transmissions_motif_non_vide
    check (length(btrim(motif)) > 0),
  constraint buyer_transmissions_retour_check
    check (retour = any (array[
      'transmis',
      'rappele',
      'rdv',
      'visite',
      'vente',
      'sans_suite'
    ])),
  -- Annuler, c'est dire pourquoi. Les trois colonnes vont ensemble ou pas du
  -- tout : une annulation sans motif ne se relit pas six mois plus tard.
  constraint buyer_transmissions_annulation_complete
    check ((annule_le is null and annule_motif is null)
        or (annule_le is not null and length(btrim(coalesce(annule_motif, ''))) > 0))
);

comment on table public.buyer_transmissions is
  'Les acquereurs confies a une agence partenaire, et ce que le partenaire en a fait. Une ligne par transmission, jamais ecrasee. Le partenaire est une organisation de kind agence_partenaire. Distinct de l''etape du pipeline : l''etape dit ou en est notre travail, le retour dit ou en est le sien.';

comment on column public.buyer_transmissions.retour is
  'Le stade le PLUS AVANCE atteint chez le partenaire (transmis, rappele, rdv, visite, vente, sans_suite), et non le dernier evenement en date : les compteurs se lisent cumulativement.';

comment on column public.buyer_transmissions.relance_le is
  'Quand reclamer un retour au partenaire. C''est cette date qui fait exister le suivi.';

-- Les compteurs lisent par partenaire ; le suivi lit par relance due ; la fiche
-- lit par personne.
create index if not exists buyer_transmissions_organization_idx
  on public.buyer_transmissions (organization_id)
  where annule_le is null;

create index if not exists buyer_transmissions_profile_idx
  on public.buyer_transmissions (buyer_profile_id);

create index if not exists buyer_transmissions_relance_idx
  on public.buyer_transmissions (relance_le)
  where annule_le is null and relance_le is not null;

-- --------------------------------------------------------------------------
-- DEFENSE EN PROFONDEUR : on ne confie un acquereur qu'a un partenaire.
--
-- La fonction d'ecriture le verifie deja. Ce declencheur est la pour le jour ou
-- une autre fonction l'oubliera : transmettre un lead a « Prodigio » n'aurait
-- aucun sens, et transmettre a une organisation suspendue reviendrait a l'ecrire
-- dans le vide.
-- --------------------------------------------------------------------------
create or replace function public.buyer_transmissions_partenaire_valide()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_kind   text;
  v_status text;
begin
  select o.kind, o.status into v_kind, v_status
    from public.organizations o
   where o.id = new.organization_id;

  if v_kind is distinct from 'agence_partenaire' then
    raise exception 'organisation % n''est pas une agence partenaire', new.organization_id
      using errcode = '22023';
  end if;

  if v_status is distinct from 'actif' then
    raise exception 'agence partenaire % inactive', new.organization_id
      using errcode = '22023';
  end if;

  return new;
end;
$function$;

revoke all on function public.buyer_transmissions_partenaire_valide() from public;

drop trigger if exists buyer_transmissions_partenaire_valide on public.buyer_transmissions;
create trigger buyer_transmissions_partenaire_valide
  before insert or update of organization_id on public.buyer_transmissions
  for each row execute function public.buyer_transmissions_partenaire_valide();

-- --------------------------------------------------------------------------
-- LECTURE : exactement la frontiere des dossiers acquereurs, pas une de plus.
--
-- Aucune ecriture directe, comme toutes les tables du CRM acquereurs : la
-- mutation passe par les fonctions `crm_buyer_transmission_*`.
-- --------------------------------------------------------------------------
alter table public.buyer_transmissions enable row level security;

revoke all on table public.buyer_transmissions from anon;
revoke all on table public.buyer_transmissions from authenticated;
grant select on table public.buyer_transmissions to authenticated;

drop policy if exists buyer_transmissions_read on public.buyer_transmissions;
create policy buyer_transmissions_read on public.buyer_transmissions
  for select to authenticated
  using (buyer_profile_id in (select public.crm_visible_buyer_profile_ids()));

drop trigger if exists buyer_transmissions_set_updated_at on public.buyer_transmissions;
create trigger buyer_transmissions_set_updated_at
  before update on public.buyer_transmissions
  for each row execute function public.set_updated_at();

-- --------------------------------------------------------------------------
-- LE JOURNAL D'AUDIT ACCEPTE LA NOUVELLE ENTITE ET SES TROIS EVENEMENTS.
--
-- Les deux contraintes se reecrivent en entier, comme l'a fait chaque migration
-- qui les a elargies : une valeur absente de la liste fait echouer l'insertion
-- d'audit, et comme elle partage la transaction de l'ecriture metier, tout est
-- annule sans que l'ecran puisse dire pourquoi.
-- --------------------------------------------------------------------------
alter table public.audit_events drop constraint audit_events_entity_type_check;

alter table public.audit_events add constraint audit_events_entity_type_check check (
  entity_type = any (array[
    'opportunity', 'contact', 'membership', 'organization', 'invitation',
    'calendar_connection', 'estimation_appointment', 'estimation_report',
    'mandate', 'economic_rule', 'document', 'property', 'buyer_interest',
    'buyer_profile', 'buyer_transmission', 'communication_message',
    'communication_template', 'communication_automation',
    'communication_suppression', 'pilotage_conditions', 'pilotage_lot',
    'pilotage_cout_fixe', 'pilotage_meta_regle', 'pilotage_budget'
  ])
);

alter table public.audit_events drop constraint audit_events_event_type_check;

alter table public.audit_events add constraint audit_events_event_type_check check (
  event_type = any (array[
    'creation', 'changement_stade', 'changement_segment', 'changement_affectation',
    'changement_permission', 'resolution_doublon', 'resultat_commercial',
    'invitation_creee', 'invitation_renvoyee', 'invitation_revoquee',
    'invitation_acceptee', 'changement_role', 'activation_membre',
    'desactivation_membre', 'calendrier_connecte', 'calendrier_deconnecte',
    'estimation_planifiee', 'estimation_replanifiee', 'estimation_annulee',
    'estimation_resultat', 'estimation_realisee', 'decision_eligibilite',
    'regle_economique_maj', 'mandat_brouillon', 'mandat_propose', 'mandat_signe',
    'mandat_refuse', 'mandat_expire', 'mandat_annule', 'document_ajoute',
    'document_remplace', 'document_supprime', 'bien_cree', 'bien_identite',
    'bien_positionnement', 'bien_statut', 'bien_responsable', 'bien_media_ajoute',
    'bien_media_supprime', 'bien_media_principal', 'bien_document_ajoute',
    'bien_document_supprime', 'bien_production_maj', 'bien_pret',
    'bien_public_config', 'bien_public_media_ajoute', 'bien_public_media_supprime',
    'bien_public_hero', 'bien_public_valide', 'bien_public_statut', 'bien_publie',
    'bien_depublie', 'acquereur_interet_statut', 'acquereur_profil_cree',
    'acquereur_interet_rattache', 'acquereur_stade', 'acquereur_qualification',
    'acquereur_affectation', 'acquereur_criteres', 'acquereur_offre',
    'acquereur_resultat', 'acquereur_traitement', 'acquereur_transmission',
    'acquereur_transmission_retour', 'acquereur_transmission_annulee',
    'communication_planifiee', 'communication_preparee', 'communication_envoyee',
    'communication_livree', 'communication_echec', 'communication_bloquee',
    'communication_annulee', 'communication_rejouee', 'communication_statut',
    'modele_cree', 'modele_maj', 'modele_statut', 'automatisation_creee',
    'automatisation_maj', 'automatisation_statut', 'opposition_ajoutee',
    'opposition_levee', 'formulaire_acquereur', 'bien_espace_travail',
    'acquereur_archive', 'acquereur_desarchive', 'acquereur_budget',
    'pilotage_conditions_saisies', 'pilotage_lot_cree', 'pilotage_lot_modifie',
    'pilotage_cout_saisi', 'pilotage_cout_annule', 'pilotage_regle_ajoutee',
    'pilotage_regle_retiree', 'pilotage_budget_saisi'
  ])
);

-- Controle : aucune ligne existante ne doit sortir des listes reecrites.
do $controle$
declare
  v_n bigint;
begin
  select count(*) into v_n from public.audit_events
   where entity_type not in (
     'opportunity','contact','membership','organization','invitation',
     'calendar_connection','estimation_appointment','estimation_report','mandate',
     'economic_rule','document','property','buyer_interest','buyer_profile',
     'buyer_transmission','communication_message','communication_template',
     'communication_automation','communication_suppression','pilotage_conditions',
     'pilotage_lot','pilotage_cout_fixe','pilotage_meta_regle','pilotage_budget'
   );
  if v_n > 0 then
    raise exception 'la liste des entites auditees en oublie % ligne(s)', v_n;
  end if;
end
$controle$;
