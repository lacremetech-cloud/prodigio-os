import type { Metadata } from "next";
import { membresAffectables } from "@/modules/crm/data/membres";
import { estResumeIaConfigure } from "@/config";
import { requireCrmSession } from "@/modules/crm/auth/session";

/* « 2026-12-17 » devient « 17 décembre 2026 ». Un bandeau d'explication qui
   affiche une date au format de la base se lit comme un message d'erreur. */
function jourEnClair(jour: string): string {
  const [a, m, j] = jour.split("-");
  if (!a || !m || !j) return jour;
  return new Date(Date.UTC(Number(a), Number(m) - 1, Number(j))).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
import Link from "next/link";
import { canArchiveBuyer, canTreatBuyers, canViewContactDetails } from "@/modules/crm/auth/roles";
import { loadBuyerList, toInboxRow } from "@/modules/buyers/crm/queries";
import { BuyerInbox } from "@/components/crm/buyers/buyer-inbox";
import { BarreProjets } from "@/components/crm/buyers/barre-projets";
import { BandeauFile } from "@/components/crm/buyers/bandeau-file";
import { lireSignal } from "@/modules/buyers/crm/signaux";
import {
  dansLaSelection,
  ecrireNavigation,
  lireProjets,
  lireRecherche,
  lireTri,
  lireVue,
} from "@/modules/buyers/crm/navigation";
import { comptesParProjet } from "@/modules/buyers/crm/comptes";
import { lireQualificationFiltre } from "@/modules/buyers/crm/qualification-filtre";
import { lireResponsable } from "@/modules/buyers/crm/responsable";

export const metadata: Metadata = { title: "Acquéreurs" };

/**
 * Boîte de réception opérationnelle des acquéreurs.
 *
 * L'autorisation est vérifiée côté serveur (session + RLS) : la liste ne
 * contient que les dossiers réellement visibles par l'utilisateur. Les
 * coordonnées sont masquées **avant** d'être envoyées au navigateur, selon le
 * rôle — jamais côté client.
 *
 * Une ligne est une personne SUR UN PROJET. La sélection de projet se fait en
 * haut de page et gouverne TOUT ce qui suit : liste, compteurs et recherche.
 * Aucun chiffre global ne subsiste sous un onglet de projet — il se lirait
 * comme celui du projet.
 */
export default async function BuyersInboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireCrmSession("/crm/acquereurs");
  const params = await searchParams;
  const canViewContacts = canViewContactDetails(session.roles);

  const { items, members, projets, chargeA, tronquee } = await loadBuyerList(canViewContacts);

  // `?signal=en_retard` : les tuiles du tableau de bord ouvrent directement la
  // liste qu'elles annoncent. Une valeur inconnue ne filtre rien.
  const signal = lireSignal(params.signal);
  const selection = lireProjets(params.projets, projets);
  const vue = lireVue(params.vue);
  /* Le niveau de qualification vient de l'adresse, comme la tranche de budget :
     c'est ce qui le conserve en passant du pipeline à la liste. */
  const qualif = lireQualificationFiltre(params.qualification);
  /* Qui traite le dossier — le quatrième axe. Lu ici pour que la barre de
     projets le reporte dans ses liens : sans ça, filtrer « À moi » puis
     choisir un projet rendait les dossiers de toute l'équipe. Le filtrage
     lui-même est appliqué par `BuyerInbox`, dans le navigateur. */
  const responsable = lireResponsable(params.responsable);
  /* L'ordre de la liste et la recherche viennent de l'adresse, comme les
     filtres : c'est ce qui les rend au retour d'une fiche, et ce qui permet
     d'envoyer à un collègue « ma liste, triée par arrivée ». */
  const tri = lireTri(params.tri);
  const recherche = lireRecherche(params.q);

  // Les compteurs de la barre portent sur les dossiers ACTIFS, tous projets
  // confondus : ils doivent rester lisibles quelle que soit la sélection, c'est
  // ce qui permet de voir où est le travail avant de choisir.
  const comptes = comptesParProjet(items);

  const visibles = items.filter((i) => dansLaSelection(i.propertyId, selection));
  const rows = visibles.map(toInboxRow);

  /* Un compte suspendu — le compte de recette, par exemple — ne doit pas être
     proposé : on croirait avoir confié le dossier. La règle vit dans un seul
     endroit, `membresAffectables`. */
  const memberOptions = membresAffectables(members);

  return (
    <div className="flex flex-col gap-5">
      <header>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="crm-eyebrow">CRM Acquéreurs</p>
            <h1 className="mt-1 text-2xl font-semibold text-[var(--crm-text)]">
              Boîte de réception acquéreurs
            </h1>
          </div>
          {/* La porte des archives, pour l'administrateur SEUL. Délibérément
              ici et non dans le menu permanent : c'est un écran rare, et on le
              cherche à côté de la liste dont les fiches ont disparu. Sans
              compteur — cet écran est le chemin chaud du commercial, il ne
              mérite pas une requête de plus pour un nombre décoratif. */}
          {/* LES PARTENAIRES, pour tout le monde : c'est au commercial de
              savoir ce que devient ce qu'il a confié. Ici et non dans le menu
              permanent, pour la même raison que les archives — on le cherche à
              côté de la liste dont les dossiers sont partis. */}
          {/* À RÉVEILLER, pour tout le monde aussi : c'est l'écran qui fait
              revenir un acquéreur au bon moment plutôt que quand on y repense.
              Sans compteur, comme les deux autres — cette porte voisine du
              chemin chaud du commercial, elle ne mérite pas une requête de plus
              pour un nombre décoratif. */}
          <Link prefetch={false}
            href="/crm/acquereurs/reveil"
            className="crm-btn crm-btn--sm crm-btn--ghost"
          >
            À réveiller
          </Link>
          <Link prefetch={false}
            href="/crm/acquereurs/partenaires"
            className="crm-btn crm-btn--sm crm-btn--ghost"
          >
            Partenaires
          </Link>
          {/* LA CARTE DE LA DEMANDE, pour tout le monde : chacun n'y compte
              que ses propres dossiers, la fonction est `security invoker`. Ici
              plutôt que dans le menu permanent parce qu'on l'ouvre en se posant
              une question sur la liste qu'on a sous les yeux — « sur ce bien,
              qu'est-ce qui bloque ? » — et non en commençant sa journée. */}
          <Link prefetch={false}
            href="/crm/acquereurs/carte-demande"
            className="crm-btn crm-btn--sm crm-btn--ghost"
          >
            La carte de la demande
          </Link>
          {canArchiveBuyer(session.roles) ? (
            <Link prefetch={false}
              href="/crm/acquereurs/archives"
              className="crm-btn crm-btn--sm crm-btn--ghost"
            >
              Contacts archivés
            </Link>
          ) : null}
        </div>
        {/* PAS DE SOUS-TITRE. Il expliquait « une ligne par personne, même si
            elle s'intéresse à deux projets » — une règle qu'on apprend le
            premier jour et qu'on relit ensuite tous les jours pour rien. Il
            avait déjà été masqué sur téléphone pour cette raison ; le garder
            sur ordinateur revenait à dire que la place y est gratuite. Elle ne
            l'est pas : c'étaient trois lignes avant le premier nom, sur
            l'écran le plus ouvert du CRM. */}
      </header>

      {/* Tronquer une liste de leads sans le dire serait pire que lent : le
          commercial travaillerait sur un sous-ensemble sans le savoir. */}
      {tronquee ? (
        <p className="crm-avertissement" role="status">
          Seuls les {items.length} dossiers les plus récents sont chargés. Affinez par projet ou
          par filtre pour atteindre les autres.
        </p>
      ) : null}

      {/* LE DIRE UNE FOIS, EN HAUT DE LA LISTE. Sans cette ligne, on découvre
          le masquage dossier par dossier, sans savoir qu'il y a une règle ni
          depuis quand — et on conclut à une panne. */}
      {session.coordonneesMasqueesDepuisLe ? (
        <p className="crm-avertissement" role="status">
          Depuis le {jourEnClair(session.coordonneesMasqueesDepuisLe)}, les nouveaux dossiers
          apparaissent ici sans leurs coordonnées et en lecture seule : ils sont rappelés
          directement par l&rsquo;agence. Vos dossiers antérieurs restent complets et
          modifiables.
        </p>
      ) : null}

      <BarreProjets
        projets={projets}
        selection={selection}
        vue={vue}
        signal={signal}
        budget={typeof params.budget === "string" ? params.budget : undefined}
        qualification={qualif}
        responsable={responsable}
        comptes={comptes}
        base={{ liste: "/crm/acquereurs", pipeline: "/crm/acquereurs/pipeline" }}
      />

      {/* Ce qu'il y a à travailler, avant les filtres : « 16 dossiers » laisse
          croire à 16 appels à passer alors que deux sont écartés. */}
      <BandeauFile
        rows={rows}
        base="/crm/acquereurs"
        contexte={ecrireNavigation({ projets: selection, vue })}
      />

      <BuyerInbox
        resumeDisponible={estResumeIaConfigure()}
        rows={rows}
        members={memberOptions}
        /* Qui peut TRAITER un dossier peut le confier : les commerciaux
           travaillent ensemble et se repassent les leads. La base applique la
           meme regle (`crm_buyer_assign` passe par `crm_buyer_can_operate`). */
        moiUserId={session.userId}
        peutAffecterAutrui={canTreatBuyers(session.roles)}
        /* La tranche vient de l'adresse, et de l'adresse SEULEMENT : plus
           aucune n'est posee d'office a la connexion. Elle sert aux liens
           partages et au retour depuis une fiche. La valeur est validee par la
           liste des tranches, dans le composant : une tranche inconnue ne
           filtre rien plutot que de vider la liste sans rien dire. */
        budgetInitial={typeof params.budget === "string" ? params.budget : undefined}
        qualificationInitiale={qualif}
        /* Étape et responsable viennent de l'adresse eux aussi : c'est ce qui
           les fait survivre au « Précédent » du navigateur. */
        stageInitial={typeof params.stage === "string" ? params.stage : undefined}
        responsableInitial={responsable}
        signalInitial={signal}
        triInitial={tri}
        rechercheInitiale={recherche}
        /* Le badge de projet n'a de sens que si plusieurs projets sont à
           l'écran : sous un onglet de projet, le répéter sur chaque ligne
           n'apprend rien et prend la place du reste. */
        chargeA={chargeA}
        montrerProjet={selection.length !== 1}
        /* La photo prise au chargement ; `BuyerInbox` la complete ensuite avec
           l'etat VIVANT des filtres avant de la passer a la fiche. */
        contexte={ecrireNavigation({
          projets: selection,
          vue,
          signal,
          budget: typeof params.budget === "string" ? params.budget : undefined,
          qualification: qualif,
          responsable,
          tri,
          recherche,
        })}
      />
    </div>
  );
}
