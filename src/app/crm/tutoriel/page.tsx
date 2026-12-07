import type { Metadata } from "next";
import { requireCrmSession } from "@/modules/crm/auth/session";
import { primaryRole, ROLE_PERMISSIONS } from "@/modules/crm/auth/roles";
import { roleLabels } from "@/modules/crm/labels";
import {
  ACTIVITES_EXPLIQUEES,
  LECONS,
  PARCOURS_ACTIF,
  PIEGES,
  QUALIFICATIONS_EXPLIQUEES,
  SORTIES_DE_FILE,
  lienIntegrationLoom,
  VIDEO_TUTORIEL,
  type EtapeExpliquee,
} from "@/modules/crm/tutoriel";
import Image from "next/image";

export const metadata: Metadata = { title: "Tutoriel" };

/** Titre de section, au même rang partout sur la page. */
function Titre({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--crm-text-dim)]">
      {children}
    </h2>
  );
}

/**
 * LA PASTILLE D'ÉTAPE, pleine — exactement celle du suivi commercial.
 *
 * Le fond porte la couleur de l'étape, l'encre vient de l'étape elle-même
 * (« mauvais numéro » est le seul repère noir, et le noir ne porte que du
 * blanc). Reproduire la pastille réelle, et non une approximation grise, est
 * tout l'intérêt : l'arrivant doit reconnaître dans le pipeline ce qu'il a vu
 * ici.
 */
function PastilleEtape({ etape }: { etape: EtapeExpliquee }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
      style={{ background: `var(${etape.couleur})`, color: `var(${etape.encre})` }}
    >
      <span aria-hidden>{etape.icone}</span>
      {etape.label}
    </span>
  );
}

/**
 * LA PASTILLE DE QUALIFICATION, en contour.
 *
 * Plein contre contour : c'est la convention du CRM, et c'est elle qui empêche
 * de confondre les deux notions. Une qualification dessinée pleine ressemblerait
 * à une étape, ce qui est précisément l'erreur que cette page combat.
 */
function PastilleQualification({ label, couleur }: { label: string; couleur: string }) {
  return (
    <span
      className="inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold"
      style={{ borderColor: `var(${couleur})`, color: `var(${couleur})` }}
    >
      {label}
    </span>
  );
}

/**
 * PAGE DE FORMATION — la prise en main du CRM.
 *
 * Elle n'affiche AUCUNE donnée de client : une vidéo, le schéma du parcours,
 * le récit d'une journée, les tableaux de référence dérivés du vocabulaire, les
 * pièges courants, et le texte éditorial des permissions du rôle connecté. Elle
 * est donc ouverte à tout membre du CRM, commercial compris — ce sont
 * précisément les arrivants qui en ont besoin.
 *
 * L'ORDRE EST CELUI D'UN APPRENTISSAGE, pas celui d'une documentation : la
 * vidéo, puis la carte du territoire, puis le récit, puis seulement les
 * tableaux de détail.
 *
 * LES COULEURS SONT CELLES DU PIPELINE, lues sur l'étape elle-même. La première
 * version de cette page affichait les neuf étapes en gris, dans une liste à
 * puces : l'arrivant apprenait neuf libellés, puis ouvrait un tableau de bord
 * où chaque étape porte une couleur et un repère que rien ne lui avait
 * présentés. Le schéma ci-dessous montre les pastilles telles qu'elles
 * apparaîtront à l'écran — c'est une légende, pas une décoration.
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
        <p className="mb-4 mt-1 text-sm text-[var(--crm-text-dim)]">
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

      {/* ---- LE SCHÉMA DU PARCOURS ----------------------------------------
          Il remplace l'ancienne liste grise des neuf étapes : même contenu —
          libellé, sens, et la nuance « on n'appelle plus » — mais dans l'ordre
          du parcours et avec la pastille réelle. Deux sections qui disaient la
          même chose n'en font plus qu'une. */}
      <section className="crm-panel p-5">
        <Titre>Le parcours, d’un bout à l’autre</Titre>
        <p className="mb-5 mt-1 text-sm text-[var(--crm-text-dim)]">
          Chaque personne occupe une case, et une seule. La couleur est celle que vous verrez dans
          le pipeline : apprenez-les ici, vous lirez le tableau d’un coup d’œil.
        </p>

        <ol className="flex flex-col">
          {PARCOURS_ACTIF.map((e, i) => {
            const suivante = PARCOURS_ACTIF[i + 1];
            return (
              <li key={e.valeur} className="relative flex gap-3 pb-4 last:pb-0">
                {/* Le trait de liaison, dégradé d'une couleur d'étape à la
                    suivante : il dit que ces cases se suivent, là où des
                    pastilles isolées ne le disaient pas. Décoratif, donc
                    masqué aux lecteurs d'écran — l'ordre de la liste porte
                    déjà l'information. */}
                {suivante ? (
                  <span
                    aria-hidden
                    className="absolute left-[13px] top-7 h-[calc(100%-1.75rem)] w-[2px] -translate-x-1/2 rounded-full"
                    style={{
                      background: `linear-gradient(to bottom, var(${e.couleur}), var(${suivante.couleur}))`,
                    }}
                  />
                ) : null}
                <span
                  aria-hidden
                  className="relative z-[1] grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full text-[12px] font-semibold"
                  style={{ background: `var(${e.couleur})`, color: `var(${e.encre})` }}
                >
                  {e.icone}
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--crm-text)]">{e.label}</span>
                    <span
                      className="text-[11px] font-semibold tabular-nums"
                      style={{ color: `var(${e.couleur})` }}
                    >
                      {i + 1}
                    </span>
                  </div>
                  <p className="crm-wrap mt-0.5 text-sm text-[var(--crm-text-dim)]">{e.sens}</p>
                </div>
              </li>
            );
          })}
        </ol>

        {/* Les sorties de file, visiblement détachées du parcours : elles ne
            sont pas une septième étape qu'on atteindrait après la sixième. On
            y tombe depuis n'importe quelle case. */}
        <div className="mt-5 border-t border-dashed border-[var(--crm-line)] pt-4">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--crm-text-faint)]">
            Les sorties, depuis n’importe quelle case
          </p>
          <p className="crm-wrap mt-1 text-sm text-[var(--crm-text-dim)]">
            Ces trois cases sortent la personne de votre file de travail : elle n’attend plus rien
            de vous, et elle ne remontera pas d’elle-même dans « à contacter ».
          </p>
          <ul className="mt-3 flex flex-col gap-2">
            {SORTIES_DE_FILE.map((e) => (
              <li key={e.valeur} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <PastilleEtape etape={e} />
                <span className="crm-wrap text-sm text-[var(--crm-text-dim)]">{e.sens}</span>
                {e.appelable ? (
                  <span className="crm-chip">On peut encore appeler</span>
                ) : (
                  <span className="crm-chip">On n’appelle plus</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---- LES DEUX AXES -------------------------------------------------
          Le schéma qui manquait. Confondre l'étape et la qualification est
          l'erreur documentée du vocabulaire — celle qui faisait rester un
          « non qualifié » dans la file des gens à contacter. Deux colonnes et
          deux formes de pastille le disent plus vite qu'un paragraphe. */}
      <section className="crm-panel p-5">
        <Titre>Deux informations, jamais la même</Titre>
        <p className="mb-4 mt-1 text-sm text-[var(--crm-text-dim)]">
          Sur une fiche, vous voyez toujours ces deux pastilles côte à côte. Elles ne parlent pas de
          la même chose, et bouger l’une ne bouge pas l’autre.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div
            className="rounded-[10px] border border-[var(--crm-line-soft)] bg-[var(--crm-panel-2)] p-4"
            style={{ borderLeftWidth: "3px", borderLeftColor: "var(--crm-acq-r1_planifie)" }}
          >
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--crm-text-faint)]">
              L’étape — pastille pleine
            </p>
            <div className="mt-2.5">
              {PARCOURS_ACTIF[2] ? <PastilleEtape etape={PARCOURS_ACTIF[2]} /> : null}
            </div>
            <p className="crm-wrap mt-2.5 text-sm text-[var(--crm-text-dim)]">
              <strong className="font-medium text-[var(--crm-text)]">Où en est la conversation.</strong>{" "}
              Un fait : un rendez-vous est posé, ou il ne l’est pas. Elle change quand il se passe
              quelque chose.
            </p>
          </div>
          <div
            className="rounded-[10px] border border-[var(--crm-line-soft)] bg-[var(--crm-panel-2)] p-4"
            style={{ borderLeftWidth: "3px", borderLeftColor: "var(--crm-acq-q-gros_potentiel)" }}
          >
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--crm-text-faint)]">
              La qualification — pastille en contour
            </p>
            <div className="mt-2.5">
              {QUALIFICATIONS_EXPLIQUEES[2] ? (
                <PastilleQualification
                  label={QUALIFICATIONS_EXPLIQUEES[2].label}
                  couleur={QUALIFICATIONS_EXPLIQUEES[2].couleur}
                />
              ) : null}
            </div>
            <p className="crm-wrap mt-2.5 text-sm text-[var(--crm-text-dim)]">
              <strong className="font-medium text-[var(--crm-text)]">Ce que vous en pensez.</strong>{" "}
              Un jugement, posé par quelqu’un qui a eu la personne au téléphone. Jamais déduit d’un
              budget déclaré.
            </p>
          </div>
        </div>
        <p className="crm-wrap mt-3 text-xs text-[var(--crm-text-faint)]">
          Qualifier quelqu’un ne le déplace pas dans le pipeline, et le déplacer ne le juge pas. Un
          gros potentiel peut attendre en vivier ; quelqu’un à contacter peut n’être pas encore
          qualifié. Une troisième notion existe, l’issue commerciale — gagné, perdu — mais elle
          appartient à l’affaire, donc au bien : quelqu’un peut acheter une villa et ne jamais
          donner suite sur une autre.
        </p>
      </section>

      {/* ---- LE RÉCIT ------------------------------------------------------ */}
      {LECONS.map((lecon, i) => (
        <section key={lecon.titre} className="crm-panel p-5">
          <div className="flex items-baseline gap-2.5">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--crm-gold)] text-[12px] font-bold tabular-nums text-[var(--crm-on-accent)]">
              {i + 1}
            </span>
            <Titre>{lecon.titre}</Titre>
          </div>
          <p className="mb-3 mt-1.5 text-xs text-[var(--crm-text-faint)]">{lecon.objectif}</p>
          {/* La capture vient AVANT le texte : on reconnaît l'écran dont on
              parle, puis on lit. L'inverse oblige à relire une fois l'image
              vue. `unoptimized` parce que ces images sont déjà en webp à la
              bonne largeur — les repasser à la moulinette ne gagnerait rien. */}
          {lecon.illustration ? (
            <figure className="mb-4">
              <Image
                src={`/tutoriel/${lecon.illustration.fichier}`}
                alt={lecon.illustration.alt}
                width={1600}
                height={1000}
                unoptimized
                className="w-full rounded-[10px] border border-[var(--crm-line-soft)]"
              />
              <figcaption className="mt-2 text-xs leading-relaxed text-[var(--crm-text-faint)]">
                {lecon.illustration.legende}
              </figcaption>
            </figure>
          ) : null}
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
                  style={{ borderLeftWidth: "3px", borderLeftColor: "var(--crm-gold)" }}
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

      {/* ---- QUALIFICATION & ACTIVITÉS ------------------------------------- */}
      <section className="crm-panel p-5">
        <Titre>Les quatre qualifications</Titre>
        <p className="mb-3 mt-1 text-sm text-[var(--crm-text-dim)]">
          Ce que vous pensez du projet, après l’avoir eu au téléphone.
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {QUALIFICATIONS_EXPLIQUEES.map((q) => (
            <div
              key={q.valeur}
              className="rounded-[10px] border border-[var(--crm-line-soft)] bg-[var(--crm-panel-2)] p-3"
              style={{ borderLeftWidth: "3px", borderLeftColor: `var(${q.couleur})` }}
            >
              <PastilleQualification label={q.label} couleur={q.couleur} />
              <p className="crm-wrap mt-2 text-sm text-[var(--crm-text-dim)]">{q.quoi}</p>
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
          <p className="mb-3 mt-1 text-sm text-[var(--crm-text-dim)]">
            Les seules réponses possibles, après un appel — un fait, jamais une intention.
          </p>
          <ul className="flex flex-wrap gap-2">
            {ACTIVITES_EXPLIQUEES.map((a) => (
              <li
                key={a.label}
                className="flex flex-wrap items-center gap-2 rounded-[10px] border border-[var(--crm-line-soft)] bg-[var(--crm-panel-2)] px-3 py-2"
              >
                <span className="text-sm text-[var(--crm-text)]">{a.label}</span>
                {a.rappelle ? (
                  <span
                    className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                    style={{
                      background: "color-mix(in oklab, var(--crm-warning) 18%, transparent)",
                      color: "var(--crm-warning)",
                    }}
                  >
                    rappel proposé
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---- LES PIÈGES ---------------------------------------------------- */}
      <section className="crm-panel p-5">
        <Titre>Les six erreurs classiques</Titre>
        <p className="mb-4 mt-1 text-sm text-[var(--crm-text-dim)]">
          Celles qui ont réellement coûté du temps à l’équipe. Les lire une fois évite de les
          refaire.
        </p>
        <ul className="flex flex-col gap-3">
          {PIEGES.map((p) => (
            <li
              key={p.erreur}
              className="rounded-[10px] border border-[var(--crm-line-soft)] bg-[var(--crm-panel-2)] p-3"
              style={{ borderLeftWidth: "3px", borderLeftColor: "var(--crm-danger)" }}
            >
              <p className="crm-wrap text-sm font-medium text-[var(--crm-text)]">
                <span aria-hidden className="mr-1.5 text-[var(--crm-danger)]">
                  ✕
                </span>
                {p.erreur}
              </p>
              <p className="crm-wrap mt-1.5 pl-5 text-sm text-[var(--crm-text-dim)]">
                <span aria-hidden className="mr-1.5 text-[var(--crm-success)]">
                  ✓
                </span>
                {p.aLaPlace}
              </p>
            </li>
          ))}
        </ul>
      </section>

      {/* ---- VOTRE RÔLE ---------------------------------------------------- */}
      {role ? (
        <section
          className="crm-panel p-5"
          style={{ borderLeftWidth: "3px", borderLeftColor: "var(--crm-azur)" }}
        >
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
