import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Frontière serveur → navigateur des manifestations d'intérêt acquéreur.
 *
 * `BuyerInterestsPanel` est un composant CLIENT : tout ce que
 * `listBuyerInterests` met dans son résultat est sérialisé dans la charge de la
 * page, donc lisible dans le code source, l'onglet réseau, et par n'importe
 * quelle extension installée.
 *
 * Le masquage se faisait auparavant DANS le composant : l'écran affichait
 * « •••• masqué » pendant que la vraie valeur voyageait juste à côté. Ces tests
 * épinglent la correction — pour un rôle non autorisé, la valeur réelle ne
 * quitte pas le serveur — et la frontière elle-même, pour qu'une colonne
 * ajoutée plus tard ne la réouvre pas en silence.
 *
 * Aucun réseau, aucune base : Supabase et l'annuaire des membres sont mockés.
 */

const TELEPHONE = "+33612345678";
const TELEPHONE_SAISI = "06 12 34 56 78";
const EMAIL = "jean.dupont@example.com";
const EMAIL_SAISI = "Jean.Dupont@Example.COM";

const h = vi.hoisted(() => ({
  select: vi.fn(),
  rows: [] as Record<string, unknown>[],
  demo: false,
  /** Date de bascule du masquage des coordonnees, ou null. */
  masqueesDepuis: null as string | null,
  /** Les dossiers que `buyer_profiles` rend, quand une bascule est posee. */
  dossiers: [] as { contact_id: string; created_at: string }[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    from: (table: string) => ({
      select: (colonnes: string) => {
        h.select(colonnes);
        /* Deux lectures desormais : les manifestations, et — seulement quand
           une bascule existe — le jour des dossiers correspondants. */
        if (table === "buyer_profiles") {
          return { in: async () => ({ data: h.dossiers, error: null }) };
        }
        return {
          eq: () => ({ order: async () => ({ data: h.rows, error: null }) }),
        };
      },
    }),
  }),
}));

vi.mock("@/modules/crm/demonstration.server", () => ({
  modeDemonstrationActif: async () => h.demo,
}));

vi.mock("@/modules/crm/auth/coordonnees.server", () => ({
  coordonneesMasqueesDepuis: async () => h.masqueesDepuis,
}));

vi.mock("@/modules/crm/data/queries", () => ({
  getMembersMap: async () => new Map(),
  memberDisplayName: () => "Membre",
}));

const { listBuyerInterests } = await import("./queries");

/** La seule manifestation du jeu d'essai (TypeScript strict : index non sûr). */
async function seulItem(canViewContacts: boolean) {
  const summary = await listBuyerInterests("bien-1", canViewContacts);
  const item = summary.items[0];
  if (!item) throw new Error("jeu d'essai vide");
  return item;
}

/**
 * Une ligne telle que la base peut la rendre — coordonnées comprises, et
 * volontairement AVEC les colonnes qui ne doivent jamais traverser
 * (`raw_answers` et `normalized_answers` rejouent le téléphone et l'e-mail
 * saisis ; les scores sont internes). Si la projection n'était qu'un `select`
 * restreint, ces champs passeraient quand même : ici ils sont fournis, et le
 * test vérifie qu'ils sont tout de même écartés.
 */
function ligne(): Record<string, unknown> {
  return {
    id: "int-1",
    created_at: "2026-12-01T10:00:00.000Z",
    review_status: "nouveau",
    priority: "prioritaire",
    project_nature: "residence_principale",
    budget_band: "de_1m_a_2m",
    financing: "comptant",
    purchase_horizon: "moins_3_mois",
    decision_mode: "seul",
    availability: "en_semaine",
    residence_country: "FR",
    residence_area: "Paris",
    contact_preference: "telephone",
    contact_recall_preference: "matin",
    reviewed_at: null,
    reviewed_by: null,
    contact_id: "contact-1",
    contact_first_name: "Jean",
    contact_last_name: "Dupont",
    contact_email: EMAIL,
    contact_email_raw: EMAIL_SAISI,
    contact_phone: TELEPHONE,
    contact_phone_raw: TELEPHONE_SAISI,
    utm_source: "meta",
    utm_campaign: "cassis",
    utm_term: "ensemble-a",
    utm_content: "annonce-3",
    // Jamais destinées au navigateur :
    raw_answers: { contact: { phone: TELEPHONE_SAISI, email: EMAIL_SAISI } },
    normalized_answers: { contact: { phone: TELEPHONE, email: EMAIL } },
    overall_score: 87,
    score_breakdown: { budget: 30 },
    user_agent: "Mozilla/5.0",
  };
}

beforeEach(() => {
  h.select.mockReset();
  h.rows = [ligne()];
  h.demo = false;
  h.masqueesDepuis = null;
  h.dossiers = [{ contact_id: "contact-1", created_at: "2026-12-01T10:00:00.000Z" }];
});

/* -------------------------------------------------------------------------
   LE MASQUAGE PAR DATE, SUR LE PANNEAU DES DEMANDES.

   C'est l'ecran ou les nouveaux leads apparaissent, et le seul du CRM a lire
   ses coordonnees sur `buyer_interests` plutot que sur `contacts` — donc le
   seul que `contactsMasques` ne couvre pas. Il avait deja ete le dernier a
   recevoir le mode demonstration, pour exactement la meme raison.
   ------------------------------------------------------------------------- */
describe("listBuyerInterests — masquage par date de bascule", () => {
  it("un dossier anterieur a la bascule garde ses coordonnees", async () => {
    h.masqueesDepuis = "2026-12-17";
    h.dossiers = [{ contact_id: "contact-1", created_at: "2026-12-16T19:00:00.000Z" }];
    const item = await seulItem(true);
    expect(item.phoneMasked).toBe(TELEPHONE);
    expect(item.contactName).toBe("Jean Dupont");
  });

  it("un dossier du jour de la bascule sort sans coordonnees et au nom abrege", async () => {
    h.masqueesDepuis = "2026-12-17";
    h.dossiers = [{ contact_id: "contact-1", created_at: "2026-12-17T00:17:00.000Z" }];
    const item = await seulItem(true);
    expect(item.phoneMasked).toBe("•••• masqué");
    expect(item.emailMasked).toBe("•••• masqué");
    expect(item.contactName).toBe("Jean D.");
  });

  it("la valeur reelle ne quitte pas le serveur pour un dossier masque", async () => {
    h.masqueesDepuis = "2026-12-17";
    h.dossiers = [{ contact_id: "contact-1", created_at: "2026-12-17T00:17:00.000Z" }];
    const summary = await listBuyerInterests("bien-1", true);
    const charge = JSON.stringify(summary);
    for (const valeur of [TELEPHONE, TELEPHONE_SAISI, EMAIL, EMAIL_SAISI]) {
      expect(charge).not.toContain(valeur);
    }
    /* Le nom de famille complet non plus : il sort abrege. */
    expect(charge).not.toContain("Dupont");
  });

  it("sans bascule, rien ne change et la base n'est pas relue", async () => {
    const item = await seulItem(true);
    expect(item.phoneMasked).toBe(TELEPHONE);
    /* Une seule lecture : celle des manifestations. Le cout du masquage ne
       doit peser que sur qui en fait l'objet. */
    expect(h.select).toHaveBeenCalledTimes(1);
  });

  it("un contact rattache a aucun dossier connu est masque", async () => {
    h.masqueesDepuis = "2026-12-17";
    h.dossiers = [];
    const item = await seulItem(true);
    expect(item.phoneMasked).toBe("•••• masqué");
  });
});

describe("listBuyerInterests — droit refusé", () => {
  it("la charge envoyée au navigateur ne contient aucune coordonnée réelle", async () => {
    const summary = await listBuyerInterests("bien-1", false);

    // Ce que React sérialise réellement vers le client.
    const charge = JSON.stringify(summary);
    for (const valeur of [TELEPHONE, TELEPHONE_SAISI, EMAIL, EMAIL_SAISI]) {
      expect(charge).not.toContain(valeur);
    }
    // Insensible à la casse : l'e-mail saisi ne doit pas revenir par une
    // variante de graphie.
    expect(charge.toLowerCase()).not.toContain(EMAIL.toLowerCase());
  });

  it("rend la valeur neutre, et pas une chaîne vide qui ferait croire à une absence", async () => {
    const item = await seulItem(false);
    expect(item.phoneMasked).toBe("•••• masqué");
    expect(item.emailMasked).toBe("•••• masqué");
  });

  it("n'expose ni les réponses brutes, ni les scores internes, ni le user agent", async () => {
    const charge = JSON.stringify(await listBuyerInterests("bien-1", false));
    for (const interdit of ["raw_answers", "normalized_answers", "score", "user_agent", "87"]) {
      expect(charge).not.toContain(interdit);
    }
  });
});

describe("listBuyerInterests — droit accordé", () => {
  it("livre les coordonnées réelles (le masquage n'est pas bloqué en position fermée)", async () => {
    const item = await seulItem(true);
    expect(item.phoneMasked).toBe(TELEPHONE);
    expect(item.emailMasked).toBe(EMAIL);
  });

  it("même autorisé, la ligne entière ne traverse pas : les colonnes brutes restent au serveur", async () => {
    const item = await seulItem(true);
    const champs = item.interest as unknown as Record<string, unknown>;
    for (const colonne of [
      "contact_phone",
      "contact_phone_raw",
      "contact_email",
      "contact_email_raw",
      "raw_answers",
      "normalized_answers",
    ]) {
      expect(champs).not.toHaveProperty(colonne);
    }
  });
});

describe("mode démonstration — filmer sans filmer ses clients", () => {
  /*
   * Ce panneau était le seul du CRM à laisser passer de vrais noms pendant la
   * démonstration : `buyer_interests` porte ses propres colonnes de nom, que
   * `contactsFictifs` ne voit pas.
   */
  it("aucun nom réel ne sort, ni dans le nom affiché ni dans la charge", async () => {
    h.demo = true;
    const summary = await listBuyerInterests("bien-1", false);
    const charge = JSON.stringify(summary);
    for (const reel of ["Jean", "Dupont"]) {
      expect(charge).not.toContain(reel);
    }
    expect(summary.items[0]?.contactName).not.toBe("Jean Dupont");
  });

  it("rend un alias plausible, et pas un pavé illisible à la caméra", async () => {
    h.demo = true;
    const nom = (await seulItem(false)).contactName;
    // Deux mots lisibles, sans point de masquage : un écran de pavés
    // n'apprendrait rien à qui regarde le tutoriel.
    expect(nom).toMatch(/^[A-ZÉÈÀÇ][\p{L}-]+ [A-ZÉÈÀÇ][\p{L}-]+$/u);
    expect(nom).not.toContain("•");
  });

  it("le même acquéreur garde le même alias d'un écran à l'autre", async () => {
    h.demo = true;
    const premier = (await seulItem(false)).contactName;
    // Même `contact_id`, autre manifestation : les autres écrans se fondent sur
    // cette graine, donc l'alias doit être identique — sinon le montage d'un
    // tutoriel devient incompréhensible.
    h.rows = [{ ...ligne(), id: "int-2" }];
    expect((await seulItem(false)).contactName).toBe(premier);
  });

  it("hors démonstration, le vrai nom revient : la bascule n'est pas un droit", async () => {
    h.demo = false;
    expect((await seulItem(true)).contactName).toBe("Jean Dupont");
  });
});

describe("la frontière elle-même", () => {
  /**
   * La liste autorisée, en dur. Elle ne duplique pas une implémentation : elle
   * est la décision. Une colonne ajoutée à `BuyerInterestClientFields` fait
   * échouer ce test — c'est le point : on ne traverse pas par inadvertance.
   */
  const AUTORISES = [
    "id",
    "created_at",
    "review_status",
    "priority",
    "project_nature",
    "budget_band",
    "financing",
    "purchase_horizon",
    "decision_mode",
    "availability",
    "residence_country",
    "residence_area",
    "contact_preference",
    "contact_recall_preference",
    "reviewed_at",
    "utm_source",
    "utm_campaign",
    "utm_term",
    "utm_content",
  ];

  it("l'objet remis au composant porte exactement les champs autorisés", async () => {
    const item = await seulItem(false);
    expect(Object.keys(item.interest).sort()).toEqual([...AUTORISES].sort());
  });

  it("la requête ne lit même pas les colonnes qui n'ont rien à faire côté client", async () => {
    await listBuyerInterests("bien-1", false);
    const colonnes = String(h.select.mock.calls[0]?.[0] ?? "");
    expect(colonnes).not.toContain("*");
    for (const interdit of ["raw_answers", "normalized_answers", "score", "user_agent"]) {
      expect(colonnes).not.toContain(interdit);
    }
    // Les coordonnées, elles, sont bien lues : il faut la valeur réelle pour
    // pouvoir la rendre à qui y a droit.
    expect(colonnes).toContain("contact_phone");
    expect(colonnes).toContain("contact_email");
  });

  it("les compteurs restent justes, droit refusé ou non", async () => {
    for (const droit of [true, false]) {
      const summary = await listBuyerInterests("bien-1", droit);
      expect(summary.total).toBe(1);
      expect(summary.nouveaux).toBe(1);
      expect(summary.prioritaires).toBe(1);
      expect(summary.items[0]?.contactName).toBe("Jean Dupont");
    }
  });
});
