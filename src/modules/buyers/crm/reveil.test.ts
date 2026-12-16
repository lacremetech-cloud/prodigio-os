import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  aReveiller,
  compteursReveil,
  finDuMois,
  fourchetteBudget,
  horizonAPreciser,
  pourquoiMaintenant,
  TITRE_RELANCE,
  trierParEcheance,
  urgenceReveil,
  type LigneReveil,
} from "./reveil";

function ligne(p: Partial<LigneReveil> & { buyerProfileId: string; nom: string }): LigneReveil {
  return {
    reveilLe: null,
    horizonTranche: null,
    horizonDate: null,
    locations: [],
    zoneFiable: false,
    budgetMinCents: null,
    budgetMaxCents: null,
    responsables: [],
    dernierEchange: null,
    tachePosee: false,
    ...p,
  };
}

describe("où en est une échéance", () => {
  it("le jour même n’est pas un retard : c’est le travail du jour", () => {
    expect(urgenceReveil("2026-12-16", "2026-12-16")).toBe("ce_mois");
  });

  it("la veille est un retard", () => {
    expect(urgenceReveil("2026-12-15", "2026-12-16")).toBe("en_retard");
  });

  it("la fin du mois courant reste « ce mois-ci », le 1er du suivant non", () => {
    expect(urgenceReveil("2026-12-31", "2026-12-16")).toBe("ce_mois");
    expect(urgenceReveil("2027-01-01", "2026-12-16")).toBe("plus_tard");
  });

  it("sans échéance, aucune urgence", () => {
    expect(urgenceReveil(null, "2026-12-16")).toBeNull();
  });

  it("connaît la longueur des mois, février bissextile compris", () => {
    expect(finDuMois("2026-02-10")).toBe("2026-02-28");
    expect(finDuMois("2028-02-10")).toBe("2028-02-29");
    expect(finDuMois("2026-12-01")).toBe("2026-12-31");
    expect(finDuMois("2026-04-30")).toBe("2026-04-30");
  });
});

describe("la liste à rappeler maintenant", () => {
  const lignes = [
    ligne({ buyerProfileId: "a", nom: "Aubert", reveilLe: "2026-10-01" }),
    ligne({ buyerProfileId: "b", nom: "Bernard", reveilLe: "2026-12-28" }),
    ligne({ buyerProfileId: "c", nom: "Caron", reveilLe: "2027-03-01" }),
    ligne({ buyerProfileId: "d", nom: "Dupont", reveilLe: null }),
  ];

  it("retient les retards et le mois courant, pas la suite", () => {
    expect(aReveiller(lignes, "2026-12-16").map((l) => l.buyerProfileId)).toEqual(["a", "b"]);
  });

  it("met le plus ancien en premier, celui qui attend depuis le plus longtemps", () => {
    const melange = [lignes[1]!, lignes[0]!];
    expect(trierParEcheance(melange).map((l) => l.buyerProfileId)).toEqual(["a", "b"]);
  });

  it("départage deux mêmes échéances par le nom", () => {
    const memeJour = [
      ligne({ buyerProfileId: "z", nom: "Zola", reveilLe: "2026-12-20" }),
      ligne({ buyerProfileId: "m", nom: "Moreau", reveilLe: "2026-12-20" }),
    ];
    expect(trierParEcheance(memeJour).map((l) => l.nom)).toEqual(["Moreau", "Zola"]);
  });

  it("compte séparément les retards, le mois, la suite et les horizons inconnus", () => {
    expect(compteursReveil(lignes, "2026-12-16")).toEqual({
      enRetard: 1,
      ceMois: 1,
      plusTard: 1,
      sansHorizon: 1,
      sansTache: 2,
    });
  });

  it("ne compte pas comme « à poser » une relance déjà posée", () => {
    const avecTache = [
      ligne({ buyerProfileId: "a", nom: "Aubert", reveilLe: "2026-10-01", tachePosee: true }),
      ligne({ buyerProfileId: "b", nom: "Bernard", reveilLe: "2026-12-28" }),
    ];
    expect(compteursReveil(avecTache, "2026-12-16").sansTache).toBe(1);
  });
});

describe("les horizons à préciser", () => {
  it("ne retient que les personnes à qui on a déjà parlé", () => {
    const lignes = [
      ligne({ buyerProfileId: "jamais", nom: "Jamais appelé" }),
      ligne({ buyerProfileId: "parle", nom: "Déjà parlé", dernierEchange: "2026-11-02" }),
      ligne({
        buyerProfileId: "connu",
        nom: "Horizon connu",
        dernierEchange: "2026-11-03",
        horizonTranche: "3_6_mois",
        reveilLe: "2027-02-03",
      }),
    ];
    expect(horizonAPreciser(lignes).map((l) => l.buyerProfileId)).toEqual(["parle"]);
  });

  it("remonte d’abord ceux dont l’échange est le plus ancien", () => {
    const lignes = [
      ligne({ buyerProfileId: "recent", nom: "Récent", dernierEchange: "2026-12-01" }),
      ligne({ buyerProfileId: "vieux", nom: "Vieux", dernierEchange: "2026-06-01" }),
    ];
    expect(horizonAPreciser(lignes).map((l) => l.buyerProfileId)).toEqual(["vieux", "recent"]);
  });
});

describe("pourquoi ce dossier remonte aujourd’hui", () => {
  it("rappelle ce que la personne avait dit, dans ses termes de tranche", () => {
    const l = ligne({
      buyerProfileId: "a",
      nom: "Aubert",
      reveilLe: "2026-10-01",
      horizonTranche: "6_12_mois",
    });
    expect(pourquoiMaintenant(l, "2026-12-16")).toBe(
      "Avait dit « 6 à 12 mois », la fenêtre est ouverte",
    );
  });

  it("cite la date cible quand il y en a une", () => {
    const l = ligne({
      buyerProfileId: "b",
      nom: "Bernard",
      reveilLe: "2026-12-20",
      horizonDate: "2027-03-20",
      horizonTranche: "3_6_mois",
    });
    expect(pourquoiMaintenant(l, "2026-12-16")).toBe("Vise 2027-03-20");
  });

  it("dit « horizon inconnu » plutôt que d’inventer une raison", () => {
    expect(pourquoiMaintenant(ligne({ buyerProfileId: "c", nom: "Caron" }), "2026-12-16")).toBe(
      "Horizon inconnu",
    );
  });
});

describe("la tâche de relance se reconnaît à son titre", () => {
  it("écrit le même titre que la base, caractère pour caractère", () => {
    /* La base est la source : elle écrit le titre, et c'est lui qui la rend
       idempotente. Si les deux divergent, l'écran reproposerait un bouton
       devant une tâche déjà posée — sans jamais le dire. */
    const dossier = join(process.cwd(), "supabase", "migrations");
    const sql = readdirSync(dossier)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .map((f) => readFileSync(join(dossier, f), "utf8"))
      .join("\n");
    const m = /v_titre constant text := '([^']*(?:''[^']*)*)'/.exec(sql);
    expect(m, "le titre figé doit exister dans une migration").not.toBeNull();
    expect(m![1]!.replace(/''/g, "'")).toBe(TITRE_RELANCE);
  });
});

describe("la fourchette de budget", () => {
  it("écrit les deux bornes quand on les connaît", () => {
    expect(fourchetteBudget(90_000_000, 120_000_000)).toContain("–");
  });

  it("ne laisse jamais un tiret orphelin sur une borne seule", () => {
    const min = fourchetteBudget(90_000_000, null);
    const max = fourchetteBudget(null, 120_000_000);
    expect(min.startsWith("À partir de")).toBe(true);
    expect(min).not.toContain("–");
    expect(max.startsWith("Jusqu")).toBe(true);
    expect(max).not.toContain("–");
  });

  it("dit que le budget est inconnu plutôt que de ne rien afficher", () => {
    expect(fourchetteBudget(null, null)).toBe("Budget inconnu");
  });
});
