/**
 * Normalisation des coordonnées (téléphone, e-mail) et de texte libre.
 *
 * Objectif : conserver la saisie **brute** (preuve / RGPD) tout en produisant une
 * valeur **normalisée** stable pour le dédoublonnage. Aucune donnée personnelle
 * n'est journalisée ici ; ces fonctions sont pures et testables.
 */

import {
  isSupportedCountry,
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js";

/** Pays par défaut du funnel (marché français). */
export const DEFAULT_PHONE_COUNTRY: CountryCode = "FR";

/** Normalise un e-mail : découpe, minuscule, validation basique. Null si invalide. */
export function normalizeEmail(input: string | null | undefined): string | null {
  if (!input) return null;
  const value = input.trim().toLowerCase();
  // Validation volontairement simple et robuste (une seule « @ », un point après).
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRe.test(value)) return null;
  return value;
}

/** Convertit une entrée de pays en `CountryCode` valide, ou le pays par défaut. */
export function resolvePhoneCountry(
  country: string | null | undefined,
): CountryCode {
  if (typeof country === "string") {
    const upper = country.toUpperCase();
    if (isSupportedCountry(upper)) return upper as CountryCode;
  }
  return DEFAULT_PHONE_COUNTRY;
}

/**
 * Normalise un numéro de téléphone au format **E.164** (`+33625773592`) via
 * `libphonenumber-js` (fondé sur libphonenumber de Google). Le pays sélectionné
 * permet d'interpréter une saisie **nationale** (ex. « 06 25 77 35 92 » avec la
 * France). Retourne `null` si le numéro n'est pas un numéro **valide** pour le
 * pays donné (validation réelle, pas seulement une longueur plausible).
 */
export function normalizePhone(
  input: string | null | undefined,
  country: string | null | undefined = DEFAULT_PHONE_COUNTRY,
): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;

  const parsed = parsePhoneNumberFromString(trimmed, resolvePhoneCountry(country));
  if (parsed && parsed.isValid()) return parsed.number; // format E.164
  return null;
}

/** Vrai si l'entrée est un numéro **valide** pour le pays donné. */
export function isValidPhone(
  input: string | null | undefined,
  country: string | null | undefined = DEFAULT_PHONE_COUNTRY,
): boolean {
  return normalizePhone(input, country) !== null;
}

/**
 * Formatage **international lisible** d'un numéro (`+33 6 25 77 35 92`), avec
 * indicatif international, pour l'affichage humain (alertes, fiches). Retombe sur
 * l'E.164 (`+33625773592`) si le formatage détaillé échoue, et sur `null` si le
 * numéro n'est pas valide. Ne tronque jamais le numéro.
 */
export function formatPhoneInternational(
  input: string | null | undefined,
  country: string | null | undefined = DEFAULT_PHONE_COUNTRY,
): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;
  const parsed = parsePhoneNumberFromString(trimmed, resolvePhoneCountry(country));
  if (!parsed || !parsed.isValid()) return null;
  return parsed.formatInternational() || parsed.number;
}

/** Nettoie un texte libre court (espaces multiples, bornage de longueur). */
export function normalizeText(
  input: string | null | undefined,
  maxLength = 200,
): string | null {
  if (!input) return null;
  const value = input.replace(/\s+/g, " ").trim();
  if (value.length === 0) return null;
  return value.slice(0, maxLength);
}

/** Normalise un code postal (chiffres/lettres, majuscules, sans espaces superflus). */
export function normalizePostalCode(
  input: string | null | undefined,
): string | null {
  if (!input) return null;
  const value = input.replace(/\s+/g, " ").trim().toUpperCase();
  return value.length === 0 ? null : value.slice(0, 16);
}

/**
 * LE PAYS D'UN NUMÉRO, DÉDUIT DU NUMÉRO LUI-MÊME.
 *
 * `libphonenumber-js` lit l'indicatif et rend le code ISO du pays. On ne
 * maintient donc aucune table d'indicatifs : elle serait fausse le jour où un
 * pays en ajoute un, et elle ne saurait pas distinguer les pays qui partagent
 * le même (+1 aux États-Unis et au Canada, +7 en Russie et au Kazakhstan).
 *
 * Renvoie `null` dans deux cas qu'il ne faut pas confondre, et que
 * `etatDuNumero` sépare : le numéro est invalide, ou il est valide mais son
 * indicatif est partagé et la bibliothèque ne tranche pas.
 */
export function paysDuNumero(
  input: string | null | undefined,
  country: string | null | undefined = DEFAULT_PHONE_COUNTRY,
): CountryCode | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;
  const parsed = parsePhoneNumberFromString(trimmed, resolvePhoneCountry(country));
  if (!parsed || !parsed.isValid()) return null;
  return parsed.country ?? null;
}

/** Ce qu'on sait d'un numéro, pour l'afficher sans mentir. */
export type EtatDuNumero =
  /** Valide, et on sait d'où il vient. */
  | { readonly valide: true; readonly pays: CountryCode; readonly indicatif: string }
  /** Valide, mais l'indicatif est partagé : on montre l'indicatif, pas un drapeau. */
  | { readonly valide: true; readonly pays: null; readonly indicatif: string }
  /** Ne correspond à aucun numéro attribuable. */
  | { readonly valide: false };

/**
 * L'état d'un numéro en une passe.
 *
 * Le formulaire rejette déjà les numéros invalides à la saisie : les numéros
 * en base sont donc tous valides aujourd'hui. Ce contrôle sert aux entrées qui
 * n'empruntent pas le formulaire — import, reprise, saisie manuelle — et il
 * évite d'afficher un drapeau déduit d'un numéro qui n'en est pas un.
 */
export function etatDuNumero(
  input: string | null | undefined,
  country: string | null | undefined = DEFAULT_PHONE_COUNTRY,
): EtatDuNumero {
  if (!input) return { valide: false };
  const trimmed = input.trim();
  if (trimmed.length === 0) return { valide: false };
  const parsed = parsePhoneNumberFromString(trimmed, resolvePhoneCountry(country));
  if (!parsed || !parsed.isValid()) return { valide: false };
  const indicatif = `+${parsed.countryCallingCode}`;
  return parsed.country
    ? { valide: true, pays: parsed.country, indicatif }
    : { valide: true, pays: null, indicatif };
}
