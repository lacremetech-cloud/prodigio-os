"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { cookieDemonstration } from "@/modules/crm/demonstration";

/**
 * L'œil : passer le CRM en mode démonstration, pour le filmer.
 *
 * POURQUOI UN RECHARGEMENT ET PAS UN SIMPLE FLOU CSS.
 *
 * La substitution a lieu côté serveur, à la lecture des contacts. Un flou posé
 * dans le navigateur laisserait la vraie donnée dans la page : visible dans
 * l'inspecteur, dans l'onglet réseau, et récupérable par n'importe quelle
 * extension installée. On change donc le cookie, puis on demande au serveur de
 * refaire le rendu. Ce qui revient ne contient plus rien de réel.
 *
 * POURQUOI UN BANDEAU ET PAS SEULEMENT UNE ICÔNE.
 *
 * Le danger n'est pas d'activer le mode, c'est de l'oublier activé. Un
 * commercial qui reprend l'écran verrait des numéros faux, essaierait
 * d'appeler, et chercherait la panne. L'état actif est donc écrit en toutes
 * lettres à côté de l'œil, et le cookie expire de lui-même au bout de huit
 * heures — la durée d'une journée de tournage, pas davantage.
 */
export function BasculeDemonstration({ actif }: { actif: boolean }) {
  const router = useRouter();
  const [local, setLocal] = useState(actif);
  const [enCours, demarrer] = useTransition();

  const basculer = () => {
    const suivant = !local;
    // L'état local d'abord : le bouton répond au doigt, le serveur suit.
    setLocal(suivant);
    document.cookie = cookieDemonstration(suivant);
    demarrer(() => router.refresh());
  };

  return (
    <button
      type="button"
      onClick={basculer}
      disabled={enCours}
      aria-pressed={local}
      title={
        local
          ? "Mode démonstration actif : les identités affichées sont fictives. Cliquer pour revenir aux vraies."
          : "Masquer les identités pour filmer ou présenter l'écran"
      }
      className={
        local
          ? "crm-btn crm-btn--sm border border-amber-400/60 bg-amber-400/15 text-amber-200"
          : "crm-btn crm-btn--ghost crm-btn--sm"
      }
    >
      <span aria-hidden="true">{local ? "🙈" : "👁"}</span>
      <span className={local ? "ml-1" : "ml-1 hidden sm:inline"}>
        {local ? "Démonstration" : "Masquer"}
      </span>
    </button>
  );
}
