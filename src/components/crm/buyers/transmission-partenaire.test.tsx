// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }));

type Charge = Record<string, unknown>;
const transmet = vi.fn(async (_p: Charge) => ({ ok: true as const }));
const note = vi.fn(async (_p: Charge) => ({ ok: true as const }));
const annule = vi.fn(async (_p: Charge) => ({ ok: true as const }));
vi.mock("@/modules/buyers/crm/actions", () => ({
  transmettrePartenaireAction: (p: unknown) => transmet(p as Charge),
  noterRetourTransmissionAction: (p: unknown) => note(p as Charge),
  annulerTransmissionAction: (p: unknown) => annule(p as Charge),
}));

import {
  TransmissionPartenaire,
  type LigneTransmissionAffichee,
} from "./transmission-partenaire";

afterEach(() => {
  cleanup();
  transmet.mockClear();
  note.mockClear();
  annule.mockClear();
});

function ligne(over: Partial<LigneTransmissionAffichee> = {}): LigneTransmissionAffichee {
  return {
    id: "tr-1",
    organizationId: "org-jca",
    partenaireNom: "JCA",
    bienLabel: "Les Airelles aux 2 Alpes",
    transmisLe: "2026-12-10T09:00:00Z",
    motif: "Il fait les visites sur place",
    retour: "transmis",
    retourLe: null,
    retourNote: null,
    relanceLe: null,
    annuleLe: null,
    annuleMotif: null,
    ...over,
  };
}

function rendre(props: Partial<Parameters<typeof TransmissionPartenaire>[0]> = {}) {
  return render(
    <TransmissionPartenaire
      buyerProfileId="bp-1"
      transmissions={[]}
      partenaires={[{ id: "org-jca", name: "JCA" }]}
      demandes={[{ id: "int-1", label: "Les Airelles aux 2 Alpes" }]}
      consentement={false}
      peutTransmettre
      jour="2026-12-16"
      {...props}
    />,
  );
}

describe("le consentement avertit, il ne bloque pas", () => {
  /**
   * LA DÉCISION DU 16/12/2026. Les formulaires ne demandent à personne
   * l'autorisation de transmettre son dossier : exiger un consentement aurait
   * interdit TOUTE transmission, y compris celles que Jean-Charles fait déjà à
   * la main sur Les Airelles. L'écran le dit, la base le trace, et le verrou
   * attend que la question soit posée (question ouverte n° 53).
   */
  it("confier reste possible sans consentement, mais l'écran le dit", () => {
    rendre({ consentement: false });
    fireEvent.click(screen.getByText("Confier à un partenaire"));

    expect(screen.getByText(/n’a pas été informée/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/À quel partenaire/), {
      target: { value: "org-jca" },
    });
    fireEvent.change(screen.getByLabelText(/Pourquoi lui/), {
      target: { value: "Il fait les visites" },
    });
    const bouton = screen.getByText("Confier ce dossier") as HTMLButtonElement;
    expect(bouton.disabled).toBe(false);
  });

  it("ne dit rien quand la personne a donné son accord", () => {
    rendre({ consentement: true });
    fireEvent.click(screen.getByText("Confier à un partenaire"));
    expect(screen.queryByText(/n’a pas été informée/)).toBeNull();
  });

  /* Le motif est OBLIGATOIRE : « pourquoi celui-là chez celui-ci » est
     exactement ce qu'on ne retrouve plus six mois après. */
  it("refuse de confier sans motif", () => {
    rendre();
    fireEvent.click(screen.getByText("Confier à un partenaire"));
    fireEvent.change(screen.getByLabelText(/À quel partenaire/), {
      target: { value: "org-jca" },
    });
    expect((screen.getByText("Confier ce dossier") as HTMLButtonElement).disabled).toBe(true);
    expect(transmet).not.toHaveBeenCalled();
  });
});

describe("ce que l'écran propose de noter", () => {
  /* ON NE RECULE PAS : la colonne garde le stade le plus avancé ATTEINT, et
     noter « rappelé » après une visite effacerait la visite des compteurs. Les
     étapes franchies ne sont donc pas proposées, plutôt que refusées après. */
  it("ne propose pas une étape déjà franchie", () => {
    rendre({ transmissions: [ligne({ retour: "rdv" })] });
    fireEvent.click(screen.getByText("Noter un retour"));
    const options = [...screen.getByLabelText(/Où en est-il/).querySelectorAll("option")].map(
      (o) => o.textContent,
    );
    expect(options).toEqual(["Choisir…", "Visite", "Vente", "Sans suite"]);
  });

  it("ne propose plus rien sur une transmission close", () => {
    rendre({ transmissions: [ligne({ retour: "vente" })] });
    expect(screen.queryByText("Noter un retour")).toBeNull();
    expect(screen.queryByText("Annuler la transmission")).toBeNull();
  });

  it("réclame le retour quand la date de relance est passée", () => {
    rendre({ transmissions: [ligne({ relanceLe: "2026-12-15" })] });
    expect(screen.getByText(/Retour à réclamer/)).toBeTruthy();
  });

  it("annonce simplement la date quand elle n'est pas encore arrivée", () => {
    rendre({ transmissions: [ligne({ relanceLe: "2026-12-31" })] });
    expect(screen.queryByText(/Retour à réclamer/)).toBeNull();
    expect(screen.getByText(/Retour attendu/)).toBeTruthy();
  });
});

describe("ce qui reste lisible", () => {
  /* ON MARQUE, ON NE SUPPRIME PAS : « confié le 3, annulé le 5 » est une
     information, et c'est la preuve qu'un dossier a bien quitté la maison. */
  it("garde une transmission annulée, au passé et avec son motif", () => {
    rendre({
      transmissions: [
        ligne({ annuleLe: "2026-12-12T10:00:00Z", annuleMotif: "Confié par erreur" }),
      ],
    });
    expect(screen.getByText(/annulé le/)).toBeTruthy();
    expect(screen.getByText(/Confié par erreur/)).toBeTruthy();
    /* Une annulée ne propose plus rien : il n'y a plus de retour à noter. */
    expect(screen.queryByText("Noter un retour")).toBeNull();
  });

  it("dit clairement qu'un dossier n'a été confié à personne", () => {
    rendre();
    expect(screen.getByText(/n’a été confié à personne/)).toBeTruthy();
  });

  /* Un commercial qui ne peut pas traiter ce dossier LIT la transmission mais
     ne la pose pas : la base applique la même règle. */
  it("sans droit de traiter, rien ne se pose", () => {
    rendre({ transmissions: [ligne()], peutTransmettre: false });
    expect(screen.getByText("JCA")).toBeTruthy();
    expect(screen.queryByText("Confier à un partenaire")).toBeNull();
    expect(screen.queryByText("Noter un retour")).toBeNull();
  });
});
