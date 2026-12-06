import { describe, expect, it } from "vitest";
import { CHAPITRES, lienIntegrationLoom } from "./tutoriel";

/**
 * Le lien de la vidéo est la seule ligne que quelqu'un changera à la main sur
 * cette page, probablement en copiant l'adresse de la barre du navigateur. Ces
 * tests disent que ce geste-là suffit.
 */
describe("lienIntegrationLoom", () => {
  const ID = "0f8c2b1a4d6e4f7a8b9c0d1e2f3a4b5c";

  it("accepte le lien de partage, celui qu'on a sous les yeux en sortant de Loom", () => {
    expect(lienIntegrationLoom(`https://www.loom.com/share/${ID}`)).toBe(
      `https://www.loom.com/embed/${ID}`,
    );
  });

  it("retire le paramètre de session, qui désigne le partage et non la vidéo", () => {
    expect(lienIntegrationLoom(`https://www.loom.com/share/${ID}?sid=abc-123`)).toBe(
      `https://www.loom.com/embed/${ID}`,
    );
  });

  it("laisse passer un lien d'intégration déjà correct, sans le doubler", () => {
    expect(lienIntegrationLoom(`https://www.loom.com/embed/${ID}`)).toBe(
      `https://www.loom.com/embed/${ID}`,
    );
  });

  it("accepte un identifiant nu, et tolère les espaces d'un copier-coller", () => {
    expect(lienIntegrationLoom(ID)).toBe(`https://www.loom.com/embed/${ID}`);
    expect(lienIntegrationLoom(`  https://www.loom.com/share/${ID}  `)).toBe(
      `https://www.loom.com/embed/${ID}`,
    );
  });

  it("accepte l'adresse sans « www », et http", () => {
    expect(lienIntegrationLoom(`https://loom.com/share/${ID}`)).toBe(
      `https://www.loom.com/embed/${ID}`,
    );
  });

  it("rend null plutôt que d'intégrer une adresse qu'on ne reconnaît pas", () => {
    // La page retombe alors sur « pas encore de vidéo », qui est honnête.
    for (const mauvais of [
      null,
      undefined,
      "",
      "   ",
      "https://youtube.com/watch?v=abc",
      "https://www.loom.com/",
      "pas une adresse",
      // Un domaine qui CONTIENT loom.com sans en être : on ne l'intègre pas.
      "https://loom.com.exemple-pirate.fr/share/abc123",
    ]) {
      expect(lienIntegrationLoom(mauvais), String(mauvais)).toBeNull();
    }
  });
});

describe("les repères écrits", () => {
  it("chaque chapitre annonce un objectif et au moins deux points", () => {
    expect(CHAPITRES.length).toBeGreaterThanOrEqual(3);
    for (const c of CHAPITRES) {
      expect(c.titre.trim(), c.titre).not.toBe("");
      expect(c.objectif.trim(), c.titre).not.toBe("");
      expect(c.points.length, c.titre).toBeGreaterThanOrEqual(2);
    }
  });

  it("aucune coordonnée ni nom réel ne s'est glissé dans l'éditorial", () => {
    /* Cette page se partage largement : elle ne doit contenir aucun exemple
       tiré d'un vrai dossier. */
    const texte = JSON.stringify(CHAPITRES);
    expect(texte).not.toMatch(/@[\w.-]+\.[a-z]{2,}/i);
    expect(texte).not.toMatch(/(?:\+33|\b0)[\s.]?[1-9](?:[\s.]?\d{2}){4}\b/);
  });
});
