-- Le defaut repare ici n'a pas ete introduit par l'etape 4 : il a ete TROUVE
-- en la finissant, en relisant les droits reels de chaque fonction du module.
--
-- Ce que dit la regle du CRM Acquereurs : `anon` n'execute AUCUNE fonction du
-- module. Huit fonctions l'enfreignaient, toutes pour la meme raison mecanique :
-- `create or replace function` conserve les ACL quand la signature ne change
-- pas, mais une signature differente cree une FONCTION NEUVE, qui repart des
-- privileges par defaut de Supabase, c'est-a-dire EXECUTE pour `public`, donc
-- pour `anon` ET `authenticated`.
--
--   * `crm_buyer_create_task` : la surcharge a six parametres (celle qui prend
--     le bien) est nee comme ca. La surcharge d'origine, a cinq, etait bien
--     fermee : c'est la preuve que la revocation avait ete ecrite une fois,
--     puis oubliee au moment d'ajouter un parametre.
--   * `crm_buyer_update_task` : meme histoire.
--     Les deux sont des ECRITURES. La porte interne tenait (`auth.uid()` est
--     nul pour un anonyme, la fonction refuse), mais une porte de secours
--     n'est pas une porte : rien ne doit etre frappable depuis la rue.
--   * `crm_criteres_champs`, `crm_horizon_tranches`, `crm_reveil_echeance` :
--     vocabulaires constants, aucune donnee. L'ecart avait ete assume par
--     ecrit. On le ferme quand meme, parce qu'un inventaire qui tolere trois
--     exceptions n'apprend plus rien a celui qui le relit.
--   * `crm_buyer_interest_rank`, `buyer_choice_bounds`,
--     `crm_buyer_sync_profile_stage` : de vrais helpers internes, appeles
--     UNIQUEMENT depuis d'autres fonctions `security definer` (verifie :
--     aucune vue, aucune contrainte, aucune politique, aucun defaut de colonne
--     et aucun index ne les nomme). Ils perdent `anon` et `authenticated`,
--     comme `crm_buyer_can_operate` : a l'interieur d'une fonction
--     `security definer`, les privileges verifies sont ceux du PROPRIETAIRE.
--
-- Ne sont PAS touchees : les trois fonctions de declencheur du module
-- (`buyer_rouvrir_si_archive`, `buyer_transmissions_partenaire_valide`,
-- `buyer_search_criteria_tags_valides`). Un appel direct y est refuse par
-- PostgreSQL lui-meme (« trigger functions can only be called as triggers »,
-- verifie en base), le privilege EXECUTE y est donc sans portee.
-- Ne sont PAS touchees non plus les quatre portes publiques du funnel
-- (`submit_buyer_interest`, `buyer_form_context`, `buyer_form_budget`,
-- `buyer_form_brochure`) : le visiteur anonyme les appelle pour de bon.
--
-- Aucune signature, aucun corps, aucune donnee ne change ici : on ne retire
-- que des droits. Les fonctions gardent `authenticated` quand le CRM en a
-- besoin, et `service_role` partout.
--
-- SUITE : cette migration ne revoque que `anon`, ce qui s'est revele
-- insuffisant pour quatre des huit fonctions. Voir `20261217140103`.

revoke all on function public.crm_buyer_create_task(uuid, text, text, timestamp with time zone, uuid, uuid) from anon;
revoke all on function public.crm_buyer_update_task(uuid, text, timestamp with time zone, uuid, boolean) from anon;

revoke all on function public.crm_criteres_champs() from anon;
revoke all on function public.crm_horizon_tranches() from anon;
revoke all on function public.crm_reveil_echeance(text, date, date) from anon;

revoke all on function public.crm_buyer_interest_rank(text) from public, anon, authenticated;
revoke all on function public.buyer_choice_bounds(text) from public, anon, authenticated;
revoke all on function public.crm_buyer_sync_profile_stage(uuid) from public, anon, authenticated;

grant execute on function public.crm_buyer_interest_rank(text) to service_role;
grant execute on function public.buyer_choice_bounds(text) to service_role;
grant execute on function public.crm_buyer_sync_profile_stage(uuid) to service_role;
