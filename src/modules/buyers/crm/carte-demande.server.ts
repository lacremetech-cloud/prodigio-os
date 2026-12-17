import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { toutesLesLignes } from "@/lib/supabase/pages";
import type { PropertyRow } from "@/lib/supabase/types";

import {
  type BienCompare,
  type Ecart,
  type LigneCarte,
  type RubriqueCarte,
  ecartsAvecLeBien,
  rubriquesDeLaCarte,
} from "./carte-demande";

/**
 * LA LECTURE DE LA CARTE DE LA DEMANDE.
 *
 * Deux requêtes, pas davantage : le rapport lui-même, et la liste des biens
 * pour le sélecteur. Les comptes sont faits EN BASE — faire remonter 1 700
 * dossiers pour les additionner dans Node coûterait une seconde à chaque
 * ouverture, et il faudrait réimplémenter le périmètre de visibilité au
 * passage.
 *
 * Aucun test de droits ici, et c'est voulu : `crm_carte_demande` est
 * `security invoker`, les biens sont lus sous RLS. Chacun ne compte que ce
 * qu'il voit, et il n'y a aucune règle à oublier.
 */

export interface BienDeLaCarte {
  id: string;
  label: string;
  city: string | null;
}

export interface CarteDeLaDemande {
  rubriques: RubriqueCarte[];
  ecarts: Ecart[];
  /** Les biens que l'utilisateur peut choisir dans le filtre. */
  biens: BienDeLaCarte[];
  /** Le bien retenu, s'il en a retenu un. */
  bienRetenu: (BienDeLaCarte & BienCompare) | null;
  /** Dossiers comptés, c'est-à-dire la taille du périmètre. */
  dossiers: number;
  /** Vrai quand la base n'a rien répondu : on le dit plutôt que d'afficher 0. */
  enErreur: boolean;
}

/** Le portefeuille tient en quelques dizaines de biens ; la marge est large. */
const PLAFOND_BIENS = 2_000;

function labelDuBien(p: PropertyRow): string {
  return p.commercial_title || p.project_name || "Bien sans nom";
}

export async function chargerCarteDeLaDemande(
  propertyId: string | null,
  depuis: string | null,
  jusqua: string | null,
): Promise<CarteDeLaDemande> {
  const supabase = await createSupabaseServerClient();

  const [rapport, biens] = await Promise.all([
    supabase.rpc("crm_carte_demande", {
      p_property_id: propertyId,
      p_depuis: depuis,
      p_jusqua: jusqua,
    }),
    /* Toute lecture de liste passe par la pagination : l'API plafonne à 1 000
       lignes SANS erreur, et un portefeuille qui grandit ferait disparaître les
       derniers biens du sélecteur en silence. */
    toutesLesLignes<PropertyRow>(
      (de, a) => supabase.from("properties").select("*").order("id").range(de, a),
      PLAFOND_BIENS,
    ),
  ]);

  const lignes = (rapport.data ?? []) as LigneCarte[];
  const rubriques = rubriquesDeLaCarte(lignes);
  const dossiers =
    lignes.find((l) => l.rubrique === "perimetre" && l.cle === "dossiers")?.n ?? 0;

  const toutesLesProprietes = biens.data
    .map((p) => ({
      id: p.id,
      label: labelDuBien(p),
      city: p.location_city ?? null,
      bedrooms: p.bedrooms ?? null,
      surfaceM2: p.surface_m2 === null ? null : Number(p.surface_m2),
      propertyType: p.property_type ?? null,
      ville: p.location_city ?? null,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));

  const bienRetenu = propertyId
    ? (toutesLesProprietes.find((p) => p.id === propertyId) ?? null)
    : null;

  return {
    rubriques,
    /* La confrontation n'a de sens que sur UN bien : comparer la demande de
       mille dossiers à « le bien », quand il y en a douze, ne veut rien dire. */
    ecarts: bienRetenu ? ecartsAvecLeBien(bienRetenu, rubriques) : [],
    biens: toutesLesProprietes.map(({ id, label, city }) => ({ id, label, city })),
    bienRetenu,
    dossiers,
    enErreur: rapport.error !== null,
  };
}
