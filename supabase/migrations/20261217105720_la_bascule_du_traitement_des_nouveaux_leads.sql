/*
 * LA BASCULE DU TRAITEMENT DES NOUVEAUX LEADS — 17/12/2026.
 *
 * Décision : les nouveaux leads Prodigio sont traités par Jean-Charles, avec
 * Antoine en second. Cimalpes ne les reçoit plus et n'en a plus les
 * coordonnées. Ce qui est déjà ouvert ne bouge pas.
 *
 * Posé ici et pas à la main, pour la même raison que `recoit_alertes_email`
 * l'avait été : une base restaurée doit retrouver le même réglage, et la
 * décision doit se lire quelque part.
 *
 * CE QUI CHANGE AILLEURS, ET QUI N'EST PAS DANS CE DÉPÔT : les deux envois de
 * Make. Le module « Cimalpes — tous les leads des Airelles », qui écrivait à la
 * boîte Sales à chaque demande, est désactivé ; le module « Alerte Airelles »
 * n'écrit plus qu'à Antoine et JC. Noté ici parce que c'est le même geste, même
 * s'il ne s'applique pas au même endroit.
 */

-- Plus aucune alerte ni récapitulatif par e-mail. Le récapitulatif des Airelles
-- portait les noms et les numéros des leads du créneau : il partait trois fois
-- par jour, et aucun masquage d'écran ne l'aurait rattrapé.
update public.organization_memberships m
set recoit_alertes_email = false
from auth.users u
where u.id = m.user_id
  and u.email = 'edouard.rowlandson@cimalpes.com'
  and m.recoit_alertes_email;

-- Les dossiers ouverts à partir d'aujourd'hui : coordonnées masquées, et
-- lecture seule. Les 394 dossiers antérieurs des Airelles restent entiers.
update public.organization_memberships m
set coordonnees_masquees_depuis_le = date '2026-12-17'
from auth.users u
where u.id = m.user_id
  and u.email = 'edouard.rowlandson@cimalpes.com'
  and m.coordonnees_masquees_depuis_le is distinct from date '2026-12-17';
