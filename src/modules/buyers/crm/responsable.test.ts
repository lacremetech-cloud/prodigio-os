import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  RESPONSABLE_AUCUN,
  RESPONSABLE_TOUS,
  libelleResponsable,
  lireResponsable,
  responsableCorrespond,
} from "./responsable";

describe("la lecture de ?responsable=", () => {
  it("sans paramètre, aucun filtre", () => {
    expect(lireResponsable(undefined)).toBe(RESPONSABLE_TOUS);
    expect(lireResponsable("")).toBe(RESPONSABLE_TOUS);
    expect(lireResponsable("   ")).toBe(RESPONSABLE_TOUS);
  });

  /* Next donne un tableau quand le paramètre est répété dans l'adresse. */
  it("garde la première valeur d'un paramètre répété", () => {
    expect(lireResponsable(["u-1", "u-2"])).toBe("u-1");
    expect(lireResponsable([])).toBe(RESPONSABLE_TOUS);
  });

  it("accepte « aucun » et un identifiant de membre", () => {
    expect(lireResponsable("aucun")).toBe(RESPONSABLE_AUCUN);
    expect(lireResponsable(" u-7 ")).toBe("u-7");
  });

  /* Une adresse se fabrique à la main : la valeur ne sert qu'à comparer, mais
     elle s'affiche dans « Filtré par … ». On la borne. */
  it("borne une valeur démesurée", () => {
    expect(lireResponsable("x".repeat(500))).toHaveLength(64);
  });
});

function ligne(unassigned: boolean, assigneeIds: string[]) {
  return { unassigned, assigneeIds };
}

describe("le périmètre d'un responsable", () => {
  it("sans filtre, tout passe", () => {
    expect(responsableCorrespond(ligne(true, []), RESPONSABLE_TOUS)).toBe(true);
    expect(responsableCorrespond(ligne(false, ["u-1"]), "")).toBe(true);
  });

  /* « Non affectés » : 378 des 392 demandes des Airelles. C'est le filtre
     retiré des pastilles le 10/11 parce qu'il « ne séparait rien » ; on le
     remet, mais comme axe propre, à côté de « À moi », et non comme signal. */
  it("« non affectés » ne garde que ce que personne n'a pris", () => {
    expect(responsableCorrespond(ligne(true, []), RESPONSABLE_AUCUN)).toBe(true);
    expect(responsableCorrespond(ligne(false, ["u-1"]), RESPONSABLE_AUCUN)).toBe(false);
  });

  it("un identifiant ne garde que ses dossiers", () => {
    expect(responsableCorrespond(ligne(false, ["u-1", "u-2"]), "u-1")).toBe(true);
    expect(responsableCorrespond(ligne(false, ["u-2"]), "u-1")).toBe(false);
    expect(responsableCorrespond(ligne(true, []), "u-1")).toBe(false);
  });

  /* Un dossier peut porter plusieurs affectations (setter et commercial) :
     il doit apparaître chez chacun, sans que l'un masque l'autre. */
  it("un dossier partagé apparaît chez les deux", () => {
    const partage = ligne(false, ["u-setter", "u-commercial"]);
    expect(responsableCorrespond(partage, "u-setter")).toBe(true);
    expect(responsableCorrespond(partage, "u-commercial")).toBe(true);
  });

  it("un identifiant inconnu ne garde rien, sans jeter", () => {
    expect(responsableCorrespond(ligne(false, ["u-1"]), "u-inconnu")).toBe(false);
  });
});

describe("le libellé du filtre", () => {
  const membres = [
    { userId: "u-jc", name: "JC" },
    { userId: "u-antoine", name: "Antoine" },
  ];

  it("nomme le membre", () => {
    expect(libelleResponsable("u-antoine", membres)).toBe("Antoine");
  });

  /* On sait qui on est : relire son propre nom n'apprend rien. */
  it("dit « À moi » pour soi-même", () => {
    expect(libelleResponsable("u-jc", membres, "u-jc")).toBe("À moi");
    expect(libelleResponsable("u-antoine", membres, "u-jc")).toBe("Antoine");
  });

  it("dit « Non affectés » et « Tous » sans chercher de membre", () => {
    expect(libelleResponsable(RESPONSABLE_AUCUN, [])).toBe("Non affectés");
    expect(libelleResponsable(RESPONSABLE_TOUS, [])).toBe("Tous");
  });

  /* Un membre parti n'a plus de nom à afficher : on montre la valeur brute
     plutôt que « undefined », pour que le filtre actif reste visible. */
  it("ne masque pas un identifiant devenu inconnu", () => {
    expect(libelleResponsable("u-parti", membres)).toBe("u-parti");
  });
});

/**
 * LES DEUX VUES APPLIQUENT LE MÊME PRÉDICAT.
 *
 * Le défaut réel : le pipeline ne lisait pas `?responsable=`. La liste
 * l'écrivait pourtant dans l'adresse, et les deux vues partagent leurs liens —
 * passer de la liste au tableau perdait le filtre sans rien dire. Avant lui, le
 * même oubli avait donné « 10 dans le pipeline » en face de « 8 dans la
 * liste ». Un test sur la fonction pure ne l'aurait pas vu : il faut vérifier
 * que les écrans s'en servent.
 */
describe("les écrans se servent du prédicat partagé", () => {
  const lire = (chemin: string) =>
    readFileSync(join(process.cwd(), chemin), "utf8");

  it("le pipeline lit ?responsable= et filtre avec", () => {
    const src = lire("src/app/crm/acquereurs/pipeline/page.tsx");
    expect(src).toContain("lireResponsable(params.responsable)");
    expect(src).toContain("responsableCorrespond(ligne, responsable)");
  });

  it("la liste filtre avec le même prédicat, et non une copie en ligne", () => {
    const src = lire("src/components/crm/buyers/buyer-inbox.tsx");
    expect(src).toContain("responsableCorrespond(r, owner)");
    /* La copie qui vivait ici : `owner === "aucun" ? !r.unassigned : …`. */
    expect(src).not.toContain('owner === "aucun" ?');
  });

  /* Chaque lien de la barre de projets doit reporter l'axe, sinon choisir un
     projet efface le filtre qu'on venait de poser. */
  it("la barre de projets reporte le responsable dans ses liens", () => {
    const src = lire("src/components/crm/buyers/barre-projets.tsx");
    const appels = src.split("ecrireNavigation(").slice(1);
    expect(appels.length).toBeGreaterThan(0);
    for (const appel of appels) {
      /* Les arguments de l'appel : jusqu'à l'accolade fermante de l'objet. */
      const args = appel.slice(0, appel.indexOf("})"));
      expect(args, `un lien de la barre oublie le responsable : ${args}`).toContain(
        "responsable",
      );
    }
  });
});
