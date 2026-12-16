-- ACTIVER OU SUSPENDRE UNE AGENCE PARTENAIRE.
--
-- Les partenaires SONT des Organisations (`kind = 'agence_partenaire'`) : il
-- n'existe pas de table « partenaires », ce serait un deuxieme objet pour la
-- meme chose. Les creer passe deja par `crm_register_partner_organization` ;
-- il manquait de quoi en retirer un de la liste sans le supprimer.
--
-- ON SUSPEND, ON NE SUPPRIME PAS. Les transmissions deja posees pointent sur
-- l'organisation : la supprimer effacerait a qui on a confie qui. Un
-- partenaire suspendu n'est plus proposable (le declencheur
-- `buyer_transmissions_partenaire_valide` refuse une organisation inactive),
-- mais son nom reste lisible sur les transmissions passees.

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
    'partenaire_statut',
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

-- Controle : aucune ligne existante ne doit sortir de la liste reecrite.
do $controle$
declare
  v_n bigint;
begin
  select count(*) into v_n from public.audit_events
   where event_type not in (
     'creation','changement_stade','changement_segment','changement_affectation',
     'changement_permission','resolution_doublon','resultat_commercial',
     'invitation_creee','invitation_renvoyee','invitation_revoquee',
     'invitation_acceptee','changement_role','activation_membre',
     'desactivation_membre','calendrier_connecte','calendrier_deconnecte',
     'estimation_planifiee','estimation_replanifiee','estimation_annulee',
     'estimation_resultat','estimation_realisee','decision_eligibilite',
     'regle_economique_maj','mandat_brouillon','mandat_propose','mandat_signe',
     'mandat_refuse','mandat_expire','mandat_annule','document_ajoute',
     'document_remplace','document_supprime','bien_cree','bien_identite',
     'bien_positionnement','bien_statut','bien_responsable','bien_media_ajoute',
     'bien_media_supprime','bien_media_principal','bien_document_ajoute',
     'bien_document_supprime','bien_production_maj','bien_pret',
     'bien_public_config','bien_public_media_ajoute','bien_public_media_supprime',
     'bien_public_hero','bien_public_valide','bien_public_statut','bien_publie',
     'bien_depublie','acquereur_interet_statut','acquereur_profil_cree',
     'acquereur_interet_rattache','acquereur_stade','acquereur_qualification',
     'acquereur_affectation','acquereur_criteres','acquereur_offre',
     'acquereur_resultat','acquereur_traitement','acquereur_transmission',
     'acquereur_transmission_retour','acquereur_transmission_annulee',
     'partenaire_statut',
     'communication_planifiee','communication_preparee','communication_envoyee',
     'communication_livree','communication_echec','communication_bloquee',
     'communication_annulee','communication_rejouee','communication_statut',
     'modele_cree','modele_maj','modele_statut','automatisation_creee',
     'automatisation_maj','automatisation_statut','opposition_ajoutee',
     'opposition_levee','formulaire_acquereur','bien_espace_travail',
     'acquereur_archive','acquereur_desarchive','acquereur_budget',
     'pilotage_conditions_saisies','pilotage_lot_cree','pilotage_lot_modifie',
     'pilotage_cout_saisi','pilotage_cout_annule','pilotage_regle_ajoutee',
     'pilotage_regle_retiree','pilotage_budget_saisi'
   );
  if v_n > 0 then
    raise exception 'la liste des evenements audites en oublie % ligne(s)', v_n;
  end if;
end
$controle$;

create or replace function public.crm_partenaire_statut(
  p_organization_id uuid,
  p_statut          text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_uid    uuid := auth.uid();
  v_ancien text;
  v_kind   text;
begin
  if v_uid is null then
    raise exception 'authentification requise' using errcode = '28000';
  end if;
  perform public.crm_require_role('administrateur');

  if p_statut not in ('actif', 'suspendu') then
    raise exception 'statut inconnu' using errcode = '22023';
  end if;

  select status, kind into v_ancien, v_kind
    from public.organizations where id = p_organization_id for update;
  if v_ancien is null then
    raise exception 'organisation introuvable' using errcode = '22023';
  end if;
  -- L'operateur Prodigio n'est pas un partenaire : le suspendre fermerait la
  -- maison. Cette fonction ne touche qu'aux agences partenaires.
  if v_kind <> 'agence_partenaire' then
    raise exception 'cette organisation n''est pas une agence partenaire'
      using errcode = '22023';
  end if;

  -- Rien a ecrire : on ne journalise pas un changement qui n'en est pas un.
  if v_ancien = p_statut then
    return jsonb_build_object('ok', true, 'inchange', true, 'statut', v_ancien);
  end if;

  update public.organizations
     set status = p_statut, updated_at = now()
   where id = p_organization_id;

  insert into public.audit_events
    (actor_user_id, entity_type, entity_id, event_type, old_value, new_value)
  values
    (v_uid, 'organization', p_organization_id, 'partenaire_statut',
     jsonb_build_object('status', v_ancien),
     jsonb_build_object('status', p_statut));

  return jsonb_build_object('ok', true, 'statut', p_statut);
end;
$fn$;

revoke all on function public.crm_partenaire_statut(uuid, text) from public;
revoke all on function public.crm_partenaire_statut(uuid, text) from anon;
grant execute on function public.crm_partenaire_statut(uuid, text) to authenticated, service_role;
