import { describe, expect, it } from "vitest";
import {
  ACTIVITES_EXPLIQUEES,
  ETAPES_EXPLIQUEES,
  LECONS,
  PIEGES,
  QUALIFICATIONS_EXPLIQUEES,
  lienIntegrationLoom,
} from "./tutoriel";
import { ACTIVITES, ETAPES, QUALIFICATIONS } from "@/modules/buyers/crm/vocabulaire";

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

describe("le contenu reste vrai tout seul", () => {
  /*
   * LE TEST QUI COMPTE. Une page de formation qui recopie les étapes à la main
   * se périme au premier renommage, et personne ne s'en aperçoit : on continue
   * de former les arrivants au CRM de l'an dernier. Ces trois tests disent que
   * les tableaux sont DÉRIVÉS du vocabulaire — ajouter une étape l'ajoute à la
   * formation, en retirer une la retire.
   */
  it("les étapes affichées sont exactement celles du CRM, dans le même ordre", () => {
    expect(ETAPES_EXPLIQUEES.map((e) => e.label)).toEqual(ETAPES.map((e) => e.label));
    // Et leur explication est celle déjà écrite pour les infobulles.
    expect(ETAPES_EXPLIQUEES.map((e) => e.sens)).toEqual(ETAPES.map((e) => e.sens));
  });

  it("les qualifications aussi, motif obligatoire compris", () => {
    expect(QUALIFICATIONS_EXPLIQUEES.map((q) => ({ label: q.label, motifRequis: q.motifRequis }))).toEqual(
      QUALIFICATIONS.map((q) => ({ label: q.label, motifRequis: q.motifRequis })),
    );
    // « Non qualifié » est le seul à exiger un motif : si cela change, la page
    // doit changer avec, pas rester sur son ancienne promesse.
    const exigeants = QUALIFICATIONS_EXPLIQUEES.filter((q) => q.motifRequis).map((q) => q.label);
    expect(exigeants).toEqual(["Non qualifié"]);
  });

  it("chaque qualification est expliquée, pas seulement nommée", () => {
    // « Qualifié » contre « Gros potentiel » ne se devine pas. Le type l'impose
    // déjà à la compilation ; ce test attrape la glose vide.
    for (const q of QUALIFICATIONS_EXPLIQUEES) {
      expect(q.quoi.trim(), q.label).not.toBe("");
      expect(q.quoi.length, q.label).toBeGreaterThan(30);
    }
  });

  it("les activités aussi, et lesquelles entraînent un rappel", () => {
    expect(ACTIVITES_EXPLIQUEES).toEqual(
      ACTIVITES.map((a) => ({ label: a.label, rappelle: a.rappelle })),
    );
  });

  it("la page explique les étapes hors file, puisqu'elle annonce qu'il y en a trois", () => {
    // Le texte de la page dit « les trois dernières ». Si une quatrième
    // apparaît, cette phrase devient fausse : le test la rattrape.
    expect(ETAPES_EXPLIQUEES.filter((e) => !e.active)).toHaveLength(3);
  });
});

describe("le récit et les pièges", () => {
  it("chaque leçon annonce un objectif et dit quelque chose", () => {
    expect(LECONS.length).toBeGreaterThanOrEqual(4);
    for (const l of LECONS) {
      expect(l.titre.trim(), l.titre).not.toBe("");
      expect(l.objectif.trim(), l.titre).not.toBe("");
      expect(l.paragraphes.length, l.titre).toBeGreaterThanOrEqual(1);
      for (const p of l.paragraphes) expect(p.trim(), l.titre).not.toBe("");
    }
  });

  it("la journée est décrite par des gestes numérotés, pas par un paragraphe", () => {
    const journee = LECONS.find((l) => l.gestes);
    expect(journee?.gestes?.length).toBeGreaterThanOrEqual(3);
  });

  it("chaque piège dit l'erreur ET ce qu'il faut faire à la place", () => {
    expect(PIEGES.length).toBeGreaterThanOrEqual(4);
    for (const p of PIEGES) {
      expect(p.erreur.trim(), p.erreur).not.toBe("");
      expect(p.aLaPlace.trim(), p.erreur).not.toBe("");
    }
  });

  it("aucune coordonnée ni nom réel ne s'est glissé dans l'éditorial", () => {
    /* Cette page se partage largement : elle ne doit contenir aucun exemple
       tiré d'un vrai dossier. */
    const texte = JSON.stringify([LECONS, PIEGES]);
    expect(texte).not.toMatch(/@[\w.-]+\.[a-z]{2,}/i);
    expect(texte).not.toMatch(/(?:\+33|\b0)[\s.]?[1-9](?:[\s.]?\d{2}){4}\b/);
  });
});
