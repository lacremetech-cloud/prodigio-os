"use client";

import { useState } from "react";
import { FieldError, Saved, useAction } from "@/components/crm/property/shared";
import {
  changerStatutPartenaireAction,
  nommerPartenaireAction,
} from "@/modules/buyers/crm/actions";

/**
 * NOMMER UN PARTENAIRE, L'ACTIVER, LE SUSPENDRE. Administrateur seul.
 *
 * ON SUSPEND, ON NE SUPPRIME PAS : les transmissions déjà posées pointent sur
 * l'organisation, et la supprimer effacerait à qui l'on a confié qui — ce qui
 * est exactement ce que ce tableau sert à montrer. Il n'y a donc pas de bouton
 * « supprimer », et ce n'est pas un oubli.
 *
 * La base reste l'autorité : `crm_partenaire_statut` et
 * `crm_register_partner_organization` refusent l'appel d'un non-administrateur,
 * même forgé à la main. Masquer un bouton n'est pas un droit.
 */
export function AjouterPartenaire() {
  const { pending, error, done, run } = useAction();
  const [ouvert, setOuvert] = useState(false);
  const [nom, setNom] = useState("");

  if (!ouvert) {
    return (
      <button
        type="button"
        className="crm-btn crm-btn--sm crm-btn--ghost"
        onClick={() => setOuvert(true)}
      >
        Ajouter un partenaire
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1">
        <span className="crm-label">Nom de l’agence</span>
        <input
          className="crm-input"
          value={nom}
          maxLength={120}
          placeholder="Cimalpes, JCA…"
          onChange={(e) => setNom(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="crm-btn crm-btn--sm crm-btn--primaire"
          disabled={pending || !nom.trim()}
          onClick={() =>
            run(
              () => nommerPartenaireAction({ nom: nom.trim() }),
              () => {
                setNom("");
                setOuvert(false);
              },
            )
          }
        >
          {pending ? "Enregistrement…" : "Ajouter"}
        </button>
        <button
          type="button"
          className="crm-btn crm-btn--sm crm-btn--ghost"
          disabled={pending}
          onClick={() => setOuvert(false)}
        >
          Annuler
        </button>
        <Saved show={done} />
      </div>
      <FieldError error={error} />
    </div>
  );
}

export function StatutPartenaire({
  organizationId,
  statut,
}: {
  organizationId: string;
  statut: string;
}) {
  const { pending, error, done, run } = useAction();
  const actif = statut === "actif";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="crm-btn crm-btn--sm crm-btn--ghost"
        disabled={pending}
        onClick={() =>
          run(() =>
            changerStatutPartenaireAction({
              organizationId,
              statut: actif ? "suspendu" : "actif",
            }),
          )
        }
      >
        {pending ? "…" : actif ? "Suspendre" : "Réactiver"}
      </button>
      <Saved show={done} />
      <FieldError error={error} />
    </div>
  );
}
