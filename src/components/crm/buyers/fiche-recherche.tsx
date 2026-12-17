"use client";

import { useState } from "react";
import {
  ajouterTagRechercheAction,
  creerTacheReveilAction,
  enregistrerFicheRechercheAction,
} from "@/modules/buyers/crm/actions";
import {
  BUDGET_SOURCES,
  BUDGET_SOURCE_LABELS,
  CANAL_LABELS,
  CANAUX,
  CHAMP_LABELS,
  DECISION_MODES,
  DECISION_MODE_LABELS,
  FAMILLES_TAG,
  FAMILLE_TAG_LABELS,
  FINANCEMENTS,
  FINANCEMENT_LABELS,
  HORIZON_LABELS,
  HORIZON_TRANCHES,
  NEUF_OU_ANCIEN,
  NEUF_OU_ANCIEN_LABELS,
  ORIGINE_LABELS,
  USAGES,
  USAGE_LABELS,
  ceQuiManque,
  ficheDepuisLigne,
  provenancesDepuisLignes,
  type FamilleTag,
  type LigneCriteres,
  type LigneProvenance,
  type ProvenanceChamp,
} from "@/modules/buyers/crm/fiche-recherche";
/* Le frein vient du vocabulaire partagé : la fiche le saisit, la carte de la
   demande le compte, et il n’existe qu’une seule liste. */
import { FREINS } from "@/modules/buyers/crm/vocabulaire";
import { FieldError, Saved, parseNumber, useAction } from "@/components/crm/property/shared";
import { FicheDepuisNote } from "./fiche-depuis-note";
import { formatDate } from "@/modules/crm/format";

/**
 * LA FICHE DE RECHERCHE : ce que cette personne cherche, et d'où on le sait.
 *
 * Elle n'existait nulle part dans le produit. Un formulaire de critères vivait
 * bien dans le code, mais il n'était monté sur aucun écran : personne ne
 * pouvait renseigner une zone, un budget ou une échéance. D'où l'état de la
 * base avant cet écran — 1 budget chiffré pour 1 715 fiches, et des « zones
 * recherchées » qui n'étaient que la trace du bien cliqué.
 *
 * Deux principes tiennent tout l'écran :
 *
 * 1. CHAQUE VALEUR PORTE SA PROVENANCE. « Déduit du bien cliqué » n'est pas
 *    « dit au téléphone », et « proposé par l'IA » n'est vrai que lorsqu'un
 *    humain l'a validé. Sans cette distinction, un commercial lit « cherche à
 *    Font-Romeu » et appelle pour un bien que la personne n'a jamais demandé.
 *
 * 2. CHAQUE BLOC S'ENREGISTRE SEUL. L'enregistrement est un patch : noter le
 *    budget ne réécrit pas la zone qu'un collègue vient d'ajouter. C'est
 *    exactement ce qui se passait avec l'ancien formulaire, qui renvoyait la
 *    fiche entière à chaque fois.
 */

// ---------------------------------------------------------------- Provenance
function Pastille({ p }: { p: ProvenanceChamp | undefined }) {
  if (!p) {
    return <span className="text-[11px] text-[var(--crm-text-faint)]">Jamais renseigné</span>;
  }
  /* Une valeur proposée par l'IA et non validée n'est PAS une information : on
     le dit à l'endroit où elle est lue, pas dans une note de bas de page. */
  if (p.origine === "ia" && !p.valideLe) {
    return (
      <span className="text-[11px] font-semibold text-[var(--crm-warning)]">
        Proposé par l’IA, à valider
      </span>
    );
  }
  const libelle = ORIGINE_LABELS[p.origine as keyof typeof ORIGINE_LABELS] ?? p.origine;
  return (
    <span className="text-[11px] text-[var(--crm-text-faint)]">
      {libelle}
      {p.renseigneLe ? ` · ${formatDate(p.renseigneLe)}` : ""}
    </span>
  );
}

function EnTeteBloc({
  titre,
  champs,
  provenances,
}: {
  titre: string;
  champs: readonly string[];
  provenances: Map<string, ProvenanceChamp>;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h4 className="text-[13px] font-semibold text-[var(--crm-text)]">{titre}</h4>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
        {champs.map((c) => (
          <span key={c} className="whitespace-nowrap">
            <span className="text-[11px] text-[var(--crm-text-faint)]">
              {CHAMP_LABELS[c as keyof typeof CHAMP_LABELS] ?? c} :{" "}
            </span>
            <Pastille p={provenances.get(c)} />
          </span>
        ))}
      </div>
    </div>
  );
}

function Bloc({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-[12px] border border-[var(--crm-line)] bg-[var(--crm-panel-2)] p-3">
      {children}
    </div>
  );
}

function BoutonEnregistrer({
  pending,
  done,
  onClick,
  libelle = "Enregistrer",
}: {
  pending: boolean;
  done: boolean;
  onClick: () => void;
  libelle?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="crm-btn crm-btn--sm" disabled={pending} onClick={onClick}>
        {pending ? "…" : libelle}
      </button>
      <Saved show={done} />
    </div>
  );
}

/** Une liste séparée par des virgules, nettoyée. */
function enListe(brut: string): string[] {
  return brut
    .split(",")
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
}

function euros(cents: number | null): string {
  return cents == null ? "" : String(Math.round(cents / 100));
}

// ------------------------------------------------------------------- Critères
function SelecteurCriteres({
  titre, 
  aide,
  valeur,
  exclus,
  disponibles,
  onChange,
  desactive,
}: {
  titre: string;
  aide: string;
  valeur: string[];
  exclus: string[];
  disponibles: { slug: string; label: string; famille: string }[];
  onChange: (v: string[]) => void;
  desactive: boolean;
}) {
  const parFamille = new Map<string, { slug: string; label: string }[]>();
  for (const t of disponibles) {
    const liste = parFamille.get(t.famille) ?? [];
    liste.push({ slug: t.slug, label: t.label });
    parFamille.set(t.famille, liste);
  }

  const basculer = (slug: string) => {
    if (valeur.includes(slug)) onChange(valeur.filter((v) => v !== slug));
    else onChange([...valeur, slug]);
  };

  return (
    <div className="flex flex-col gap-1.5">
      <span className="crm-label">{titre}</span>
      <p className="text-[11px] text-[var(--crm-text-faint)]">{aide}</p>
      {FAMILLES_TAG.filter((f) => (parFamille.get(f) ?? []).length > 0).map((famille) => (
        <div key={famille} className="flex flex-col gap-1">
          <span className="text-[11px] uppercase tracking-wide text-[var(--crm-text-faint)]">
            {FAMILLE_TAG_LABELS[famille]}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {(parFamille.get(famille) ?? []).map((t) => {
              const choisi = valeur.includes(t.slug);
              /* Un critère déjà posé de l'autre côté est montré, mais bloqué :
                 le déclencheur en base refuse qu'un critère soit à la fois
                 indispensable et éliminatoire, et un refus sans explication
                 vaut moins qu'un bouton qui dit pourquoi. */
              const bloque = exclus.includes(t.slug);
              return (
                <button
                  key={t.slug}
                  type="button"
                  disabled={desactive || bloque}
                  title={bloque ? "Déjà posé dans l’autre liste" : undefined}
                  onClick={() => basculer(t.slug)}
                  className={`rounded-full border px-2 py-0.5 text-[12px] ${
                    choisi
                      ? "border-[var(--crm-univers)] bg-[var(--crm-panel)] font-semibold text-[var(--crm-text)]"
                      : "border-[var(--crm-line)] text-[var(--crm-text-faint)]"
                  } ${bloque ? "opacity-40" : ""}`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function AjouterUnCritere() {
  const { pending, error, done, run } = useAction();
  const [label, setLabel] = useState("");
  const [famille, setFamille] = useState<FamilleTag>("autre");

  return (
    <div className="flex flex-col gap-1">
      <span className="crm-label">Ajouter un critère à la liste commune</span>
      <div className="flex flex-wrap items-end gap-2">
        <input
          className="crm-input max-w-[220px]"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Proche d’un golf…"
        />
        <select
          className="crm-input max-w-[180px]"
          value={famille}
          onChange={(e) => setFamille(e.target.value as FamilleTag)}
        >
          {FAMILLES_TAG.map((f) => (
            <option key={f} value={f}>
              {FAMILLE_TAG_LABELS[f]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="crm-btn crm-btn--sm"
          disabled={pending || label.trim().length < 2}
          onClick={() => run(() => ajouterTagRechercheAction({ label, famille }))}
        >
          {pending ? "…" : "Ajouter"}
        </button>
        <Saved show={done} />
      </div>
      <p className="text-[11px] text-[var(--crm-text-faint)]">
        La liste est commune aux acquéreurs et aux biens : c’est elle qui permet de mettre un bien
        en face d’une recherche. Un critère déjà présent n’est pas dupliqué.
      </p>
      <FieldError error={error} />
    </div>
  );
}

// ------------------------------------------------------------------- L'écran
export function FicheDeRecherche({
  buyerProfileId,
  ligne,
  provenances,
  criteresDisponibles,
  modifiable,
  lectureIaDisponible = false,
}: {
  buyerProfileId: string;
  ligne: LigneCriteres | null;
  provenances: readonly LigneProvenance[];
  criteresDisponibles: { slug: string; label: string; famille: string }[];
  modifiable: boolean;
  /** Faux si la clé d'API manque : le bloc de lecture ne s'affiche pas. */
  lectureIaDisponible?: boolean;
}) {
  const fiche = ficheDepuisLigne(ligne);
  const prov = provenancesDepuisLignes(provenances);
  const manque = ceQuiManque(fiche, [...prov.values()]);

  return (
    <div className="flex flex-col gap-3">
      {/* EN TÊTE, ET PAS EN BAS. C'est le geste qui remplit la fiche ; le
          mettre après cinq blocs de formulaire reviendrait à le réserver à
          ceux qui ont déjà fait le travail à la main. */}
      {modifiable ? (
        <FicheDepuisNote buyerProfileId={buyerProfileId} disponible={lectureIaDisponible} />
      ) : null}

      {manque.length > 0 ? (
        <p className="rounded-[10px] border border-[var(--crm-line)] bg-[var(--crm-panel-2)] px-3 py-2 text-[12.5px] text-[var(--crm-text)]">
          Au prochain appel, il reste à demander : <strong>{manque.join(", ")}</strong>.
        </p>
      ) : null}

      <BlocZones
        buyerProfileId={buyerProfileId}
        fiche={fiche}
        provenances={prov}
        modifiable={modifiable}
      />
      <BlocProjet
        buyerProfileId={buyerProfileId}
        fiche={fiche}
        provenances={prov}
        modifiable={modifiable}
      />
      <BlocHorizon
        buyerProfileId={buyerProfileId}
        fiche={fiche}
        provenances={prov}
        modifiable={modifiable}
      />
      <BlocCriteres
        buyerProfileId={buyerProfileId}
        fiche={fiche}
        provenances={prov}
        criteresDisponibles={criteresDisponibles}
        modifiable={modifiable}
      />
      <BlocFrein
        buyerProfileId={buyerProfileId}
        fiche={fiche}
        provenances={prov}
        modifiable={modifiable}
      />
      <BlocContexte
        buyerProfileId={buyerProfileId}
        fiche={fiche}
        provenances={prov}
        modifiable={modifiable}
      />
    </div>
  );
}

type BlocProps = {
  buyerProfileId: string;
  fiche: ReturnType<typeof ficheDepuisLigne>;
  provenances: Map<string, ProvenanceChamp>;
  modifiable: boolean;
};

// --- Zones -------------------------------------------------------------------
function BlocZones({ buyerProfileId, fiche, provenances, modifiable }: BlocProps) {
  const { pending, error, done, run } = useAction();
  const [zones, setZones] = useState(fiche.locations.join(", "));
  const [exclues, setExclues] = useState(fiche.zonesExclues.join(", "));
  const [rayon, setRayon] = useState(fiche.rayonKm == null ? "" : String(fiche.rayonKm));
  const [types, setTypes] = useState(fiche.propertyTypes.join(", "));
  const [local, setLocal] = useState<string | null>(null);

  const submit = () => {
    const r = parseNumber(rayon);
    if (r === undefined) {
      setLocal("Rayon invalide : indiquez un nombre de kilomètres.");
      return;
    }
    setLocal(null);
    run(() =>
      enregistrerFicheRechercheAction({
        buyerProfileId,
        patch: {
          locations: enListe(zones),
          zonesExclues: enListe(exclues),
          rayonKm: r,
          propertyTypes: enListe(types),
        },
      }),
    );
  };

  return (
    <Bloc>
      <EnTeteBloc titre="Où, et quoi" champs={["zones", "types"]} provenances={provenances} />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Zones recherchées</span>
          <input
            className="crm-input"
            value={zones}
            onChange={(e) => setZones(e.target.value)}
            placeholder="cassis, la ciotat…"
            disabled={!modifiable}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Zones exclues</span>
          <input
            className="crm-input"
            value={exclues}
            onChange={(e) => setExclues(e.target.value)}
            placeholder="bord de route, centre-ville…"
            disabled={!modifiable}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Rayon accepté (km)</span>
          <input
            className="crm-input"
            inputMode="numeric"
            value={rayon}
            onChange={(e) => setRayon(e.target.value)}
            placeholder="Non renseigné"
            disabled={!modifiable}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Types de bien</span>
          <input
            className="crm-input"
            value={types}
            onChange={(e) => setTypes(e.target.value)}
            placeholder="villa, chalet…"
            disabled={!modifiable}
          />
        </label>
      </div>
      {modifiable ? <BoutonEnregistrer pending={pending} done={done} onClick={submit} /> : null}
      <FieldError error={local ?? error} />
    </Bloc>
  );
}

// --- Projet, budget, financement ---------------------------------------------
function BlocProjet({ buyerProfileId, fiche, provenances, modifiable }: BlocProps) {
  const { pending, error, done, run } = useAction();
  const [usage, setUsage] = useState(fiche.projectNature ?? "");
  const [neuf, setNeuf] = useState(fiche.neufOuAncien ?? "");
  const [min, setMin] = useState(euros(fiche.budgetMinCents));
  const [max, setMax] = useState(euros(fiche.budgetMaxCents));
  const [source, setSource] = useState(fiche.budgetSource ?? "");
  const [financement, setFinancement] = useState(fiche.financing ?? "");
  const [vente, setVente] = useState(fiche.ventePrealable);
  const [bien, setBien] = useState(fiche.bienAVendre ?? "");
  const [local, setLocal] = useState<string | null>(null);

  const submit = () => {
    const a = parseNumber(min);
    const b = parseNumber(max);
    if (a === undefined || b === undefined) {
      setLocal("Budget invalide : saisissez un montant en euros.");
      return;
    }
    if (a != null && b != null && b < a) {
      setLocal("Le budget maximal doit être supérieur au budget minimal.");
      return;
    }
    setLocal(null);
    run(() =>
      enregistrerFicheRechercheAction({
        buyerProfileId,
        patch: {
          projectNature: usage || null,
          neufOuAncien: neuf || null,
          budgetMinCents: a == null ? null : Math.round(a * 100),
          budgetMaxCents: b == null ? null : Math.round(b * 100),
          budgetSource: source || null,
          financing: financement || null,
          ventePrealable: vente,
          bienAVendre: vente ? bien.trim() || null : null,
        },
      }),
    );
  };

  return (
    <Bloc>
      <EnTeteBloc
        titre="Le projet et son budget"
        champs={["usage", "budget", "financement"]}
        provenances={provenances}
      />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Usage</span>
          <select
            className="crm-input"
            value={usage}
            onChange={(e) => setUsage(e.target.value)}
            disabled={!modifiable}
          >
            <option value="">Non renseigné</option>
            {USAGES.map((u) => (
              <option key={u} value={u}>
                {USAGE_LABELS[u]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Neuf ou ancien</span>
          <select
            className="crm-input"
            value={neuf}
            onChange={(e) => setNeuf(e.target.value)}
            disabled={!modifiable}
          >
            <option value="">Non renseigné</option>
            {NEUF_OU_ANCIEN.map((n) => (
              <option key={n} value={n}>
                {NEUF_OU_ANCIEN_LABELS[n]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Budget minimal (€)</span>
          <input
            className="crm-input"
            inputMode="decimal"
            value={min}
            onChange={(e) => setMin(e.target.value)}
            placeholder="Non renseigné"
            disabled={!modifiable}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Budget maximal (€)</span>
          <input
            className="crm-input"
            inputMode="decimal"
            value={max}
            onChange={(e) => setMax(e.target.value)}
            placeholder="Non renseigné"
            disabled={!modifiable}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">D’où vient ce budget</span>
          <select
            className="crm-input"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            disabled={!modifiable}
          >
            <option value="">Non renseigné</option>
            {BUDGET_SOURCES.map((s) => (
              <option key={s} value={s}>
                {BUDGET_SOURCE_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Financement</span>
          <select
            className="crm-input"
            value={financement}
            onChange={(e) => setFinancement(e.target.value)}
            disabled={!modifiable}
          >
            <option value="">Non renseigné</option>
            {FINANCEMENTS.map((f) => (
              <option key={f} value={f}>
                {FINANCEMENT_LABELS[f]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex items-center gap-2 text-[13px] text-[var(--crm-text)]">
        <input
          type="checkbox"
          checked={vente}
          onChange={(e) => setVente(e.target.checked)}
          disabled={!modifiable}
        />
        L’achat dépend de la vente d’un bien
      </label>
      {vente ? (
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Lequel, et où il en est</span>
          <input
            className="crm-input"
            value={bien}
            onChange={(e) => setBien(e.target.value)}
            placeholder="Appartement à Lyon 6, sous compromis…"
            disabled={!modifiable}
          />
        </label>
      ) : null}
      {modifiable ? <BoutonEnregistrer pending={pending} done={done} onClick={submit} /> : null}
      <FieldError error={local ?? error} />
    </Bloc>
  );
}

// --- Horizon -------------------------------------------------------------------
function BlocHorizon({ buyerProfileId, fiche, provenances, modifiable }: BlocProps) {
  const { pending, error, done, run } = useAction();
  const relance = useAction();
  const [tranche, setTranche] = useState(fiche.horizonTranche ?? "");
  const [date, setDate] = useState(fiche.horizonDate ?? "");

  const submit = () =>
    run(() =>
      enregistrerFicheRechercheAction({
        buyerProfileId,
        patch: {
          horizonTranche: tranche || null,
          horizonDate: date || null,
        },
      }),
    );

  return (
    <Bloc>
      <EnTeteBloc titre="Quand" champs={["horizon"]} provenances={provenances} />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Horizon annoncé</span>
          <select
            className="crm-input"
            value={tranche}
            onChange={(e) => setTranche(e.target.value)}
            disabled={!modifiable}
          >
            <option value="">Non renseigné</option>
            {HORIZON_TRANCHES.map((t) => (
              <option key={t} value={t}>
                {HORIZON_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Date visée, si elle est connue</span>
          <input
            className="crm-input"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            disabled={!modifiable}
          />
        </label>
      </div>
      <p className="text-[11px] text-[var(--crm-text-faint)]">
        {fiche.reveilLe ? (
          <>
            Remonte dans « À réveiller » le <strong>{formatDate(fiche.reveilLe)}</strong>
            {fiche.horizonPoseLe ? ` (horizon noté le ${formatDate(fiche.horizonPoseLe)})` : ""}
            {fiche.reveilALaMain ? " — échéance posée à la main" : ""}
          </>
        ) : (
          "Sans horizon, ce dossier ne remonte jamais de lui-même : c’est l’horizon qui fait revenir un acquéreur au bon moment."
        )}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {modifiable ? <BoutonEnregistrer pending={pending} done={done} onClick={submit} /> : null}
        {modifiable && fiche.reveilLe ? (
          <button
            type="button"
            className="crm-btn crm-btn--sm crm-btn--ghost"
            disabled={relance.pending}
            onClick={() => relance.run(() => creerTacheReveilAction({ buyerProfileId }))}
          >
            {relance.pending ? "…" : "Poser la relance"}
          </button>
        ) : null}
        <Saved show={relance.done} />
      </div>
      <FieldError error={error ?? relance.error} />
    </Bloc>
  );
}

// --- Critères et minimums ------------------------------------------------------
function BlocCriteres({
  buyerProfileId,
  fiche,
  provenances,
  criteresDisponibles,
  modifiable,
}: BlocProps & { criteresDisponibles: { slug: string; label: string; famille: string }[] }) {
  const { pending, error, done, run } = useAction();
  const [indispensables, setIndispensables] = useState(fiche.tagsIndispensables);
  const [eliminatoires, setEliminatoires] = useState(fiche.tagsEliminatoires);
  const [surface, setSurface] = useState(fiche.surfaceMinM2 == null ? "" : String(fiche.surfaceMinM2));
  const [terrain, setTerrain] = useState(fiche.terrainMinM2 == null ? "" : String(fiche.terrainMinM2));
  const [chambres, setChambres] = useState(fiche.chambresMin == null ? "" : String(fiche.chambresMin));
  const [stationnements, setStationnements] = useState(
    fiche.stationnementsMin == null ? "" : String(fiche.stationnementsMin),
  );
  const [local, setLocal] = useState<string | null>(null);

  const submit = () => {
    const mesures = {
      surfaceMinM2: parseNumber(surface),
      terrainMinM2: parseNumber(terrain),
      chambresMin: parseNumber(chambres),
      stationnementsMin: parseNumber(stationnements),
    };
    if (Object.values(mesures).some((v) => v === undefined)) {
      setLocal("Un des minimums n’est pas un nombre.");
      return;
    }
    setLocal(null);
    run(() =>
      enregistrerFicheRechercheAction({
        buyerProfileId,
        patch: {
          tagsIndispensables: indispensables,
          tagsEliminatoires: eliminatoires,
          surfaceMinM2: mesures.surfaceMinM2 as number | null,
          terrainMinM2: mesures.terrainMinM2 as number | null,
          chambresMin: mesures.chambresMin as number | null,
          stationnementsMin: mesures.stationnementsMin as number | null,
        },
      }),
    );
  };

  return (
    <Bloc>
      <EnTeteBloc
        titre="Ce qui compte, et ce qui élimine"
        champs={["indispensables", "eliminatoires", "minimums"]}
        provenances={provenances}
      />
      <SelecteurCriteres
        titre="Indispensables"
        aide="Sans ça, la personne ne visite pas."
        valeur={indispensables}
        exclus={eliminatoires}
        disponibles={criteresDisponibles}
        onChange={setIndispensables}
        desactive={!modifiable}
      />
      <SelecteurCriteres
        titre="Éliminatoires"
        aide="Avec ça, c’est non, quel que soit le reste."
        valeur={eliminatoires}
        exclus={indispensables}
        disponibles={criteresDisponibles}
        onChange={setEliminatoires}
        desactive={!modifiable}
      />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Surface min. (m²)</span>
          <input
            className="crm-input"
            inputMode="numeric"
            value={surface}
            onChange={(e) => setSurface(e.target.value)}
            disabled={!modifiable}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Terrain min. (m²)</span>
          <input
            className="crm-input"
            inputMode="numeric"
            value={terrain}
            onChange={(e) => setTerrain(e.target.value)}
            disabled={!modifiable}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Chambres min.</span>
          <input
            className="crm-input"
            inputMode="numeric"
            value={chambres}
            onChange={(e) => setChambres(e.target.value)}
            disabled={!modifiable}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Stationnements min.</span>
          <input
            className="crm-input"
            inputMode="numeric"
            value={stationnements}
            onChange={(e) => setStationnements(e.target.value)}
            disabled={!modifiable}
          />
        </label>
      </div>
      {modifiable ? (
        <>
          <BoutonEnregistrer pending={pending} done={done} onClick={submit} />
          <AjouterUnCritere />
        </>
      ) : null}
      <FieldError error={local ?? error} />
    </Bloc>
  );
}

// --- Ce qui bloque -----------------------------------------------------------
/**
 * UN MOT QUI SE COMPTE, À CÔTÉ DU TEXTE QUI RACONTE.
 *
 * Le motif d'un dossier écarté était déjà noté, mais en texte libre. Sept
 * dossiers disaient la même chose de six façons : « Trop cher », « Pas le
 * budget », « Budget incompatible »… Impossible de répondre à la question qui
 * compte vraiment : sur ce bien, combien de personnes bloquent sur le prix ?
 *
 * Le frein ne remplace pas la note. Il la double d'un mot qu'une machine peut
 * additionner. Et il vit ICI, dans la fiche de recherche, pas à côté de la
 * qualification : un frein n'attend pas qu'on écarte le dossier. « Doit vendre
 * avant » est une information de travail, pas un échec.
 */
function BlocFrein({ buyerProfileId, fiche, provenances, modifiable }: BlocProps) {
  const { pending, error, done, run } = useAction();
  const [frein, setFrein] = useState(fiche.frein ?? "");

  const submit = () =>
    run(() =>
      enregistrerFicheRechercheAction({
        buyerProfileId,
        patch: { frein: frein || null },
      }),
    );

  return (
    <Bloc>
      <EnTeteBloc titre="Ce qui bloque" champs={["frein"]} provenances={provenances} />
      <label className="flex min-w-0 flex-col gap-1">
        <span className="crm-label">Le frein principal, en un mot</span>
        <select
          className="crm-input"
          value={frein}
          onChange={(e) => setFrein(e.target.value)}
          disabled={!modifiable}
        >
          <option value="">Rien ne bloque, ou on ne sait pas encore</option>
          {FREINS.map((f) => (
            <option key={f.valeur} value={f.valeur}>
              {f.label}
            </option>
          ))}
        </select>
      </label>
      <p className="text-[11px] text-[var(--crm-text-faint)]">
        Ce mot se compte : il alimente la carte de la demande, qui dit sur quoi bloquent les
        acquéreurs d’un bien. Le détail reste dans la note d’appel, lui ne se résume pas.
      </p>
      {modifiable ? <BoutonEnregistrer pending={pending} done={done} onClick={submit} /> : null}
      <FieldError error={error} />
    </Bloc>
  );
}

// --- Contexte humain -----------------------------------------------------------
function BlocContexte({ buyerProfileId, fiche, provenances, modifiable }: BlocProps) {
  const { pending, error, done, run } = useAction();
  const [motivation, setMotivation] = useState(fiche.motivation ?? "");
  const [decideurs, setDecideurs] = useState(fiche.decideurs ?? "");
  const [mode, setMode] = useState(fiche.decisionMode ?? "");
  const [langue, setLangue] = useState(fiche.langue ?? "");
  const [canal, setCanal] = useState(fiche.canalPrefere ?? "");
  const [creneaux, setCreneaux] = useState(fiche.creneaux ?? "");
  const [notes, setNotes] = useState(fiche.notes ?? "");

  const submit = () =>
    run(() =>
      enregistrerFicheRechercheAction({
        buyerProfileId,
        patch: {
          motivation: motivation.trim() || null,
          decideurs: decideurs.trim() || null,
          decisionMode: mode || null,
          langue: langue.trim() || null,
          canalPrefere: canal || null,
          creneaux: creneaux.trim() || null,
          notes: notes.trim() || null,
        },
      }),
    );

  return (
    <Bloc>
      <EnTeteBloc
        titre="Qui décide, et comment la joindre"
        champs={["contexte", "notes"]}
        provenances={provenances}
      />
      <label className="flex min-w-0 flex-col gap-1">
        <span className="crm-label">Pourquoi elle achète</span>
        <input
          className="crm-input"
          value={motivation}
          onChange={(e) => setMotivation(e.target.value)}
          placeholder="Rapprochement familial, retraite dans deux ans…"
          disabled={!modifiable}
        />
      </label>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Qui décide avec elle</span>
          <input
            className="crm-input"
            value={decideurs}
            onChange={(e) => setDecideurs(e.target.value)}
            placeholder="Son épouse, son fils…"
            disabled={!modifiable}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Mode de décision</span>
          <select
            className="crm-input"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
            disabled={!modifiable}
          >
            <option value="">Non renseigné</option>
            {DECISION_MODES.map((m) => (
              <option key={m} value={m}>
                {DECISION_MODE_LABELS[m]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Langue</span>
          <input
            className="crm-input"
            value={langue}
            onChange={(e) => setLangue(e.target.value)}
            placeholder="fr, en…"
            disabled={!modifiable}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="crm-label">Canal préféré</span>
          <select
            className="crm-input"
            value={canal}
            onChange={(e) => setCanal(e.target.value)}
            disabled={!modifiable}
          >
            <option value="">Non renseigné</option>
            {CANAUX.map((c) => (
              <option key={c} value={c}>
                {CANAL_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex min-w-0 flex-col gap-1">
        <span className="crm-label">Quand la joindre</span>
        <input
          className="crm-input"
          value={creneaux}
          onChange={(e) => setCreneaux(e.target.value)}
          placeholder="Le soir après 18 h, jamais le mercredi…"
          disabled={!modifiable}
        />
      </label>
      <label className="flex min-w-0 flex-col gap-1">
        <span className="crm-label">Notes internes sur la recherche</span>
        <textarea
          className="crm-textarea"
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          disabled={!modifiable}
        />
      </label>
      {modifiable ? <BoutonEnregistrer pending={pending} done={done} onClick={submit} /> : null}
      <FieldError error={error} />
    </Bloc>
  );
}
