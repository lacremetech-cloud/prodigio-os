-- LE CRM ÉTAIT LENT PARCE QU'IL REDEMANDAIT 748 FOIS LA MÊME CHOSE.
--
-- MESURE. Sur `/crm`, `/crm/taches`, `/crm/acquereurs`, le premier octet
-- arrivait en 0,6 s — ce qui faisait croire que la base allait bien — mais la
-- réponse HTML mettait encore 3,5 à 4,5 s à finir de s'écrire. Pendant ce
-- temps, le serveur attendait ses requêtes. Dans pg_stat_statements :
--
--     select * from contacts                 1 612 ms de moyenne
--     select * from buyer_profiles           1 662 ms
--     select * from buyer_interests          3 071 ms
--     select * from contacts where id = $1     504 ms  (UNE ligne, par sa clé !)
--
-- Sur des tables de 748 lignes et 336 ko. Une lecture d'une seule ligne par sa
-- clé primaire ne met pas un demi-millième de ça : le temps n'était donc pas
-- dans la requête, il était dans ce que Postgres faisait AUTOUR d'elle.
--
-- LA CAUSE. `buyer_profiles` affichait 3,1 millions de parcours d'index pour
-- 748 lignes. Les politiques RLS appellent une fonction PAR LIGNE —
-- `crm_buyer_profile_access(id)` — et cette fonction interroge
-- `organization_memberships` pour savoir quel rôle a l'utilisateur, puis
-- `property_assignments` pour savoir quels biens lui sont confiés. Le rôle de
-- l'utilisateur est évidemment le même pour les 748 lignes. On le redemandait
-- 748 fois, plus les sous-requêtes : environ 3 700 petites requêtes pour
-- afficher une liste. À 0,4 ms chacune, 1,5 s — exactement ce qu'on mesure.
--
-- POURQUOI `STABLE` NE SUFFIT PAS. Les fonctions sont bien déclarées STABLE,
-- mais STABLE ne promet qu'une chose : même résultat pour les mêmes arguments
-- dans un même ordre. Or l'argument change à chaque ligne. Postgres est donc
-- obligé de rappeler la fonction, et il a raison. Et comme elles sont
-- SECURITY DEFINER, il ne peut pas non plus les « aplatir » dans la requête
-- appelante : chaque appel est une exécution complète.
--
-- LA CORRECTION : DEMANDER L'ENSEMBLE, PAS LIGNE PAR LIGNE.
--
-- On ajoute ici deux fonctions qui rendent, d'un coup, l'ENSEMBLE des
-- identifiants visibles par l'utilisateur courant. Les politiques pourront
-- alors s'écrire `id in (select ...)` : Postgres exécute la sous-requête une
-- fois, en fait une table de hachage, et se contente ensuite de regarder dedans
-- pour chaque ligne. Un appel au lieu de 748.
--
-- CE N'EST PAS UN PARI SUR LA SÉCURITÉ, C'EST UNE IDENTITÉ.
--
-- `crm_buyer_profile_access(x)` vaut `exists (select 1 from buyer_profiles bp
-- where bp.id = x and <condition>)`. C'est donc vrai exactement quand x est
-- l'un des identifiants que la fonction ci-dessous énumère — y compris pour un
-- x absent de la table, ou NULL, où les deux formes refusent la ligne. Les deux
-- écritures sont équivalentes pour TOUTE valeur, sans qu'il faille s'appuyer
-- sur l'état actuel des données. La condition est recopiée terme pour terme.
--
-- Les anciennes fonctions booléennes sont CONSERVÉES : d'autres politiques les
-- emploient encore, et elles servent de référence pour vérifier que les deux
-- formes donnent bien le même résultat, utilisateur par utilisateur.
--
-- Le `(select ...)` autour des appels sans argument n'est pas un ornement :
-- c'est lui qui transforme l'appel en sous-plan évalué une seule fois, au lieu
-- d'une fonction rappelée à chaque ligne.

create or replace function public.crm_visible_buyer_profile_ids()
returns setof uuid
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select bp.id
  from public.buyer_profiles bp
  where (select public.crm_is_operator())
     or ((select public.crm_has_role('agent_immobilier'))
         and (
           exists (
             select 1 from public.buyer_assignments ba
             where ba.buyer_profile_id = bp.id and ba.user_id = auth.uid()
           )
           or exists (
             select 1
             from public.buyer_interests bi
             join public.properties p on p.id = bi.property_id
             where bi.buyer_profile_id = bp.id
               and p.opportunity_id in (select public.crm_assigned_opportunity_ids())
           )
         ))
     or ((select public.crm_has_role('commercial'))
         and exists (
           select 1 from public.buyer_interests bi
           where bi.buyer_profile_id = bp.id
             and bi.property_id in (select public.crm_assigned_property_ids())
         ));
$function$;

comment on function public.crm_visible_buyer_profile_ids() is
  'Ensemble des acquereurs visibles par l''utilisateur courant. Equivalent a crm_buyer_profile_access(x) pour tout x, mais evalue une seule fois par requete au lieu d''une fois par ligne.';

create or replace function public.crm_visible_property_ids()
returns setof uuid
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select p.id
  from public.properties p
  where (select public.crm_is_operator())
     or ((select public.crm_has_role('agent_immobilier'))
         and (
           p.opportunity_id in (select public.crm_assigned_opportunity_ids())
           or (p.holder_organization_id is not null
               and exists (
                 select 1 from public.organization_memberships m
                 where m.organization_id = p.holder_organization_id
                   and m.user_id = auth.uid()
               ))
         ))
     or ((select public.crm_has_role('commercial'))
         and p.id in (select public.crm_assigned_property_ids()));
$function$;

comment on function public.crm_visible_property_ids() is
  'Ensemble des biens visibles par l''utilisateur courant. Equivalent a crm_property_access(x) pour tout x, mais evalue une seule fois par requete.';

grant execute on function public.crm_visible_buyer_profile_ids() to authenticated, service_role;
grant execute on function public.crm_visible_property_ids() to authenticated, service_role;
