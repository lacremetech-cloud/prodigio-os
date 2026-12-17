import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { construireChargeRelance, transmettreALaRelance } from "./relance-whatsapp";

const demande = {
  slug: "les-airelles-aux-2-alpes",
  langue: "en" as const,
  firstName: " Anna ",
  phone: "+33612345678",
  email: "anna@example.com",
};

const config = {
  RELANCE_WHATSAPP_URL: "https://relance.example/prodigio/lead",
  RELANCE_WHATSAPP_CLE: "cle-de-test",
};

describe("relance WhatsApp", () => {
  it("transmet le prenom, le telephone, le bien et la langue", () => {
    expect(construireChargeRelance(demande)).toEqual({
      leads: [
        {
          prenom: "Anna",
          phone_number: "+33612345678",
          email: "anna@example.com",
          bien: "les-airelles-aux-2-alpes",
          lang: "en",
        },
      ],
    });
  });

  it("n'appelle rien sans configuration", async () => {
    const faire = vi.fn();
    const r = await transmettreALaRelance(demande, faire as unknown as typeof fetch, {
      RELANCE_WHATSAPP_URL: undefined,
      RELANCE_WHATSAPP_CLE: undefined,
    });
    expect(r).toEqual({ envoye: false, raison: "non_configure" });
    expect(faire).not.toHaveBeenCalled();
  });

  it("n'appelle rien sans telephone", async () => {
    const faire = vi.fn();
    const r = await transmettreALaRelance(
      { ...demande, phone: "" },
      faire as unknown as typeof fetch,
      config,
    );
    expect(r.raison).toBe("sans_telephone");
    expect(faire).not.toHaveBeenCalled();
  });

  it("envoie la cle dans l'en-tete, jamais dans l'adresse", async () => {
    const faire = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    const r = await transmettreALaRelance(demande, faire as unknown as typeof fetch, config);
    expect(r).toEqual({ envoye: true });
    const [url, init] = faire.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(config.RELANCE_WHATSAPP_URL);
    expect((init.headers as Record<string, string>)["X-Cle"]).toBe("cle-de-test");
  });

  it("avale une panne du serveur", async () => {
    const faire = vi.fn().mockRejectedValue(new Error("reseau"));
    const r = await transmettreALaRelance(demande, faire as unknown as typeof fetch, config);
    expect(r).toEqual({ envoye: false, raison: "injoignable" });
  });
});
