-- LE PANNEAU DE TRAITEMENT POSE AUSSI L'ETAPE SUR LE BIEN.
--
-- Les deux fonctions ci-dessous sont reprises a l'identique, a UNE addition
-- pres, placee juste avant la trace d'audit : quand le traitement a ete ouvert
-- depuis un bien precis (`p_interest_id`), l'etape qu'il vient de poser est
-- aussi ecrite sur ce bien. La personne reste ecrite comme avant — l'interface
-- la lit encore — donc rien ne change a l'ecran aujourd'hui.
--
-- L'addition est placee a la toute fin a dessein : les deux fonctions ecrivent
-- l'etape a deux endroits (le traitement lui-meme, puis la pose d'un rappel),
-- et un seul point de sortie evite d'en oublier un.

create or replace function public.crm_buyer_record_treatment(p_interest_id uuid, p_call_outcome text, p_qualification text, p_qualification_reason text, p_note text, p_stage text, p_next_action_kind text, p_next_action_at timestamp with time zone, p_next_action_title text, p_complete_task_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_profile uuid; v_contact uuid;
  v_old_qualif text; v_old_stage text;
  v_qualif text; v_stage text; v_titre text;
  v_activity uuid; v_task uuid;
begin
  if v_uid is null then
    raise exception 'authentification requise' using errcode = '28000';
  end if;

  select i.buyer_profile_id, i.contact_id into v_profile, v_contact
    from public.buyer_interests i where i.id = p_interest_id;
  if v_profile is null then
    raise exception 'manifestation introuvable' using errcode = '22023';
  end if;
  if not public.crm_buyer_can_operate(v_profile) then
    raise exception 'droits insuffisants sur ce dossier acquereur' using errcode = '42501';
  end if;

  select p.qualification, p.pipeline_stage into v_old_qualif, v_old_stage
    from public.buyer_profiles p where p.id = v_profile;

  -- 1. L'activite : un fait, date, jamais reecrit.
  if p_call_outcome is not null then
    if p_call_outcome not in ('contact_etabli','sans_reponse','message_laisse','mauvais_numero') then
      raise exception 'resultat d''appel inconnu' using errcode = '22023';
    end if;
    insert into public.activities
      (occurred_at, contact_id, buyer_profile_id, interest_id, author_user_id, type, outcome, body)
    values (now(), v_contact, v_profile, p_interest_id, v_uid, 'appel', p_call_outcome,
            nullif(btrim(coalesce(p_note,'')),''))
    returning id into v_activity;
    if p_call_outcome = 'mauvais_numero' then
      update public.contacts set phone_status = 'invalide' where id = v_contact;
    end if;
  elsif nullif(btrim(coalesce(p_note,'')),'') is not null then
    insert into public.activities
      (occurred_at, contact_id, buyer_profile_id, interest_id, author_user_id, type, body)
    values (now(), v_contact, v_profile, p_interest_id, v_uid, 'note', btrim(p_note))
    returning id into v_activity;
  end if;

  -- 2. La qualification, sur la PERSONNE. Jamais deduite d'un resultat
  --    d'appel : un mauvais numero dit que le numero est faux, pas que la
  --    personne ne vaut rien.
  if p_qualification is not null then
    v_qualif := public.crm_qualification_v2(p_qualification);
    if v_qualif not in ('a_qualifier','qualifie','gros_potentiel','non_qualifie') then
      raise exception 'qualification inconnue' using errcode = '22023';
    end if;
    if v_qualif = 'non_qualifie'
       and nullif(btrim(coalesce(p_qualification_reason,'')),'') is null then
      raise exception 'un motif est requis pour ecarter un dossier' using errcode = '22023';
    end if;
    update public.buyer_profiles
       set qualification = v_qualif,
           qualification_reason = nullif(btrim(coalesce(p_qualification_reason,'')),''),
           qualification_by = v_uid, qualification_at = now()
     where id = v_profile;
  end if;

  -- 3. L'etape.
  v_stage := public.crm_etape_v2(p_stage);
  if v_stage is null and p_call_outcome = 'mauvais_numero' then
    v_stage := 'mauvais_numero';
  elsif v_stage is null and p_call_outcome in ('sans_reponse','message_laisse') then
    -- UN APPEL SANS REPONSE NE RESSUSCITE PERSONNE. Composer un numero ne
    -- defait pas un refus ni un jugement : si le dossier est sorti de la file,
    -- il y reste, et seul un geste explicite l'en fait revenir.
    if coalesce(v_qualif, v_old_qualif) <> 'non_qualifie'
       and v_old_stage in ('a_contacter','a_rappeler') then
      v_stage := 'a_rappeler';
    end if;
  end if;

  if v_stage is not null and v_stage is distinct from v_old_stage then
    if not (v_stage = any (public.crm_etapes_acquereur())) then
      raise exception 'etape inconnue' using errcode = '22023';
    end if;
    update public.buyer_profiles set pipeline_stage = v_stage where id = v_profile;
  end if;

  -- 4. Les taches.
  if p_complete_task_id is not null then
    update public.tasks set status = 'fait', completed_at = now()
     where id = p_complete_task_id and buyer_profile_id = v_profile and status = 'a_faire';
  end if;

  if p_next_action_at is not null then
    if coalesce(p_next_action_kind,'rappel') not in ('rappel','tache','visite') then
      raise exception 'type d''action inconnu' using errcode = '22023';
    end if;
    v_titre := nullif(btrim(coalesce(p_next_action_title,'')),'');

    -- DOUBLON CONTRE TACHE DISTINCTE. Deux « Rappeler » identiques poses a une
    -- minute d'intervalle sont un double clic ; « Rappeler dans 10j pour
    -- savoir si interet a visiter » et « Rappeler avant son deplacement a
    -- Nimes » sont deux rappels legitimes, et les fondre perdrait ce que le
    -- commercial avait note. On ne reprend donc une tache existante que si
    -- l'intitule est le MEME, ou qu'aucun n'est donne.
    select t.id into v_task from public.tasks t
     where t.buyer_profile_id = v_profile
       and t.status = 'a_faire'
       and t.kind = coalesce(p_next_action_kind,'rappel')
       and (v_titre is null or lower(btrim(t.title)) = lower(v_titre))
     order by t.due_at asc limit 1;

    if v_task is null then
      insert into public.tasks
        (opportunity_id, author_user_id, assignee_user_id, title, kind, status, due_at,
         buyer_profile_id, interest_id)
      values (null, v_uid, v_uid, coalesce(v_titre,'Rappeler'),
              coalesce(p_next_action_kind,'rappel'), 'a_faire', p_next_action_at,
              v_profile, p_interest_id)
      returning id into v_task;
    else
      update public.tasks
         set due_at = p_next_action_at, title = coalesce(v_titre, title)
       where id = v_task;
    end if;

    -- Programmer un rappel place en « a rappeler » — sauf sur un dossier
    -- volontairement sorti de la file, qu'on ne reveille pas par surprise.
    if coalesce(p_next_action_kind,'rappel') = 'rappel'
       and v_stage is null
       and coalesce(v_qualif, v_old_qualif) <> 'non_qualifie'
       and v_old_stage in ('a_contacter','a_rappeler') then
      v_stage := 'a_rappeler';
      update public.buyer_profiles set pipeline_stage = v_stage where id = v_profile;
    end if;
  end if;

  update public.buyer_profiles set last_activity_at = now() where id = v_profile;

  -- 5. L'ETAPE DU BIEN SUIT CELLE QUE LE TRAITEMENT VIENT DE POSER.
  --    Seul ajout de cette migration. Le traitement est toujours ouvert depuis
  --    un bien precis : c'est de ce bien qu'on vient de parler.
  if v_stage is not null then
    update public.buyer_interests
       set pipeline_stage = v_stage, updated_at = now()
     where id = p_interest_id and pipeline_stage is distinct from v_stage;
  end if;

  insert into public.audit_events (actor_user_id, entity_type, entity_id, event_type, old_value, new_value)
  values (v_uid, 'buyer_profile', v_profile, 'acquereur_traitement',
          jsonb_build_object('qualification', v_old_qualif, 'stage', v_old_stage),
          jsonb_build_object('qualification', coalesce(v_qualif, v_old_qualif),
                             'stage', coalesce(v_stage, v_old_stage),
                             'resultat_appel', p_call_outcome,
                             'interest_id', p_interest_id));

  return jsonb_build_object('ok', true, 'activity_id', v_activity, 'task_id', v_task,
                            'qualification', coalesce(v_qualif, v_old_qualif),
                            'stage', coalesce(v_stage, v_old_stage));
end;
$function$;
