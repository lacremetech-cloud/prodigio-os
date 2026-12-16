import type { Metadata } from "next";
import Link from "next/link";
import { requireCrmSession } from "@/modules/crm/auth/session";
import { canTreatBuyers } from "@/modules/crm/auth/roles";
import { chargerTableauReveil, MAX_A_PRECISER } from "@/modules/buyers/crm/reveil-liste";
import {
  fourchetteBudget,
  pourquoiMaintenant,
  urgenceReveil,
} from "@/modules/buyers/crm/reveil";
import { formatDate, timeSince } from "@/modules/crm/format";
import { SectionTitle } from "@/components/crm/ui";
import {
  PoserLaRelance,
  PoserToutesLesRelances,
} from "@/components/crm/buyers/reveil-actions";

export const metadata: Metadata = { title: "À réveiller" };

/**
 * LE VIVIER QUI REMONTE AU BON MOMENT.
 *
 * « Dans six mois » n'est pas un refus, c'est un rendez-vous. Sans cet écran, un
 * acquéreur qui dit six mois n'est rappelé que si quelqu'un se souvient de lui :
 * autant dire s'il a marqué les esprits, pas s'il est prêt à acheter.
 *
 * L'échéance vient de la base (`crm_reveil_echeance`), calculée depuis
 * l'horizon DATÉ. On rappelle à l'ouverture de la fenêtre, pas à sa fermeture :
 * « 6 à 12 mois » dit en décembre remonte en juin, pas en décembre suivant.
 *
 * La seconde liste est l'autre moitié du travail : les dossiers dont on ne
 * connaît pas l'horizon alors qu'on a déjà parlé à la personne. Une question au
 * prochain contact, et ils rejoignent la première.
 */
export default async function ReveilPage() {
  const session = await requireCrmSession("/crm/acquereurs/reveil");
  /* Tout le monde LIT la liste. Poser une relance est une écriture : même porte
     que le reste du traitement, et la fonction SQL refuserait l'appel d'un
     partenaire en lecture seule même forgé à la main. */
  const peutPoser = canTreatBuyers(session.roles);

  const { jour, aRappeler, aPreciser, aPreciserTotal, compteurs } = await chargerTableauReveil();
  const sansTache = aRappeler.filter((l) => !l.tachePosee).map((l) => l.buyerProfileId);

  return (
    <div className="flex flex-col gap-5">
      <header>
        <p className="crm-eyebrow">CRM Acquéreurs</p>
        <h1 className="mt-1 text-2xl font-semibold text-[var(--crm-text)]">À réveiller</h1>
        <p className="mt-1 text-sm text-[var(--crm-text-dim)]">
          Les acquéreurs dont l’horizon d’achat arrive. On rappelle à l’ouverture de leur fenêtre,
          pas une fois qu’elle est passée.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <Link prefetch={false} href="/crm/acquereurs" className="crm-btn crm-btn--sm crm-btn--ghost">
          ← Boîte de réception
        </Link>
        {peutPoser ? <PoserToutesLesRelances ids={sansTache} /> : null}
      </div>

      {compteurs.enRetard > 0 ? (
        <p className="crm-avertissement" role="status">
          {compteurs.enRetard} relance{compteurs.enRetard > 1 ? "s" : ""} en retard — leur échéance
          est passée.
        </p>
      ) : null}

      <section className="crm-panel p-4">
        <SectionTitle
          eyebrow="Maintenant"
          title={`${aRappeler.length} à rappeler ce mois-ci`}
        />
        {aRappeler.length === 0 ? (
          <p className="text-sm text-[var(--crm-text-dim)]">
            Aucune échéance d’horizon ce mois-ci. {compteurs.plusTard > 0
              ? `${compteurs.plusTard} dossier${compteurs.plusTard > 1 ? "s" : ""} remonteront plus tard.`
              : "Renseignez l’horizon sur les fiches pour que le vivier remonte de lui-même."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-sm">
              <thead>
                <tr className="text-left text-[12px] uppercase tracking-wide text-[var(--crm-text-dim)]">
                  <th className="py-2 pr-3 font-semibold">Personne</th>
                  <th className="py-2 pr-3 font-semibold">Échéance</th>
                  <th className="py-2 pr-3 font-semibold">Pourquoi maintenant</th>
                  <th className="py-2 pr-3 font-semibold">Ce qu’elle cherche</th>
                  <th className="py-2 pr-3 font-semibold">Suivi par</th>
                  {peutPoser ? <th className="py-2 font-semibold">&nbsp;</th> : null}
                </tr>
              </thead>
              <tbody>
                {aRappeler.map((l) => {
                  const urgence = urgenceReveil(l.reveilLe, jour);
                  return (
                    <tr key={l.buyerProfileId} className="border-t border-[var(--crm-line)]">
                      <td className="py-2 pr-3">
                        <Link
                          prefetch={false}
                          href={`/crm/acquereurs/${l.buyerProfileId}`}
                          className="font-semibold text-[var(--crm-text)] underline-offset-2 hover:underline"
                        >
                          {l.nom}
                        </Link>
                        {l.dernierEchange ? (
                          <span className="block text-[11px] text-[var(--crm-text-faint)]">
                            Dernier échange {timeSince(l.dernierEchange)}
                          </span>
                        ) : (
                          <span className="block text-[11px] text-[var(--crm-text-faint)]">
                            Jamais eu au téléphone
                          </span>
                        )}
                      </td>
                      <td
                        className={`py-2 pr-3 whitespace-nowrap ${
                          urgence === "en_retard" ? "font-semibold text-[var(--crm-danger)]" : ""
                        }`}
                      >
                        {l.reveilLe ? formatDate(l.reveilLe) : "Non datée"}
                      </td>
                      <td className="py-2 pr-3 text-[var(--crm-text-dim)]">
                        {pourquoiMaintenant(l, jour)}
                      </td>
                      <td className="py-2 pr-3 text-[var(--crm-text-dim)]">
                        {/* La zone n'est affichée QUE si quelqu'un l'a dite.
                            1 715 fiches portaient un lieu qui n'était que la
                            trace du bien cliqué : « cherche à Font-Romeu »
                            d'une personne qui n'a jamais rien demandé de tel. */}
                        {l.locations.length > 0 ? l.locations.join(", ") : "Zone à confirmer"}
                        <span className="block text-[11px]">
                          {fourchetteBudget(l.budgetMinCents, l.budgetMaxCents)}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-[var(--crm-text-dim)]">
                        {l.responsables.length > 0 ? l.responsables.join(", ") : "Personne"}
                      </td>
                      {peutPoser ? (
                        <td className="py-2">
                          <PoserLaRelance
                            buyerProfileId={l.buyerProfileId}
                            posee={l.tachePosee}
                          />
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="crm-panel p-4">
        <SectionTitle
          eyebrow="À compléter"
          title={`${aPreciserTotal} horizon${aPreciserTotal > 1 ? "s" : ""} à préciser`}
        />
        <p className="mb-2 text-sm text-[var(--crm-text-dim)]">
          On a déjà parlé à ces personnes, mais personne n’a noté quand elles comptent acheter.
          Elles ne remonteront jamais d’elles-mêmes. Une question au prochain contact suffit.
        </p>
        {aPreciser.length === 0 ? (
          <p className="text-sm text-[var(--crm-text-dim)]">
            Tous les dossiers déjà contactés ont un horizon.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-[var(--crm-line)]">
            {aPreciser.map((l) => (
              <li
                key={l.buyerProfileId}
                className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5"
              >
                <Link
                  prefetch={false}
                  href={`/crm/acquereurs/${l.buyerProfileId}`}
                  className="text-sm font-semibold text-[var(--crm-text)] underline-offset-2 hover:underline"
                >
                  {l.nom}
                </Link>
                <span className="text-[11px] text-[var(--crm-text-faint)]">
                  {l.responsables.length > 0 ? `${l.responsables.join(", ")} · ` : ""}
                  dernier échange {l.dernierEchange ? timeSince(l.dernierEchange) : "inconnu"}
                </span>
              </li>
            ))}
          </ul>
        )}
        {aPreciserTotal > aPreciser.length ? (
          <p className="mt-3 text-xs text-[var(--crm-text-dim)]">
            Les {MAX_A_PRECISER} dossiers contactés le plus anciennement sur {aPreciserTotal} :
            ce sont ceux dont l’information s’est perdue depuis le plus longtemps.
          </p>
        ) : null}
      </section>

      <p className="text-xs text-[var(--crm-text-dim)]">
        Échéances arrêtées au {jour}. {compteurs.sansHorizon} dossier
        {compteurs.sansHorizon > 1 ? "s" : ""} sans horizon, {compteurs.plusTard} à rappeler plus
        tard. Une relance posée ici apparaît dans les tâches du responsable du dossier.
      </p>
    </div>
  );
}
