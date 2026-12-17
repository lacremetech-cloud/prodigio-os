-- LE FREIN ENTRE DANS LA FICHE, PAR LA PORTE QUI EXISTE DÉJÀ.
--
-- Aucune nouvelle fonction d'écriture. `crm_buyer_criteres_enregistrer` écrit
-- déjà la fiche de recherche par petites touches, vérifie les droits, trace la
-- provenance champ par champ et journalise : lui ajouter une clé coûte trois
-- lignes, lui ajouter un jumeau coûterait un second chemin à tenir à jour, et
-- c'est précisément la faute que ce CRM a déjà payée deux fois (deux listes
-- d'étapes, deux panneaux de qualification).
--
-- CE QUI CHANGE, ET RIEN D'AUTRE :
--   1. `crm_criteres_champs()` connaît le groupe « frein », pour que la
--      provenance s'affiche comme celle des autres champs.
--   2. `crm_buyer_criteres_enregistrer` accepte la clé `frein` : liste
--      blanche, normalisation, écriture, aperçu de provenance.
--
-- La signature ne bouge pas : `create or replace` préserve les droits déjà
-- accordés, et aucun appel existant n'est à reprendre.

-- --------------------------------------- 1. Le frein est un champ comme un autre
create or replace function public.crm_criteres_champs()
returns text[] language sql immutable
set search_path to 'public', 'pg_temp'
as $fn$
  select array['zones','types','usage','budget','financement','horizon',
               'indispensables','eliminatoires','minimums','contexte','notes',
               'frein']::text[];
$fn$;

-- ------------------------------------------- 2. L'écriture accepte la clé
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
      when 'frein' then 'frein'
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

  -- LE FREIN : vide = non renseigné, et une valeur inconnue se refuse ICI.
  -- La contrainte de table dit non elle aussi, mais elle le dit en anglais et
  -- en nommant une contrainte ; celui qui lit le message est un commercial.
  v_apres.frein := nullif(btrim(coalesce(v_apres.frein, '')), '');
  if v_apres.frein is not null and not (v_apres.frein = any (public.crm_freins())) then
    raise exception 'frein inconnu : %', v_apres.frein using errcode = '22023';
  end if;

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
    frein = v_apres.frein,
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
      when 'frein' then v_apres.frein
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
