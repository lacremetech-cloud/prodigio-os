"use client";

import { useState } from "react";
import { FieldError, Saved, useAction } from "@/components/crm/property/shared";
import {
  annulerTransmissionAction,
  noterRetourTransmissionAction,
  transmettrePartenaireAction,
} from "@/modules/buyers/crm/actions";
import { formatJour } from "@/modules/crm/format";
import {
  TRANSMISSION_LABELS,
  relanceEnRetard,
  stadesPosables,
  transmissionClose,
  type TransmissionStade,
} from "@/modules/buyers/crm/transmissions";

/**
 * CONFIER CE DOSSIER À UNE AGENCE PARTENAIRE, ET SUIVRE CE QU'IL DEVIENT.
 *
 * Le problème est entier : les partenaires qui font les visites ne rendent pas
 * compte de leur traitement, et l'un d'eux sort les leads vers son propre CRM.
 * On confie des gens, on ne sait pas ce qu'ils deviennent, et on n'a donc rien
 * à opposer le jour où il faut décider quel partenaire garder. Jean-Charles
 * traite déjà les leads des Airelles : la trace commence ici.
 *
 * LE MOTIF EST OBLIGATOIRE. « Pourquoi celui-là chez celui-ci » est exactement
 * ce qu'on ne retrouve plus six mois après.
 *
 * LE CONSENTEMENT NE BLOQUE PAS, IL AVERTIT. Les formulaires ne posent pas
 * encore la question : exiger une réponse aujourd'hui interdirait toute
 * transmission. L'écran le dit, et la base en garde la trace
 * (`privacy_records`, finalité `transmission_partenaire`, choix
 * `non_demande`). Le verrou viendra quand les formulaires poseront la question.
 */

/** Ce dont le bloc a besoin : les colonnes de la ligne, pas la ligne entière. */
export interface LigneTransmissionAffichee {
  id: string;
  organizationId: string;
  partenaireNom: string;
  /** Le bien concerné, quand la transmission porte sur une demande précise. */
  bienLabel: string | null;
  transmisLe: string;
  motif: string;
  retour: string;
  retourLe: string | null;
  retourNote: string | null;
  relanceLe: string | null;
  annuleLe: string | null;
  annuleMotif: string | null;
}

export function TransmissionPartenaire({
  buyerProfileId,
  transmissions,
  partenaires,
  demandes,
  consentement,
  peutTransmettre,
  jour,
}: {
  buyerProfileId: string;
  transmissions: LigneTransmissionAffichee[];
  partenaires: { id: string; name: string }[];
  /** Les demandes de la personne : on confie souvent « celle-ci sur ce bien ». */
  demandes: { id: string; label: string }[];
  consentement: boolean;
  peutTransmettre: boolean;
  /** Le jour de référence, fourni par le SERVEUR : lire l'horloge au rendu
      donnerait une date différente au serveur et dans le navigateur. */
  jour: string;
}) {
  const [ouvert, setOuvert] = useState(false);

  const actives = transmissions.filter((t) => !t.annuleLe);
  const annulees = transmissions.filter((t) => t.annuleLe);

  return (
    <div className="flex flex-col gap-3">
      {transmissions.length === 0 ? (
        <p className="text-sm text-[var(--crm-text-dim)]">
          Ce dossier n’a été confié à personne.
        </p>
      ) : null}

      {actives.map((t) => (
        <Transmission key={t.id} t={t} buyerProfileId={buyerProfileId} jour={jour} peut={peutTransmettre} />
      ))}

      {/* Les annulées restent lisibles, au passé et en petit : on marque, on ne
          supprime pas — et « confié le 3, annulé le 5 » est une information. */}
      {annulees.length > 0 ? (
        <div className="flex flex-col gap-1">
          {annulees.map((t) => (
            <p key={t.id} className="text-xs text-[var(--crm-text-dim)]">
              <strong>{t.partenaireNom}</strong> — confié le {formatJour(t.transmisLe)}, annulé le{" "}
              {formatJour(t.annuleLe)}
              {t.annuleMotif ? ` : ${t.annuleMotif}` : ""}
            </p>
          ))}
        </div>
      ) : null}

      {peutTransmettre && partenaires.length > 0 ? (
        ouvert ? (
          <FormulaireTransmission
            buyerProfileId={buyerProfileId}
            partenaires={partenaires}
            demandes={demandes}
            consentement={consentement}
            onFini={() => setOuvert(false)}
          />
        ) : (
          <div>
            <button
              type="button"
              className="crm-btn crm-btn--sm crm-btn--ghost"
              onClick={() => setOuvert(true)}
            >
              Confier à un partenaire
            </button>
          </div>
        )
      ) : null}

      {peutTransmettre && partenaires.length === 0 ? (
        <p className="text-xs text-[var(--crm-text-dim)]">
          Aucune agence partenaire active. L’agence en ajoute une depuis les partenaires.
        </p>
      ) : null}
    </div>
  );
}

/** Une transmission en cours : son stade, sa relance, et comment la faire avancer. */
function Transmission({
  t,
  buyerProfileId,
  jour,
  peut,
}: {
  t: LigneTransmissionAffichee;
  buyerProfileId: string;
  jour: string;
  peut: boolean;
}) {
  const { pending, error, done, run } = useAction();
  const [noter, setNoter] = useState(false);
  const [stade, setStade] = useState<TransmissionStade | "">("");
  const [note, setNote] = useState("");
  const [relance, setRelance] = useState(t.relanceLe ?? "");
  const [annulation, setAnnulation] = useState(false);
  const [motifAnnulation, setMotifAnnulation] = useState("");

  const enRetard = relanceEnRetard(t, jour);
  const close = transmissionClose(t.retour);
  const posables = stadesPosables(t.retour);

  return (
    <div className="flex flex-col gap-2 rounded-[10px] border border-[var(--crm-line)] p-3">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <strong className="text-sm text-[var(--crm-text)]">{t.partenaireNom}</strong>
        <span className="crm-chip">{TRANSMISSION_LABELS[t.retour as TransmissionStade] ?? t.retour}</span>
        {t.bienLabel ? (
          <span className="text-xs text-[var(--crm-text-dim)]">{t.bienLabel}</span>
        ) : null}
      </div>

      <p className="text-xs text-[var(--crm-text-dim)]">
        Confié le {formatJour(t.transmisLe)} — {t.motif}
        {t.retourLe ? ` · retour noté le ${formatJour(t.retourLe)}` : ""}
      </p>
      {t.retourNote ? <p className="text-sm text-[var(--crm-text)]">{t.retourNote}</p> : null}

      {/* La relance EN RETARD est ce qu'on vient chercher ici : sans elle, un
          dossier confié et oublié ne se rappelle à personne. */}
      {t.relanceLe && !close ? (
        <p className={enRetard ? "crm-avertissement" : "text-xs text-[var(--crm-text-dim)]"}>
          {enRetard
            ? `Retour à réclamer — attendu le ${formatJour(t.relanceLe)}.`
            : `Retour attendu le ${formatJour(t.relanceLe)}.`}
        </p>
      ) : null}

      {peut && !close ? (
        noter ? (
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1">
              <span className="crm-label">Où en est-il ?</span>
              <select
                className="crm-select"
                value={stade}
                onChange={(e) => setStade(e.target.value as TransmissionStade)}
              >
                <option value="">Choisir…</option>
                {posables.map((s) => (
                  <option key={s} value={s}>
                    {TRANSMISSION_LABELS[s]}
                  </option>
                ))}
              </select>
              {/* On ne recule pas : le stade garde le plus avancé ATTEINT, et
                  noter « rappelé » après une visite effacerait la visite des
                  compteurs. Les stades déjà franchis ne sont donc pas
                  proposés, plutôt que refusés après coup. */}
              <span className="text-xs text-[var(--crm-text-dim)]">
                Les étapes déjà franchies ne se reposent pas.
              </span>
            </label>

            <label className="flex flex-col gap-1">
              <span className="crm-label">Ce qu’il a dit (facultatif)</span>
              <input
                className="crm-input"
                value={note}
                maxLength={1000}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="crm-label">Prochaine relance (facultatif)</span>
              <input
                className="crm-input"
                type="date"
                value={relance}
                onChange={(e) => setRelance(e.target.value)}
              />
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="crm-btn crm-btn--sm crm-btn--primaire"
                disabled={pending || !stade}
                onClick={() =>
                  run(
                    () =>
                      noterRetourTransmissionAction({
                        transmissionId: t.id,
                        buyerProfileId,
                        retour: stade,
                        note: note.trim() || null,
                        relanceLe: relance || null,
                      }),
                    () => setNoter(false),
                  )
                }
              >
                {pending ? "Enregistrement…" : "Enregistrer"}
              </button>
              <button
                type="button"
                className="crm-btn crm-btn--sm crm-btn--ghost"
                disabled={pending}
                onClick={() => setNoter(false)}
              >
                Annuler
              </button>
              <Saved show={done} />
            </div>
            <FieldError error={error} />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="crm-btn crm-btn--sm crm-btn--ghost"
              onClick={() => setNoter(true)}
            >
              Noter un retour
            </button>
            <button
              type="button"
              className="crm-btn crm-btn--sm crm-btn--ghost"
              onClick={() => setAnnulation(true)}
            >
              Annuler la transmission
            </button>
          </div>
        )
      ) : null}

      {/* Annuler demande un motif : une transmission retirée sans raison est
          la même perte d'information que pas de transmission du tout. */}
      {annulation ? (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1">
            <span className="crm-label">Pourquoi l’annuler ?</span>
            <input
              className="crm-input"
              value={motifAnnulation}
              maxLength={500}
              placeholder="Confié par erreur, le partenaire se retire…"
              onChange={(e) => setMotifAnnulation(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="crm-btn crm-btn--sm crm-btn--primaire"
              disabled={pending || !motifAnnulation.trim()}
              onClick={() =>
                run(
                  () =>
                    annulerTransmissionAction({
                      transmissionId: t.id,
                      buyerProfileId,
                      motif: motifAnnulation.trim(),
                    }),
                  () => setAnnulation(false),
                )
              }
            >
              {pending ? "Enregistrement…" : "Annuler la transmission"}
            </button>
            <button
              type="button"
              className="crm-btn crm-btn--sm crm-btn--ghost"
              disabled={pending}
              onClick={() => setAnnulation(false)}
            >
              Revenir
            </button>
          </div>
          <FieldError error={error} />
        </div>
      ) : null}
    </div>
  );
}

function FormulaireTransmission({
  buyerProfileId,
  partenaires,
  demandes,
  consentement,
  onFini,
}: {
  buyerProfileId: string;
  partenaires: { id: string; name: string }[];
  demandes: { id: string; label: string }[];
  consentement: boolean;
  onFini: () => void;
}) {
  const { pending, error, done, run } = useAction();
  const [partenaire, setPartenaire] = useState("");
  const [demande, setDemande] = useState(demandes.length === 1 ? demandes[0]!.id : "");
  const [motif, setMotif] = useState("");
  const [relance, setRelance] = useState("");

  return (
    <div className="flex flex-col gap-2 rounded-[10px] border border-[var(--crm-line)] p-3">
      {/* L'AVERTISSEMENT, PAS LE VERROU. Voir l'en-tête du fichier. */}
      {!consentement ? (
        <p className="crm-avertissement">
          Cette personne n’a pas été informée que son dossier pouvait être confié à un tiers&nbsp;:
          le formulaire ne pose pas encore la question. La transmission est enregistrée et tracée,
          mais dites-le-lui à l’appel suivant.
        </p>
      ) : null}

      <label className="flex flex-col gap-1">
        <span className="crm-label">À quel partenaire&nbsp;?</span>
        <select
          className="crm-select"
          value={partenaire}
          onChange={(e) => setPartenaire(e.target.value)}
        >
          <option value="">Choisir…</option>
          {partenaires.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>

      {demandes.length > 0 ? (
        <label className="flex flex-col gap-1">
          <span className="crm-label">Sur quel bien&nbsp;?</span>
          <select
            className="crm-select"
            value={demande}
            onChange={(e) => setDemande(e.target.value)}
          >
            {/* Sans bien, la transmission porte sur la personne entière. Deux
                transmissions au même partenaire sur le même bien sont refusées
                par la base tant que la première est ouverte. */}
            <option value="">Toutes ses demandes</option>
            {demandes.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <label className="flex flex-col gap-1">
        <span className="crm-label">Pourquoi lui&nbsp;?</span>
        <input
          className="crm-input"
          value={motif}
          maxLength={500}
          placeholder="Il fait les visites sur place, demande une visite samedi…"
          onChange={(e) => setMotif(e.target.value)}
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="crm-label">Réclamer un retour le (facultatif)</span>
        <input
          className="crm-input"
          type="date"
          value={relance}
          onChange={(e) => setRelance(e.target.value)}
        />
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="crm-btn crm-btn--sm crm-btn--primaire"
          disabled={pending || !partenaire || !motif.trim()}
          onClick={() =>
            run(
              () =>
                transmettrePartenaireAction({
                  buyerProfileId,
                  organizationId: partenaire,
                  motif: motif.trim(),
                  buyerInterestId: demande || null,
                  relanceLe: relance || null,
                }),
              () => {
                setPartenaire("");
                setMotif("");
                setRelance("");
                onFini();
              },
            )
          }
        >
          {pending ? "Enregistrement…" : "Confier ce dossier"}
        </button>
        <button
          type="button"
          className="crm-btn crm-btn--sm crm-btn--ghost"
          disabled={pending}
          onClick={onFini}
        >
          Annuler
        </button>
        <Saved show={done} />
      </div>
      <FieldError error={error} />
    </div>
  );
}
