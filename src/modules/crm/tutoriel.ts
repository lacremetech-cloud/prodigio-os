/**
 * LA PAGE DE FORMATION — ce qu'on montre à quelqu'un qui arrive.
 *
 * Le CRM s'explique aujourd'hui de bouche à oreille : chaque arrivée coûte un
 * appel, et deux personnes n'entendent pas la même chose. Cette page porte la
 * vidéo de prise en main et les repères écrits qui l'accompagnent.
 *
 * CE MODULE NE CONTIENT QUE DE L'ÉDITORIAL ET UN IDENTIFIANT DE VIDÉO. Aucune
 * donnée de client n'y passe, et il ne décide d'aucun droit : la page est
 * lisible par tout membre du CRM, parce qu'elle n'affiche rien de personne.
 * Les permissions réelles restent celles de `auth/roles.ts` et de la RLS.
 */

/**
 * LE LIEN DE LA VIDÉO — la seule ligne à changer quand un nouvel enregistrement
 * remplace l'ancien.
 *
 * Accepte indifféremment un lien de partage Loom, un lien d'intégration, ou un
 * identifiant nu : `lienIntegrationLoom` s'en accommode. `null` = pas encore
 * de vidéo, et la page le dit franchement au lieu d'afficher un cadre vide.
 */
export const VIDEO_TUTORIEL: string | null = null;

/**
 * Transforme ce qu'on a sous la main en adresse d'intégration.
 *
 * POURQUOI CETTE FONCTION EXISTE. Le réflexe, en sortant de Loom, est de copier
 * l'adresse de la barre du navigateur : c'est un lien `/share/`, qui affiche la
 * page Loom complète — en-tête, commentaires, invitation à créer un compte — et
 * que beaucoup de navigateurs refusent d'afficher dans un cadre. Seul `/embed/`
 * donne le lecteur nu. Plutôt que d'exiger la bonne forme et de laisser un cadre
 * blanc quand elle est fausse, on la fabrique.
 *
 * Le paramètre `?sid=` des liens de partage est retiré : il identifie la
 * session de partage, pas la vidéo.
 *
 * Rend `null` si rien d'exploitable n'est reconnu — la page retombe alors sur
 * son état « pas encore de vidéo », qui est honnête, au lieu d'intégrer une
 * adresse hasardeuse.
 */
export function lienIntegrationLoom(lien: string | null | undefined): string | null {
  if (!lien) return null;
  const brut = lien.trim();
  if (brut === "") return null;

  // Un identifiant nu : 32 caractères hexadécimaux dans les liens Loom.
  if (/^[0-9a-f]{20,}$/i.test(brut)) return `https://www.loom.com/embed/${brut}`;

  const m = /^https?:\/\/(?:www\.)?loom\.com\/(?:share|embed)\/([0-9a-zA-Z]+)/.exec(brut);
  if (!m?.[1]) return null;
  return `https://www.loom.com/embed/${m[1]}`;
}

export interface Chapitre {
  titre: string;
  /** Ce que la personne saura faire après ce passage. */
  objectif: string;
  points: string[];
}

/**
 * Les repères écrits. Ils ne remplacent pas la vidéo : ils permettent de
 * retrouver une réponse sans réécouter douze minutes d'enregistrement.
 *
 * Volontairement courts et ancrés sur ce que le CRM fait VRAIMENT aujourd'hui.
 * Chaque chapitre correspond à une entrée réelle du menu.
 */
export const CHAPITRES: Chapitre[] = [
  {
    titre: "Les deux espaces",
    objectif: "Savoir où l'on se trouve, et pourquoi le menu change.",
    points: [
      "« Mandats » suit les propriétaires vendeurs : un lead arrive, on le rappelle, on le qualifie, on estime, on propose un mandat.",
      "« Biens » suit la vente : on fabrique la page du bien, on reçoit les demandes acquéreur, on appelle, on fait visiter.",
      "La bascule en haut du menu dit en permanence de quel côté on est. Le menu et la couleur changent avec elle.",
    ],
  },
  {
    titre: "Traiter un lead acquéreur",
    objectif: "Prendre un dossier qui arrive et le faire avancer sans rien perdre.",
    points: [
      "Les demandes tombent dans « Acquéreurs ». Les plus récentes sont en haut.",
      "On appelle depuis la fiche : le bouton d'appel et le message WhatsApp sont déjà écrits, avec le prénom et le bien concernés.",
      "Après l'appel, on écrit une note et on change l'étape. Une étape qui n'avance pas est un dossier que personne ne reprendra.",
      "La qualification dit si le projet est sérieux. Elle ne se déduit pas du budget déclaré : un gros potentiel injoignable reste un gros potentiel.",
    ],
  },
  {
    titre: "Ce que chacun voit",
    objectif: "Comprendre pourquoi un collègue voit un écran différent du sien.",
    points: [
      "Le menu s'adapte au rôle : on ne montre pas une porte qu'on ne peut pas ouvrir.",
      "Un commercial ne voit que les biens qui lui sont confiés, et aucun mandat ni honoraire.",
      "Ce n'est pas l'écran qui protège, c'est la base : masquer un bouton n'enlève pas un droit, et l'afficher n'en donne pas.",
    ],
  },
  {
    titre: "Filmer ou montrer son écran",
    objectif: "Faire une démonstration sans exposer les coordonnées d'un client.",
    points: [
      "L'œil dans l'en-tête bascule le mode démonstration. Les noms deviennent des alias stables, les coordonnées sont masquées.",
      "Le même client garde le même alias d'un écran à l'autre : une démonstration reste compréhensible.",
      "C'est un confort de présentation, pas une protection : la bascule retire un droit, elle n'en donne jamais.",
    ],
  },
];
