/*
 * QUI VOIT LES COORDONNÉES, ET DEPUIS QUAND.
 *
 * Suite de la colonne `coordonnees_masquees_depuis_le`. Trois fonctions et une
 * quatrième réécrite, toutes construites sur une seule question :
 *
 *   « ce dossier est-il antérieur à MA bascule ? »
 *
 * CE QU'ELLES CHANGENT POUR CEUX QUI N'ONT PAS DE DATE — c'est-à-dire tout le
 * monde sauf la personne visée : rien. `crm_dossier_hors_masquage` rend `true`
 * sans même lire `buyer_profiles` quand la date est nulle, et les deux
 * fonctions qui s'en servent retrouvent mot pour mot leur comportement actuel.
 *
 * LA LECTURE ET L'ÉCRITURE SONT TRAITÉES ENSEMBLE, ET C'EST VOULU.
 *
 * Masquer un numéro à l'écran sans fermer l'écriture laisserait une faille
 * bête : une note libre, un compte rendu d'appel, et le numéro revient en clair
 * dans un champ que personne ne masque. Sur un dossier masqué, le membre est
 * donc aussi en LECTURE SEULE. Cela règle du même coup la deuxième raison, plus
 * terre à terre : deux personnes qui travaillent le même contact sans le savoir.
 *
 * Le verrou d'écriture tient en UN endroit. `crm_buyer_can_operate` est le point
 * de passage de dix-neuf fonctions d'écriture du CRM acquéreurs (note, appel,
 * stade, tâche, visite, affectation…). Y poser la condition les couvre toutes,
 * sans en modifier aucune — et sans qu'une vingtième, écrite demain, puisse
 * passer à côté.
 */

/* -----------------------------------------------------------------------
   MA DATE DE BASCULE.

   `min` sur les dates NON NULLES : un compte portant plusieurs adhésions
   actives retient la plus stricte. C'est le sens de marche habituel du CRM —
   la porte se ferme, elle ne s'ouvre pas.
   ----------------------------------------------------------------------- */
create or replace function public.crm_coordonnees_masquees_depuis()
returns date
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select min(m.coordonnees_masquees_depuis_le)
  from public.organization_memberships m
  where m.user_id = auth.uid()
    and m.status = 'actif'
    and m.coordonnees_masquees_depuis_le is not null;
$function$;

comment on function public.crm_coordonnees_masquees_depuis() is
  'Jour de bascule du masquage des coordonnées pour l''utilisateur courant, ou NULL s''il n''en a pas. Plusieurs adhésions actives : la date la plus stricte.';

/* -----------------------------------------------------------------------
   CE DOSSIER EST-IL ANTÉRIEUR À MA BASCULE ?

   Le jour se lit à l'heure de Paris, convention de tout le CRM : un lead
   déposé à 00 h 30 appartient au jour que l'équipe a vécu, pas à celui d'UTC.

   Comparaison STRICTE (`<`) : un dossier créé LE jour de la bascule est déjà
   un « nouveau lead ». La bascule prend effet le jour même, pas le lendemain.

   Dossier introuvable alors qu'une date est posée : `false`. Refuser un dossier
   qui n'existe pas ne coûte rien ; l'autoriser ouvrirait une porte sur un
   identifiant inventé.
   ----------------------------------------------------------------------- */
create or replace function public.crm_dossier_hors_masquage(p_buyer_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select public.crm_coordonnees_masquees_depuis() is null
      or exists (
        select 1
        from public.buyer_profiles bp
        where bp.id = p_buyer_profile_id
          and (bp.created_at at time zone 'Europe/Paris')::date
              < public.crm_coordonnees_masquees_depuis()
      );
$function$;

comment on function public.crm_dossier_hors_masquage(uuid) is
  'Vrai si ce dossier échappe au masquage pour l''utilisateur courant : soit il n''a pas de date de bascule, soit le dossier a été créé avant (jour de Paris, comparaison stricte).';

/* -----------------------------------------------------------------------
   LES COORDONNÉES DE CE DOSSIER, POUR MOI.

   Le rôle d'abord, la date ensuite. `crm_can_view_contact_details()` reste
   inchangée et reste l'autorité sur le rôle : cette fonction ne fait que lui
   ajouter la frontière du temps.
   ----------------------------------------------------------------------- */
create or replace function public.crm_coordonnees_visibles_dossier(p_buyer_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select public.crm_can_view_contact_details()
     and public.crm_dossier_hors_masquage(p_buyer_profile_id);
$function$;

comment on function public.crm_coordonnees_visibles_dossier(uuid) is
  'Vrai si l''utilisateur courant peut voir les coordonnées de CE dossier : son rôle l''y autorise ET le dossier est antérieur à sa date de bascule.';

/* -----------------------------------------------------------------------
   LE VERROU D'ÉCRITURE.

   Seule la condition finale est nouvelle. Le reste est repris mot pour mot de
   la version précédente, pour que la relecture porte sur ce qui change.
   ----------------------------------------------------------------------- */
create or replace function public.crm_buyer_can_operate(p_buyer_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select (
           public.crm_is_operator()
           or public.crm_buyer_profile_access(p_buyer_profile_id)
         )
     and public.crm_dossier_hors_masquage(p_buyer_profile_id);
$function$;

comment on function public.crm_buyer_can_operate(uuid) is
  'Peut écrire sur ce dossier acquéreur : opérateur ou accès par le bien, ET dossier antérieur à sa date de bascule du masquage. Point de passage des écritures du CRM acquéreurs.';

/* -----------------------------------------------------------------------
   LA SESSION PORTE LA DATE.

   Les écrans ont déjà la session sous la main ; y ajouter la date évite un
   aller-retour par page et garantit qu'aucun écran ne l'oublie. Le type de
   retour change, donc la fonction est supprimée puis recréée — atomique, la
   migration étant une transaction.
   ----------------------------------------------------------------------- */
drop function if exists public.crm_session_bootstrap();

create or replace function public.crm_session_bootstrap()
returns table(roles text[], avatar_url text, coordonnees_masquees_depuis_le date)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select
    coalesce(array_agg(m.role order by m.role), array[]::text[]) as roles,
    (array_agg(m.avatar_url order by (m.avatar_url is null), m.role))[1] as avatar_url,
    min(m.coordonnees_masquees_depuis_le) as coordonnees_masquees_depuis_le
  from public.organization_memberships m
  where m.user_id = auth.uid()
    and m.status = 'actif';
$function$;

comment on function public.crm_session_bootstrap() is
  'Rôles actifs, photo ET date de bascule du masquage de l''utilisateur courant, en UNE lecture. Remplace le couple crm_active_roles() + crm_list_member_avatars().';

/* -----------------------------------------------------------------------
   LES DROITS.

   Supabase accorde EXECUTE à `anon` ET à `authenticated` par défaut sur toute
   fonction de `public` : il faut révoquer pour les deux, pas seulement pour
   l'un. Rien de ceci ne regarde un visiteur non connecté.
   ----------------------------------------------------------------------- */
revoke all on function public.crm_coordonnees_masquees_depuis() from public, anon;
revoke all on function public.crm_dossier_hors_masquage(uuid) from public, anon;
revoke all on function public.crm_coordonnees_visibles_dossier(uuid) from public, anon;
revoke all on function public.crm_session_bootstrap() from public, anon;

grant execute on function public.crm_coordonnees_masquees_depuis() to authenticated, service_role;
grant execute on function public.crm_dossier_hors_masquage(uuid) to authenticated, service_role;
grant execute on function public.crm_coordonnees_visibles_dossier(uuid) to authenticated, service_role;
grant execute on function public.crm_session_bootstrap() to authenticated, service_role;
