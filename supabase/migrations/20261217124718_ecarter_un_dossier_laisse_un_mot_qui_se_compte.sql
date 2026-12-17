-- ECARTER UN DOSSIER LAISSE DESORMAIS UN MOT QUI SE COMPTE.
--
-- Reprise a l'identique de `crm_buyer_enregistrer` — la variante a treize
-- parametres, celle que le panneau appelle — a une seule addition pres, juste
-- apres l'ecriture de la qualification (point 6 ci-dessous).
--
-- POURQUOI ICI ET PAS DANS UN CHAMP DE PLUS A L'ECRAN. Le panneau de traitement
-- est l'ecran le plus utilise du CRM : plusieurs dizaines de dossiers y passent
-- chaque jour. Lui ajouter un second menu a cote du motif, pour dire deux fois
-- la meme chose, c'est ralentir le geste quotidien pour le confort du rapport.
-- Le motif « Budget incompatible » EST deja un frein : il suffisait de le lire.
--
-- LA SIGNATURE NE BOUGE PAS, et c'est deliberé. `crm_buyer_enregistrer` porte
-- deja deux surcharges (douze et treize parametres, la premiere deleguant a la
-- seconde). Une troisieme rendrait la resolution PostgREST fragile pour un
-- gain nul : le motif est deja la, dans `p_qualification_reason`.
--
-- Tout le reste du corps est inchange, ligne pour ligne.

create or replace function public.crm_buyer_enregistrer(p_buyer_profile_id uuid, p_interest_id uuid, p_activite text, p_occurred_at timestamp with time zone, p_note text, p_qualification text, p_qualification_reason text, p_stage text, p_next_action_kind text, p_next_action_at timestamp with time zone, p_next_action_title text, p_next_action_assignee uuid, p_complete_task_id uuid)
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
  v_type text; v_outcome text; v_quand timestamptz;
  v_activity uuid; v_task uuid; v_assignee uuid;
  v_frein text;
begin
  if v_uid is null then
    raise exception 'authentification requise' using errcode = '28000';
  end if;

  select p.id, p.contact_id, p.qualification, p.pipeline_stage
    into v_profile, v_contact, v_old_qualif, v_old_stage
    from public.buyer_profiles p where p.id = p_buyer_profile_id;
  if v_profile is null then
    raise exception 'dossier acquereur introuvable' using errcode = '22023';
  end if;
  if p_interest_id is not null
     and not exists (select 1 from public.buyer_interests i
                      where i.id = p_interest_id and i.buyer_profile_id = v_profile) then
    raise exception 'ce projet n''appartient pas a ce dossier' using errcode = '22023';
  end if;
  if not public.crm_buyer_can_operate(v_profile) then
    raise exception 'droits insuffisants sur ce dossier acquereur' using errcode = '42501';
  end if;

  if p_activite is not null then
    v_quand := coalesce(p_occurred_at, now());
    if v_quand > now() + interval '5 minutes' then
      raise exception 'une activite ne se date pas dans le futur' using errcode = '22023';
    end if;

    case p_activite
      when 'appel_sans_reponse' then v_type := 'appel';         v_outcome := 'sans_reponse';
      when 'appel_echange'      then v_type := 'appel';         v_outcome := 'contact_etabli';
      when 'message_vocal'      then v_type := 'message_vocal'; v_outcome := 'message_laisse';
      when 'whatsapp'           then v_type := 'whatsapp';      v_outcome := null;
      when 'sms'                then v_type := 'sms';           v_outcome := null;
      when 'email'              then v_type := 'email';         v_outcome := null;
      when 'note'               then v_type := 'note';          v_outcome := null;
      else raise exception 'type d''activite inconnu' using errcode = '22023';
    end case;

    insert into public.activities
      (occurred_at, contact_id, buyer_profile_id, interest_id, author_user_id, type, outcome, body)
    values (v_quand, v_contact, v_profile, p_interest_id, v_uid, v_type, v_outcome,
            nullif(btrim(coalesce(p_note,'')),''))
    returning id into v_activity;
  elsif nullif(btrim(coalesce(p_note,'')),'') is not null then
    v_quand := coalesce(p_occurred_at, now());
    if v_quand > now() + interval '5 minutes' then
      raise exception 'une note ne se date pas dans le futur' using errcode = '22023';
    end if;
    insert into public.activities
      (occurred_at, contact_id, buyer_profile_id, interest_id, author_user_id, type, body)
    values (v_quand, v_contact, v_profile, p_interest_id, v_uid, 'note', btrim(p_note))
    returning id into v_activity;
  end if;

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

  -- 6. LE MOTIF D'ECARTEMENT LAISSE AUSSI UN MOT QUI SE COMPTE.
  --    Seul ajout de cette migration. Le motif reste ce qu'il etait : un texte
  --    que le commercial choisit, et que personne ne peut additionner. Quand il
  --    dit sans ambiguite ce qui bloque — « Budget incompatible » — le frein
  --    s'ecrit tout seul dans la fiche de recherche, et la carte de la demande
  --    sait enfin repondre a « sur ce bien, combien bloquent sur le prix ? ».
  --
  --    Trois precautions, dans cet ordre :
  --      • seuls les motifs dont le sens est certain se traduisent. Des quatre
  --        motifs du produit, « Budget incompatible » donne `budget` et
  --        « Autre » donne `autre` — il etait deja le fourre-tout, le reprendre
  --        ne perd rien. « Projet incompatible » et « Pas interesse » ne se
  --        traduisent PAS : l'un peut vouloir dire trois choses, l'autre ne dit
  --        pas pourquoi. Deviner la serait inventer une statistique.
  --      • un frein deja pose ne se remplace jamais (le `frein is null` de
  --        l'update). Ce qu'un humain a dit au telephone vaut mieux qu'une
  --        deduction faite depuis une liste de quatre motifs.
  --      • la fiche est creee vide si elle manque, comme le fait
  --        `crm_buyer_criteres_enregistrer` : une ligne vide ne dit rien de
  --        faux, une ligne absente ferait perdre le frein en silence.
  if v_qualif = 'non_qualifie' then
    v_frein := public.crm_frein_depuis_motif(p_qualification_reason);
    if v_frein is not null then
      insert into public.buyer_search_criteria (buyer_profile_id, source, updated_by)
      values (v_profile, 'humain', v_uid)
      on conflict (buyer_profile_id) do nothing;

      update public.buyer_search_criteria
         set frein = v_frein, updated_by = v_uid, updated_at = now()
       where buyer_profile_id = v_profile
         and frein is null;
    end if;
  end if;

  v_stage := public.crm_etape_v2(p_stage);
  if v_stage is null and p_activite in ('appel_sans_reponse','message_vocal') then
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

  if coalesce(v_stage, v_old_stage) = 'mauvais_numero' then
    update public.contacts set phone_status = 'invalide' where id = v_contact;
  end if;

  if p_complete_task_id is not null then
    update public.tasks set status = 'fait', completed_at = now()
     where id = p_complete_task_id and buyer_profile_id = v_profile and status = 'a_faire';
  end if;

  if p_next_action_at is not null then
    if coalesce(p_next_action_kind,'rappel') not in ('rappel','tache','visite') then
      raise exception 'type d''action inconnu' using errcode = '22023';
    end if;
    if coalesce(p_next_action_kind,'rappel') = 'visite' and p_interest_id is null then
      raise exception 'une visite se rattache a un bien precis' using errcode = '22023';
    end if;
    v_titre := nullif(btrim(coalesce(p_next_action_title,'')),'');

    select t.id into v_task from public.tasks t
     where t.buyer_profile_id = v_profile and t.status = 'a_faire'
       and t.kind = coalesce(p_next_action_kind,'rappel')
       and (v_titre is null or lower(btrim(t.title)) = lower(v_titre))
     order by t.due_at asc limit 1;

    if v_task is null then
      insert into public.tasks
        (opportunity_id, author_user_id, assignee_user_id, title, kind, status, due_at,
         buyer_profile_id, interest_id)
      values (null, v_uid, coalesce(p_next_action_assignee, v_uid),
              coalesce(v_titre,'Rappeler'), coalesce(p_next_action_kind,'rappel'),
              'a_faire', p_next_action_at, v_profile, p_interest_id)
      returning id into v_task;
    else
      update public.tasks
         set due_at = p_next_action_at,
             title = coalesce(v_titre, title),
             assignee_user_id = coalesce(p_next_action_assignee, assignee_user_id)
       where id = v_task;
    end if;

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
  --    Seul ajout de cette migration, et seulement si un bien a ete designe :
  --    ecrire sur « le » bien quand le panneau a ete ouvert depuis la personne
  --    reviendrait a deviner, et c'est exactement ce qu'il faut cesser de faire.
  if v_stage is not null and p_interest_id is not null then
    update public.buyer_interests
       set pipeline_stage = v_stage, updated_at = now()
     where id = p_interest_id and pipeline_stage is distinct from v_stage;
  end if;

  insert into public.audit_events (actor_user_id, entity_type, entity_id, event_type, old_value, new_value)
  values (v_uid, 'buyer_profile', v_profile, 'acquereur_traitement',
          jsonb_build_object('qualification', v_old_qualif, 'stage', v_old_stage),
          jsonb_build_object('qualification', coalesce(v_qualif, v_old_qualif),
                             'stage', coalesce(v_stage, v_old_stage),
                             'activite', p_activite, 'interest_id', p_interest_id));

  select t.assignee_user_id into v_assignee from public.tasks t where t.id = v_task;

  return jsonb_build_object('ok', true, 'activity_id', v_activity, 'task_id', v_task,
                            'qualification', coalesce(v_qualif, v_old_qualif),
                            'stage', coalesce(v_stage, v_old_stage),
                            'interest_id', p_interest_id,
                            'next_action_assignee', v_assignee);
end;
$function$;
