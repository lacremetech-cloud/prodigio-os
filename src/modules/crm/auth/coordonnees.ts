/**
 * LES COORDONNÉES, ET LA DATE À PARTIR DE LAQUELLE ELLES SONT MASQUÉES.
 *
 * POURQUOI CE MODULE EXISTE. Jusqu'ici, voir un téléphone était une question de
 * rôle et rien d'autre : `canViewContactDetails(roles)` rend oui ou non, pour
 * toute la base d'un coup. Le besoin qui a tout déclenché ne rentre pas dans
 * cette forme.
 *
 * Le traitement des nouveaux leads des Airelles passe de Cimalpes à
 * Jean-Charles. Édouard garde son compte et ses 394 dossiers en cours — il doit
 * pouvoir continuer à les appeler, à les noter, à les relancer — mais les leads
 * qui arrivent À PARTIR D'AUJOURD'HUI ne sont plus les siens. Il les voit
 * arriver dans ses listes ; il n'en a plus les coordonnées.
 *
 * La frontière n'est donc ni un rôle, ni un bien, ni une affectation : c'est une
 * DATE. Ce module la porte, du côté des écrans. La base porte la même règle
 * (`crm_dossier_hors_masquage`, `crm_coordonnees_visibles_dossier`) et reste
 * l'autorité : elle refuse l'écriture sur un dossier masqué, quoi qu'affiche
 * l'interface. Un test compare les deux implémentations.
 *
 * POUR QUI N'A PAS DE DATE — c'est-à-dire tout le monde sauf la personne visée —
 * ce module ne fait rien. `masqueesDepuis` vaut `null`, et chaque fonction rend
 * la donnée telle quelle.
 *
 * MODULE PUR : ni base, ni environnement, ni horloge cachée. Le jour du dossier
 * lui est toujours passé.
 */

import { FUSEAU_AGENCE } from "@/modules/crm/format";
import type { ContactSubstituable } from "@/modules/crm/demonstration";

/**
 * Ce qui remplace une coordonnée masquée.
 *
 * La même chaîne que `maskContactValue` rendait déjà pour un rôle sans droits :
 * deux marqueurs différents auraient donné deux apparences au même refus, et
 * l'un des deux aurait fini par passer pour un bug.
 */
export const MASQUE = "•••• masqué";

/**
 * Le jour d'un horodatage, à Paris, en « AAAA-MM-JJ ».
 *
 * Le fuseau de l'agence et non celui du serveur : un lead déposé à 00 h 30
 * appartient au jour que l'équipe a vécu. Vercel tourne en UTC, où ce même lead
 * serait arrivé la veille — et serait donc resté visible d'un côté de la
 * bascule pendant que la base le classait de l'autre.
 *
 * Format « AAAA-MM-JJ » à dessein : il se compare comme du texte, dans le même
 * ordre que les dates, ce qui évite de reconstruire un `Date` pour conclure.
 */
export function jourParis(horodatage: string | Date): string {
  const d = typeof horodatage === "string" ? new Date(horodatage) : horodatage;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSEAU_AGENCE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/**
 * CE DOSSIER ÉCHAPPE-T-IL AU MASQUAGE ?
 *
 * Miroir exact de `crm_dossier_hors_masquage(uuid)` en base :
 *
 *  - pas de date de bascule → vrai, sans même regarder le dossier ;
 *  - dossier créé AVANT la bascule → vrai ;
 *  - dossier créé le jour de la bascule ou après → faux. La comparaison est
 *    stricte : la bascule prend effet le jour même, pas le lendemain ;
 *  - date de création inconnue alors qu'une bascule existe → faux. On ne
 *    suppose pas l'ancienneté d'un dossier qu'on n'a pas su dater ; la porte se
 *    ferme, elle ne s'ouvre pas.
 */
export function dossierHorsMasquage(
  masqueesDepuis: string | null | undefined,
  dossierCreeLe: string | Date | null | undefined,
): boolean {
  if (!masqueesDepuis) return true;
  if (dossierCreeLe == null || dossierCreeLe === "") return false;
  return jourParis(dossierCreeLe) < masqueesDepuis;
}

/**
 * LE NOM RESTE LISIBLE, EN PARTIE.
 *
 * « •••• masqué » partout aurait rendu la liste inutilisable : on ne distingue
 * plus deux lignes, on ne peut plus dire à un collègue de quel dossier on
 * parle, et on ne voit même pas que ce sont des personnes différentes. On garde
 * donc le prénom et l'initiale du nom — « Marc L. ». De quoi se repérer et
 * échanger, pas de quoi retrouver quelqu'un.
 *
 * Un nom absent le reste : on n'invente pas une initiale.
 */
export function nomAbrege(lastName: string | null | undefined): string | null {
  const nom = (lastName ?? "").trim();
  if (nom === "") return null;
  /* `Array.from` et non `nom[0]` : une initiale accentuée ou hors du plan
     multilingue de base (É, Ø, un idéogramme) se coupe mal en UTF-16. */
  const initiale = Array.from(nom)[0];
  return initiale === undefined ? null : `${initiale.toUpperCase()}.`;
}

/**
 * LA SUBSTITUTION A LIEU À LA SOURCE, COMME EN MODE DÉMONSTRATION.
 *
 * C'est le point important de tout ce module, et il est copié sur un choix déjà
 * fait pour `contactsFictifs` : on remplace la LIGNE DE CONTACT dès sa lecture,
 * et non la valeur à l'affichage. Ce qui en découle suit tout seul — le nom, le
 * message WhatsApp pré-rempli, la charge de page des composants clients, et
 * jusqu'à un écran qu'on aurait oublié. Masquer dans les composants laisse
 * toujours une porte ouverte quelque part.
 *
 * `jourDuDossierParContact` fait le lien que `contacts` ne porte pas : la table
 * ignore les dossiers, c'est `buyer_profiles.contact_id` qui les relie. Un
 * contact absent de la carte n'est rattaché à aucun dossier visible — on le
 * masque, pour la même raison qu'un dossier non daté.
 *
 * Seuls les champs PRÉSENTS sont touchés (`in`), comme `contactFictif` : une
 * colonne que la requête n'a pas lue ne doit pas apparaître dans l'objet rendu.
 */
export function contactsMasques<T extends ContactSubstituable>(
  contacts: readonly T[],
  masqueesDepuis: string | null | undefined,
  jourDuDossierParContact: ReadonlyMap<string, string | null>,
): T[] {
  if (!masqueesDepuis) return [...contacts];
  return contacts.map((contact) => {
    if (dossierHorsMasquage(masqueesDepuis, jourDuDossierParContact.get(contact.id))) {
      return { ...contact };
    }
    const sortie = { ...contact };
    if ("last_name" in contact) sortie.last_name = nomAbrege(contact.last_name);
    if ("email" in contact) sortie.email = contact.email == null ? null : MASQUE;
    if ("phone" in contact) sortie.phone = contact.phone == null ? null : MASQUE;
    /* Le prénom et la société restent : ils ne permettent pas de joindre
       quelqu'un, et sans eux la ligne ne désigne plus personne. */
    return sortie;
  });
}
