-- ÉCRIRE LA FICHE DE RECHERCHE, ET EN DÉDUIRE QUAND RAPPELER.
--
-- Cinq fonctions. Deux listes figées, une règle de calcul, une écriture, deux
-- gestes métier (créer un critère, poser la tâche de relance).
--
-- POURQUOI UNE ÉCRITURE PAR « PATCH » ET NON TRENTE PARAMÈTRES.
-- `crm_buyer_upsert_criteria` prend dix paramètres et réécrit TOUTE la fiche :
-- l'appeler pour corriger le seul budget remet à zéro ce qu'un collègue venait
-- d'ajouter, parce que l'écran renvoie ce qu'il avait en mémoire. Avec
-- trente-trois colonnes, ce défaut devient une perte de données quotidienne.
-- Cette fonction ne touche donc QUE les clés présentes dans le patch — le
-- panneau d'appel (étape 3) et l'extraction IA (étape 4) n'enverront jamais
-- que deux ou trois champs à la fois. L'ancienne fonction reste en place : on
-- ne supprime rien, et elle sert encore d'autres appelants.

-- ------------------------------------------------------- 1. Les listes figées
-- Miroirs des contraintes `check` posées par la migration précédente, et des
-- constantes TypeScript. Un test relit les trois et refuse qu'elles divergent.
create or replace function public.crm_horizon_tranches()
returns text[] language sql immutable
set search_path to 'public', 'pg_temp'
as $fn$
  select array['moins_3_mois','3_6_mois','6_12_mois','12_24_mois','plus_24_mois']::text[];
$fn$;

create or replace function public.crm_criteres_champs()
returns text[] language sql immutable
set search_path to 'public', 'pg_temp'
as $fn$
  select array['zones','types','usage','budget','financement','horizon',
               'indispensables','eliminatoires','minimums','contexte','notes']::text[];
$fn$;

-- ------------------------------------------------- 2. Quand faut-il rappeler
-- LA SEULE RÈGLE DE CALCUL DE L'ÉTAPE, et elle tient en trois lignes.
--
--  1. Une DATE CIBLE l'emporte : on rappelle trois mois avant, parce qu'un
--     achat de ce montant ne se décide pas la semaine où l'on veut emménager.
--     Jamais avant le jour où la personne l'a dit (sinon une cible proche
--     ferait remonter le dossier dans le passé).
--  2. Sinon une TRANCHE, comptée depuis le jour où elle a été dite : on
--     rappelle à l'OUVERTURE de la fenêtre, pas à sa fermeture. « Six à douze
--     mois » dit en décembre se rappelle en juin, pas dans un an — attendre la
--     fin de la fenêtre, c'est arriver après le concurrent.
--  3. Sinon rien : un horizon inconnu n'invente pas d'échéance, il se qualifie.
--
-- Les trois mois d'anticipation sont le SEUL nombre arbitraire de l'étape. Il
-- est ici, nommé, et nulle part ailleurs.
create or replace function public.crm_reveil_echeance(
  p_tranche text,
  p_pose_le date,
  p_date_cible date)
returns date language plpgsql immutable
set search_path to 'public', 'pg_temp'
as $fn$
declare v_mois integer; v_echeance date;
begin
  if p_date_cible is not null then
    v_echeance := (p_date_cible - interval '3 months')::date;
    if p_pose_le is not null and v_echeance < p_pose_le then
      v_echeance := p_pose_le;
    end if;
    return v_echeance;
  end if;

  if p_tranche is null or p_pose_le is null then
    return null;
  end if;

  v_mois := case p_tranche
    when 'moins_3_mois' then 0
    when '3_6_mois'     then 3
    when '6_12_mois'    then 6
    when '12_24_mois'   then 12
    when 'plus_24_mois' then 24
    else null
  end;
  if v_mois is null then return null; end if;

  return (p_pose_le + make_interval(months => v_mois))::date;
end;
$fn$;

-- ------------------------------------------------ 3. Un critère de plus
-- « La liste doit pouvoir s'enrichir depuis l'interface. » Elle s'enrichit
-- donc pendant l'appel, par le commercial qui entend « il me faut un court de
-- tennis » — sans quoi l'information repart en texte libre, c'est-à-dire
-- nulle part. Le slug est dérivé du libellé : deux personnes qui ajoutent
-- « Vue mer » et « vue mer  » tombent sur le même critère.
-- `partenaire_lecture` en est exclu : il lit, il n'écrit pas.
create or replace function public.crm_tag_recherche_ajouter(
  p_label text,
  p_famille text default 'autre')
returns jsonb language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_uid uuid := auth.uid();
  v_label text := nullif(btrim(coalesce(p_label, '')), '');
  v_famille text := coalesce(nullif(btrim(coalesce(p_famille, '')), ''), 'autre');
  v_slug text;
  v_existant public.search_tags%rowtype;
begin
  if v_uid is null then raise exception 'authentification requise' using errcode = '28000'; end if;
  perform public.crm_require_role('administrateur','manager','setter','agent_immobilier','commercial');

  if v_label is null then
    raise exception 'un critère a besoin d''un libellé' using errcode = '22023';
  end if;
  if length(v_label) > 60 then
    raise exception 'libellé trop long (60 caractères au plus)' using errcode = '22023';
  end if;
  if v_famille not in ('vue','exterieur','interieur','environnement','acces','services','autre') then
    raise exception 'famille de critère inconnue' using errcode = '22023';
  end if;

  -- Accents retirés, tout le reste en minuscules, séparateurs réduits à un
  -- souligné : « Vue sur l'Étang » devient `vue_sur_l_etang`.
  v_slug := lower(v_label);
  v_slug := replace(replace(v_slug, 'œ', 'oe'), 'æ', 'ae');
  v_slug := translate(v_slug,
    'àâäáãåçéèêëíìîïñóòôöõøúùûüýÿ',
    'aaaaaaceeeeiiiinoooooouuuuyy');
  v_slug := regexp_replace(v_slug, '[^a-z0-9]+', '_', 'g');
  v_slug := btrim(v_slug, '_');
  if v_slug is null or v_slug = '' then
    raise exception 'ce libellé ne donne aucun identifiant utilisable' using errcode = '22023';
  end if;

  select * into v_existant from public.search_tags where slug = v_slug;
  if found then
    -- Déjà là : on ne renomme pas le critère de quelqu'un d'autre, on le rend.
    return jsonb_build_object('ok', true, 'slug', v_existant.slug,
                              'label', v_existant.label, 'existait', true);
  end if;

  insert into public.search_tags (slug, label, famille, created_by)
  values (v_slug, v_label, v_famille, v_uid);

  insert into public.audit_events (actor_user_id, entity_type, entity_id, event_type, new_value)
  values (v_uid, 'search_tag', null, 'tag_recherche_cree',
          jsonb_build_object('slug', v_slug, 'label', v_label, 'famille', v_famille));

  return jsonb_build_object('ok', true, 'slug', v_slug, 'label', v_label, 'existait', false);
end;
$fn$;

-- --------------------------------------------- 4. Écrire la fiche de recherche
-- Le patch est un objet JSON dont les clés sont des NOMS DE COLONNES, validés
-- un par un contre une liste blanche : une clé inconnue fait échouer l'appel
-- plutôt que d'être ignorée en silence, sinon une faute de frappe côté écran
-- se traduirait par « enregistré » sans rien enregistrer.
--
-- Chaque clé appartient à un GROUPE (`crm_criteres_champs`), et c'est le
-- groupe qui reçoit une ligne de provenance. On valide « le budget », pas
-- « budget_min_cents » puis « budget_max_cents ».
--
-- L'ORIGINE N'EST PAS UNE VALIDATION. Une valeur saisie par un humain est
-- validée à l'instant où il la saisit — il la voit, il l'écrit. Une valeur
-- proposée par l'IA (`origine = 'ia'`, étape 4) reste NON validée : elle
-- s'affiche comme proposition et n'entre dans aucune correspondance tant
-- qu'un humain ne l'a pas reprise.
create or replace function public.crm_buyer_criteres_enregistrer(
  p_buyer_profile_id uuid,
  p_patch jsonb,
  p_origine text default 'appel')
returns jsonb language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_uid uuid := auth.uid();
  v_cle text;
  v_groupe text;
  v_groupes text[] := '{}'::text[];
  v_avant public.buyer_search_criteria%rowtype;
  v_apres public.buyer_search_criteria%rowtype;
  v_fusion jsonb;
  v_horizon_touche boolean := false;
  v_reveil_force boolean := false;
  v_apercu text;
begin
  if v_uid is null then raise exception 'authentification requise' using errcode = '28000'; end if;
  if not exists (select 1 from public.buyer_profiles p where p.id = p_buyer_profile_id) then
    raise exception 'dossier acquéreur introuvable' using errcode = '22023';
  end if;
  if not public.crm_buyer_can_operate(p_buyer_profile_id) then
    raise exception 'droits insuffisants sur ce dossier acquéreur' using errcode = '42501';
  end if;
  if p_origine not in ('bien_clique','formulaire','appel','ia') then
    raise exception 'origine inconnue' using errcode = '22023';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'aucun champ à enregistrer' using errcode = '22023';
  end if;

  -- 1. Liste blanche des clés, et le groupe auquel chacune appartient.
  for v_cle in select jsonb_object_keys(p_patch) loop
    v_groupe := case v_cle
      when 'locations' then 'zones'
      when 'zones_exclues' then 'zones'
      when 'rayon_km' then 'zones'
      when 'property_types' then 'types'
      when 'project_nature' then 'usage'
      when 'neuf_ou_ancien' then 'usage'
      when 'budget_min_cents' then 'budget'
      when 'budget_max_cents' then 'budget'
      when 'budget_source' then 'budget'
      when 'financing' then 'financement'
      when 'vente_prealable' then 'financement'
      when 'bien_a_vendre' then 'financement'
      when 'horizon_tranche' then 'horizon'
      when 'horizon_date' then 'horizon'
      when 'reveil_le' then 'horizon'
      when 'tags_indispensables' then 'indispensables'
      when 'tags_eliminatoires' then 'eliminatoires'
      when 'surface_min_m2' then 'minimums'
      when 'terrain_min_m2' then 'minimums'
      when 'chambres_min' then 'minimums'
      when 'stationnements_min' then 'minimums'
      when 'motivation' then 'contexte'
      when 'decideurs' then 'contexte'
      when 'langue' then 'contexte'
      when 'canal_prefere' then 'contexte'
      when 'creneaux' then 'contexte'
      when 'decision_mode' then 'contexte'
      when 'notes' then 'notes'
      else null
    end;
    if v_groupe is null then
      raise exception 'champ inconnu dans la fiche de recherche : %', v_cle using errcode = '22023';
    end if;
    if not (v_groupe = any (v_groupes)) then
      v_groupes := v_groupes || v_groupe;
    end if;
    if v_cle in ('horizon_tranche','horizon_date') then v_horizon_touche := true; end if;
    if v_cle = 'reveil_le' then v_reveil_force := true; end if;
  end loop;

  -- 2. La ligne doit exister avant d'être corrigée. Elle est créée VIDE : le
  --    patch seul décide de ce qui s'y écrit.
  insert into public.buyer_search_criteria (buyer_profile_id, source, updated_by)
  values (p_buyer_profile_id, 'humain', v_uid)
  on conflict (buyer_profile_id) do nothing;

  select * into v_avant from public.buyer_search_criteria
   where buyer_profile_id = p_buyer_profile_id for update;

  -- 3. Fusion : l'existant, puis le patch par-dessus. Les clés absentes du
  --    patch ne bougent pas — c'est tout l'intérêt.
  v_fusion := to_jsonb(v_avant) || p_patch;
  v_apres := jsonb_populate_record(null::public.buyer_search_criteria, v_fusion);

  -- 4. Normalisation. Les listes sont nettoyées et dédoublonnées ; les lieux
  --    passent en minuscules, comme la colonne historique, sinon « Megève » et
  --    « megève » décriraient deux endroits différents.
  v_apres.buyer_profile_id := p_buyer_profile_id;
  v_apres.source := 'humain';
  v_apres.updated_by := v_uid;

  select coalesce(array_agg(distinct btrim(t)), '{}'::text[]) into v_apres.property_types
    from unnest(coalesce(v_apres.property_types, '{}'::text[])) as t
   where nullif(btrim(t), '') is not null;
  select coalesce(array_agg(distinct lower(btrim(l))), '{}'::text[]) into v_apres.locations
    from unnest(coalesce(v_apres.locations, '{}'::text[])) as l
   where nullif(btrim(l), '') is not null;
  select coalesce(array_agg(distinct lower(btrim(l))), '{}'::text[]) into v_apres.zones_exclues
    from unnest(coalesce(v_apres.zones_exclues, '{}'::text[])) as l
   where nullif(btrim(l), '') is not null;
  select coalesce(array_agg(distinct btrim(t)), '{}'::text[]) into v_apres.tags_indispensables
    from unnest(coalesce(v_apres.tags_indispensables, '{}'::text[])) as t
   where nullif(btrim(t), '') is not null;
  select coalesce(array_agg(distinct btrim(t)), '{}'::text[]) into v_apres.tags_eliminatoires
    from unnest(coalesce(v_apres.tags_eliminatoires, '{}'::text[])) as t
   where nullif(btrim(t), '') is not null;

  v_apres.vente_prealable := coalesce(v_apres.vente_prealable, false);
  v_apres.reveil_a_la_main := coalesce(v_apres.reveil_a_la_main, false);
  v_apres.notes := nullif(btrim(left(coalesce(v_apres.notes, ''), 4000)), '');
  v_apres.motivation := nullif(btrim(left(coalesce(v_apres.motivation, ''), 1000)), '');
  v_apres.decideurs := nullif(btrim(left(coalesce(v_apres.decideurs, ''), 200)), '');
  v_apres.creneaux := nullif(btrim(left(coalesce(v_apres.creneaux, ''), 200)), '');
  v_apres.bien_a_vendre := nullif(btrim(left(coalesce(v_apres.bien_a_vendre, ''), 300)), '');
  v_apres.langue := nullif(btrim(left(coalesce(v_apres.langue, ''), 8)), '');

  if v_apres.budget_min_cents is not null and v_apres.budget_max_cents is not null
     and v_apres.budget_max_cents < v_apres.budget_min_cents then
    raise exception 'le budget maximal doit être supérieur au budget minimal' using errcode = '22023';
  end if;
  if v_apres.horizon_date is not null and v_apres.horizon_date < current_date - interval '10 years' then
    raise exception 'date cible invalide' using errcode = '22023';
  end if;

  -- 5. L'HORIZON SE DATE AU MOMENT OÙ IL EST DIT. Sans cela, une tranche
  --    posée il y a un an se lirait comme posée aujourd'hui, et le vivier ne
  --    remonterait jamais.
  if v_apres.horizon_tranche is null then
    v_apres.horizon_pose_le := null;
  elsif v_horizon_touche
        and (v_avant.horizon_tranche is distinct from v_apres.horizon_tranche
             or v_avant.horizon_pose_le is null) then
    v_apres.horizon_pose_le := current_date;
  end if;

  -- 6. L'échéance de réveil : posée à la main, ou recalculée quand l'horizon
  --    bouge. Une échéance choisie par un humain n'est jamais écrasée par le
  --    calcul tant que l'horizon ne change pas.
  if v_reveil_force then
    v_apres.reveil_a_la_main := v_apres.reveil_le is not null;
  elsif v_horizon_touche or not coalesce(v_avant.reveil_a_la_main, false) then
    v_apres.reveil_le := public.crm_reveil_echeance(
      v_apres.horizon_tranche, v_apres.horizon_pose_le, v_apres.horizon_date);
    v_apres.reveil_a_la_main := false;
  end if;

  update public.buyer_search_criteria set
    property_types = v_apres.property_types,
    locations = v_apres.locations,
    zones_exclues = v_apres.zones_exclues,
    rayon_km = v_apres.rayon_km,
    budget_min_cents = v_apres.budget_min_cents,
    budget_max_cents = v_apres.budget_max_cents,
    budget_source = v_apres.budget_source,
    purchase_horizon = v_apres.purchase_horizon,
    financing = v_apres.financing,
    vente_prealable = v_apres.vente_prealable,
    bien_a_vendre = v_apres.bien_a_vendre,
    project_nature = v_apres.project_nature,
    neuf_ou_ancien = v_apres.neuf_ou_ancien,
    decision_mode = v_apres.decision_mode,
    horizon_tranche = v_apres.horizon_tranche,
    horizon_pose_le = v_apres.horizon_pose_le,
    horizon_date = v_apres.horizon_date,
    reveil_le = v_apres.reveil_le,
    reveil_a_la_main = v_apres.reveil_a_la_main,
    tags_indispensables = v_apres.tags_indispensables,
    tags_eliminatoires = v_apres.tags_eliminatoires,
    surface_min_m2 = v_apres.surface_min_m2,
    terrain_min_m2 = v_apres.terrain_min_m2,
    chambres_min = v_apres.chambres_min,
    stationnements_min = v_apres.stationnements_min,
    motivation = v_apres.motivation,
    decideurs = v_apres.decideurs,
    langue = v_apres.langue,
    canal_prefere = v_apres.canal_prefere,
    creneaux = v_apres.creneaux,
    notes = v_apres.notes,
    source = 'humain',
    updated_by = v_uid
  where buyer_profile_id = p_buyer_profile_id;

  -- 7. La provenance, un groupe à la fois.
  foreach v_groupe in array v_groupes loop
    v_apercu := case v_groupe
      when 'zones' then concat_ws(' ',
        nullif(array_to_string(v_apres.locations, ', '), ''),
        case when coalesce(array_length(v_apres.zones_exclues, 1), 0) > 0
             then '(hors ' || array_to_string(v_apres.zones_exclues, ', ') || ')' else null end)
      when 'types' then nullif(array_to_string(v_apres.property_types, ', '), '')
      when 'usage' then concat_ws(', ', v_apres.project_nature, v_apres.neuf_ou_ancien)
      when 'budget' then concat_ws(' – ',
        (v_apres.budget_min_cents / 100)::text, (v_apres.budget_max_cents / 100)::text)
      when 'financement' then concat_ws(', ', v_apres.financing,
        case when v_apres.vente_prealable then 'vente préalable' else null end)
      when 'horizon' then concat_ws(', ', v_apres.horizon_tranche, v_apres.horizon_date::text)
      when 'indispensables' then nullif(array_to_string(v_apres.tags_indispensables, ', '), '')
      when 'eliminatoires' then nullif(array_to_string(v_apres.tags_eliminatoires, ', '), '')
      when 'minimums' then concat_ws(', ',
        case when v_apres.surface_min_m2 is not null then v_apres.surface_min_m2 || ' m²' else null end,
        case when v_apres.chambres_min is not null then v_apres.chambres_min || ' ch.' else null end)
      when 'contexte' then concat_ws(', ', v_apres.canal_prefere, v_apres.decideurs)
      when 'notes' then left(coalesce(v_apres.notes, ''), 200)
      else null
    end;
    v_apercu := nullif(btrim(left(coalesce(v_apercu, ''), 400)), '');

    insert into public.buyer_criteria_sources
      (buyer_profile_id, champ, origine, apercu, renseigne_le, renseigne_par, valide_le, valide_par)
    values (p_buyer_profile_id, v_groupe, p_origine, v_apercu, now(), v_uid,
            case when p_origine = 'ia' then null else now() end,
            case when p_origine = 'ia' then null else v_uid end)
    on conflict (buyer_profile_id, champ) do update set
      origine = excluded.origine,
      apercu = excluded.apercu,
      renseigne_le = excluded.renseigne_le,
      renseigne_par = excluded.renseigne_par,
      valide_le = excluded.valide_le,
      valide_par = excluded.valide_par;
  end loop;

  insert into public.audit_events (actor_user_id, entity_type, entity_id, event_type, old_value, new_value)
  values (v_uid, 'buyer_profile', p_buyer_profile_id, 'acquereur_criteres',
          jsonb_build_object('source', v_avant.source),
          jsonb_build_object('champs', to_jsonb(v_groupes), 'origine', p_origine));

  -- L'horizon a sa propre trace : c'est lui qui déclenche les relances, et on
  -- doit pouvoir répondre à « pourquoi ce dossier est remonté en juin ».
  if v_avant.horizon_tranche is distinct from v_apres.horizon_tranche
     or v_avant.horizon_date is distinct from v_apres.horizon_date
     or v_avant.reveil_le is distinct from v_apres.reveil_le then
    insert into public.audit_events (actor_user_id, entity_type, entity_id, event_type, old_value, new_value)
    values (v_uid, 'buyer_profile', p_buyer_profile_id, 'acquereur_horizon',
            jsonb_build_object('tranche', v_avant.horizon_tranche, 'date_cible', v_avant.horizon_date,
                               'reveil_le', v_avant.reveil_le),
            jsonb_build_object('tranche', v_apres.horizon_tranche, 'date_cible', v_apres.horizon_date,
                               'pose_le', v_apres.horizon_pose_le, 'reveil_le', v_apres.reveil_le));
  end if;

  return jsonb_build_object('ok', true, 'champs', to_jsonb(v_groupes),
                            'reveil_le', v_apres.reveil_le,
                            'horizon_pose_le', v_apres.horizon_pose_le);
end;
$fn$;

-- ------------------------------------------- 5. La tâche de relance à l'échéance
-- « Création automatique d'une tâche de relance à l'échéance. »
--
-- Elle est créée à la DEMANDE (depuis l'écran « À réveiller », ligne par ligne
-- ou en lot) et non par une horloge : le dépôt n'a qu'un seul travail planifié
-- et il appartient à Make. Une tâche posée depuis l'écran est visible dans la
-- seconde, par la personne qui l'a posée, et rejoue la mécanique de retard
-- déjà en place. On n'invente pas un second ordonnanceur pour ça.
--
-- Idempotente : deux clics, un seul rappel. Le titre est la clé de
-- reconnaissance, d'où son caractère figé.
create or replace function public.crm_buyer_reveil_tache(
  p_buyer_profile_id uuid,
  p_assignee uuid default null)
returns jsonb language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_uid uuid := auth.uid();
  v_reveil date;
  v_tache uuid;
  v_titre constant text := 'Relancer, son horizon d''achat arrive';
  v_assignee uuid;
begin
  if v_uid is null then raise exception 'authentification requise' using errcode = '28000'; end if;
  if not public.crm_buyer_can_operate(p_buyer_profile_id) then
    raise exception 'droits insuffisants sur ce dossier acquéreur' using errcode = '42501';
  end if;

  select c.reveil_le into v_reveil from public.buyer_search_criteria c
   where c.buyer_profile_id = p_buyer_profile_id;
  if v_reveil is null then
    raise exception 'ce dossier n''a pas d''échéance de réveil' using errcode = '22023';
  end if;

  select t.id into v_tache from public.tasks t
   where t.buyer_profile_id = p_buyer_profile_id
     and t.status = 'a_faire'
     and t.kind = 'rappel'
     and t.title = v_titre
   limit 1;
  if v_tache is not null then
    return jsonb_build_object('ok', true, 'inchange', true, 'tache_id', v_tache);
  end if;

  -- Au responsable du dossier s'il y en a un, à celui qui clique sinon : une
  -- tâche sans propriétaire n'est la tâche de personne.
  v_assignee := p_assignee;
  if v_assignee is null then
    select a.user_id into v_assignee from public.buyer_assignments a
     where a.buyer_profile_id = p_buyer_profile_id and a.released_at is null
     order by a.created_at asc limit 1;
  end if;
  v_assignee := coalesce(v_assignee, v_uid);

  insert into public.tasks
    (opportunity_id, author_user_id, assignee_user_id, title, kind, status, due_at, buyer_profile_id)
  values (null, v_uid, v_assignee, v_titre, 'rappel', 'a_faire',
          (v_reveil::timestamp + interval '9 hours') at time zone 'Europe/Paris',
          p_buyer_profile_id)
  returning id into v_tache;

  insert into public.audit_events (actor_user_id, entity_type, entity_id, event_type, new_value)
  values (v_uid, 'buyer_profile', p_buyer_profile_id, 'acquereur_reveil',
          jsonb_build_object('reveil_le', v_reveil, 'tache_id', v_tache, 'assignee', v_assignee));

  return jsonb_build_object('ok', true, 'inchange', false, 'tache_id', v_tache,
                            'reveil_le', v_reveil);
end;
$fn$;

-- ------------------------------------------------------------------- Droits
-- Supabase accorde `EXECUTE` par défaut aux rôles du schéma `public` : révoquer
-- `public` ne suffit pas, il faut nommer `anon` (constaté le 10/11 et le 16/12).
revoke all on function public.crm_tag_recherche_ajouter(text, text) from public;
revoke all on function public.crm_tag_recherche_ajouter(text, text) from anon;
grant execute on function public.crm_tag_recherche_ajouter(text, text) to authenticated, service_role;

revoke all on function public.crm_buyer_criteres_enregistrer(uuid, jsonb, text) from public;
revoke all on function public.crm_buyer_criteres_enregistrer(uuid, jsonb, text) from anon;
grant execute on function public.crm_buyer_criteres_enregistrer(uuid, jsonb, text) to authenticated, service_role;

revoke all on function public.crm_buyer_reveil_tache(uuid, uuid) from public;
revoke all on function public.crm_buyer_reveil_tache(uuid, uuid) from anon;
grant execute on function public.crm_buyer_reveil_tache(uuid, uuid) to authenticated, service_role;
