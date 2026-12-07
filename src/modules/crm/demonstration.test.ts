import { describe, expect, it } from "vitest";

import {
  activitesFictives,
  contactFictif,
  contactsFictifs,
  cookieDemonstration,
  emailFictif,
  empreinte,
  estEnDemonstration,
  noteFictive,
  pseudonyme,
  interetFictif,
  telephoneFictif,
} from "./demonstration";
import { numeroAppelable } from "@/modules/buyers/crm/telephone";

const ID_A = "3f2b7c18-91a4-4b0e-9d2e-5a7c1f4e8b33";
const ID_B = "a81c04d2-6e55-41f8-8c90-2b7d3e6f1a44";

describe("la bascule", () => {
  it("n'est active que sur la valeur attendue", () => {
    expect(estEnDemonstration("1")).toBe(true);
    expect(estEnDemonstration("0")).toBe(false);
    expect(estEnDemonstration("true")).toBe(false);
    expect(estEnDemonstration(undefined)).toBe(false);
    expect(estEnDemonstration(null)).toBe(false);
  });

  it("expire d'elle-même, et s'efface quand on la coupe", () => {
    expect(cookieDemonstration(true)).toContain("max-age=28800");
    expect(cookieDemonstration(false)).toContain("max-age=0");
  });
});

describe("la substitution est déterministe", () => {
  it("rend le même alias pour le même identifiant", () => {
    // C'est la propriété qui permet de monter une vidéo : le même acquéreur
    // porte le même nom d'un écran à l'autre et d'une prise à l'autre.
    expect(pseudonyme(ID_A)).toEqual(pseudonyme(ID_A));
    expect(emailFictif(ID_A)).toBe(emailFictif(ID_A));
    expect(noteFictive(ID_A)).toBe(noteFictive(ID_A));
  });

  it("distingue deux identifiants", () => {
    const a = pseudonyme(ID_A);
    const b = pseudonyme(ID_B);
    expect(`${a.prenom} ${a.nom}`).not.toBe(`${b.prenom} ${b.nom}`);
  });

  it("ne dépend d'aucun état : l'empreinte est stable", () => {
    expect(empreinte("abc")).toBe(empreinte("abc"));
    expect(empreinte("abc")).not.toBe(empreinte("abd"));
  });
});

describe("un contact substitué ne laisse rien filtrer", () => {
  const reel = {
    id: ID_A,
    first_name: "François",
    last_name: "Houtmans",
    company_name: "Feelink Studio",
    email: "francois@feelinkstudio.be",
    phone: "+32495450020",
  };

  it("remplace chaque coordonnée", () => {
    const faux = contactFictif(reel);
    const rendu = JSON.stringify(faux);
    expect(rendu).not.toContain("François");
    expect(rendu).not.toContain("Houtmans");
    expect(rendu).not.toContain("feelinkstudio");
    expect(rendu).not.toContain("32495450020");
  });

  it("garde l'identifiant, qui porte les jointures et ne dit rien de personne", () => {
    expect(contactFictif(reel).id).toBe(ID_A);
  });

  it("envoie les e-mails sur un domaine réservé par la RFC 2606", () => {
    // `example.com` n'appartient à personne et ne peut pas en appartenir : un
    // spectateur qui écrit à l'adresse vue à l'écran n'atteint aucun inconnu.
    expect(emailFictif(ID_A).endsWith("@example.com")).toBe(true);
  });

  it("rend un numéro bien formé, pour que les boutons d'appel vivent", () => {
    // Première version : un gabarit sans chiffres. `numeroAppelable` le
    // refusait, donc le bouton d'appel et le bouton WhatsApp devenaient
    // inertes — or ce sont eux qu'un tutoriel doit montrer.
    const faux = telephoneFictif(ID_A);
    expect(faux.replace(/\D/g, "")).toHaveLength(10);
    expect(numeroAppelable(faux)).not.toBeNull();
  });

  it("choisit un motif que personne ne prend pour un vrai numéro", () => {
    expect(telephoneFictif(ID_A)).toMatch(/^06 00 00 00 \d{2}$/);
  });

  it("laisse un champ vide vide, plutôt que d'inventer une donnée", () => {
    const sansRien = contactFictif({ id: ID_A, email: null, phone: null });
    expect(sansRien.email).toBeNull();
    expect(sansRien.phone).toBeNull();
  });

  it("n'ajoute pas une colonne que la requête n'a pas demandée", () => {
    // La messagerie ne lit que trois colonnes : en inventer une quatrième
    // ferait apparaître une donnée là où l'appelant n'en attend aucune.
    const partiel = contactFictif({ id: ID_A, first_name: "François" });
    expect("phone" in partiel).toBe(false);
    expect("email" in partiel).toBe(false);
  });

  it("ne touche à rien quand la bascule est éteinte", () => {
    expect(contactsFictifs([reel], false)[0]).toEqual(reel);
    expect(contactsFictifs([reel], true)[0]).not.toEqual(reel);
  });
});

describe("les notes", () => {
  const activite = (id: string, body: string | null) => ({ id, body, type: "appel" as const });

  it("remplacent le texte libre, qui ne peut pas être masqué champ par champ", () => {
    const rendu = activitesFictives([activite("x1", "Rappelé M. Houtmans au 06 12 34 56 78")], true);
    expect(rendu[0]?.body).not.toContain("Houtmans");
    expect(rendu[0]?.body).toBeTruthy();
  });

  it("gardent le type de l'activité : c'est lui qui rend l'historique lisible", () => {
    expect(activitesFictives([activite("x1", "peu importe")], true)[0]?.type).toBe("appel");
  });

  it("n'inventent pas de note là où le commercial n'en a pas écrit", () => {
    expect(activitesFictives([activite("x2", null)], true)[0]?.body).toBeNull();
    expect(activitesFictives([activite("x3", "")], true)[0]?.body).toBe("");
  });

  it("ne touchent à rien quand la bascule est éteinte", () => {
    const vraie = activite("x1", "Rappelé M. Houtmans");
    expect(activitesFictives([vraie], false)[0]).toEqual(vraie);
  });
});

describe("les manifestations d'intérêt", () => {
  const interet = {
    id: "i-1",
    contact_id: ID_A,
    contact_first_name: "François",
    contact_last_name: "Houtmans",
    contact_email: "francois@feelinkstudio.be",
    contact_phone: "+32495450020",
  };

  it("remplacent leur propre copie des coordonnées", () => {
    // `buyer_interests` duplique le contact au dépôt : substituer la table
    // `contacts` ne suffit pas à protéger ces colonnes-là.
    const rendu = JSON.stringify(interetFictif(interet));
    expect(rendu).not.toContain("Houtmans");
    expect(rendu).not.toContain("feelinkstudio");
    expect(rendu).not.toContain("32495450020");
  });

  it("portent le même alias que la fiche de contact", () => {
    // Sinon « Camille » dans la liste deviendrait « Marc » sur la page du bien,
    // et le tutoriel mentirait sur le fonctionnement de l'outil.
    const vu = interetFictif(interet);
    expect(vu.contact_first_name).toBe(pseudonyme(ID_A).prenom);
    expect(vu.contact_last_name).toBe(pseudonyme(ID_A).nom);
  });
});
