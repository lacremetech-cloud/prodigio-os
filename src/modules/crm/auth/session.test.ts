import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Teste la garde d'accès serveur `requireCrmSession` :
 *  - visiteur non authentifié → redirection vers /connexion ;
 *  - authentifié SANS rôle/organisation → redirection /connexion?error=acces ;
 *  - authentifié AVEC rôle → session renvoyée (accès autorisé).
 */

const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});
vi.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url) }));

const createSupabaseServerClient = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: () => createSupabaseServerClient(),
}));

function fakeClient(user: { id: string; email: string } | null, roles: string[]) {
  return {
    // `getClaims` a remplacé `getUser` : la signature du jeton est vérifiée
    // localement (ES256) au lieu d'un aller-retour au serveur Auth.
    auth: {
      getClaims: async () => ({
        data: user ? { claims: { sub: user.id, email: user.email } } : null,
      }),
    },
    // Les rôles et la photo arrivent désormais par une seule lecture.
    rpc: async (fn: string) =>
      fn === "crm_session_bootstrap"
        ? { data: [{ roles, avatar_url: null }] }
        : { data: null },
  };
}

// Import après les mocks.
import { requireCrmSession } from "./session";

beforeEach(() => {
  redirect.mockClear();
  createSupabaseServerClient.mockReset();
});

describe("requireCrmSession", () => {
  it("redirige un visiteur non authentifié vers la connexion", async () => {
    createSupabaseServerClient.mockResolvedValue(fakeClient(null, []));
    await expect(requireCrmSession("/crm/mandats")).rejects.toThrow(
      "REDIRECT:/connexion?redirect=%2Fcrm%2Fmandats",
    );
  });

  it("redirige un utilisateur authentifié sans rôle/organisation vers /acces", async () => {
    // Distinct de /connexion : l'utilisateur EST connecté (évite la boucle de
    // redirection avec le middleware). Écran « Accès non autorisé ».
    createSupabaseServerClient.mockResolvedValue(
      fakeClient({ id: "u1", email: "sans-role@prodigio.fr" }, []),
    );
    await expect(requireCrmSession()).rejects.toThrow("REDIRECT:/acces");
  });

  it("refuse un jeton dont la signature ne tient pas", async () => {
    // Depuis que la vérification est locale (ES256), c'est `getClaims` qui
    // rejette un jeton falsifié. Vérifié aussi de bout en bout : un jeton
    // réécrit pour se présenter comme l'administrateur est renvoyé vers la
    // connexion. Ce test garde la garde côté code si quelqu'un remplace un
    // jour `getClaims` par une simple lecture de la charge utile.
    createSupabaseServerClient.mockResolvedValue({
      auth: {
        getClaims: async () => ({
          data: null,
          error: new Error("Invalid JWT signature"),
        }),
      },
      rpc: async () => ({ data: [{ roles: ["administrateur"], avatar_url: null }] }),
    });
    await expect(requireCrmSession("/crm")).rejects.toThrow(
      "REDIRECT:/connexion?redirect=%2Fcrm",
    );
  });

  it("autorise un utilisateur disposant d'un rôle actif", async () => {
    createSupabaseServerClient.mockResolvedValue(
      fakeClient({ id: "u1", email: "setter@prodigio.fr" }, ["setter"]),
    );
    const session = await requireCrmSession();
    expect(session.userId).toBe("u1");
    expect(session.roles).toEqual(["setter"]);
    expect(redirect).not.toHaveBeenCalled();
  });
});
