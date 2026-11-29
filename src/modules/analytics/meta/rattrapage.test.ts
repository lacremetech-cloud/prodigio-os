import { describe, expect, it } from "vitest";
import {
  candidatsAuRattrapage,
  demandeDuFait,
  devientQualifiee,
  entreeDansEtape,
  estSignalDuCrm,
  faitsDeLaLigne,
  FENETRE_RATTRAPAGE_MS,
  identifiantDuFait,
  toujoursQualifiee,
  type FaitARattraper,
  type FaitDeLaPersonne,
  type LigneAudit,
} from "./rattrapage";

/**
 * LE RATTRAPAGE : ce qui partirait, calculé sans rien envoyer. Mêmes
 * identifiants qu'à l'ordinaire (Meta dédoublonne), fenêtre de 7 jours (Meta
 * refuse au-delà), rien de ce qui est déjà parti.
 */

const MAINTENANT = new Date("2026-11-29T10:00:00Z");
const ilYa = (heures: number) => new Date(MAINTENANT.getTime() - heures * 3600 * 1000).toISOString();

describe("les identifiants : ceux qu'auraient portés les conversions", () => {
  it("« inscription terminée » : une par demande ; « rendez-vous » : au jour (UTC) du fait", () => {
    expect(identifiantDuFait({ type: "inscription_terminee", interestId: "i-1", le: ilYa(30) })).toBe("qualifie-i-1");
    expect(identifiantDuFait({ type: "rendez_vous", interestId: "i-1", le: "2026-11-25T23:30:00Z" })).toBe("visite-i-1-2026-11-25");
  });

  it("les trois signaux du CRM : ceux de `signaux.ts`, une fois par demande", () => {
    expect(identifiantDuFait({ type: "lead_qualifie", interestId: "i-1", le: ilYa(30) })).toBe("leadqualifie-i-1");
    expect(identifiantDuFait({ type: "contact", interestId: "i-1", le: ilYa(30) })).toBe("contact-i-1");
    expect(identifiantDuFait({ type: "offre", interestId: "i-1", le: ilYa(30) })).toBe("offre-i-1");
  });

  it("signaux du CRM et conversions d'origine : seuls les premiers dépendent de l'interrupteur", () => {
    expect(["LeadQualifie", "Contact", "SubmitApplication"].every((n) => estSignalDuCrm(n as never))).toBe(true);
    expect(estSignalDuCrm("CompleteRegistration")).toBe(false);
    expect(estSignalDuCrm("Schedule")).toBe(false);
  });
});

describe("les candidats au rattrapage", () => {
  const faits: FaitARattraper[] = [
    { type: "inscription_terminee", interestId: "i-1", le: ilYa(30) },
    // Le même dossier rentré deux fois en discussion : une seule conversion, la plus ancienne.
    { type: "inscription_terminee", interestId: "i-1", le: ilYa(10) },
    { type: "rendez_vous", interestId: "i-2", le: ilYa(50) },
    // Une visite d'un autre jour pour la même demande : une vraie seconde conversion.
    { type: "rendez_vous", interestId: "i-2", le: ilYa(2) },
    // Trop ancien pour Meta.
    { type: "inscription_terminee", interestId: "i-3", le: ilYa(7 * 24) },
    // Déjà parti.
    { type: "inscription_terminee", interestId: "i-4", le: ilYa(5) },
    // Dans le futur (horloge décalée) : ignoré.
    { type: "rendez_vous", interestId: "i-5", le: new Date(MAINTENANT.getTime() + 60_000).toISOString() },
  ];
  const c = candidatsAuRattrapage(faits, new Set(["qualifie-i-4"]), MAINTENANT);

  it("dans la fenêtre, pas déjà partis, un par identifiant, du plus ancien au plus récent", () => {
    expect(c.map((x) => x.eventId)).toEqual([
      `visite-i-2-${ilYa(50).slice(0, 10)}`,
      "qualifie-i-1",
      `visite-i-2-${ilYa(2).slice(0, 10)}`,
    ]);
    expect(c.find((x) => x.eventId === "qualifie-i-1")!.le).toBe(ilYa(30));
    expect(c.map((x) => x.eventName)).toEqual(["Schedule", "CompleteRegistration", "Schedule"]);
  });

  it("la fenêtre : 7 jours moins une heure de marge", () => {
    expect(FENETRE_RATTRAPAGE_MS).toBe(7 * 24 * 3600 * 1000 - 3600 * 1000);
    const limite = candidatsAuRattrapage(
      [
        { type: "inscription_terminee", interestId: "a", le: ilYa(7 * 24 - 1.5) },
        { type: "inscription_terminee", interestId: "b", le: ilYa(7 * 24 - 0.5) },
      ],
      new Set(),
      MAINTENANT,
    );
    expect(limite.map((x) => x.interestId)).toEqual(["a"]);
  });

  it("rien à rattraper : une liste vide", () => {
    expect(candidatsAuRattrapage([], new Set(), MAINTENANT)).toEqual([]);
  });

  it("un « qualifié » par demande, le plus ancien ; chaque signal sous son nom", () => {
    const s = candidatsAuRattrapage(
      [
        { type: "lead_qualifie", interestId: "i-1", le: ilYa(40), personne: "p-1" },
        { type: "lead_qualifie", interestId: "i-1", le: ilYa(4), personne: "p-1" },
        { type: "contact", interestId: "i-2", le: ilYa(20) },
        { type: "offre", interestId: "i-3", le: ilYa(10) },
      ],
      new Set(),
      MAINTENANT,
    );
    expect(s.map((x) => [x.eventId, x.eventName])).toEqual([
      ["leadqualifie-i-1", "LeadQualifie"],
      ["contact-i-2", "Contact"],
      ["offre-i-3", "SubmitApplication"],
    ]);
    expect(s[0]!.le).toBe(ilYa(40));
    expect(s[0]!.personne).toBe("p-1");
  });
});

describe("« qualifié » : la règle de l'envoi ordinaire", () => {
  it("devenir « qualifié » ou « gros potentiel », depuis autre chose", () => {
    expect(devientQualifiee("a_qualifier", "qualifie")).toBe(true);
    expect(devientQualifiee("non_qualifie", "gros_potentiel")).toBe(true);
    expect(devientQualifiee(null, "qualifie")).toBe(true);
    // Rester qualifié, passer de l'un à l'autre, ou ne pas l'être : rien.
    expect(devientQualifiee("qualifie", "qualifie")).toBe(false);
    expect(devientQualifiee("qualifie", "gros_potentiel")).toBe(false);
    expect(devientQualifiee("a_qualifier", "non_qualifie")).toBe(false);
    expect(devientQualifiee("qualifie", null)).toBe(false);
  });

  it("toujours qualifiée aujourd'hui : sur le champ qui a porté le fait", () => {
    // La qualification du panneau.
    expect(toujoursQualifiee({ qualification: "gros_potentiel", qualification_status: "non_qualifie" }, "qualification")).toBe(true);
    expect(toujoursQualifiee({ qualification: "non_qualifie", qualification_status: "qualifie" }, "qualification")).toBe(false);
    // Le statut de l'ancien bouton « Qualifier ».
    expect(toujoursQualifiee({ qualification: "a_qualifier", qualification_status: "qualifie" }, "statut")).toBe(true);
    expect(toujoursQualifiee({ qualification: "qualifie", qualification_status: "ecarte" }, "statut")).toBe(false);
    // Sans source connue : la qualification du panneau.
    expect(toujoursQualifiee({ qualification: "qualifie", qualification_status: null }, undefined)).toBe(true);
    expect(toujoursQualifiee({ qualification: null, qualification_status: null }, undefined)).toBe(false);
  });
});

describe("les faits d'une ligne du journal d'audit", () => {
  const ligne = (l: Partial<LigneAudit>): LigneAudit => ({
    personne: "p-1",
    le: ilYa(3),
    eventType: "acquereur_traitement",
    ancienneEtape: null,
    nouvelleEtape: null,
    ancienneQualification: null,
    nouvelleQualification: null,
    ancienStatut: null,
    nouveauStatut: null,
    interestId: null,
    propertyId: null,
    ...l,
  });
  const types = (l: LigneAudit) => faitsDeLaLigne(l).map((f) => f.type);

  it("le panneau écrit l'étape et la qualification d'un coup : deux faits, la demande notée", () => {
    const faits = faitsDeLaLigne(
      ligne({
        ancienneEtape: "a_rappeler",
        nouvelleEtape: "r1_planifie",
        ancienneQualification: "a_qualifier",
        nouvelleQualification: "qualifie",
        interestId: "i-1",
      }),
    );
    expect(faits.map((f) => f.type)).toEqual(["contact", "lead_qualifie"]);
    expect(faits.every((f) => f.interestId === "i-1" && f.personne === "p-1")).toBe(true);
    expect(faits.map((f) => f.source)).toEqual([null, "qualification"]);
  });

  it("l'ancien bouton « Qualifier » : son statut qui passe à « qualifié »", () => {
    const [fait] = faitsDeLaLigne(ligne({ eventType: "acquereur_qualification", ancienStatut: "en_cours", nouveauStatut: "qualifie" }));
    expect(fait).toMatchObject({ type: "lead_qualifie", source: "statut" });
    expect(types(ligne({ eventType: "acquereur_qualification", ancienStatut: "qualifie", nouveauStatut: "qualifie" }))).toEqual([]);
    // Un « status » hors de cette action ne compte pas.
    expect(types(ligne({ ancienStatut: "en_cours", nouveauStatut: "qualifie" }))).toEqual([]);
  });

  it("une offre enregistrée, avec son bien ; jamais son montant", () => {
    const [offre] = faitsDeLaLigne(
      ligne({ eventType: "acquereur_offre", ancienneEtape: "visite_faite", nouvelleEtape: "offre_en_cours", propertyId: "b-1" }),
    );
    expect(offre).toEqual({ type: "offre", personne: "p-1", le: ilYa(3), interestId: null, propertyId: "b-1", source: null });
  });

  it("rien de neuf : aucun fait", () => {
    expect(types(ligne({ ancienneEtape: "en_discussion", nouvelleEtape: "en_discussion" }))).toEqual([]);
    expect(types(ligne({ ancienneQualification: "qualifie", nouvelleQualification: "qualifie" }))).toEqual([]);
  });
});

describe("la demande d'un fait", () => {
  const demandes = [
    { id: "d-ancienne", created_at: "2026-11-01T10:00:00Z", property_id: "b-1" },
    { id: "d-autre-bien", created_at: "2026-11-20T10:00:00Z", property_id: "b-2" },
    { id: "d-recente", created_at: "2026-11-28T10:00:00Z", property_id: "b-1" },
  ];
  const fait = (f: Partial<FaitDeLaPersonne>): FaitDeLaPersonne => ({
    type: "lead_qualifie",
    personne: "p-1",
    le: "2026-11-25T10:00:00Z",
    interestId: null,
    propertyId: null,
    source: null,
    ...f,
  });

  it("celle que le panneau a notée, d'abord", () => {
    expect(demandeDuFait(fait({ interestId: "d-notee" }), demandes)).toBe("d-notee");
  });

  it("sinon la plus récente au moment du fait, à défaut la plus récente", () => {
    expect(demandeDuFait(fait({}), demandes)).toBe("d-autre-bien");
    expect(demandeDuFait(fait({ le: "2026-10-01T10:00:00Z" }), demandes)).toBe("d-recente");
    expect(demandeDuFait(fait({}), [])).toBeNull();
  });

  it("pour une offre : la demande du bien de l'offre", () => {
    expect(demandeDuFait(fait({ type: "offre", propertyId: "b-1" }), demandes)).toBe("d-ancienne");
    // Aucun demande pour ce bien : la règle générale.
    expect(demandeDuFait(fait({ type: "offre", propertyId: "b-9" }), demandes)).toBe("d-autre-bien");
  });
});

describe("une entrée réelle dans une étape", () => {
  const e = (ancienne: string | null, nouvelle: string | null) => ({ personne: "p", le: ilYa(1), ancienne, nouvelle, interestId: null });

  it("vers « en discussion », « visite planifiée » ou « R1 planifié », depuis une autre étape", () => {
    expect(entreeDansEtape(e("a_rappeler", "en_discussion"))).toBe("inscription_terminee");
    expect(entreeDansEtape(e("en_discussion", "visite_planifiee"))).toBe("rendez_vous");
    expect(entreeDansEtape(e(null, "en_discussion"))).toBe("inscription_terminee");
    expect(entreeDansEtape(e("en_discussion", "r1_planifie"))).toBe("contact");
  });

  it("rester dans l'étape, ou entrer ailleurs : rien (anciennes clés traduites)", () => {
    expect(entreeDansEtape(e("en_discussion", "en_discussion"))).toBeNull();
    expect(entreeDansEtape(e("visite", "visite_planifiee"))).toBeNull();
    expect(entreeDansEtape(e("r1_planifie", "r1_planifie"))).toBeNull();
    expect(entreeDansEtape(e("visite_planifiee", "offre_en_cours"))).toBeNull();
    expect(entreeDansEtape(e("a_rappeler", null))).toBeNull();
  });
});
