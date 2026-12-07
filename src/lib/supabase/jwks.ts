import type { JWK } from "@supabase/supabase-js";

import { env, isSupabaseConfigured } from "@/config";

/**
 * LES CLÉS PUBLIQUES DE SIGNATURE, GARDÉES EN MÉMOIRE.
 *
 * POURQUOI CE FICHIER EXISTE.
 *
 * `getClaims()` peut vérifier un jeton localement, sans demander son avis au
 * serveur Auth — à condition de disposer de la clé publique correspondante. La
 * bibliothèque sait aller la chercher toute seule, mais elle la range dans
 * l'instance du client Supabase. Or Next crée une instance PAR REQUÊTE : ce
 * cache serait donc toujours vide, et on aurait simplement remplacé un
 * aller-retour réseau par un autre. On garde donc les clés ici, au niveau du
 * module, c'est-à-dire pour toute la durée de vie du processus serveur.
 *
 * CE QU'ON MET EN CACHE N'EST PAS UN SECRET : une clé publique de vérification,
 * publiée par Supabase à une adresse ouverte. Elle ne permet pas de signer un
 * jeton, seulement d'en contrôler la signature.
 *
 * LA ROTATION SE RÉGLE TOUTE SEULE. Si Supabase change de clé, les jetons
 * portent un nouvel identifiant (`kid`) que notre cache ne contient pas : la
 * bibliothèque retombe alors sur son propre téléchargement. Rien ne casse, on
 * perd juste un aller-retour le temps que le cache se renouvelle.
 */

/**
 * On contrôle la forme au lieu de l'affirmer : ce qui revient du réseau n'est
 * pas forcément ce qu'on attend, et un `as JWK[]` le masquerait.
 */
function estUneCle(valeur: unknown): valeur is JWK {
  if (typeof valeur !== "object" || valeur === null) return false;
  const c = valeur as Record<string, unknown>;
  return typeof c.kty === "string" && Array.isArray(c.key_ops);
}

/** Dix minutes : assez long pour que le cache serve, assez court pour suivre
 *  une rotation de clé sans intervention. */
const DUREE_DE_VIE_MS = 10 * 60 * 1000;

let clesEnCache: JWK[] | null = null;
let poseesA = 0;
let telechargementEnCours: Promise<JWK[] | null> | null = null;

async function telecharger(): Promise<JWK[] | null> {
  try {
    const reponse = await fetch(
      `${env.NEXT_PUBLIC_SUPABASE_URL as string}/auth/v1/.well-known/jwks.json`,
      { cache: "no-store" },
    );
    if (!reponse.ok) return null;
    const corps = (await reponse.json()) as { keys?: unknown };
    const cles = Array.isArray(corps.keys) ? corps.keys.filter(estUneCle) : [];
    if (cles.length === 0) return null;
    clesEnCache = cles;
    poseesA = Date.now();
    return clesEnCache;
  } catch {
    // Panne réseau : on ne lève pas. L'appelant rendra `undefined` ou des clés
    // périmées, et la bibliothèque se rabattra sur le serveur Auth. Une
    // authentification ne doit jamais échouer parce qu'un cache est vide.
    return null;
  }
}

/**
 * Les clés à passer à `getClaims()`. Rend `undefined` si on ne les a pas :
 * la vérification se fera alors par le réseau, comme avant — plus lentement,
 * jamais moins sûrement.
 */
export async function clesDeSignature(): Promise<JWK[] | undefined> {
  if (!isSupabaseConfigured()) return undefined;

  if (clesEnCache && Date.now() - poseesA < DUREE_DE_VIE_MS) return clesEnCache;

  // Un seul téléchargement à la fois, même si dix requêtes arrivent ensemble
  // au démarrage d'une instance.
  telechargementEnCours ??= telecharger().finally(() => {
    telechargementEnCours = null;
  });

  const fraiches = await telechargementEnCours;
  // Si le téléchargement a échoué, on préfère des clés périmées à rien : elles
  // restent valides tant que Supabase n'a pas tourné sa clé, et le `kid`
  // protège contre le cas où il l'aurait fait.
  return fraiches ?? clesEnCache ?? undefined;
}
