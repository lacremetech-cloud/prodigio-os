"use client";

import { creerTacheReveilAction } from "@/modules/buyers/crm/actions";
import { FieldError, Saved, useAction } from "@/components/crm/property/shared";
import { safeAction } from "@/modules/crm/safe-action";

/**
 * Poser la relance d'un acquéreur dont l'horizon arrive.
 *
 * La tâche est créée par la base, qui la reconnaît à son titre figé : deux
 * clics — ou un clic ici et un depuis la fiche — ne font pas deux tâches. Rien
 * n'est donc verrouillé côté navigateur, et il n'y a pas deux vérités.
 */
export function PoserLaRelance({
  buyerProfileId,
  posee,
}: {
  buyerProfileId: string;
  posee: boolean;
}) {
  const { pending, error, done, run } = useAction();

  if (posee) {
    return <span className="text-[12px] text-[var(--crm-text-faint)]">Relance posée</span>;
  }
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        className="crm-btn crm-btn--sm"
        disabled={pending}
        onClick={() => run(() => creerTacheReveilAction({ buyerProfileId }))}
      >
        {pending ? "…" : "Poser la relance"}
      </button>
      <Saved show={done} />
      <FieldError error={error} />
    </span>
  );
}

/**
 * Poser toutes les relances manquantes d'un coup.
 *
 * C'est le geste réel du début de mois : on ne clique pas quarante fois. Les
 * appels partent l'un après l'autre et s'arrêtent au premier refus — sinon on
 * annoncerait « c'est fait » alors que la moitié a échoué.
 */
export function PoserToutesLesRelances({ ids }: { ids: string[] }) {
  const { pending, error, done, run } = useAction();

  if (ids.length === 0) return null;
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        className="crm-btn crm-btn--sm crm-btn--primaire"
        disabled={pending}
        onClick={() =>
          run(async () => {
            for (const id of ids) {
              /* `safeAction` à CHAQUE appel, et pas seulement autour de la
                 boucle : une action serveur qui échoue au transport lève, et
                 une levée au milieu de quarante relances laisserait l'écran
                 sans message. Un test du dépôt l'exige d'ailleurs pour tout
                 appel d'action depuis un composant client. */
              const res = await safeAction(() => creerTacheReveilAction({ buyerProfileId: id }));
              if (!res.ok) return res;
            }
            return { ok: true };
          })
        }
      >
        {pending ? "…" : `Poser les ${ids.length} relances manquantes`}
      </button>
      <Saved show={done} />
      <FieldError error={error} />
    </span>
  );
}
