import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  ANTICIPATION_DATE_CIBLE_MOIS,
  BUDGET_SOURCES,
  CANAUX,
  CHAMPS_FICHE,
  CHAMPS_PATCH,
  FAMILLES_TAG,
  LONGUEURS_MAX,
  HORIZON_LABELS,
  HORIZON_TRANCHES,
  MOIS_DEBUT_TRANCHE,
  NEUF_OU_ANCIEN,
  ORIGINES,
  USAGES,
  ceQuiManque,
  decalerMois,
  echeanceReveil,
  origineFiable,
  slugCritere,
  trancheDepuisFunnel,
} from "./fiche-recherche";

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

/**
 * La DERNIÈRE définition d'une contrainte `check`, telle qu'écrite en clair.
 *
 * Deux formes coexistent dans les migrations : `add constraint … check (…)`
 * posé après coup, et `constraint … check (…)` écrit dans le `create table`.
 * Les deux comptent, et le corps d'une contrainte contient lui-même des
 * parenthèses (`champ in (…)`) : on lit donc jusqu'à la parenthèse ÉQUILIBRÉE,
 * pas jusqu'à la première fermante.
 */
function contrainteSql(nom: string): string {
  const sql = toutLeSql();
  const motif = new RegExp(`constraint\\s+${nom}\\s+check\\s*\\(`, "gi");
  let trouve = "";
  for (let m = motif.exec(sql); m; m = motif.exec(sql)) {
    let profondeur = 1;
    let i = m.index + m[0].length;
    while (i < sql.length && profondeur > 0) {
      if (sql[i] === "(") profondeur += 1;
      else if (sql[i] === ")") profondeur -= 1;
      i += 1;
    }
    trouve = sql.slice(m.index + m[0].length, i - 1);
  }
  return trouve;
}

describe("les vocabulaires, écrits une seule fois", () => {
  it("les tranches d’horizon sont les mêmes en base, dans le même ordre", () => {
    const corps = corpsSql("crm_horizon_tranches");
    expect(corps, "crm_horizon_tranches introuvable").not.toBe("");
    const enBase = [...corps.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
    expect(enBase).toEqual([...HORIZON_TRANCHES]);
  });

  it("la contrainte de la table accepte exactement ces tranches", () => {
    const contrainte = contrainteSql("buyer_search_criteria_horizon_tranche_check");
    expect(contrainte, "contrainte d’horizon introuvable").not.toBe("");
    for (const tranche of HORIZON_TRANCHES) {
      expect(contrainte, `« ${tranche} » manque dans la contrainte`).toContain(`'${tranche}'`);
    }
  });

  it("les groupes de champs sont les mêmes en base, dans le même ordre", () => {
    const corps = corpsSql("crm_criteres_champs");
    expect(corps, "crm_criteres_champs introuvable").not.toBe("");
    const enBase = [...corps.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(enBase).toEqual([...CHAMPS_FICHE]);
  });

  /*
    La contrainte de provenance gardait une COPIE de la liste des champs. Le
    jour où « frein » est entré dans `crm_criteres_champs()`, l'écriture du
    champ a été ouverte mais sa provenance serait restée refusée : la copie
    n'avait pas suivi. Elle a donc été supprimée — la contrainte lit la
    fonction. Ce test garde la délégation, et interdit qu'une liste en dur
    revienne s'y installer.
  */
  it("la table de provenance LIT la liste des champs au lieu d’en garder une copie", () => {
    const contrainte = contrainteSql("buyer_criteria_sources_champ_check");
    expect(contrainte, "contrainte des champs introuvable").not.toBe("");
    expect(contrainte).toContain("crm_criteres_champs()");
    expect(
      contrainte,
      "une liste de champs en dur est réapparue dans la contrainte",
    ).not.toMatch(/'[a-z_]+'/);
  });

  it("la liste des origines est LUE par la contrainte, et non recopiée", () => {
    /* Elle était en dur ici, comme la liste des champs l'était avant elle.
       `appel_assiste`, la cinquième origine, a fait pencher la balance : deux
       copies d'une même liste finissent toujours par diverger, et la première
       divergence a failli faire échouer l'enregistrement du frein. */
    const contrainte = contrainteSql("buyer_criteria_sources_origine_check");
    expect(contrainte, "contrainte des origines introuvable").not.toBe("");
    expect(contrainte).toContain("crm_criteres_origines()");
    expect(contrainte, "une liste d'origines en dur est réapparue").not.toMatch(/'[a-z_]+'/);
    /* La fonction, elle, porte bien les cinq valeurs du code. */
    const fonction = corpsSql("crm_criteres_origines");
    for (const origine of ORIGINES) {
      expect(fonction, `origine « ${origine} » absente de la base`).toContain(`'${origine}'`);
    }
  });

  it("les usages, le neuf, les sources de budget, les canaux et les familles sont contraints en base", () => {
    const sql = toutLeSql();
    for (const usage of USAGES) {
      expect(contrainteSql("buyer_search_criteria_project_nature_check")).toContain(`'${usage}'`);
    }
    for (const valeur of NEUF_OU_ANCIEN) {
      expect(contrainteSql("buyer_search_criteria_neuf_ou_ancien_check")).toContain(`'${valeur}'`);
    }
    for (const source of BUDGET_SOURCES) {
      expect(contrainteSql("buyer_search_criteria_budget_source_check")).toContain(`'${source}'`);
    }
    for (const canal of CANAUX) {
      expect(contrainteSql("buyer_search_criteria_canal_prefere_check")).toContain(`'${canal}'`);
    }
    /* La liste des familles vit dans la création de table, pas dans un
       `add constraint` : on la cherche donc dans le SQL entier. */
    for (const famille of FAMILLES_TAG) {
      expect(sql, `famille « ${famille} » absente du schéma`).toContain(`'${famille}'`);
    }
  });

  it("chaque tranche a un libellé lisible et un début de fenêtre", () => {
    for (const tranche of HORIZON_TRANCHES) {
      expect(HORIZON_LABELS[tranche]).toBeTruthy();
      expect(Number.isFinite(MOIS_DEBUT_TRANCHE[tranche])).toBe(true);
    }
  });
});

describe("l’échéance de réveil, calculée pareil des deux côtés", () => {
  it("le barème des tranches est celui de la base", () => {
    const corps = corpsSql("crm_reveil_echeance");
    expect(corps, "crm_reveil_echeance introuvable").not.toBe("");
    for (const tranche of HORIZON_TRANCHES) {
      const m = new RegExp(`when\\s+'${tranche}'\\s+then\\s+(\\d+)`, "i").exec(corps);
      expect(m, `le début de « ${tranche} » manque en base`).not.toBeNull();
      expect(Number.parseInt(m![1]!, 10)).toBe(MOIS_DEBUT_TRANCHE[tranche]);
    }
  });

  it("l’anticipation sur une date cible est la même en base", () => {
    const corps = corpsSql("crm_reveil_echeance");
    expect(corps).toContain(`interval '${ANTICIPATION_DATE_CIBLE_MOIS} months'`);
  });

  it("on rappelle à l’ouverture de la fenêtre, pas à sa fermeture", () => {
    // « Six à douze mois » dit le 16 décembre : on rappelle en juin, pas dans un an.
    expect(echeanceReveil("6_12_mois", "2026-12-16", null)).toBe("2027-06-16");
    expect(echeanceReveil("moins_3_mois", "2026-12-16", null)).toBe("2026-12-16");
    expect(echeanceReveil("plus_24_mois", "2026-12-16", null)).toBe("2028-12-16");
  });

  it("une date cible l’emporte, trois mois avant", () => {
    expect(echeanceReveil("plus_24_mois", "2026-12-16", "2027-07-01")).toBe("2027-04-01");
  });

  it("une date cible proche ne renvoie jamais dans le passé", () => {
    expect(echeanceReveil(null, "2026-12-16", "2027-01-10")).toBe("2026-12-16");
  });

  it("sans horizon, aucune échéance inventée", () => {
    expect(echeanceReveil(null, "2026-12-16", null)).toBeNull();
    expect(echeanceReveil("3_6_mois", null, null)).toBeNull();
    expect(echeanceReveil("inconnue", "2026-12-16", null)).toBeNull();
  });

  it("le jour est raboté comme en SQL et non reporté au mois suivant", () => {
    // PostgreSQL : 31 janvier + 1 mois = 28 février. JavaScript naïf : 3 mars.
    expect(decalerMois("2026-01-31", 1)).toBe("2026-02-28");
    expect(decalerMois("2026-01-31", 3)).toBe("2026-04-30");
    expect(decalerMois("2028-01-31", 1)).toBe("2028-02-29");
    expect(decalerMois("2026-03-31", -1)).toBe("2026-02-28");
    expect(decalerMois("2026-01-15", -1)).toBe("2025-12-15");
  });
});

describe("la réponse du formulaire traduite en tranche", () => {
  it("« dès que possible » et « sous trois mois » ouvrent la fenêtre tout de suite", () => {
    expect(trancheDepuisFunnel("immediat")).toBe("moins_3_mois");
    expect(trancheDepuisFunnel("trois_mois")).toBe("moins_3_mois");
  });

  it("« sous six mois » devient trois à six mois", () => {
    expect(trancheDepuisFunnel("six_mois")).toBe("3_6_mois");
  });

  it("« en réflexion » ne donne RIEN : on ne devine pas un horizon", () => {
    expect(trancheDepuisFunnel("en_reflexion")).toBeNull();
    expect(trancheDepuisFunnel(null)).toBeNull();
    expect(trancheDepuisFunnel("autre_chose")).toBeNull();
  });

  it("la base déduit la même chose que l’écran", () => {
    const corps = corpsSql("crm_reprise_fiche_de_recherche");
    expect(corps, "fonction de reprise introuvable").not.toBe("");
    for (const [declare, attendu] of [
      ["immediat", "moins_3_mois"],
      ["trois_mois", "moins_3_mois"],
      ["six_mois", "3_6_mois"],
    ] as const) {
      expect(trancheDepuisFunnel(declare)).toBe(attendu);
      expect(corps).toContain(`when '${declare}' then '${attendu}'`);
    }
    expect(corps, "« en réflexion » ne doit recevoir aucune tranche").not.toContain(
      "'en_reflexion' then",
    );
  });
});

describe("ce sur quoi on peut s’appuyer pour proposer un bien", () => {
  it("une zone déduite du bien cliqué n’est pas une zone recherchée", () => {
    expect(origineFiable("bien_clique")).toBe(false);
    expect(origineFiable("ia")).toBe(false);
    expect(origineFiable("formulaire")).toBe(true);
    expect(origineFiable("appel")).toBe(true);
    expect(origineFiable(null)).toBe(false);
  });

  it("la base interdit qu’une valeur déduite se dise validée", () => {
    const contrainte = contrainteSql("buyer_criteria_sources_deduit_non_valide");
    expect(contrainte, "la contrainte manque").not.toBe("");
    /* La règle est écrite une seule fois, dans `crm_origine_se_valide()`, que
       lisent la contrainte ET la fonction d'enregistrement. Avant, cette
       dernière testait « = 'ia' » tandis que la contrainte refusait aussi
       `bien_clique` : un appel avec cette origine serait tombé sur une
       violation de contrainte au lieu d'une erreur métier lisible. */
    expect(contrainte).toContain("crm_origine_se_valide(origine)");
    expect(contrainte).toContain("valide_le is null");
    const regle = corpsSql("crm_origine_se_valide");
    expect(regle).toContain("'bien_clique'");
    expect(regle).toContain("'ia'");
  });

  it("« appel assisté » est une origine sur laquelle on peut s’appuyer", () => {
    /* La valeur a été proposée par le modèle depuis la note, puis cochée par
       un commercial qui a relu la citation : elle vaut ce qu'il aurait tapé. */
    expect(origineFiable("appel_assiste")).toBe(true);
    expect(corpsSql("crm_origine_se_valide")).not.toContain("appel_assiste");
  });

  it("dit ce qui manque pour oser une proposition", () => {
    const vide = {
      locations: [],
      budgetMinCents: null,
      budgetMaxCents: null,
      horizonTranche: null,
      horizonDate: null,
    };
    expect(ceQuiManque(vide, [])).toEqual(["la zone recherchée", "le budget", "l’horizon"]);

    // Le cas des 1 715 fiches reprises : une zone est là, mais déduite d'un clic.
    expect(
      ceQuiManque(
        { ...vide, locations: ["font-romeu"] },
        [{ champ: "zones", origine: "bien_clique" }],
      ),
    ).toContain("la zone recherchée");

    // La même zone, dite au téléphone : elle compte.
    expect(
      ceQuiManque(
        {
          locations: ["cassis"],
          budgetMinCents: 80_000_000,
          budgetMaxCents: 120_000_000,
          horizonTranche: "3_6_mois",
          horizonDate: null,
        },
        [{ champ: "zones", origine: "appel" }],
      ),
    ).toEqual([]);
  });
});

describe("le slug d’un critère ajouté pendant un appel", () => {
  it("colle à ce que fait la base", () => {
    expect(slugCritere("Vue mer")).toBe("vue_mer");
    expect(slugCritere("  Vue   mer  ")).toBe("vue_mer");
    expect(slugCritere("Vue sur l’Étang")).toBe("vue_sur_l_etang");
    expect(slugCritere("Pied des pistes !")).toBe("pied_des_pistes");
    expect(slugCritere("Cœur de village")).toBe("coeur_de_village");
    expect(slugCritere("???")).toBe("");
  });
});

describe("ce que l’écran a le droit d’écrire", () => {
  /* La liste blanche SQL, lue dans le `case` qui range chaque clé dans son
     groupe. C'est elle qui fait autorité : une clé absente d'ici fait échouer
     l'appel avec « champ inconnu dans la fiche de recherche ». */
  function clesAcceptees(): string[] {
    const corps = corpsSql("crm_buyer_criteres_enregistrer");
    const debut = corps.indexOf("v_groupe := case v_cle");
    const fin = corps.indexOf("if v_groupe is null", debut);
    return [...corps.slice(debut, fin).matchAll(/when '([a-z0-9_]+)' then '/g)].map((m) => m[1]!);
  }

  it("ne propose au formulaire que des champs que la base accepte", () => {
    const acceptees = new Set(clesAcceptees());
    expect(acceptees.size).toBeGreaterThan(0);
    for (const colonne of Object.values(CHAMPS_PATCH)) {
      expect(acceptees.has(colonne), `${colonne} n’est pas dans la liste blanche SQL`).toBe(true);
    }
  });

  it("couvre toute la liste blanche, sans champ orphelin d’un côté ou de l’autre", () => {
    expect([...new Set(Object.values(CHAMPS_PATCH))].sort()).toEqual(
      [...new Set(clesAcceptees())].sort(),
    );
  });

  it("laisse à la base les champs qu’elle calcule elle-même", () => {
    /* Posés par la fonction, jamais dictés par le formulaire : la date de pose
       de l'horizon, le fait qu'une échéance ait été choisie à la main, la
       provenance de la ligne et son auteur. */
    const colonnes: string[] = Object.values(CHAMPS_PATCH);
    for (const calcule of [
      "horizon_pose_le",
      "reveil_a_la_main",
      "source",
      "updated_by",
      "purchase_horizon",
    ]) {
      expect(colonnes).not.toContain(calcule);
    }
  });

  it("borne les champs libres comme la base les borne", () => {
    const corps = corpsSql("crm_buyer_criteres_enregistrer");
    for (const [champ, max] of Object.entries(LONGUEURS_MAX)) {
      const colonne = CHAMPS_PATCH[champ as keyof typeof CHAMPS_PATCH];
      expect(
        corps.includes(`left(coalesce(v_apres.${colonne}, ''), ${max})`),
        `${colonne} doit être bornée à ${max} des deux côtés`,
      ).toBe(true);
    }
  });
});
