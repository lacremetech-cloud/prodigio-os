/**
 * D'OU VIENT L'ACHETEUR — UN DRAPEAU A COTE DE SON NOM.
 *
 * Trois leads sur dix arrivent avec un indicatif etranger, et trente-quatre
 * Belges sur Cassis en quinze jours. Sans ce repere, un commercial rappelle en
 * pensant parler a un Marseillais, et il le decouvre au bonjour.
 *
 * POURQUOI A COTE DU NOM, et plus a cote des boutons d'appel : le nom est la
 * premiere chose qu'on lit d'une ligne, c'est la que le regard se pose. Une
 * pastille posee a cote du bouton « Appeler » n'arrivait qu'au moment ou la
 * decision d'appeler etait deja prise.
 *
 * LE CODE ISO N'EST PLUS ECRIT A COTE, et l'information n'est pas perdue pour
 * autant : un drapeau Unicode est fait des deux lettres du code decalees dans
 * le bloc des indicateurs regionaux. Windows, qui ne dessine pas les
 * drapeaux, affiche donc « BE » — le repli natif EST le code pays. Le nom
 * complet reste au survol et pour les lecteurs d'ecran.
 *
 * ON N'AFFICHE JAMAIS DE DRAPEAU QU'ON N'A PAS DEDUIT. L'indicatif +1 couvre
 * les Etats-Unis et le Canada : un drapeau au hasard fermerait la question au
 * lieu de la poser.
 *
 * La pastille rouge ne concerne pas les dossiers « mauvais numero » du
 * pipeline, qui sont une etape posee APRES l'appel. Elle concerne les numeros
 * qui n'empruntent pas le formulaire, lequel valide deja a la saisie.
 */

import { drapeauDuPays, nomDuPays } from "@/modules/crm/drapeau";

export function OrigineDuNumero({
  numero,
  pays,
  valide = true,
}: {
  /** Sans numero, il n'y a rien a dire de son origine. */
  numero: string | null | undefined;
  /** Code ISO deduit de l'indicatif, calcule cote serveur. */
  pays: string | null | undefined;
  /** Faux = le numero ne correspond a aucun numero attribuable. */
  valide?: boolean;
}) {
  if (!numero) return null;

  if (!valide) {
    return (
      <span
        className="crm-origine crm-origine--faux"
        title="Ce numero ne correspond a aucun numero attribuable : verifier avant d'appeler."
      >
        n&deg; douteux
      </span>
    );
  }

  const drapeau = drapeauDuPays(pays);
  if (!drapeau) return null;
  const nom = nomDuPays(pays);
  const libelle = nom ? `${nom} — d'apres l'indicatif` : `Indicatif ${pays}`;

  return (
    <span
      className={`crm-origine ${pays !== "FR" ? "crm-origine--etranger" : ""}`}
      title={libelle}
    >
      <span aria-hidden>{drapeau}</span>
      <span className="sr-only">{libelle}</span>
    </span>
  );
}
