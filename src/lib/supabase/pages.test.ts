import { describe, expect, it } from "vitest";
import { TAILLE_PAGE, toutesLesLignes } from "./pages";

/** Une table de `n` lignes servie comme l'API : jamais plus de TAILLE_PAGE. */
function table(n: number) {
  const appels: [number, number][] = [];
  const construire = async (de: number, a: number) => {
    appels.push([de, a]);
    const fin = Math.min(a, de + TAILLE_PAGE - 1, n - 1);
    const data = de > fin ? [] : Array.from({ length: fin - de + 1 }, (_, i) => de + i);
    return { data, error: null };
  };
  return { construire, appels };
}

describe("toutesLesLignes", () => {
  it("rapporte tout au-dela d'une page (le cas Mitja : 1 618 lignes)", async () => {
    const { construire, appels } = table(1618);
    const { data } = await toutesLesLignes(construire, 20000);
    expect(data).toHaveLength(1618);
    expect(new Set(data).size).toBe(1618);
    expect(appels).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
  });

  it("s'arrete au plafond", async () => {
    const { construire } = table(5000);
    const { data } = await toutesLesLignes(construire, 1500);
    expect(data).toHaveLength(1500);
  });

  it("une page pleine pile au bord : une lecture de plus, vide, et on s'arrete", async () => {
    const { construire, appels } = table(1000);
    const { data } = await toutesLesLignes(construire, 20000);
    expect(data).toHaveLength(1000);
    expect(appels).toHaveLength(2);
  });

  it("remonte l'erreur au lieu de rendre une liste partielle", async () => {
    await expect(
      toutesLesLignes(async () => ({ data: null, error: new Error("boom") }), 10),
    ).rejects.toThrow("boom");
  });
});
