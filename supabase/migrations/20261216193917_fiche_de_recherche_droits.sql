-- DEUX VERROUS QUE LA MIGRATION PRÉCÉDENTE A LAISSÉS OUVERTS.
--
-- 1. LE DÉCLENCHEUR N'EST PAS UNE PORTE. `buyer_search_criteria_tags_valides`
--    est `SECURITY DEFINER` : Supabase lui a accordé `EXECUTE` par défaut pour
--    `authenticated`, comme à toute fonction du schéma `public`. L'appeler
--    directement échoue (« trigger functions can only be called as triggers »),
--    mais la doctrine du dépôt est de ne rien laisser exécutable qui n'ait pas
--    de raison de l'être — on ne compte pas sur un message d'erreur pour tenir
--    lieu de droit.
revoke all on function public.buyer_search_criteria_tags_valides() from public;
revoke all on function public.buyer_search_criteria_tags_valides() from anon;
revoke all on function public.buyer_search_criteria_tags_valides() from authenticated;

-- 2. UNE VALEUR DÉDUITE NE PEUT PAS SE DÉCLARER VALIDÉE.
--
--    `crm_buyer_criteres_enregistrer` marque « validé » tout ce qu'un humain
--    saisit, et laisse en attente ce que l'IA propose. Mais rien n'empêchait
--    un appelant de passer `origine = 'bien_clique'` et d'obtenir au passage
--    une validation — c'est-à-dire de faire passer une zone déduite d'un clic
--    publicitaire pour une zone que la personne a demandée. Or c'est
--    exactement l'erreur que toute cette étape sert à éviter : 811 personnes
--    ont « font-romeu » dans leur fiche sans avoir jamais dit chercher à
--    Font-Romeu.
--
--    La règle est donc posée dans la table, pas dans une fonction : ce qui est
--    DÉDUIT (du bien cliqué) ou PROPOSÉ (par l'IA) ne porte jamais de
--    validation. Seul ce que la personne a dit — au formulaire ou au
--    téléphone — compte comme établi.
do $controle$
declare v_hors integer;
begin
  select count(*) into v_hors from public.buyer_criteria_sources
   where origine in ('bien_clique','ia') and valide_le is not null;
  if v_hors > 0 then
    raise exception 'incohérent : % ligne(s) de provenance déduites se disent validées', v_hors;
  end if;
end;
$controle$;

alter table public.buyer_criteria_sources
  drop constraint if exists buyer_criteria_sources_deduit_non_valide;
alter table public.buyer_criteria_sources
  add constraint buyer_criteria_sources_deduit_non_valide
  check (origine not in ('bien_clique','ia') or (valide_le is null and valide_par is null));
