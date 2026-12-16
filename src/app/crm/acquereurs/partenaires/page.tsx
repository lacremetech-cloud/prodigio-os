import type { Metadata } from "next";
import Link from "next/link";
import { requireCrmSession } from "@/modules/crm/auth/session";
import { canArchiveBuyer } from "@/modules/crm/auth/roles";
import { chargerTableauPartenaires } from "@/modules/buyers/crm/partenaires";
import { SectionTitle } from "@/components/crm/ui";
import {
  AjouterPartenaire,
  StatutPartenaire,
} from "@/components/crm/buyers/partenaires-admin";

export const metadata: Metadata = { title: "Partenaires" };

/**
 * CE QUE CHAQUE PARTENAIRE A FAIT DES DOSSIERS QU'ON LUI A CONFIÉS.
 *
 * Les partenaires qui font les visites ne rendent pas compte de leur
 * traitement, et l'un d'eux sort les leads vers son propre CRM. Ce tableau est
 * la seule pièce qu'on puisse opposer le jour où il faut décider quel
 * partenaire garder.
 *
 * LES COMPTEURS SONT CUMULATIFS : une personne arrivée en visite compte aussi
 * dans « rappelés » et dans « rendez-vous ». Compter le dernier événement
 * seulement la ferait disparaître des étapes qu'elle a pourtant franchies, et
 * l'entonnoir serait faux — toujours au désavantage du partenaire. Le calcul
 * vit dans `modules/buyers/crm/transmissions`, et il est testé.
 */
export default async function PartenairesPage() {
  const session = await requireCrmSession("/crm/acquereurs/partenaires");
  /* Administrateur SEUL pour nommer et suspendre. La base applique la même
     règle (`crm_partenaire_statut` passe par `crm_require_role`). Tout le monde
     LIT le tableau : c'est au commercial de savoir ce que devient ce qu'il a
     confié. */
  const peutAdministrer = canArchiveBuyer(session.roles);

  const { partenaires, jour } = await chargerTableauPartenaires();

  const total = partenaires.reduce((t, p) => t + p.compteurs.transmis, 0);
  const relances = partenaires.reduce((t, p) => t + p.compteurs.relancesEnRetard, 0);

  return (
    <div className="flex flex-col gap-5">
      <header>
        <p className="crm-eyebrow">CRM Acquéreurs</p>
        <h1 className="mt-1 text-2xl font-semibold text-[var(--crm-text)]">Partenaires</h1>
        <p className="mt-1 text-sm text-[var(--crm-text-dim)]">
          Ce que chaque agence a fait des dossiers qu’on lui a confiés. Les étapes se cumulent :
          une visite compte aussi comme un rappel et un rendez-vous.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <Link prefetch={false} href="/crm/acquereurs" className="crm-btn crm-btn--sm crm-btn--ghost">
          ← Boîte de réception
        </Link>
        {peutAdministrer ? <AjouterPartenaire /> : null}
      </div>

      {/* LES RELANCES EN RETARD D'ABORD : un dossier confié et jamais réclamé
          est le défaut qu'on vient corriger ici. */}
      {relances > 0 ? (
        <p className="crm-avertissement" role="status">
          {relances} retour{relances > 1 ? "s" : ""} à réclamer — la date de relance est passée.
        </p>
      ) : null}

      <section className="crm-panel p-4">
        <SectionTitle eyebrow="Suivi" title={`${total} dossier${total > 1 ? "s" : ""} confié${total > 1 ? "s" : ""}`} />

        {partenaires.length === 0 ? (
          <p className="text-sm text-[var(--crm-text-dim)]">
            Aucune agence partenaire n’est enregistrée.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <thead>
                <tr className="text-left text-[12px] uppercase tracking-wide text-[var(--crm-text-dim)]">
                  <th className="py-2 pr-3 font-semibold">Partenaire</th>
                  <th className="py-2 pr-3 text-right font-semibold">Confiés</th>
                  <th className="py-2 pr-3 text-right font-semibold">Rappelés</th>
                  <th className="py-2 pr-3 text-right font-semibold">Rendez-vous</th>
                  <th className="py-2 pr-3 text-right font-semibold">Visites</th>
                  <th className="py-2 pr-3 text-right font-semibold">Ventes</th>
                  <th className="py-2 pr-3 text-right font-semibold">Sans suite</th>
                  <th className="py-2 pr-3 text-right font-semibold">À réclamer</th>
                  {peutAdministrer ? <th className="py-2 font-semibold">&nbsp;</th> : null}
                </tr>
              </thead>
              <tbody>
                {partenaires.map((p) => (
                  <tr key={p.id} className="border-t border-[var(--crm-line)]">
                    <td className="py-2 pr-3">
                      <span className="font-semibold text-[var(--crm-text)]">{p.name}</span>
                      {/* Un partenaire suspendu reste dans le tableau : on le
                          suspend souvent PARCE QUE ses chiffres sont mauvais,
                          et les faire disparaître avec lui serait absurde. */}
                      {p.statut !== "actif" ? (
                        <span className="ml-2 text-xs text-[var(--crm-text-dim)]">suspendu</span>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3 text-right">{p.compteurs.transmis}</td>
                    <td className="py-2 pr-3 text-right">{p.compteurs.rappeles}</td>
                    <td className="py-2 pr-3 text-right">{p.compteurs.rdv}</td>
                    <td className="py-2 pr-3 text-right">{p.compteurs.visites}</td>
                    <td className="py-2 pr-3 text-right font-semibold">{p.compteurs.ventes}</td>
                    <td className="py-2 pr-3 text-right">{p.compteurs.sansSuite}</td>
                    <td
                      className={`py-2 pr-3 text-right ${
                        p.compteurs.relancesEnRetard > 0
                          ? "font-semibold text-[var(--crm-danger)]"
                          : ""
                      }`}
                    >
                      {p.compteurs.relancesEnRetard}
                    </td>
                    {peutAdministrer ? (
                      <td className="py-2">
                        <StatutPartenaire organizationId={p.id} statut={p.statut} />
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="mt-3 text-xs text-[var(--crm-text-dim)]">
          Relances arrêtées au {jour}. Les transmissions annulées ne sont comptées nulle part ;
          elles restent lisibles sur la fiche de la personne.
        </p>
      </section>
    </div>
  );
}
