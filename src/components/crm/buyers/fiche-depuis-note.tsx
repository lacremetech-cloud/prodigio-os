"use client";

import { useState } from "react";
import {
  enregistrerFicheRechercheAction,
  proposerFicheDepuisNoteAction,
} from "@/modules/buyers/crm/actions";
import {
  cocheParDefaut,
  effetEnClair,
  patchDepuisPropositions,
  type Proposition,
} from "@/modules/buyers/crm/extraction-fiche";
import { CHAMP_LABELS, ORIGINE_LABELS } from "@/modules/buyers/crm/fiche-recherche";
import { safeAction } from "@/modules/crm/safe-action";
import { FieldError, useAction } from "@/components/crm/property/shared";
import { formatDate } from "@/modules/crm/format";

/**
 * REMPLIR LA FICHE DEPUIS LA NOTE, SANS LA RETAPER.
 *
 * Le constat qui a fait écrire ce bloc : la fiche de recherche existe, elle
 * est complète, et elle est vide. 0 chambre, 0 surface, 0 critère et 1 budget
 * chiffré sur 1 721 lignes. Ce n'est pas un défaut d'adhésion, c'est un défaut
 * d'outil : il demandait d'écrire la note, puis de retaper dans cinq blocs de
 * formulaire ce qu'on venait d'y écrire en toutes lettres. Personne ne fait
 * deux fois le même travail, et on a eu tort de le demander.
 *
 * COMMENT ÇA SE PASSE, ET POURQUOI DANS CET ORDRE :
 *
 * 1. Un bouton. Pas de zone à remplir au départ : la note du dernier appel est
 *    déjà en base, le serveur va la chercher. Coller un texte reste possible —
 *    un transcript, un e-mail — mais c'est le cas rare, donc c'est le second
 *    geste, pas le premier.
 *
 * 2. Des propositions, pas des écritures. Chacune porte LE PASSAGE DE LA NOTE
 *    qui la justifie, recopié par le modèle. C'est ce qui rend la relecture
 *    possible en trois secondes au lieu d'une minute, et c'est aussi ce qui
 *    l'empêche d'inventer : il faut citer.
 *
 * 3. Ce qui est nouveau arrive coché, ce qui CONTREDIT une valeur dite par la
 *    personne arrive décoché et en orange. Remplacer ce qu'un humain a dit
 *    demande un geste exprès. Ce qui est déjà identique n'est pas proposé à
 *    l'écriture du tout : il n'y a rien à écrire.
 *
 * 4. L'enregistrement passe par la MÊME action que la saisie à la main, avec
 *    l'origine `appel_assiste` : « dit au téléphone, saisi avec l'aide de
 *    l'IA ». Pas `ia` — un humain vient de valider — ni `appel` tout court,
 *    qui effacerait le fait que la valeur a été proposée.
 */

export function FicheDepuisNote({
  buyerProfileId,
  disponible,
}: {
  buyerProfileId: string;
  /** Faux si la clé d'API manque : on ne propose pas une action qui échouerait. */
  disponible: boolean;
}) {
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [propositions, setPropositions] = useState<Proposition[] | null>(null);
  const [cochees, setCochees] = useState<Set<string>>(new Set());
  const [noteLue, setNoteLue] = useState<{ quand: string; apercu: string } | null>(null);
  const [colle, setColle] = useState<string | null>(null);
  const enregistrement = useAction();

  if (!disponible) return null;

  async function lire() {
    if (enCours) return;
    setEnCours(true);
    setMessage(null);
    const r = await safeAction(() =>
      proposerFicheDepuisNoteAction({
        buyerProfileId,
        brut: colle?.trim() ? colle : undefined,
      }),
    );
    setEnCours(false);
    if (!r.ok) {
      setMessage(r.error ?? "La lecture n’a pas abouti.");
      setPropositions(null);
      return;
    }
    const liste = ("propositions" in r ? r.propositions : undefined) ?? [];
    setPropositions(liste);
    setCochees(new Set(liste.filter(cocheParDefaut).map((p) => p.cle)));
    setNoteLue(("noteLue" in r ? r.noteLue : null) ?? null);
    setMessage(
      "tronquee" in r && r.tronquee
        ? "Le texte était très long : seul le début a été lu."
        : null,
    );
  }

  function basculer(cle: string) {
    setCochees((avant) => {
      const apres = new Set(avant);
      if (apres.has(cle)) apres.delete(cle);
      else apres.add(cle);
      return apres;
    });
  }

  function enregistrer() {
    if (!propositions) return;
    const { patch } = patchDepuisPropositions(propositions, [...cochees]);
    if (Object.keys(patch).length === 0) return;
    enregistrement.run(
      () =>
        enregistrerFicheRechercheAction({
          buyerProfileId,
          patch,
          origine: "appel_assiste",
        }),
      () => {
        /* On referme : les propositions enregistrées sont devenues la fiche,
           les laisser affichées inviterait à les enregistrer deux fois. */
        setPropositions(null);
        setCochees(new Set());
        setMessage("Enregistré. La fiche est à jour.");
      },
    );
  }

  const aEcrire = propositions
    ? propositions.filter((p) => cochees.has(p.cle) && p.verdict !== "confirme").length
    : 0;

  return (
    <div className="rounded-[10px] border border-[var(--crm-line)] bg-[var(--crm-panel-2)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="crm-btn crm-btn--sm"
          onClick={() => void lire()}
          disabled={enCours || enregistrement.pending}
          title="Relit le compte rendu du dernier appel et propose ce qu'il contient"
        >
          {enCours ? "Lecture de la note…" : "Remplir depuis la note d’appel"}
        </button>
        <button
          type="button"
          className="crm-btn crm-btn--sm crm-btn--ghost"
          onClick={() => setColle((v) => (v === null ? "" : null))}
          disabled={enCours || enregistrement.pending}
        >
          {colle === null ? "Coller un autre texte" : "Annuler le collage"}
        </button>
      </div>

      {colle !== null ? (
        <label className="mt-2 flex flex-col gap-1">
          <span className="crm-label">Le texte à lire</span>
          <textarea
            className="crm-textarea"
            rows={4}
            value={colle}
            onChange={(e) => setColle(e.target.value)}
            placeholder="Transcript d’appel, e-mail de la personne, notes prises pendant la visite…"
          />
        </label>
      ) : null}

      {propositions === null ? (
        <p className="mt-2 text-[11px] text-[var(--crm-text-faint)]">
          La note dit déjà ce que la personne cherche. Rien ne s’enregistre sans votre relecture :
          chaque valeur proposée arrive avec le passage de la note qui la justifie.
        </p>
      ) : null}

      {message ? (
        <p className="mt-2 text-[12px] text-[var(--crm-text-dim)]" role="status" aria-live="polite">
          {message}
        </p>
      ) : null}
      <FieldError error={enregistrement.error} />

      {propositions && propositions.length > 0 ? (
        <div className="mt-3 flex flex-col gap-2">
          {noteLue ? (
            <p className="text-[11px] text-[var(--crm-text-faint)]">
              Lu dans la note du {formatDate(noteLue.quand)} : « {noteLue.apercu}… »
            </p>
          ) : null}

          <ul className="flex flex-col divide-y divide-[var(--crm-line)]">
            {propositions.map((p) => (
              <li key={p.cle} className="py-2">
                <label className="flex cursor-pointer items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={cochees.has(p.cle)}
                    onChange={() => basculer(p.cle)}
                    disabled={enregistrement.pending || p.verdict === "confirme"}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] text-[var(--crm-text)]">
                      <strong>
                        {CHAMP_LABELS[p.champ as keyof typeof CHAMP_LABELS] ?? p.champ}
                      </strong>{" "}
                      — {p.valeur}
                    </span>
                    <span
                      className={`block text-[11px] ${
                        p.verdict === "contredit"
                          ? "font-semibold text-[var(--crm-warning)]"
                          : "text-[var(--crm-text-faint)]"
                      }`}
                    >
                      {effetEnClair(p)}
                      {p.verdict === "contredit" && p.origineExistante
                        ? ` · ${
                            ORIGINE_LABELS[p.origineExistante as keyof typeof ORIGINE_LABELS] ??
                            p.origineExistante
                          }`
                        : ""}
                    </span>
                    {/* LA CITATION. C'est elle qui fait tenir tout le bloc :
                        sans elle, on coche sur la foi d'une machine. */}
                    <span className="mt-0.5 block text-[11px] italic text-[var(--crm-text-dim)]">
                      « {p.citation} »
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="crm-btn crm-btn--sm crm-btn--primaire"
              onClick={enregistrer}
              disabled={enregistrement.pending || aEcrire === 0}
            >
              {enregistrement.pending
                ? "Enregistrement…"
                : aEcrire === 0
                  ? "Rien de coché"
                  : `Enregistrer ${aEcrire} valeur${aEcrire > 1 ? "s" : ""}`}
            </button>
            <button
              type="button"
              className="crm-btn crm-btn--sm crm-btn--ghost"
              onClick={() => setCochees(new Set())}
              disabled={enregistrement.pending || cochees.size === 0}
            >
              Tout décocher
            </button>
            <button
              type="button"
              className="crm-btn crm-btn--sm crm-btn--ghost"
              onClick={() => {
                setPropositions(null);
                setCochees(new Set());
                setMessage(null);
              }}
              disabled={enregistrement.pending}
            >
              Abandonner
            </button>
          </div>

          <p className="text-[11px] text-[var(--crm-text-faint)]">
            Enregistré sous « dit au téléphone, saisi avec l’aide de l’IA » : la fiche garde la
            trace que ces valeurs ont été proposées puis relues, et non tapées une par une.
          </p>
        </div>
      ) : null}
    </div>
  );
}
