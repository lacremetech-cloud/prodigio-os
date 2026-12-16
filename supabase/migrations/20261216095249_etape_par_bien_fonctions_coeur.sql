-- DEPLACER UNE CARTE DEPLACE DESORMAIS LE BIEN, ET REMONTE SUR LA PERSONNE.

-- 1. LE RANG DES ETAPES, dans le vocabulaire actuel.
--    L'ancien rang connaissait les huit valeurs d'avant la reprise et plus
--    personne ne l'appelait. Il sert maintenant a resumer, sur la personne, le
--    plus avance de ses biens. `crm_etape_v2` est applique d'abord : une valeur
--    d'archive reste donc classable.
create or replace function public.crm_buyer_interest_rank(p_stage text)
 returns integer
 language sql
 immutable
 set search_path to 'public', 'pg_temp'
as $function$
  select case public.crm_etape_v2(p_stage)
    when 'pas_interesse'    then 0
    when 'mauvais_numero'   then 1
    when 'vivier'           then 2
    when 'a_contacter'      then 3
    when 'a_rappeler'       then 4
    when 'r1_planifie'      then 5
    when 'en_discussion'    then 6
    when 'visite_planifiee' then 7
    when 'offre_en_cours'   then 8
    else 3 end;
$function$;

-- 2. LE RESUME SUR LA PERSONNE.
--
--    Elle etait volontairement vide depuis le 14/10/2026, parce que recopier
--    une etape figee en ancien vocabulaire aurait ecrase la bonne valeur. Les
--    manifestations portent desormais une etape vivante dans le meme
--    vocabulaire : le resume redevient possible.
--
--    ELLE NE FAIT QUE MONTER, et c'est deliberé tant que l'interface lit encore
--    la personne. Un resume qui baisse pourrait retirer de la file un dossier
--    que personne n'a decide de retirer — « mauvais numero » et « vivier » se
--    perdraient derriere un simple « a contacter » depose sur un second bien.
--    Faire descendre reste le geste explicite de `crm_buyer_set_stage`, de
--    `crm_buyer_record_outcome` et du panneau de traitement.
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
  if public.crm_buyer_interest_rank(v_plus_avance)
     <= public.crm_buyer_interest_rank(v_old) then
    return;
  end if;

  update public.buyer_profiles
     set pipeline_stage = v_plus_avance
   where id = p_buyer_profile_id;
end;
$function$;

-- 3. DEPLACER UNE CARTE.
--
--    L'ancienne version ecrivait sur la personne, et le commentaire disait
--    pourquoi : sinon « deux cartes, deux etapes, un seul homme a rappeler ».
--    Elle ecrit maintenant sur le bien, PUIS resume sur la personne — ce qui
--    conserve l'acquis du 14/10 sans confondre les deux biens : la visite de
--    Philippe Richoux sur Verdun ne fait plus croire a une visite aux Airelles.
create or replace function public.crm_buyer_set_interest_stage(p_interest_id uuid, p_stage text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_profile uuid; v_old text; v_stage text;
  v_profil_avant text; v_profil_apres text;
begin
  if v_uid is null then raise exception 'authentification requise' using errcode='28000'; end if;

  select i.buyer_profile_id, i.pipeline_stage into v_profile, v_old
    from public.buyer_interests i where i.id = p_interest_id;
  if v_profile is null then raise exception 'manifestation introuvable' using errcode='22023'; end if;
  if not public.crm_buyer_can_operate(v_profile) then
    raise exception 'droits insuffisants sur ce dossier acquereur' using errcode='42501';
  end if;

  v_stage := public.crm_etape_v2(p_stage);
  if not (v_stage = any (public.crm_etapes_acquereur())) then
    raise exception 'etape inconnue' using errcode='22023';
  end if;

  if v_stage is distinct from v_old then
    update public.buyer_interests
       set pipeline_stage = v_stage, updated_at = now()
     where id = p_interest_id;

    -- « acquereur_stade » sur l'entite « buyer_interest » : ce sont les deux
    -- seules valeurs que les contraintes acceptent, et le type d'entite suffit
    -- a distinguer le stade d'un bien de celui d'une personne.
    insert into public.audit_events
      (actor_user_id, entity_type, entity_id, event_type, old_value, new_value)
    values (v_uid, 'buyer_interest', p_interest_id, 'acquereur_stade',
            jsonb_build_object('stage', v_old),
            jsonb_build_object('stage', v_stage, 'buyer_profile_id', v_profile));

    select pipeline_stage into v_profil_avant
      from public.buyer_profiles where id = v_profile;
    perform public.crm_buyer_sync_profile_stage(v_profile);
    select pipeline_stage into v_profil_apres
      from public.buyer_profiles where id = v_profile;

    if v_profil_apres is distinct from v_profil_avant then
      insert into public.audit_events
        (actor_user_id, entity_type, entity_id, event_type, old_value, new_value)
      values (v_uid, 'buyer_profile', v_profile, 'acquereur_stade',
              jsonb_build_object('stage', v_profil_avant),
              jsonb_build_object('stage', v_profil_apres,
                                 'interest_id', p_interest_id, 'derive', true));
    end if;
  end if;

  return jsonb_build_object('ok', true, 'stage', v_stage);
end;
$function$;

-- 4. TRACER LE DEDOUBLONNAGE DEJA POSE.
--    Marquer sans trace vaudrait a peine mieux que supprimer : on ne saurait ni
--    quand, ni sur quel critere. `resolution_doublon` existe deja pour cela.
insert into public.audit_events
  (actor_user_id, entity_type, entity_id, event_type, old_value, new_value)
select null, 'buyer_interest', bi.id, 'resolution_doublon',
       jsonb_build_object('doublon_de', null),
       jsonb_build_object('doublon_de', bi.doublon_de,
                          'property_id', bi.property_id,
                          'buyer_profile_id', bi.buyer_profile_id,
                          'critere', 'meme personne, meme bien, moins de 24 h apres la ligne conservee',
                          'migration', 'etape_par_bien_doublons_et_exceptions')
  from public.buyer_interests bi
 where bi.doublon_de is not null
   and not exists (
     select 1 from public.audit_events e
      where e.entity_type = 'buyer_interest' and e.entity_id = bi.id
        and e.event_type = 'resolution_doublon');
