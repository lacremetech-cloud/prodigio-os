-- Confier un acquereur a un partenaire, noter ce qu'il en a fait, se tromper.
--
-- Trois gestes, trois fonctions, la MEME porte que le changement d'etape :
-- `crm_buyer_can_operate`. Qui peut traiter un dossier peut le confier a un
-- partenaire -- c'est la regle posee le 23/10 pour l'affectation entre
-- collegues, et il n'y a pas de raison qu'elle change ici.

-- --------------------------------------------------------------------------
-- UNE SEULE ECHELLE DE STADES, et les fonctions l'interrogent.
--
-- La liste des etapes du pipeline avait ete recopiee dans quatre fonctions ; en
-- ajouter une n'en avait mis a jour qu'une seule, et l'ecran refusait ce que le
-- glisser-deposer acceptait. On ne refait pas cette erreur : l'echelle vit ici,
-- dans l'ordre, et le cote navigateur la relit depuis cette migration meme (un
-- test compare les deux listes).
-- --------------------------------------------------------------------------
create or replace function public.crm_transmission_stades()
returns text[]
language sql
immutable
set search_path to 'public', 'pg_temp'
as $function$
  -- L'ORDRE EST CELUI DE L'AVANCEMENT, du moins avance au plus avance.
  -- `sans_suite` est HORS echelle : c'est une sortie, pas un progres. Il est
  -- place en dernier pour que la liste reste la liste complete des valeurs, et
  -- `crm_transmission_rang` lui rend -1.
  select array[
    'transmis',
    'rappele',
    'rdv',
    'visite',
    'vente',
    'sans_suite'
  ];
$function$;

comment on function public.crm_transmission_stades() is
  'Les retours possibles d''un partenaire, dans l''ordre de l''avancement (sans_suite excepte : c''est une sortie). Seule source de verite cote base : ne pas recopier cette liste ailleurs.';

grant execute on function public.crm_transmission_stades() to authenticated, service_role;

create or replace function public.crm_transmission_rang(p_retour text)
returns int
language sql
immutable
set search_path to 'public', 'pg_temp'
as $function$
  -- Le rang sert a refuser un RECUL : la colonne garde le stade le plus avance
  -- atteint. `sans_suite` vaut -1, donc il ne peut jamais etre pose par cette
  -- comparaison -- il se pose explicitement, et il ferme la transmission.
  select case p_retour
    when 'transmis'   then 0
    when 'rappele'    then 1
    when 'rdv'        then 2
    when 'visite'     then 3
    when 'vente'      then 4
    when 'sans_suite' then -1
    else -1
  end;
$function$;

grant execute on function public.crm_transmission_rang(text) to authenticated, service_role;

-- --------------------------------------------------------------------------
-- TRANSMETTRE.
-- --------------------------------------------------------------------------
create or replace function public.crm_buyer_transmettre(
  p_buyer_profile_id  uuid,
  p_organization_id   uuid,
  p_motif             text,
  p_buyer_interest_id uuid default null,
  p_relance_le        date default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid         uuid := auth.uid();
  v_contact_id  uuid;
  v_property_id uuid;
  v_partenaire  text;
  v_consent     text;
  v_id          uuid;
  v_ouverte     uuid;
begin
  if v_uid is null then
    raise exception 'authentification requise' using errcode = '28000';
  end if;

  select bp.contact_id into v_contact_id
    from public.buyer_profiles bp
   where bp.id = p_buyer_profile_id;

  if not found then
    raise exception 'dossier introuvable' using errcode = '22023';
  end if;

  if not public.crm_buyer_can_operate(p_buyer_profile_id) then
    raise exception 'droits insuffisants sur ce dossier acquereur' using errcode = '42501';
  end if;

  if length(btrim(coalesce(p_motif, ''))) = 0 then
    raise exception 'motif de transmission requis' using errcode = '22023';
  end if;

  -- La demande doit appartenir a la personne : transmettre « Richoux sur Les
  -- Airelles » en pointant la demande de quelqu'un d'autre ecrirait un fait
  -- faux, et le partenaire appellerait la mauvaise personne.
  if p_buyer_interest_id is not null then
    select bi.property_id into v_property_id
      from public.buyer_interests bi
     where bi.id = p_buyer_interest_id
       and bi.buyer_profile_id = p_buyer_profile_id;
    if not found then
      raise exception 'demande introuvable pour ce dossier' using errcode = '22023';
    end if;
  end if;

  -- DOUBLE CLIC, DOUBLE ENVOI. Une transmission deja ouverte chez le meme
  -- partenaire, sur le meme bien, n'a pas a etre reposee : le partenaire n'a
  -- rien recu de neuf, et le compteur « transmis » compterait deux fois.
  select t.id into v_ouverte
    from public.buyer_transmissions t
   where t.buyer_profile_id = p_buyer_profile_id
     and t.organization_id = p_organization_id
     and t.buyer_interest_id is not distinct from p_buyer_interest_id
     and t.annule_le is null
     and t.retour not in ('vente', 'sans_suite')
   limit 1;

  if v_ouverte is not null then
    raise exception 'transmission deja ouverte chez ce partenaire pour ce bien'
      using errcode = '23505';
  end if;

  insert into public.buyer_transmissions
    (buyer_profile_id, buyer_interest_id, property_id, organization_id,
     transmis_par, motif, relance_le)
  values
    (p_buyer_profile_id, p_buyer_interest_id, v_property_id, p_organization_id,
     v_uid, btrim(p_motif), p_relance_le)
  returning id into v_id;

  select o.name into v_partenaire from public.organizations o where o.id = p_organization_id;

  -- LA TRACE RGPD, MEME SANS VERROU. Transmettre des coordonnees a un tiers est
  -- un traitement : il se trace, avec son destinataire nomme. Le choix ecrit est
  -- le choix REEL -- `non_demande` tant que la question n'est pas posee dans le
  -- formulaire. Conserver la preuve ne vaut pas conformite (CLAUDE.md § 4).
  select pr.choice into v_consent
    from public.privacy_records pr
   where pr.contact_id = v_contact_id
     and pr.purpose = 'transmission_partenaire'
     and pr.choice = 'accorde'
   order by pr.occurred_at desc
   limit 1;

  insert into public.privacy_records
    (contact_id, buyer_profile_id, buyer_interest_id, purpose, legal_basis,
     recipients, authorized_channels, choice, choice_source, proof)
  values
    (v_contact_id, p_buyer_profile_id, p_buyer_interest_id,
     'transmission_partenaire', 'a_valider_juridiquement',
     coalesce(v_partenaire, p_organization_id::text), '{}',
     coalesce(v_consent, 'non_demande'), 'crm_transmission_partenaire',
     jsonb_build_object('transmission_id', v_id, 'transmis_par', v_uid));

  insert into public.audit_events
    (actor_user_id, entity_type, entity_id, event_type, new_value)
  values
    (v_uid, 'buyer_transmission', v_id, 'acquereur_transmission',
     jsonb_build_object('buyer_profile_id', p_buyer_profile_id,
                        'buyer_interest_id', p_buyer_interest_id,
                        'organization_id', p_organization_id,
                        'relance_le', p_relance_le,
                        'consentement', coalesce(v_consent, 'non_demande')));

  return jsonb_build_object('ok', true, 'id', v_id,
                            'consentement', coalesce(v_consent, 'non_demande'));
end;
$function$;

revoke all on function public.crm_buyer_transmettre(uuid, uuid, text, uuid, date) from public;
revoke all on function public.crm_buyer_transmettre(uuid, uuid, text, uuid, date) from anon;
grant execute on function public.crm_buyer_transmettre(uuid, uuid, text, uuid, date)
  to authenticated, service_role;

-- --------------------------------------------------------------------------
-- NOTER LE RETOUR DU PARTENAIRE.
-- --------------------------------------------------------------------------
create or replace function public.crm_buyer_transmission_retour(
  p_transmission_id uuid,
  p_retour          text,
  p_note            text default null,
  p_relance_le      date default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid     uuid := auth.uid();
  v_profile uuid;
  v_ancien  text;
begin
  if v_uid is null then
    raise exception 'authentification requise' using errcode = '28000';
  end if;

  select t.buyer_profile_id, t.retour into v_profile, v_ancien
    from public.buyer_transmissions t
   where t.id = p_transmission_id
     and t.annule_le is null;

  if not found then
    raise exception 'transmission introuvable' using errcode = '22023';
  end if;

  if not public.crm_buyer_can_operate(v_profile) then
    raise exception 'droits insuffisants sur ce dossier acquereur' using errcode = '42501';
  end if;

  if not (p_retour = any (public.crm_transmission_stades())) then
    raise exception 'retour inconnu : %', p_retour using errcode = '22023';
  end if;

  -- ON NE RECULE PAS. La colonne garde le stade le PLUS AVANCE atteint : noter
  -- « rappele » apres une visite effacerait la visite des compteurs, et la
  -- preuve qu'on apporte au partenaire deviendrait fausse. `sans_suite`, lui,
  -- se pose a tout moment : c'est une sortie, pas un recul.
  if p_retour <> 'sans_suite'
     and public.crm_transmission_rang(p_retour) <= public.crm_transmission_rang(v_ancien) then
    return jsonb_build_object('ok', true, 'inchange', true, 'retour', v_ancien);
  end if;

  update public.buyer_transmissions
     set retour      = p_retour,
         retour_le   = now(),
         retour_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), retour_note),
         relance_le  = case when p_relance_le is not null then p_relance_le else relance_le end
   where id = p_transmission_id;

  insert into public.audit_events
    (actor_user_id, entity_type, entity_id, event_type, old_value, new_value)
  values
    (v_uid, 'buyer_transmission', p_transmission_id, 'acquereur_transmission_retour',
     jsonb_build_object('retour', v_ancien),
     jsonb_build_object('retour', p_retour, 'relance_le', p_relance_le));

  return jsonb_build_object('ok', true, 'retour', p_retour);
end;
$function$;

revoke all on function public.crm_buyer_transmission_retour(uuid, text, text, date) from public;
revoke all on function public.crm_buyer_transmission_retour(uuid, text, text, date) from anon;
grant execute on function public.crm_buyer_transmission_retour(uuid, text, text, date)
  to authenticated, service_role;

-- --------------------------------------------------------------------------
-- ANNULER UNE TRANSMISSION POSEE PAR ERREUR.
--
-- On marque, on ne supprime pas : la ligne reste, avec son motif d'annulation,
-- et sort des compteurs. Supprimer effacerait le fait que les coordonnees ont
-- circule -- ce qui est precisement ce que la trace sert a retenir.
-- --------------------------------------------------------------------------
create or replace function public.crm_buyer_transmission_annuler(
  p_transmission_id uuid,
  p_motif           text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid     uuid := auth.uid();
  v_profile uuid;
begin
  if v_uid is null then
    raise exception 'authentification requise' using errcode = '28000';
  end if;

  if length(btrim(coalesce(p_motif, ''))) = 0 then
    raise exception 'motif d''annulation requis' using errcode = '22023';
  end if;

  select t.buyer_profile_id into v_profile
    from public.buyer_transmissions t
   where t.id = p_transmission_id
     and t.annule_le is null;

  if not found then
    raise exception 'transmission introuvable' using errcode = '22023';
  end if;

  if not public.crm_buyer_can_operate(v_profile) then
    raise exception 'droits insuffisants sur ce dossier acquereur' using errcode = '42501';
  end if;

  update public.buyer_transmissions
     set annule_le    = now(),
         annule_par   = v_uid,
         annule_motif = btrim(p_motif)
   where id = p_transmission_id;

  insert into public.audit_events
    (actor_user_id, entity_type, entity_id, event_type, new_value)
  values
    (v_uid, 'buyer_transmission', p_transmission_id, 'acquereur_transmission_annulee',
     jsonb_build_object('buyer_profile_id', v_profile));

  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.crm_buyer_transmission_annuler(uuid, text) from public;
revoke all on function public.crm_buyer_transmission_annuler(uuid, text) from anon;
grant execute on function public.crm_buyer_transmission_annuler(uuid, text)
  to authenticated, service_role;
