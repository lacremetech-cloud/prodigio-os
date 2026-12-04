/**
 * RÉDUIRE UNE PHOTOGRAPHIE AVANT DE L'ENVOYER.
 *
 * Une action serveur Next accepte au plus 4 Mo de corps (et une fonction
 * Vercel 4,5 Mo). Les photographies d'un reflex en font dix à vingt : elles
 * étaient refusées en 413, sans que l'interface dise pourquoi.
 *
 * Réduire dans le navigateur règle la cause plutôt que le symptôme. Et ce
 * n'est pas une perte : la médiathèque du CRM sert des vignettes et des
 * aperçus, jamais du tirage photo. 2 560 px de côté couvrent un écran 4K.
 *
 * La fonction est VOLONTAIREMENT CONSERVATRICE : si quoi que ce soit échoue —
 * format exotique, canvas indisponible, fichier déjà léger — elle rend le
 * fichier d'origine. Un envoi un peu lourd vaut mieux qu'un envoi perdu.
 */

/** Au-delà, on réduit. En deçà, on n'y touche pas. */
const POIDS_MAX_OCTETS = 3_500_000;
/** Le plus grand côté, après réduction. */
const COTE_MAX = 2560;
/** Les formats qu'on sait ré-encoder sans surprise. */
const FORMATS = ["image/jpeg", "image/png", "image/webp"];

export async function reduireImage(fichier: File): Promise<File> {
  if (!FORMATS.includes(fichier.type)) return fichier;
  if (fichier.size <= POIDS_MAX_OCTETS) return fichier;
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") return fichier;

  try {
    const bitmap = await createImageBitmap(fichier);
    const cote = Math.max(bitmap.width, bitmap.height);
    const ratio = cote > COTE_MAX ? COTE_MAX / cote : 1;
    const largeur = Math.round(bitmap.width * ratio);
    const hauteur = Math.round(bitmap.height * ratio);

    const toile = document.createElement("canvas");
    toile.width = largeur;
    toile.height = hauteur;
    const ctx = toile.getContext("2d");
    if (!ctx) return fichier;
    ctx.drawImage(bitmap, 0, 0, largeur, hauteur);
    bitmap.close?.();

    /* On tente des qualités décroissantes jusqu'à passer sous le plafond.
       Mesurer vaut mieux que deviner : une façade très détaillée et un mur
       blanc ne pèsent pas pareil à qualité égale. */
    for (const qualite of [0.86, 0.78, 0.7, 0.6]) {
      const blob = await new Promise<Blob | null>((res) =>
        toile.toBlob((b) => res(b), "image/jpeg", qualite),
      );
      if (!blob) break;
      if (blob.size <= POIDS_MAX_OCTETS) {
        const nom = fichier.name.replace(/\.[^.]+$/, "") + ".jpg";
        return new File([blob], nom, { type: "image/jpeg", lastModified: Date.now() });
      }
    }
    return fichier;
  } catch {
    /* Un échec de réduction ne doit jamais empêcher d'essayer l'envoi. */
    return fichier;
  }
}
