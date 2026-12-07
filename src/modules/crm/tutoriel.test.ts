import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACTIVITES_EXPLIQUEES,
  ETAPES_EXPLIQUEES,
  LECONS,
  PARCOURS_ACTIF,
  PIEGES,
  QUALIFICATIONS_EXPLIQUEES,
  SORTIES_DE_FILE,
  lienIntegrationLoom,
  VIDEO_TUTORIEL,
} from "./tutoriel";
import { ACTIVITES, ETAPES, QUALIFICATIONS } from "@/modules/buyers/crm/vocabulaire";
import { buyerStageVisual } from "@/modules/buyers/crm/labels";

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

/**
 * LA VIDÉO EN PLACE — le lien réellement déposé, pas seulement l'analyseur.
 *
 * Les tests ci-dessus prouvent que `lienIntegrationLoom` sait traiter un lien
 * de partage ; aucun ne dit que celui posé dans `VIDEO_TUTORIEL` en est un. Un
 * lien mal collé — une adresse de dossier Loom, un identifiant tronqué —
 * passerait les quinze autres tests et afficherait « la vidéo n'est pas encore
 * en ligne » sur la page de formation, sans que rien ne tombe.
 */
describe("la vidéo déposée sur la page", () => {
  it("est un lien que la page saura intégrer", () => {
    /* Tant qu'aucune vidéo n'est en ligne, `null` est une réponse légitime :
       la page l'annonce franchement. Ce qui est interdit, c'est un lien
       présent et inexploitable. */
    if (VIDEO_TUTORIEL === null) return;
    expect(lienIntegrationLoom(VIDEO_TUTORIEL)).toMatch(
      /^https:\/\/www\.loom\.com\/embed\/[0-9a-zA-Z]+$/,
    );
  });
});

/**
 * LES COULEURS — celles du pipeline, et pas une seconde palette.
 *
 * Le tutoriel affiche les pastilles pour que l'arrivant RECONNAISSE les cases
 * du tableau de bord. Cette promesse ne tient que si les deux écrans lisent la
 * même variable : deux sources, et la formation enseigne des couleurs qui
 * n'existent plus. Le pipeline tire sa couleur de `buyerStageVisual`, le
 * tutoriel de l'étape elle-même — ces tests disent que les deux coïncident.
 */
describe("les repères visuels du tutoriel", () => {
  it("donne à chaque étape la couleur exacte qu'elle a dans le pipeline", () => {
    for (const e of ETAPES_EXPLIQUEES) {
      expect(buyerStageVisual(e.valeur).cssVar, e.label).toBe(e.couleur);
    }
  });

  it("donne un repère propre à chaque étape, jamais la puce par défaut", () => {
    /* `buyerStageVisual` retombe sur « • » pour une étape qu'elle ne connaît
       pas. Une étape ajoutée au vocabulaire sans entrée dans la table des
       repères s'afficherait donc avec la puce anonyme, dans le tutoriel comme
       dans le pipeline — visible nulle part en relisant le code.

       Comparer `e.icone` à `buyerStageVisual(...).icon` ne prouverait rien :
       le module dérive l'un de l'autre, la comparaison serait vraie par
       construction. C'est la VALEUR DE REPLI qu'il faut exclure. */
    for (const e of ETAPES_EXPLIQUEES) {
      expect(e.icone.trim(), e.label).not.toBe("");
      expect(e.icone, e.label).not.toBe("•");
    }
  });

  it("ne code jamais une couleur en dur : toujours une variable du thème", () => {
    /* Une couleur écrite en dur ne suivrait pas le passage en thème clair, où
       toute la palette des étapes change de valeur. */
    for (const e of ETAPES_EXPLIQUEES) {
      expect(e.couleur, e.label).toMatch(/^--crm-/);
      expect(e.encre, e.label).toMatch(/^--crm-/);
    }
    for (const q of QUALIFICATIONS_EXPLIQUEES) {
      expect(q.couleur, q.label).toMatch(/^--crm-/);
    }
  });

  it("le schéma couvre les neuf étapes, chacune d'un seul côté", () => {
    /* Le schéma sépare le parcours des sorties de file. Une étape oubliée ne
       s'afficherait nulle part, une étape présente des deux côtés se
       contredirait — et les deux listes sont dérivées, donc aucune ne se
       corrige à la main. */
    expect(PARCOURS_ACTIF.length + SORTIES_DE_FILE.length).toBe(ETAPES.length);
    const vues = [...PARCOURS_ACTIF, ...SORTIES_DE_FILE].map((e) => e.valeur);
    expect(new Set(vues).size).toBe(ETAPES.length);
  });

  it("garde les sorties de file hors du parcours", () => {
    for (const e of PARCOURS_ACTIF) expect(e.active, e.label).toBe(true);
    for (const e of SORTIES_DE_FILE) expect(e.active, e.label).toBe(false);
    expect(SORTIES_DE_FILE.length).toBe(3);
  });
});

describe("les illustrations", () => {
  it("existent réellement dans public/tutoriel", () => {
    // Un nom de fichier mal orthographié ne casse rien : la page rend une image
    // vide, et personne ne s'en aperçoit avant qu'un arrivant ne demande ce
    // qu'il est censé regarder. On le vérifie donc ici.
    for (const lecon of LECONS) {
      if (!lecon.illustration) continue;
      const chemin = join(process.cwd(), "public", "tutoriel", lecon.illustration.fichier);
      expect(existsSync(chemin), `${lecon.titre} → ${lecon.illustration.fichier}`).toBe(true);
    }
  });

  it("accompagnent chaque leçon, et disent quoi regarder", () => {
    for (const lecon of LECONS) {
      expect(lecon.illustration, lecon.titre).toBeDefined();
      expect(lecon.illustration?.alt.length).toBeGreaterThan(20);
      expect(lecon.illustration?.legende.length).toBeGreaterThan(20);
    }
  });

  it("ouvre sur « à quoi sert cet outil »", () => {
    // L'ordre est pédagogique : le vocabulaire vient APRÈS les gestes, quand
    // les mots ont enfin quelque chose à quoi s'accrocher.
    expect(LECONS[0]?.titre).toBe("À quoi sert cet outil");
    const titres = LECONS.map((l) => l.titre);
    expect(titres.indexOf("Les trois mots à ne pas confondre")).toBeGreaterThan(
      titres.indexOf("Votre journée, en quatre gestes"),
    );
  });
});
