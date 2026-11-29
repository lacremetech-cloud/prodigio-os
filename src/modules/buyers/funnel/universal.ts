import { z } from "zod";
import { DEFAULT_PHONE_COUNTRY } from "@/modules/mandates/funnel/normalize";

/**
 * Formulaire acquéreur **universel** — deux écrans, valable pour n'importe quel
 * bien, embarquable sur une annonce hébergée ailleurs.
 *
 * Son vocabulaire de budget est **distinct** de `BUDGET_BANDS` (funnel V1) et le
 * reste : trois des cinq réponses sont à cheval sur les anciennes tranches, et
 * « aucun projet » n'est pas « à définir ». Aucune conversion n'est faite dans
 * un sens ni dans l'autre — les deux vocabulaires coexistent, chacun fidèle au
 * formulaire qui l'a produit. Miroir des CHECK de
 * `20260922090000_buyer_universal_form_v1.sql`.
 */

export const UNIVERSAL_FUNNEL_VERSION = "universal-v1" as const;

/**
 * Version de la mention d'information affichée sous les champs. Elle est
 * conservée avec chaque demande, suffixée par la langue affichée
 * (`versionMention`, dans `langue.ts`) : `buyer-universal-v2-2026-11-fr`.
 * Changer le texte, c'est changer cette version : les demandes déjà reçues
 * gardent la leur, preuve de ce qu'elles ont vu.
 *
 * v1 (septembre 2026) : « … Elles ne sont pas cédées à des tiers. », devenue
 * inexacte avec l'envoi des conversions à Meta (docs/27).
 * v2 (novembre 2026) : texte validé par Victor, juriste, le 29/11/2026.
 */
export const UNIVERSAL_CONSENT_NOTICE_VERSION = "buyer-universal-v2-2026-11" as const;

/**
 * La mention française. Courte et non bloquante : affichée sous les champs,
 * sans case à cocher ; l'afficher informe, cela ne demande pas un accord.
 * Elle dit ce qui se passe réellement : l'empreinte (hachage) des
 * coordonnées et les données de connexion partent chez Meta, depuis le
 * serveur (docs/27). L'anglaise est dans `langue.ts`.
 */
export const UNIVERSAL_PRIVACY_NOTICE =
  "Vos coordonnées servent à répondre à votre demande et à vous envoyer la brochure. " +
  "Pour mesurer et améliorer nos publicités, une empreinte de ces coordonnées et vos " +
  "données de connexion (adresse IP, navigateur, clic publicitaire) sont transmises à " +
  "Meta. Elles ne sont jamais vendues.";

// --- Budget (miroir SQL) -----------------------------------------------------
export const BUYER_BUDGET_CHOICES = [
  "aucun_projet",
  "500k_1m",
  "plus_1m",
  /* Plus proposées, mais toujours lues : des dossiers les portent, et une
     liste qui oublie l'historique affiche un identifiant technique à la place
     d'un libellé. */
  "1m_2m",
  "2m_3m",
  "plus_3m",
] as const;
export type BuyerBudgetChoice = (typeof BUYER_BUDGET_CHOICES)[number];

/**
 * LES TROIS RÉPONSES RÉELLEMENT PROPOSÉES.
 *
 * Cinq tranches, c'était cinq décisions à prendre debout dans la rue, sur un
 * téléphone, avant même d'avoir vu le bien. Trois suffisent à trier : pas de
 * projet, le bas de la fourchette, le reste. Le commercial affine ensuite, au
 * téléphone, où la question se pose mieux.
 *
 * Distinct de `BUYER_BUDGET_CHOICES`, qui reste la liste de TOUT ce qui peut
 * exister en base.
 */
export const BUDGET_CHOICES_PROPOSES = [
  "aucun_projet",
  "500k_1m",
  "plus_1m",
] as const satisfies readonly BuyerBudgetChoice[];

/** Question de l'écran 1, au mot près. Elle porte le « si oui » : le budget
 *  n'est pas demandé seul, il est la suite d'une question sur l'existence même
 *  d'un projet. « Non, je n'ai pas de projet » est une réponse pleine. */
export const BUDGET_QUESTION = "Avez-vous un projet ? Si oui, quel est votre budget ?";

export const BUDGET_CHOICE_LABELS: Record<BuyerBudgetChoice, string> = {
  aucun_projet: "Non, je n'ai pas de projet",
  "500k_1m": "Oui, entre 500 000 € et 1 million d'euros",
  plus_1m: "Plus de 1 million d'euros",
  "1m_2m": "Oui, entre 1 et 2 millions d'euros",
  "2m_3m": "Oui, entre 2 et 3 millions d'euros",
  plus_3m: "Plus de 3 millions d'euros",
};

/**
 * Les mêmes réponses, en version courte — pour une colonne de tableau.
 *
 * Le libellé long est la QUESTION telle qu'elle a été posée : il a sa place sur
 * la fiche, où l'on veut savoir ce qu'on a demandé à la personne. Dans une
 * liste, « Oui, entre 500 000 € et 1 million d'euros » passait sur deux lignes
 * et poussait tout le reste.
 */
export const BUDGET_CHOICE_COURT: Record<BuyerBudgetChoice, string> = {
  aucun_projet: "Pas de projet",
  "500k_1m": "500 000 € – 1 M€",
  plus_1m: "Plus d'1 M€",
  "1m_2m": "1 – 2 M€",
  "2m_3m": "2 – 3 M€",
  plus_3m: "Plus de 3 M€",
};

/**
 * Bornes indicatives en centimes. `aucun_projet` n'en a **pas** : ce n'est pas
 * un budget inconnu, c'est l'absence de projet. Miroir de
 * `public.buyer_choice_bounds(text)`.
 */
export function budgetChoiceBounds(
  choice: BuyerBudgetChoice,
): { min: number | null; max: number | null } {
  switch (choice) {
    case "500k_1m":
      return { min: 50_000_000, max: 100_000_000 };
    case "plus_1m":
      return { min: 100_000_000, max: null };
    case "1m_2m":
      return { min: 100_000_000, max: 200_000_000 };
    case "2m_3m":
      return { min: 200_000_000, max: 300_000_000 };
    case "plus_3m":
      return { min: 300_000_000, max: null };
    case "aucun_projet":
      return { min: null, max: null };
  }
}

// --- Schémas -----------------------------------------------------------------
export const budgetChoiceSchema = z.enum(BUYER_BUDGET_CHOICES, {
  message: "Indiquez votre budget.",
});

/** Écran 1 — le projet. Une seule question, celle qui qualifie. */
export const universalStepOneSchema = z.object({
  budgetChoice: budgetChoiceSchema,
});

/**
 * Écran 2 — la prise de contact. **Quatre champs, et rien d'autre.**
 *
 * Aucune case : ni obligatoire, ni précochée, ni facultative. Cette première
 * version ne recueille **aucun consentement marketing**, et n'en fabrique donc
 * aucun. Une information de confidentialité courte est affichée, sans case à
 * cocher — l'afficher n'est pas demander un accord.
 *
 * En base, l'absence de question s'écrit `consent_given = NULL` et
 * `privacy_records.choice = 'non_demande'` — jamais `refuse`, qui affirmerait
 * une opposition que personne n'a exprimée. La demande, le contact, l'intérêt
 * et la brochure aboutissent de toute façon : rien n'est conditionné à ce
 * champ (`submit_buyer_interest` ne pose aucune garde dessus).
 */
export const universalStepTwoSchema = z.object({
  firstName: z.string().trim().min(1, "Prénom requis.").max(80),
  lastName: z.string().trim().min(1, "Nom requis.").max(80),
  emailRaw: z.string().trim().min(1, "E-mail requis.").max(180),
  phoneRaw: z.string().trim().min(1, "Téléphone requis.").max(40),
  phoneCountry: z.string().trim().length(2).toUpperCase().default(DEFAULT_PHONE_COUNTRY),
});

export const universalBuyerAnswersSchema = universalStepOneSchema
  .extend(universalStepTwoSchema.shape)
  .extend({
    /**
     * Pot de miel. Le schéma l'ACCEPTE rempli, volontairement : c'est l'action
     * serveur qui le repère et renvoie un accusé « ok » silencieux. Le rejeter
     * ici en erreur de validation apprendrait au robot qu'il a été repéré, et
     * lui indiquerait quoi changer. Défense faible de toute façon — Turnstile
     * reste la vraie garde.
     */
    company: z.string().max(200).optional().default(""),
  });

export type UniversalBuyerAnswers = z.infer<typeof universalBuyerAnswersSchema>;

/** Les deux écrans, dans l'ordre. Il n'y en a jamais un troisième. */
export const UNIVERSAL_STEPS = [
  { id: "projet", title: "Votre projet" },
  { id: "contact", title: "Vous recontacter" },
] as const;

export type UniversalStepId = (typeof UNIVERSAL_STEPS)[number]["id"];
