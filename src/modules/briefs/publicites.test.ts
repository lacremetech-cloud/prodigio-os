import { describe, expect, it } from "vitest";
import { CHALET_6511 } from "@/content/briefs/chalet-6511";

/**
 * LES PUBLICITÉS DU CHALET 6511, PUBLIÉES DANS LE BRIEF.
 *
 * Ce fichier ne juge pas l'écriture des publicités — ça se juge en les
 * lisant. Il verrouille deux choses qui coûtent cher si elles glissent.
 *
 * 1. LES NEUF INTERDITS. Le dossier porte neuf affirmations qu'on ne dit
 *    jamais en publicité, parce que chacune est fausse, abandonnée, ou se
 *    retourne à la première visite. Un brief se recopie : si l'une entre
 *    ici, elle finit face caméra, puis dans une annonce. On la bloque à la
 *    source plutôt que de compter sur la relecture.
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

describe("les dix-neuf publicités", () => {
  const feuilles = feuillesPublicitaires();

  it("porte les dix-neuf scripts, de S01 à S19", () => {
    const vus = [...feuilles.matchAll(/data-n="(S\d\d)"/g)].map((m) => m[1] ?? "");
    expect(vus).toEqual(
      Array.from({ length: 19 }, (_, i) => `S${String(i + 1).padStart(2, "0")}`),
    );
  });

  it("donne trois accroches et un body dans CHAQUE langue, pour chaque script", () => {
    /* 19 scripts × 2 langues = 38 listes d'accroches et 38 bodies. Un
       compte qui tombe à 37 veut dire qu'un script est muet dans une
       langue, et on ne s'en apercevrait pas le 2 décembre. */
    const listes = [...feuilles.matchAll(/<ol class="hooks">([\s\S]*?)<\/ol>/g)];
    expect(listes).toHaveLength(38);
    for (const liste of listes) {
      expect([...(liste[1] ?? "").matchAll(/<li>/g)]).toHaveLength(3);
    }
    expect([...feuilles.matchAll(/class="bd"/g)]).toHaveLength(38);
    expect([...feuilles.matchAll(/Accroches &middot; fran&ccedil;ais|Accroches &middot; français/g)]).toHaveLength(19);
    expect([...feuilles.matchAll(/Hooks &middot; English/g)]).toHaveLength(19);
  });

  it("répartit seize publicités sur l'ensemble et trois sur Gilda", () => {
    const resumes = [...feuilles.matchAll(/data-n="S\d\d">([^<]*)</g)].map((m) => m[1] ?? "");
    expect(resumes.filter((t) => t.includes("Gilda"))).toHaveLength(3);
    expect(resumes.filter((t) => t.includes("Ensemble"))).toHaveLength(16);
    expect(resumes.filter((t) => t.includes("format court"))).toHaveLength(3);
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
    /* Les deux feuilles ajoutées n'ont aucune raison de toucher à
       l'assistant ni à la porte. Si ce test casse, le portage a débordé. */
    expect(CHALET_6511).toContain('data-route="/briefs/chalet-6511/question"');
    expect(CHALET_6511).toContain('id="bubbtn"');
  });

  it("n'emploie, dans les feuilles ajoutées, que des jetons de couleur déjà définis", () => {
    /* La règle du design system : aucune valeur brute hors du :root. Une
       couleur écrite en dur dans une des deux feuilles vivrait sa vie et
       dériverait du reste du dossier. */
    const feuilles = feuillesPublicitaires();
    expect(feuilles).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(feuilles).not.toMatch(/rgba?\(/i);
  });
});
