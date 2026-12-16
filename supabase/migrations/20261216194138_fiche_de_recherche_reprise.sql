-- DIRE LA VÉRITÉ SUR LES 1 715 FICHES DÉJÀ EN BASE.
--
-- Rien n'est supprimé, rien n'est écrasé. La reprise ne fait que deux choses,
-- et les deux consistent à rendre explicite ce qui était implicite :
--
--  1. ELLE MARQUE LES ZONES ET LES TYPES COMME DÉDUITS DU BIEN CLIQUÉ. Ils le
--     sont : 811 fiches portent « font-romeu », 458 « cassis », 378 « les deux
--     alpes », c'est-à-dire la commune de la page sur laquelle la personne a
--     cliqué. Sans cette marque, la première correspondance proposerait
--     Font-Romeu à 811 personnes qui n'ont jamais dit chercher Font-Romeu, et
--     l'équipe perdrait confiance en l'outil au premier essai. La marque ne
--     porte AUCUNE validation : personne n'a confirmé ces zones.
--
--  2. ELLE DATE LES HORIZONS DÉCLARÉS AU FORMULAIRE. « Sous six mois » répondu
--     en août n'a de sens que rapporté à août. La tranche est déduite de la
--     réponse, la date de pose est celle du formulaire, et l'échéance de
--     réveil en découle — elle tombe donc parfois dans le passé, et c'est
--     exactement l'information utile : ces gens-là sont à rappeler.
--     « En réflexion » ne donne aucune tranche : on ne devine pas un horizon,
--     on le demande au prochain appel.
--
-- ESSAI À BLANC PAR DÉFAUT. `p_appliquer = false` ne touche à rien et rend ce
-- qu'elle ferait, exemples à l'appui. Rejouable : les écritures sont toutes
-- conditionnées à l'absence de la valeur, donc un second passage ne refait
-- rien et n'annule rien de ce qu'un humain aurait corrigé entre-temps.
--
-- RÉSERVÉE À `service_role`. Une reprise n'est pas un geste du CRM : aucun
-- écran ne l'appelle, elle se lance depuis l'outillage d'administration.
--
-- PASSAGE DU 16/12/2026 : essai à blanc 1 715 zones / 1 296 types / 2 horizons,
-- puis application aux mêmes volumes, puis second essai à blanc rendant 0, 0, 0.
create or replace function public.crm_reprise_fiche_de_recherche(
  p_appliquer boolean default false)
returns jsonb language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_zones integer;
  v_types integer;
  v_horizons integer;
  v_exemples jsonb;
  v_zones_ecrites integer := 0;
  v_types_ecrits integer := 0;
  v_horizons_ecrits integer := 0;
begin
  select count(*) into v_zones
    from public.buyer_search_criteria c
   where c.source = 'funnel'
     and coalesce(array_length(c.locations, 1), 0) > 0
     and not exists (select 1 from public.buyer_criteria_sources s
                      where s.buyer_profile_id = c.buyer_profile_id and s.champ = 'zones');

  select count(*) into v_types
    from public.buyer_search_criteria c
   where c.source = 'funnel'
     and coalesce(array_length(c.property_types, 1), 0) > 0
     and not exists (select 1 from public.buyer_criteria_sources s
                      where s.buyer_profile_id = c.buyer_profile_id and s.champ = 'types');

  select count(*) into v_horizons
    from public.buyer_search_criteria c
   where c.horizon_tranche is null
     and c.purchase_horizon in ('immediat','trois_mois','six_mois');

  select coalesce(jsonb_agg(e), '[]'::jsonb) into v_exemples from (
    select jsonb_build_object(
             'dossier', c.buyer_profile_id,
             'zones_deduites', c.locations,
             'horizon_declare', c.purchase_horizon,
             'tranche_deduite', case c.purchase_horizon
                                  when 'immediat' then 'moins_3_mois'
                                  when 'trois_mois' then 'moins_3_mois'
                                  when 'six_mois' then '3_6_mois'
                                  else null end,
             'pose_le', (c.created_at at time zone 'Europe/Paris')::date,
             'reveil_le', public.crm_reveil_echeance(
                case c.purchase_horizon
                  when 'immediat' then 'moins_3_mois'
                  when 'trois_mois' then 'moins_3_mois'
                  when 'six_mois' then '3_6_mois'
                  else null end,
                (c.created_at at time zone 'Europe/Paris')::date,
                c.horizon_date)) as e
      from public.buyer_search_criteria c
     where c.source = 'funnel'
     order by c.purchase_horizon nulls last, c.created_at desc
     limit 5) x;

  if not p_appliquer then
    return jsonb_build_object(
      'essai_a_blanc', true,
      'zones_a_tracer', v_zones,
      'types_a_tracer', v_types,
      'horizons_a_dater', v_horizons,
      'exemples', v_exemples);
  end if;

  insert into public.buyer_criteria_sources
    (buyer_profile_id, champ, origine, apercu, renseigne_le, renseigne_par)
  select c.buyer_profile_id, 'zones', 'bien_clique',
         left(array_to_string(c.locations, ', '), 400), c.created_at, null
    from public.buyer_search_criteria c
   where c.source = 'funnel'
     and coalesce(array_length(c.locations, 1), 0) > 0
  on conflict (buyer_profile_id, champ) do nothing;
  get diagnostics v_zones_ecrites = row_count;

  insert into public.buyer_criteria_sources
    (buyer_profile_id, champ, origine, apercu, renseigne_le, renseigne_par)
  select c.buyer_profile_id, 'types', 'bien_clique',
         left(array_to_string(c.property_types, ', '), 400), c.created_at, null
    from public.buyer_search_criteria c
   where c.source = 'funnel'
     and coalesce(array_length(c.property_types, 1), 0) > 0
  on conflict (buyer_profile_id, champ) do nothing;
  get diagnostics v_types_ecrits = row_count;

  update public.buyer_search_criteria c set
    horizon_tranche = case c.purchase_horizon
                        when 'immediat' then 'moins_3_mois'
                        when 'trois_mois' then 'moins_3_mois'
                        when 'six_mois' then '3_6_mois'
                      end,
    horizon_pose_le = (c.created_at at time zone 'Europe/Paris')::date,
    reveil_le = public.crm_reveil_echeance(
                  case c.purchase_horizon
                    when 'immediat' then 'moins_3_mois'
                    when 'trois_mois' then 'moins_3_mois'
                    when 'six_mois' then '3_6_mois'
                  end,
                  (c.created_at at time zone 'Europe/Paris')::date,
                  c.horizon_date)
   where c.horizon_tranche is null
     and c.purchase_horizon in ('immediat','trois_mois','six_mois');
  get diagnostics v_horizons_ecrits = row_count;

  -- Une trace par dossier dont l'horizon vient d'être daté : c'est une valeur
  -- qui fera remonter le dossier dans une liste de rappels, elle doit pouvoir
  -- s'expliquer. Les provenances « bien cliqué », elles, ne changent aucune
  -- valeur métier : la table de provenance EST leur trace.
  insert into public.audit_events (actor_user_id, entity_type, entity_id, event_type, new_value)
  select null, 'buyer_profile', c.buyer_profile_id, 'acquereur_horizon',
         jsonb_build_object('reprise', 'fiche_de_recherche',
                            'tranche', c.horizon_tranche,
                            'pose_le', c.horizon_pose_le,
                            'reveil_le', c.reveil_le,
                            'deduit_de', c.purchase_horizon)
    from public.buyer_search_criteria c
   where c.horizon_pose_le is not null
     and c.purchase_horizon in ('immediat','trois_mois','six_mois')
     and not exists (
       select 1 from public.audit_events a
        where a.entity_id = c.buyer_profile_id
          and a.event_type = 'acquereur_horizon'
          and a.new_value ->> 'reprise' = 'fiche_de_recherche');

  return jsonb_build_object(
    'essai_a_blanc', false,
    'zones_tracees', v_zones_ecrites,
    'types_traces', v_types_ecrits,
    'horizons_dates', v_horizons_ecrits,
    'exemples', v_exemples);
end;
$fn$;

revoke all on function public.crm_reprise_fiche_de_recherche(boolean) from public;
revoke all on function public.crm_reprise_fiche_de_recherche(boolean) from anon;
revoke all on function public.crm_reprise_fiche_de_recherche(boolean) from authenticated;
grant execute on function public.crm_reprise_fiche_de_recherche(boolean) to service_role;
