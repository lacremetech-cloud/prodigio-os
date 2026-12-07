/**
 * MODE DÉMONSTRATION — filmer le CRM sans filmer ses clients.
 *
 * Pourquoi ce module existe : on veut tourner des tutoriels vidéo du CRM. Or
 * chaque écran utile est couvert de vraies coordonnées — un nom, un portable,
 * une adresse. Flouter après coup est illusoire : il suffit d'une seconde de
 * scroll non masquée pour diffuser le numéro d'un acquéreur.
 *
 * LE CHOIX : REMPLACER, PAS BARRER.
 *
 * Le masquage existant (`maskContactValue`) rend « •••• masqué ». C'est juste
 * pour un rôle sans droits, mais illisible dans un tutoriel : un écran de pavés
 * noirs n'apprend rien, on ne comprend plus ce qu'on regarde. Ici on substitue
 * donc une identité plausible. L'écran reste lisible, et rien de réel ne
 * s'affiche.
 *
 * LA SUBSTITUTION EST DÉTERMINISTE, ET C'EST TOUT L'INTÉRÊT.
 *
 * Le même contact reçoit toujours le même alias, d'un écran à l'autre et d'une
 * prise à l'autre. « Camille Mercier » dans la liste est « Camille Mercier » sur
 * sa fiche et dans le pipeline. Un alias tiré au hasard à chaque rendu rendrait
 * le montage incompréhensible — et trahirait le procédé.
 *
 * CE QUE CE MODULE NE FAIT PAS.
 *
 * Il ne protège pas contre un utilisateur hostile : la bascule est un confort
 * de présentation, pas un droit. Le vrai cloisonnement reste la RLS et
 * `canViewContactDetails`. Ici, le but est qu'une caméra ne capte rien de réel.
 */

/** Cookie lu côté serveur : le masquage a lieu AVANT le rendu, pas après. */
export const COOKIE_DEMONSTRATION = "crm-demonstration";

export function estEnDemonstration(valeur: string | null | undefined): boolean {
  return valeur === "1";
}

/** Chaîne cookie. Durée courte à dessein : on filme, on oublie, on repart. */
export function cookieDemonstration(actif: boolean): string {
  const age = actif ? 60 * 60 * 8 : 0;
  return `${COOKIE_DEMONSTRATION}=${actif ? "1" : "0"}; path=/; max-age=${age}; samesite=lax`;
}

/* ---------------------------------------------------------------------------
   L'EMPREINTE : UN ALIAS STABLE, SANS DÉPENDANCE NI ALÉA.

   FNV-1a sur l'identifiant. Ce n'est pas une fonction cryptographique et elle
   n'a pas à l'être : on ne protège rien, on choisit une ligne dans une liste.
   Ce qui compte, c'est qu'elle rende toujours le même nombre pour le même
   identifiant, sans état et sans appel réseau.
--------------------------------------------------------------------------- */
export function empreinte(graine: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < graine.length; i++) {
    h ^= graine.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Des prénoms et des noms ordinaires, volontairement.
 *
 * Pas de « Jean Dupont » ni de « John Doe » : un nom de farce signale au
 * spectateur qu'il regarde une maquette, et on ne croit plus à la démonstration.
 * Pas non plus de nom célèbre, qui désignerait quelqu'un de réel.
 */
const PRENOMS = [
  "Camille", "Julien", "Sophie", "Marc", "Élodie", "Thomas", "Laure", "Nicolas",
  "Hélène", "Antoine", "Claire", "Vincent", "Marine", "Olivier", "Sarah", "Benoît",
] as const;

const NOMS = [
  "Mercier", "Lambert", "Fontaine", "Rousseau", "Garnier", "Perrin", "Chevalier",
  "Barbier", "Deschamps", "Meunier", "Carpentier", "Delaunay", "Marchand",
  "Bonnet", "Leroy", "Vasseur",
] as const;

const SOCIETES = [
  "Atelier Mistral", "Cabinet Verdeau", "Studio Lacroix", "Groupe Ravel",
  "Maison Tournier", "Bureau Solène", "Agence Perrot", "Comptoir Vallin",
] as const;

/**
 * Choisit une entrée par son empreinte.
 *
 * `noUncheckedIndexedAccess` est actif : un accès indexé rend `T | undefined`,
 * et il a raison — rien ne prouve au compilateur que la liste n'est pas vide.
 * On le lui prouve ici une fois, avec un repli explicite, plutôt que de semer
 * des `!` à chaque appel. Les listes sont des constantes du module : le repli
 * ne sert jamais, mais il existe.
 */
function pioche<T>(liste: readonly T[], rang: number, defaut: T): T {
  return liste.length === 0 ? defaut : (liste[rang % liste.length] ?? defaut);
}

export interface Pseudonyme {
  prenom: string;
  nom: string;
}

export function pseudonyme(id: string): Pseudonyme {
  const h = empreinte(id);
  return {
    prenom: pioche(PRENOMS, h, "Camille"),
    // Décalage pour que deux identifiants proches ne partagent pas le nom.
    nom: pioche(NOMS, h >>> 8, "Mercier"),
  };
}

export function societeFictive(id: string): string {
  return pioche(SOCIETES, empreinte(id) >>> 16, "Atelier Mistral");
}

/**
 * E-MAIL : `example.com`, ET RIEN D'AUTRE.
 *
 * Le domaine `example.com` est réservé par la RFC 2606 : il n'appartient à
 * personne et ne peut pas en appartenir. Un `@exemple.fr` d'apparence innocente
 * est, lui, un domaine ordinaire que quelqu'un peut déposer — et recevoir alors
 * le courrier qu'un spectateur du tutoriel lui enverrait.
 */
export function emailFictif(id: string): string {
  const { prenom, nom } = pseudonyme(id);
  const sansAccent = (s: string) =>
    s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  return `${sansAccent(prenom)}.${sansAccent(nom)}@example.com`;
}

/**
 * TÉLÉPHONE : BIEN FORMÉ, POUR QUE LES BOUTONS VIVENT.
 *
 * Première version : on rendait le gabarit sans les chiffres, pour qu'aucun
 * spectateur ne puisse composer ce qu'il voit. C'était prudent et c'était une
 * erreur : `numeroAppelable()` refuse un numéro masqué, donc le bouton
 * d'appel et le bouton WhatsApp devenaient inertes. Or ces deux boutons sont
 * exactement ce qu'un tutoriel doit montrer — ils sont le geste quotidien du
 * commercial. Un écran qui les désactive n'enseigne rien.
 *
 * On rend donc un numéro de forme valide, et volontairement transparent :
 * `06 00 00 00 ..`. Aucun humain ne le prend pour un vrai, et tout le reste de
 * l'interface se comporte comme en production.
 *
 * RÉSERVE ASSUMÉE : aucune plage française réservée à la fiction n'a pu être
 * vérifiée auprès de l'Arcep. Ce numéro a donc une forme composable, même si
 * son motif le signale comme factice.
 */
export function telephoneFictif(graine = "0"): string {
  const n = empreinte(graine) % 100;
  return `06 00 00 00 ${String(n).padStart(2, "0")}`;
}

/* ---------------------------------------------------------------------------
   LES NOTES : DU FAUX ÉCRIT À LA MAIN.

   Un champ se masque, un texte libre non. Une note d'appel contient le nom, le
   numéro, parfois l'adresse — en toutes lettres, au milieu d'une phrase. Aucune
   substitution automatique n'est fiable là-dessus.

   Les blanchir donnerait des fiches vides, et une fiche vide n'apprend rien :
   montrer à quoi ressemble une note est justement ce qu'un tutoriel doit faire.
   On affiche donc de vraies-fausses notes, écrites pour l'occasion, choisies
   elles aussi de façon déterministe pour qu'une fiche garde son histoire d'une
   prise à l'autre.
--------------------------------------------------------------------------- */
const NOTES_EXEMPLE = [
  "Joint au premier appel. Cherche une résidence secondaire pour l'été, vient de vendre un appartement à Lyon. Disponible pour visiter un samedi.",
  "Message laissé sur répondeur. Rappeler en fin de journée, il travaille en atelier la matinée.",
  "Couple, décision à deux. Madame connaît déjà le secteur, monsieur découvre. Le jardin est leur critère principal, la piscine leur est indifférente.",
  "Financement : apport confortable, prêt déjà étudié avec leur banque. Pas de bien à vendre d'abord, donc pas de condition suspensive de ce côté.",
  "Visite faite samedi. Très bonne impression sur le volume, réserve sur la distance au centre. Doivent en reparler et me rappellent en milieu de semaine.",
  "A reporté deux fois. Projet réel mais pas d'échéance : à garder au chaud, relancer au printemps plutôt que d'insister maintenant.",
  "Demande les diagnostics et le montant de la taxe foncière avant de se déplacer. Envoyés le jour même.",
  "Deuxième visite avec son architecte. Discute de l'ouverture côté nord et du coût d'une véranda. Signe d'un intérêt sérieux.",
] as const;

export function noteFictive(id: string): string {
  return pioche(NOTES_EXEMPLE, empreinte(id), "Note masquée pendant la démonstration.");
}

/* ---------------------------------------------------------------------------
   LA SUBSTITUTION D'UN CONTACT.

   Générique à dessein : les requêtes manipulent tantôt un `ContactRow` complet,
   tantôt un `Partial<ContactRow>` (la messagerie ne lit que trois colonnes). On
   ne remplace donc que les champs présents, et on garde l'identifiant — c'est
   lui qui fait tenir les jointures, et il ne dit rien de personne.
--------------------------------------------------------------------------- */
export interface ContactSubstituable {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  company_name?: string | null;
  email?: string | null;
  phone?: string | null;
}

export function contactFictif<T extends ContactSubstituable>(contact: T): T {
  const { prenom, nom } = pseudonyme(contact.id);
  const sortie = { ...contact };

  // `in` et non une vérification de nullité : une colonne absente de la requête
  // ne doit pas apparaître dans l'objet rendu, sinon on invente une donnée là
  // où l'appelant n'en attendait aucune.
  if ("first_name" in contact) sortie.first_name = prenom;
  if ("last_name" in contact) sortie.last_name = nom;
  if ("email" in contact) sortie.email = contact.email == null ? null : emailFictif(contact.id);
  if ("phone" in contact) sortie.phone = contact.phone == null ? null : telephoneFictif(contact.id);
  if ("company_name" in contact) {
    sortie.company_name = contact.company_name == null ? null : societeFictive(contact.id);
  }
  return sortie;
}

/** Applique la substitution à une liste, ou la rend telle quelle si inactive. */
export function contactsFictifs<T extends ContactSubstituable>(
  contacts: readonly T[],
  actif: boolean,
): T[] {
  return actif ? contacts.map(contactFictif) : [...contacts];
}

/**
 * Les activités : on remplace le corps, on garde tout le reste.
 *
 * Le type (« appel », « note »), l'issue, la date et l'auteur ne désignent
 * personne : les laisser intacts préserve l'allure de l'historique, qui est
 * précisément ce qu'un tutoriel doit montrer. Seul `body`, texte libre saisi à
 * la main, peut contenir un nom ou un numéro — c'est lui qu'on substitue.
 *
 * Une activité sans corps en reste dépourvue : inventer une note là où le
 * commercial n'en a pas écrit donnerait une fausse idée du travail réel.
 */
export function activitesFictives<T extends { id: string; body?: string | null }>(
  activites: readonly T[],
  actif: boolean,
): T[] {
  if (!actif) return [...activites];
  return activites.map((a) =>
    a.body == null || a.body === "" ? { ...a } : { ...a, body: noteFictive(a.id) },
  );
}

/* ---------------------------------------------------------------------------
   LES MANIFESTATIONS D'INTÉRÊT PORTENT LEUR PROPRE COPIE DES COORDONNÉES.

   `buyer_interests` duplique le nom, l'e-mail et le téléphone au moment du
   dépôt — c'est voulu : on garde ce que la personne a écrit CE jour-là, même
   si sa fiche de contact change ensuite. Substituer la table `contacts` ne
   suffit donc pas : un écran qui lit ces colonnes-là afficherait la vraie
   donnée. C'est le cas du panneau d'intérêts d'une page bien, qui est de
   surcroît un composant client.

   On sème sur `contact_id` quand il existe, pour que la manifestation et la
   fiche portent le MÊME alias. Sans ça, « Camille Delaunay » dans la liste
   deviendrait « Marc Garnier » sur la page du bien, et le tutoriel mentirait
   sur le fonctionnement de l'outil.
--------------------------------------------------------------------------- */
export interface InteretSubstituable {
  id: string;
  contact_id?: string | null;
  contact_first_name?: string | null;
  contact_last_name?: string | null;
  contact_email?: string | null;
  contact_email_raw?: string | null;
  contact_phone?: string | null;
  contact_phone_raw?: string | null;
}

export function interetFictif<T extends InteretSubstituable>(interet: T): T {
  const graine = interet.contact_id ?? interet.id;
  const { prenom, nom } = pseudonyme(graine);
  const sortie = { ...interet };
  if ("contact_first_name" in interet) sortie.contact_first_name = prenom;
  if ("contact_last_name" in interet) sortie.contact_last_name = nom;
  for (const champ of ["contact_email", "contact_email_raw"] as const) {
    if (champ in interet && interet[champ] != null) sortie[champ] = emailFictif(graine);
  }
  for (const champ of ["contact_phone", "contact_phone_raw"] as const) {
    if (champ in interet && interet[champ] != null) sortie[champ] = telephoneFictif(graine);
  }
  return sortie;
}

export function interetsFictifs<T extends InteretSubstituable>(
  interets: readonly T[],
  actif: boolean,
): T[] {
  return actif ? interets.map(interetFictif) : [...interets];
}
