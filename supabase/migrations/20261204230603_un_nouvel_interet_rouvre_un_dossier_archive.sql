-- ---------------------------------------------------------------------------
-- UN NOUVEL INTÉRÊT ROUVRE UN DOSSIER ARCHIVÉ
--
-- LE DÉFAUT, MESURÉ. `loadBuyerList` écarte les dossiers archivés
-- (`.is("archive_le", null)`) — une règle juste : un faux numéro ou un test
-- n'a rien à faire dans la boîte de réception. Mais `buyer_attach_interest`
-- met `last_interest_at` à jour SANS JAMAIS lever l'archivage.
--
-- Conséquence : un acquéreur archivé qui revient, sur le même bien ou sur un
-- autre, disparaît de toutes les listes. La fiche du bien le compte —
-- « DEMANDES 1 » — et la boîte de réception affiche zéro. Le lead est perdu
-- sans que personne ne soit prévenu.
--
-- Constaté sur Parc Ducup : demande du 4 décembre 2026 à 22 h 28, profil
-- archivé le 29 octobre, `last_interest_at` bien à jour au 4 décembre, et
-- zéro ligne dans la liste. Les compteurs de la barre de projets
-- (442 + 227 + 21 = 690) ne comptaient aucun des dossiers archivés.
--
-- POURQUOI UN DÉCLENCHEUR et non une réécriture de `buyer_attach_interest` :
-- la fonction fait quatre-vingts lignes, et surtout TOUTES les routes
-- d'attachement doivent rouvrir le dossier — pas seulement celle-là.
--
-- LA RÈGLE MÉTIER. Archiver veut dire « ce dossier est clos ». Une nouvelle
-- manifestation d'intérêt le rouvre : c'est la définition même d'un dossier
-- clos qui ne l'est plus. Si le dossier était archivé parce que le numéro
-- était faux, le commercial le réarchivera en un clic — ce qui est très
-- préférable à un lead muet.
-- ---------------------------------------------------------------------------

create or replace function public.buyer_rouvrir_si_archive()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_archive timestamptz;
begin
  if new.buyer_profile_id is null then
    return new;
  end if;

  select archive_le into v_archive
    from public.buyer_profiles where id = new.buyer_profile_id;

  if v_archive is null then
    return new;
  end if;

  update public.buyer_profiles
     set archive_le = null, archive_par = null, archive_motif = null,
         updated_at = now()
   where id = new.buyer_profile_id;

  -- Le journal dit POURQUOI : ce n'est pas un commercial qui a désarchivé,
  -- c'est une nouvelle demande. `actor_user_id` reste nul, comme pour toute
  -- écriture venue du formulaire public.
  insert into public.audit_events
    (actor_user_id, entity_type, entity_id, event_type, old_value, new_value)
  values
    (null, 'buyer_profile', new.buyer_profile_id, 'acquereur_desarchive',
     jsonb_build_object('archive_le', v_archive),
     jsonb_build_object('motif', 'nouvel_interet', 'interest_id', new.id,
                        'property_id', new.property_id));

  return new;
end;
$$;

drop trigger if exists buyer_interests_rouvrir_dossier on public.buyer_interests;
create trigger buyer_interests_rouvrir_dossier
  after insert or update of buyer_profile_id on public.buyer_interests
  for each row
  execute function public.buyer_rouvrir_si_archive();

comment on function public.buyer_rouvrir_si_archive() is
  'Lève l''archivage d''un dossier acquéreur dès qu''un intérêt lui est rattaché. Sans cela, un acquéreur archivé qui revient sur un autre bien n''apparaît dans aucune liste, alors que la fiche du bien le compte.';

-- ---------------------------------------------------------------------------
-- RÉPARATION DE L'EXISTANT
--
-- Les dossiers archivés ayant reçu un intérêt APRÈS leur archivage étaient
-- déjà invisibles, et le resteraient : le déclencheur ne vaut que pour les
-- demandes à venir. On les rouvre, en journalisant chacun.
--
-- Le filtre est volontairement étroit : SEULS les dossiers dont le dernier
-- intérêt est postérieur à l'archivage. Un dossier archivé qui n'a rien reçu
-- depuis reste archivé — c'est le cas normal, et il n'y a aucune raison d'y
-- toucher.
-- ---------------------------------------------------------------------------

insert into public.audit_events
  (actor_user_id, entity_type, entity_id, event_type, old_value, new_value)
select null, 'buyer_profile', bp.id, 'acquereur_desarchive',
       jsonb_build_object('archive_le', bp.archive_le),
       jsonb_build_object(
         'motif', 'nouvel_interet_retroactif',
         'dernier_interet', (select max(bi.created_at) from public.buyer_interests bi
                              where bi.buyer_profile_id = bp.id))
  from public.buyer_profiles bp
 where bp.archive_le is not null
   and (select max(bi.created_at) from public.buyer_interests bi
         where bi.buyer_profile_id = bp.id) > bp.archive_le;

update public.buyer_profiles bp
   set archive_le = null, archive_par = null, archive_motif = null, updated_at = now()
 where bp.archive_le is not null
   and (select max(bi.created_at) from public.buyer_interests bi
         where bi.buyer_profile_id = bp.id) > bp.archive_le;
