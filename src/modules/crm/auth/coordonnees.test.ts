import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { jourParis as jourParisPilotage } from "@/modules/pilotage/versions";
import { maskContactValue } from "./roles";
import {
  MASQUE,
  contactsMasques,
  dossierHorsMasquage,
  jourParis,
  nomAbrege,
} from "./coordonnees";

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
    const re = new RegExp(
      `create or replace function public\\.${nom}\\b[\\s\\S]*?\\$function\\$([\\s\\S]*?)\\$function\\$`,
      "g",
    );
    let m: RegExpExecArray | null;
    while ((m = re.exec(sql)) !== null) trouve = m[1] ?? trouve;
  }
  return trouve;
}

describe("dossierHorsMasquage", () => {
  it("sans date de bascule, tout échappe au masquage", () => {
    expect(dossierHorsMasquage(null, "2027-05-01T10:00:00Z")).toBe(true);
    expect(dossierHorsMasquage(undefined, "2027-05-01T10:00:00Z")).toBe(true);
    expect(dossierHorsMasquage("", "2027-05-01T10:00:00Z")).toBe(true);
    // Même sans savoir dater le dossier : pas de bascule, rien à masquer.
    expect(dossierHorsMasquage(null, null)).toBe(true);
  });

  it("un dossier antérieur à la bascule reste visible", () => {
    expect(dossierHorsMasquage("2026-12-17", "2026-12-16T19:08:02Z")).toBe(true);
    expect(dossierHorsMasquage("2026-12-17", "2024-01-05T08:00:00Z")).toBe(true);
  });

  it("le jour même de la bascule est déjà masqué — la comparaison est stricte", () => {
    expect(dossierHorsMasquage("2026-12-17", "2026-12-17T00:17:29Z")).toBe(false);
    expect(dossierHorsMasquage("2026-12-17", "2026-12-17T23:59:00Z")).toBe(false);
    expect(dossierHorsMasquage("2026-12-17", "2026-12-18T08:00:00Z")).toBe(false);
  });

  it("le jour se lit à Paris, pas en UTC", () => {
    /* 23 h 30 UTC le 16 = 00 h 30 à Paris le 17 : c'est un lead du 17, et il
       doit être masqué. Un serveur qui raisonnerait en UTC le laisserait
       passer, alors que la base le classe de l'autre côté. */
    expect(dossierHorsMasquage("2026-12-17", "2026-12-16T23:30:00Z")).toBe(false);
    /* Et l'inverse : 23 h 30 UTC le 15 est encore le 16 à Paris, donc visible. */
    expect(dossierHorsMasquage("2026-12-17", "2026-12-15T23:30:00Z")).toBe(true);
  });

  it("une date de création inconnue ferme la porte", () => {
    expect(dossierHorsMasquage("2026-12-17", null)).toBe(false);
    expect(dossierHorsMasquage("2026-12-17", undefined)).toBe(false);
    expect(dossierHorsMasquage("2026-12-17", "")).toBe(false);
  });

  it("accepte un Date comme un texte", () => {
    expect(dossierHorsMasquage("2026-12-17", new Date("2026-12-16T19:08:02Z"))).toBe(true);
    expect(dossierHorsMasquage("2026-12-17", new Date("2026-12-17T10:00:00Z"))).toBe(false);
  });
});

describe("jourParis", () => {
  it("rend « AAAA-MM-JJ »", () => {
    expect(jourParis("2026-12-17T10:00:00Z")).toBe("2026-12-17");
  });

  it("bascule au bon moment, été comme hiver", () => {
    // Hiver : Paris = UTC+1.
    expect(jourParis("2026-12-16T23:30:00Z")).toBe("2026-12-17");
    expect(jourParis("2026-12-16T22:30:00Z")).toBe("2026-12-16");
    // Été : Paris = UTC+2.
    expect(jourParis("2027-07-15T22:30:00Z")).toBe("2027-07-16");
    expect(jourParis("2027-07-15T21:30:00Z")).toBe("2027-07-15");
  });

  it("dit la même chose que le jourParis du pilotage", () => {
    /* Deux implémentations du même jour finiraient par diverger d'une heure
       d'été. Tant qu'elles coexistent, ce test les tient ensemble. */
    for (const t of [
      "2026-12-16T23:30:00Z",
      "2027-03-28T01:30:00Z",
      "2027-07-15T22:30:00Z",
      "2027-10-31T01:30:00Z",
    ]) {
      expect(jourParis(t)).toBe(jourParisPilotage(new Date(t)));
    }
  });
});

describe("nomAbrege", () => {
  it("rend l'initiale suivie d'un point", () => {
    expect(nomAbrege("Lambert")).toBe("L.");
    expect(nomAbrege("  bonneau  ")).toBe("B.");
  });

  it("garde les accents et les caractères hors BMP", () => {
    expect(nomAbrege("Édouard")).toBe("É.");
    expect(nomAbrege("Østergaard")).toBe("Ø.");
  });

  it("n'invente pas d'initiale", () => {
    expect(nomAbrege(null)).toBeNull();
    expect(nomAbrege(undefined)).toBeNull();
    expect(nomAbrege("")).toBeNull();
    expect(nomAbrege("   ")).toBeNull();
  });
});

describe("contactsMasques", () => {
  const ancien = {
    id: "c-ancien",
    first_name: "Marc",
    last_name: "Lambert",
    email: "marc@example.com",
    phone: "+33600000001",
  };
  const nouveau = {
    id: "c-nouveau",
    first_name: "Claire",
    last_name: "Fontaine",
    email: "claire@example.com",
    phone: "+33600000002",
  };
  const jours = new Map<string, string | null>([
    ["c-ancien", "2026-12-16T19:08:02Z"],
    ["c-nouveau", "2026-12-17T00:17:29Z"],
  ]);

  it("sans date de bascule, ne touche rien", () => {
    const sortie = contactsMasques([ancien, nouveau], null, jours);
    expect(sortie).toEqual([ancien, nouveau]);
  });

  it("masque le dossier d'après la bascule, et lui seul", () => {
    const [a, n] = contactsMasques([ancien, nouveau], "2026-12-17", jours);
    expect(a).toEqual(ancien);
    expect(n).toEqual({
      id: "c-nouveau",
      first_name: "Claire",
      last_name: "F.",
      email: MASQUE,
      phone: MASQUE,
    });
  });

  it("un contact rattaché à aucun dossier connu est masqué", () => {
    const [seul] = contactsMasques([nouveau], "2026-12-17", new Map());
    expect(seul?.phone).toBe(MASQUE);
  });

  it("ne crée pas les champs que la requête n'a pas lus", () => {
    const partiel = { id: "c-nouveau", phone: "+33600000002" };
    const [sortie] = contactsMasques([partiel], "2026-12-17", jours);
    expect(sortie).toEqual({ id: "c-nouveau", phone: MASQUE });
    expect(sortie && "email" in sortie).toBe(false);
    expect(sortie && "last_name" in sortie).toBe(false);
  });

  it("une coordonnée absente le reste — on ne masque pas du vide", () => {
    const sans = { id: "c-nouveau", first_name: "Claire", last_name: null, email: null, phone: null };
    const [sortie] = contactsMasques([sans], "2026-12-17", jours);
    expect(sortie).toEqual({
      id: "c-nouveau",
      first_name: "Claire",
      last_name: null,
      email: null,
      phone: null,
    });
  });

  it("ne modifie pas la liste d'entrée", () => {
    const entree = [{ ...nouveau }];
    contactsMasques(entree, "2026-12-17", jours);
    expect(entree[0]?.phone).toBe("+33600000002");
  });
});

describe("le marqueur est le même partout", () => {
  it("MASQUE est exactement ce que rend maskContactValue", () => {
    /* Deux marqueurs différents donneraient deux apparences au même refus, et
       l'un des deux finirait par passer pour un bug. */
    expect(maskContactValue("+33600000000", false)).toBe(MASQUE);
  });
});

describe("la base dit la même chose que les écrans", () => {
  const corps = corpsSql("crm_dossier_hors_masquage");

  it("crm_dossier_hors_masquage existe et laisse passer une bascule nulle", () => {
    expect(corps).not.toBe("");
    expect(corps).toContain("crm_coordonnees_masquees_depuis() is null");
  });

  it("la base compare aussi au jour de Paris, et strictement", () => {
    expect(corps).toContain("at time zone 'Europe/Paris'");
    /* Le `<` est le cœur de la règle : un `<=` décalerait la bascule d'un jour
       et rendrait visible le premier lead du jour de reprise. */
    expect(corps.replace(/\s+/g, " ")).toContain(
      "::date < public.crm_coordonnees_masquees_depuis()",
    );
  });

  it("l'écriture passe par la même condition", () => {
    /* Le verrou ne tient que si `crm_buyer_can_operate` l'appelle : c'est le
       point de passage des écritures du CRM acquéreurs. */
    expect(corpsSql("crm_buyer_can_operate")).toContain(
      "public.crm_dossier_hors_masquage(p_buyer_profile_id)",
    );
  });

  it("les coordonnées croisent le rôle ET la date", () => {
    const visibles = corpsSql("crm_coordonnees_visibles_dossier");
    expect(visibles).toContain("public.crm_can_view_contact_details()");
    expect(visibles).toContain("public.crm_dossier_hors_masquage(p_buyer_profile_id)");
  });

  it("la date de bascule retenue est la plus stricte", () => {
    const depuis = corpsSql("crm_coordonnees_masquees_depuis");
    expect(depuis).toContain("min(m.coordonnees_masquees_depuis_le)");
    expect(depuis).toContain("status = 'actif'");
  });

  it("la session rapporte la date, pour qu'aucun écran ne l'oublie", () => {
    expect(corpsSql("crm_session_bootstrap")).toContain("coordonnees_masquees_depuis_le");
  });

  it("anon n'exécute aucune de ces fonctions", () => {
    const sql = toutLeSql();
    for (const f of [
      "crm_coordonnees_masquees_depuis()",
      "crm_dossier_hors_masquage(uuid)",
      "crm_coordonnees_visibles_dossier(uuid)",
    ]) {
      expect(sql).toContain(`revoke all on function public.${f} from public, anon;`);
    }
  });

  it("la colonne est bien ajoutée, et nullable", () => {
    const sql = toutLeSql().replace(/\s+/g, " ");
    expect(sql).toContain(
      "add column if not exists coordonnees_masquees_depuis_le date;",
    );
    /* Pas de `not null` ni de `default` : `null` doit rester la valeur de tout
       le monde, sans quoi la migration masquerait la base entière. */
    expect(sql).not.toContain("coordonnees_masquees_depuis_le date not null");
  });
});
