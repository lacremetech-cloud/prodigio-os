import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/config";
import { lireTranchesDuFormulaire, type TrancheBudget } from "@/modules/buyers/funnel/tranches";
import type { PublicPropertyContent, PublicPropertySnapshot } from "./snapshot";

/**
 * Lectures PUBLIQUES (anon) de l'expérience publiée. Passent par la fonction
 * SECURITY DEFINER `public_property_by_slug`, qui ne renvoie QUE le snapshot EN
 * LIGNE d'un bien PUBLIÉ — jamais un brouillon, une prévisualisation ou un bien
 * dépublié, et jamais de donnée privée. Aucune table n'est lue directement.
 */

function isContent(value: unknown): value is PublicPropertyContent {
  return !!value && typeof value === "object";
}

/** Renvoie le snapshot publié pour un slug, ou `null` (bien inexistant/dépublié). */
export async function getPublishedProperty(
  slug: string,
): Promise<PublicPropertySnapshot | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("public_property_by_slug", { p_slug: slug });
  if (error || !data || typeof data !== "object") return null;
  const env = data as Record<string, unknown>;
  if (!isContent(env.content)) return null;
  return {
    slug: String(env.slug ?? slug),
    version: typeof env.version === "number" ? env.version : 0,
    seo_index: env.seo_index === true,
    published_at: typeof env.published_at === "string" ? env.published_at : "",
    content: env.content,
  };
}

/** Slugs publiés & indexables (sitemap). Vide si Supabase non configuré. */
export async function getIndexableProperties(): Promise<
  { slug: string; publishedAt: string | null }[]
> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("public_indexable_properties");
  if (error || !Array.isArray(data)) return [];
  return (data as { slug: string; published_at: string | null }[]).map((r) => ({
    slug: r.slug,
    publishedAt: r.published_at,
  }));
}

/**
 * Contexte MINIMAL du formulaire acquéreur pour un slug donné.
 *
 * Délibérément pauvre : le nom du bien n'apparaît que si la vitrine est
 * **publiée**, la brochure n'est annoncée que par sa disponibilité, et aucun
 * prix, adresse ou contenu non validé n'en sort. Une personne qui devine un
 * slug ne doit rien apprendre du bien.
 *
 * Renvoie `null` quand le slug est inconnu, ou quand le formulaire est inactif
 * et la vitrine non publiée — la route rend alors un 404 propre.
 */
export interface BuyerFormContext {
  slug: string;
  publicName: string | null;
  published: boolean;
  brochureAvailable: boolean;
  /**
   * Couleur du bouton pour ce bien, en `#RRGGBB`, ou `null` pour la couleur
   * par défaut. **Revalidée ici** : la valeur finit dans un attribut `style`,
   * et une contrainte de base peut être levée d'un `alter table`.
   */
  accent: string | null;
  allowedOrigins: string[];
}

/** `#RRGGBB`, et rien d'autre. */
const ACCENT_VALIDE = /^#[0-9a-fA-F]{6}$/;

/**
 * Mémoire courte de la configuration publique, par bien.
 *
 * La page du formulaire est rendue à la demande, et elle attendait la base
 * avant d'écrire le premier octet. Pendant ce temps, le visiteur regarde un
 * cadre vide dans une modale qu'il vient d'ouvrir — c'est là qu'on le perd.
 *
 * Une minute, la même durée que la mémoire des origines autorisées dans le
 * middleware, pour que les deux ne se contredisent jamais plus d'un instant.
 * Un échec n'est jamais mis en mémoire : une base momentanément injoignable ne
 * doit pas rendre un formulaire introuvable pendant une minute.
 */
const DUREE_MEMOIRE_MS = 60_000;
const memoireContexte = new Map<string, { contexte: BuyerFormContext; expire: number }>();

export async function getBuyerFormContext(slug: string): Promise<BuyerFormContext | null> {
  if (!isSupabaseConfigured()) return null;

  const connu = memoireContexte.get(slug);
  if (connu && connu.expire > Date.now()) return connu.contexte;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("buyer_form_context", { p_slug: slug });
  if (error || !data || typeof data !== "object") return null;

  const row = data as Record<string, unknown>;
  const resolved = typeof row.slug === "string" ? row.slug : null;
  if (!resolved) return null;

  const contexte: BuyerFormContext = {
    slug: resolved,
    publicName: typeof row.public_name === "string" ? row.public_name : null,
    published: row.published === true,
    brochureAvailable: row.brochure_available === true,
    accent:
      typeof row.accent === "string" && ACCENT_VALIDE.test(row.accent) ? row.accent : null,
    allowedOrigins: Array.isArray(row.allowed_origins)
      ? row.allowed_origins.filter((o): o is string => typeof o === "string")
      : [],
  };

  memoireContexte.set(slug, { contexte, expire: Date.now() + DUREE_MEMOIRE_MS });
  return contexte;
}

/**
 * Les tranches de budget que le formulaire de ce bien propose aujourd'hui,
 * réglées dans les données du pilotage (migration du 28/11/2026). Jamais la
 * cible : elle reste au pilotage.
 *
 * `null` — le formulaire garde alors ses réponses d'aujourd'hui — sans réglage,
 * pour un réglage illisible, ou si la base n'a pas encore la migration : une
 * panne ici ne doit jamais coûter une demande. Lu à part du contexte, que la
 * mesure des visites appelle aussi et qui n'en a pas besoin ; même mémoire
 * courte, et un échec n'y est jamais gardé.
 */
const memoireBudget = new Map<string, { tranches: TrancheBudget[] | null; expire: number }>();

export async function getBuyerFormBudget(slug: string): Promise<TrancheBudget[] | null> {
  if (!isSupabaseConfigured()) return null;

  const connu = memoireBudget.get(slug);
  if (connu && connu.expire > Date.now()) return connu.tranches;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("buyer_form_budget", { p_slug: slug });
  if (error) return null;

  const tranches = lireTranchesDuFormulaire(data);
  memoireBudget.set(slug, { tranches, expire: Date.now() + DUREE_MEMOIRE_MS });
  return tranches;
}
