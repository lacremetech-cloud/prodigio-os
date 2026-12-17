/*
 * DEPUIS QUAND LES COORDONNÉES SONT MASQUÉES POUR QUELQU'UN.
 *
 * LE BESOIN. Le traitement des nouveaux leads passe d'Édouard (Cimalpes) à
 * Jean-Charles. Édouard doit garder son compte et ses dossiers en cours — il a
 * 394 demandes ouvertes sur Les Airelles qu'il continue de travailler — mais ne
 * plus disposer des coordonnées des leads qui arrivent À PARTIR DE MAINTENANT.
 * Il les voit arriver, il ne peut plus les appeler.
 *
 * POURQUOI UNE DATE, ET PAS UN RÔLE NI UNE AFFECTATION.
 *
 * Le masquage existant (`crm_can_view_contact_details`, `canViewContactDetails`)
 * est purement un rôle : on voit tout, ou on ne voit rien. Les deux autres
 * leviers possibles ne répondaient pas :
 *
 *  - lui retirer le bien (`property_assignments`) lui coupe AUSSI les 394
 *    dossiers en cours, c'est-à-dire exactement ce qu'il faut préserver ;
 *  - faire suivre les coordonnées à l'affectation (`buyer_assignments`) ne dit
 *    rien des 400 dossiers des Airelles, dont un seul lui est affecté — il les
 *    voit par le bien, pas par l'affectation.
 *
 * Reste la seule frontière que la demande désigne elle-même : le temps. Un
 * dossier ouvert avant la bascule lui appartient encore ; un dossier ouvert
 * après ne lui appartient plus.
 *
 * LA COLONNE EST GÉNÉRIQUE. Rien n'y nomme Édouard. Le jour où le même réglage
 * sera voulu pour quelqu'un d'autre, c'est une date à poser, pas du code à
 * écrire. `null` — la valeur de tout le monde — ne masque rien : le
 * comportement d'aujourd'hui reste celui de tous ceux qui n'ont pas de date.
 */

alter table public.organization_memberships
  add column if not exists coordonnees_masquees_depuis_le date;

comment on column public.organization_memberships.coordonnees_masquees_depuis_le is
  'Jour de bascule du masquage des coordonnées acquéreur, heure de Paris. '
  'Les dossiers créés À PARTIR de ce jour ont leurs coordonnées masquées pour ce '
  'membre (nom abrégé, téléphone et e-mail remplacés), et deviennent pour lui en '
  'lecture seule. Les dossiers créés AVANT restent entièrement accessibles. '
  'NULL (le cas général) ne masque rien. Posée par migration, comme '
  'recoit_alertes_email.';
