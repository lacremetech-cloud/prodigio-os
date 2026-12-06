import type { Metadata } from "next";
import { requireCrmSession } from "@/modules/crm/auth/session";
import { primaryRole, ROLE_PERMISSIONS } from "@/modules/crm/auth/roles";
import { roleLabels } from "@/modules/crm/labels";
import { CHAPITRES, lienIntegrationLoom, VIDEO_TUTORIEL } from "@/modules/crm/tutoriel";

export const metadata: Metadata = { title: "Tutoriel" };

/**
 * PAGE DE FORMATION — la prise en main du CRM.
 *
 * Elle n'affiche AUCUNE donnée de client : une vidéo, des repères écrits, et le
 * rappel des permissions du rôle de la personne connectée (texte éditorial de
 * `ROLE_PERMISSIONS`, pas une décision de droit). Elle est donc ouverte à tout
 * membre du CRM, commercial compris — ce sont précisément les arrivants qui en
 * ont besoin.
 */
export default async function TutorielPage() {
  const session = await requireCrmSession("/crm/tutoriel");
  const role = primaryRole(session.roles);
  const integration = lienIntegrationLoom(VIDEO_TUTORIEL);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <header>
        <p className="crm-eyebrow">Formation</p>
        <h1 className="mt-1 text-2xl font-semibold text-[var(--crm-text)]">Prise en main du CRM</h1>
        <p className="mt-1 text-sm text-[var(--crm-text-dim)]">
          À regarder une fois en arrivant, et à rouvrir quand un geste ne revient pas. Rien de
          confidentiel sur cette page : elle se partage sans précaution à toute l’équipe.
        </p>
      </header>

      <section className="crm-panel p-5">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-[0.08em] text-[var(--crm-text-dim)]">
          La vidéo
        </h2>
        {integration ? (
          <>
            {/* Rapport 16/9 tenu par `aspect-video` : le lecteur suit la largeur
                disponible sans hauteur fixe, qui rognerait sur un écran étroit. */}
            <div className="aspect-video w-full overflow-hidden rounded-[10px] border border-[var(--crm-line-soft)] bg-black">
              <iframe
                src={integration}
                title="Tutoriel vidéo du CRM"
                className="h-full w-full"
                allowFullScreen
                /* La vidéo est hébergée chez Loom et ne lit rien de notre côté :
                   on ne lui accorde ni caméra, ni micro, ni géolocalisation. */
                allow="fullscreen; picture-in-picture"
                referrerPolicy="strict-origin-when-cross-origin"
              />
            </div>
            <p className="mt-2 text-[11px] text-[var(--crm-text-faint)]">
              Enregistrée en mode démonstration : les noms affichés sont des alias, aucune
              coordonnée réelle n’apparaît.
            </p>
          </>
        ) : (
          <div className="rounded-[10px] border border-dashed border-[var(--crm-line)] px-4 py-8 text-center">
            <p className="text-sm text-[var(--crm-text-dim)]">
              La vidéo n’est pas encore en ligne.
            </p>
            <p className="mt-1 text-xs text-[var(--crm-text-faint)]">
              Les repères écrits ci-dessous sont utilisables dès maintenant.
            </p>
          </div>
        )}
      </section>

      <section className="crm-panel p-5">
        <h2 className="mb-1 text-sm font-semibold uppercase tracking-[0.08em] text-[var(--crm-text-dim)]">
          Les repères
        </h2>
        <p className="mb-4 text-sm text-[var(--crm-text-dim)]">
          De quoi retrouver une réponse sans réécouter la vidéo en entier.
        </p>
        <ol className="flex flex-col gap-3">
          {CHAPITRES.map((c, i) => (
            <li
              key={c.titre}
              className="rounded-[10px] border border-[var(--crm-line-soft)] bg-[var(--crm-panel-2)] p-4"
            >
              <div className="flex items-baseline gap-2">
                <span className="text-xs tabular-nums text-[var(--crm-text-faint)]">{i + 1}.</span>
                <h3 className="crm-wrap text-sm font-medium text-[var(--crm-text)]">{c.titre}</h3>
              </div>
              <p className="crm-wrap mt-1 pl-5 text-xs text-[var(--crm-text-dim)]">{c.objectif}</p>
              <ul className="mt-2 flex flex-col gap-1.5 pl-5">
                {c.points.map((p) => (
                  <li
                    key={p}
                    className="crm-wrap text-sm text-[var(--crm-text-dim)] before:mr-2 before:text-[var(--crm-text-faint)] before:content-['—']"
                  >
                    {p}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </section>

      {role ? (
        <section className="crm-panel p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-[0.08em] text-[var(--crm-text-dim)]">
            Votre rôle
          </h2>
          <p className="text-sm font-medium text-[var(--crm-text)]">{roleLabels[role]}</p>
          <p className="crm-wrap mt-1 text-sm text-[var(--crm-text-dim)]">
            {ROLE_PERMISSIONS[role]}
          </p>
          <p className="mt-3 text-[11px] text-[var(--crm-text-faint)]">
            Si un écran vous manque pour travailler, c’est une question de rôle : demandez-le à un
            administrateur plutôt que de contourner.
          </p>
        </section>
      ) : null}
    </div>
  );
}
