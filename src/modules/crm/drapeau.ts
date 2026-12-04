/**
 * LE DRAPEAU D'UN PAYS, ET SON NOM.
 *
 * Aucune image, aucune police : un drapeau Unicode est fait de deux
 * « indicateurs régionaux », soit les deux lettres du code ISO décalées dans
 * un autre bloc. `BE` devient 🇧🇪 sans qu'on embarque quoi que ce soit.
 *
 * LA LIMITE, ET ELLE EST CONNUE : Windows ne dessine pas ces drapeaux. Il
 * affiche les deux indicateurs régionaux tels quels, soit « BE ». Ce repli
 * n'est pas une perte : le code ISO est exactement ce qu'on voulait dire. Le
 * nom du pays accompagne malgré tout le drapeau au survol et pour les
 * lecteurs d'écran, puisqu'un drapeau seul ne se nomme pas.
 */

/** Deux lettres ISO 3166-1 alpha-2 vers le drapeau Unicode correspondant. */
export function drapeauDuPays(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const code = iso.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return null;
  const BASE = 0x1f1e6; // 🇦, premier indicateur régional
  const A = "A".charCodeAt(0);
  return String.fromCodePoint(
    BASE + (code.charCodeAt(0) - A),
    BASE + (code.charCodeAt(1) - A),
  );
}

/**
 * Le nom du pays en français, par `Intl` — donc sans liste à tenir à jour.
 * Retombe sur le code ISO si l'environnement ne sait pas le traduire.
 */
export function nomDuPays(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const code = iso.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return null;
  try {
    const noms = new Intl.DisplayNames(["fr"], { type: "region" });
    return noms.of(code) ?? code;
  } catch {
    return code;
  }
}
