import {
  BUDGET_SOURCES,
  CANAUX,
  FINANCEMENTS,
  HORIZON_TRANCHES,
  LONGUEURS_MAX,
  NEUF_OU_ANCIEN,
  USAGES,
  type FicheRecherche,
  type ProvenanceChamp,
  origineFiable,
} from "./fiche-recherche";
import { FREINS_VALEURS, freinLabel } from "./vocabulaire";

/**
 * LIRE LA NOTE D'APPEL ET PROPOSER LA FICHE DE RECHERCHE.
 *
 * Le commercial raccroche, dicte sa note, la fait mettre en forme. Jusqu'ici
 * l'histoire s'arrêtait là : il fallait ensuite rouvrir cinq blocs de
 * formulaire et retaper, champ par champ, ce qu'il venait d'écrire en
 * toutes lettres. Personne ne le faisait. C'est pour cela que la fiche de
 * recherche, livrée hier, est encore vide : 0 chambre, 0 surface, 1 budget
 * chiffré sur 1 721 lignes. L'outil demandait deux fois le même travail.
 *
 * Ce module fait le second. Il ne fait QUE proposer.
 *
 * CE QUI TIENT TOUT, ET QU'IL NE FAUT PAS DÉFAIRE :
 *
 * 1. RIEN NE S'ÉCRIT SANS UN CLIC. Le modèle rend des propositions ; elles
 *    s'affichent, le commercial décoche ce qui est faux, et seul ce qui reste
 *    coché part en base. Une fiche de recherche sert à mettre un bien en face
 *    d'une personne : une valeur inventée y envoie un commercial à un
 *    rendez-vous qui n'avait pas lieu d'être.
 *
 * 2. CHAQUE PROPOSITION PORTE SA CITATION. Le modèle doit recopier le passage
 *    de la note qui la justifie. Deux effets : il invente beaucoup moins
 *    quand il doit citer, et le commercial vérifie d'un coup d'œil au lieu de
 *    relire la note. Une proposition sans citation est écartée ici même.
 *
 * 3. CE QU'UN HUMAIN A DIT NE SE FAIT PAS ÉCRASER EN SILENCE. Une proposition
 *    qui contredit une valeur déjà posée au téléphone ou au formulaire arrive
 *    DÉCOCHÉE et signalée. Il faut un geste exprès pour remplacer.
 *
 * 4. TOUT CE QUI N'EST PAS DANS UN VOCABULAIRE FERMÉ EST JETÉ. Un horizon
 *    inventé, un financement approximatif, un critère qui n'existe pas dans la
 *    liste commune : écartés, sans erreur ni message. Une proposition refusée
 *    n'est pas une panne, c'est le fonctionnement normal.
 *
 * Module NEUTRE — ni serveur, ni client : aucune clé, aucun réseau, tout est
 * testable. L'appel au modèle vit dans `extraction-fiche.server.ts`.
 */

/* ------------------------------------------------------- Ce qu'on demande */

/**
 * La consigne.
 *
 * Elle répète l'interdit central de `gabarit-note` — n'invente rien — parce
 * qu'ici il est encore plus dangereux : une note mal mise en forme se relit,
 * une fiche mal remplie se propage dans les propositions de biens.
 */
export const CONSIGNE_EXTRACTION = `Tu lis la note d'appel d'un commercial immobilier et tu en extrais ce que la personne a dit chercher.

Tu réponds UNIQUEMENT en appelant l'outil fourni. Pas de texte, pas de commentaire.

Règles, par ordre d'importance :

1. N'INVENTE RIEN. Tu n'extrais que ce qui est écrit dans la note. Pas de budget déduit d'un type de bien, pas de ville supposée d'un prénom, pas d'horizon reconstitué d'un « bientôt ».
2. CITE. Chaque bloc que tu remplis doit porter le passage EXACT de la note qui le justifie, recopié mot pour mot. Si tu ne peux pas citer, laisse le bloc vide.
3. Quand la note ne dit rien sur un bloc, laisse-le vide (null). Un bloc vide est la bonne réponse la plupart du temps : une note d'appel parle rarement de tout.
4. N'extrais une valeur de liste fermée que si elle correspond VRAIMENT. « Il veut voir avant l'été » n'est pas une tranche d'horizon si on ne sait pas en quelle année ; « il a de quoi » n'est pas un accord bancaire.
5. Les montants sont en euros, en nombre entier, sans espace ni symbole. « 800 000 maximum » donne un maximum de 800000 et aucun minimum.
6. Les lieux sont écrits tels que la personne les nomme, un par entrée, sans département ni région ajoutés.
7. Tu ne juges pas, tu ne conseilles pas, tu ne résumes pas. Tu extrais.`;

/** Rappelé juste avant la note, comme pour la mise en forme. */
export const RAPPEL_EXTRACTION =
  "Rappel : chaque bloc rempli porte sa citation, recopiée de la note ci-dessus. Sans citation, le bloc reste vide.";

/**
 * Le schéma de l'outil.
 *
 * Construit DEPUIS les vocabulaires du produit, jamais recopié : le jour où
 * une tranche d'horizon change, la consigne donnée au modèle change avec elle.
 * C'est la même raison qui a fait lire `crm_freins()` par la contrainte SQL
 * plutôt que d'en garder une copie.
 */
export function schemaExtraction(criteresConnus: readonly string[]): Record<string, unknown> {
  const citation = {
    type: "string",
    description: "Le passage exact de la note qui justifie ce bloc, recopié mot pour mot.",
  };
  const bloc = (proprietes: Record<string, unknown>) => ({
    type: ["object", "null"],
    properties: { ...proprietes, citation },
    required: ["citation"],
    additionalProperties: false,
  });

  return {
    type: "object",
    properties: {
      zones: bloc({
        recherchees: { type: "array", items: { type: "string" } },
        exclues: { type: "array", items: { type: "string" } },
      }),
      budget: bloc({
        min_euros: { type: ["integer", "null"] },
        max_euros: { type: ["integer", "null"] },
      }),
      horizon: bloc({
        tranche: { type: ["string", "null"], enum: [...HORIZON_TRANCHES, null] },
        date_cible: {
          type: ["string", "null"],
          description: "Date au format AAAA-MM-JJ, seulement si la note la donne.",
        },
      }),
      usage: bloc({
        nature: { type: ["string", "null"], enum: [...USAGES, null] },
        neuf_ou_ancien: { type: ["string", "null"], enum: [...NEUF_OU_ANCIEN, null] },
      }),
      financement: bloc({
        etat: { type: ["string", "null"], enum: [...FINANCEMENTS, null] },
        vente_prealable: {
          type: ["boolean", "null"],
          description: "Vrai seulement si la note dit qu'un bien doit être vendu avant d'acheter.",
        },
      }),
      minimums: bloc({
        chambres: { type: ["integer", "null"] },
        surface_m2: { type: ["integer", "null"] },
      }),
      criteres: bloc({
        indispensables: { type: "array", items: { type: "string", enum: [...criteresConnus] } },
        eliminatoires: { type: "array", items: { type: "string", enum: [...criteresConnus] } },
      }),
      frein: bloc({
        valeur: { type: ["string", "null"], enum: [...FREINS_VALEURS, null] },
      }),
      contexte: bloc({
        motivation: { type: ["string", "null"] },
        decideurs: { type: ["string", "null"] },
        canal: { type: ["string", "null"], enum: [...CANAUX, null] },
        creneaux: { type: ["string", "null"] },
      }),
    },
    required: [],
    additionalProperties: false,
  };
}

/* --------------------------------------------------- Ce qu'on en fait */

/** Une valeur proposée, prête à être cochée. */
export interface Proposition {
  /** Identifiant stable : c'est lui que la case à cocher renvoie. */
  cle: string;
  /** Le groupe de champs, donc le bloc de l'écran. */
  champ: string;
  /** Ce qui est proposé, en français. */
  valeur: string;
  /** Ce qu'il y a déjà, en français, ou `null` si la fiche est vide là-dessus. */
  existant: string | null;
  /** D'où vient ce qu'il y a déjà. Sert à décider si on écrase. */
  origineExistante: string | null;
  verdict: "nouveau" | "confirme" | "contredit";
  /** Le passage de la note qui justifie la proposition. Jamais vide. */
  citation: string;
  /**
   * Ce qui part en base si on coche, dans la langue de
   * `enregistrerFicheRechercheAction` (les clés de `CHAMPS_PATCH`, en
   * camelCase) et non dans celle des colonnes : l'écriture emprunte ainsi la
   * porte qui existe déjà, avec sa validation Zod et sa traduction, au lieu
   * d'en ouvrir une seconde.
   */
  patch: Record<string, unknown>;
}

const MAX_EUROS = 100_000_000;
const MAX_CITATION = 300;

function texteCourt(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const net = v.trim().replace(/\s+/gu, " ");
  return net === "" ? null : net.slice(0, max);
}

function entierBorne(v: unknown, max: number): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const n = Math.trunc(v);
  return n > 0 && n <= max ? n : null;
}

function listeDeTextes(v: unknown, permises: readonly string[] | null): string[] {
  if (!Array.isArray(v)) return [];
  const vus = new Set<string>();
  for (const e of v) {
    const t = texteCourt(e, 80);
    if (!t) continue;
    const net = permises ? t : t.toLowerCase();
    if (permises && !permises.includes(net)) continue;
    vus.add(net);
  }
  return [...vus];
}

function valeurDeListe(v: unknown, permises: readonly string[]): string | null {
  return typeof v === "string" && permises.includes(v) ? v : null;
}

/** Une date n'est acceptée que complète, et seulement dans l'avenir proche. */
function dateCible(v: unknown, aujourdhui: string): string | null {
  const t = texteCourt(v, 10);
  if (!t || !/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  if (Number.isNaN(Date.parse(t))) return null;
  /* Une date passée vient d'une note ancienne relue, pas d'un projet : la
     retenir ferait remonter le dossier immédiatement dans « À réveiller ». */
  return t >= aujourdhui ? t : null;
}

function euros(cents: number | null): string {
  return cents === null ? "—" : `${Math.round(cents / 100).toLocaleString("fr-FR")} €`;
}

/** Le bloc du modèle, s'il est exploitable : un objet avec une citation. */
function blocAvecCitation(brut: unknown): { bloc: Record<string, unknown>; citation: string } | null {
  if (typeof brut !== "object" || brut === null || Array.isArray(brut)) return null;
  const bloc = brut as Record<string, unknown>;
  const citation = texteCourt(bloc.citation, MAX_CITATION);
  /* Pas de citation, pas de proposition. C'est le garde-fou le moins cher et
     le plus efficace contre une valeur inventée de toutes pièces. */
  return citation ? { bloc, citation } : null;
}

/**
 * Des blocs du modèle aux propositions affichables.
 *
 * `fiche` et `provenances` servent à répondre à la seule question qui compte
 * avant d'écraser quoi que ce soit : est-ce qu'un humain avait déjà dit autre
 * chose ?
 */
export function propositionsDepuisExtrait(
  brut: unknown,
  fiche: FicheRecherche,
  provenances: ReadonlyMap<string, ProvenanceChamp>,
  options: { criteresConnus?: readonly string[]; aujourdhui?: string } = {},
): Proposition[] {
  if (typeof brut !== "object" || brut === null) return [];
  const extrait = brut as Record<string, unknown>;
  const criteres = options.criteresConnus ?? [];
  const jour = options.aujourdhui ?? new Date().toISOString().slice(0, 10);
  const out: Proposition[] = [];

  const ajoute = (
    cle: string,
    champ: string,
    valeur: string,
    existant: string | null,
    citation: string,
    patch: Record<string, unknown>,
  ) => {
    const prov = provenances.get(champ);
    const origine = prov?.origine ?? null;
    /* « Confirme » est une information utile : elle dit au commercial que la
       note et la fiche s'accordent, et lui évite de se demander pourquoi la
       proposition n'apparaît pas. Elle ne propose aucune écriture. */
    const verdict: Proposition["verdict"] =
      existant === null ? "nouveau" : existant === valeur ? "confirme" : "contredit";
    out.push({ cle, champ, valeur, existant, origineExistante: origine, verdict, citation, patch });
  };

  // --- Zones ---------------------------------------------------------------
  const z = blocAvecCitation(extrait.zones);
  if (z) {
    const recherchees = listeDeTextes(z.bloc.recherchees, null);
    const exclues = listeDeTextes(z.bloc.exclues, null);
    if (recherchees.length > 0) {
      ajoute(
        "zones.recherchees",
        "zones",
        recherchees.join(", "),
        fiche.locations.length > 0 ? fiche.locations.join(", ") : null,
        z.citation,
        { locations: recherchees },
      );
    }
    if (exclues.length > 0) {
      ajoute(
        "zones.exclues",
        "zones",
        `hors ${exclues.join(", ")}`,
        fiche.zonesExclues.length > 0 ? `hors ${fiche.zonesExclues.join(", ")}` : null,
        z.citation,
        { zonesExclues: exclues },
      );
    }
  }

  // --- Budget --------------------------------------------------------------
  const b = blocAvecCitation(extrait.budget);
  if (b) {
    const min = entierBorne(b.bloc.min_euros, MAX_EUROS);
    const max = entierBorne(b.bloc.max_euros, MAX_EUROS);
    /* Un minimum au-dessus du maximum est un signe de lecture ratée, pas une
       fourchette : la base refuserait, autant ne pas le proposer. */
    if ((min !== null || max !== null) && !(min !== null && max !== null && max < min)) {
      const patch: Record<string, unknown> = { budgetSource: "declare" };
      if (min !== null) patch.budgetMinCents = min * 100;
      if (max !== null) patch.budgetMaxCents = max * 100;
      const enClair = `${min === null ? "—" : `${min.toLocaleString("fr-FR")} €`} à ${
        max === null ? "—" : `${max.toLocaleString("fr-FR")} €`
      }`;
      const avant =
        fiche.budgetMinCents === null && fiche.budgetMaxCents === null
          ? null
          : `${euros(fiche.budgetMinCents)} à ${euros(fiche.budgetMaxCents)}`;
      ajoute("budget", "budget", enClair, avant, b.citation, patch);
    }
  }

  // --- Horizon -------------------------------------------------------------
  const h = blocAvecCitation(extrait.horizon);
  if (h) {
    const tranche = valeurDeListe(h.bloc.tranche, HORIZON_TRANCHES);
    const date = dateCible(h.bloc.date_cible, jour);
    if (tranche || date) {
      const patch: Record<string, unknown> = {};
      if (tranche) patch.horizonTranche = tranche;
      if (date) patch.horizonDate = date;
      ajoute(
        "horizon",
        "horizon",
        [tranche, date].filter(Boolean).join(", "),
        [fiche.horizonTranche, fiche.horizonDate].filter(Boolean).join(", ") || null,
        h.citation,
        patch,
      );
    }
  }

  // --- Usage ---------------------------------------------------------------
  const u = blocAvecCitation(extrait.usage);
  if (u) {
    const nature = valeurDeListe(u.bloc.nature, USAGES);
    const etat = valeurDeListe(u.bloc.neuf_ou_ancien, NEUF_OU_ANCIEN);
    if (nature || etat) {
      const patch: Record<string, unknown> = {};
      if (nature) patch.projectNature = nature;
      if (etat) patch.neufOuAncien = etat;
      ajoute(
        "usage",
        "usage",
        [nature, etat].filter(Boolean).join(", "),
        [fiche.projectNature, fiche.neufOuAncien].filter(Boolean).join(", ") || null,
        u.citation,
        patch,
      );
    }
  }

  // --- Financement ---------------------------------------------------------
  const f = blocAvecCitation(extrait.financement);
  if (f) {
    const etat = valeurDeListe(f.bloc.etat, FINANCEMENTS);
    /* `false` n'est pas une information : la note ne dit presque jamais qu'il
       n'y a PAS de bien à vendre. Seul `true` se propose. */
    const vente = f.bloc.vente_prealable === true;
    if (etat || vente) {
      const patch: Record<string, unknown> = {};
      if (etat) patch.financing = etat;
      if (vente) patch.ventePrealable = true;
      ajoute(
        "financement",
        "financement",
        [etat, vente ? "doit vendre avant" : null].filter(Boolean).join(", "),
        [fiche.financing, fiche.ventePrealable ? "doit vendre avant" : null]
          .filter(Boolean)
          .join(", ") || null,
        f.citation,
        patch,
      );
    }
  }

  // --- Minimums ------------------------------------------------------------
  const m = blocAvecCitation(extrait.minimums);
  if (m) {
    const chambres = entierBorne(m.bloc.chambres, 30);
    const surface = entierBorne(m.bloc.surface_m2, 5_000);
    if (chambres !== null || surface !== null) {
      const patch: Record<string, unknown> = {};
      if (chambres !== null) patch.chambresMin = chambres;
      if (surface !== null) patch.surfaceMinM2 = surface;
      const enClair = [
        chambres === null ? null : `${chambres} chambres au moins`,
        surface === null ? null : `${surface} m² au moins`,
      ]
        .filter(Boolean)
        .join(", ");
      const avant =
        [
          fiche.chambresMin === null ? null : `${fiche.chambresMin} chambres au moins`,
          fiche.surfaceMinM2 === null ? null : `${fiche.surfaceMinM2} m² au moins`,
        ]
          .filter(Boolean)
          .join(", ") || null;
      ajoute("minimums", "minimums", enClair, avant, m.citation, patch);
    }
  }

  // --- Critères ------------------------------------------------------------
  const c = blocAvecCitation(extrait.criteres);
  if (c) {
    const indispensables = listeDeTextes(c.bloc.indispensables, criteres);
    const eliminatoires = listeDeTextes(c.bloc.eliminatoires, criteres).filter(
      /* Un critère ne peut pas être les deux à la fois : la base le refuse, et
         la proposition la plus probable est la première. */
      (t) => !indispensables.includes(t),
    );
    if (indispensables.length > 0) {
      ajoute(
        "criteres.indispensables",
        "indispensables",
        indispensables.join(", "),
        fiche.tagsIndispensables.length > 0 ? fiche.tagsIndispensables.join(", ") : null,
        c.citation,
        { tagsIndispensables: indispensables },
      );
    }
    if (eliminatoires.length > 0) {
      ajoute(
        "criteres.eliminatoires",
        "eliminatoires",
        eliminatoires.join(", "),
        fiche.tagsEliminatoires.length > 0 ? fiche.tagsEliminatoires.join(", ") : null,
        c.citation,
        { tagsEliminatoires: eliminatoires },
      );
    }
  }

  // --- Ce qui bloque -------------------------------------------------------
  const fr = blocAvecCitation(extrait.frein);
  if (fr) {
    const valeur = valeurDeListe(fr.bloc.valeur, FREINS_VALEURS);
    if (valeur) {
      ajoute(
        "frein",
        "frein",
        freinLabel(valeur),
        fiche.frein ? freinLabel(fiche.frein) : null,
        fr.citation,
        { frein: valeur },
      );
    }
  }

  // --- Contexte humain -----------------------------------------------------
  const ct = blocAvecCitation(extrait.contexte);
  if (ct) {
    const motivation = texteCourt(ct.bloc.motivation, LONGUEURS_MAX.motivation);
    const decideurs = texteCourt(ct.bloc.decideurs, LONGUEURS_MAX.decideurs);
    const creneaux = texteCourt(ct.bloc.creneaux, LONGUEURS_MAX.creneaux);
    const canal = valeurDeListe(ct.bloc.canal, CANAUX);
    if (motivation || decideurs || creneaux || canal) {
      const patch: Record<string, unknown> = {};
      if (motivation) patch.motivation = motivation;
      if (decideurs) patch.decideurs = decideurs;
      if (creneaux) patch.creneaux = creneaux;
      if (canal) patch.canalPrefere = canal;
      const enClair = [motivation, decideurs, creneaux, canal].filter(Boolean).join(" · ");
      const avant =
        [fiche.motivation, fiche.decideurs, fiche.creneaux, fiche.canalPrefere]
          .filter(Boolean)
          .join(" · ") || null;
      ajoute("contexte", "contexte", enClair, avant, ct.citation, patch);
    }
  }

  return out;
}

/**
 * Faut-il cocher cette proposition d'emblée ?
 *
 * Une nouveauté, oui : c'est précisément le travail qu'on vient épargner. Une
 * contradiction, non — et surtout pas quand ce qu'elle contredit a été dit par
 * la personne elle-même. Une confirmation, non plus : il n'y a rien à écrire.
 */
export function cocheParDefaut(p: Proposition): boolean {
  if (p.verdict === "confirme") return false;
  if (p.verdict === "nouveau") return true;
  return !origineFiable(p.origineExistante);
}

/** Ce qu'une proposition change, dit en une phrase, pour l'écran. */
export function effetEnClair(p: Proposition): string {
  if (p.verdict === "nouveau") return "Rien de renseigné pour l’instant";
  if (p.verdict === "confirme") return "Déjà renseigné à l’identique — rien à écrire";
  return `Remplacerait : ${p.existant}`;
}

/**
 * Le patch à envoyer en base, pour les seules propositions cochées.
 *
 * Les patchs se fusionnent dans l'ordre d'affichage : deux propositions du
 * même groupe (les zones recherchées et les zones exclues) écrivent deux clés
 * différentes et ne se marchent pas dessus.
 */
export function patchDepuisPropositions(
  propositions: readonly Proposition[],
  cochees: readonly string[],
): { patch: Record<string, unknown>; champs: string[] } {
  const retenues = new Set(cochees);
  const patch: Record<string, unknown> = {};
  const champs: string[] = [];
  for (const p of propositions) {
    if (!retenues.has(p.cle)) continue;
    /* Une confirmation n'écrit rien, même cochée : elle ne propose aucune
       valeur nouvelle, et l'écrire remettrait la date de renseignement à
       aujourd'hui pour rien. */
    if (p.verdict === "confirme") continue;
    Object.assign(patch, p.patch);
    if (!champs.includes(p.champ)) champs.push(p.champ);
  }
  return { patch, champs };
}

export { BUDGET_SOURCES };
