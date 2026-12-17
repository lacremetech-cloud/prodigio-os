import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ANON_A_REVOQUER,
  BUYER_EXECUTE_SURFACE,
  INTERNAL_HELPERS,
  PORTES_PUBLIQUES,
  PUBLIC_ENTRY_POINTS,
  functionName,
} from "./execute-surface";

/**
 * Garde-fou de **sécurité** sur la surface EXECUTE du CRM Acquéreurs.
 *
 * Ces tests relisent les migrations SQL versionnées et refusent toute
 * régression : un helper interne ne doit jamais acquérir silencieusement
 * `EXECUTE` pour `authenticated`, et les points d'entrée publics ne doivent pas
 * perdre le leur.
 *
 * Ils vérifient l'**intention exprimée dans les migrations** (source de vérité
 * versionnée). La conformité de la base elle-même est vérifiée séparément lors
 * de l'application (voir docs/20 § surface EXECUTE).
 */

const MIGRATIONS_DIR = join(process.cwd(), "supabase", "migrations");

function readMigrations(): { name: string; sql: string }[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(MIGRATIONS_DIR, name), "utf8") }));
}

/**
 * Les migrations accordent parfois les privilèges depuis un bloc
 * `do $$ … execute format('grant execute on function %s to authenticated', fn) … $$`
 * parcourant une liste de signatures. On **déplie** ces blocs en instructions
 * explicites afin que l'analyse ci-dessous voie les mêmes privilèges que
 * PostgreSQL.
 */
function expandDoBlocks(sql: string): string {
  return sql.replace(/do \$\$[\s\S]*?\$\$;/gi, (block) => {
    const signatures = [...block.matchAll(/'(public\.[a-z0-9_]+\([^']*\))'/gi)].map((m) => m[1]!);
    if (signatures.length === 0) return "";
    const templates = [...block.matchAll(/format\(\s*'((?:revoke|grant)[^']*)'/gi)].map(
      (m) => m[1]!,
    );
    return templates
      .flatMap((tpl) => signatures.map((sig) => tpl.replace("%s", sig)))
      .join(";\n")
      .concat(";");
  });
}

/** Concaténation de toutes les migrations, dans l'ordre d'application. */
const ALL_SQL = expandDoBlocks(
  readMigrations()
    .map((m) => m.sql)
    .join("\n"),
);

/**
 * Dernier privilège exprimé pour `fn` vis-à-vis de `role`, en parcourant les
 * migrations dans l'ordre : `true` si un GRANT est postérieur au dernier
 * REVOKE, `false` sinon.
 */
function lastPrivilege(fn: string, role: "anon" | "authenticated"): boolean {
  let granted = false;
  const needle = `public.${fn.toLowerCase()}(`;
  for (const raw of ALL_SQL.split(";")) {
    const s = raw.replace(/\s+/g, " ").toLowerCase();
    if (!s.includes(needle)) continue;
    if (!new RegExp(`\\b${role}\\b`).test(s)) continue;
    if (/\brevoke\b/.test(s)) granted = false;
    else if (/\bgrant\s+execute\b/.test(s)) granted = true;
  }
  return granted;
}

describe("surface EXECUTE — classification", () => {
  it("couvre toute la surface du module, chaque fonction dans une catégorie unique", () => {
    // 19 = les 17 fonctions créées par `buyers_crm_v1`
    //    + `crm_buyer_interest_set_status`, héritée de
    //      `20260802120000_public_property_experience_v1` (réception des
    //      intérêts depuis la Fabrique de biens) ;
    //    + `crm_buyer_update_task` (`20261019103305`), qui permet de corriger
    //      une tâche encore à faire. Le CRM savait la créer et la terminer,
    //      jamais la corriger : on contournait en créant une tâche de
    //      remplacement depuis un second formulaire, lequel disparaît.
    //
    //    + `crm_buyer_archive` et `crm_buyer_desarchive` (`20261029090000`),
    //      réservées au rôle `administrateur` seul : sortir des listes une
    //      fiche de test, un mauvais numéro ou un doublon, et pouvoir la
    //      rétablir. Un manager ou un commercial ne peut pas les appeler —
    //      non parce que le bouton est caché, mais parce que la fonction
    //      refuse.
    //
    // Ce compte est une ALARME, pas une formalité : une fonction qui gagne
    // `EXECUTE` sans qu'on l'ait voulu fait échouer ce test.
    //    + `crm_buyer_set_budget` (`20261102100000`), qui corrige un budget
    //      mal déclaré sans écraser la déclaration d'origine. Il a fallu
    //      écrire en base à la main pour Yves GUENIN avant qu'elle existe.
    //
    //    + les trois fonctions de TRANSMISSION À UN PARTENAIRE
    //      (`20261216155333`) : confier un acquéreur, noter ce que le
    //      partenaire en a fait, annuler une transmission posée par erreur.
    //      Porte ordinaire du traitement, commerciaux compris.
    //    + `crm_partenaire_statut` (`20261216161155`), administrateur SEUL :
    //      activer ou suspendre une agence partenaire. On suspend, on ne
    //      supprime pas — les transmissions posées pointent sur
    //      l'organisation.
    //    + les trois fonctions de la FICHE DE RECHERCHE (`20261216193747`) :
    //      enregistrer la fiche par patch, ajouter un critère à la liste
    //      commune, poser la relance à l'échéance de l'horizon. Avant elles,
    //      aucun écran ne permettait de remplir une fiche de recherche : la
    //      base comptait 1 budget chiffré pour 1 715 fiches.
    //    + TOUT ce qui est né après et n'avait jamais été inscrit : les trois
    //      autres portes du funnel public, les actions par bien, les comptes
    //      rendus d'appel, les vocabulaires fermés, les fonctions de
    //      déclencheur, les reprises de données et les helpers restés ouverts.
    //      Vingt-quatre noms manquaient : l'inventaire ne protégeait plus que
    //      la moitié du module. Le test d'exhaustivité plus bas est ce qui
    //      empêche désormais ce trou de se reformer.
    expect(BUYER_EXECUTE_SURFACE).toHaveLength(55);

    // Une entrée par SIGNATURE : deux fonctions du module portent deux
    // surcharges vivantes, et chacune a ses propres privilèges.
    const signatures = BUYER_EXECUTE_SURFACE.map((e) => e.signature);
    expect(new Set(signatures).size).toBe(signatures.length);

    const noms = BUYER_EXECUTE_SURFACE.map((e) => functionName(e.signature));
    const enDouble = [...new Set(noms.filter((n, i) => noms.indexOf(n) !== i))].sort();
    expect(enDouble).toEqual(["crm_buyer_create_task", "crm_buyer_enregistrer"]);
  });

  it("ne déclare aucun helper interne avec un droit anon ou authenticated", () => {
    for (const entry of BUYER_EXECUTE_SURFACE) {
      if (entry.category === "helper_interne") {
        expect(entry.grants, `${entry.signature} doit rester sans droit`).toEqual([]);
      }
    }
  });

  it("n'expose à anon que les points d'entrée publics déclarés, et la dette connue", () => {
    // Les fonctions de déclencheur sont hors de ce décompte : PostgreSQL refuse
    // tout appel direct, leur privilège EXECUTE ne donne accès à rien.
    expect(PUBLIC_ENTRY_POINTS).toEqual([...PORTES_PUBLIQUES, ...ANON_A_REVOQUER]);
  });

  it("la dette `anon` est soldée, et le reste", () => {
    // Elle valait cinq noms le 17/12/2026 au matin. Elle est vide depuis le
    // soir. Ce test refuse qu'elle se rouvre sans que quelqu'un l'écrive ici.
    expect(ANON_A_REVOQUER).toEqual([]);
    for (const fn of ANON_A_REVOQUER) {
      expect(PORTES_PUBLIQUES, `${fn} ne peut pas être à la fois une porte et une dette`).not.toContain(fn);
    }
  });
});

describe("surface EXECUTE — cohérence avec les migrations SQL", () => {
  it("aucun helper interne n'est exécutable par authenticated", () => {
    for (const fn of INTERNAL_HELPERS) {
      expect(
        lastPrivilege(fn, "authenticated"),
        `${fn} est un helper interne : il ne doit pas avoir EXECUTE pour authenticated`,
      ).toBe(false);
    }
  });

  it("aucun helper interne n'est exécutable par anon", () => {
    for (const fn of INTERNAL_HELPERS) {
      expect(lastPrivilege(fn, "anon"), `${fn} ne doit pas avoir EXECUTE pour anon`).toBe(false);
    }
  });

  it("chaque helper interne est explicitement révoqué pour authenticated", () => {
    // Défense en profondeur : Supabase accorde EXECUTE par défaut aux rôles du
    // schéma public. Une révocation limitée à « public, anon » ne suffit donc pas.
    for (const fn of INTERNAL_HELPERS) {
      const revoked = ALL_SQL.split(";").some((raw) => {
        const s = raw.replace(/\s+/g, " ").toLowerCase();
        return (
          s.includes(`revoke all on function public.${fn}(`) && /\bauthenticated\b/.test(s)
        );
      });
      expect(revoked, `${fn} doit être explicitement révoquée pour authenticated`).toBe(true);
    }
  });

  it("submit_buyer_interest conserve son parcours public", () => {
    expect(lastPrivilege("submit_buyer_interest", "anon")).toBe(true);
    expect(lastPrivilege("submit_buyer_interest", "authenticated")).toBe(true);
  });

  it("crm_buyer_profile_access conserve EXECUTE (helper requis par les politiques RLS)", () => {
    // Les politiques RLS sont évaluées avec les privilèges du rôle appelant :
    // révoquer ce droit casserait la lecture autorisée.
    expect(lastPrivilege("crm_buyer_profile_access", "authenticated")).toBe(true);
  });

  it("les actions CRM restent exécutables par authenticated", () => {
    const actions = BUYER_EXECUTE_SURFACE.filter(
      (e) => e.category === "action_crm_authentifiee",
    ).map((e) => functionName(e.signature));
    expect(actions.length).toBeGreaterThan(0);
    for (const fn of actions) {
      expect(lastPrivilege(fn, "authenticated"), `${fn} doit rester utilisable par le CRM`).toBe(
        true,
      );
    }
  });

  it("aucune action CRM n'est exposée à anon", () => {
    const actions = BUYER_EXECUTE_SURFACE.filter(
      (e) => e.category === "action_crm_authentifiee" && !e.grants.includes("anon"),
    ).map((e) => functionName(e.signature));
    for (const fn of actions) {
      expect(lastPrivilege(fn, "anon"), `${fn} ne doit jamais être exposée à anon`).toBe(false);
    }
  });

  it("l'inventaire ne déclare `anon` que pour une porte publique ou une dette connue", () => {
    for (const entry of BUYER_EXECUTE_SURFACE) {
      if (!entry.grants.includes("anon")) continue;
      if (entry.category === "declencheur_table") continue;
      const fn = functionName(entry.signature);
      expect(
        [...PORTES_PUBLIQUES, ...ANON_A_REVOQUER],
        `${fn} est déclarée ouverte à anon sans être une porte publique ni une dette inscrite`,
      ).toContain(fn);
    }
  });
});

describe("migration de durcissement", () => {
  const hardening = readMigrations().find((m) =>
    m.name.includes("buyers_crm_restrict_internal_execute"),
  );

  it("est présente et versionnée", () => {
    expect(hardening).toBeDefined();
  });

  it("ne touche qu'aux privilèges (aucun DDL de table, politique ou fonction)", () => {
    const sql = (hardening?.sql ?? "").toLowerCase();
    for (const forbidden of [
      "create table",
      "alter table",
      "drop table",
      "create policy",
      "drop policy",
      "create or replace function",
      "drop function",
      "delete from",
      "update public.",
      "insert into",
    ]) {
      expect(sql.includes(forbidden), `la migration ne doit pas contenir « ${forbidden} »`).toBe(
        false,
      );
    }
  });

  it("révoque les trois helpers de son époque, et pas crm_buyer_profile_access", () => {
    // Les trois helpers internes qui existaient quand elle a été écrite. Trois
    // autres (`crm_buyer_interest_rank`, `buyer_choice_bounds`,
    // `crm_buyer_sync_profile_stage`) sont nés plus tard et ont été refermés le
    // 17/12/2026 : c'est le test général « chaque helper interne est
    // explicitement révoqué pour authenticated », plus haut, qui les couvre,
    // parce qu'il relit TOUTES les migrations au lieu d'une seule.
    const sql = (hardening?.sql ?? "").toLowerCase();
    for (const fn of ["buyer_attach_interest", "buyer_band_bounds", "crm_buyer_can_operate"]) {
      expect(sql.includes(`revoke all on function public.${fn}(`), `${fn}`).toBe(true);
      expect(INTERNAL_HELPERS, `${fn} doit rester classé helper interne`).toContain(fn);
    }
    expect(sql.includes("revoke all on function public.crm_buyer_profile_access(")).toBe(false);
  });
});

describe("surface EXECUTE — exhaustivité de l'inventaire", () => {
  /**
   * Les préfixes qui désignent une fonction du CRM Acquéreurs. Une fonction
   * d'un autre module (les biens, les organisations) n'a rien à faire ici.
   */
  const PREFIXES_DU_MODULE = [
    "crm_buyer",
    "crm_criteres",
    "crm_frein",
    "crm_horizon",
    "crm_reveil",
    "crm_origine",
    "crm_carte",
    "crm_reprise",
    "crm_tag_recherche",
    "crm_partenaire",
    "buyer_",
  ];

  function estDuModule(nom: string): boolean {
    return nom === "submit_buyer_interest" || PREFIXES_DU_MODULE.some((p) => nom.startsWith(p));
  }

  /** Tout ce que les migrations déclarent, fonctions du module seulement. */
  function nomsDeclares(): string[] {
    const noms = new Set<string>();
    for (const { sql } of readMigrations()) {
      for (const m of sql.matchAll(/create (?:or replace )?function public\.([a-z0-9_]+)\s*\(/gi)) {
        const nom = m[1]!.toLowerCase();
        if (estDuModule(nom)) noms.add(nom);
      }
    }
    return [...noms].sort();
  }

  it("chaque fonction du module déclarée dans une migration figure à l'inventaire", () => {
    // C'est CE test qui empêche le trou de se reformer. Il a été écrit parce
    // que l'inventaire s'était arrêté aux dix-sept fonctions d'origine pendant
    // que le module en gagnait trente-six : deux écritures avaient entre-temps
    // gagné `EXECUTE` pour `anon` sans que rien ne le dise.
    const inscrites = new Set(BUYER_EXECUTE_SURFACE.map((e) => functionName(e.signature)));
    const manquantes = nomsDeclares().filter((n) => !inscrites.has(n));
    expect(
      manquantes,
      `à inscrire dans BUYER_EXECUTE_SURFACE (avec leurs droits réels) : ${manquantes.join(", ")}`,
    ).toEqual([]);
  });

  it("l'inventaire ne cite aucune fonction qui n'existe plus dans les migrations", () => {
    const declarees = new Set(nomsDeclares());
    const fantomes = [...new Set(BUYER_EXECUTE_SURFACE.map((e) => functionName(e.signature)))]
      .filter((n) => !declarees.has(n))
      .sort();
    expect(fantomes).toEqual([]);
  });

  it("chaque entrée porte une justification non vide", () => {
    for (const entry of BUYER_EXECUTE_SURFACE) {
      expect(entry.callers.trim().length, `${entry.signature} sans appelant déclaré`).toBeGreaterThan(
        10,
      );
    }
  });
});
