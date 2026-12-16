import type { BuyerInboxRow } from "./queries";

/**
 * QUI TRAITE CE DOSSIER : le quatrième axe de filtrage.
 *
 * Il existait déjà, mais seulement dans la liste, et seulement replié sous
 * « Filtrer et trier » : il fallait ouvrir le bloc, dérouler le menu et y
 * chercher son propre nom. Trois gestes pour la question qu'on se pose en
 * arrivant le matin.
 *
 * Il manquait entièrement au pipeline, qui lit pourtant déjà le signal, la
 * tranche de budget, le niveau de qualification et la recherche : passer de la
 * liste au tableau perdait le filtre sans rien dire.
 *
 * Le prédicat vit désormais ICI, une seule fois, comme `budgetCorrespond` et
 * `qualificationCorrespond` avant lui. La liste l'applique dans le navigateur,
 * le pipeline — composant serveur — l'applique au rendu : les deux vues ne
 * peuvent plus diverger. Les avoir écrits de chaque côté est exactement ce qui
 * a produit « 10 dans le pipeline » en face de « 8 dans la liste ».
 *
 * Module neutre (ni serveur, ni client).
 */

/** Aucun filtre. C'est la valeur par défaut, et elle ne s'écrit pas dans l'adresse. */
export const RESPONSABLE_TOUS = "tous";

/** Les dossiers que personne n'a pris. */
export const RESPONSABLE_AUCUN = "aucun";

/**
 * `?responsable=`. Les valeurs possibles : « tous », « aucun », ou
 * l'identifiant d'un membre.
 *
 * « À moi » n'est PAS une valeur symbolique : la pastille écrit l'identifiant
 * réel de celui qui clique. Un lien envoyé à un collègue montre donc les
 * dossiers de celui qui l'a envoyé, et non ceux du lecteur — c'est ce qu'on
 * veut d'un lien qu'on partage pour se faire aider.
 *
 * Un identifiant inconnu n'est pas rejeté ici : la liste des membres n'est pas
 * connue de ce module. Il ne correspondra simplement à personne, et la liste
 * sera vide avec son filtre nommé à l'écran, ce qui se lit.
 */
export function lireResponsable(valeur: string | string[] | undefined): string {
  const v = Array.isArray(valeur) ? valeur[0] : valeur;
  if (typeof v !== "string" || !v.trim()) return RESPONSABLE_TOUS;
  return v.trim().slice(0, 64);
}

/** Ce dossier est-il dans le périmètre demandé ? Fonction pure. */
export function responsableCorrespond(
  row: Pick<BuyerInboxRow, "unassigned" | "assigneeIds">,
  responsable: string,
): boolean {
  if (!responsable || responsable === RESPONSABLE_TOUS) return true;
  if (responsable === RESPONSABLE_AUCUN) return row.unassigned;
  return row.assigneeIds.includes(responsable);
}

/**
 * Le libellé du filtre actif, tel qu'il s'affiche dans « Filtré par … ».
 *
 * `moiUserId` sert à dire « À moi » plutôt que son propre nom : on sait qui on
 * est, le relire n'apprend rien.
 */
export function libelleResponsable(
  responsable: string,
  membres: readonly { userId: string; name: string }[],
  moiUserId: string | null = null,
): string {
  if (!responsable || responsable === RESPONSABLE_TOUS) return "Tous";
  if (responsable === RESPONSABLE_AUCUN) return "Non affectés";
  if (moiUserId && responsable === moiUserId) return "À moi";
  return membres.find((m) => m.userId === responsable)?.name ?? responsable;
}
