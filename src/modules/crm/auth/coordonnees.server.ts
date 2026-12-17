import "server-only";

import { getCrmSession } from "./session";

/**
 * MA DATE DE BASCULE, CÔTÉ SERVEUR.
 *
 * Pourquoi un accès par là plutôt qu'un argument de plus sur chaque fonction de
 * lecture : exactement la raison qui a fait exister `modeDemonstrationActif()`.
 * Ces fonctions reçoivent déjà un `canViewContacts: boolean` que la page leur
 * calcule, et chaque page l'a écrit à la main. Un paramètre de plus, c'est un
 * endroit de plus où l'oublier — et un oubli ne se voit pas : il affiche un
 * numéro.
 *
 * `getCrmSession` est mémoïsée par `cache()` pour la durée d'un rendu : la
 * lecture est donc gratuite, quel que soit le nombre de requêtes qui la
 * demandent.
 *
 * Aucune session (tâche de fond, appel par `service_role`) : `null`, donc aucun
 * masquage. Ces chemins-là ne rendent rien à un écran ; c'est la RLS qui les
 * borne.
 */
export async function coordonneesMasqueesDepuis(): Promise<string | null> {
  const session = await getCrmSession();
  return session?.coordonneesMasqueesDepuisLe ?? null;
}
