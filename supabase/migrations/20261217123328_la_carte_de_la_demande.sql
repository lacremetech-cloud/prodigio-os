-- CE QU'ON NOUS DEMANDE, COMPTÉ.
--
-- Le CRM sait tout dossier par dossier et rien d'ensemble. « Est-ce qu'on perd
-- sur le prix ou sur le produit ? », « combien de nos acquéreurs veulent trois
-- chambres ? », « quel budget tourne vraiment autour de ce bien ? » : aucune de
-- ces questions n'a de réponse aujourd'hui autrement qu'en ouvrant quatre cents
-- fiches. Ce sont pourtant les trois questions qu'un promoteur pose avant de
-- fixer le prix du bien suivant.
--
-- UNE TABLE LONGUE, PAS UN GROS OBJET. La fonction rend des lignes
-- (rubrique, clé, nombre, sur combien) plutôt qu'un JSON structuré. Trois
-- raisons : une rubrique s'ajoute sans changer le type de retour, une ligne se
-- vérifie en SQL sans dérouler un objet, et le FRANÇAIS RESTE CÔTÉ ÉCRAN —
-- `vocabulaire.ts` est la copie unique des libellés depuis la reprise d'octobre,
-- et une fonction qui renverrait « Budget trop juste » en créerait une seconde.
--
-- `sur` EST AUSSI IMPORTANT QUE `n`. « 62 dossiers demandent trois chambres »
-- ne veut rien dire sans « sur 400, dont 118 ont répondu ». Un rapport qui tait
-- son taux de remplissage se lit comme un sondage et se cite comme une vérité :
-- la fiche de recherche enrichie date d'hier, la plupart de ses champs sont
-- encore vides, et l'écran doit le dire plutôt que d'afficher une colonne à
-- zéro qui ressemble à une absence de demande.
--
-- SÉCURITÉ : `security invoker`, VOLONTAIREMENT. La lecture passe par la RLS
-- déjà en place (`crm_visible_buyer_profile_ids`, `crm_visible_property_ids`),
-- donc chacun ne compte que les dossiers qu'il a le droit de voir, sans un
-- seul test de droits écrit ici — donc sans aucun à oublier. Un `definer`
-- aurait exigé de réimplémenter le périmètre, et c'est la faute par laquelle
-- les rapports fuient.
--
-- CE QUE CE RAPPORT NE MONTRE PAS : aucun nom, aucun téléphone, aucune adresse.
-- Rien que des comptes. Le masquage des coordonnées posé le 17/12 reste donc
-- hors sujet ici — il protège des valeurs, pas des totaux.
create or replace function public.crm_carte_demande(
  p_property_id uuid default null,
  p_depuis date default null,
  p_jusqua date default null)
returns table (rubrique text, cle text, n integer, sur integer)
language sql stable security invoker
set search_path to 'public', 'pg_temp'
as $fn$
with dossiers as (
  select p.id, p.budget_choice_corrige, p.qualification, p.pipeline_stage
    from public.buyer_profiles p
   where (p_depuis is null or (p.created_at at time zone 'Europe/Paris')::date >= p_depuis)
     and (p_jusqua is null or (p.created_at at time zone 'Europe/Paris')::date <= p_jusqua)
     and (p_property_id is null
          or exists (select 1 from public.buyer_interests i
                      where i.buyer_profile_id = p.id and i.property_id = p_property_id))
),
total as (select count(*)::integer as n from dossiers),
fiches as (
  select c.* from public.buyer_search_criteria c
   join dossiers d on d.id = c.buyer_profile_id
),
-- Le budget DÉCLARÉ : la correction humaine l'emporte sur la réponse au
-- formulaire, comme partout ailleurs dans le CRM. À défaut, la tranche la plus
-- haute déclarée parmi les manifestations de la personne.
budget_declare as (
  select d.id,
         coalesce(d.budget_choice_corrige,
                  (select max(i.budget_choice) from public.buyer_interests i
                    where i.buyer_profile_id = d.id)) as tranche
    from dossiers d
)
select * from (

  -- Le cadre, pour que l'écran sache sur quoi il compte sans refaire la requête.
  select 'perimetre'::text, 'dossiers'::text, (select n from total), (select n from total)

  union all
  select 'budget_declare', b.tranche, count(*)::integer, (select n from total)
    from budget_declare b where b.tranche is not null group by b.tranche

  -- Le budget AFFINÉ pendant un appel, ramené à des paliers de 250 000 € pour
  -- que la colonne se lise. La clé est la borne basse du palier, en euros.
  union all
  select 'budget_affine',
         (((f.budget_max_cents / 100) / 250000) * 250000)::text,
         count(*)::integer, (select n from total)
    from fiches f where f.budget_max_cents is not null group by 2

  union all
  select 'secteur', z, count(*)::integer, (select n from total)
    from fiches f, unnest(f.locations) as z group by z

  union all
  select 'secteur_exclu', z, count(*)::integer, (select n from total)
    from fiches f, unnest(f.zones_exclues) as z group by z

  union all
  select 'type', t, count(*)::integer, (select n from total)
    from fiches f, unnest(f.property_types) as t group by t

  union all
  select 'horizon', f.horizon_tranche, count(*)::integer, (select n from total)
    from fiches f where f.horizon_tranche is not null group by f.horizon_tranche

  union all
  select 'projet', f.project_nature, count(*)::integer, (select n from total)
    from fiches f where f.project_nature is not null group by f.project_nature

  union all
  select 'financement', f.financing, count(*)::integer, (select n from total)
    from fiches f where f.financing is not null group by f.financing

  union all
  select 'vente_prealable', 'oui', count(*)::integer, (select n from total)
    from fiches f where f.vente_prealable

  union all
  select 'chambres', f.chambres_min::text, count(*)::integer, (select n from total)
    from fiches f where f.chambres_min is not null group by f.chambres_min

  -- Les surfaces par paliers de 50 m², même raison que les paliers de budget.
  union all
  select 'surface', ((f.surface_min_m2 / 50) * 50)::text, count(*)::integer, (select n from total)
    from fiches f where f.surface_min_m2 is not null group by 2

  union all
  select 'indispensable', t, count(*)::integer, (select n from total)
    from fiches f, unnest(f.tags_indispensables) as t group by t

  union all
  select 'eliminatoire', t, count(*)::integer, (select n from total)
    from fiches f, unnest(f.tags_eliminatoires) as t group by t

  union all
  select 'frein', f.frein, count(*)::integer, (select n from total)
    from fiches f where f.frein is not null group by f.frein

  -- Où en sont ces dossiers : un frein se lit autrement selon qu'il vient de
  -- dossiers morts ou de dossiers encore ouverts.
  union all
  select 'etape', d.pipeline_stage, count(*)::integer, (select n from total)
    from dossiers d group by d.pipeline_stage

  union all
  select 'qualification', d.qualification, count(*)::integer, (select n from total)
    from dossiers d group by d.qualification

) lignes
order by 1, 3 desc, 2;

$fn$;

comment on function public.crm_carte_demande(uuid, date, date) is
  'La demande, comptée par rubrique, dans le périmètre que la RLS accorde à l''appelant. Rend (rubrique, clé, n, sur) : `sur` est le nombre de dossiers du périmètre, à afficher avec `n` pour que le taux de remplissage soit visible. Aucun libellé français : ils vivent dans vocabulaire.ts.';

revoke all on function public.crm_carte_demande(uuid, date, date) from public;
revoke all on function public.crm_carte_demande(uuid, date, date) from anon;
grant execute on function public.crm_carte_demande(uuid, date, date) to authenticated;
grant execute on function public.crm_carte_demande(uuid, date, date) to service_role;
