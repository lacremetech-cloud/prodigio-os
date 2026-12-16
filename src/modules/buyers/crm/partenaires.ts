import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { toutesLesLignes } from "@/lib/supabase/pages";
import {
  compteursParPartenaire,
  type CompteursPartenaire,
  type LigneTransmission,
} from "./transmissions";

/**
 * CE QUE CHAQUE PARTENAIRE A FAIT DES DOSSIERS QU'ON LUI A CONFIÉS.
 *
 * C'est la seule pièce qu'on puisse opposer le jour où il faut décider quel
 * partenaire garder : transmis, rappelés, rendez-vous, visites, ventes. Sans
 * elle, la discussion se tient de mémoire, et celui qui parle le plus fort a
 * raison.
 *
 * Les partenaires SONT des Organisations de genre `agence_partenaire` : il n'y
 * a pas de table « partenaires », ce serait un deuxième objet pour la même
 * chose (voir `docs/03-DOMAIN-MODEL.md`).
 */

/** Plafond de lecture, comme les autres listes du CRM. */
const PLAFOND = 20_000;

export interface PartenaireAvecCompteurs {
  id: string;
  name: string;
  slug: string;
  /** `actif` ou `suspendu`. Un suspendu n'est plus proposable. */
  statut: string;
  compteurs: CompteursPartenaire;
}

export interface TableauPartenaires {
  partenaires: PartenaireAvecCompteurs[];
  /** Le jour de référence des relances, décidé par le serveur. */
  jour: string;
}

const VIDE: CompteursPartenaire = {
  transmis: 0,
  rappeles: 0,
  rdv: 0,
  visites: 0,
  ventes: 0,
  sansSuite: 0,
  relancesEnRetard: 0,
};

export async function chargerTableauPartenaires(): Promise<TableauPartenaires> {
  const supabase = await createSupabaseServerClient();

  /* Les partenaires SUSPENDUS restent dans le tableau : leurs transmissions
     passées sont justement ce qu'on veut pouvoir lire — on suspend un
     partenaire parce qu'il n'a rien fait des dossiers confiés, et le tableau
     doit continuer à le montrer. */
  const [{ data: orgs }, { data: lignes }] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name, slug, status")
      .eq("kind", "agence_partenaire")
      .order("name", { ascending: true }),
    /* Page par page : l'API plafonne chaque réponse sans le dire. */
    toutesLesLignes<{
      organization_id: string;
      retour: string;
      annule_le: string | null;
      relance_le: string | null;
    }>(
      (de, a) =>
        supabase
          .from("buyer_transmissions")
          .select("organization_id, retour, annule_le, relance_le")
          .order("id")
          .range(de, a),
      PLAFOND,
    ),
  ]);

  /* Le jour vient d'ici, une seule fois : chaque composant qui lirait
     l'horloge de son côté rendrait une page différente du serveur. */
  const jour = new Date().toISOString().slice(0, 10);

  const brutes: LigneTransmission[] = (lignes ?? []).map((l) => ({
    organizationId: l.organization_id,
    retour: l.retour,
    annuleLe: l.annule_le,
    relanceLe: l.relance_le,
  }));
  const parPartenaire = compteursParPartenaire(brutes, jour);

  return {
    jour,
    partenaires: ((orgs ?? []) as { id: string; name: string; slug: string; status: string }[]).map(
      (o) => ({
        id: o.id,
        name: o.name,
        slug: o.slug,
        statut: o.status,
        /* Un partenaire sans transmission affiche des zéros, et non rien du
           tout : « on ne lui a encore rien confié » est une information. */
        compteurs: parPartenaire.get(o.id) ?? { ...VIDE },
      }),
    ),
  };
}
