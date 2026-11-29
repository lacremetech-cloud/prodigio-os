import { describe, expect, it } from "vitest";
import {
  candidatsAuRattrapage,
  entreeDansEtape,
  FENETRE_RATTRAPAGE_MS,
  identifiantDuFait,
  type FaitARattraper,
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
});

describe("une entrée réelle dans une étape", () => {
  const e = (ancienne: string | null, nouvelle: string | null) => ({ personne: "p", le: ilYa(1), ancienne, nouvelle, interestId: null });

  it("vers « en discussion » ou « visite planifiée », depuis une autre étape", () => {
    expect(entreeDansEtape(e("a_rappeler", "en_discussion"))).toBe("inscription_terminee");
    expect(entreeDansEtape(e("en_discussion", "visite_planifiee"))).toBe("rendez_vous");
    expect(entreeDansEtape(e(null, "en_discussion"))).toBe("inscription_terminee");
  });

  it("rester dans l'étape, ou entrer ailleurs : rien (anciennes clés traduites)", () => {
    expect(entreeDansEtape(e("en_discussion", "en_discussion"))).toBeNull();
    expect(entreeDansEtape(e("visite", "visite_planifiee"))).toBeNull();
    expect(entreeDansEtape(e("en_discussion", "r1_planifie"))).toBeNull();
    expect(entreeDansEtape(e("a_rappeler", null))).toBeNull();
  });
});
