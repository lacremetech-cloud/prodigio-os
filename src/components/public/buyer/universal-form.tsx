"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { PhoneField } from "@/components/mandate/analyse/phone-field";
import { TurnstileWidget } from "@/components/mandate/analyse/turnstile-widget";
import {
  ATTRIBUTION_STORAGE_KEY,
  buildTouch,
  mergeAttribution,
  type StoredAttribution,
} from "@/modules/mandates/funnel/attribution";
import { generateIdempotencyKey } from "@/modules/mandates/funnel/idempotency";
import { BUYER_TURNSTILE_ACTION } from "@/modules/buyers/funnel/turnstile";
import { submitUniversalInterestAction } from "@/modules/buyers/funnel/universal-submit";
import { universalSubmissionRequestSchema } from "@/modules/buyers/funnel/universal-payload";
import {
  universalStepOneSchema,
  universalStepTwoSchema,
  type BuyerBudgetChoice,
} from "@/modules/buyers/funnel/universal";
import { reponsesDuFormulaire, type TrancheBudget } from "@/modules/buyers/funnel/tranches";
import { textes, type LangueFormulaire } from "@/modules/buyers/funnel/langue";
import {
  isEmbedded,
  notifyParentBrochure,
  notifyParentHeight,
  observeHeight,
} from "./embed-bridge";

/**
 * Formulaire acquéreur **universel** — deux écrans, et jamais un troisième.
 *
 * Écran 1 : une seule question, celle qui qualifie. Écran 2 : quatre champs, et
 * une information de confidentialité courte. **Aucune case** — ni obligatoire,
 * ni précochée, ni facultative : cette version ne recueille aucun consentement
 * marketing, et n'en fabrique donc aucun.
 *
 * Aucun e-mail ni SMS n'est déclenché : la brochure est remise à l'écran.
 */

interface Draft {
  budgetChoice: BuyerBudgetChoice | null;
  firstName: string;
  lastName: string;
  emailRaw: string;
  phoneRaw: string;
  phoneCountry: string;
  company: string;
}

// Accès LITTÉRAL à `process.env.NEXT_PUBLIC_…` : c'est la seule forme que Next
// remplace statiquement dans un bundle client. Passer par `env` de `@/config`
// donnerait `undefined` au navigateur.
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

const emptyDraft: Draft = {
  budgetChoice: null,
  firstName: "",
  lastName: "",
  emailRaw: "",
  phoneRaw: "",
  phoneCountry: "FR",
  company: "",
};

function readAttribution(): StoredAttribution | null {
  try {
    const raw = sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredAttribution) : null;
  } catch {
    return null;
  }
}

/**
 * Les jetons de couleur à poser sur `.uf-root` pour ce bien.
 *
 * **Le survol se calcule, il ne se règle pas.** Ne poser que `--uf-accent`
 * laisserait `--uf-accent-hover` au bleu de `globals.css` : le bouton rouge
 * deviendrait bleu sous la souris. Le ton de survol est donc le même, assombri
 * de 18 %, et le focus suit l'accent.
 *
 * La valeur est revérifiée ici : elle part dans un attribut `style`, et ce
 * fichier est le dernier endroit traversé avant le navigateur.
 */
function jetonsDAccent(accent: string | null): CSSProperties | undefined {
  if (!accent || !/^#[0-9a-fA-F]{6}$/.test(accent)) return undefined;
  const canal = (debut: number) =>
    Math.round(parseInt(accent.slice(debut, debut + 2), 16) * 0.82)
      .toString(16)
      .padStart(2, "0");
  const survol = `#${canal(1)}${canal(3)}${canal(5)}`;
  return {
    "--uf-accent": accent,
    "--uf-accent-hover": survol,
    "--uf-focus": accent,
  } as CSSProperties;
}

export function UniversalBuyerForm({
  slug,
  propertyName,
  brochureAvailable,
  accent = null,
  langue = "fr",
  tranchesBudget = null,
}: {
  slug: string;
  /** Renseigné UNIQUEMENT si la vitrine est publiée. Sinon la page reste anonyme. */
  propertyName: string | null;
  brochureAvailable: boolean;
  /**
   * Couleur du bouton pour ce bien, en `#RRGGBB`. `null` : celle de
   * `globals.css`, qui reste la couleur de tous les autres tunnels.
   */
  accent?: string | null;
  /** Lue dans l'URL (`?lang=`). Absente ou inconnue : le français, comme avant. */
  langue?: LangueFormulaire;
  /**
   * Les tranches de budget réglées pour ce bien (données du pilotage). `null` :
   * aucun réglage, ou réglage illisible — les réponses d'aujourd'hui.
   */
  tranchesBudget?: readonly TrancheBudget[] | null;
}) {
  const t = textes(langue);
  const reponsesBudget = reponsesDuFormulaire(tranchesBudget);
  const [step, setStep] = useState<1 | 2>(1);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<"idle" | "submitting" | "error" | "done">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [brochureUrl, setBrochureUrl] = useState<string | null>(null);
  const [challengeResetKey, setChallengeResetKey] = useState(0);

  const idempotencyKeyRef = useRef<string>("");
  const turnstileTokenRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    idempotencyKeyRef.current = generateIdempotencyKey();
  }, []);

  // Embarqué en iframe, le formulaire doit annoncer sa hauteur au parent, sinon
  // il est tronqué ou noyé dans du vide. Rien d'autre ne sort du cadre.
  useEffect(() => {
    notifyParentHeight(rootRef.current);
  }, [step, status, errors, brochureUrl]);

  /* Et il la republie dès que le cadre prend une taille. Une page hôte qui
     précharge le formulaire dans une modale masquée lui donne une hauteur de
     zéro : sans cet observateur, la hauteur n'était jamais annoncée, et l'hôte
     croyait le formulaire absent alors qu'il était prêt. */
  useEffect(() => observeHeight(rootRef.current), []);

  /**
   * Demande enregistrée et dossier disponible : on y conduit directement.
   *
   * L'écran « Votre demande est enregistrée » n'apprenait rien de plus que la
   * page d'arrivée, qui porte déjà la même phrase — c'était un clic pour rien.
   *
   * Hors cadre, on remplace l'entrée d'historique : revenir en arrière doit
   * ramener d'où l'on vient, pas sur un formulaire déjà envoyé.
   *
   * Dans un cadre, on demande d'abord à la page hôte de se déplacer : c'est
   * elle qui décide, et elle n'accepte qu'une adresse de sa propre origine.
   * Mais on ne s'en remet pas à elle seule. Une page hôte ouverte AVANT le
   * déploiement de ce dialogue — un onglet laissé ouvert toute la matinée —
   * n'écoute rien, et le visiteur se retrouvait devant l'écran « Votre demande
   * est enregistrée » et son bouton noir, c'est-à-dire devant le clic que tout
   * ceci devait supprimer.
   *
   * Passé un court délai, on l'emmène donc nous-mêmes. Naviguer la fenêtre du
   * haut depuis un cadre d'une autre origine est permis tant que le visiteur
   * vient d'agir — il vient d'envoyer le formulaire. Si le navigateur refuse,
   * le bouton reste affiché dessous : personne ne se retrouve bloqué.
   */
  useEffect(() => {
    if (status !== "done" || !brochureUrl) return;
    if (!isEmbedded()) {
      try {
        window.location.replace(brochureUrl);
      } catch {
        // Navigation refusée : le bouton ci-dessous prend le relais.
      }
      return;
    }

    notifyParentBrochure(brochureUrl);

    /* Le délai laisse sa chance à la page hôte. Si elle se déplace, ce cadre
       disparaît avec elle et ce minuteur ne s'exécute jamais. */
    const secours = window.setTimeout(() => {
      try {
        if (window.top) window.top.location.href = brochureUrl;
      } catch {
        // Navigation du haut refusée : le bouton prend le relais.
      }
    }, 1200);
    return () => window.clearTimeout(secours);
  }, [status, brochureUrl]);

  /**
   * Le jeton vit dans une ref (lue au moment de l'envoi) ET dans un etat (pour
   * que le bouton sache s'il peut partir). Sans ce second exemplaire, le
   * formulaire laissait envoyer avant que Turnstile ait répondu : le serveur
   * refusait, l'internaute voyait une erreur générique, et rien n'était
   * enregistré. L'attente est désormais visible plutôt que subie.
   */
  const [tokenPret, setTokenPret] = useState(false);
  const setTurnstileToken = useCallback((token: string | null) => {
    turnstileTokenRef.current = token;
    setTokenPret(token !== null);
  }, []);
  const verificationRequise = Boolean(TURNSTILE_SITE_KEY);

  const set = <K extends keyof Draft>(key: K) => (value: Draft[K]) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  function goToContact() {
    const parsed = universalStepOneSchema.safeParse({ budgetChoice: draft.budgetChoice });
    if (!parsed.success) {
      setErrors({ budgetChoice: parsed.error.issues[0]?.message ?? t.erreurReponseRequise });
      return;
    }
    setErrors({});
    setStep(2);
  }

  async function submit() {
    if (inFlightRef.current) return;

    const stepTwo = universalStepTwoSchema.safeParse({
      firstName: draft.firstName,
      lastName: draft.lastName,
      emailRaw: draft.emailRaw,
      phoneRaw: draft.phoneRaw,
      phoneCountry: draft.phoneCountry,
    });
    if (!stepTwo.success) {
      const next: Record<string, string> = {};
      for (const issue of stepTwo.error.issues) {
        const champ = String(issue.path[0] ?? "");
        if (champ && !next[champ]) next[champ] = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});

    /* L'attribution est RECONSTRUITE depuis l'adresse de la page, et non plus
       seulement relue dans le stockage de session.

       Le stockage ne suffit pas : ce formulaire vit dans un cadre d'une AUTRE
       origine que la vitrine, et plusieurs navigateurs — Safari en tête —
       refusent ou cloisonnent le stockage d'un cadre tiers. L'écriture échoue
       en silence (elle est dans un `try`), la relecture rend vide, et la
       demande arrive sans campagne. C'est ce qui s'est produit : une demande
       venue d'une publicité Instagram, avec `utm_campaign` et `fbclid` bien
       présents dans l'adresse, a été enregistrée avec toutes ses colonnes
       d'attribution à NULL.

       L'adresse de la page, elle, porte ces paramètres et ne peut pas être
       bloquée. Le stockage reste utile pour le PREMIER contact d'un visiteur
       arrivé plusieurs fois : `mergeAttribution` le conserve quand il existe,
       et prend l'adresse courante comme dernier contact. */
    const toucheCourante = buildTouch(
      window.location.href,
      document.referrer || null,
      new Date().toISOString(),
    );
    const attribution = mergeAttribution(readAttribution(), toucheCourante);
    const request = universalSubmissionRequestSchema.safeParse({
      slug,
      answers: {
        budgetChoice: draft.budgetChoice,
        ...stepTwo.data,
        company: draft.company,
      },
      context: {
        idempotencyKey: idempotencyKeyRef.current,
        originUrl: window.location.href,
        referrer: document.referrer || null,
        userAgent: navigator.userAgent || null,
        firstTouch: attribution.first ?? null,
        lastTouch: attribution.last ?? null,
        submittedAt: new Date().toISOString(),
      },
    });
    if (!request.success) {
      setStatus("error");
      setErrorMessage(t.erreurValidation);
      return;
    }

    if (verificationRequise && turnstileTokenRef.current === null) {
      setStatus("error");
      setErrorMessage(
        t.erreurVerification,
      );
      return;
    }

    inFlightRef.current = true;
    setStatus("submitting");
    setErrorMessage(null);
    try {
      const result = await submitUniversalInterestAction({
        ...request.data,
        /* La langue AFFICHÉE, pas celle du navigateur : c'est le texte que la
           personne a réellement lu qui doit décider de la brochure qu'elle
           reçoit. */
        langue,
        turnstileToken: turnstileTokenRef.current,
      });
      if (result.ok) {
        setBrochureUrl(result.brochureUrl ?? null);
        setStatus("done");
      } else {
        setStatus("error");
        setErrorMessage(result.message);
        if (result.resetChallenge) setChallengeResetKey((k) => k + 1);
      }
    } catch {
      setStatus("error");
      /* Une référence ici aussi : elle distingue « le serveur n'a jamais
         répondu » de « le serveur a répondu une erreur ». Sans elle, les deux
         se ressemblent sur une capture d'écran, et on cherche du mauvais
         côté. */
      setErrorMessage(
        t.erreurServeur,
      );
    } finally {
      inFlightRef.current = false;
    }
  }

  // --- Confirmation ---------------------------------------------------------
  if (status === "done") {
    return (
      <div ref={rootRef} className="uf-root" style={jetonsDAccent(accent)}>
        <div className="uf-card" role="status">
          <h1 className="uf-title">{t.confirmationTitre}</h1>
          <p className="uf-text">{t.confirmationCorps(propertyName)}</p>
          {brochureUrl ? (
            <a className="uf-btn uf-btn--primary uf-btn--wide" href={brochureUrl} target="_blank" rel="noopener noreferrer">
              {t.accederBrochure}
            </a>
          ) : brochureAvailable ? (
            <p className="uf-note">{t.brochureAVenir}</p>
          ) : null}
        </div>
      </div>
    );
  }

  const stepTitle = t.titresEtapes[step - 1] ?? "";

  return (
    <div ref={rootRef} className="uf-root" style={jetonsDAccent(accent)}>
      <div className="uf-card">
        <p className="uf-step" aria-label={t.etapeAria(step)}>
          {t.etape(step, stepTitle)}
        </p>

        {/* ----------------------------------------------------------- 1 */}
        {step === 1 ? (
          <fieldset className="uf-fieldset">
            <legend className="uf-title">{t.questionBudget}</legend>
            <div className="uf-choices">
              {/* « Pas de projet », puis les tranches réglées pour CE bien
                  (sans réglage : les trois réponses d'aujourd'hui) — et non
                  toutes celles qui peuvent exister en base. */}
              {reponsesBudget.map((choice) => (
                <label
                  key={choice}
                  className={`uf-choice ${draft.budgetChoice === choice ? "uf-choice--on" : ""}`}
                >
                  <input
                    type="radio"
                    name="budgetChoice"
                    value={choice}
                    checked={draft.budgetChoice === choice}
                    onChange={() => {
                      set("budgetChoice")(choice);
                      setErrors({});
                    }}
                  />
                  <span>{t.choixBudget[choice]}</span>
                </label>
              ))}
            </div>
            {errors.budgetChoice ? (
              <p role="alert" className="uf-error">
                {errors.budgetChoice}
              </p>
            ) : null}
            <button type="button" className="uf-btn uf-btn--primary uf-btn--wide" onClick={goToContact}>
              {t.continuer}
            </button>
          </fieldset>
        ) : null}

        {/* ----------------------------------------------------------- 2 */}
        {step === 2 ? (
          <form
            className="uf-fieldset"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <h1 className="uf-title">{t.titreContact}</h1>

            <div className="uf-grid">
              <Field
                label={t.prenom}
                value={draft.firstName}
                onChange={set("firstName")}
                error={errors.firstName}
                autoComplete="given-name"
              />
              <Field
                label={t.nom}
                value={draft.lastName}
                onChange={set("lastName")}
                error={errors.lastName}
                autoComplete="family-name"
              />
            </div>
            <Field
              label={t.email}
              type="email"
              value={draft.emailRaw}
              onChange={set("emailRaw")}
              error={errors.emailRaw}
              autoComplete="email"
            />
            <PhoneField
              label={t.telephone}
              numberValue={draft.phoneRaw}
              country={draft.phoneCountry}
              onNumberChange={set("phoneRaw")}
              onCountryChange={set("phoneCountry")}
              error={errors.phoneRaw}
            />

            {/* Pot de miel — invisible, jamais annoncé aux lecteurs d'écran. */}
            <div aria-hidden="true" className="uf-hp">
              <label>
                Société
                <input
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={draft.company}
                  onChange={(e) => set("company")(e.target.value)}
                />
              </label>
            </div>

            {/* Information, pas demande d'accord : aucune case, nulle part. */}
            <p className="uf-note">{t.mentionConfidentialite}</p>

            {TURNSTILE_SITE_KEY ? (
              <TurnstileWidget
                siteKey={TURNSTILE_SITE_KEY}
                action={BUYER_TURNSTILE_ACTION}
                onToken={(t) => setTurnstileToken(t)}
                onExpire={() => setTurnstileToken(null)}
                onError={() => setTurnstileToken(null)}
                resetKey={challengeResetKey}
              />
            ) : null}

            {errorMessage ? (
              <p role="alert" className="uf-error">
                {errorMessage}
              </p>
            ) : null}

            <div className="uf-actions">
              <button type="button" className="uf-btn" onClick={() => setStep(1)}>
                {t.retour}
              </button>
              <button
                type="submit"
                className="uf-btn uf-btn--primary"
                disabled={status === "submitting" || (verificationRequise && !tokenPret)}
              >
                {status === "submitting"
                  ? t.envoiEnCours
                  : verificationRequise && !tokenPret
                    ? t.verificationEnCours
                    : t.envoyer}
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  error,
  type = "text",
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  type?: string;
  autoComplete?: string;
}) {
  return (
    <label className="uf-field">
      <span className="uf-label">{label}</span>
      <input
        className="uf-input"
        type={type}
        value={value}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
      />
      {error ? (
        <span role="alert" className="uf-error">
          {error}
        </span>
      ) : null}
    </label>
  );
}
