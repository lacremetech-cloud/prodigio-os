/**
 * LA PAGE DE FORMATION — ce qu'on montre à quelqu'un qui arrive.
 *
 * Le CRM s'explique aujourd'hui de bouche à oreille : chaque arrivée coûte un
 * appel, et deux personnes n'entendent pas la même chose. Cette page porte la
 * vidéo de prise en main et les repères écrits qui l'accompagnent.
 *
 * ELLE S'ADRESSE À QUELQU'UN QUI N'A JAMAIS OUVERT UN CRM. Pas de jargon non
 * expliqué, pas de « pipeline » lâché sans dire ce que c'est, et l'ordre des
 * sections suit celui d'une vraie journée : ouvrir ses leads, appeler, noter,
 * poser la suite. Les tableaux de référence viennent après le récit, pas avant.
 *
 * LES TABLEAUX SONT DÉRIVÉS DE `buyers/crm/vocabulaire.ts`, JAMAIS RECOPIÉS.
 * C'est le point important de ce fichier. Une page de formation qui recopie à
 * la main les étapes et les qualifications se périme au premier changement, et
 * personne ne s'en aperçoit — on continue de former les arrivants au CRM de
 * l'an dernier. Ici, renommer une étape met la formation à jour toute seule, et
 * le champ `sens`, déjà écrit pour les infobulles, devient l'explication.
 *
 * CE MODULE NE CONTIENT QUE DE L'ÉDITORIAL. Aucune donnée de client n'y passe,
 * et il ne décide d'aucun droit : la page est lisible par tout membre du CRM
 * parce qu'elle n'affiche rien de personne. Les permissions réelles restent
 * celles de `auth/roles.ts` et de la RLS.
 */

import { ACTIVITES, ETAPES, QUALIFICATIONS } from "@/modules/buyers/crm/vocabulaire";
import type {
  EtapeAcquereur,
  QualificationAcquereur,
} from "@/modules/buyers/crm/vocabulaire";
import { buyerStageVisual } from "@/modules/buyers/crm/labels";

/**
 * LE LIEN DE LA VIDÉO — la seule ligne à changer quand un nouvel enregistrement
 * remplace l'ancien.
 *
 * Accepte indifféremment un lien de partage Loom, un lien d'intégration, ou un
 * identifiant nu : `lienIntegrationLoom` s'en accommode. `null` = pas encore
 * de vidéo, et la page le dit franchement au lieu d'afficher un cadre vide.
 */
export const VIDEO_TUTORIEL: string | null =
  "https://www.loom.com/share/ae7ae27980bf489e8c9cb80dcfa8da26";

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

/* ===========================================================================
   LE RÉCIT — dans l'ordre d'une journée.
   =========================================================================== */

/**
 * UNE CAPTURE D'ÉCRAN DE LA LEÇON.
 *
 * Toutes ont été prises sur la production **en mode démonstration** : les noms,
 * les e-mails et les téléphones qu'on y lit sont fabriqués. Aucune n'expose un
 * acquéreur réel, et c'est vérifié à la prise — le HTML rendu est relu à la
 * recherche d'une adresse ou d'un numéro réel avant que l'image ne soit gardée.
 *
 * Elles se refont avec le même compte de démonstration le jour où l'interface
 * change. Une capture périmée vaut mieux qu'aucune, mais pas longtemps.
 */
export interface Illustration {
  /** Fichier dans `public/tutoriel/`. */
  fichier: string;
  /** Description pour qui n'affiche pas les images, ou ne les voit pas. */
  alt: string;
  /** Ce qu'il faut regarder sur l'image. Affiché dessous, en petit. */
  legende: string;
}

export interface Lecon {
  titre: string;
  /** Ce que la personne saura faire après ce passage. */
  objectif: string;
  paragraphes: string[];
  /** Gestes concrets, numérotés à l'écran. */
  gestes?: string[];
  illustration?: Illustration;
}

/**
 * Première leçon : à quoi sert tout ça. Elle existe parce que « CRM » ne veut
 * rien dire pour quelqu'un qui n'en a jamais ouvert, et qu'on ne retient pas un
 * outil dont on n'a pas compris le problème qu'il résout.
 */
export const LECONS: Lecon[] = [
  {
    titre: "À quoi sert cet outil",
    illustration: {
      fichier: "boite-de-reception.webp",
      alt: "La boîte de réception du CRM : la liste des acquéreurs, avec leur budget, leur étape et le bouton d'appel.",
      legende:
        "Voilà ce que remplace le carnet. Tout le monde au même endroit, et qui attend une réponse se voit.",
    },
    objectif: "Comprendre ce que le CRM remplace, avant d'apprendre à s'en servir.",
    paragraphes: [
      "Quand quelqu'un s'intéresse à un bien, il remplit un formulaire sur la page du bien. Sa demande arrive ici, dans le CRM. Sans cet outil, elle arriverait par courriel et finirait dans un carnet : c'est ainsi qu'on rappelle deux fois la même personne, et qu'on en oublie une autre pendant trois semaines.",
      "Le CRM ne vend rien à votre place. Il tient la liste, il garde la trace de ce qui a été dit, et il vous remet sous les yeux les gens qui attendent une réponse. Tout le reste — l'appel, l'écoute, la visite — reste votre métier.",
      "Vous n'avez rien à installer, et rien ne se perd si vous fermez l'onglet : tout est enregistré au moment où vous l'écrivez.",
    ],
  },
  {
    titre: "Votre journée, en quatre gestes",
    illustration: {
      fichier: "fiche-acquereur.webp",
      alt: "La fiche d'un acquéreur : identité, coordonnées, suivi commercial et tâches ouvertes.",
      legende:
        "Le dossier qu'on ouvre avant de composer. Les trois boutons — appeler, écrire, WhatsApp — sont en bas à gauche.",
    },
    objectif: "Savoir quoi faire en arrivant le matin, sans se demander où cliquer.",
    paragraphes: [
      "Le même enchaînement, chaque jour. Si vous ne retenez qu'une chose de cette page, retenez ces quatre gestes.",
    ],
    gestes: [
      "Ouvrez « Mes leads » dans le menu de gauche. Les demandes les plus récentes sont en haut. Ce sont des gens qui ont rempli un formulaire il y a peu : plus vous rappelez tôt, plus vous les trouvez.",
      "Cliquez sur une ligne. Un panneau s'ouvre sur la droite avec ce qu'on sait du projet et l'historique de ce qui a déjà été tenté. Lisez-le avant de composer : rien n'agace plus que de refaire raconter son projet.",
      "Appelez depuis le panneau. Le bouton d'appel et le message WhatsApp sont déjà préparés avec le prénom de la personne et le bien qui l'intéresse.",
      "Enregistrez ce qui s'est passé, et posez la suite. C'est le geste que les gens oublient, et c'est le seul qui compte vraiment : un appel non enregistré est un appel que votre collègue refera demain.",
    ],
  },
  {
    titre: "Enregistrer un échange",
    illustration: {
      fichier: "historique.webp",
      alt: "L'historique d'un dossier : chaque appel, chaque message, avec sa date et son auteur.",
      legende:
        "Ce que vous écrivez devient cette liste. C'est elle que votre collègue lira avant de rappeler.",
    },
    objectif: "Remplir le panneau correctement, en comprenant ce que chaque champ décide.",
    paragraphes: [
      "Un seul bloc à remplir, et il pose deux questions : ce qui vient de se passer, et ce qu'on fait ensuite.",
      "« Ce qui s'est passé » est un fait, pas une intention. Ouvrir WhatsApp ne prouve pas qu'un message est parti, et cliquer sur « Appeler » ne prouve pas qu'on a eu quelqu'un. C'est vous qui confirmez, après coup, ce qui a réellement eu lieu.",
      "« La suite à donner » est la promesse que vous vous faites : un rappel, une visite, une tâche. Posez une date. Un dossier sans suite est un dossier qui disparaît du radar, et c'est exactement comme cela qu'on perd un acheteur sérieux.",
      "Vous pouvez enregistrer un appel sans toucher à l'étape ni à la qualification : elles sont dans l'en-tête du panneau, toujours visibles, jamais exigées. Le CRM ne vous bloquera pas parce qu'un menu est resté vide.",
    ],
  },
  {
    titre: "Dicter la note plutôt que la taper",
    illustration: {
      fichier: "dictee.webp",
      alt: "Les boutons « Dicter » et « Mettre en forme » sous la zone de note, puis le bloc « Prochaine action ».",
      legende:
        "Deux gestes indépendants : on peut dicter sans mettre en forme, et mettre en forme un texte collé sans avoir dicté.",
    },
    objectif:
      "Écrire un compte rendu d'appel à la voix, et le faire mettre au propre, sans rien perdre.",
    paragraphes: [
      "Taper une note en sortant d'un appel est ce qu'on arrête de faire en premier quand la journée est chargée. Le CRM propose donc de la dire. Sous la zone de texte, deux boutons : « Dicter », puis « Mettre en forme ».",
      "Ils sont indépendants. On peut dicter et garder ses mots tels quels. On peut aussi coller le transcript d'un appel et demander la mise en forme sans avoir dicté une syllabe.",
      "La dictée AJOUTE, elle n'écrase jamais. On dicte rarement d'un seul tenant : reprendre la parole complète la note au lieu d'effacer la première moitié.",
      "La mise en forme est réversible. Le texte d'origine reste disponible tant que le panneau est ouvert : si la version remise au propre vous trahit, un bouton rend votre dictée mot pour mot.",
      "Et rien ne part sans vous. Le bouton rend un brouillon dans la même zone de texte ; c'est vous qui relisez et qui enregistrez. Une note que vous n'avez pas relue n'est pas la vôtre.",
    ],
    gestes: [
      "Ouvrez le dossier et cliquez dans la zone de note, sous « Enregistrer un échange ».",
      "Cliquez sur « ● Dicter » et parlez normalement. Le texte s'écrit au fur et à mesure. Rappuyez pour arrêter.",
      "Cliquez sur « Mettre en forme » si vous voulez la version propre. Relisez-la.",
      "Corrigez ce qui doit l'être, puis enregistrez. C'est seulement là que la note existe.",
    ],
  },
  {
    titre: "Les trois mots à ne pas confondre",
    illustration: {
      fichier: "etape-qualification.webp",
      alt: "Le bloc « Suivi commercial » : l'étape de traitement et la qualification, l'une au-dessus de l'autre.",
      legende:
        "Deux menus distincts, sur la même carte. Changer l'un ne touche jamais l'autre.",
    },
    objectif:
      "Distinguer où en est la personne, ce qu'on pense d'elle, et comment l'affaire s'est terminée.",
    paragraphes: [
      "C'est la seule vraie difficulté du CRM, et presque toutes les erreurs viennent de là. Trois questions différentes, trois réponses séparées.",
      "L'ÉTAPE répond à « où en est la conversation ? ». On l'a appelé, il n'a pas répondu, il faut le rappeler. L'étape suit la personne, pas le bien : on appelle quelqu'un une fois, même s'il regarde deux villas.",
      "La QUALIFICATION répond à « que vaut ce projet ? ». C'est votre jugement, après l'avoir eu au téléphone. Elle ne se déduit pas du budget annoncé dans le formulaire : quelqu'un d'injoignable avec un gros budget reste un gros potentiel, et quelqu'un de charmant sans projet reste non qualifié.",
      "L'ISSUE répond à « comment ça s'est terminé ? », et elle appartient à l'affaire, donc au bien. La même personne peut acheter un bien et ne jamais donner suite sur un autre.",
      "Les deux premières sont indépendantes : qualifier quelqu'un ne le déplace pas dans la liste, et le déplacer ne le juge pas. Les mélanger, c'est laisser un dossier écarté dans la file des gens à rappeler.",
    ],
  },
  {
    titre: "Déplacer une carte dans le pipeline",
    illustration: {
      fichier: "pipeline.webp",
      alt: "Le pipeline des acquéreurs, en colonnes, une par étape de traitement.",
      legende:
        "La même liste que la boîte de réception, rangée par étape. Une colonne qui gonfle est un signal.",
    },
    objectif:
      "Lire la même liste autrement, et faire avancer un dossier d'un geste.",
    paragraphes: [
      "La boîte de réception et le pipeline montrent les mêmes personnes. La liste répond à « qui dois-je rappeler maintenant ? ». Le pipeline répond à « où en est tout le monde ? ». On bascule de l'une à l'autre par les deux onglets en haut, « Liste » et « Pipeline ».",
      "Chaque colonne est une étape de traitement, et chaque personne occupe une case, une seule. Déplacer sa carte d'une colonne à l'autre change son étape — exactement comme le menu « Étape » de sa fiche. Deux chemins, un seul réglage.",
      "Le pipeline sert surtout à voir ce qu'une liste cache : une colonne qui gonfle est un signal. Dix dossiers coincés en « À rappeler » veulent dire qu'on appelle moins qu'on ne reçoit.",
      "Déplacer une carte ne juge personne. La qualification, elle, ne bouge pas d'un glissement : elle a son propre menu, sur la fiche.",
    ],
  },
  {
    titre: "Ce que le CRM fait tout seul",
    illustration: {
      fichier: "taches.webp",
      alt: "La liste des tâches, les rappels en retard en tête.",
      legende:
        "Vous ne programmez rien : poser une suite suffit, elle revient ici le jour dit.",
    },
    objectif: "Reconnaître les changements automatiques, pour ne pas les prendre pour un bug.",
    paragraphes: [
      "Certaines choses bougent sans que vous les demandiez, et le panneau vous l'annonce AVANT d'enregistrer, en petit, sous le bloc.",
      "Si vous notez un appel sans réponse ou un message vocal, le CRM propose de lui-même un rappel : la conversation n'a pas eu lieu, elle reste à avoir.",
      "Si vous programmez une visite avec une date, l'étape passe à « Visite planifiée ». Si vous posez un rappel daté sur un dossier encore actif, elle passe à « À rappeler ».",
      "Et si une tâche était en cours sur ce dossier, elle est marquée faite. Le panneau le dit aussi, parce qu'une tâche qui disparaît en silence se lit comme une tâche perdue.",
      "Rien de tout cela n'écrase une décision que vous avez prise vous-même : si vous choisissez l'étape à la main, c'est la vôtre qui gagne.",
    ],
  },
];

/* ===========================================================================
   LES TABLEAUX DE RÉFÉRENCE — dérivés du vocabulaire, jamais recopiés.
   =========================================================================== */

export interface EtapeExpliquee {
  valeur: EtapeAcquereur;
  label: string;
  sens: string;
  /** Hors file active : la personne n'attend plus rien de nous. */
  active: boolean;
  /** On peut encore décrocher le téléphone. */
  appelable: boolean;
  /**
   * LA COULEUR ET L'ICÔNE RÉELLES DE LA PASTILLE, celles du pipeline.
   *
   * Elles ne sont pas de la décoration. La formation montrait les neuf étapes
   * en texte gris, alors que l'écran sur lequel l'arrivant va travailler leur
   * donne à chacune une couleur et un repère. Il apprenait donc une liste de
   * mots, puis découvrait un tableau de couleurs qu'aucune légende ne lui
   * avait présentées. Le tutoriel affiche désormais la pastille telle quelle :
   * on reconnaît la case avant de l'avoir lue.
   */
  couleur: string;
  /** L'encre à poser SUR cette couleur — « mauvais numéro » est noir. */
  encre: string;
  /** Le repère affiché à côté du libellé : la couleur ne porte jamais seule. */
  icone: string;
}

/**
 * Les étapes, telles qu'elles existent dans le CRM, avec le sens déjà écrit
 * pour les infobulles. Dériver plutôt que recopier : une étape renommée se
 * renomme ici aussi.
 */
export const ETAPES_EXPLIQUEES: EtapeExpliquee[] = ETAPES.map((e) => ({
  valeur: e.valeur,
  label: e.label,
  sens: e.sens,
  active: e.active,
  appelable: e.appelable,
  couleur: e.couleur,
  encre: e.encre,
  icone: buyerStageVisual(e.valeur).icon,
}));

/**
 * Les étapes de la FILE ACTIVE, dans l'ordre du parcours — la matière du
 * schéma. Dérivée de `active`, pas d'une seconde liste écrite à la main : une
 * étape qui sort de la file sort du schéma le même jour.
 */
export const PARCOURS_ACTIF: EtapeExpliquee[] = ETAPES_EXPLIQUEES.filter((e) => e.active);

/** Les sorties de file, dans l'ordre du vocabulaire. */
export const SORTIES_DE_FILE: EtapeExpliquee[] = ETAPES_EXPLIQUEES.filter((e) => !e.active);

/**
 * CE QUE CHAQUE QUALIFICATION VEUT DIRE, en une phrase.
 *
 * Les étapes portent déjà leur `sens` dans le vocabulaire ; les qualifications
 * n'ont qu'un libellé, et « Qualifié » contre « Gros potentiel » est exactement
 * ce qu'un arrivant ne devine pas. La glose est donc éditoriale — mais le type
 * `Record<QualificationAcquereur, string>` la rend OBLIGATOIRE : ajouter une
 * qualification au vocabulaire sans l'expliquer ici ne compile pas.
 */
const GLOSE_QUALIFICATION: Record<QualificationAcquereur, string> = {
  a_qualifier:
    "Personne ne s'est encore prononcé. C'est l'état de départ de toute nouvelle demande.",
  qualifie:
    "Le projet tient : budget cohérent, intention réelle, interlocuteur joignable. Ça vaut le temps qu'on y passe.",
  gros_potentiel:
    "Au-dessus du lot — par le budget, la maturité du projet, ou les deux. À traiter en priorité quand la journée est chargée.",
  non_qualifie:
    "Écarté après jugement. La personne sort de votre file de travail, mais garde son étape : si elle revient, on la retrouve où on l'avait laissée.",
};

export interface QualificationExpliquee {
  valeur: QualificationAcquereur;
  label: string;
  /** Ce que ça veut dire, en une phrase. */
  quoi: string;
  motifRequis: boolean;
  /**
   * La couleur de la pastille de qualification. Le CRM la dessine EN CONTOUR,
   * là où l'étape est pleine : c'est ce qui distingue les deux notions d'un
   * coup d'œil, et le tutoriel reprend la même convention.
   */
  couleur: string;
}

export const QUALIFICATIONS_EXPLIQUEES: QualificationExpliquee[] = QUALIFICATIONS.map((q) => ({
  valeur: q.valeur,
  label: q.label,
  quoi: GLOSE_QUALIFICATION[q.valeur],
  motifRequis: q.motifRequis,
  couleur: q.couleur,
}));

export interface ActiviteExpliquee {
  label: string;
  /** Cette activité appelle un rappel : la conversation n'a pas eu lieu. */
  rappelle: boolean;
}

export const ACTIVITES_EXPLIQUEES: ActiviteExpliquee[] = ACTIVITES.map((a) => ({
  label: a.label,
  rappelle: a.rappelle,
}));

/* ===========================================================================
   LES PIÈGES — ce qui a réellement coûté du temps à l'équipe.
   =========================================================================== */

export interface Piege {
  /** L'erreur, telle qu'on la commet. */
  erreur: string;
  /** Ce qu'il faut faire à la place, et pourquoi. */
  aLaPlace: string;
}

/**
 * Chacun de ces pièges correspond à un problème constaté, pas à une crainte
 * théorique : ils sont tirés des décisions inscrites dans `vocabulaire.ts`.
 */
export const PIEGES: Piege[] = [
  {
    erreur: "Classer quelqu'un en « Pas intéressé » parce qu'il ne répond pas au téléphone.",
    aLaPlace:
      "« Pas intéressé » veut dire que la personne a dit non. Sans réponse, c'est « À rappeler ». Un silence n'est pas un refus, et un refus qu'on n'a pas entendu ferme un dossier pour rien.",
  },
  {
    erreur: "Mettre un bon dossier en « Pas intéressé » parce qu'il n'achète pas maintenant.",
    aLaPlace:
      "C'est à ça que sert le « Vivier » : le suivi est en attente, la qualification est conservée, et la personne reste appelable. Un projet à six mois n'est pas un échec.",
  },
  {
    erreur: "Considérer un WhatsApp envoyé comme une conversation engagée.",
    aLaPlace:
      "Un message parti n'est pas une réponse reçue. L'étape n'avance que quand la personne a répondu — sinon le pipeline raconte une discussion qui n'existe pas.",
  },
  {
    erreur: "Écarter un dossier sans écrire pourquoi.",
    aLaPlace:
      "Le motif est obligatoire sur « Non qualifié », et c'est voulu : dans trois mois, « non qualifié » sans motif n'apprend rien à celui qui reprend la fiche.",
  },
  {
    erreur: "Mettre « Mauvais numéro » sur quelqu'un qu'on juge peu sérieux.",
    aLaPlace:
      "« Mauvais numéro » ne porte aucun jugement : il dit que le numéro est faux. Il sort le dossier de la file d'appels, et corriger le numéro le fait revenir. Pour un jugement, c'est la qualification.",
  },
  {
    erreur: "Raccrocher et passer au suivant sans rien noter.",
    aLaPlace:
      "L'appel que vous n'enregistrez pas, un collègue le refera demain — et la personne s'en souviendra. Trente secondes de note valent mieux qu'un deuxième appel.",
  },
];
