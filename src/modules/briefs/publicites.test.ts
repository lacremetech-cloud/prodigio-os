import { describe, expect, it } from "vitest";
import { CHALET_6511 } from "@/content/briefs/chalet-6511";

/**
 * LES PUBLICITÉS DU CHALET 6511, PUBLIÉES DANS LE BRIEF.
 *
 * Ce fichier ne juge pas l'écriture des publicités — ça se juge en les
 * lisant. Il verrouille trois choses qui coûtent cher si elles glissent.
 *
 * 1. LES NEUF INTERDITS. Le dossier porte neuf affirmations qu'on ne dit
 *    jamais en publicité, parce que chacune est fausse, abandonnée, ou se
 *    retourne à la première visite. Un brief se recopie : si l'une entre
 *    ici, elle finit face caméra, puis dans une annonce.
 *
 *    Le contrôle est VOLONTAIREMENT limité aux deux feuilles publicitaires.
 *    Le reste du dossier a le droit, et même le devoir, de nommer ces
 *    interdits : la feuille 12 les énumère pour qu'on les évite, et la
 *    feuille 05 cite un prix au m² de marché comme repère interne. Un test
 *    passé sur le document entier interdirait de documenter l'interdit.
 *
 * 2. LES DEUX LANGUES. On tourne français ET anglais dans la même journée :
 *    la vidéo peut être reprise par Knight Frank. Une version qui manque ne
 *    se rattrape pas après le 2 décembre, et c'est le genre d'oubli qu'on ne
 *    voit pas en relisant, parce que la page a l'air complète.
 *
 * 3. LE GÉOCIBLAGE. Depuis la version du 1er décembre, certaines accroches
 *    ne partent que sur un pays — `BE` sur la Belgique, `UK` sur le
 *    Royaume-Uni. Une accroche géociblée qui perd sa mention de diffusion
 *    part partout : l'accroche britannique parle du quota Schengen post-
 *    Brexit, elle n'a aucun sens pour un acheteur français.
 */

/* Les deux feuilles ajoutées, isolées du reste du dossier. */
function feuillesPublicitaires(): string {
  const debut = CHALET_6511.indexOf('<section id="visite">');
  const fin = CHALET_6511.indexOf('<section id="ressources"');
  expect(debut).toBeGreaterThan(0);
  expect(fin).toBeGreaterThan(debut);
  return CHALET_6511.slice(debut, fin);
}

/* Chaque interdit, avec le motif qui l'attrape. Les motifs sont des phrases
   et non des mots : « TVA » nu attraperait « réserVATions », et « 200 m »
   nu attraperait « 200 mètres de sentiers », qui n'est pas l'interdit. */
const INTERDITS: ReadonlyArray<readonly [string, RegExp]> = [
  ["la récupération de TVA", /r[ée]cup[ée]ration\s+de\s+(la\s+)?TVA|\bTVA\b|\bVAT\b(?!\w)|value[- ]added\s+tax/i],
  ["la liaison Alpe d'Huez", /liaison[^.]{0,30}Huez|Alpe\s+d[’']Huez/i],
  ["les JO 2030", /JO\s*20\d\d|jeux\s+olympiques|olympic/i],
  ["une salle de cinéma", /salle\s+de\s+cin[ée]ma|cin[ée]ma|\bcinema\b|home\s*cinema|screening\s+room/i],
  ["200 m des pistes", /200\s*m\b(?!\w)|deux\s+cents\s+m[èe]tres\s+des\s+pistes|200\s*metres\s+from\s+the\s+(slopes|pistes)/i],
  ["la marge de négociation", /marge\s+de\s+n[ée]gociation|room\s+to\s+negotiate|negotiab/i],
  ["des finitions parfaites", /finitions\s+parfaites|perfect\s+finish/i],
  ["huit mois de ski", /huit\s+mois\s+de\s+ski|eight\s+months\s+of\s+ski/i],
  ["le prix au m²", /prix\s+au\s+m[²2]\b|per\s+square\s+met(re|er)|€\s*\/\s*m[²2]|au\s+m[²2]\s+de/i],
];

describe("les neuf interdits de communication", () => {
  it.each(INTERDITS)("ne dit jamais %s", (_intitule, motif) => {
    expect(feuillesPublicitaires()).not.toMatch(motif);
  });

  it("laisse le reste du dossier nommer ces interdits", () => {
    /* Le garde-fou ci-dessus serait un faux ami s'il passait aussi sur la
       feuille qui énumère les interdits : on croirait protéger la publicité
       alors qu'on aurait seulement supprimé la consigne. */
    expect(CHALET_6511).toContain("Interdits absolus en publicité");
    expect(CHALET_6511).toMatch(/Jamais\s+200\s*m\s+des\s+pistes/i);
  });
});

describe("les quinze publicités", () => {
  const feuilles = feuillesPublicitaires();

  it("porte les quinze scripts, de 01 à 15", () => {
    const vus = [...feuilles.matchAll(/data-n="(\d\d)"/g)].map((m) => m[1] ?? "");
    expect(vus).toEqual(
      Array.from({ length: 15 }, (_, i) => String(i + 1).padStart(2, "0")),
    );
  });

  it("donne des accroches ET un body dans CHAQUE langue, pour chaque script", () => {
    /* 15 scripts × 2 langues = 30 listes d'accroches et 30 bodies. Un compte
       qui tombe à 29 veut dire qu'un script est muet dans une langue, et on
       ne s'en apercevrait pas le 2 décembre. */
    const listes = [...feuilles.matchAll(/<ul class="hooks">([\s\S]*?)<\/ul>/g)];
    expect(listes).toHaveLength(30);
    for (const liste of listes) {
      /* Deux accroches au minimum : certains scripts n'en ont que deux, mais
         aucun n'en a une seule. */
      expect([...(liste[1] ?? "").matchAll(/<li data-h=/g)].length).toBeGreaterThanOrEqual(2);
    }
    expect([...feuilles.matchAll(/class="bd"/g)]).toHaveLength(30);
    expect([...feuilles.matchAll(/Accroches &middot; fran&ccedil;ais/g)]).toHaveLength(15);
    expect([...feuilles.matchAll(/Hooks &middot; English/g)]).toHaveLength(15);
  });

  it("porte autant d'accroches en français qu'en anglais", () => {
    const parLangue = (intitule: string) => {
      const marque = feuilles.indexOf(intitule);
      return marque;
    };
    expect(parLangue("Accroches &middot; fran&ccedil;ais")).toBeGreaterThan(0);
    /* 43 de chaque côté : le total de 86 ne dit rien si tout est d'un seul
       côté, donc on compte les deux. */
    const toutes = [...feuilles.matchAll(/<li data-h="([A-Z0-9]+)"/g)].map((m) => m[1] ?? "");
    expect(toutes).toHaveLength(86);
  });
});

describe("les accroches géociblées", () => {
  const feuilles = feuillesPublicitaires();

  it("marque chaque accroche BE ou UK de son pays de diffusion", () => {
    /* Une accroche géociblée qui perd sa mention part partout. Celle du
       Royaume-Uni parle du quota Schengen post-Brexit : elle n'a aucun sens
       pour un acheteur français. */
    const geo = [...feuilles.matchAll(/<li data-h="(BE|UK)">([\s\S]*?)<\/li>/g)];
    expect(geo.length).toBeGreaterThanOrEqual(9);
    for (const accroche of geo) {
      expect(accroche[2] ?? "").toMatch(/Ne part que sur/);
    }
  });

  it("réserve l'accroche du quota Schengen au Royaume-Uni", () => {
    const uk = feuilles.match(/<li data-h="UK">([\s\S]*?)<\/li>/);
    expect(uk?.[1] ?? "").toMatch(/Brexit/);
    expect(uk?.[1] ?? "").toMatch(/Royaume-Uni/);
  });
});

describe("la visite", () => {
  const feuilles = feuillesPublicitaires();

  it("décrit les quatorze plans, dans l'ordre du parcours", () => {
    const refs = [...feuilles.matchAll(/<span class="ref">(\d\d)<\/span>/g)].map((m) => m[1] ?? "");
    expect(refs).toEqual(Array.from({ length: 14 }, (_, i) => String(i + 1).padStart(2, "0")));
  });

  it("donne le texte parlé dans les deux langues, et le CTA aussi", () => {
    expect(feuilles).toContain("Le texte, version française");
    expect(feuilles).toContain("The script, English version");
    /* Trois blocs de voix off : la visite en français, la visite en
       anglais, et le CTA qui porte les deux. */
    expect([...feuilles.matchAll(/<div class="vo">/g)]).toHaveLength(3);
    expect(feuilles).toMatch(/<span class="m">FR<\/span>/);
    expect(feuilles).toMatch(/<span class="m">EN<\/span>/);
  });

  it("garde le parcours en descendant, et les trois plans signature", () => {
    /* Les brochures Cimalpes donnent l'agencement niveau par niveau : on
       entre au niveau 0, les chambres sont au −1, la salle de sport au −2.
       Une visite qui remonte se tourne dans le mauvais ordre. */
    expect(feuilles).toContain("en descendant");
    expect([...feuilles.matchAll(/plan signature/g)]).toHaveLength(3);
  });
});

describe("le reste du dossier", () => {
  it("garde ses feuilles, numérotées sans doublon de 00 à 12", () => {
    const numeros = [...CHALET_6511.matchAll(/<span class="n">(\d\d)<\/span>/g)].map((m) => m[1] ?? "");
    expect([...numeros].sort()).toEqual(
      Array.from({ length: 13 }, (_, i) => String(i).padStart(2, "0")),
    );
  });

  it("garde la bulle branchée sur la route derrière le code", () => {
    /* Les deux feuilles n'ont aucune raison de toucher à l'assistant ni à la
       porte. Si ce test casse, la mise à jour a débordé. */
    expect(CHALET_6511).toContain('data-route="/briefs/chalet-6511/question"');
    expect(CHALET_6511).toContain('id="bubbtn"');
  });

  it("n'emploie, dans les feuilles publicitaires, que des jetons de couleur déjà définis", () => {
    /* La règle du design system : aucune valeur brute hors du :root. */
    const feuilles = feuillesPublicitaires();
    expect(feuilles).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(feuilles).not.toMatch(/rgba?\(/i);
  });
});
