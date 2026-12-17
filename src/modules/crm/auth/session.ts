import { redirect } from "next/navigation";
import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { clesDeSignature } from "@/lib/supabase/jwks";
import { hasCrmAccess, type CrmRole } from "./roles";

/**
 * Session CRM résolue **côté serveur**. Contient l'utilisateur authentifié et
 * ses rôles actifs (lus en base via `crm_active_roles`, jamais depuis le client).
 */
export interface CrmSession {
  userId: string;
  email: string | null;
  roles: string[];
  /** Photo de profil du membre, si sa fiche en porte une. */
  avatarUrl: string | null;
  /**
   * Jour de bascule du masquage des coordonnées, « AAAA-MM-JJ », ou `null`.
   *
   * Les dossiers créés à partir de ce jour ont leurs coordonnées masquées pour
   * ce membre, et sont pour lui en lecture seule. `null` — le cas de tout le
   * monde — ne masque rien.
   *
   * Portée par la session plutôt que relue par écran : les pages l'ont déjà
   * sous la main, cela évite un aller-retour par rendu, et surtout aucun écran
   * ne peut l'oublier faute de l'avoir demandée.
   */
  coordonneesMasqueesDepuisLe: string | null;
}

/**
 * Récupère la session courante, ou `null` si non authentifié. `getUser()`
 * revalide le jeton auprès du serveur Auth (ne fait pas confiance au cookie
 * seul). `cache()` évite les allers-retours multiples dans un même rendu.
 */
export const getCrmSession = cache(async (): Promise<CrmSession | null> => {
  const cles = await clesDeSignature();
  const supabase = await createSupabaseServerClient();

  // Signature vérifiée sur place (ES256), sans interroger le serveur Auth.
  // Voir `src/lib/supabase/middleware.ts` pour ce que ce choix implique.
  const { data: jeton } = await supabase.auth.getClaims(undefined, {
    keys: cles,
  });
  const identifiant = jeton?.claims?.sub;
  if (typeof identifiant !== "string" || identifiant === "") return null;

  /*
   * UNE SEULE LECTURE POUR LES RÔLES ET LA PHOTO.
   *
   * C'étaient deux appels : `crm_active_roles()` puis
   * `crm_list_member_avatars()`, qui rapatriait la photo de TOUS les membres
   * pour n'en garder qu'une. Deux allers-retours réseau, sur chaque page, pour
   * deux lectures de la même table.
   *
   * En cas d'échec, on ne rend aucun rôle : la porte se ferme, elle ne s'ouvre
   * pas. `requireCrmSession` renverra alors vers l'écran « accès non
   * autorisé », ce qui est le bon comportement si la base est injoignable.
   */
  const { data: ouverture } = await supabase.rpc("crm_session_bootstrap");
  const ligne = Array.isArray(ouverture) ? ouverture[0] : null;
  const roles = Array.isArray(ligne?.roles) ? (ligne.roles as string[]) : [];
  const avatarUrl = ligne?.avatar_url ?? null;
  const coordonneesMasqueesDepuisLe = ligne?.coordonnees_masquees_depuis_le ?? null;

  const courriel = jeton?.claims?.email;

  return {
    userId: identifiant,
    email: typeof courriel === "string" ? courriel : null,
    roles,
    avatarUrl,
    coordonneesMasqueesDepuisLe,
  };
});

/**
 * Exige une session CRM autorisée (utilisateur authentifié **et** disposant d'un
 * membership actif). Redirige sinon :
 *  - non authentifié → `/connexion` ;
 *  - authentifié mais sans rôle/organisation → `/connexion?error=acces`.
 *
 * L'autorisation est donc vérifiée côté serveur à chaque rendu de page CRM.
 */
export async function requireCrmSession(
  redirectTo = "/crm",
): Promise<CrmSession> {
  const session = await getCrmSession();
  if (!session) {
    redirect(`/connexion?redirect=${encodeURIComponent(redirectTo)}`);
  }
  // Authentifié mais sans membership active (jamais invité, invitation non
  // acceptée, ou accès désactivé) → écran dédié « Accès non autorisé ». On ne
  // renvoie PAS vers /connexion (l'utilisateur EST connecté) afin d'éviter toute
  // boucle de redirection avec le middleware.
  if (!hasCrmAccess(session.roles)) {
    redirect("/acces");
  }
  return session;
}

/** Exige un rôle précis (sinon redirige vers le tableau de bord). */
export async function requireCrmRole(
  required: readonly CrmRole[],
  redirectTo = "/crm",
): Promise<CrmSession> {
  const session = await requireCrmSession(redirectTo);
  const ok = session.roles.some((r) =>
    (required as readonly string[]).includes(r),
  );
  if (!ok) redirect("/crm");
  return session;
}
