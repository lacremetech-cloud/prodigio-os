import "server-only";

import { cookies } from "next/headers";

import { COOKIE_DEMONSTRATION, estEnDemonstration } from "./demonstration";
import { canViewContactDetails } from "./auth/roles";

/**
 * La bascule, lue côté serveur.
 *
 * `cookies()` n'existe qu'à l'intérieur d'une requête. Les envois réels — le
 * répartiteur de communications, les rappels de l'agenda, les tâches planifiées
 * — tournent HORS requête : l'appel y lèverait. On rend donc `false` plutôt que
 * de propager l'erreur, et c'est la bonne valeur par défaut : un e-mail ne doit
 * jamais partir chez « Camille Mercier ». La démonstration est une affaire
 * d'affichage, elle ne doit toucher aucun envoi.
 */
export async function modeDemonstrationActif(): Promise<boolean> {
  try {
    const magasin = await cookies();
    return estEnDemonstration(magasin.get(COOKIE_DEMONSTRATION)?.value);
  } catch {
    return false;
  }
}

/**
 * Le droit de voir les coordonnées, démonstration comprise.
 *
 * À substituer à `canViewContactDetails(session.roles)` dans les pages du CRM :
 * le rôle décide toujours, la démonstration ne fait que retirer un droit, jamais
 * en donner. L'ordre des opérandes le dit — si le rôle refuse, la bascule ne
 * peut rien y changer.
 */
export async function peutVoirLesCoordonnees(roles: readonly string[]): Promise<boolean> {
  return canViewContactDetails(roles) && !(await modeDemonstrationActif());
}
