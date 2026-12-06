import type { Metadata } from "next";
import { requireCrmSession } from "@/modules/crm/auth/session";
import { primaryRole, ROLE_PERMISSIONS } from "@/modules/crm/auth/roles";
import { roleLabels } from "@/modules/crm/labels";
import {
  ACTIVITES_EXPLIQUEES,
  ETAPES_EXPLIQUEES,
  LECONS,
  PIEGES,
  QUALIFICATIONS_EXPLIQUEES,
  lienIntegrationLoom,
  VIDEO_TUTORIEL,
} from "@/modules/crm/tutoriel";

export const metadata: Metadata = { title: "Tutoriel" };

/** Titre de section, au même rang partout sur la page. */
function Titre({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mb-1 text-sm font-semibold uppercase tracking-[0.08em] text-[var(--crm-text-dim)]">
      {children}
    </h2>
  );
}

/**
 * PAGE DE FORMATION — la prise en main du CRM.
 *
 * Elle n'affiche AUCUNE donnée de client : une vidéo, le récit d'une journée,
 * les tableaux de référence dérivés du vocabulaire, les pièges courants, et le
 * texte éditorial des permissions du rôle connecté. Elle est donc ouverte à
 * tout membre du CRM, commercial compris — ce sont précisément les arrivants
 * qui en ont besoin.
 *
 * L'ORDRE EST CELUI D'UN APPRENTISSAGE, pas celui d'une documentation : à quoi
 * sert l'outil, le vocabulaire, la journée, le geste, puis seulement les
 * tableaux. Quelqu'un qui n'a jamais ouvert un CRM ne commence pas par la liste
 * des neuf étapes.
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
          Écrit pour quelqu’un qui n’a jamais ouvert un outil de ce genre. À lire une fois en
          arrivant, et à rouvrir quand un geste ne revient pas. Rien de confidentiel ici : cette
          page se partage sans précaution.
        </p>
      </header>

      <section className="crm-panel p-5">
        <Titre>La vidéo</Titre>
        <p className="mb-4 text-sm text-[var(--crm-text-dim)]">
          Le tour complet, commenté, en une prise.
        </p>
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
            <p className="text-sm text-[var(--crm-text-dim)]">La vidéo n’est pas encore en ligne.</p>
            <p className="mt-1 text-xs text-[var(--crm-text-faint)]">
              Tout ce qui suit est utilisable dès maintenant, et se lit en dix minutes.
            </p>
          </div>
        )}
      </section>

      {/* ---- LE RÉCIT ------------------------------------------------------ */}
      {LECONS.map((lecon, i) => (
        <section key={lecon.titre} className="crm-panel p-5">
          <Titre>
            {i + 1}. {lecon.titre}
          </Titre>
          <p className="mb-3 text-xs text-[var(--crm-text-faint)]">{lecon.objectif}</p>
          <div className="flex flex-col gap-2.5">
            {lecon.paragraphes.map((p) => (
              <p key={p} className="crm-wrap text-sm leading-relaxed text-[var(--crm-text-dim)]">
                {p}
              </p>
            ))}
          </div>
          {lecon.gestes ? (
            <ol className="mt-4 flex flex-col gap-2">
              {lecon.gestes.map((g, n) => (
                <li
                  key={g}
                  className="flex gap-3 rounded-[10px] border border-[var(--crm-line-soft)] bg-[var(--crm-panel-2)] p-3"
                >
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-[var(--crm-gold)]">
                    {n + 1}
                  </span>
                  <span className="crm-wrap text-sm leading-relaxed text-[var(--crm-text-dim)]">
                    {g}
                  </span>
                </li>
              ))}
            </ol>
          ) : null}
        </section>
      ))}

      {/* ---- LES ÉTAPES ---------------------------------------------------- */}
      <section className="crm-panel p-5">
        <Titre>Les étapes, une par une</Titre>
        <p className="mb-4 text-xs text-[var(--crm-text-faint)]">
          Où en est la conversation. Les trois dernières sortent la personne de votre file de
          travail : elle n’attend plus rien de vous.
        </p>
        <ul className="flex flex-col gap-2">
          {ETAPES_EXPLIQUEES.map((e) => (
            <li
              key={e.label}
              className="rounded-[10px] border border-[var(--crm-line-soft)] bg-[var(--crm-panel-2)] p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-[var(--crm-text)]">{e.label}</span>
                {!e.active ? <span className="crm-chip">Hors file</span> : null}
                {!e.appelable ? <span className="crm-chip">On n’appelle plus</span> : null}
              </div>
              <p className="crm-wrap mt-1 text-sm text-[var(--crm-text-dim)]">{e.sens}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* ---- QUALIFICATION & ACTIVITÉS ------------------------------------- */}
      <section className="crm-panel p-5">
        <Titre>Les qualifications</Titre>
        <p className="mb-3 text-xs text-[var(--crm-text-faint)]">
          Ce que vous pensez du projet, après l’avoir eu au téléphone.
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {QUALIFICATIONS_EXPLIQUEES.map((q) => (
            <div
              key={q.label}
              className="rounded-[10px] border border-[var(--crm-line-soft)] p-3"
            >
              <p className="text-sm font-medium text-[var(--crm-text)]">{q.label}</p>
              <p className="crm-wrap mt-1 text-sm text-[var(--crm-text-dim)]">{q.quoi}</p>
              {/* La contrainte ne s'affiche que là où elle s'applique : répéter
                  « aucun motif exigé » sous trois cartes sur quatre est du bruit
                  qui dilue la seule qui compte. */}
              {q.motifRequis ? (
                <p className="crm-wrap mt-2 text-xs text-[var(--crm-text-faint)]">
                  Un motif est <strong className="font-medium">obligatoire</strong> : écarter sans
                  dire pourquoi n’apprend rien à celui qui reprendra la fiche.
                </p>
              ) : null}
            </div>
          ))}
        </div>

        <div className="mt-5 border-t border-[var(--crm-line-soft)] pt-4">
          <Titre>Ce qui s’est passé</Titre>
          <p className="mb-3 text-xs text-[var(--crm-text-faint)]">
            Les seules réponses possibles — un fait, jamais une intention.
          </p>
          <ul className="flex flex-col gap-1.5">
            {ACTIVITES_EXPLIQUEES.map((a) => (
              <li key={a.label} className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-[var(--crm-text-dim)]">{a.label}</span>
                {a.rappelle ? (
                  <span className="crm-chip">Le CRM proposera un rappel</span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---- LES PIÈGES ---------------------------------------------------- */}
      <section className="crm-panel p-5">
        <Titre>Les six erreurs classiques</Titre>
        <p className="mb-4 text-xs text-[var(--crm-text-faint)]">
          Celles qui ont réellement coûté du temps à l’équipe. Les lire une fois évite de les
          refaire.
        </p>
        <ul className="flex flex-col gap-3">
          {PIEGES.map((p) => (
            <li
              key={p.erreur}
              className="rounded-[10px] border border-[var(--crm-line-soft)] bg-[var(--crm-panel-2)] p-3"
            >
              <p className="crm-wrap text-sm font-medium text-[var(--crm-text)]">
                <span aria-hidden className="mr-1.5 text-[var(--crm-text-faint)]">
                  ✕
                </span>
                {p.erreur}
              </p>
              <p className="crm-wrap mt-1.5 pl-5 text-sm text-[var(--crm-text-dim)]">{p.aLaPlace}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* ---- VOTRE RÔLE ---------------------------------------------------- */}
      {role ? (
        <section className="crm-panel p-5">
          <Titre>Votre rôle</Titre>
          <p className="mt-2 text-sm font-medium text-[var(--crm-text)]">{roleLabels[role]}</p>
          <p className="crm-wrap mt-1 text-sm text-[var(--crm-text-dim)]">{ROLE_PERMISSIONS[role]}</p>
          <p className="mt-3 text-[11px] text-[var(--crm-text-faint)]">
            Votre menu ne montre que ce que votre rôle permet : on n’affiche pas une porte qu’on ne
            peut pas ouvrir. Si un écran vous manque pour travailler, demandez-le à un
            administrateur plutôt que de contourner.
          </p>
        </section>
      ) : null}

      <p className="pb-2 text-center text-[11px] text-[var(--crm-text-faint)]">
        Une question que cette page ne couvre pas ? Elle manque — dites-le, elle sera ajoutée ici
        plutôt que réexpliquée au téléphone.
      </p>
    </div>
  );
}
