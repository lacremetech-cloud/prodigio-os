import { describe, expect, it } from "vitest";
import { drapeauDuPays, nomDuPays } from "./drapeau";
import { etatDuNumero, paysDuNumero } from "@/modules/mandates/funnel/normalize";

/**
 * D'OÙ VIENT L'ACHETEUR, LU SUR SON NUMÉRO.
 *
 * Sur quatorze jours, trois leads sur dix arrivent avec un indicatif
 * étranger — trente-quatre Belges sur Cassis à eux seuls. Un commercial qui
 * voit « +32 » sans y penser rappelle en pensant parler à un Marseillais.
 *
 * Ces tests verrouillent deux choses : qu'on ne se trompe pas de pays, et
 * qu'on n'affiche JAMAIS un drapeau qu'on n'a pas déduit. Un drapeau faux est
 * pire que pas de drapeau : il ferme la question au lieu de la poser.
 */

describe("le pays d'un numéro", () => {
  it("reconnaît les pays d'où viennent réellement les leads", () => {
    expect(paysDuNumero("+33625773592")).toBe("FR");
    expect(paysDuNumero("+32470123456")).toBe("BE");
    expect(paysDuNumero("+41791234567")).toBe("CH");
    expect(paysDuNumero("+352621234567")).toBe("LU");
    expect(paysDuNumero("+31612345678")).toBe("NL");
    expect(paysDuNumero("+447400123456")).toBe("GB");
  });

  it("distingue le Royaume-Uni des dépendances de la Couronne", () => {
    /* Le +44 est partagé : Guernesey, Jersey et l'île de Man ont leurs
       propres plages. Un drapeau britannique sur un numéro de Guernesey
       serait faux, et la bibliothèque tranche correctement. */
    expect(paysDuNumero("+447911123456")).toBe("GG");
  });

  it("refuse les plages réservées à la fiction", () => {
    /* L'Ofcom réserve 07700 900xxx aux films et aux manuels, justement pour
       que personne ne reçoive d'appel. La bibliothèque le sait, et c'est la
       preuve qu'elle valide vraiment au lieu de compter des chiffres. */
    expect(paysDuNumero("+447700900123")).toBeNull();
    expect(etatDuNumero("+447700900123").valide).toBe(false);
  });

  it("interprète une saisie nationale selon le pays choisi au formulaire", () => {
    /* « 06 25 77 35 92 » n'est un numéro que si l'on sait dans quel pays le
       lire. C'est le sélecteur du formulaire qui le dit. */
    expect(paysDuNumero("06 25 77 35 92", "FR")).toBe("FR");
    expect(paysDuNumero("0470 12 34 56", "BE")).toBe("BE");
  });

  it("ne rend aucun pays pour un numéro qui n'en est pas un", () => {
    expect(paysDuNumero("00 00 00 00 00")).toBeNull();
    expect(paysDuNumero("123")).toBeNull();
    expect(paysDuNumero("")).toBeNull();
    expect(paysDuNumero(null)).toBeNull();
  });
});

describe("l'état d'un numéro", () => {
  it("sépare le numéro invalide du numéro dont l'indicatif est partagé", () => {
    /* Les deux rendaient `null` avec paysDuNumero, et ce ne sont pas du tout
       les mêmes cas : l'un se signale au commercial, l'autre s'affiche. */
    const belge = etatDuNumero("+32470123456");
    expect(belge).toEqual({ valide: true, pays: "BE", indicatif: "+32" });

    const faux = etatDuNumero("00 00 00 00 00");
    expect(faux).toEqual({ valide: false });
  });

  it("donne l'indicatif même quand le pays reste indécidable", () => {
    /* +1 couvre les États-Unis et le Canada, et la bibliothèque ne tranche
       pas toujours. On montre alors l'indicatif, jamais un drapeau au hasard. */
    const etat = etatDuNumero("+12125550123");
    expect(etat.valide).toBe(true);
    if (etat.valide) expect(etat.indicatif).toBe("+1");
  });

  it("repère un numéro qui ne correspond à rien", () => {
    /* À noter, pour ne pas se raconter d'histoire : les 643 numéros déjà en
       base sont tous valides, parce que le formulaire les rejette à la
       saisie. Et les dossiers « mauvais numéro » du pipeline sont une étape
       posée APRÈS l'appel — un numéro qui sonne dans le vide, pas un numéro
       malformé. Ce garde-fou sert donc aux saisies qui n'empruntent pas le
       formulaire : import, reprise, saisie manuelle. */
    expect(etatDuNumero("+33 1 23").valide).toBe(false);
  });
});

describe("le drapeau", () => {
  it("compose le drapeau à partir des deux lettres du code ISO", () => {
    expect(drapeauDuPays("BE")).toBe("\u{1F1E7}\u{1F1EA}");
    expect(drapeauDuPays("FR")).toBe("\u{1F1EB}\u{1F1F7}");
    expect(drapeauDuPays("ch")).toBe("\u{1F1E8}\u{1F1ED}");
  });

  it("ne fabrique rien à partir d'une entrée qui n'est pas un code pays", () => {
    expect(drapeauDuPays(null)).toBeNull();
    expect(drapeauDuPays("")).toBeNull();
    expect(drapeauDuPays("FRA")).toBeNull();
    expect(drapeauDuPays("33")).toBeNull();
  });

  it("nomme le pays en français", () => {
    expect(nomDuPays("BE")).toBe("Belgique");
    expect(nomDuPays("CH")).toBe("Suisse");
    expect(nomDuPays("GB")).toMatch(/Royaume-Uni/);
  });

  it("enchaîne numéro, pays et drapeau", () => {
    const etat = etatDuNumero("+32470123456");
    expect(etat.valide).toBe(true);
    if (!etat.valide) return;
    expect(drapeauDuPays(etat.pays)).toBe("\u{1F1E7}\u{1F1EA}");
    expect(nomDuPays(etat.pays)).toBe("Belgique");
  });
});
