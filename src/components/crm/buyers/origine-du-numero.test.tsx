// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ContactRapide } from "./contact-rapide";

/**
 * LA PASTILLE D'ORIGINE, À CÔTÉ DU NUMÉRO.
 *
 * Trois leads sur dix arrivent avec un indicatif étranger, et trente-quatre
 * Belges sur Cassis en quinze jours. Sans repère, un commercial rappelle en
 * pensant joindre un Marseillais.
 *
 * Deux choses se verrouillent ici. Le code pays est TOUJOURS écrit à côté du
 * drapeau : Windows ne dessine pas les drapeaux Unicode, et sur ces postes
 * c'est le code qui porte l'information. Et on n'affiche jamais de drapeau
 * qu'on n'a pas déduit — un drapeau faux ferme la question au lieu de la
 * poser.
 */

describe("la pastille d'origine", () => {
  it("montre le drapeau ET le code du pays", () => {
    render(<ContactRapide numero="+32470123456" paysDuNumero="BE" />);
    const pastille = screen.getByTitle(/Belgique/);
    expect(pastille.textContent).toContain("BE");
    expect(pastille.textContent).toContain("\u{1F1E7}\u{1F1EA}");
  });

  it("distingue l'étranger de la France à l'œil", () => {
    const { container: fr } = render(<ContactRapide numero="+33625773592" paysDuNumero="FR" />);
    expect(fr.querySelector(".crm-origine--etranger")).toBeNull();

    const { container: be } = render(<ContactRapide numero="+32470123456" paysDuNumero="BE" />);
    expect(be.querySelector(".crm-origine--etranger")).not.toBeNull();
  });

  it("n'affiche aucun drapeau quand le pays n'a pas pu être déduit", () => {
    /* L'indicatif +1 couvre les États-Unis et le Canada. Un drapeau au hasard
       serait pire que pas de drapeau. */
    const { container } = render(<ContactRapide numero="+12125550123" paysDuNumero={null} />);
    expect(container.querySelector(".crm-origine")).toBeNull();
  });

  it("signale un numéro qui ne correspond à rien", () => {
    const { container } = render(
      <ContactRapide numero="+33 1 23" paysDuNumero={null} numeroValide={false} />,
    );
    expect(container.querySelector(".crm-origine--faux")).not.toBeNull();
  });

  it("ne montre rien quand il n'y a pas de numéro", () => {
    const { container } = render(<ContactRapide numero={null} email="a@b.fr" />);
    expect(container.querySelector(".crm-origine")).toBeNull();
  });
});
