-- LE RESUME NE RESSUSCITE PERSONNE.
--
-- DEFAUT TROUVE A LA VERIFICATION, avant toute utilisation. La reprise a laisse
-- 23 dossiers ou la personne est plus loin que ses biens : un « pas interesse »
-- pose sur la personne, tandis qu'une manifestation d'avant la reprise garde
-- « a rappeler » — l'historique du tableur Mitja, precieux et volontairement
-- conserve. Le resume, qui ne fait que monter, aurait ramene ces gens dans la
-- file des appels au premier deplacement de carte sans rapport.
--
-- C'est exactement ce que le panneau de traitement interdit depuis le 13/10 :
-- « UN APPEL SANS REPONSE NE RESSUSCITE PERSONNE. […] si le dossier est sorti
-- de la file, il y reste, et seul un geste explicite l'en fait revenir. »
--
-- La regle devient donc : un dossier gare (pas interesse, mauvais numero,
-- vivier) ne remonte JAMAIS pour une simple etape de file (a contacter, a
-- rappeler). Il remonte en revanche pour un vrai progres — R1, discussion,
-- visite, offre — parce que poser un de ceux-la EST un geste explicite.
create or replace function public.crm_buyer_sync_profile_stage(p_buyer_profile_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_old text; v_plus_avance text;
begin
  select pipeline_stage into v_old
    from public.buyer_profiles where id = p_buyer_profile_id;
  if v_old is null then return; end if;

  -- Une ligne marquee doublon ne vote pas : elle redouble un bien deja compte.
  select i.pipeline_stage into v_plus_avance
    from public.buyer_interests i
   where i.buyer_profile_id = p_buyer_profile_id
     and i.doublon_de is null
   order by public.crm_buyer_interest_rank(i.pipeline_stage) desc, i.created_at desc
   limit 1;

  if v_plus_avance is null then return; end if;

  -- Gare par decision : seul un vrai progres l'en sort.
  if v_old in ('pas_interesse','mauvais_numero','vivier')
     and v_plus_avance in ('a_contacter','a_rappeler') then
    return;
  end if;

  -- Le resume ne fait que monter tant que l'interface lit la personne : le
  -- faire descendre retirerait de la file un dossier que personne n'a decide
  -- de retirer. Descendre reste le geste explicite de `crm_buyer_set_stage`,
  -- de `crm_buyer_record_outcome` et du panneau de traitement.
  if public.crm_buyer_interest_rank(v_plus_avance)
     <= public.crm_buyer_interest_rank(v_old) then
    return;
  end if;

  update public.buyer_profiles
     set pipeline_stage = v_plus_avance
   where id = p_buyer_profile_id;
end;
$function$;

-- LE ROLE ANONYME N'A RIEN A FAIRE SUR CES FONCTIONS.
--
-- Constat de la meme verification : `crm_buyer_set_interest_stage`,
-- `crm_buyer_sync_profile_stage` et `crm_buyer_interest_rank` portaient
-- `anon=X`, la permission par defaut de Supabase, la ou leurs voisines
-- `crm_buyer_set_stage`, `crm_buyer_enregistrer` et `crm_buyer_record_treatment`
-- ne l'ont pas — c'est l'objet meme des migrations `crm_lock_anon_execute` et
-- `buyers_crm_restrict_internal_execute`, que ces trois-la avaient manquee.
-- Rien n'etait exploitable : les deux premieres refusent un appel sans session
-- (« authentification requise »). Mais une fonction SECURITY DEFINER qui ecrit
-- ne doit pas dependre de son seul premier `if` pour tenir la porte.
revoke execute on function public.crm_buyer_set_interest_stage(uuid, text) from anon;
revoke execute on function public.crm_buyer_sync_profile_stage(uuid) from anon;
revoke execute on function public.crm_buyer_interest_rank(text) from anon;
