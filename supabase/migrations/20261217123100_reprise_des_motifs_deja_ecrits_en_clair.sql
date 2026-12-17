-- RELIRE LES 496 MOTIFS DÉJÀ ÉCRITS, SANS EN INVENTER UN SEUL.
--
-- Le frein est né vide. Rempli uniquement par les appels à venir, il mettrait
-- des mois à devenir lisible, et la première « carte de la demande » dirait
-- « non renseigné » sur toute la colonne. Or la réponse est déjà en base : elle
-- est écrite en français, dans `qualification_reason`, depuis le premier jour.
--
-- CE QUE CETTE REPRISE S'INTERDIT. Elle ne lit pas « dans le sens » d'un
-- motif : elle reconnaît des FORMULATIONS EXACTES, et seulement celles dont la
-- famille ne fait aucun doute. Tout le reste reste nul.
--
-- Trois exemples de ce qui n'est VOLONTAIREMENT pas repris, parce qu'un humain
-- devrait trancher et qu'aucune table de correspondance ne le peut :
--
--   « Projet incompatible » (7 dossiers) — incompatible en quoi ? Le budget,
--     la taille, le secteur, le calendrier : quatre freins possibles, aucun
--     moyen de choisir. Les sept restent à qualifier au prochain appel.
--   « Pas intéressé » (10) — c'est une ÉTAPE, pas une cause. Le frein répond à
--     « pourquoi », et ce motif-là ne répond qu'à « quoi ».
--   « A choisi un chalet au pied des pistes en Andorre » (1) — a déjà acheté,
--     ou cherchait ailleurs ? Les deux se défendent. Donc ni l'un ni l'autre.
--
-- AUCUNE LIGNE DE PROVENANCE N'EST ÉCRITE, et c'est voulu. `buyer_criteria_sources`
-- répond à « qui l'a entendu, et quand ». Pour un frein déduit d'un texte,
-- personne ne l'a entendu : écrire une provenance reviendrait à attribuer à un
-- commercial une information qu'il n'a jamais donnée sous cette forme. L'absence
-- de ligne dit la vérité — ce champ n'a pas encore été confirmé — et le premier
-- appel qui le confirme crée la provenance normalement. La trace de la reprise,
-- elle, est dans `audit_events`.
--
-- ESSAI À BLANC PAR DÉFAUT, et rejouable : l'écriture est conditionnée à
-- `frein is null`, donc un second passage ne refait rien et n'écrase jamais ce
-- qu'un humain aurait corrigé entre-temps.
--
-- RÉSERVÉE À `service_role` : aucun écran ne l'appelle.
--
-- PASSAGE DU 17/12/2026 : essai à blanc 475 à écrire / 21 sans correspondance,
-- puis application de 475, puis second essai à blanc rendant 0.

-- ------------------------------------------------- 1. La table de correspondance
--
-- Fonction plutôt que table : elle se relit comme une liste, se teste sans
-- écriture, et sert aussi de documentation de ce que chaque famille recouvre.
-- La comparaison se fait sur le motif mis en minuscules et aux espaces
-- compactés — rien d'autre n'est « interprété ».
create or replace function public.crm_frein_depuis_motif(p_motif text)
returns text language sql immutable
set search_path to 'public', 'pg_temp'
as $fn$
  select case lower(btrim(regexp_replace(coalesce(p_motif, ''), '\s+', ' ', 'g')))

    -- Le prix, dit de six façons.
    when 'budget incompatible' then 'budget'
    when 'trop cher' then 'budget'
    when 'trouve le bien trop cher' then 'budget'
    when 'trop cher, voulait seulement le prix' then 'budget'
    when 'pas le budget' then 'budget'
    when 'pas de budget' then 'budget'

    -- Personne derrière la demande : curiosité, comparaison, prix.
    when 'aucun projet déclaré au formulaire' then 'pas_de_projet'
    when 'aucun projet déclaré' then 'pas_de_projet'
    when 'aucun projet déclaré, relancé sans suite' then 'pas_de_projet'
    when 'curiosité sur le prix, pas de projet' then 'pas_de_projet'

    -- Cherche, mais pas ici.
    when 'cherche un chalet près de madrid' then 'ailleurs'

    -- A acheté autre chose.
    when 'a acheté une ferme' then 'deja_achete'

    -- Le numéro, pas la personne.
    when 'numéro invalide, contacté par mail' then 'injoignable'
    when 'numéro qui ne fonctionne pas' then 'injoignable'
    when 'faux contact' then 'injoignable'

    -- « Autre » était déjà le choix proposé : le reprendre ne perd rien et
    -- n'ajoute rien. Le texte libre, lui, reste à côté.
    when 'autre' then 'autre'

    else null
  end;
$fn$;

revoke all on function public.crm_frein_depuis_motif(text) from public;
revoke all on function public.crm_frein_depuis_motif(text) from anon;
grant execute on function public.crm_frein_depuis_motif(text) to authenticated;
grant execute on function public.crm_frein_depuis_motif(text) to service_role;

-- ------------------------------------------------------------- 2. La reprise
create or replace function public.crm_reprise_freins(p_appliquer boolean default false)
returns jsonb language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_a_ecrire integer;
  v_sans_correspondance integer;
  v_sans_fiche integer;
  v_par_frein jsonb;
  v_non_repris jsonb;
  v_ecrits integer := 0;
begin
  select count(*) into v_a_ecrire
    from public.buyer_profiles p
    join public.buyer_search_criteria c on c.buyer_profile_id = p.id
   where c.frein is null
     and public.crm_frein_depuis_motif(p.qualification_reason) is not null;

  select count(*) into v_sans_correspondance
    from public.buyer_profiles p
    join public.buyer_search_criteria c on c.buyer_profile_id = p.id
   where c.frein is null
     and nullif(btrim(coalesce(p.qualification_reason, '')), '') is not null
     and public.crm_frein_depuis_motif(p.qualification_reason) is null;

  -- Un dossier sans ligne de fiche ne peut pas recevoir de frein. La reprise
  -- n'en crée PAS : créer une fiche vide pour y poser un frein déduit ferait
  -- apparaître une fiche que personne n'a ouverte.
  select count(*) into v_sans_fiche
    from public.buyer_profiles p
    left join public.buyer_search_criteria c on c.buyer_profile_id = p.id
   where c.buyer_profile_id is null
     and public.crm_frein_depuis_motif(p.qualification_reason) is not null;

  select coalesce(jsonb_object_agg(f, n), '{}'::jsonb) into v_par_frein from (
    select public.crm_frein_depuis_motif(p.qualification_reason) as f, count(*) as n
      from public.buyer_profiles p
      join public.buyer_search_criteria c on c.buyer_profile_id = p.id
     where c.frein is null
       and public.crm_frein_depuis_motif(p.qualification_reason) is not null
     group by 1) x;

  -- Ce que la reprise laisse à un humain, motif par motif. C'est la partie du
  -- résultat qu'il faut lire : elle dit ce qui reste à qualifier, et elle est
  -- la raison pour laquelle on ne force pas une famille au hasard.
  select coalesce(jsonb_object_agg(m, n), '{}'::jsonb) into v_non_repris from (
    select p.qualification_reason as m, count(*) as n
      from public.buyer_profiles p
      join public.buyer_search_criteria c on c.buyer_profile_id = p.id
     where c.frein is null
       and nullif(btrim(coalesce(p.qualification_reason, '')), '') is not null
       and public.crm_frein_depuis_motif(p.qualification_reason) is null
     group by 1
     order by 2 desc
     limit 30) y;

  if not p_appliquer then
    return jsonb_build_object(
      'essai_a_blanc', true,
      'a_ecrire', v_a_ecrire,
      'par_frein', v_par_frein,
      'sans_correspondance', v_sans_correspondance,
      'non_repris', v_non_repris,
      'sans_fiche_de_recherche', v_sans_fiche);
  end if;

  update public.buyer_search_criteria c
     set frein = public.crm_frein_depuis_motif(p.qualification_reason)
    from public.buyer_profiles p
   where p.id = c.buyer_profile_id
     and c.frein is null
     and public.crm_frein_depuis_motif(p.qualification_reason) is not null;
  get diagnostics v_ecrits = row_count;

  -- Une trace par dossier repris. Le frein se lira dans un rapport qui oriente
  -- des décisions de prix : on doit pouvoir répondre à « d'où sort ce chiffre ».
  insert into public.audit_events (actor_user_id, entity_type, entity_id, event_type, new_value)
  select null, 'buyer_profile', c.buyer_profile_id, 'acquereur_criteres',
         jsonb_build_object('reprise', 'freins',
                            'frein', c.frein,
                            'deduit_de', p.qualification_reason)
    from public.buyer_search_criteria c
    join public.buyer_profiles p on p.id = c.buyer_profile_id
   where c.frein is not null
     and c.frein = public.crm_frein_depuis_motif(p.qualification_reason)
     and not exists (
       select 1 from public.audit_events a
        where a.entity_id = c.buyer_profile_id
          and a.event_type = 'acquereur_criteres'
          and a.new_value ->> 'reprise' = 'freins');

  return jsonb_build_object(
    'essai_a_blanc', false,
    'ecrits', v_ecrits,
    'par_frein', v_par_frein,
    'sans_correspondance', v_sans_correspondance,
    'non_repris', v_non_repris,
    'sans_fiche_de_recherche', v_sans_fiche);
end;
$fn$;

revoke all on function public.crm_reprise_freins(boolean) from public;
revoke all on function public.crm_reprise_freins(boolean) from anon;
revoke all on function public.crm_reprise_freins(boolean) from authenticated;
grant execute on function public.crm_reprise_freins(boolean) to service_role;
