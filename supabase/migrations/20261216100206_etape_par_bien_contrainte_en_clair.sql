-- La contrainte de buyer_interests reprend sa liste en clair.
--
-- POURQUOI CE CORRECTIF. La migration `etape_par_bien_schema`, appliquee une
-- heure plus tot, a pose la contrainte ainsi :
--
--     check (pipeline_stage = any (public.crm_etapes_acquereur()))
--
-- Pratique, et contraire a la regle que `une_seule_liste_d_etapes` a posee noir
-- sur blanc le 10/11 : « une contrainte doit rester lisible dans un dump et ne
-- pas dependre d'une fonction pour etre restauree ». Un retablissement rejoue
-- les contraintes avant les fonctions : celle-ci aurait echoue a la
-- restauration, sur une base vide, le jour ou on en aurait eu le plus besoin.
--
-- `buyer_profiles` ecrit sa liste en clair depuis le 09/11. `buyer_interests`
-- fait desormais de meme, et le controle d'integrite en fin de migration --
-- le meme, mot pour mot, que celui qui veille sur `buyer_profiles` -- refuse
-- de les laisser diverger de la fonction.
--
-- Deux endroits portent donc la liste : la fonction, que les fonctions
-- d'ecriture interrogent, et les deux contraintes, que le controle verifie.
-- Ce n'est pas une recopie oubliee, c'est une recopie surveillee.

alter table public.buyer_interests
  drop constraint if exists buyer_interests_pipeline_stage_check;

alter table public.buyer_interests
  add constraint buyer_interests_pipeline_stage_check
  check (pipeline_stage = any (array[
    'a_contacter',
    'a_rappeler',
    'r1_planifie',
    'en_discussion',
    'visite_planifiee',
    'offre_en_cours',
    'pas_interesse',
    'vivier',
    'mauvais_numero'
  ]));

-- Integrite : la contrainte et la fonction doivent dire la meme chose.
do $controle$
declare
  v_manquantes text[];
begin
  select array_agg(e) into v_manquantes
  from unnest(public.crm_etapes_acquereur()) as e
  where not exists (
    select 1 from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'buyer_interests'
      and con.conname = 'buyer_interests_pipeline_stage_check'
      and pg_get_constraintdef(con.oid) like '%''' || e || '''%'
  );

  if v_manquantes is not null then
    raise exception
      'la contrainte de buyer_interests ignore ces etapes : %', v_manquantes;
  end if;
end
$controle$;
