import type { Metadata } from "next";
import Link from "next/link";
import { requireCrmSession } from "@/modules/crm/auth/session";
import { chargerCarteDeLaDemande } from "@/modules/buyers/crm/carte-demande.server";
import { remplissageEnClair, type RubriqueCarte } from "@/modules/buyers/crm/carte-demande";
import { SectionTitle } from "@/components/crm/ui";

export const metadata: Metadata = { title: "La carte de la demande" };

/**
 * CE QUE DEMANDENT LES GENS QU'ON A EN FACE, COMPTÉ.
 *
 * Jusqu'ici le CRM savait tout dire d'un dossier et rien de l'ensemble. On
 * pouvait lire que M. Untel cherche trois chambres à Cassis ; on ne pouvait pas
 * savoir que quarante personnes le cherchent aussi, ni que douze d'entre elles
 * bloquent sur le prix du bien qu'on leur propose. C'est pourtant cette
 * seconde question qui décide d'une baisse de prix, d'un rappel de vivier ou
 * d'un argumentaire.
 *
 * TROIS PARTIS PRIS TIENNENT CET ÉCRAN.
 *
 * 1. CHAQUE RUBRIQUE DIT SON TAUX DE REMPLISSAGE. « 441 dossiers entre 500 k€
 *    et 1 M€ » ne veut rien dire si l'on ignore que 276 autres n'ont déclaré
 *    aucun budget. Un rapport qui cache ses trous fait prendre des décisions
 *    sur du vide, et la fiche de recherche est encore neuve : la plupart des
 *    rubriques sont vides, et l'écran le dit au lieu de l'habiller.
 *
 * 2. ON NE COMPTE QUE CE QU'ON A LE DROIT DE VOIR. La fonction est
 *    `security invoker` : un commercial lit ses 891 dossiers, un
 *    administrateur les 1 723. Personne ne devine le portefeuille d'un
 *    collègue en lisant un total.
 *
 * 3. AUCUN NOM, AUCUN NUMÉRO. Ce sont des comptes, pas une liste. Pour joindre
 *    quelqu'un on passe par la boîte de réception, où le masquage des
 *    coordonnées s'applique.
 */
export default async function CarteDemandePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireCrmSession("/crm/acquereurs/carte-demande");
  const params = await searchParams;

  const bien = lireTexte(params.bien);
  const depuis = lireDate(params.depuis);
  const jusqua = lireDate(params.jusqua);

  const carte = await chargerCarteDeLaDemande(bien, depuis, jusqua);

  return (
    <div className="flex flex-col gap-5">
      <header>
        <p className="crm-eyebrow">CRM Acquéreurs</p>
        <h1 className="mt-1 text-2xl font-semibold text-[var(--crm-text)]">
          La carte de la demande
        </h1>
        <p className="mt-1 text-sm text-[var(--crm-text-dim)]">
          Ce que cherchent les acquéreurs, compté. Filtrez sur un bien pour voir ce que demandent
          les personnes qui s’y sont intéressées, et ce qui leur manque.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <Link prefetch={false} href="/crm/acquereurs" className="crm-btn crm-btn--sm crm-btn--ghost">
          ← Boîte de réception
        </Link>
      </div>

      {/* Le filtre est un formulaire GET : l'adresse porte la sélection, donc
          elle se partage, se met en favori et survit à un rechargement. */}
      <form method="get" className="crm-panel flex flex-wrap items-end gap-3 p-4">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1">
          <span className="crm-label">Sur quel bien</span>
          <select name="bien" defaultValue={bien ?? ""} className="crm-input">
            <option value="">Tous les dossiers que je vois</option>
            {carte.biens.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
                {b.city ? ` — ${b.city}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="crm-label">Arrivés depuis</span>
          <input type="date" name="depuis" defaultValue={depuis ?? ""} className="crm-input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="crm-label">Jusqu’au</span>
          <input type="date" name="jusqua" defaultValue={jusqua ?? ""} className="crm-input" />
        </label>
        <button type="submit" className="crm-btn crm-btn--primaire">
          Afficher
        </button>
        {bien || depuis || jusqua ? (
          <Link
            prefetch={false}
            href="/crm/acquereurs/carte-demande"
            className="crm-btn crm-btn--sm crm-btn--ghost"
          >
            Tout voir
          </Link>
        ) : null}
      </form>

      {carte.enErreur ? (
        <p className="crm-avertissement" role="status">
          Le rapport n’a pas pu être calculé. Rien n’est affiché plutôt que des zéros, qui se
          liraient comme une réponse.
        </p>
      ) : null}

      <p className="text-sm text-[var(--crm-text-dim)]">
        <strong className="text-[var(--crm-text)]">{carte.dossiers}</strong> dossier
        {carte.dossiers > 1 ? "s" : ""} dans ce périmètre
        {carte.bienRetenu ? (
          <>
            {" "}
            — intéressés par <strong>{carte.bienRetenu.label}</strong>
          </>
        ) : null}
        {depuis || jusqua ? (
          <>
            {" "}
            — arrivés {depuis ? `depuis le ${depuis}` : ""}
            {depuis && jusqua ? " " : ""}
            {jusqua ? `jusqu’au ${jusqua}` : ""}
          </>
        ) : null}
        .
      </p>

      {/* --- La confrontation, quand un bien est retenu ------------------- */}
      {carte.bienRetenu ? (
        <section className="crm-panel p-4">
          <SectionTitle
            eyebrow="Demande et bien"
            title={`Ce que ${carte.bienRetenu.label} ne donne pas`}
          />
          {carte.ecarts.length === 0 ? (
            <p className="text-sm text-[var(--crm-text-dim)]">
              Rien à confronter : soit personne n’a encore dit ce qu’il lui fallait, soit le bien
              n’a pas de surface ni de nombre de chambres saisis. Une comparaison faite sur une
              donnée manquante produit une phrase fausse qui a l’air d’un fait.
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-[var(--crm-line)]">
              {carte.ecarts.map((e, i) => (
                <li key={`${e.demande}-${i}`} className="flex flex-wrap items-baseline gap-x-2 py-1.5">
                  <span
                    aria-hidden
                    className={
                      e.manque ? "text-[var(--crm-danger)]" : "text-[var(--crm-text-faint)]"
                    }
                  >
                    {e.manque ? "✕" : "✓"}
                  </span>
                  <span className="text-sm text-[var(--crm-text)]">
                    <strong>{e.n}</strong> {e.n > 1 ? "dossiers" : "dossier"} : {e.demande}
                  </span>
                  <span className="text-[12px] text-[var(--crm-text-dim)]">— {e.offre}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {/* --- Les rubriques ------------------------------------------------ */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {carte.rubriques.map((r) => (
          <Rubrique key={r.cle} r={r} />
        ))}
      </div>

      <p className="text-xs text-[var(--crm-text-dim)]">
        Chaque rubrique compte les dossiers que vous avez le droit de voir, et dit combien d’entre
        eux ont répondu. Les parts se lisent sur le périmètre entier, pas sur les seuls dossiers
        renseignés : une zone citée par 3 dossiers sur 400 reste une zone citée par 3 dossiers.
      </p>
    </div>
  );
}

function Rubrique({ r }: { r: RubriqueCarte }) {
  return (
    <section className="crm-panel p-4">
      <SectionTitle eyebrow={r.sens} title={r.titre} />
      <p className="mb-2 text-[11px] text-[var(--crm-text-faint)]">{remplissageEnClair(r)}</p>

      {r.valeurs.length === 0 ? (
        <p className="text-sm text-[var(--crm-text-dim)]">
          Rien de renseigné. Cette information se note sur la fiche de recherche, au prochain
          appel.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {r.valeurs.map((v) => (
            <li key={v.cle} className="flex flex-col gap-0.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm text-[var(--crm-text)]">{v.label}</span>
                <span className="whitespace-nowrap text-[12px] text-[var(--crm-text-dim)]">
                  {v.n} · {pourcent(v.part)}
                </span>
              </div>
              {/* Une barre, pas un camembert : on compare des longueurs d'un
                  coup d'œil, et une rubrique à choix multiples ne fait pas 100 %. */}
              <div
                className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--crm-panel-2)]"
                aria-hidden
              >
                <div
                  className="h-full rounded-full bg-[var(--crm-univers)]"
                  style={{ width: `${Math.max(2, Math.round(v.part * 100))}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      {r.reste > 0 ? (
        <p className="mt-2 text-[11px] text-[var(--crm-text-faint)]">
          Et {r.reste} autre{r.reste > 1 ? "s" : ""} valeur{r.reste > 1 ? "s" : ""}, moins citée
          {r.reste > 1 ? "s" : ""}.
        </p>
      ) : null}
    </section>
  );
}

/** Un pourcentage se lit à l'unité ; le dixième donne une fausse précision. */
function pourcent(part: number): string {
  if (part <= 0) return "0 %";
  const p = Math.round(part * 100);
  return p === 0 ? "< 1 %" : `${p} %`;
}

function lireTexte(v: string | string[] | undefined): string | null {
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.trim() !== "" ? s.trim() : null;
}

/** Une date se vérifie avant de partir en base : `?depuis=hier` ne doit pas
    faire échouer la requête, il doit simplement ne rien filtrer. */
function lireDate(v: string | string[] | undefined): string | null {
  const s = lireTexte(v);
  if (!s) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}
