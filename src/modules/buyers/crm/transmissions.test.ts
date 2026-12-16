import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  TRANSMISSION_STADES,
  compteursParPartenaire,
  rangTransmission,
  relanceEnRetard,
  stadesPosables,
  transmissionClose,
  type LigneTransmission,
} from "./transmissions";

const DOSSIER = join(process.cwd(), "supabase", "migrations");

/** Le corps de la dernière définition d'une fonction SQL, migrations lues dans l'ordre. */
function corpsSql(nom: string): string {
  let trouve = "";
  for (const fichier of readdirSync(DOSSIER).filter((f) => f.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(DOSSIER, fichier), "utf8");
    const debut = new RegExp(
      `create\\s+or\\s+replace\\s+function\\s+(?:public\\.)?${nom}\\s*\\(`,
      "gi",
    );
    for (let m = debut.exec(sql); m; m = debut.exec(sql)) {
      const as = /\bas\s+(\$\w*\$)/i.exec(sql.slice(m.index));
      if (!as) continue;
      const balise = as[1]!;
      const ouverture = m.index + as.index + as[0].length;
      const fermeture = sql.indexOf(balise, ouverture);
      if (fermeture < 0) continue;
      trouve = sql.slice(ouverture, fermeture);
    }
  }
  return trouve;
}

/**
 * LA MÊME ÉCHELLE DES DEUX CÔTÉS.
 *
 * La liste des étapes du pipeline avait été recopiée dans quatre fonctions ; en
 * ajouter une n'en avait mis à jour qu'une seule, et le panneau refusait ce que
 * le glisser-déposer acceptait. Deux copies d'une même vérité, c'est une
 * occasion de l'oublier : ce test relit la migration et refuse la divergence.
 */
describe("l'échelle des retours partenaire, écrite une fois", () => {
  it("la base et l'écran disent la même chose, dans le même ordre", () => {
    const corps = corpsSql("crm_transmission_stades");
    expect(corps, "fonction crm_transmission_stades introuvable").not.toBe("");
    const enBase = [...corps.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(enBase).toEqual([...TRANSMISSION_STADES]);
  });

  it("le barème de la base est celui de l'écran", () => {
    const corps = corpsSql("crm_transmission_rang");
    expect(corps, "fonction crm_transmission_rang introuvable").not.toBe("");
    for (const stade of TRANSMISSION_STADES) {
      const m = new RegExp(`when\\s+'${stade}'\\s+then\\s+(-?\\d+)`, "i").exec(corps);
      expect(m, `le rang de « ${stade} » manque en base`).not.toBeNull();
      expect(Number((m as RegExpExecArray)[1]), stade).toBe(rangTransmission(stade));
    }
  });
});

describe("le rang d'un retour", () => {
  it("monte avec l'avancement", () => {
    expect(rangTransmission("transmis")).toBeLessThan(rangTransmission("rappele"));
    expect(rangTransmission("rappele")).toBeLessThan(rangTransmission("rdv"));
    expect(rangTransmission("rdv")).toBeLessThan(rangTransmission("visite"));
    expect(rangTransmission("visite")).toBeLessThan(rangTransmission("vente"));
  });

  /* « Sans suite » n'est pas un progrès : c'est une sortie. S'il valait 5, une
     transmission close serait « plus avancée » qu'une vente, et on ne pourrait
     plus jamais noter la vente d'un dossier fermé par erreur. */
  it("met « sans suite » hors de l'échelle, et non au bout", () => {
    expect(rangTransmission("sans_suite")).toBe(-1);
    expect(rangTransmission("sans_suite")).toBeLessThan(rangTransmission("transmis"));
  });

  it("ne se laisse pas surprendre par une valeur inconnue", () => {
    expect(rangTransmission("perdu_chez_le_notaire")).toBe(-1);
  });
});

describe("ce qu'on peut encore poser", () => {
  it("ne recule jamais", () => {
    expect(stadesPosables("rdv")).toEqual(["visite", "vente", "sans_suite"]);
    expect(stadesPosables("visite")).toEqual(["vente", "sans_suite"]);
  });

  it("laisse toujours fermer", () => {
    for (const stade of TRANSMISSION_STADES) {
      expect(stadesPosables(stade), stade).toContain("sans_suite");
    }
  });

  it("ne propose rien de plus après une vente, sauf la fermeture", () => {
    expect(stadesPosables("vente")).toEqual(["sans_suite"]);
  });

  it("reconnaît une transmission close", () => {
    expect(transmissionClose("vente")).toBe(true);
    expect(transmissionClose("sans_suite")).toBe(true);
    expect(transmissionClose("rdv")).toBe(false);
  });
});

function ligne(p: Partial<LigneTransmission> = {}): LigneTransmission {
  return {
    organizationId: "org-jca",
    retour: "transmis",
    annuleLe: null,
    relanceLe: null,
    ...p,
  };
}

describe("les compteurs qu'on montre au partenaire", () => {
  /**
   * LE POINT DE TOUT LE MODULE. Une personne arrivée en visite A ÉTÉ rappelée et
   * A EU un rendez-vous. Compter le dernier événement seulement la ferait
   * disparaître de ces deux lignes, et l'entonnoir qu'on présente au partenaire
   * serait faux — toujours à son désavantage.
   */
  it("compte cumulativement : franchir une étape, c'est avoir franchi les précédentes", () => {
    const c = compteursParPartenaire([ligne({ retour: "visite" })], "2026-12-16").get("org-jca")!;
    expect(c.transmis).toBe(1);
    expect(c.rappeles).toBe(1);
    expect(c.rdv).toBe(1);
    expect(c.visites).toBe(1);
    expect(c.ventes).toBe(0);
  });

  it("une vente compte dans toutes les lignes", () => {
    const c = compteursParPartenaire([ligne({ retour: "vente" })], "2026-12-16").get("org-jca")!;
    expect([c.transmis, c.rappeles, c.rdv, c.visites, c.ventes]).toEqual([1, 1, 1, 1, 1]);
  });

  /* « Sans suite » compte comme transmis — le partenaire a bien reçu la
     personne — mais dans aucune étape de travail. C'est la seule façon de voir
     qu'un partenaire ferme beaucoup de dossiers sans les avoir travaillés. */
  it("isole « sans suite » au lieu de le ranger dans l'entonnoir", () => {
    const c = compteursParPartenaire(
      [ligne({ retour: "sans_suite" })],
      "2026-12-16",
    ).get("org-jca")!;
    expect(c.transmis).toBe(1);
    expect(c.rappeles).toBe(0);
    expect(c.sansSuite).toBe(1);
  });

  /* On marque, on ne supprime pas : la ligne reste en base. Mais une
     transmission posée par erreur ne compte pas au débit du partenaire. */
  it("écarte les transmissions annulées", () => {
    const c = compteursParPartenaire(
      [ligne({ retour: "visite", annuleLe: "2026-12-15T10:00:00Z" }), ligne()],
      "2026-12-16",
    ).get("org-jca")!;
    expect(c.transmis).toBe(1);
    expect(c.visites).toBe(0);
  });

  it("sépare les partenaires", () => {
    const comptes = compteursParPartenaire(
      [
        ligne({ organizationId: "org-jca", retour: "vente" }),
        ligne({ organizationId: "org-cimalpes", retour: "transmis" }),
      ],
      "2026-12-16",
    );
    expect(comptes.get("org-jca")!.ventes).toBe(1);
    expect(comptes.get("org-cimalpes")!.ventes).toBe(0);
    expect(comptes.get("org-cimalpes")!.transmis).toBe(1);
  });

  it("compte les relances à réclamer", () => {
    const c = compteursParPartenaire(
      [
        ligne({ relanceLe: "2026-12-10" }),
        ligne({ relanceLe: "2026-12-31" }),
        ligne({ relanceLe: "2026-12-01", retour: "vente" }),
      ],
      "2026-12-16",
    ).get("org-jca")!;
    expect(c.relancesEnRetard).toBe(1);
  });
});

describe("la relance", () => {
  it("est due le jour dit, pas le lendemain", () => {
    expect(relanceEnRetard({ retour: "transmis", annuleLe: null, relanceLe: "2026-12-16" }, "2026-12-16")).toBe(true);
    expect(relanceEnRetard({ retour: "transmis", annuleLe: null, relanceLe: "2026-12-17" }, "2026-12-16")).toBe(false);
  });

  it("ne réclame rien sur un dossier clos ou annulé", () => {
    expect(relanceEnRetard({ retour: "vente", annuleLe: null, relanceLe: "2026-01-01" }, "2026-12-16")).toBe(false);
    expect(relanceEnRetard({ retour: "sans_suite", annuleLe: null, relanceLe: "2026-01-01" }, "2026-12-16")).toBe(false);
    expect(
      relanceEnRetard(
        { retour: "transmis", annuleLe: "2026-12-01T00:00:00Z", relanceLe: "2026-01-01" },
        "2026-12-16",
      ),
    ).toBe(false);
  });

  it("sans date de relance, rien n'est en retard", () => {
    expect(relanceEnRetard({ retour: "transmis", annuleLe: null, relanceLe: null }, "2026-12-16")).toBe(false);
  });
});
