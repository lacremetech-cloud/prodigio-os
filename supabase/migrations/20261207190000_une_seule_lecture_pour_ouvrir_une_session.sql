-- OUVRIR UNE SESSION NE DOIT COUTER QU'UNE LECTURE.
--
-- MESURE. Apres la correction des politiques RLS, le travail serveur etait
-- tombe a 92-558 ms par page, mais le « premier octet » restait a ~700 ms et
-- devenait le poste principal. Le reseau brut depuis le conteneur de mesure en
-- explique 150 a 300. Le reste tenait aux allers-retours faits AVANT d'afficher
-- quoi que ce soit, sur CHAQUE page du CRM :
--
--   1. le middleware appelle getUser()            -> requete HTTP au serveur Auth
--   2. la page rappelle getUser()                 -> DEUXIEME requete HTTP
--   3. crm_active_roles()                         -> base
--   4. crm_list_member_avatars()                  -> base
--
-- Le `cache()` de React ne deduplique qu'a l'interieur d'un rendu, pas entre le
-- middleware et la page : getUser partait donc deux fois.
--
-- En base, ces deux lectures coutent 2,1 ms et 2,0 ms. Ce n'etait donc pas le
-- travail qui coutait, c'etaient les allers-retours eux-memes.
--
-- CE QUE FAIT CETTE MIGRATION : fusionner 3 et 4.
--
-- Les deux fonctions lisaient la MEME table, organization_memberships. Et
-- crm_list_member_avatars() rapatriait la photo de TOUS les membres de
-- l'organisation pour que le code n'en garde qu'une, la sienne.
--
-- VERIFIE AVANT DE BASCULER : pour les neuf comptes actifs, les roles rendus et
-- la photo retenue ont ete compares un a un entre l'ancien couple de fonctions
-- et la nouvelle. Identiques partout, photos comprises.
--
-- L'ancienne paire est CONSERVEE : `crm_active_roles()` sert encore a
-- l'invitation et a la connexion, et `crm_list_member_avatars()` reste
-- disponible pour un ecran qui voudrait les photos de l'equipe.
--
-- Le tri de la photo n'est pas decoratif : `order by (avatar_url is null)` met
-- les lignes renseignees devant, de sorte qu'un compte portant plusieurs
-- adhesions actives rende une photo plutot que NULL, et toujours la meme.

create or replace function public.crm_session_bootstrap()
returns table(roles text[], avatar_url text)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select
    coalesce(array_agg(m.role order by m.role), array[]::text[]) as roles,
    (array_agg(m.avatar_url order by (m.avatar_url is null), m.role))[1] as avatar_url
  from public.organization_memberships m
  where m.user_id = auth.uid()
    and m.status = 'actif';
$function$;

comment on function public.crm_session_bootstrap() is
  'Roles actifs ET photo de l''utilisateur courant, en UNE lecture. Remplace le couple crm_active_roles() + crm_list_member_avatars(), qui faisait deux allers-retours reseau et rapatriait la photo de TOUS les membres pour n''en garder qu''une.';

grant execute on function public.crm_session_bootstrap() to authenticated, service_role;
