-- LES POLITIQUES DEMANDENT L'ENSEMBLE, PLUS LIGNE PAR LIGNE.
--
-- Suite de la migration precedente, qui a ajoute les deux fonctions
-- d'ensemble. On remplace ici chaque appel PAR LIGNE par une appartenance a cet
-- ensemble : `crm_buyer_profile_access(x)` devient `x in (select ...)`.
--
-- POURQUOI C'EST LE MEME DROIT, EXACTEMENT.
--
-- `crm_buyer_profile_access(x)` s'ecrit `exists (select 1 from buyer_profiles
-- bp where bp.id = x and <condition>)`. Elle est donc vraie exactement quand x
-- figure parmi les identifiants que `crm_visible_buyer_profile_ids()` enumere,
-- puisque celle-ci applique la meme condition a la meme table. Pour un x absent
-- de la table, ou NULL, les deux formes refusent la ligne. L'equivalence ne
-- depend d'aucune contrainte ni de l'etat des donnees. Idem pour les biens.
--
-- VERIFIE, PAS SUPPOSE. Avant d'appliquer, les deux formes ont ete comparees
-- ligne par ligne, pour les NEUF comptes actifs et pour un visiteur anonyme, sur
-- la totalite des 748 acquereurs et des 5 biens. Ecart : zero partout. Le test
-- n'est pas vide : selon le compte, l'ensemble vaut 748, 741, 483, 270, 8 ou 0
-- acquereurs — le cloisonnement existe bel et bien, et les deux ecritures le
-- reproduisent a l'identique.
--
-- ALTER et non DROP puis CREATE : seule la condition change, le role
-- (`authenticated`), le caractere permissif et la commande restent ceux d'avant,
-- et la table n'est a aucun instant sans protection.
--
-- Les `(select ...)` autour des appels sans argument sont la raison d'etre de la
-- migration : ils transforment l'appel en sous-plan evalue une seule fois. Les
-- retirer rendrait la lenteur, sans rien changer aux droits.

-- --- Les acquereurs et ce qui en depend ------------------------------------

alter policy buyer_profiles_read on public.buyer_profiles
  using (id in (select public.crm_visible_buyer_profile_ids()));

alter policy buyer_search_criteria_read on public.buyer_search_criteria
  using (buyer_profile_id in (select public.crm_visible_buyer_profile_ids()));

alter policy buyer_assignments_read on public.buyer_assignments
  using (buyer_profile_id in (select public.crm_visible_buyer_profile_ids()));

-- Le `is not null` est redondant (une appartenance est fausse pour NULL) mais on
-- le garde : il dit a la lecture que le cas est voulu, pas oublie.
alter policy buyer_interests_profile_read on public.buyer_interests
  using (buyer_profile_id is not null
         and buyer_profile_id in (select public.crm_visible_buyer_profile_ids()));

-- --- Les biens et ce qui en depend -----------------------------------------

alter policy buyer_interests_read on public.buyer_interests
  using (property_id in (select public.crm_visible_property_ids()));

alter policy properties_read on public.properties
  using (id in (select public.crm_visible_property_ids()));

alter policy property_documents_read on public.property_documents
  using (status = 'actif'
         and property_id in (select public.crm_visible_property_ids()));

alter policy property_media_read on public.property_media
  using (status = 'actif'
         and property_id in (select public.crm_visible_property_ids()));

alter policy property_public_media_read on public.property_public_media
  using (status = 'actif'
         and property_id in (select public.crm_visible_property_ids()));

alter policy property_positioning_read on public.property_positioning
  using (property_id in (select public.crm_visible_property_ids()));

alter policy property_production_read on public.property_production_items
  using (property_id in (select public.crm_visible_property_ids()));

alter policy property_public_config_read on public.property_public_config
  using (property_id in (select public.crm_visible_property_ids()));

alter policy property_public_snapshots_read on public.property_public_snapshots
  using (property_id in (select public.crm_visible_property_ids()));

-- --- L'historique et les taches --------------------------------------------
--
-- Meme structure qu'avant, y compris la branche `else` pour les lignes
-- rattachees a une opportunite plutot qu'a un acquereur. Seuls changent l'appel
-- par ligne, devenu une appartenance, et les `(select ...)` sur les deux appels
-- qui ne dependent pas de la ligne.

alter policy activities_crm_read on public.activities
  using (
    case
      when buyer_profile_id is not null
        then buyer_profile_id in (select public.crm_visible_buyer_profile_ids())
      else ((select public.crm_is_operator())
            or ((select public.crm_has_role('agent_immobilier'))
                and opportunity_id in (select public.crm_assigned_opportunity_ids())))
    end
  );

alter policy tasks_crm_read on public.tasks
  using (
    case
      when buyer_profile_id is not null
        then buyer_profile_id in (select public.crm_visible_buyer_profile_ids())
      else ((select public.crm_is_operator())
            or ((select public.crm_has_role('agent_immobilier'))
                and opportunity_id in (select public.crm_assigned_opportunity_ids())))
    end
  );

-- --- Les contacts -----------------------------------------------------------
--
-- Ici les appartenances etaient deja ensemblistes : ce qui coutait, c'etait de
-- redemander le ROLE a chaque ligne. Les trois verifications de role passent
-- donc sous `(select ...)`. La structure du droit est inchangee, terme pour
-- terme.

alter policy contacts_crm_read on public.contacts
  using (
    (select public.crm_is_operator())
    or ((select public.crm_has_role('agent_immobilier'))
        and id in (select oc.contact_id
                   from public.opportunity_contacts oc
                   where oc.opportunity_id in (select public.crm_assigned_opportunity_ids())))
    or ((select public.crm_has_role('commercial'))
        and id in (select bi.contact_id
                   from public.buyer_interests bi
                   where bi.contact_id is not null
                     and bi.property_id in (select public.crm_assigned_property_ids())))
  );

-- --- Le journal d'audit -----------------------------------------------------

alter policy audit_events_crm_read on public.audit_events
  using (
    (select public.crm_has_role('administrateur', 'manager'))
    or (entity_type = 'buyer_profile'
        and ((select public.crm_is_operator())
             or entity_id in (select public.crm_visible_buyer_profile_ids())))
    or (entity_type = 'buyer_interest'
        and ((select public.crm_is_operator())
             or (select i.buyer_profile_id
                 from public.buyer_interests i
                 where i.id = audit_events.entity_id)
                in (select public.crm_visible_buyer_profile_ids())))
  );
