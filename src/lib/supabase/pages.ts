/**
 * Lire TOUTES les lignes d'une requête, page par page.
 *
 * L'API de Supabase plafonne chaque réponse (1 000 lignes par défaut), et elle
 * le fait SANS ERREUR : `.limit(2000)` renvoyait 1 000 lignes en silence. Le
 * 8 décembre 2026, l'import du tableur Mitja a fait passer la base à 1 618
 * manifestations d'intérêt : les plus anciennes ne revenaient plus, et les
 * compteurs de la barre des projets, calculés sur ce qui revenait, affichaient
 * 37 dossiers actifs sur Mitja au lieu de 390.
 *
 * `construire(de, a)` doit fabriquer une requête NEUVE à chaque appel (les
 * constructeurs de supabase-js se modifient en place) et l'ORDONNER sur une clé
 * unique : sans ordre stable, deux pages peuvent se chevaucher ou se trouer.
 */
export const TAILLE_PAGE = 1000;

export async function toutesLesLignes<T>(
  construire: (de: number, a: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  plafond: number,
): Promise<{ data: T[] }> {
  const lignes: T[] = [];
  while (lignes.length < plafond) {
    const de = lignes.length;
    const a = Math.min(de + TAILLE_PAGE, plafond) - 1;
    const { data, error } = await construire(de, a);
    if (error) throw error;
    const page = data ?? [];
    lignes.push(...page);
    if (page.length < a - de + 1) break;
  }
  return { data: lignes };
}
