-- Suite immediate de `l_anonyme_n_execute_rien_du_crm_acquereurs`, et
-- illustration exacte du piege que le fichier `execute-surface.ts` decrit
-- depuis le premier jour : « une revocation limitee a anon ne suffit pas ».
--
-- La migration precedente a ecrit `revoke all ... from anon`. Relecture des
-- droits juste apres : quatre fonctions sur huit restaient ouvertes a
-- l'anonyme. La raison tient dans une ligne d'ACL, `=X/postgres` : le droit
-- n'etait pas accorde A `anon`, il etait accorde A `PUBLIC`, c'est-a-dire a
-- tout le monde, `anon` compris. Revoquer `anon` ne retire pas ce qui a ete
-- donne a `PUBLIC` ; il faut revoquer `PUBLIC`.
--
-- Les quatre concernees :
--   * `crm_buyer_create_task(uuid, text, text, timestamptz, uuid, uuid)`,
--     une ECRITURE, la surcharge nee d'un ajout de parametre ;
--   * `crm_criteres_champs()`, `crm_horizon_tranches()`,
--     `crm_reveil_echeance(text, date, date)`, vocabulaires constants.
--
-- `authenticated` possede un grant qui lui est propre
-- (`authenticated=X/postgres`) : retirer `PUBLIC` ne lui retire donc rien. Le
-- grant est tout de meme reecrit ci-dessous, pour que la lecture de cette
-- migration seule suffise a savoir qui garde le droit.
--
-- Les quatre autres fonctions de la migration precedente sont bien fermees :
-- `crm_buyer_update_task` n'avait pas de grant a PUBLIC, et les trois helpers
-- internes ont ete revoques `from public, anon, authenticated` des le depart.

revoke all on function public.crm_buyer_create_task(uuid, text, text, timestamp with time zone, uuid, uuid) from public, anon;
grant execute on function public.crm_buyer_create_task(uuid, text, text, timestamp with time zone, uuid, uuid) to authenticated, service_role;

revoke all on function public.crm_criteres_champs() from public, anon;
grant execute on function public.crm_criteres_champs() to authenticated, service_role;

revoke all on function public.crm_horizon_tranches() from public, anon;
grant execute on function public.crm_horizon_tranches() to authenticated, service_role;

revoke all on function public.crm_reveil_echeance(text, date, date) from public, anon;
grant execute on function public.crm_reveil_echeance(text, date, date) to authenticated, service_role;
