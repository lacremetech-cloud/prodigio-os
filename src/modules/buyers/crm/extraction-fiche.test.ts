import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  cocheParDefaut,
  effetEnClair,
  patchDepuisPropositions,
  propositionsDepuisExtrait,
  schemaExtraction,
  type Proposition,
} from "./extraction-fiche";
import {
  CHAMPS_PATCH,
  FICHE_VIDE,
  HORIZON_TRANCHES,
  origineFiable,
  type FicheRecherche,
  type ProvenanceChamp,
} from "./fiche-recherche";
import { FREINS_VALEURS } from "./vocabulaire";

const MIGRATIONS = join(process.cwd(), "supabase", "migrations");

function toutLeSql(): string {
  return readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(join(MIGRATIONS, f), "utf8"))
    .join("\n");
}

function fiche(patch: Partial<FicheRecherche> = {}): FicheRecherche {
  return { ...FICHE_VIDE, ...patch };
}

function provenance(champ: string, origine: string): Map<string, ProvenanceChamp> {
  return new Map([
    [
      champ,
      {
        champ,
        origine,
        apercu: null,
        renseigneLe: "2026-12-01T10:00:00Z",
        renseignePar: null,
        valideLe: origine === "ia" ? null : "2026-12-01T10:00:00Z",
      },
    ],
  ]);
}

/** Le texte de la DERNIÈRE déclaration d'une contrainte, celle qui s'applique. */
function derniereContrainte(nom: string): string {
  const sql = toutLeSql();
  const i = sql.lastIndexOf(`add constraint ${nom}`);
  if (i < 0) return "";
  return sql.slice(i, sql.indexOf(";", i));
}

const RIEN = new Map<string, ProvenanceChamp>();
const JOUR = "2026-12-17";

function lire(extrait: unknown, f = fiche(), prov = RIEN, criteres: string[] = []): Proposition[] {
  return propositionsDepuisExtrait(extrait, f, prov, {
    criteresConnus: criteres,
    aujourdhui: JOUR,
  });
}

/* ========================================================================== */

describe("sans citation, pas de proposition", () => {
  /**
   * C'est le garde-fou le moins cher et le plus efficace contre une valeur
   * inventée : le modèle doit recopier le passage qui la justifie. S'il ne
   * peut pas citer, c'est qu'il extrapole — et une fiche de recherche sert à
   * envoyer un commercial à un rendez-vous.
   */
  it("jette un bloc sans citation", () => {
    expect(lire({ budget: { max_euros: 800_000 } })).toEqual([]);
  });

  it("jette un bloc dont la citation est vide ou blanche", () => {
    expect(lire({ budget: { max_euros: 800_000, citation: "   " } })).toEqual([]);
  });

  it("garde le bloc dès qu'il cite", () => {
    const p = lire({ budget: { max_euros: 800_000, citation: "800 000 maximum" } });
    expect(p).toHaveLength(1);
    expect(p[0]!.citation).toBe("800 000 maximum");
  });

  it("borne la citation plutôt que de la refuser", () => {
    /* Un modèle qui recopie trois paragraphes ne ment pas, il est bavard : on
       coupe, on ne jette pas. */
    const p = lire({ frein: { valeur: "budget", citation: "x".repeat(900) } });
    expect(p[0]!.citation.length).toBeLessThanOrEqual(300);
  });
});

describe("rien hors des vocabulaires du produit", () => {
  it("refuse un horizon inventé et garde celui qui existe", () => {
    expect(lire({ horizon: { tranche: "cet_ete", citation: "cet été" } })).toEqual([]);
    const p = lire({ horizon: { tranche: "6_12_mois", citation: "dans six mois à un an" } });
    expect(p[0]!.patch).toEqual({ horizonTranche: "6_12_mois" });
  });

  it("refuse un financement approximatif", () => {
    expect(lire({ financement: { etat: "il_a_de_quoi", citation: "il a de quoi" } })).toEqual([]);
  });

  it("refuse un frein hors liste", () => {
    expect(lire({ frein: { valeur: "trop_cher", citation: "trop cher" } })).toEqual([]);
  });

  it("refuse un critère absent de la liste commune", () => {
    const p = lire(
      { criteres: { indispensables: ["heliport"], citation: "il lui faut un héliport" } },
      fiche(),
      RIEN,
      ["vue-mer", "piscine"],
    );
    expect(p).toEqual([]);
  });

  it("garde les critères connus, et un seul camp par critère", () => {
    /* La base refuse qu'un critère soit indispensable ET éliminatoire. Plutôt
       que de laisser la base dire non après coup, on tranche ici : la première
       lecture l'emporte. */
    const p = lire(
      {
        criteres: {
          indispensables: ["vue-mer"],
          eliminatoires: ["vue-mer", "rez-de-chaussee"],
          citation: "vue mer impérative, pas de rez-de-chaussée",
        },
      },
      fiche(),
      RIEN,
      ["vue-mer", "rez-de-chaussee"],
    );
    expect(p.map((x) => x.patch)).toEqual([
      { tagsIndispensables: ["vue-mer"] },
      { tagsEliminatoires: ["rez-de-chaussee"] },
    ]);
  });

  it("construit le schéma depuis les vocabulaires, sans en garder de copie", () => {
    const schema = JSON.stringify(schemaExtraction(["vue-mer"]));
    for (const t of HORIZON_TRANCHES) expect(schema).toContain(t);
    for (const f of FREINS_VALEURS) expect(schema).toContain(f);
    expect(schema).toContain("vue-mer");
  });

  it("impose une citation à chaque bloc du schéma", () => {
    const schema = schemaExtraction([]) as {
      properties: Record<string, { required?: string[] }>;
    };
    for (const [nom, bloc] of Object.entries(schema.properties)) {
      expect(bloc.required, `le bloc « ${nom} » n'exige pas de citation`).toContain("citation");
    }
  });
});

describe("les nombres, bornés et convertis", () => {
  it("passe les euros en centimes et déclare la source du budget", () => {
    const p = lire({ budget: { min_euros: 700_000, max_euros: 900_000, citation: "entre 700 et 900" } });
    expect(p[0]!.patch).toEqual({
      budgetSource: "declare",
      budgetMinCents: 70_000_000,
      budgetMaxCents: 90_000_000,
    });
  });

  it("refuse une fourchette à l'envers plutôt que de la laisser à la base", () => {
    expect(
      lire({ budget: { min_euros: 900_000, max_euros: 700_000, citation: "entre 900 et 700" } }),
    ).toEqual([]);
  });

  it("refuse un montant absurde, zéro et négatif", () => {
    for (const max of [0, -5, 10_000_000_000]) {
      expect(lire({ budget: { max_euros: max, citation: "un montant" } })).toEqual([]);
    }
  });

  it("borne les minimums au vraisemblable", () => {
    expect(lire({ minimums: { chambres: 400, citation: "400 chambres" } })).toEqual([]);
    const p = lire({ minimums: { chambres: 4, surface_m2: 120, citation: "4 chambres, 120 m²" } });
    expect(p[0]!.patch).toEqual({ chambresMin: 4, surfaceMinM2: 120 });
  });

  it("refuse une date cible déjà passée", () => {
    /* Une note ancienne relue donnerait une date passée : la retenir ferait
       remonter le dossier dans « À réveiller » le soir même. */
    expect(lire({ horizon: { date_cible: "2020-07-01", citation: "pour l’été" } })).toEqual([]);
    const p = lire({ horizon: { date_cible: "2027-07-01", citation: "installés pour l’été 2027" } });
    expect(p[0]!.patch).toEqual({ horizonDate: "2027-07-01" });
  });

  it("refuse une date incomplète ou impossible", () => {
    for (const d of ["2027-07", "été 2027", "2027-13-45"]) {
      expect(lire({ horizon: { date_cible: d, citation: "une date" } })).toEqual([]);
    }
  });
});

describe("ce qu'un humain a dit ne s'écrase pas en silence", () => {
  it("coche une nouveauté : c'est le travail qu'on épargne", () => {
    const p = lire({ frein: { valeur: "budget", citation: "trop cher pour lui" } });
    expect(p[0]!.verdict).toBe("nouveau");
    expect(cocheParDefaut(p[0]!)).toBe(true);
  });

  it("décoche ce qui contredit une valeur dite au téléphone", () => {
    const p = lire(
      { budget: { max_euros: 800_000, citation: "800 000 max" } },
      fiche({ budgetMinCents: 50_000_000, budgetMaxCents: 60_000_000 }),
      provenance("budget", "appel"),
    );
    expect(p[0]!.verdict).toBe("contredit");
    expect(cocheParDefaut(p[0]!)).toBe(false);
    expect(effetEnClair(p[0]!)).toContain("Remplacerait");
  });

  it("décoche aussi ce qui contredit une valeur déjà saisie avec l'aide de l'IA", () => {
    /* `appel_assiste` vaut `appel` : un humain avait relu et coché. */
    const p = lire(
      { frein: { valeur: "calendrier", citation: "il repousse" } },
      fiche({ frein: "budget" }),
      provenance("frein", "appel_assiste"),
    );
    expect(cocheParDefaut(p[0]!)).toBe(false);
  });

  it("coche ce qui contredit une zone seulement déduite du bien cliqué", () => {
    /* 1 715 fiches portaient un lieu qui n'était que la trace du bien cliqué.
       Remplacer ça par ce que la personne a VRAIMENT dit est le but. */
    const p = lire(
      { zones: { recherchees: ["cassis"], citation: "il cherche à Cassis" } },
      fiche({ locations: ["font-romeu"] }),
      provenance("zones", "bien_clique"),
    );
    expect(p[0]!.verdict).toBe("contredit");
    expect(cocheParDefaut(p[0]!)).toBe(true);
  });

  it("ne propose rien à écrire quand la fiche dit déjà la même chose", () => {
    const p = lire(
      { frein: { valeur: "budget", citation: "trop cher" } },
      fiche({ frein: "budget" }),
      provenance("frein", "appel"),
    );
    expect(p[0]!.verdict).toBe("confirme");
    expect(cocheParDefaut(p[0]!)).toBe(false);
    expect(effetEnClair(p[0]!)).toContain("rien à écrire");
  });
});

describe("seul ce qui est coché part en base", () => {
  const propositions = () =>
    lire({
      budget: { max_euros: 800_000, citation: "800 000 max" },
      frein: { valeur: "budget", citation: "trop cher" },
      minimums: { chambres: 4, citation: "quatre chambres" },
    });

  it("n'écrit que les propositions retenues", () => {
    const p = propositions();
    const { patch, champs } = patchDepuisPropositions(p, ["frein"]);
    expect(patch).toEqual({ frein: "budget" });
    expect(champs).toEqual(["frein"]);
  });

  it("n'écrit rien quand rien n'est coché", () => {
    expect(patchDepuisPropositions(propositions(), []).patch).toEqual({});
  });

  it("n'écrit jamais une confirmation, même cochée", () => {
    const p = lire(
      { frein: { valeur: "budget", citation: "trop cher" } },
      fiche({ frein: "budget" }),
      provenance("frein", "appel"),
    );
    expect(patchDepuisPropositions(p, ["frein"]).patch).toEqual({});
  });

  it("fusionne deux propositions du même groupe sans se marcher dessus", () => {
    const p = lire({
      zones: { recherchees: ["cassis"], exclues: ["la ciotat"], citation: "Cassis, pas La Ciotat" },
    });
    const { patch, champs } = patchDepuisPropositions(p, ["zones.recherchees", "zones.exclues"]);
    expect(patch).toEqual({ locations: ["cassis"], zonesExclues: ["la ciotat"] });
    expect(champs).toEqual(["zones"]);
  });

  it("parle la langue de l'action d'enregistrement, pas celle des colonnes", () => {
    /* Un patch écrit en noms de colonnes serait rejeté par la validation Zod
       de `enregistrerFicheRechercheAction` — silencieusement, puisque les clés
       inconnues sont ignorées. Le commercial verrait « Enregistré » et la
       fiche n'aurait pas bougé. */
    const tous = lire(
      {
        zones: { recherchees: ["cassis"], exclues: ["gemenos"], citation: "c" },
        budget: { min_euros: 1, max_euros: 2, citation: "c" },
        horizon: { tranche: "6_12_mois", date_cible: "2027-07-01", citation: "c" },
        usage: { nature: "residence_secondaire", neuf_ou_ancien: "ancien", citation: "c" },
        financement: { etat: "fonds_propres", vente_prealable: true, citation: "c" },
        minimums: { chambres: 4, surface_m2: 120, citation: "c" },
        criteres: { indispensables: ["vue-mer"], eliminatoires: ["rdc"], citation: "c" },
        frein: { valeur: "budget", citation: "c" },
        contexte: { motivation: "retraite", decideurs: "son épouse", canal: "whatsapp", creneaux: "le soir", citation: "c" },
      },
      fiche(),
      RIEN,
      ["vue-mer", "rdc"],
    );
    const { patch } = patchDepuisPropositions(
      tous,
      tous.map((p) => p.cle),
    );
    const permises = Object.keys(CHAMPS_PATCH);
    for (const cle of Object.keys(patch)) {
      expect(permises, `« ${cle} » n'est pas une clé de patch connue`).toContain(cle);
    }
    /* Et le tour est complet : chaque bloc du schéma a bien produit sa valeur. */
    expect(Object.keys(patch).length).toBeGreaterThanOrEqual(14);
  });
});

describe("ce qui est à moitié dit n'est pas une information", () => {
  it("ne retient pas « pas de vente préalable »", () => {
    /* Une note ne dit presque jamais qu'il n'y a PAS de bien à vendre : un
       `false` vient du modèle, pas de la personne. */
    expect(lire({ financement: { vente_prealable: false, citation: "il achète" } })).toEqual([]);
    const p = lire({ financement: { vente_prealable: true, citation: "doit vendre sa maison" } });
    expect(p[0]!.patch).toEqual({ ventePrealable: true });
  });

  it("ignore un bloc vide, nul ou mal typé sans rien casser", () => {
    for (const extrait of [null, undefined, 42, "texte", [], { budget: [] }, { budget: "non" }]) {
      expect(lire(extrait)).toEqual([]);
    }
  });

  it("dédoublonne les lieux et les passe en minuscules, comme la base", () => {
    const p = lire({ zones: { recherchees: ["Cassis", "cassis", " CASSIS "], citation: "c" } });
    expect(p[0]!.patch).toEqual({ locations: ["cassis"] });
  });
});

describe("la provenance dit la vérité sur le geste", () => {
  it("« appel assisté » compte comme une valeur sur laquelle on s'appuie", () => {
    expect(origineFiable("appel_assiste")).toBe(true);
    expect(origineFiable("ia")).toBe(false);
    expect(origineFiable("bien_clique")).toBe(false);
  });

  it("la liste des origines vit en base, lue par la contrainte", () => {
    const sql = toutLeSql();
    expect(sql).toContain("create or replace function public.crm_criteres_origines()");
    /* C'est la DERNIÈRE définition de la contrainte qui fait foi : les
       migrations plus anciennes gardent leur texte, et c'est normal — on ne
       réécrit pas l'histoire, on la continue. */
    expect(derniereContrainte("buyer_criteria_sources_origine_check")).toContain(
      "check (origine = any (public.crm_criteres_origines()))",
    );
    /* La copie en dur des quatre origines ne doit pas revenir : c'est
       exactement l'oubli qui a failli faire échouer l'enregistrement du frein
       la veille. */
    expect(derniereContrainte("buyer_criteria_sources_origine_check")).not.toContain("'formulaire'");
  });

  it("une déduction ne peut pas se dire validée, et la règle est écrite une fois", () => {
    const sql = toutLeSql();
    expect(sql).toContain("create or replace function public.crm_origine_se_valide(p_origine text)");
    expect(derniereContrainte("buyer_criteria_sources_deduit_non_valide")).toContain(
      "public.crm_origine_se_valide(origine)",
    );
    /* Et la fonction d'enregistrement lit la MÊME règle, au lieu de tester
       « = 'ia' » comme avant — ce qui faisait diverger `bien_clique`. */
    expect(sql).toContain("case when public.crm_origine_se_valide(p_origine) then now() else null end");
  });

  it("le navigateur ne peut pas déclarer une origine déduite", () => {
    const actions = readFileSync(
      join(process.cwd(), "src", "modules", "buyers", "crm", "actions.ts"),
      "utf8",
    );
    expect(actions).toContain('z.enum(["appel", "formulaire", "appel_assiste"])');
  });
});

describe("l'action qui propose n'écrit rien", () => {
  const actions = () =>
    readFileSync(join(process.cwd(), "src", "modules", "buyers", "crm", "actions.ts"), "utf8");

  it("ne touche à aucune fonction d'écriture", () => {
    const src = actions();
    const debut = src.indexOf("export async function proposerFicheDepuisNoteAction");
    const fin = src.indexOf("export async function", debut + 10);
    const corps = src.slice(debut, fin);
    expect(corps).not.toContain("crm_buyer_criteres_enregistrer");
    expect(corps).not.toContain(".insert(");
    expect(corps).not.toContain(".update(");
  });

  it("vérifie l'accès au dossier avant d'envoyer la note au modèle", () => {
    const src = actions();
    const debut = src.indexOf("export async function proposerFicheDepuisNoteAction");
    const corps = src.slice(debut, src.indexOf("export async function", debut + 10));
    expect(corps.indexOf('from("buyer_profiles")')).toBeLessThan(
      corps.indexOf("lireLaNotePourLaFiche"),
    );
  });

  it("prend la liste des critères permis en base, pas dans le navigateur", () => {
    const src = actions();
    const debut = src.indexOf("export async function proposerFicheDepuisNoteAction");
    const corps = src.slice(debut, src.indexOf("export async function", debut + 10));
    expect(corps).toContain('from("search_tags")');
  });
});
