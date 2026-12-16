-- UN CRITÈRE A UNE IDENTITÉ, PARCE QUE LE JOURNAL EN EXIGE UNE.
--
-- Défaut trouvé avant la mise en ligne, en relisant le schéma plutôt que le
-- code : `audit_events.entity_id` est `uuid NOT NULL`. `crm_tag_recherche_ajouter`
-- y écrivait `null` — la fonction aurait échoué au PREMIER critère ajouté
-- depuis un appel, avec un message incompréhensible pour le commercial, et la
-- seule issue aurait été de retaper l'information en texte libre, c'est-à-dire
-- de perdre exactement ce que cette étape sert à capturer.
--
-- Le slug reste la clé métier : c'est lui qui joindra un bien et une recherche,
-- et c'est lui qu'on lit. L'identifiant technique ne sert qu'au journal, qui
-- ne sait désigner une entité que par un `uuid`.
alter table public.search_tags
  add column if not exists id uuid not null default gen_random_uuid();

create unique index if not exists search_tags_id_key on public.search_tags (id);

-- Même fonction, trois lignes de plus : le `returning` récupère l'identifiant
-- et le journal reçoit enfin quelque chose à désigner.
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
  v_id uuid;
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
    -- Rien n'est écrit, donc rien n'est journalisé.
    return jsonb_build_object('ok', true, 'slug', v_existant.slug,
                              'label', v_existant.label, 'existait', true);
  end if;

  insert into public.search_tags (slug, label, famille, created_by)
  values (v_slug, v_label, v_famille, v_uid)
  returning id into v_id;

  insert into public.audit_events (actor_user_id, entity_type, entity_id, event_type, new_value)
  values (v_uid, 'search_tag', v_id, 'tag_recherche_cree',
          jsonb_build_object('slug', v_slug, 'label', v_label, 'famille', v_famille));

  return jsonb_build_object('ok', true, 'slug', v_slug, 'label', v_label, 'existait', false);
end;
$fn$;

revoke all on function public.crm_tag_recherche_ajouter(text, text) from public;
revoke all on function public.crm_tag_recherche_ajouter(text, text) from anon;
grant execute on function public.crm_tag_recherche_ajouter(text, text) to authenticated, service_role;
