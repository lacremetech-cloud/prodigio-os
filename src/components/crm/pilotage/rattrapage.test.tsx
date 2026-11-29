// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const apercu = vi.fn();
const lancer = vi.fn();
vi.mock("@/modules/analytics/meta/rattrapage-actions", () => ({
  apercuRattrapageAction: () => apercu(),
  lancerRattrapageAction: (p: unknown) => lancer(p),
}));

const { RattrapageConversions } = await import("./rattrapage");

/**
 * Deux gestes : l'aperçu ne fait rien partir ; l'envoi attend la case du feu
 * vert de Victor, et dit ce qui est parti.
 */

afterEach(() => {
  cleanup();
  apercu.mockReset();
  lancer.mockReset();
});

const CANDIDATS = [
  { eventName: "CompleteRegistration", le: "2026-11-27T10:00:00Z", bien: "Villa essai" },
  { eventName: "Schedule", le: "2026-11-28T09:00:00Z", bien: null },
];

describe("le rattrapage des conversions", () => {
  it("l'aperçu montre ce qui partirait, sans rien envoyer", async () => {
    apercu.mockResolvedValue({ ok: true, candidats: CANDIDATS });
    render(<RattrapageConversions />);
    fireEvent.click(screen.getByRole("button", { name: /voir ce qui partirait/i }));
    expect(await screen.findByText(/Inscription terminée · Villa essai/)).toBeTruthy();
    expect(screen.getByText(/Rendez-vous programmé/)).toBeTruthy();
    expect(lancer).not.toHaveBeenCalled();
  });

  it("l'envoi attend le feu vert, puis passe le nombre vu à l'aperçu", async () => {
    apercu.mockResolvedValue({ ok: true, candidats: CANDIDATS });
    lancer.mockResolvedValue({ ok: true, envoyees: 1, nonEnvoyees: { deja_envoyee: 1 } });
    render(<RattrapageConversions />);
    fireEvent.click(screen.getByRole("button", { name: /voir ce qui partirait/i }));
    const envoyer = await screen.findByRole("button", { name: /envoyer ces 2 conversions/i });
    expect((envoyer as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/Victor a donné son feu vert/));
    expect((envoyer as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(envoyer);
    await waitFor(() => expect(lancer).toHaveBeenCalledWith({ confirmation: true, nombre: 2 }));
    expect(await screen.findByRole("status")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/1 conversion envoyée\. 1 déjà parties\./);
  });

  it("une seule conversion : « cette conversion », au singulier", async () => {
    apercu.mockResolvedValue({ ok: true, candidats: [CANDIDATS[0]] });
    render(<RattrapageConversions />);
    fireEvent.click(screen.getByRole("button", { name: /voir ce qui partirait/i }));
    expect(await screen.findByRole("button", { name: "Envoyer cette conversion à Meta" })).toBeTruthy();
    expect(screen.getByLabelText(/feu vert pour envoyer cette conversion à Meta/)).toBeTruthy();
  });

  it("rien à rattraper : on le dit", async () => {
    apercu.mockResolvedValue({ ok: true, candidats: [] });
    render(<RattrapageConversions />);
    fireEvent.click(screen.getByRole("button", { name: /voir ce qui partirait/i }));
    expect(await screen.findByText(/Rien à rattraper/)).toBeTruthy();
  });
});

describe("les actions du rattrapage (garde-fous relus dans le code)", () => {
  const code = readFileSync("src/modules/analytics/meta/rattrapage-actions.ts", "utf8");

  it("administrateur seul, confirmation exigée, liste recalculée côté serveur", () => {
    expect(code).toContain("canPiloter(session.roles)");
    expect(code).toContain("confirmation: z.literal(true");
    expect(code).toContain("if (lu.candidats.length !== parsed.data.nombre)");
    // L'aperçu n'envoie rien : il ne touche à aucune fonction d'envoi.
    const apercuCorps = code.slice(code.indexOf("export async function apercuRattrapageAction"), code.indexOf("const envoiSchema"));
    expect(apercuCorps).not.toMatch(/conversionInscriptionTerminee|conversionRendezVous|envoyerConversionMeta/);
  });
});
