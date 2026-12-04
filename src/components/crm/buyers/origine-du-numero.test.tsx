// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OrigineDuNumero } from "./origine-du-numero";

/**
 * LE DRAPEAU, À CÔTÉ DU NOM.
 *
 * Trois leads sur dix arrivent avec un indicatif étranger, et trente-quatre
 * Belges sur Cassis en quinze jours. Sans repère, un commercial rappelle en
 * pensant joindre un Marseillais.
 *
 * Trois choses se verrouillent ici.
 *
 * Le drapeau n'est jamais seul : son libellé l'accompagne au survol et pour
 * les lecteurs d'écran. Le code ISO n'est plus écrit en clair parce qu'un
 * drapeau Unicode EST ce code — Windows, qui ne dessine pas les drapeaux,
 * affiche « BE ».
 *
 * L'étranger se distingue de la France à l'œil, sans quoi le repère ne sert
 * à rien sur une liste majoritairement française.
 *
 * Et on n'affiche jamais de drapeau qu'on n'a pas déduit : un drapeau faux
 * ferme la question au lieu de la poser.
 */

describe("l'origine du numéro, à côté du nom", () => {
  it("montre le drapeau du pays, et son nom au survol", () => {
    render(<OrigineDuNumero numero="+32470123456" pays="BE" />);
    const marque = screen.getByTitle(/Belgique/);
    expect(marque.textContent).toContain("\u{1F1E7}\u{1F1EA}");
    /* Le nom reste lisible pour un lecteur d'écran, le drapeau lui est caché. */
    expect(marque.textContent).toContain("Belgique");
  });

  it("distingue l'étranger de la France à l'œil", () => {
    const { container: fr } = render(<OrigineDuNumero numero="+33625773592" pays="FR" />);
    expect(fr.querySelector(".crm-origine")).not.toBeNull();
    expect(fr.querySelector(".crm-origine--etranger")).toBeNull();

    const { container: be } = render(<OrigineDuNumero numero="+32470123456" pays="BE" />);
    expect(be.querySelector(".crm-origine--etranger")).not.toBeNull();
  });

  it("n'affiche aucun drapeau quand le pays n'a pas pu être déduit", () => {
    /* L'indicatif +1 couvre les États-Unis et le Canada. Un drapeau au hasard
       serait pire que pas de drapeau. */
    const { container } = render(<OrigineDuNumero numero="+12125550123" pays={null} />);
    expect(container.querySelector(".crm-origine")).toBeNull();
  });

  it("écrit le doute en mots quand le numéro ne correspond à rien", () => {
    /* Un drapeau absent ne dit pas POURQUOI il est absent : ce cas-là se
       nomme, il ne se devine pas. */
    const { container } = render(
      <OrigineDuNumero numero="+33 1 23" pays={null} valide={false} />,
    );
    const marque = container.querySelector(".crm-origine--faux");
    expect(marque).not.toBeNull();
    expect(marque?.textContent).toContain("douteux");
  });

  it("ne montre rien quand il n'y a pas de numéro", () => {
    const { container } = render(<OrigineDuNumero numero={null} pays="BE" />);
    expect(container.querySelector(".crm-origine")).toBeNull();
  });
});
