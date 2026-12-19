/*
 * ÉDOUARD REVOIT L'ENSEMBLE DES LEADS — 19/12/2026.
 *
 * Décision du jour, qui défait la bascule du 17/12
 * (20261217105720_la_bascule_du_traitement_des_nouveaux_leads.sql) : plus aucun
 * masquage. Il retrouve les coordonnées de TOUS les dossiers, les anciens comme
 * ceux ouverts depuis le 17.
 *
 * CE QUE ÇA ROUVRE AUSSI, et qui n'est pas séparable : l'ÉCRITURE. Lecture et
 * écriture passent par le même verrou (`crm_buyer_can_operate`), parce que
 * masquer un numéro à l'écran sans fermer l'écriture laisserait une note libre
 * le recopier en clair. Remettre `null`, c'est donc lui rendre le traitement
 * des dossiers récents autant que leur lecture.
 *
 * CE QUE ÇA NE TOUCHE PAS : `recoit_alertes_email` reste à `false`, et les deux
 * envois de Make (le module « Cimalpes — tous les leads des Airelles » et
 * l'« Alerte Airelles ») restent comme ils sont. Ce sont des envois sortants,
 * pas de la visibilité dans le CRM.
 */

update public.organization_memberships m
set coordonnees_masquees_depuis_le = null
from auth.users u
where u.id = m.user_id
  and u.email = 'edouard.rowlandson@cimalpes.com'
  and m.coordonnees_masquees_depuis_le is not null;
