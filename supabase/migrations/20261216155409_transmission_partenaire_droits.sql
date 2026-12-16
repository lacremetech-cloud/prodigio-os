-- Le declencheur de validation n'est execute par personne d'autre que Postgres.
--
-- Supabase accorde par defaut l'execution des fonctions de `public` a `anon` et
-- a `authenticated`. Pour une fonction de declencheur, l'appeler directement ne
-- rend qu'une erreur -- mais elle est `SECURITY DEFINER`, et une fonction
-- `SECURITY DEFINER` executable par `anon` est exactement ce qu'on a retire
-- ailleurs le 16/12 au matin. On ne laisse pas la porte entrouverte au motif
-- qu'elle ne mene nulle part aujourd'hui.
--
-- `crm_transmission_stades()` et `crm_transmission_rang()` gardent, elles, les
-- droits par defaut : ce sont deux constantes pures, sans donnee ni effet, et
-- c'est exactement l'etat de `crm_etapes_acquereur()` et de `crm_etape_v2()`
-- depuis le 10/11. Les aligner autrement ferait diverger deux fonctions jumelles
-- sans rien proteger.

revoke all on function public.buyer_transmissions_partenaire_valide() from anon;
revoke all on function public.buyer_transmissions_partenaire_valide() from public;
