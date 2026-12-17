import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { env as envGlobal, estResumeIaConfigure } from "@/config";
import type { Env } from "@/config";
import { prepareMatiere } from "./gabarit-note";
import { clientAnthropic } from "./resume-ia";
import { CONSIGNE_EXTRACTION, RAPPEL_EXTRACTION, schemaExtraction } from "./extraction-fiche";

/**
 * L'APPEL QUI FAIT LIRE LA NOTE.
 *
 * Il rend un objet brut, non validé : tout le contrôle vit dans
 * `extraction-fiche.ts`, qui est testable sans clé ni réseau. Ce module ne
 * fait que parler à l'API et ne jamais lever.
 *
 * LE MODÈLE. Sonnet, et non Haiku comme pour la mise en forme. Reformater une
 * note déjà écrite n'est pas une tâche de jugement ; décider que « il veut voir
 * avant l'été » n'est PAS un horizon datable en est une. Au volume de l'équipe
 * — quelques dizaines d'appels notés par mois — l'écart de facture se compte en
 * euros sur l'année, et une valeur fausse coûte un rendez-vous inutile.
 *
 * L'OUTIL PLUTÔT QUE DU JSON LIBRE. Le schéma est imposé par l'API : le modèle
 * ne peut pas rendre une tranche d'horizon inventée ni un champ hors liste.
 * C'est une barrière de plus avant celles du module neutre, pas à leur place.
 */
const MODELE = "claude-sonnet-5-5";

/** Un extrait tient en quelques centaines de jetons ; la marge est large. */
const MAX_JETONS = 2_000;

const NOM_OUTIL = "fiche_de_recherche";

export type ExtractionResultat =
  | { ok: true; extrait: Record<string, unknown>; tronquee: boolean }
  | { ok: false; motif: "non_configure" | "vide" | "indisponible" | "refus" | "illisible" };

/**
 * Rend ce que le modèle a lu dans la note, ou dit pourquoi il n'a rien lu.
 *
 * Ne lève JAMAIS, pour la même raison que `mettreEnFormeLaNote` : derrière
 * l'appel il y a un commercial qui vient de raccrocher, et une exception non
 * rattrapée lui afficherait une page d'erreur à la place de sa note.
 */
export async function lireLaNotePourLaFiche(
  brut: string,
  criteresConnus: readonly string[],
  source: Pick<Env, "ANTHROPIC_API_KEY"> = envGlobal,
): Promise<ExtractionResultat> {
  if (!estResumeIaConfigure(source)) return { ok: false, motif: "non_configure" };

  const matiere = prepareMatiere(brut);
  if (!matiere) return { ok: false, motif: "vide" };

  try {
    const reponse = await clientAnthropic(source.ANTHROPIC_API_KEY!.trim()).messages.create({
      model: MODELE,
      max_tokens: MAX_JETONS,
      output_config: { effort: "low" },
      system: CONSIGNE_EXTRACTION,
      tools: [
        {
          name: NOM_OUTIL,
          description:
            "Enregistre ce que la personne a dit chercher, bloc par bloc, chacun avec sa citation.",
          input_schema: schemaExtraction(criteresConnus) as Anthropic.Tool["input_schema"],
        },
      ],
      /* Le modèle n'a pas le choix : il appelle l'outil ou rien. Sans cela il
         répond parfois en prose « je n'ai rien trouvé », ce qui coûte un appel
         pour un résultat qu'on ne sait pas lire. */
      tool_choice: { type: "tool", name: NOM_OUTIL },
      messages: [{ role: "user", content: `${matiere.texte}\n\n---\n${RAPPEL_EXTRACTION}` }],
    });

    if (reponse.stop_reason === "refusal") return { ok: false, motif: "refus" };

    const appel = reponse.content.find(
      (bloc): bloc is Anthropic.ToolUseBlock => bloc.type === "tool_use" && bloc.name === NOM_OUTIL,
    );
    if (!appel) return { ok: false, motif: "illisible" };
    if (typeof appel.input !== "object" || appel.input === null) {
      return { ok: false, motif: "illisible" };
    }

    return {
      ok: true,
      extrait: appel.input as Record<string, unknown>,
      tronquee: matiere.tronquee,
    };
  } catch (erreur) {
    /* Du plus précis au plus général, et AUCUNE NOTE JOURNALISÉE : elle porte
       le nom, le budget et parfois la situation familiale d'un acquéreur réel.
       On consigne la cause, jamais la matière. Même discipline que
       `mettreEnFormeLaNote`, et volontairement répétée plutôt que factorisée :
       ce module ne traite pas les mêmes motifs, et le chemin de la mise en
       forme tourne en production sans test — on ne le refactore pas en passant. */
    if (erreur instanceof Anthropic.AuthenticationError) {
      console.error("[extraction-fiche] cle refusee par l'API");
    } else if (erreur instanceof Anthropic.RateLimitError) {
      console.error("[extraction-fiche] quota atteint");
    } else if (erreur instanceof Anthropic.APIConnectionError) {
      console.error("[extraction-fiche] API injoignable");
    } else if (erreur instanceof Anthropic.APIError) {
      console.error(`[extraction-fiche] erreur API (${erreur.status ?? "?"})`);
    } else {
      console.error("[extraction-fiche] erreur inattendue");
    }
    return { ok: false, motif: "indisponible" };
  }
}
