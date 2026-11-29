"use client";

import { useId, useState, useTransition } from "react";
import {
  apercuRattrapageAction,
  lancerRattrapageAction,
  type ResultatApercu,
  type ResultatEnvoi,
} from "@/modules/analytics/meta/rattrapage-actions";
import type { CandidatAffiche } from "@/modules/analytics/meta/rattrapage-lecture";
import { formatDateTime } from "@/modules/crm/format";
import { safeAction } from "@/modules/crm/safe-action";

/**
 * Le rattrapage des conversions des 7 derniers jours, en deux gestes :
 * l'aperçu (rien ne part), puis l'envoi, seulement après la confirmation du
 * feu vert de Victor. Aucune donnée personnelle à l'écran : le type, la date,
 * le bien.
 */

const LIBELLES: Record<string, string> = {
  CompleteRegistration: "Inscription terminée",
  Schedule: "Rendez-vous programmé",
  LeadQualifie: "Personne qualifiée",
  Contact: "R1 planifié",
  SubmitApplication: "Offre enregistrée",
};

const MOTIFS: Record<string, string> = {
  deja_envoyee: "déjà parties",
  hors_production: "hors production (rien ne part d'un aperçu)",
  non_configure: "API de conversions non configurée",
  sans_correspondance: "sans e-mail, téléphone ni clic publicitaire",
  simulee: "en essai (rien n'est parti)",
  refus: "refusées par Meta",
  erreur: "en erreur",
};

function ligne(c: CandidatAffiche): string {
  return `${formatDateTime(c.le)} — ${LIBELLES[c.eventName] ?? c.eventName}${c.bien ? ` · ${c.bien}` : ""}`;
}

export function RattrapageConversions() {
  const ids = useId();
  const [pending, start] = useTransition();
  const [apercu, setApercu] = useState<ResultatApercu | null>(null);
  const [envoi, setEnvoi] = useState<ResultatEnvoi | null>(null);
  const [feuVert, setFeuVert] = useState(false);

  const tous = apercu?.ok ? apercu.candidats : [];
  // Ce qui partira ; un signal du CRM en essai s'affiche à part et ne part jamais d'ici.
  const candidats = tous.filter((c) => c.partira !== false);
  const enEssai = tous.filter((c) => c.partira === false);

  function voir() {
    setEnvoi(null);
    setFeuVert(false);
    // Une panne imprévue devient un échec lisible, jamais une exception à l'écran.
    start(async () => setApercu((await safeAction(() => apercuRattrapageAction())) as ResultatApercu));
  }

  function envoyer() {
    start(async () => {
      const res = (await safeAction(() =>
        lancerRattrapageAction({ confirmation: feuVert, nombre: candidats.length }),
      )) as ResultatEnvoi;
      setEnvoi(res);
      if (res.ok) setApercu(null);
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="crm-wrap text-sm text-[var(--crm-text-dim)]">
        Jusqu’au 28/11/2026, le panneau « Enregistrer et suivant » n’envoyait rien à Meta, et les signaux « personne
        qualifiée », « R1 planifié » et « offre enregistrée » ne partent que depuis le 29/11/2026. Meta accepte encore
        les conversions de moins de 7 jours : celles-ci peuvent être rattrapées, avec leur date réelle et le même
        identifiant qu’à l’ordinaire (rien ne compte deux fois). Les plus anciennes sont perdues. Une personne qui
        n’est plus qualifiée aujourd’hui n’est pas rattrapée.
      </p>
      <div>
        <button type="button" className="crm-btn crm-btn--sm" onClick={voir} disabled={pending}>
          {pending && !envoi ? "Lecture…" : "Voir ce qui partirait"}
        </button>
      </div>

      {apercu && !apercu.ok ? (
        <p role="alert" className="text-xs text-[var(--crm-danger)]">
          {apercu.error}
        </p>
      ) : null}

      {apercu?.ok && enEssai.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="crm-wrap text-sm text-[var(--crm-text-dim)]">
            En essai, ne partiront pas tant que l’interrupteur des signaux n’est pas sur « envoi » :
          </p>
          <ul className="flex flex-col gap-1 text-sm text-[var(--crm-text-faint)]">
            {enEssai.map((c, i) => (
              <li key={`essai-${c.eventName}-${c.le}-${i}`} className="crm-wrap">
                {ligne(c)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {apercu?.ok ? (
        candidats.length === 0 ? (
          <p className="text-sm text-[var(--crm-text-faint)]">
            {enEssai.length > 0
              ? "Rien d’autre à rattraper."
              : "Rien à rattraper : tout ce qui pouvait partir est parti."}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <ul className="flex flex-col gap-1 text-sm text-[var(--crm-text)]">
              {candidats.map((c, i) => (
                <li key={`${c.eventName}-${c.le}-${i}`} className="crm-wrap">
                  {ligne(c)}
                </li>
              ))}
            </ul>
            <label className="flex items-start gap-2 text-sm text-[var(--crm-text)]" htmlFor={`${ids}-feu-vert`}>
              <input
                id={`${ids}-feu-vert`}
                type="checkbox"
                checked={feuVert}
                onChange={(e) => setFeuVert(e.target.checked)}
              />
              Victor a donné son feu vert pour envoyer{" "}
              {candidats.length > 1 ? `ces ${candidats.length} conversions` : "cette conversion"} à Meta.
            </label>
            <div>
              <button
                type="button"
                className="crm-btn crm-btn--primaire crm-btn--sm"
                onClick={envoyer}
                disabled={pending || !feuVert}
              >
                {pending
                  ? "Envoi…"
                  : candidats.length > 1
                    ? `Envoyer ces ${candidats.length} conversions à Meta`
                    : "Envoyer cette conversion à Meta"}
              </button>
            </div>
          </div>
        )
      ) : null}

      {envoi ? (
        envoi.ok ? (
          <p role="status" className="crm-wrap text-sm text-[var(--crm-text)]">
            {envoi.envoyees} conversion{envoi.envoyees > 1 ? "s" : ""} envoyée{envoi.envoyees > 1 ? "s" : ""}.
            {Object.entries(envoi.nonEnvoyees).map(([motif, n]) => ` ${n} ${MOTIFS[motif] ?? motif}.`)}
            {" "}Tout est noté au journal des envois.
          </p>
        ) : (
          <p role="alert" className="text-xs text-[var(--crm-danger)]">
            {envoi.error}
          </p>
        )
      ) : null}
    </div>
  );
}
