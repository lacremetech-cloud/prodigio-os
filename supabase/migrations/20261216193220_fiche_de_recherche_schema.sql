-- LA FICHE DE RECHERCHE DEVIENT UNE VRAIE FICHE.
--
-- Constat avant d'écrire (vérifié en base le 16/12/2026) : sur 1 715 fiches,
-- `locations` ne contient QUE la commune du bien cliqué (811 fois
-- « font-romeu », 458 fois « cassis », 378 fois « les deux alpes ») et
-- `property_types` que le type de ce bien. Le budget chiffré existe sur UNE
-- fiche, l'horizon sur deux. La table décrivait donc le clic, pas le projet.
-- Et le formulaire d'édition (`BuyerCriteriaForm`) n'était monté sur aucun
-- écran : personne ne pouvait la remplir, ce qui explique le reste.
--
-- Cette migration AJOUTE, elle ne retire rien : aucune colonne supprimée,
-- aucune valeur écrasée, aucun défaut qui réécrirait l'existant. Les colonnes
-- historiques (`locations`, `property_types`, `purchase_horizon`, `financing`,
-- `project_nature`, `decision_mode`) gardent leur sens et leur contenu ; ce
-- sont les nouvelles colonnes et la table de provenance qui disent désormais
-- d'où vient chaque valeur, et donc à quel point on peut s'y fier.
--
-- TROIS DÉCISIONS DE MODÈLE, et leurs raisons.
--
--  1. L'USAGE N'EST PAS UNE NOUVELLE COLONNE. `project_nature` portait déjà
--     « résidence principale / secondaire / investissement » depuis le funnel.
--     Ajouter un « usage » à côté aurait donné deux champs pour la même
--     question, divergents au premier appel. On ÉTEND son vocabulaire d'une
--     valeur (location saisonnière) et on le contraint enfin.
--
--  2. L'HORIZON SE DATE. « Sous six mois » dit en juin ne veut plus rien dire
--     en décembre. Sans `horizon_pose_le`, une tranche est une phrase, pas une
--     échéance — et le réveil du vivier est impossible. D'où le trio
--     tranche + date de pose + date cible, et l'échéance `reveil_le` qui en
--     découle (calculée par `crm_reveil_echeance`, migration suivante).
--
--  3. LES TAGS SONT RÉFÉRENCÉS, PAS SAISIS LIBREMENT. Un « vue mer » tapé à la
--     main à côté d'un « vue-mer » ne se croisera jamais avec un bien. La liste
--     vit dans `search_tags`, s'enrichit depuis l'interface, et un déclencheur
--     refuse un slug inconnu. C'est le prix à payer pour que la correspondance
--     biens / acquéreurs (étape 6) ait une chance de fonctionner.

-- ---------------------------------------------------------------- 1. Colonnes
alter table public.buyer_search_criteria
  -- Zones : la liste `locations` reste le « où », ces colonnes la précisent.
  add column if not exists zones_exclues text[] not null default '{}'::text[],
  add column if not exists rayon_km integer,
  -- Type et usage.
  add column if not exists neuf_ou_ancien text,
  -- Budget : d'où vient le chiffre compte autant que le chiffre.
  add column if not exists budget_source text,
  -- Financement : orthogonal au mode de financement déjà porté par `financing`
  -- (on peut payer comptant APRÈS avoir vendu).
  add column if not exists vente_prealable boolean not null default false,
  add column if not exists bien_a_vendre text,
  -- Horizon : la tranche, sa date de pose, la date cible, l'échéance de réveil.
  add column if not exists horizon_tranche text,
  add column if not exists horizon_pose_le date,
  add column if not exists horizon_date date,
  add column if not exists reveil_le date,
  -- Une échéance posée à la main ne se fait pas recalculer par la machine.
  add column if not exists reveil_a_la_main boolean not null default false,
  -- Critères, sur la liste partagée avec les biens.
  add column if not exists tags_indispensables text[] not null default '{}'::text[],
  add column if not exists tags_eliminatoires text[] not null default '{}'::text[],
  -- Les minimums chiffrés : des nombres, pas des étiquettes, parce que la
  -- correspondance les comparera (« au moins 4 chambres »).
  add column if not exists surface_min_m2 integer,
  add column if not exists terrain_min_m2 integer,
  add column if not exists chambres_min integer,
  add column if not exists stationnements_min integer,
  -- Contexte humain : ce qui fait qu'on sait COMMENT lui parler.
  add column if not exists motivation text,
  add column if not exists decideurs text,
  add column if not exists langue text,
  add column if not exists canal_prefere text,
  add column if not exists creneaux text;

-- ------------------------------------------------------------ 2. Contraintes
-- Écrites en clair, jamais `= any(fonction())` : une contrainte doit rester
-- lisible dans un dump et ne pas dépendre d'une fonction pour être restaurée
-- (règle posée le 10/11 par `une_seule_liste_d_etapes`).
--
-- Chaque ajout est précédé d'un contrôle qui REFUSE de poser la contrainte si
-- une ligne existante en sort : on ne découvre pas en production qu'une
-- migration a verrouillé une valeur déjà utilisée.
do $controle$
declare v_hors integer;
begin
  select count(*) into v_hors from public.buyer_search_criteria
   where project_nature is not null
     and project_nature not in ('residence_principale','residence_secondaire',
                                'investissement','location_saisonniere','autre');
  if v_hors > 0 then
    raise exception 'reprise requise : % fiche(s) portent une nature de projet hors liste', v_hors;
  end if;
end;
$controle$;

alter table public.buyer_search_criteria
  drop constraint if exists buyer_search_criteria_project_nature_check;
alter table public.buyer_search_criteria
  add constraint buyer_search_criteria_project_nature_check
  check (project_nature is null or project_nature in (
    'residence_principale','residence_secondaire','investissement',
    'location_saisonniere','autre'));

alter table public.buyer_search_criteria
  drop constraint if exists buyer_search_criteria_neuf_ou_ancien_check;
alter table public.buyer_search_criteria
  add constraint buyer_search_criteria_neuf_ou_ancien_check
  check (neuf_ou_ancien is null or neuf_ou_ancien in ('neuf','ancien','indifferent'));

alter table public.buyer_search_criteria
  drop constraint if exists buyer_search_criteria_budget_source_check;
alter table public.buyer_search_criteria
  add constraint buyer_search_criteria_budget_source_check
  check (budget_source is null or budget_source in ('formulaire','declare','estime_commercial'));

alter table public.buyer_search_criteria
  drop constraint if exists buyer_search_criteria_horizon_tranche_check;
alter table public.buyer_search_criteria
  add constraint buyer_search_criteria_horizon_tranche_check
  check (horizon_tranche is null or horizon_tranche in (
    'moins_3_mois','3_6_mois','6_12_mois','12_24_mois','plus_24_mois'));

-- Une tranche sans date de pose est une phrase, pas une échéance.
alter table public.buyer_search_criteria
  drop constraint if exists buyer_search_criteria_horizon_datable;
alter table public.buyer_search_criteria
  add constraint buyer_search_criteria_horizon_datable
  check (horizon_tranche is null or horizon_pose_le is not null);

alter table public.buyer_search_criteria
  drop constraint if exists buyer_search_criteria_canal_prefere_check;
alter table public.buyer_search_criteria
  add constraint buyer_search_criteria_canal_prefere_check
  check (canal_prefere is null or canal_prefere in ('appel','whatsapp','email'));

-- Bornes de bon sens : elles n'encodent aucun choix commercial, seulement le
-- refus d'un chiffre absurde (un rayon de 40 000 km, 900 chambres).
alter table public.buyer_search_criteria
  drop constraint if exists buyer_search_criteria_mesures_positives;
alter table public.buyer_search_criteria
  add constraint buyer_search_criteria_mesures_positives
  check (
    (rayon_km is null or (rayon_km >= 0 and rayon_km <= 500))
    and (surface_min_m2 is null or (surface_min_m2 >= 0 and surface_min_m2 <= 100000))
    and (terrain_min_m2 is null or (terrain_min_m2 >= 0 and terrain_min_m2 <= 10000000))
    and (chambres_min is null or (chambres_min >= 0 and chambres_min <= 60))
    and (stationnements_min is null or (stationnements_min >= 0 and stationnements_min <= 60))
  );

-- ------------------------------------------------- 3. La liste de tags commune
-- Partagée avec les biens : c'est tout l'intérêt. Un tag n'est pas un mot-clé
-- décoratif, c'est la seule chose qui permettra de dire « ce bien répond à son
-- “pas de lits froids” ». D'où le slug normalisé et la famille, qui sert à
-- regrouper à l'écran plutôt qu'à afficher quarante cases en vrac.
create table if not exists public.search_tags (
  slug text primary key,
  label text not null,
  famille text not null,
  actif boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  constraint search_tags_slug_format check (slug ~ '^[a-z0-9]+(_[a-z0-9]+)*$'),
  constraint search_tags_label_non_vide check (btrim(label) <> ''),
  constraint search_tags_famille_check check (famille in (
    'vue','exterieur','interieur','environnement','acces','services','autre'))
);

comment on table public.search_tags is
  'Liste de critères normalisés, partagée entre la fiche de recherche acquéreur et les biens. S''enrichit depuis l''interface (crm_tag_recherche_ajouter).';

-- L'amorce. Elle vient de ce qui revient vraiment dans les notes et les
-- annonces de ce marché, pas d'une liste générique de portail immobilier.
-- `on conflict do nothing` : la migration est rejouable, et un tag renommé
-- depuis l'interface n'est pas réécrit par un rejeu.
insert into public.search_tags (slug, label, famille) values
  ('vue_mer', 'Vue mer', 'vue'),
  ('vue_montagne', 'Vue montagne', 'vue'),
  ('vue_degagee', 'Vue dégagée', 'vue'),
  ('sans_vis_a_vis', 'Sans vis-à-vis', 'vue'),
  ('piscine', 'Piscine', 'exterieur'),
  ('jardin', 'Jardin', 'exterieur'),
  ('terrasse', 'Grande terrasse', 'exterieur'),
  ('terrain_constructible', 'Terrain constructible', 'exterieur'),
  ('plain_pied', 'De plain-pied', 'interieur'),
  ('ascenseur', 'Ascenseur', 'interieur'),
  ('cheminee', 'Cheminée', 'interieur'),
  ('cave_a_vin', 'Cave à vin', 'interieur'),
  ('spa_hammam', 'Spa ou hammam', 'interieur'),
  ('salle_de_sport', 'Salle de sport', 'interieur'),
  ('meuble', 'Vendu meublé', 'interieur'),
  ('calme', 'Au calme', 'environnement'),
  ('sans_residence_de_tourisme', 'Pas de résidence de tourisme autour', 'environnement'),
  ('non_mitoyen', 'Non mitoyen', 'environnement'),
  ('hors_copropriete', 'Hors copropriété', 'environnement'),
  ('sans_travaux', 'Sans travaux à prévoir', 'environnement'),
  ('pied_des_pistes', 'Pied des pistes', 'acces'),
  ('plage_a_pied', 'Plage à pied', 'acces'),
  ('commerces_a_pied', 'Commerces à pied', 'acces'),
  ('proche_aeroport', 'Proche d''un aéroport', 'acces'),
  ('stationnement', 'Stationnement privatif', 'services'),
  ('gardiennage', 'Gardiennage', 'services'),
  ('conciergerie', 'Conciergerie', 'services')
on conflict (slug) do nothing;

alter table public.search_tags enable row level security;
drop policy if exists search_tags_read on public.search_tags;
create policy search_tags_read on public.search_tags
  for select to authenticated using (public.crm_has_access());

revoke all on table public.search_tags from anon;
revoke all on table public.search_tags from authenticated;
grant select on table public.search_tags to authenticated;

-- ---------------------------------------------- 4. La provenance, champ par champ
-- UNE VALEUR EXTRAITE PAR L'IA N'EST PAS UNE VALEUR VRAIE.
--
-- C'est la raison d'être de cette table, et elle est écrite ici plutôt qu'à
-- l'étape où l'IA arrivera, pour que l'écran sache dès maintenant distinguer
-- « elle l'a dit » de « on l'a déduit du bien qu'elle a cliqué ». Sans cette
-- distinction, les 1 715 zones déduites d'un clic passeraient pour des zones
-- recherchées, et la première correspondance proposerait Font-Romeu à 811
-- personnes qui n'ont jamais dit chercher Font-Romeu.
--
-- Une ligne par GROUPE de champs, pas par colonne : on valide « le budget »,
-- pas « budget_min_cents » puis « budget_max_cents ». Onze groupes, qui sont
-- exactement les blocs de l'écran — un groupe de plus serait un groupe que
-- personne ne valide.
create table if not exists public.buyer_criteria_sources (
  buyer_profile_id uuid not null references public.buyer_profiles(id) on delete cascade,
  champ text not null,
  origine text not null,
  /* De quoi relire la décision sans rejouer l'historique : un aperçu court de
     ce qui a été retenu, pas la valeur structurée (elle est dans la table des
     critères, et la dupliquer créerait deux vérités). */
  apercu text,
  renseigne_le timestamptz not null default now(),
  renseigne_par uuid references auth.users(id) on delete set null,
  valide_le timestamptz,
  valide_par uuid references auth.users(id) on delete set null,
  primary key (buyer_profile_id, champ),
  constraint buyer_criteria_sources_champ_check check (champ in (
    'zones','types','usage','budget','financement','horizon',
    'indispensables','eliminatoires','minimums','contexte','notes')),
  constraint buyer_criteria_sources_origine_check check (origine in (
    'bien_clique','formulaire','appel','ia')),
  /* Validé par personne n'est pas validé : les deux colonnes vont ensemble. */
  constraint buyer_criteria_sources_validation_complete check (
    (valide_le is null and valide_par is null) or (valide_le is not null and valide_par is not null)),
  constraint buyer_criteria_sources_apercu_borne check (apercu is null or length(apercu) <= 400)
);

comment on table public.buyer_criteria_sources is
  'Provenance de chaque groupe de champs de la fiche de recherche : d''où vient la valeur, quand, par qui, et si un humain l''a validée. Une origine « ia » non validée n''est pas une vérité.';

create index if not exists buyer_criteria_sources_a_valider_idx
  on public.buyer_criteria_sources (buyer_profile_id)
  where origine = 'ia' and valide_le is null;

alter table public.buyer_criteria_sources enable row level security;
drop policy if exists buyer_criteria_sources_read on public.buyer_criteria_sources;
create policy buyer_criteria_sources_read on public.buyer_criteria_sources
  for select to authenticated
  using (buyer_profile_id in (select public.crm_visible_buyer_profile_ids()));

revoke all on table public.buyer_criteria_sources from anon;
revoke all on table public.buyer_criteria_sources from authenticated;
grant select on table public.buyer_criteria_sources to authenticated;

-- ------------------------------------------- 5. Les tags existent vraiment
-- Une clé étrangère ne sait pas vérifier un tableau. Ce déclencheur le fait,
-- et refuse aussi qu'un même critère soit à la fois indispensable et
-- éliminatoire — une fiche qui dit « il faut une piscine » et « pas de
-- piscine » ne décrit rien, et aucune correspondance ne saurait quoi en faire.
create or replace function public.buyer_search_criteria_tags_valides()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare v_inconnu text; v_double text;
begin
  select t into v_inconnu
    from unnest(coalesce(new.tags_indispensables, '{}'::text[])
                || coalesce(new.tags_eliminatoires, '{}'::text[])) as t
   where not exists (select 1 from public.search_tags s where s.slug = t)
   limit 1;
  if v_inconnu is not null then
    raise exception 'critère inconnu : %', v_inconnu using errcode = '22023';
  end if;

  select t into v_double
    from unnest(coalesce(new.tags_indispensables, '{}'::text[])) as t
   where t = any (coalesce(new.tags_eliminatoires, '{}'::text[]))
   limit 1;
  if v_double is not null then
    raise exception 'le critère « % » ne peut pas être à la fois indispensable et éliminatoire', v_double
      using errcode = '22023';
  end if;

  return new;
end;
$fn$;

revoke all on function public.buyer_search_criteria_tags_valides() from public;
revoke all on function public.buyer_search_criteria_tags_valides() from anon;

drop trigger if exists buyer_search_criteria_tags_valides on public.buyer_search_criteria;
create trigger buyer_search_criteria_tags_valides
  before insert or update of tags_indispensables, tags_eliminatoires
  on public.buyer_search_criteria
  for each row execute function public.buyer_search_criteria_tags_valides();

-- ----------------------------------------------- 6. Lire le vivier à réveiller
-- L'écran « À réveiller » interroge une date et un dossier actif : sans cet
-- index il relit 1 715 lignes à chaque ouverture, et il y en aura dix mille.
create index if not exists buyer_search_criteria_reveil_idx
  on public.buyer_search_criteria (reveil_le)
  where reveil_le is not null;

-- --------------------------------------------------- 7. Le journal d'audit
-- Les DEUX contraintes sont réécrites EN ENTIER, valeurs existantes comprises :
-- une contrainte `check` ne s'étend pas, elle se remplace. Le contrôle qui suit
-- refuse la migration si une seule ligne du journal sortait de la nouvelle
-- liste — le journal est non modifiable, une contrainte qui le rejette le rend
-- illisible.
do $controle$
declare v_hors integer;
begin
  select count(*) into v_hors from public.audit_events
   where entity_type not in (
     'opportunity','contact','membership','organization','invitation',
     'calendar_connection','estimation_appointment','estimation_report','mandate',
     'economic_rule','document','property','buyer_interest','buyer_profile',
     'buyer_transmission','search_tag','communication_message','communication_template',
     'communication_automation','communication_suppression','pilotage_conditions',
     'pilotage_lot','pilotage_cout_fixe','pilotage_meta_regle','pilotage_budget');
  if v_hors > 0 then
    raise exception 'la nouvelle liste d''entités rejette % événement(s) déjà écrits', v_hors;
  end if;
end;
$controle$;

alter table public.audit_events drop constraint if exists audit_events_entity_type_check;
alter table public.audit_events add constraint audit_events_entity_type_check
  check (entity_type = any (array[
    'opportunity','contact','membership','organization','invitation',
    'calendar_connection','estimation_appointment','estimation_report','mandate',
    'economic_rule','document','property','buyer_interest','buyer_profile',
    'buyer_transmission','search_tag','communication_message','communication_template',
    'communication_automation','communication_suppression','pilotage_conditions',
    'pilotage_lot','pilotage_cout_fixe','pilotage_meta_regle','pilotage_budget'
  ]::text[]));

do $controle$
declare v_hors integer;
begin
  select count(*) into v_hors from public.audit_events
   where event_type not in (
     'creation','changement_stade','changement_segment','changement_affectation',
     'changement_permission','resolution_doublon','resultat_commercial','invitation_creee',
     'invitation_renvoyee','invitation_revoquee','invitation_acceptee','changement_role',
     'activation_membre','desactivation_membre','calendrier_connecte','calendrier_deconnecte',
     'estimation_planifiee','estimation_replanifiee','estimation_annulee','estimation_resultat',
     'estimation_realisee','decision_eligibilite','regle_economique_maj','mandat_brouillon',
     'mandat_propose','mandat_signe','mandat_refuse','mandat_expire','mandat_annule',
     'document_ajoute','document_remplace','document_supprime','bien_cree','bien_identite',
     'bien_positionnement','bien_statut','bien_responsable','bien_media_ajoute',
     'bien_media_supprime','bien_media_principal','bien_document_ajoute','bien_document_supprime',
     'bien_production_maj','bien_pret','bien_public_config','bien_public_media_ajoute',
     'bien_public_media_supprime','bien_public_hero','bien_public_valide','bien_public_statut',
     'bien_publie','bien_depublie','acquereur_interet_statut','acquereur_profil_cree',
     'acquereur_interet_rattache','acquereur_stade','acquereur_qualification',
     'acquereur_affectation','acquereur_criteres','acquereur_horizon','acquereur_reveil',
     'acquereur_offre','acquereur_resultat','acquereur_traitement','acquereur_transmission',
     'acquereur_transmission_retour','acquereur_transmission_annulee','partenaire_statut',
     'tag_recherche_cree','communication_planifiee','communication_preparee',
     'communication_envoyee','communication_livree','communication_echec','communication_bloquee',
     'communication_annulee','communication_rejouee','communication_statut','modele_cree',
     'modele_maj','modele_statut','automatisation_creee','automatisation_maj',
     'automatisation_statut','opposition_ajoutee','opposition_levee','formulaire_acquereur',
     'bien_espace_travail','acquereur_archive','acquereur_desarchive','acquereur_budget',
     'pilotage_conditions_saisies','pilotage_lot_cree','pilotage_lot_modifie',
     'pilotage_cout_saisi','pilotage_cout_annule','pilotage_regle_ajoutee',
     'pilotage_regle_retiree','pilotage_budget_saisi');
  if v_hors > 0 then
    raise exception 'la nouvelle liste d''événements rejette % événement(s) déjà écrits', v_hors;
  end if;
end;
$controle$;

alter table public.audit_events drop constraint if exists audit_events_event_type_check;
alter table public.audit_events add constraint audit_events_event_type_check
  check (event_type = any (array[
    'creation','changement_stade','changement_segment','changement_affectation',
    'changement_permission','resolution_doublon','resultat_commercial','invitation_creee',
    'invitation_renvoyee','invitation_revoquee','invitation_acceptee','changement_role',
    'activation_membre','desactivation_membre','calendrier_connecte','calendrier_deconnecte',
    'estimation_planifiee','estimation_replanifiee','estimation_annulee','estimation_resultat',
    'estimation_realisee','decision_eligibilite','regle_economique_maj','mandat_brouillon',
    'mandat_propose','mandat_signe','mandat_refuse','mandat_expire','mandat_annule',
    'document_ajoute','document_remplace','document_supprime','bien_cree','bien_identite',
    'bien_positionnement','bien_statut','bien_responsable','bien_media_ajoute',
    'bien_media_supprime','bien_media_principal','bien_document_ajoute','bien_document_supprime',
    'bien_production_maj','bien_pret','bien_public_config','bien_public_media_ajoute',
    'bien_public_media_supprime','bien_public_hero','bien_public_valide','bien_public_statut',
    'bien_publie','bien_depublie','acquereur_interet_statut','acquereur_profil_cree',
    'acquereur_interet_rattache','acquereur_stade','acquereur_qualification',
    'acquereur_affectation','acquereur_criteres','acquereur_horizon','acquereur_reveil',
    'acquereur_offre','acquereur_resultat','acquereur_traitement','acquereur_transmission',
    'acquereur_transmission_retour','acquereur_transmission_annulee','partenaire_statut',
    'tag_recherche_cree','communication_planifiee','communication_preparee',
    'communication_envoyee','communication_livree','communication_echec','communication_bloquee',
    'communication_annulee','communication_rejouee','communication_statut','modele_cree',
    'modele_maj','modele_statut','automatisation_creee','automatisation_maj',
    'automatisation_statut','opposition_ajoutee','opposition_levee','formulaire_acquereur',
    'bien_espace_travail','acquereur_archive','acquereur_desarchive','acquereur_budget',
    'pilotage_conditions_saisies','pilotage_lot_cree','pilotage_lot_modifie',
    'pilotage_cout_saisi','pilotage_cout_annule','pilotage_regle_ajoutee',
    'pilotage_regle_retiree','pilotage_budget_saisi'
  ]::text[]));
