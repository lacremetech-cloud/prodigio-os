import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  type BienCompare,
  type LigneCarte,
  ecartsAvecLeBien,
  labelValeur,
  paliersEnClair,
  remplissageEnClair,
  rubriquesDeLaCarte,
} from "./carte-demande";
import { FREINS, estFreinConnu, freinLabel } from "./vocabulaire";

const DOSSIER = join(process.cwd(), "supabase", "migrations");

function toutLeSql(): string {
  return readdirSync(DOSSIER)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(join(DOSSIER, f), "utf8"))
    .join("\n");
}

/** Le corps de la DERNIÈRE définition d'une fonction SQL. */
function corpsSql(nom: string): string {
  let trouve = "";
  for (const fichier of readdirSync(DOSSIER).filter((f) => f.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(DOSSIER, fichier), "utf8");
    const debut = new RegExp(
      `create\\s+or\\s+replace\\s+function\\s+(?:public\\.)?${nom}\\s*\\(`,
      "gi",
    );
    for (let m = debut.exec(sql); m; m = debut.exec(sql)) {
      const as = /\bas\s+(\$\w*\$)/i.exec(sql.slice(m.index));
      if (!as) continue;
      const balise = as[1]!;
      const ouverture = m.index + as.index + as[0].length;
      const fermeture = sql.indexOf(balise, ouverture);
      if (fermeture < 0) continue;
      trouve = sql.slice(ouverture, fermeture);
    }
  }
  return trouve;
}

/** Le périmètre, plus les lignes demandées. */
function lignes(sur: number, ...reste: [string, string, number][]): LigneCarte[] {
  return [
    { rubrique: "perimetre", cle: "dossiers", n: sur, sur },
    ...reste.map(([rubrique, cle, n]) => ({ rubrique, cle, n, sur })),
  ];
}

describe("les freins, écrits une seule fois", () => {
  it("la liste TypeScript est celle de la base, dans le même ordre", () => {
    const corps = corpsSql("crm_freins");
    expect(corps, "crm_freins introuvable").not.toBe("");
    const enBase = [...corps.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(enBase).toEqual(FREINS.map((f) => f.valeur));
  });

  it("la contrainte de table LIT la liste au lieu d’en garder une copie", () => {
    const sql = toutLeSql();
    expect(sql).toContain("buyer_search_criteria_frein_connu");
    expect(sql).toContain("frein = any (public.crm_freins())");
  });

  it("« autre » fait partie de la liste : aucun choix n’est forcé", () => {
    expect(FREINS.map((f) => f.valeur)).toContain("autre");
  });

  it("une valeur inconnue n’est pas repliée sur « Autre »", () => {
    expect(estFreinConnu("budget")).toBe(true);
    expect(estFreinConnu("inexistant")).toBe(false);
    /* Rendre la valeur brute est laid, et c'est le but : un identifiant
       technique à l'écran se remarque. « Autre » le cacherait. */
    expect(freinLabel("inexistant")).toBe("inexistant");
  });
});

describe("la reprise des motifs écrits en clair", () => {
  it("reconnaît les six façons de dire « trop cher »", () => {
    const corps = corpsSql("crm_frein_depuis_motif");
    expect(corps, "crm_frein_depuis_motif introuvable").not.toBe("");
    for (const motif of [
      "budget incompatible",
      "trop cher",
      "trouve le bien trop cher",
      "pas le budget",
      "pas de budget",
    ]) {
      expect(corps, `« ${motif} » manque`).toContain(`when '${motif}' then 'budget'`);
    }
  });

  it("ne devine JAMAIS un motif ambigu", () => {
    const corps = corpsSql("crm_frein_depuis_motif");
    /* « Projet incompatible » : incompatible en budget, en taille, en secteur
       ou en calendrier ? Quatre freins possibles, aucun moyen de choisir. Et
       « Pas intéressé » est une étape, pas une cause. Les voir apparaître ici
       voudrait dire qu'on a commencé à interpréter. */
    expect(corps).not.toContain("projet incompatible");
    expect(corps).not.toContain("'pas intéressé'");
    expect(corps).not.toContain("andorre");
  });

  it("ne rend que des freins connus", () => {
    const corps = corpsSql("crm_frein_depuis_motif");
    const rendus = [...corps.matchAll(/then\s+'([a-z_]+)'/g)].map((m) => m[1]!);
    expect(rendus.length).toBeGreaterThan(0);
    for (const f of rendus) {
      expect(estFreinConnu(f), `« ${f} » n’est pas un frein connu`).toBe(true);
    }
  });

  it("la reprise est un essai à blanc par défaut et ne crée aucune fiche", () => {
    const corps = corpsSql("crm_reprise_freins");
    expect(corps, "crm_reprise_freins introuvable").not.toBe("");
    expect(corps).toContain("essai_a_blanc");
    /* Rejouable : l'écriture ne touche que les freins encore nuls, donc une
       correction humaine survit à un second passage. */
    expect(corps).toContain("c.frein is null");
    /* Elle ne doit pas inventer de fiche de recherche pour y poser un frein
       déduit : seules les fiches existantes sont corrigées. */
    expect(corps).not.toMatch(/insert\s+into\s+public\.buyer_search_criteria/i);
  });

  it("la reprise n’écrit aucune provenance : personne n’a « dit » ce frein", () => {
    const corps = corpsSql("crm_reprise_freins");
    expect(corps).not.toMatch(/insert\s+into\s+public\.buyer_criteria_sources/i);
    /* Mais elle laisse une trace : le frein alimentera un rapport qui oriente
       des décisions de prix. */
    expect(corps).toContain("audit_events");
  });
});

describe("la carte de la demande : des comptes à un écran", () => {
  it("rend les rubriques dans l’ordre de lecture, pas dans l’ordre alphabétique", () => {
    const r = rubriquesDeLaCarte(lignes(10));
    const ordre = r.map((x) => x.cle);
    expect(ordre.indexOf("budget_declare")).toBeLessThan(ordre.indexOf("secteur"));
    expect(ordre.indexOf("secteur")).toBeLessThan(ordre.indexOf("frein"));
    /* L'état du pipeline vient en dernier : il sert à relire les freins. */
    expect(ordre[ordre.length - 1]).toBe("qualification");
  });

  it("garde une rubrique vide, et le dit", () => {
    const r = rubriquesDeLaCarte(lignes(400));
    const chambres = r.find((x) => x.cle === "chambres")!;
    expect(chambres.valeurs).toEqual([]);
    expect(chambres.renseignes).toBe(0);
    expect(chambres.sur).toBe(400);
    expect(remplissageEnClair(chambres)).toBe("Personne n’a encore répondu, sur 400 dossiers");
  });

  it("calcule la part sur le périmètre, pas sur les dossiers renseignés", () => {
    /* Le piège : 60 freins sur 400 dossiers, c'est 15 % du périmètre. Diviser
       par la somme des freins donnerait 100 % et ferait croire que tout le
       monde bloque. */
    const r = rubriquesDeLaCarte(
      lignes(400, ["frein", "budget", 40], ["frein", "ailleurs", 20]),
    );
    const frein = r.find((x) => x.cle === "frein")!;
    expect(frein.renseignes).toBe(60);
    expect(frein.valeurs[0]!.part).toBeCloseTo(0.1, 6);
    expect(remplissageEnClair(frein)).toBe("60 dossiers renseignés sur 400");
  });

  it("ne prétend à aucun taux sur une rubrique à valeurs multiples", () => {
    /* 300 + 250 zones sur 400 dossiers : la somme dépasse le périmètre, parce
       qu'une personne cite plusieurs zones. Un « taux de remplissage » calculé
       dessus annoncerait 137 %. */
    const r = rubriquesDeLaCarte(
      lignes(400, ["secteur", "cassis", 300], ["secteur", "la ciotat", 250]),
    );
    const secteur = r.find((x) => x.cle === "secteur")!;
    expect(secteur.exclusive).toBe(false);
    expect(secteur.renseignes).toBe(300);
    expect(remplissageEnClair(secteur)).toBe("Cité par 300 dossiers au plus, sur 400");
  });

  it("trie par nombre décroissant, puis par libellé", () => {
    const r = rubriquesDeLaCarte(
      lignes(
        100,
        ["frein", "ailleurs", 5],
        ["frein", "budget", 30],
        ["frein", "deja_achete", 5],
      ),
    );
    const frein = r.find((x) => x.cle === "frein")!;
    expect(frein.valeurs.map((v) => v.cle)).toEqual(["budget", "deja_achete", "ailleurs"]);
  });

  it("plafonne les longues listes et compte ce qui reste", () => {
    const zones: [string, string, number][] = Array.from({ length: 20 }, (_, i) => [
      "secteur",
      `zone-${String(i).padStart(2, "0")}`,
      100 - i,
    ]);
    const r = rubriquesDeLaCarte(lignes(500, ...zones));
    const secteur = r.find((x) => x.cle === "secteur")!;
    expect(secteur.valeurs).toHaveLength(12);
    expect(secteur.reste).toBe(8);
    /* Ce sont les PLUS CITÉES qui restent, pas les douze premières venues. */
    expect(secteur.valeurs[0]!.cle).toBe("zone-00");
  });

  it("ignore les lignes à zéro et les clés nulles", () => {
    const brut: LigneCarte[] = [
      { rubrique: "perimetre", cle: "dossiers", n: 50, sur: 50 },
      { rubrique: "frein", cle: "budget", n: 0, sur: 50 },
      { rubrique: "frein", cle: null, n: 7, sur: 50 },
    ];
    const frein = rubriquesDeLaCarte(brut).find((x) => x.cle === "frein")!;
    expect(frein.valeurs).toEqual([]);
  });

  it("tient debout sur un périmètre vide, sans diviser par zéro", () => {
    const r = rubriquesDeLaCarte(lignes(0, ["frein", "budget", 0]));
    const frein = r.find((x) => x.cle === "frein")!;
    expect(frein.sur).toBe(0);
    expect(frein.valeurs).toEqual([]);
    expect(remplissageEnClair(frein)).toBe("Aucun dossier dans ce périmètre");
  });
});

describe("les libellés viennent du vocabulaire, jamais du SQL", () => {
  it("traduit chaque rubrique avec la liste qui lui appartient", () => {
    expect(labelValeur("budget_declare", "500k_1m")).toBe("500 000 € – 1 M€");
    expect(labelValeur("horizon", "moins_3_mois")).toBe("Moins de 3 mois");
    expect(labelValeur("projet", "residence_secondaire")).toBe("Résidence secondaire");
    expect(labelValeur("financement", "fonds_propres")).toBe("Fonds disponibles");
    expect(labelValeur("frein", "budget")).toBe("Budget trop juste");
    expect(labelValeur("etape", "a_rappeler")).toBe("À rappeler");
    expect(labelValeur("qualification", "gros_potentiel")).toBe("Gros potentiel");
  });

  it("met une majuscule aux zones, qui sont stockées en minuscules", () => {
    expect(labelValeur("secteur", "les deux alpes")).toBe("Les deux alpes");
    expect(labelValeur("secteur_exclu", "cassis")).toBe("Cassis");
  });

  it("dit les minimums comme des minimums, pas comme des valeurs exactes", () => {
    expect(labelValeur("chambres", "1")).toBe("1 chambre et plus");
    expect(labelValeur("chambres", "3")).toBe("3 chambres et plus");
    expect(labelValeur("surface", "150")).toBe("150 m² et plus");
  });

  it("écrit les paliers de budget en court", () => {
    /* `Intl` sépare les milliers par une espace insécable étroite, pas par une
       espace ordinaire. Comparer le caractère exact ferait dépendre le test de
       la version d'ICU du runtime : on normalise. */
    const sansEspaces = (t: string) => t.replace(/\s/gu, " ");
    expect(sansEspaces(paliersEnClair(750_000))).toBe("750 000 € et plus");
    expect(paliersEnClair(1_000_000)).toBe("1 M€ et plus");
    expect(paliersEnClair(1_250_000)).toBe("1,25 M€ et plus");
    expect(labelValeur("budget_affine", "2000000")).toBe("2 M€ et plus");
  });

  it("rend une clé inconnue telle quelle", () => {
    expect(labelValeur("horizon", "dans_dix_ans")).toBe("dans_dix_ans");
    expect(labelValeur("rubrique_inventee", "truc")).toBe("truc");
  });
});

describe("confronter la demande au bien", () => {
  const bien: BienCompare = {
    bedrooms: 2,
    surfaceM2: 80,
    propertyType: "appartement",
    ville: "Les Deux Alpes",
  };

  it("ne dit rien sans bien", () => {
    const r = rubriquesDeLaCarte(lignes(100, ["chambres", "3", 60]));
    expect(ecartsAvecLeBien(null, r)).toEqual([]);
  });

  it("ne dit rien quand le bien n’a pas la donnée", () => {
    const r = rubriquesDeLaCarte(lignes(100, ["chambres", "3", 60]));
    const sansChambres: BienCompare = { ...bien, bedrooms: null };
    expect(ecartsAvecLeBien(sansChambres, r).filter((e) => e.demande.includes("chambre"))).toEqual(
      [],
    );
  });

  it("ne dit rien quand personne n’a répondu", () => {
    const r = rubriquesDeLaCarte(lignes(100));
    expect(ecartsAvecLeBien(bien, r)).toEqual([]);
  });

  it("signale un manque quand le bien est sous la demande", () => {
    const r = rubriquesDeLaCarte(lignes(100, ["chambres", "3", 62]));
    const e = ecartsAvecLeBien(bien, r);
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({
      demande: "3 chambres et plus",
      offre: "2 chambres",
      n: 62,
      manque: true,
    });
  });

  it("ne crie pas au manque quand le bien suffit", () => {
    const r = rubriquesDeLaCarte(lignes(100, ["chambres", "2", 30]));
    expect(ecartsAvecLeBien(bien, r)[0]!.manque).toBe(false);
  });

  it("met les manques en premier, puis les plus nombreux", () => {
    const r = rubriquesDeLaCarte(
      lignes(100, ["chambres", "2", 50], ["chambres", "4", 10], ["chambres", "3", 20]),
    );
    const e = ecartsAvecLeBien(bien, r);
    expect(e.map((x) => [x.demande, x.manque])).toEqual([
      ["3 chambres et plus", true],
      ["4 chambres et plus", true],
      ["2 chambres et plus", false],
    ]);
  });

  it("signale la ville du bien quand elle est explicitement écartée", () => {
    const r = rubriquesDeLaCarte(lignes(100, ["secteur_exclu", "les deux alpes", 9]));
    const e = ecartsAvecLeBien(bien, r);
    expect(e).toHaveLength(1);
    expect(e[0]!.demande).toBe("Écartent Les deux alpes");
    expect(e[0]!.manque).toBe(true);
  });

  it("ne commente pas une ville simplement recherchée", () => {
    /* « 58 personnes cherchent Les Deux Alpes et le bien y est » n'apprend
       rien : la zone a été déduite du bien cliqué sur l'essentiel des
       dossiers. Le confirmer donnerait une fausse impression de signal. */
    const r = rubriquesDeLaCarte(lignes(100, ["secteur", "les deux alpes", 58]));
    expect(ecartsAvecLeBien(bien, r)).toEqual([]);
  });
});

/**
 * ÉCARTER UN DOSSIER REMPLIT LE FREIN TOUT SEUL.
 *
 * Le panneau de traitement n'a pas gagné de champ : le motif qu'on y choisit
 * déjà se traduit en frein quand son sens est certain. Ces tests protègent les
 * trois précautions de cette traduction, parce que chacune, si elle sautait,
 * produirait des chiffres faux sans faire échouer quoi que ce soit.
 */
describe("le motif d'écartement laisse un mot qui se compte", () => {
  const corps = () => corpsSql("crm_buyer_enregistrer");

  it("ne traduit le motif que sur un dossier écarté", () => {
    expect(corps()).toContain("if v_qualif = 'non_qualifie' then");
    expect(corps()).toContain("public.crm_frein_depuis_motif(p_qualification_reason)");
  });

  it("ne remplace jamais un frein déjà posé", () => {
    /* Ce qu'un humain a dit au téléphone vaut mieux qu'une déduction faite
       depuis une liste de quatre motifs. Sans ce garde-fou, écarter un dossier
       écraserait « Doit vendre avant » par « budget ». */
    const update = corps().slice(corps().indexOf("update public.buyer_search_criteria"));
    expect(update).toContain("and frein is null");
  });

  it("crée la fiche de recherche si elle manque, mais vide", () => {
    expect(corps()).toContain("on conflict (buyer_profile_id) do nothing");
  });

  it("garde la signature à treize paramètres, sans nouvelle surcharge", () => {
    /* Une troisième surcharge rendrait la résolution PostgREST fragile pour un
       gain nul : le motif est déjà là, dans `p_qualification_reason`. */
    const sql = toutLeSql();
    const i = sql.lastIndexOf("create or replace function public.crm_buyer_enregistrer");
    const signature = sql.slice(i, sql.indexOf(")", i));
    expect(signature).not.toContain("p_frein");
    expect(signature.split("p_").length - 1).toBe(13);
  });
});

describe("le rapport ne compte que ce que l’appelant a le droit de voir", () => {
  it("la fonction SQL délègue le périmètre à la RLS", () => {
    const sql = toutLeSql();
    const i = sql.lastIndexOf("create or replace function public.crm_carte_demande");
    expect(i).toBeGreaterThan(-1);
    const definition = sql.slice(i, i + 2000);
    /* `security invoker` : chacun ne compte que ses dossiers, sans un seul
       test de droits écrit à la main — donc sans aucun à oublier. Un
       `security definer` aurait exigé de réimplémenter le périmètre, et c'est
       la faute par laquelle les rapports fuient. */
    expect(definition).toContain("security invoker");
    expect(definition).not.toContain("security definer");
  });

  it("anon n’exécute pas le rapport", () => {
    const sql = toutLeSql();
    expect(sql).toContain(
      "revoke all on function public.crm_carte_demande(uuid, date, date) from anon;",
    );
    expect(sql).toContain(
      "grant execute on function public.crm_carte_demande(uuid, date, date) to authenticated;",
    );
  });

  it("la reprise reste réservée au service_role", () => {
    const sql = toutLeSql();
    expect(sql).toContain(
      "revoke all on function public.crm_reprise_freins(boolean) from authenticated;",
    );
    expect(sql).toContain(
      "grant execute on function public.crm_reprise_freins(boolean) to service_role;",
    );
  });

  it("le rapport ne lit aucune colonne de contact", () => {
    const sql = toutLeSql();
    const i = sql.lastIndexOf("create or replace function public.crm_carte_demande");
    const definition = sql.slice(i, sql.indexOf("$fn$;", i));
    for (const interdit of ["contact_phone", "contact_email", "contact_last_name", "contacts"]) {
      expect(definition, `le rapport touche à « ${interdit} »`).not.toContain(interdit);
    }
  });
});
