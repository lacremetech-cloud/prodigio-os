/**
 * LA CARTE DE LA DEMANDE : des comptes bruts à un écran lisible.
 *
 * `crm_carte_demande` rend des lignes (rubrique, clé, n, sur) et aucun libellé
 * français — c'est voulu : les libellés vivent dans `vocabulaire.ts` et
 * `fiche-recherche.ts`, et une fonction SQL qui renverrait « Budget trop
 * juste » en créerait une seconde copie. Ce module est la traduction, et la
 * seule.
 *
 * DEUX NATURES DE RUBRIQUE, ET LES CONFONDRE DONNE DES POURCENTAGES FAUX.
 *
 *   • EXCLUSIVE : un dossier compte pour une seule valeur. Un horizon, un
 *     frein, une qualification. La somme des `n` est donc le nombre de
 *     dossiers RENSEIGNÉS, et « 62 sur 400 » veut dire quelque chose.
 *   • MULTIPLE : un dossier compte pour plusieurs valeurs. Les zones, les
 *     types, les critères. La somme dépasse allègrement le nombre de dossiers,
 *     et un « taux de remplissage » calculé dessus annoncerait 180 %.
 *
 * Pour les rubriques multiples, ce module ne calcule donc AUCUN taux : il dit
 * « cité par 58 dossiers », et c'est tout ce qu'on peut honnêtement en dire.
 *
 * POURQUOI LE TAUX DE REMPLISSAGE EST AFFICHÉ PARTOUT. La fiche de recherche
 * enrichie date du 16 décembre : chambres, surfaces et critères sont encore
 * vides sur presque tous les dossiers. Un écran qui afficherait « 0 » sans dire
 * « sur 400, personne n'a encore répondu » se lirait comme « personne ne
 * demande de chambres ». C'est l'inverse d'un rapport utile.
 *
 * Module NEUTRE — ni serveur, ni client, aucune dépendance à Supabase : les
 * tests l'appellent avec des lignes écrites à la main.
 */

import { BUDGET_CHOICE_COURT, type BuyerBudgetChoice } from "@/modules/buyers/funnel/universal";

import {
  FINANCEMENT_LABELS,
  HORIZON_LABELS,
  USAGE_LABELS,
  type HorizonTranche,
} from "./fiche-recherche";
import { etape, freinLabel, qualification } from "./vocabulaire";

/** Une ligne telle que `crm_carte_demande` la rend. */
export interface LigneCarte {
  rubrique: string;
  cle: string | null;
  n: number;
  sur: number;
}

export interface ValeurCarte {
  cle: string;
  label: string;
  n: number;
  /** Part des dossiers du périmètre, entre 0 et 1. Jamais arrondie ici. */
  part: number;
}

export interface RubriqueCarte {
  cle: string;
  titre: string;
  /** Ce que la rubrique répond, affiché en légende sous le titre. */
  sens: string;
  exclusive: boolean;
  valeurs: ValeurCarte[];
  /** Dossiers ayant une valeur. N'a de sens que si `exclusive`. */
  renseignes: number;
  /** Dossiers du périmètre. */
  sur: number;
  /** Valeurs écartées par le plafond d'affichage. */
  reste: number;
}

/**
 * Les rubriques, dans l'ordre de l'écran.
 *
 * L'ordre n'est pas alphabétique : il suit la question qu'on se pose en
 * ouvrant le rapport. D'abord ce qui décide d'une mise en relation (budget,
 * secteur, type), ensuite ce qui l'affine (horizon, usage, minimums,
 * critères), ensuite ce qui l'empêche (freins), et pour finir où en sont ces
 * dossiers — un frein lu sans savoir s'il vient de dossiers morts ou vivants
 * ne veut pas dire la même chose.
 */
const RUBRIQUES: readonly {
  cle: string;
  titre: string;
  sens: string;
  exclusive: boolean;
  /** Au-delà, les valeurs sont comptées dans `reste`. 0 = pas de plafond. */
  plafond: number;
}[] = [
  {
    cle: "budget_declare",
    titre: "Budget annoncé",
    sens: "La tranche cochée au formulaire, ou celle corrigée par un commercial",
    exclusive: true,
    plafond: 0,
  },
  {
    cle: "budget_affine",
    titre: "Budget précisé au téléphone",
    sens: "Le plafond réel, par paliers de 250 000 €",
    exclusive: true,
    plafond: 0,
  },
  {
    cle: "secteur",
    titre: "Secteurs recherchés",
    sens: "Une personne peut en citer plusieurs",
    exclusive: false,
    plafond: 12,
  },
  {
    cle: "secteur_exclu",
    titre: "Secteurs écartés",
    sens: "Dits explicitement comme à éviter",
    exclusive: false,
    plafond: 8,
  },
  {
    cle: "type",
    titre: "Types de bien",
    sens: "Une personne peut en citer plusieurs",
    exclusive: false,
    plafond: 10,
  },
  {
    cle: "horizon",
    titre: "Horizon d’achat",
    sens: "Compté depuis le jour où la personne l’a dit",
    exclusive: true,
    plafond: 0,
  },
  {
    cle: "projet",
    titre: "Usage prévu",
    sens: "Ce que la personne compte faire du bien",
    exclusive: true,
    plafond: 0,
  },
  {
    cle: "financement",
    titre: "Financement",
    sens: "Où en est l’argent",
    exclusive: true,
    plafond: 0,
  },
  {
    cle: "vente_prealable",
    titre: "Doivent vendre avant",
    sens: "Un bien à céder conditionne l’achat",
    exclusive: true,
    plafond: 0,
  },
  {
    cle: "chambres",
    titre: "Chambres demandées",
    sens: "Le minimum accepté",
    exclusive: true,
    plafond: 0,
  },
  {
    cle: "surface",
    titre: "Surface demandée",
    sens: "Le minimum accepté, par paliers de 50 m²",
    exclusive: true,
    plafond: 0,
  },
  {
    cle: "indispensable",
    titre: "Critères indispensables",
    sens: "Sans quoi la personne ne visite pas",
    exclusive: false,
    plafond: 15,
  },
  {
    cle: "eliminatoire",
    titre: "Critères éliminatoires",
    sens: "Ce qui fait refuser un bien d’emblée",
    exclusive: false,
    plafond: 15,
  },
  {
    cle: "frein",
    titre: "Ce qui bloque",
    sens: "La famille du blocage ; le détail reste dans le motif écrit",
    exclusive: true,
    plafond: 0,
  },
  {
    cle: "etape",
    titre: "Où en sont ces dossiers",
    sens: "Pour savoir si les freins viennent de dossiers encore ouverts",
    exclusive: true,
    plafond: 0,
  },
  {
    cle: "qualification",
    titre: "Qualification",
    sens: "Le jugement porté par un humain",
    exclusive: true,
    plafond: 0,
  },
];

/** Majuscule initiale. Les zones sont stockées en minuscules, comme en base. */
function capitale(texte: string): string {
  const lettres = Array.from(texte);
  if (lettres.length === 0) return texte;
  return lettres[0]!.toUpperCase() + lettres.slice(1).join("");
}

/** Un nombre d'euros en libellé court : 750 000 €, 1,25 M€. */
export function paliersEnClair(euros: number): string {
  if (!Number.isFinite(euros)) return "—";
  if (euros >= 1_000_000) {
    const millions = euros / 1_000_000;
    const texte = Number.isInteger(millions)
      ? String(millions)
      : millions.toFixed(2).replace(/0+$/, "").replace(/\.$/, "").replace(".", ",");
    return `${texte} M€ et plus`;
  }
  return `${new Intl.NumberFormat("fr-FR").format(euros)} € et plus`;
}

/**
 * Le libellé d'une valeur, rubrique par rubrique.
 *
 * Aucune valeur n'est inventée : une clé qu'on ne sait pas traduire est rendue
 * telle quelle. Un identifiant technique à l'écran se remarque et se corrige ;
 * un libellé de repli le cache.
 */
export function labelValeur(rubrique: string, cle: string): string {
  switch (rubrique) {
    case "budget_declare":
      return BUDGET_CHOICE_COURT[cle as BuyerBudgetChoice] ?? cle;
    case "budget_affine": {
      const euros = Number(cle);
      return Number.isFinite(euros) ? paliersEnClair(euros) : cle;
    }
    case "horizon":
      return HORIZON_LABELS[cle as HorizonTranche] ?? cle;
    case "projet":
      return USAGE_LABELS[cle as keyof typeof USAGE_LABELS] ?? cle;
    case "financement":
      return FINANCEMENT_LABELS[cle] ?? cle;
    case "vente_prealable":
      return "Un bien à vendre d’abord";
    case "chambres": {
      const nb = Number(cle);
      if (!Number.isFinite(nb)) return cle;
      return nb <= 1 ? "1 chambre et plus" : `${nb} chambres et plus`;
    }
    case "surface": {
      const m2 = Number(cle);
      return Number.isFinite(m2) ? `${m2} m² et plus` : cle;
    }
    case "frein":
      return freinLabel(cle);
    case "etape":
      return etape(cle).label;
    case "qualification":
      return qualification(cle).label;
    case "secteur":
    case "secteur_exclu":
      return capitale(cle);
    default:
      return cle;
  }
}

/**
 * Les rubriques prêtes à afficher, dans l'ordre.
 *
 * Une rubrique SANS AUCUNE VALEUR est conservée, avec `renseignes: 0`. C'est
 * tout l'intérêt : « Chambres demandées — personne n'a encore répondu, sur 400
 * dossiers » est une information, et c'est même celle qui dit quoi demander au
 * prochain appel. La faire disparaître reviendrait à cacher le travail qui
 * reste.
 */
export function rubriquesDeLaCarte(lignes: readonly LigneCarte[]): RubriqueCarte[] {
  const sur =
    lignes.find((l) => l.rubrique === "perimetre" && l.cle === "dossiers")?.n ??
    lignes[0]?.sur ??
    0;

  return RUBRIQUES.map((r) => {
    const brutes = lignes
      .filter((l) => l.rubrique === r.cle && l.cle !== null && l.n > 0)
      .map((l) => ({
        cle: l.cle as string,
        label: labelValeur(r.cle, l.cle as string),
        n: l.n,
        part: sur > 0 ? l.n / sur : 0,
      }))
      .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, "fr"));

    const renseignes = r.exclusive
      ? brutes.reduce((somme, v) => somme + v.n, 0)
      : new Set(brutes.map((v) => v.cle)).size > 0
        ? Math.max(...brutes.map((v) => v.n), 0)
        : 0;

    const gardees = r.plafond > 0 ? brutes.slice(0, r.plafond) : brutes;

    return {
      cle: r.cle,
      titre: r.titre,
      sens: r.sens,
      exclusive: r.exclusive,
      valeurs: gardees,
      renseignes,
      sur,
      reste: brutes.length - gardees.length,
    };
  });
}

/** Ce que le bien offre, pour la confrontation. */
export interface BienCompare {
  bedrooms: number | null;
  surfaceM2: number | null;
  propertyType: string | null;
  ville: string | null;
}

export interface Ecart {
  /** Ce qui est demandé, en une phrase. */
  demande: string;
  /** Ce que le bien propose. */
  offre: string;
  /** Dossiers concernés. */
  n: number;
  /** Vrai quand le bien ne répond pas à cette demande. */
  manque: boolean;
}

/**
 * CONFRONTER LA DEMANDE AU BIEN, sans jamais extrapoler.
 *
 * Ne produit une ligne que lorsque LES DEUX CÔTÉS sont connus : si le bien
 * n'a pas de nombre de chambres saisi, ou si personne n'a dit combien il en
 * voulait, il n'y a rien à confronter et on se tait. Une confrontation faite
 * sur une donnée manquante produit une phrase fausse qui a l'air d'un fait,
 * et c'est elle qu'on retiendra.
 *
 * Les paliers de surface sont des MINIMUMS arrondis vers le bas par la base :
 * « 100 m² et plus » peut venir d'une demande de 140. La comparaison reste
 * donc prudente — on ne signale un manque que si le bien est sous le palier.
 */
export function ecartsAvecLeBien(
  bien: BienCompare | null,
  rubriques: readonly RubriqueCarte[],
): Ecart[] {
  if (!bien) return [];
  const ecarts: Ecart[] = [];

  const chambres = rubriques.find((r) => r.cle === "chambres");
  if (bien.bedrooms !== null && chambres && chambres.renseignes > 0) {
    for (const v of chambres.valeurs) {
      const exige = Number(v.cle);
      if (!Number.isFinite(exige)) continue;
      ecarts.push({
        demande: v.label,
        offre: `${bien.bedrooms} chambre${bien.bedrooms > 1 ? "s" : ""}`,
        n: v.n,
        manque: bien.bedrooms < exige,
      });
    }
  }

  const surface = rubriques.find((r) => r.cle === "surface");
  if (bien.surfaceM2 !== null && surface && surface.renseignes > 0) {
    for (const v of surface.valeurs) {
      const palier = Number(v.cle);
      if (!Number.isFinite(palier)) continue;
      ecarts.push({
        demande: v.label,
        offre: `${bien.surfaceM2} m²`,
        n: v.n,
        manque: bien.surfaceM2 < palier,
      });
    }
  }

  /* Les secteurs : on ne signale QUE le cas où la ville du bien est
     explicitement écartée. L'inverse — « 58 personnes cherchent à Cassis et le
     bien est à Cassis » — n'apprend rien, puisque la zone a été déduite du
     bien cliqué pour l'essentiel des dossiers. */
  const exclus = rubriques.find((r) => r.cle === "secteur_exclu");
  const ville = bien.ville?.trim().toLowerCase();
  if (ville && exclus) {
    const touche = exclus.valeurs.find((v) => v.cle.toLowerCase() === ville);
    if (touche) {
      ecarts.push({
        demande: `Écartent ${touche.label}`,
        offre: `Le bien est à ${capitale(ville)}`,
        n: touche.n,
        manque: true,
      });
    }
  }

  return ecarts.sort((a, b) => Number(b.manque) - Number(a.manque) || b.n - a.n);
}

/**
 * Le taux de remplissage d'une rubrique, en texte.
 *
 * Volontairement une phrase et non un pourcentage nu : « 3 dossiers sur 400 »
 * se discute, « 0,75 % » se cite.
 */
export function remplissageEnClair(r: RubriqueCarte): string {
  if (r.sur === 0) return "Aucun dossier dans ce périmètre";
  if (r.renseignes === 0) return `Personne n’a encore répondu, sur ${r.sur} dossiers`;
  if (!r.exclusive) return `Cité par ${r.renseignes} dossiers au plus, sur ${r.sur}`;
  return `${r.renseignes} dossiers renseignés sur ${r.sur}`;
}
