import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getMembersMap, memberDisplayName, type MemberInfo } from "@/modules/crm/data/queries";
import { maskContactValue } from "@/modules/crm/auth/roles";
import { dossierHorsMasquage, nomAbrege } from "@/modules/crm/auth/coordonnees";
import { coordonneesMasqueesDepuis } from "@/modules/crm/auth/coordonnees.server";
import { emailFictif, pseudonyme, telephoneFictif } from "@/modules/crm/demonstration";
import { modeDemonstrationActif } from "@/modules/crm/demonstration.server";
import type {
  BuyerInterestRow,
  BuyerReviewStatus,
  PropertyPublicConfigRow,
  PropertyPublicMediaRow,
  PropertyPublicSnapshotRow,
} from "@/lib/supabase/types";
import type { PublicPropertyContent } from "./snapshot";

/**
 * Couche de LECTURE de l'expérience publique & des intérêts acquéreurs. Toutes
 * les requêtes passent par le client serveur (JWT) : la RLS applique les
 * permissions (opérateur = tout ; agent = ses biens affectés). La readiness de
 * publication et la prévisualisation sont TOUJOURS calculées en base (jamais
 * réimplémentées ici).
 */

export interface PublicReadiness {
  ready: boolean;
  total: number;
  done: number;
  percent: number;
  checks: Record<string, boolean>;
}

function toPublicReadiness(data: unknown): PublicReadiness | null {
  if (!data || typeof data !== "object") return null;
  const r = data as Record<string, unknown>;
  if (typeof r.ready !== "boolean") return null;
  return data as PublicReadiness;
}

export interface PublicExperience {
  config: PropertyPublicConfigRow | null;
  media: PropertyPublicMediaRow[];
  readiness: PublicReadiness | null;
  preview: PublicPropertyContent | null;
  lastSnapshot: PropertyPublicSnapshotRow | null;
}

export async function getPublicExperience(propertyId: string): Promise<PublicExperience> {
  const supabase = await createSupabaseServerClient();
  const [{ data: config }, { data: media }, { data: readiness }, { data: preview }, { data: snap }] =
    await Promise.all([
      supabase.from("property_public_config").select("*").eq("property_id", propertyId).maybeSingle(),
      supabase
        .from("property_public_media")
        .select("*")
        .eq("property_id", propertyId)
        .eq("status", "actif")
        .order("sort_order", { ascending: true }),
      supabase.rpc("crm_property_public_readiness", { p_property_id: propertyId }),
      supabase.rpc("crm_property_public_preview", { p_property_id: propertyId }),
      supabase
        .from("property_public_snapshots")
        .select("*")
        .eq("property_id", propertyId)
        .order("version", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

  return {
    config: (config as PropertyPublicConfigRow | null) ?? null,
    media: Array.isArray(media) ? (media as PropertyPublicMediaRow[]) : [],
    readiness: toPublicReadiness(readiness),
    preview: (preview as PublicPropertyContent | null) ?? null,
    lastSnapshot: (snap as PropertyPublicSnapshotRow | null) ?? null,
  };
}

// --- Intérêts acquéreurs (réception opérationnelle minimale) -----------------

/**
 * Les champs d'une manifestation d'intérêt qui ont le droit de PARTIR DANS LE
 * NAVIGATEUR.
 *
 * `BuyerInterestsPanel` est un composant client : tout ce qu'on lui passe est
 * sérialisé dans la charge de la page, donc lisible dans le code source, dans
 * l'onglet réseau, et par n'importe quelle extension installée. Lui remettre la
 * ligne entière puis masquer à l'affichage ne masquait rien : la valeur réelle
 * était déjà partie. Le masquage se fait donc ici, avant le départ, comme dans
 * `modules/buyers/crm/queries.ts` et `modules/communications/queries.ts`.
 *
 * La liste est explicite, et volontairement courte : seulement ce que le
 * panneau affiche. N'y figurent pas les coordonnées — elles arrivent déjà
 * masquées dans `phoneMasked` / `emailMasked` —, ni `raw_answers` /
 * `normalized_answers`, qui rejouent le téléphone et l'e-mail tels qu'ils ont
 * été saisis, ni les scores internes, jamais communiqués.
 *
 * Ajouter un champ ici, c'est l'envoyer au navigateur. `queries.test.ts`
 * épingle cette frontière.
 */
export interface BuyerInterestClientFields {
  id: string;
  created_at: string;
  review_status: BuyerReviewStatus;
  priority: string | null;
  project_nature: string | null;
  budget_band: string | null;
  financing: string | null;
  purchase_horizon: string | null;
  decision_mode: string | null;
  availability: string | null;
  residence_country: string | null;
  residence_area: string | null;
  contact_preference: string | null;
  contact_recall_preference: string | null;
  reviewed_at: string | null;
  utm_source: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
}

export interface BuyerInterestView {
  interest: BuyerInterestClientFields;
  contactName: string;
  reviewerName: string | null;
  /**
   * Coordonnées **déjà masquées** : « •••• masqué » pour un rôle non autorisé,
   * jamais la valeur réelle. Le composant les affiche telles quelles — il n'a
   * plus de décision à prendre, et plus rien à masquer.
   */
  phoneMasked: string | null;
  emailMasked: string | null;
}

export interface BuyerInterestsSummary {
  items: BuyerInterestView[];
  total: number;
  nouveaux: number;
  prioritaires: number;
}

/**
 * Les colonnes lues en base. Les coordonnées en font partie — il faut la valeur
 * réelle pour pouvoir la rendre à qui y a droit —, mais elles s'arrêtent à cette
 * fonction : seule leur version masquée continue vers le composant.
 */
type InterestSourceRow = Pick<
  BuyerInterestRow,
  | keyof BuyerInterestClientFields
  | "reviewed_by"
  | "contact_id"
  | "contact_first_name"
  | "contact_last_name"
  | "contact_email"
  | "contact_email_raw"
  | "contact_phone"
  | "contact_phone_raw"
>;

const INTEREST_COLUMNS =
  "id, created_at, review_status, priority, project_nature, budget_band, financing, " +
  "purchase_horizon, decision_mode, availability, residence_country, residence_area, " +
  "contact_preference, contact_recall_preference, reviewed_at, reviewed_by, contact_id, " +
  "contact_first_name, contact_last_name, contact_email, contact_email_raw, " +
  "contact_phone, contact_phone_raw, utm_source, utm_campaign, utm_term, utm_content";

function buyerName(row: InterestSourceRow): string {
  const parts = [row.contact_first_name, row.contact_last_name].filter(Boolean);
  return parts.length ? parts.join(" ") : "Acquéreur";
}

/**
 * LE NOM, EN MODE DÉMONSTRATION.
 *
 * Les autres écrans substituent des lignes de `contacts` via `contactsFictifs`.
 * Ici c'est impossible : `buyer_interests` porte ses PROPRES colonnes
 * `contact_first_name` / `contact_last_name`, recopiées à la soumission du
 * formulaire. Elles ne sont pas des `ContactRow`, donc `contactsFictifs` ne les
 * a jamais vues — ce panneau était le seul du CRM à afficher de vrais noms
 * pendant qu'on filmait.
 *
 * La graine est `contact_id` quand il existe, et c'est le point : c'est la même
 * que celle des autres écrans, donc la même personne garde le même alias d'une
 * page à l'autre — ce que `demonstration.ts` promet. Sans contact rattaché, on
 * se rabat sur l'identifiant de la manifestation : l'alias est alors propre à
 * cette ligne, ce qui est exact (on ne sait pas la relier à quelqu'un).
 *
 * Les coordonnées ne sont pas traitées ici : `peutVoirLesCoordonnees` rend déjà
 * `false` en démonstration, donc elles sortent masquées comme partout ailleurs.
 */
function nomAffiche(
  row: InterestSourceRow,
  enDemonstration: boolean,
  masque = false,
): string {
  if (enDemonstration) {
    const { prenom, nom } = pseudonyme(row.contact_id ?? row.id);
    return masque ? `${prenom} ${nomAbrege(nom) ?? ""}`.trim() : `${prenom} ${nom}`;
  }
  if (!masque) return buyerName(row);
  /* Dossier masque : le prenom et l'initiale. De quoi distinguer deux lignes et
     en parler a un collegue, pas de quoi retrouver quelqu'un. */
  const parts = [row.contact_first_name, nomAbrege(row.contact_last_name)].filter(Boolean);
  return parts.length ? parts.join(" ") : "Acquéreur";
}

/** Ne recopie que les champs autorisés à traverser vers le navigateur. */
function toClientFields(row: InterestSourceRow): BuyerInterestClientFields {
  return {
    id: row.id,
    created_at: row.created_at,
    review_status: row.review_status,
    priority: row.priority,
    project_nature: row.project_nature,
    budget_band: row.budget_band,
    financing: row.financing,
    purchase_horizon: row.purchase_horizon,
    decision_mode: row.decision_mode,
    availability: row.availability,
    residence_country: row.residence_country,
    residence_area: row.residence_area,
    contact_preference: row.contact_preference,
    contact_recall_preference: row.contact_recall_preference,
    reviewed_at: row.reviewed_at,
    utm_source: row.utm_source,
    utm_campaign: row.utm_campaign,
    utm_term: row.utm_term,
    utm_content: row.utm_content,
  };
}

/**
 * `canViewContacts` vient de `peutVoirLesCoordonnees(session.roles)` : le rôle
 * décide, et la démonstration ne peut que retirer le droit. Il est **obligatoire**
 * — un appel qui l'oublierait ne compilerait pas, plutôt que de livrer en clair.
 */
export async function listBuyerInterests(
  propertyId: string,
  canViewContacts: boolean,
): Promise<BuyerInterestsSummary> {
  const supabase = await createSupabaseServerClient();
  const enDemonstration = await modeDemonstrationActif();
  const { data } = await supabase
    .from("buyer_interests")
    .select(INTEREST_COLUMNS)
    .eq("property_id", propertyId)
    .order("created_at", { ascending: false });
  const rows = Array.isArray(data) ? (data as unknown as InterestSourceRow[]) : [];

  let members: Map<string, MemberInfo> = new Map();
  if (rows.some((r) => r.reviewed_by)) {
    members = await getMembersMap();
  }

  /* LE MASQUAGE PAR DATE, SUR LE PANNEAU DES DEMANDES.
     C'est l'ecran ou les nouveaux leads apparaissent : il devait etre traite,
     et il l'est a part des autres pour la meme raison que la demonstration
     l'avait ete — `buyer_interests` porte ses PROPRES colonnes de contact,
     recopiees a la soumission, que `contactsMasques` ne voit pas.

     Le jour retenu est celui du DOSSIER, pas celui de la demande : une
     personne deja suivie avant la bascule qui reclique reste un dossier en
     cours, pas un nouveau lead. La lecture n'a lieu que s'il y a une bascule,
     donc elle ne coute rien a personne d'autre. */
  const masqueesDepuis = await coordonneesMasqueesDepuis();
  const jourDuDossierParContact = new Map<string, string | null>();
  if (masqueesDepuis) {
    const contactIds = [...new Set(rows.map((r) => r.contact_id).filter((v): v is string => !!v))];
    if (contactIds.length) {
      const { data: dossiers } = await supabase
        .from("buyer_profiles")
        .select("contact_id, created_at")
        .in("contact_id", contactIds);
      for (const d of (dossiers ?? []) as { contact_id: string; created_at: string }[]) {
        const connu = jourDuDossierParContact.get(d.contact_id);
        if (connu === undefined || (d.created_at ?? "") < (connu ?? "")) {
          jourDuDossierParContact.set(d.contact_id, d.created_at ?? null);
        }
      }
    }
  }
  /* Sans contact rattache, on se rabat sur la date de la demande elle-meme :
     c'est tout ce qu'on sait d'elle, et ne rien savoir ferme la porte. */
  const horsMasquage = (row: InterestSourceRow): boolean =>
    dossierHorsMasquage(
      masqueesDepuis,
      row.contact_id ? jourDuDossierParContact.get(row.contact_id) : row.created_at,
    );

  const items: BuyerInterestView[] = rows.map((row) => ({
    interest: toClientFields(row),
    contactName: nomAffiche(row, enDemonstration, !horsMasquage(row)),
    reviewerName: row.reviewed_by ? memberDisplayName(row.reviewed_by, members) : null,
    // Masquage CÔTÉ SERVEUR : la valeur réelle ne quitte jamais le serveur pour
    // un rôle non autorisé.
    /* EN DEMONSTRATION, ON SUBSTITUE AU LIEU DE MASQUER.
       Masquer une donnee qu'on remplace deja par ailleurs donne « •••• masque »
       a l'ecran : illisible dans un tutoriel, et surtout `numeroAppelable()`
       refuse alors d'en faire un lien, donc le bouton d'appel et le bouton
       WhatsApp s'eteignent — precisement ce qu'une video doit montrer. La
       graine suit `contact_id` pour que ces coordonnees aillent avec le nom
       affiche juste au-dessus. */
    phoneMasked: enDemonstration
      ? telephoneFictif(row.contact_id ?? row.id)
      : maskContactValue(
          row.contact_phone ?? row.contact_phone_raw,
          canViewContacts && horsMasquage(row),
        ),
    emailMasked: enDemonstration
      ? emailFictif(row.contact_id ?? row.id)
      : maskContactValue(
          row.contact_email ?? row.contact_email_raw,
          canViewContacts && horsMasquage(row),
        ),
  }));

  return {
    items,
    total: rows.length,
    nouveaux: rows.filter((r) => r.review_status === "nouveau").length,
    prioritaires: rows.filter((r) => r.priority === "prioritaire").length,
  };
}
