-- POURQUOI ON PERD, EN UN MOT QUI SE COMPTE.
--
-- Le motif d'un dossier écarté est écrit en texte libre depuis le premier jour,
-- dans `buyer_profiles.qualification_reason`. Quatre libellés sont proposés à
-- la saisie, mais le champ reste ouvert, et c'est ce qu'on lit aujourd'hui sur
-- les 496 dossiers écartés :
--
--     « Trop cher »                            1
--     « Trop cher, voulait seulement le prix » 1
--     « Trouve le bien trop cher »             1
--     « Pas le budget »                        1
--     « Pas de budget »                        1
--     « Budget incompatible »                  2
--
-- Sept dossiers, une seule raison, six formulations. Multiplié par les
-- quelques centaines d'écartements à venir, la question « est-ce qu'on perd
-- sur le prix ou sur le produit ? » n'a aucune réponse chiffrable — alors que
-- c'est la première question qu'un promoteur pose, et celle qui décide du prix
-- de lancement du bien suivant.
--
-- CE QUE CETTE COLONNE N'EST PAS. Elle ne remplace pas le motif en texte : le
-- texte dit « a choisi un chalet au pied des pistes en Andorre », et aucune
-- liste fermée ne dira jamais cela. Les deux cohabitent, le texte garde le
-- détail, le frein rend la famille comptable. Rien n'est effacé, rien n'est
-- réécrit : `qualification_reason` n'est pas touché par cette migration.
--
-- POURQUOI DANS LA FICHE DE RECHERCHE ET PAS À CÔTÉ DE LA QUALIFICATION.
-- Parce qu'un frein n'attend pas un écartement. « Il lui faut trois chambres,
-- le bien en a deux » est un frein sur un dossier parfaitement vivant, qu'on
-- rappellera au prochain bien. Rattaché à la qualification, il n'aurait existé
-- que sur les dossiers morts ; rattaché à la fiche, il se pose le jour où la
-- personne le dit. Il hérite du même coup de la provenance par champ
-- (`buyer_criteria_sources`) : qui l'a entendu, quand, et s'il est validé.
--
-- POURQUOI UNE LISTE FERMÉE, ALORS QUE LE BRIEF SE MÉFIE DES LISTES FERMÉES.
-- Un champ qu'on veut compter doit être fermé, sinon il redevient du texte
-- libre avec des bordures. « Autre » reste ouvert pour ne pas forcer un choix
-- faux, et le texte libre reste à côté pour dire quoi.

-- ----------------------------------------------------- La liste, UNE SEULE FOIS
--
-- Dix valeurs, « autre » comprise, rangées par fréquence attendue : l'ordre de
-- ce tableau est l'ordre du menu déroulant pendant l'appel, pour que ce qu'on
-- entend le plus souvent se choisisse sans faire défiler.
--
-- La contrainte de table ci-dessous appelle cette fonction au lieu de recopier
-- la liste. C'est permis parce qu'elle est `immutable`, et c'est voulu : deux
-- copies d'une liste de valeurs finissent toujours par diverger, ce CRM l'a
-- déjà payé deux fois. La contrepartie est connue et assumée — retirer une
-- valeur de la liste ne revalide pas les lignes déjà écrites, donc on n'en
-- retire pas : on en ajoute.
--
-- CE QUE CHAQUE VALEUR VEUT DIRE, puisque la contrainte ne le dit plus :
--
--   budget          le prix du bien dépasse ce que la personne peut mettre
--   pas_de_projet   curiosité, demande de prix, aucun achat envisagé
--   ailleurs        cherche dans un autre secteur
--   bien_inadapte   taille, typologie, état, étage : le bien ne va pas
--   deja_achete     a acheté autre chose entre-temps
--   calendrier      projet repoussé, ce n'est pas le moment
--   financement     prêt refusé ou non bouclé
--   vente_prealable doit vendre son bien actuel d'abord
--   injoignable     numéro faux, jamais joignable, faux contact
--   autre           tout le reste, et le texte libre dit quoi
create or replace function public.crm_freins()
returns text[] language sql immutable
set search_path to 'public', 'pg_temp'
as $fn$
  select array['budget','pas_de_projet','ailleurs','bien_inadapte','deja_achete',
               'calendrier','financement','vente_prealable','injoignable','autre']::text[];
$fn$;

revoke all on function public.crm_freins() from public;
revoke all on function public.crm_freins() from anon;
grant execute on function public.crm_freins() to authenticated;
grant execute on function public.crm_freins() to service_role;

alter table public.buyer_search_criteria
  add column if not exists frein text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.buyer_search_criteria'::regclass
       and conname = 'buyer_search_criteria_frein_connu') then
    alter table public.buyer_search_criteria
      add constraint buyer_search_criteria_frein_connu
      check (frein is null or frein = any (public.crm_freins()));
  end if;
end $$;

comment on column public.buyer_search_criteria.frein is
  'Ce qui bloque, en une valeur comptable. Dix valeurs fermées, « autre » comprise ; nul tant que personne ne l''a dit. Ne remplace pas buyer_profiles.qualification_reason, qui garde le détail en clair. Se pose aussi sur un dossier vivant : « il lui faut trois chambres » est un frein, pas un échec.';
