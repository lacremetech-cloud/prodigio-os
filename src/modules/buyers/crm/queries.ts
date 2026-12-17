import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { toutesLesLignes } from "@/lib/supabase/pages";
import { contactName } from "@/modules/crm/format";
import { maskContactValue } from "@/modules/crm/auth/roles";
import { activitesFictives, contactsFictifs, contactFictif } from "@/modules/crm/demonstration";
import { contactsMasques } from "@/modules/crm/auth/coordonnees";
import { coordonneesMasqueesDepuis } from "@/modules/crm/auth/coordonnees.server";
import { modeDemonstrationActif } from "@/modules/crm/demonstration.server";
import { etatDuNumero } from "@/modules/mandates/funnel/normalize";
import { getMembersMap, memberDisplayName, type MemberInfo } from "@/modules/crm/data/queries";
import { budgetEffectif, libelleBudget } from "./budget";
import type { BuyerKanbanCard } from "./pipeline";
import type {
  ActivityRow,
  AuditEventRow,
  BuyerAssignmentRow,
  BuyerInterestRow,
  BuyerProfileRow,
  BuyerQualification,
  BuyerSearchCriteriaRow,
  BuyerTransmissionRow,
  BuyerCriteriaSourceRow,
  SearchTagRow,
  ContactRow,
  PropertyRow,
  TaskRow,
} from "@/lib/supabase/types";
import type { Database } from "@/lib/supabase/types";

/**
 * Couche d'accès en LECTURE du CRM Acquéreurs. Toutes les requêtes passent par
 * le client serveur (JWT de l'utilisateur) : la **RLS PostgreSQL applique les
 * permissions** — un agent immobilier ne voit que ses dossiers, `partenaire_
 * lecture` n'a aucun accès en V1 (aucun mécanisme de partage acquéreur).
 *
 * On NE duplique PAS les données : on lit les tables existantes et on assemble
 * l'agrégat en mémoire (volumétrie faible), exactement comme le CRM Mandats.
 * Les coordonnées sensibles sont masquées **côté serveur** selon le rôle : le
 * navigateur ne reçoit jamais une valeur qu'il n'a pas le droit de voir.
 */

/**
 * Une ligne de travail du CRM Acquéreurs : UNE personne SUR UN PROJET.
 *
 * C'était auparavant un dossier par personne, toutes manifestations
 * confondues. Quelqu'un qui s'intéresse à Villa Verdun ET à Villa Jean Jaurès
 * n'apparaissait qu'une fois, avec une seule étape commerciale : caler une
 * visite à Verdun déplaçait aussi son intérêt Jean Jaurès, et le pipeline
 * global ne pouvait pas dire de quel projet une carte parlait.
 *
 * La fiche CONTACT reste unique — c'est la même personne, ses coordonnées ne
 * sont pas dupliquées. Seul le SUIVI commercial se dédouble.
 */
export interface BuyerListItem {
  profile: BuyerProfileRow;
  /** Manifestation d'intérêt que cette ligne représente. */
  interestId: string | null;
  propertyId: string | null;
  propertyLabel: string | null;
  /**
   * TOUS les biens qui intéressent cette personne, dans l'ordre d'arrivée.
   * Une seule carte, mais elle doit dire sur quoi : sans ces repères, Éric
   * ressemblerait à un acquéreur de Jean Jaurès alors qu'il regarde aussi
   * Verdun, et le commercial l'appellerait avec la moitié du dossier.
   */
  propertyLabels: { id: string; label: string }[];
  /**
   * Étape de CETTE manifestation. Un dossier clos au niveau de la personne
   * (gagné / perdu) ferme toutes ses manifestations : on ne gagne pas un
   * acquéreur sur un projet en le laissant « nouveau » sur un autre. La règle
   * est appliquée ici, en un seul endroit.
   */
  stage: string;
  contact: ContactRow | null;
  name: string;
  /** Prénom seul : le modèle WhatsApp s'ouvre sur « Bonjour [Prénom] ». */
  firstName: string | null;
  /** Message WhatsApp pré-écrit DU BIEN. `null` = le texte de repli. */
  whatsappMessage: string | null;
  emailMasked: string | null;
  phoneMasked: string | null;
  /**
   * D'OU VIENT LE NUMERO, deduit de l'indicatif cote serveur.
   * Le masquage est tout-ou-rien : l'indicatif n'y survit pas, le navigateur
   * ne peut donc rien en deduire. `null` = indicatif partage ou numero
   * invalide ; `numeroValide` separe les deux.
   */
  paysDuNumero: string | null;
  /** Faux = le numero ne correspond a rien. A signaler AVANT l'appel. */
  numeroValide: boolean;
  city: string | null;
  interestPropertyIds: string[];
  /** Les projets de la personne, avec l'identifiant de manifestation. */
  projets: { interestId: string; label: string }[];
  assignees: { userId: string; name: string; responsibility: string }[];
  /**
   * Les agences partenaires à qui ce dossier est confié EN CE MOMENT.
   *
   * Les annulées et les dossiers rendus n'y figurent pas : la question que
   * pose la liste est « est-il chez quelqu'un d'autre en ce moment ? ». Sans
   * cette marque, un commercial rappelle quelqu'un que le partenaire vient
   * d'avoir au téléphone.
   */
  transmisA: string[];
  nextTask: TaskRow | null;
  overdue: boolean;
  noNextAction: boolean;
  /** Au moins un intérêt encore au statut « nouveau ». */
  newInterest: boolean;
  /** Fourchette de budget recherchée (centimes). `null` = borne non renseignée. */
  budgetMinCents: number | null;
  budgetMaxCents: number | null;
  /**
   * Le budget declare le plus RECENT QUI EXISTE, et non celui du dernier
   * depot. Elyette GUILLOT a depose deux fois en douze minutes : le second
   * depot n'avait pas de budget, et la liste affichait « Non renseigne »
   * alors qu'elle avait repondu « 500 000 € – 1 M€ » douze minutes plus tot.
   */
  /**
   * ATTENTION — c'est le budget EFFECTIF : la correction de l'équipe si elle
   * existe, la déclaration sinon. C'est lui que lisent les filtres, le
   * libellé, le Kanban et les récapitulatifs, pour qu'ils disent tous la même
   * chose. La déclaration d'origine reste lisible dans `budgetDeclare`.
   */
  budgetChoice: string | null;
  /** Ce que la personne a RÉPONDU au formulaire. Jamais écrasé. */
  budgetDeclare: string | null;
  /** La correction, si l'équipe en a posé une — sinon `null`. */
  budgetCorrige: string | null;
  budgetCorrigeMotif: string | null;
  budgetCorrigePar: string | null;
  budgetCorrigeLe: string | null;
  /**
   * L'ancienne colonne, en dernier recours.
   *
   * Un seul interet sur 84 la porte — celui d'Elyette, avec « 800k_1_2m ».
   * On ne la CONVERTIT pas vers les trois reponses actuelles : « 800 k€ –
   * 1,2 M€ » chevauche le million, et rapprocher les deux transformerait la
   * reponse. On l'affiche telle qu'elle a ete donnee, plutot que de pretendre
   * qu'il n'y a rien.
   */
  budgetBand: string | null;
  /**
   * Jugement commercial sur CE projet. Il ne se déduit de rien : ni du budget
   * déclaré, ni d'un appel sans réponse. C'est lui — et lui seul — qui colore
   * la ligne.
   */
  qualification: BuyerQualification;
  qualificationReason: string | null;
  /** Appels consignés sur CE projet. Un message envoyé n'en est pas un. */
  callAttempts: number;
  lastCallAt: string | null;
  lastCallOutcome: string | null;
  lastNote: string | null;
  lastNoteAt: string | null;
  lastNoteBy: string | null;
  /** Numéro signalé invalide : ce dossier sort de la file d'appels. */
  phoneInvalid: boolean;
}

/** Un projet du sélecteur de navigation. */
export interface ProjetAccessible {
  id: string;
  label: string;
  city: string | null;
}

export interface BuyerListBundle {
  items: BuyerListItem[];
  members: Map<string, MemberInfo>;
  /**
   * Les projets auxquels l'utilisateur a accès, lus sous RLS — jamais une liste
   * écrite dans le code. Un projet qui lui est confié apparaît donc dès qu'il
   * existe, MÊME SANS AUCUN DOSSIER : c'est à ça que sert une barre de
   * navigation. La dériver des dossiers l'aurait rendue invisible le jour de son
   * lancement, exactement quand on la regarde.
   */
  projets: ProjetAccessible[];
  /**
   * Instant de chargement (ISO). Les composants qui raisonnent sur « ce qui est
   * en retard » ou « les trente derniers jours » le lisent ici plutôt que
   * d'interroger l'horloge pendant leur rendu : côté client, un rendu serveur
   * et un rendu navigateur séparés par un passage de minuit ne donneraient pas
   * le même graphique, et l'hydratation casserait.
   */
  chargeA: string;
  /** Vrai si le plafond a été atteint : il reste des dossiers non chargés. */
  tronquee: boolean;
  counters: {
    total: number;
    nouveaux: number;
    nonAffectes: number;
    enRetard: number;
    sansProchaineAction: number;
    fortPotentiel: number;
  };
}

function propertyLabelOf(p: PropertyRow | undefined): string | null {
  if (!p) return null;
  return p.commercial_title || p.project_name || "Bien sans nom";
}

/**
 * Charge tous les dossiers acquéreurs visibles avec leur contexte. Une seule
 * passe de requêtes, assemblage en mémoire.
 */
/**
 * Plafond de chargement. Il ne sert pas à « faire joli » : sans lui, chaque
 * rendu de la liste lit l'intégralité des dossiers, des contacts et des
 * activités — et il y a plusieurs rendus par interaction.
 *
 * Il est volontairement HAUT et volontairement VISIBLE : `tronquee` remonte
 * jusqu'à l'écran. Tronquer une liste de leads sans le dire serait pire que
 * lent — le commercial travaillerait sur un sous-ensemble sans le savoir.
 */
export const PLAFOND_LISTE = 20000;

/**
 * `client` fourni = appel SANS session utilisateur (recapitulatif envoye par
 * Make). On passe alors le client admin : la RLS ne peut rien accorder a une
 * requete anonyme, et le recapitulatif doit compter les memes dossiers que les
 * ecrans — un mail qui annonce « 4 en retard » devant une liste qui en montre
 * 7 est un mail qui ment. Aucun autre appelant ne doit s'en servir.
 */
export async function loadBuyerList(
  canViewContacts: boolean,
  client?: SupabaseClient<Database>,
  /**
   * UN SEUL DOSSIER, quand c'est tout ce qu'on veut.
   *
   * Le panneau de traitement du pipeline ouvre UNE fiche a la fois. Avant, la
   * page lui envoyait les 506 d'avance « puisqu'elles etaient chargees » —
   * 1,6 Mo vers le navigateur pour en lire une. Il les demande desormais a
   * l'ouverture, et cet argument restreint les requetes a ce dossier-la.
   *
   * Le MEME code construit la ligne dans les deux cas : c'est ce qui garantit
   * que le panneau et la liste ne pourront jamais raconter deux histoires. On
   * se contente de donner moins a manger aux requetes.
   */
  unSeulProfil?: string,
): Promise<BuyerListBundle> {
  const supabase = client ?? (await createSupabaseServerClient());

  const [
    { data: profiles },
    { data: contacts },
    { data: interests },
    { data: assignments },
    { data: openTasks },
    { data: properties },
    { data: configsPubliques },
    { data: criteria },
    members,
    { data: transmissionsListe },
    { data: partenairesListe },
    { data: activityByProfile },
  ] = await Promise.all([
    /* PAGE PAR PAGE. L'API plafonne chaque reponse sans le dire : un simple
       `.limit()` a fait disparaitre en silence les dossiers les plus anciens
       le 8 decembre 2026. Voir `toutesLesLignes`. Chaque lecture est ordonnee
       sur une cle unique, sans quoi deux pages pourraient se chevaucher. */
    toutesLesLignes(
      (de, a) =>
        (unSeulProfil
          ? supabase.from("buyer_profiles").select("*").eq("id", unSeulProfil)
          : supabase.from("buyer_profiles").select("*"))
          /* LES FICHES ARCHIVÉES SORTENT DE TOUTES LES LISTES, ICI ET NULLE PART
             AILLEURS. Tout ce que renvoie cette fonction — les lignes, le Kanban,
             les six compteurs, le récapitulatif par e-mail de 8 h 30, 13 h et
             17 h 30 — dérive de `profiles`. Une seule ligne de filtre, donc, et pas
             un filtre par écran : c'est ce qui garantit qu'un compteur ne pourra
             pas annoncer « 4 en retard » devant une liste qui en montre 3.
             L'administrateur les retrouve par `loadArchivedBuyers`. */
          .is("archive_le", null)
          .order("last_interest_at", { ascending: false })
          .order("id")
          .range(de, a),
      unSeulProfil ? 1 : PLAFOND_LISTE,
    ),
    toutesLesLignes(
      (de, a) => supabase.from("contacts").select("*").order("id").range(de, a),
      PLAFOND_LISTE,
    ),
    toutesLesLignes(
      (de, a) =>
        (unSeulProfil
          ? supabase.from("buyer_interests").select("*").eq("buyer_profile_id", unSeulProfil)
          : supabase.from("buyer_interests").select("*").not("buyer_profile_id", "is", null))
          .order("created_at", { ascending: false })
          .order("id")
          .range(de, a),
      PLAFOND_LISTE,
    ),
    toutesLesLignes(
      (de, a) =>
        (unSeulProfil
          ? supabase
              .from("buyer_assignments")
              .select("*")
              .is("released_at", null)
              .eq("buyer_profile_id", unSeulProfil)
          : supabase.from("buyer_assignments").select("*").is("released_at", null))
          .order("id")
          .range(de, a),
      PLAFOND_LISTE,
    ),
    toutesLesLignes(
      (de, a) =>
        supabase
          .from("tasks")
          .select("*")
          .not("buyer_profile_id", "is", null)
          .eq("status", "a_faire")
          .order("due_at", { ascending: true })
          .order("id")
          .range(de, a),
      PLAFOND_LISTE,
    ),
    supabase.from("properties").select("*"),
    /* Le message WhatsApp de chaque bien. Il n'est plus le meme pour tous :
       celui de Cassis parle d'une « maison » et d'« une seconde maison a
       3 min », ce qui est faux pour un appartement des 2 Alpes. */
    supabase.from("property_public_config").select("property_id, whatsapp_message"),
    toutesLesLignes(
      (de, a) =>
        supabase
          .from("buyer_search_criteria")
          .select("buyer_profile_id, budget_min_cents, budget_max_cents")
          .order("buyer_profile_id")
          .range(de, a),
      PLAFOND_LISTE,
    ),
    getMembersMap(),
    /* À QUI CE DOSSIER EST CONFIÉ EN CE MOMENT. Les annulées sont écartées
       dès la base : elles ne répondent pas à la question que pose la liste. */
    toutesLesLignes(
      (de, a) =>
        (unSeulProfil
          ? supabase
              .from("buyer_transmissions")
              .select("buyer_profile_id, organization_id, retour")
              .is("annule_le", null)
              .eq("buyer_profile_id", unSeulProfil)
          : supabase
              .from("buyer_transmissions")
              .select("buyer_profile_id, organization_id, retour")
              .is("annule_le", null))
          .order("id")
          .range(de, a),
      PLAFOND_LISTE,
    ),
    /* Le nom des partenaires : la liste affiche « Confié à JCA », pas un
       identifiant. Ce sont des Organisations — il n'existe pas de table
       « partenaires », ce serait un deuxième objet pour la même chose. */
    supabase.from("organizations").select("id, name").eq("kind", "agence_partenaire"),
    /* Tentatives, dernier appel et dernière note : agrégés EN BASE. Rapatrier
       toutes les activités ferait grossir la charge avec le nombre d'appels
       passés, pour afficher deux nombres et une phrase.

       PAR PERSONNE, et non par manifestation d'intérêt. L'autre vue,
       `crm_buyer_interest_activity`, écarte toute activité sans `interest_id` —
       et les écrans de saisie consignent l'échange sur la PERSONNE. Le
       19 novembre, elle laissait donc passer 11 notes sur 280 et 11 appels sur
       103 : le vivier entier s'affichait muet. Voir la migration
       20261119120000. */
    toutesLesLignes(
      (de, a) =>
        supabase
          .from("crm_buyer_profile_activity")
          .select("*")
          .order("buyer_profile_id")
          .range(de, a),
      PLAFOND_LISTE,
    ),
  ]);

  const criteriaByProfile = new Map(
    ((criteria ?? []) as Pick<
      BuyerSearchCriteriaRow,
      "buyer_profile_id" | "budget_min_cents" | "budget_max_cents"
    >[]).map((c) => [c.buyer_profile_id, c]),
  );
  /* MODE DÉMONSTRATION : la substitution a lieu ICI, à la source, et non dans
     les composants. Un écran oublié afficherait sinon la vraie donnée, et
     `buyer-interests.tsx` — composant client — la recevrait en clair dans la
     charge de page quoi qu'affiche l'écran. En remplaçant la ligne de contact
     dès sa lecture, tout ce qui en découle suit : nom, coordonnées masquées,
     message WhatsApp pré-rempli. */
  const enDemonstration = await modeDemonstrationActif();
  /* LE MASQUAGE PAR DATE, LUI AUSSI A LA SOURCE.
     Le jour du dossier ne vit pas sur `contacts` : la table ignore les
     dossiers, c'est `buyer_profiles.contact_id` qui les relie. On passe donc
     la correspondance. Un contact porteur de plusieurs dossiers retient le
     PLUS ANCIEN : si la personne etait deja suivie avant la bascule, un
     nouveau clic de sa part ne doit pas faire disparaitre un travail en
     cours. */
  const jourDuDossierParContact = new Map<string, string | null>();
  for (const p of (profiles ?? []) as { contact_id: string; created_at: string }[]) {
    const connu = jourDuDossierParContact.get(p.contact_id);
    if (connu === undefined || (p.created_at ?? "") < (connu ?? "")) {
      jourDuDossierParContact.set(p.contact_id, p.created_at ?? null);
    }
  }
  const masqueesDepuis = await coordonneesMasqueesDepuis();
  const contactById = new Map(
    contactsMasques(
      contactsFictifs((contacts ?? []) as ContactRow[], enDemonstration),
      masqueesDepuis,
      jourDuDossierParContact,
    ).map((c) => [c.id, c]),
  );
  const propertyById = new Map((properties ?? []).map((p) => [p.id, p as PropertyRow]));
  const whatsappParBien = new Map(
    ((configsPubliques ?? []) as { property_id: string; whatsapp_message: string | null }[])
      .filter((c) => c.whatsapp_message)
      .map((c) => [c.property_id, c.whatsapp_message as string]),
  );

  const interestsByProfile = new Map<string, BuyerInterestRow[]>();
  for (const raw of interests ?? []) {
    const i = raw as BuyerInterestRow;
    if (!i.buyer_profile_id) continue;
    const list = interestsByProfile.get(i.buyer_profile_id) ?? [];
    list.push(i);
    interestsByProfile.set(i.buyer_profile_id, list);
  }

  const assignmentsByProfile = new Map<string, BuyerAssignmentRow[]>();
  for (const raw of assignments ?? []) {
    const a = raw as BuyerAssignmentRow;
    const list = assignmentsByProfile.get(a.buyer_profile_id) ?? [];
    list.push(a);
    assignmentsByProfile.set(a.buyer_profile_id, list);
  }

  /*
   * Première tâche ouverte (déjà triée par échéance croissante).
   *
   * Une tâche rattachée à une manifestation (une visite, par exemple) ne vaut
   * QUE pour ce projet : sans cette distinction, caler une visite à Verdun
   * aurait donné « prochaine action : visite » à la ligne Jean Jaurès de la
   * même personne. Une tâche sans manifestation est un suivi général : elle
   * vaut pour toutes ses lignes.
   */
  const tachesParManifestation = new Map<string, TaskRow>();
  const tachesGenerales = new Map<string, TaskRow>();
  for (const raw of openTasks ?? []) {
    const t = raw as TaskRow;
    if (!t.buyer_profile_id) continue;
    if (t.interest_id) {
      if (!tachesParManifestation.has(t.interest_id)) {
        tachesParManifestation.set(t.interest_id, t);
      }
    } else if (!tachesGenerales.has(t.buyer_profile_id)) {
      tachesGenerales.set(t.buyer_profile_id, t);
    }
  }

  /** La plus proche entre la tâche du projet et le suivi général. */
  function nextTaskPour(profileId: string, interestId: string | null): TaskRow | null {
    const duProjet = interestId ? tachesParManifestation.get(interestId) ?? null : null;
    const generale = tachesGenerales.get(profileId) ?? null;
    if (!duProjet) return generale;
    if (!generale) return duProjet;
    return (duProjet.due_at ?? "9999") <= (generale.due_at ?? "9999") ? duProjet : generale;
  }

  /** Résumé d'historique par PERSONNE, tel que la base l'a agrégé. */
  interface ResumeActivite {
    buyer_profile_id: string;
    call_attempts: number | null;
    last_call_at: string | null;
    last_call_outcome: string | null;
    last_note: string | null;
    last_note_at: string | null;
    last_note_by: string | null;
  }
  const activiteParPersonne = new Map<string, ResumeActivite>(
    ((activityByProfile ?? []) as ResumeActivite[]).map((a) => [a.buyer_profile_id, a]),
  );

  /* « Confié à qui », par personne. Une transmission close (vendue ou sans
     suite) ne se marque plus : le dossier n'est plus en cours ailleurs. */
  const nomPartenaire = new Map(
    ((partenairesListe ?? []) as { id: string; name: string }[]).map((o) => [o.id, o.name]),
  );
  const transmisParProfil = new Map<string, string[]>();
  for (const t of (transmissionsListe ?? []) as {
    buyer_profile_id: string;
    organization_id: string;
    retour: string;
  }[]) {
    if (t.retour === "vente" || t.retour === "sans_suite") continue;
    const nom = nomPartenaire.get(t.organization_id);
    if (!nom) continue;
    const liste = transmisParProfil.get(t.buyer_profile_id) ?? [];
    if (!liste.includes(nom)) liste.push(nom);
    transmisParProfil.set(t.buyer_profile_id, liste);
  }

  const now = Date.now();
  const items: BuyerListItem[] = [];

  for (const raw of profiles ?? []) {
    const profile = raw as BuyerProfileRow;
    const contact = contactById.get(profile.contact_id) ?? null;
    const profileInterests = interestsByProfile.get(profile.id) ?? [];
    const tousBiens = [...new Set(profileInterests.map((i) => i.property_id))];

    const assignees = (assignmentsByProfile.get(profile.id) ?? []).map((a) => ({
      userId: a.user_id,
      name: memberDisplayName(a.user_id, members),
      responsibility: a.responsibility,
    }));

    const identite = {
      profile,
      contact,
      name: contactName(contact?.first_name ?? null, contact?.last_name ?? null),
      /* Le prenom seul : le modele WhatsApp des Airelles s'ouvre sur
         « Bonjour [Prenom] ». Le nom complet y sonnerait administratif. */
      firstName: contact?.first_name ?? null,
      // Masquage CÔTÉ SERVEUR : la valeur réelle ne quitte jamais le serveur
      // pour un rôle non autorisé.
      emailMasked: maskContactValue(contact?.email ?? null, canViewContacts),
      phoneMasked: maskContactValue(contact?.phone ?? null, canViewContacts),
      /* Le pays se lit sur le numero REEL, jamais sur sa version masquee, et
         il suit la meme autorisation : un role qui n'a pas le droit de voir
         la coordonnee n'a pas davantage a savoir d'ou elle vient. */
      ...(() => {
        if (!canViewContacts) return { paysDuNumero: null, numeroValide: true };
        const etat = etatDuNumero(contact?.phone ?? null);
        return {
          paysDuNumero: etat.valide ? etat.pays : null,
          numeroValide: etat.valide || !contact?.phone,
        };
      })(),
      interestPropertyIds: tousBiens,
      assignees,
      transmisA: transmisParProfil.get(profile.id) ?? [],
      budgetMinCents: criteriaByProfile.get(profile.id)?.budget_min_cents ?? null,
      budgetMaxCents: criteriaByProfile.get(profile.id)?.budget_max_cents ?? null,
    };

    /* UNE LIGNE PAR PERSONNE, et non par manifestation.
     *
     * Avant la reprise, cette boucle produisait une ligne par bien : Eric
     * Patalano, interesse par Jean Jaures et par Verdun, occupait deux cartes
     * du pipeline, portait deux qualifications a poser et se faisait rappeler
     * deux fois. On appelle quelqu'un UNE fois.
     *
     * Ce qui reste attache au bien — les reponses au formulaire, les visites,
     * les offres, l'issue commerciale — ne disparait pas : c'est la fiche qui
     * les presente par bien. La LISTE, elle, parle de personnes. */
    const parDate = [...profileInterests].sort((a, b) =>
      (b.created_at ?? "").localeCompare(a.created_at ?? ""),
    );
    const principale = parDate[0] ?? null;
    const property = principale ? propertyById.get(principale.property_id) : undefined;

    /* L'historique est celui de la PERSONNE : trois tentatives sur Verdun et
       une sur Jean Jaures font quatre tentatives sur la personne, pas deux
       colonnes de deux. Quelqu'un qui suit deux biens lit donc la meme
       derniere note sur ses deux lignes — c'est exact, la note est la sienne
       et non celle d'un bien. Mieux vaut la lire deux fois que pas du tout. */
    const activite = activiteParPersonne.get(profile.id) ?? null;

    const nextTask = nextTaskPour(profile.id, principale?.id ?? null);

    items.push({
      ...identite,
      interestId: principale?.id ?? null,
      propertyId: principale?.property_id ?? null,
      propertyLabel: propertyLabelOf(property) ?? null,
      /* Le modele du bien PRINCIPAL : quelqu'un qui regarde deux biens recoit
         celui de sa derniere demande — c'est de ce bien-la qu'il vient de
         parler. */
      whatsappMessage: principale?.property_id
        ? (whatsappParBien.get(principale.property_id) ?? null)
        : null,
      propertyLabels: parDate
        .slice()
        .reverse()
        .map((i) => ({
          id: i.property_id,
          label: propertyLabelOf(propertyById.get(i.property_id)) ?? "Bien sans nom",
        }))
        .filter((p, i, tous) => tous.findIndex((x) => x.id === p.id) === i),
      /* Les projets avec leur MANIFESTATION, et non leur bien : c'est ce qu'il
         faut pour rattacher une activité ou caler une visite. Le panneau
         propose « Général » en premier et ceux-ci ensuite. */
      projets: parDate
        .slice()
        .reverse()
        .map((i) => ({
          interestId: i.id,
          label: propertyLabelOf(propertyById.get(i.property_id)) ?? "Bien sans nom",
        })),
      /* L'etape et la qualification viennent de la PERSONNE. Les colonnes des
         manifestations sont figees depuis la reprise du 14/10/2026 : les lire
         reafficherait un etat mort. */
      stage: profile.pipeline_stage,
      qualification: profile.qualification,
      qualificationReason: profile.qualification_reason,
      city: property?.location_city ?? null,
      nextTask,
      overdue: Boolean(nextTask?.due_at && new Date(nextTask.due_at).getTime() < now),
      noNextAction: nextTask == null,
      newInterest: profileInterests.some((i) => i.review_status === "nouveau"),
      /* Le plus recent QUI EXISTE : `principale` est le dernier depot, et un
         depot peut ne pas porter de budget. */
      /* La correction prime, la declaration reste lisible a cote. UN seul
         endroit tranche — `budgetEffectif` — pour que la liste, le pipeline et
         le recapitulatif du soir ne puissent pas se contredire. */
      budgetChoice: budgetEffectif(
        parDate.find((i) => i.budget_choice)?.budget_choice ?? null,
        profile.budget_choice_corrige,
      ),
      budgetDeclare: parDate.find((i) => i.budget_choice)?.budget_choice ?? null,
      budgetCorrige: profile.budget_choice_corrige,
      budgetCorrigeMotif: profile.budget_corrige_motif,
      budgetCorrigePar: profile.budget_corrige_par,
      budgetCorrigeLe: profile.budget_corrige_le,
      budgetBand: parDate.find((i) => i.budget_choice)
        ? null
        : (parDate.find((i) => i.budget_band)?.budget_band ?? null),
      callAttempts: activite?.call_attempts ?? 0,
      lastCallAt: activite?.last_call_at ?? null,
      lastCallOutcome: activite?.last_call_outcome ?? null,
      lastNote: activite?.last_note ?? null,
      lastNoteAt: activite?.last_note_at ?? null,
      /* UN NOM, PAS UN IDENTIFIANT. La base stocke `author_user_id` ; la carte
         affichait « 0fdbfaa5-8f7b-4711-… » a cote de la date. La traduction se
         fait ici, au seul endroit ou la table des membres est deja chargee. */
      lastNoteBy: activite?.last_note_by
        ? memberDisplayName(activite.last_note_by, members)
        : null,
      // Le numéro appartient à la PERSONNE : invalide ici, invalide partout.
      phoneInvalid: contact?.phone_status === "invalide",
    });
  }

  const projets: ProjetAccessible[] = ((properties ?? []) as PropertyRow[])
    .map((p) => ({
      id: p.id,
      label: propertyLabelOf(p) ?? "Bien sans nom",
      city: p.location_city ?? null,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));

  return {
    items,
    members,
    projets,
    chargeA: new Date(now).toISOString(),
    tronquee: (profiles ?? []).length >= PLAFOND_LISTE,
    counters: {
      total: items.length,
      /* « a_contacter » est le nouveau nom de « nouveau ». Les deux sont
         acceptés le temps que les écrans basculent : la reprise a renommé la
         valeur sur la personne, les manifestations gardent l'ancienne comme
         historique, et un compteur qui ne connaîtrait qu'un seul des deux
         afficherait zéro sans rien signaler. */
      nouveaux: items.filter(
        (i) =>
          i.profile.pipeline_stage === "a_contacter" ||
          i.profile.pipeline_stage === "nouveau",
      ).length,
      nonAffectes: items.filter((i) => i.assignees.length === 0).length,
      enRetard: items.filter((i) => i.overdue).length,
      sansProchaineAction: items.filter((i) => i.noNextAction).length,
      fortPotentiel: items.filter((i) => i.profile.recommended_priority === "prioritaire")
        .length,
    },
  };
}

/**
 * Ligne de la boîte de réception, prête à sérialiser vers le navigateur.
 * DTO **délibérément réduit** : ni notes internes, ni motifs, ni réponses brutes
 * du funnel ne quittent le serveur pour alimenter une simple liste.
 */
export interface BuyerInboxRow {
  /** Clé de la LIGNE : une personne sur un projet. Deux lignes de la même
      personne sur deux projets ne doivent pas se confondre. */
  interestId: string | null;
  buyerProfileId: string;
  name: string;
  /** Prénom seul : le modèle WhatsApp s'ouvre sur « Bonjour [Prénom] ». */
  firstName: string | null;
  /** Message WhatsApp pré-écrit DU BIEN. `null` = le texte de repli. */
  whatsappMessage: string | null;
  emailMasked: string | null;
  phoneMasked: string | null;
  /**
   * D'OU VIENT LE NUMERO, deduit de l'indicatif cote serveur.
   * Le masquage est tout-ou-rien : l'indicatif n'y survit pas, le navigateur
   * ne peut donc rien en deduire. `null` = indicatif partage ou numero
   * invalide ; `numeroValide` separe les deux.
   */
  paysDuNumero: string | null;
  /** Faux = le numero ne correspond a rien. A signaler AVANT l'appel. */
  numeroValide: boolean;
  city: string | null;
  stage: string;
  qualificationStatus: string;
  interestCount: number;
  lastInterestAt: string | null;
  createdAt: string;
  lastPropertyId: string | null;
  lastPropertyLabel: string | null;
  /** Tous les biens qui l'intéressent — une carte, plusieurs repères. */
  properties: { id: string; label: string }[];
  /**
   * Les mêmes projets, avec l'identifiant de MANIFESTATION.
   *
   * Rattacher une activité à un bien est facultatif — « Général » est le cas
   * courant — mais caler une visite exige un bien précis, et c'est ici qu'on
   * trouve lequel.
   */
  projets: { interestId: string; label: string }[];
  assigneeNames: string[];
  assigneeIds: string[];
  /** Les partenaires qui travaillent ce dossier en ce moment. */
  transmisA: string[];
  nextActionAt: string | null;
  nextActionTitle: string | null;
  overdue: boolean;
  noNextAction: boolean;
  newInterest: boolean;
  unassigned: boolean;
  budgetMinCents: number | null;
  budgetMaxCents: number | null;
  /** Budget EFFECTIF : correction si elle existe, déclaration sinon. */
  budgetChoice: string | null;
  /** Ce que la personne a répondu — pour pouvoir dire « il avait déclaré X ». */
  budgetDeclare: string | null;
  budgetCorrige: string | null;
  /** C'est elle, et elle seule, qui colore la ligne. */
  qualification: BuyerQualification;
  qualificationReason: string | null;
  callAttempts: number;
  lastCallAt: string | null;
  lastCallOutcome: string | null;
  lastNote: string | null;
  lastNoteAt: string | null;
  lastNoteBy: string | null;
  phoneInvalid: boolean;
  /** Rappel ouvert à solder quand ce dossier est traité. */
  nextActionId: string | null;
  nextActionKind: string | null;
}

export function toInboxRow(item: BuyerListItem): BuyerInboxRow {
  return {
    interestId: item.interestId,
    buyerProfileId: item.profile.id,
    name: item.name,
    emailMasked: item.emailMasked,
    phoneMasked: item.phoneMasked,
    paysDuNumero: item.paysDuNumero,
    numeroValide: item.numeroValide,
    city: item.city,
    stage: item.stage,
    qualificationStatus: item.profile.qualification_status,
    interestCount: item.profile.interest_count,
    lastInterestAt: item.profile.last_interest_at,
    createdAt: item.profile.created_at,
    lastPropertyId: item.propertyId,
    lastPropertyLabel: item.propertyLabel,
    properties: item.propertyLabels,
    projets: item.projets,
    assigneeNames: item.assignees.map((a) => a.name),
    assigneeIds: item.assignees.map((a) => a.userId),
    transmisA: item.transmisA,
    nextActionAt: item.nextTask?.due_at ?? null,
    nextActionTitle: item.nextTask?.title ?? null,
    nextActionId: item.nextTask?.id ?? null,
    nextActionKind: item.nextTask?.kind ?? null,
    qualification: item.qualification,
    qualificationReason: item.qualificationReason,
    callAttempts: item.callAttempts,
    lastCallAt: item.lastCallAt,
    lastCallOutcome: item.lastCallOutcome,
    lastNote: item.lastNote,
    lastNoteAt: item.lastNoteAt,
    lastNoteBy: item.lastNoteBy,
    phoneInvalid: item.phoneInvalid,
    overdue: item.overdue,
    noNextAction: item.noNextAction,
    newInterest: item.newInterest,
    unassigned: item.assignees.length === 0,
    budgetMinCents: item.budgetMinCents,
    budgetMaxCents: item.budgetMaxCents,
    budgetChoice: item.budgetChoice,
    budgetDeclare: item.budgetDeclare,
    budgetCorrige: item.budgetCorrige,
    firstName: item.firstName,
    whatsappMessage: item.whatsappMessage,
  };
}

/** Convertit un agrégat de liste en carte Kanban (DTO minimal, déjà masqué). */
export function toKanbanCard(item: BuyerListItem, qualificationLabel: string): BuyerKanbanCard {
  return {
    interestId: item.interestId,
    propertyId: item.propertyId,
    buyerProfileId: item.profile.id,
    stage: item.stage,
    name: item.name,
    propertyLabel: item.propertyLabel,
    /* Tous les biens : une carte unique doit dire sur quoi elle porte. */
    properties: item.propertyLabels,
    city: item.city,
    qualificationLabel,
    interestCount: item.profile.interest_count,
    unassigned: item.assignees.length === 0,
    overdue: item.overdue,
    noNextAction: item.noNextAction,
    newInterest: item.newInterest,
    phoneMasked: item.phoneMasked,
    paysDuNumero: item.paysDuNumero,
    numeroValide: item.numeroValide,
    /* Les faits que la carte affiche. Ils sortent du MEME `item` que la
       ligne de liste : aucune requete de plus, et aucun risque que la carte
       et la fiche racontent deux histoires. */
    budgetLabel: libelleBudget({
      budgetChoice: item.budgetChoice,
      budgetBand: item.budgetBand,
    }),
    assigneeNames: item.assignees.map((a) => a.name),
    nextActionTitle: item.nextTask?.title ?? null,
    nextActionAt: item.nextTask?.due_at ?? null,
    createdAt: item.profile.created_at,
    qualification: item.qualification,
    lastNote: item.lastNote,
    lastNoteAt: item.lastNoteAt,
    lastNoteBy: item.lastNoteBy,
    emailMasked: item.emailMasked,
    whatsappMessage: item.whatsappMessage,
    firstName: item.firstName,
  };
}

/** Intérêt enrichi de son bien, pour la fiche acquéreur et la Fabrique. */
export interface BuyerInterestWithProperty {
  interest: BuyerInterestRow;
  propertyLabel: string | null;
  propertyCity: string | null;
}

/** Détail complet d'un dossier acquéreur. */
export interface BuyerProfileDetail {
  profile: BuyerProfileRow;
  contact: ContactRow | null;
  name: string;
  /** Message WhatsApp DU BIEN de la demande la plus récente. */
  whatsappMessage: string | null;
  /** Coordonnées déjà masquées selon le rôle. */
  email: string | null;
  phone: string | null;
  criteria: BuyerSearchCriteriaRow | null;
  interests: BuyerInterestWithProperty[];
  assignees: { userId: string; name: string; responsibility: string }[];
  tasks: TaskRow[];
  /** Tâche ouverte dont l'échéance vient en premier — ce qu'il faut faire ensuite. */
  nextTask: TaskRow | null;
  /** Échéance de `nextTask` déjà dépassée. Calculé ici : l'heure courante
      n'a rien à faire dans le rendu d'un composant. */
  nextTaskOverdue: boolean;
  activities: ActivityRow[];
  auditEvents: AuditEventRow[];
  /** Vrai quand la base a REFUSÉ l'historique, et non quand il est vide. */
  auditIndisponible: boolean;
  members: Map<string, MemberInfo>;
  offerPropertyLabel: string | null;
  /**
   * Les transmissions à un partenaire, les annulées comprises : on marque, on
   * ne supprime pas, et la fiche doit pouvoir dire « confié le 3, annulé le 5 ».
   */
  transmissions: BuyerTransmissionRow[];
  /**
   * Les agences partenaires, actives ET suspendues.
   *
   * Les suspendues sont là pour une seule raison : NOMMER les transmissions
   * déjà posées. Sans elles, suspendre un partenaire remplacerait son nom par
   * un identifiant sur toutes les fiches où on lui avait confié quelqu'un. Le
   * choix du destinataire, lui, ne retient que les actives — la base refuse de
   * toute façon une organisation suspendue.
   */
  partenaires: { id: string; name: string; actif: boolean }[];
  /**
   * Cette personne a-t-elle accepté que son dossier soit confié à un tiers ?
   *
   * Presque toujours NON aujourd'hui : les formulaires ne posent pas encore la
   * question (c'est l'étape 4). La transmission n'est donc PAS bloquée — elle
   * le serait pour tout le monde, et Jean-Charles ne pourrait plus travailler
   * les leads des Airelles — mais l'écran le dit, et la base en garde la trace
   * (`privacy_records`, finalité `transmission_partenaire`, choix
   * `non_demande`).
   */
  consentementTransmission: boolean;
  /**
   * D'OÙ VIENT CHAQUE GROUPE DE CHAMPS de la fiche de recherche.
   *
   * Sans cette lecture, l'écran afficherait « Font-Romeu » comme zone
   * recherchée sur 811 fiches où personne n'a jamais dit chercher à
   * Font-Romeu : c'est la commune du bien cliqué. La provenance est donc
   * affichée À CÔTÉ de la valeur, et non reléguée dans un historique.
   */
  provenances: BuyerCriteriaSourceRow[];
  /**
   * La liste des critères normalisés, partagée avec les biens.
   *
   * Chargée avec la fiche plutôt qu'à l'ouverture d'un menu : on la consulte
   * au téléphone, et un sélecteur qui attend un aller-retour réseau pendant
   * qu'on parle ne sert à personne.
   */
  criteresDisponibles: SearchTagRow[];
}

export async function getBuyerProfileDetail(
  buyerProfileId: string,
  canViewContacts: boolean,
): Promise<BuyerProfileDetail | null> {
  const supabase = await createSupabaseServerClient();

  const { data: profileRow } = await supabase
    .from("buyer_profiles")
    .select("*")
    .eq("id", buyerProfileId)
    .maybeSingle();
  // Absent OU non autorisé (RLS) : dans les deux cas, rien n'est révélé.
  if (!profileRow) return null;
  const profile = profileRow as BuyerProfileRow;

  const [
    { data: contactRow },
    { data: criteriaRow },
    { data: interestRows },
    { data: assignmentRows },
    { data: transmissionRows },
    { data: partenaireRows },
    { data: consentementRows },
    { data: provenanceRows },
    { data: tagRows },
    { data: taskRows },
    { data: activityRows },
    { data: auditRows, error: auditError },
    members,
  ] = await Promise.all([
    supabase.from("contacts").select("*").eq("id", profile.contact_id).maybeSingle(),
    supabase
      .from("buyer_search_criteria")
      .select("*")
      .eq("buyer_profile_id", buyerProfileId)
      .maybeSingle(),
    supabase
      .from("buyer_interests")
      .select("*")
      .eq("buyer_profile_id", buyerProfileId)
      .order("created_at", { ascending: false }),
    supabase.from("buyer_assignments").select("*").is("released_at", null).eq("buyer_profile_id", buyerProfileId),
    /* Les transmissions de ce dossier, annulées comprises. */
    supabase
      .from("buyer_transmissions")
      .select("*")
      .eq("buyer_profile_id", buyerProfileId)
      .order("transmis_le", { ascending: false }),
    /* Les partenaires : des Organisations, pas une table « partenaires » — ce
       serait un deuxième objet pour la même chose. Les SUSPENDUES sont lues
       aussi, pour pouvoir nommer les transmissions passées ; elles ne sont pas
       proposables, et la base refuserait l'appel (déclencheur
       `buyer_transmissions_partenaire_valide`). */
    supabase
      .from("organizations")
      .select("id, name, status")
      .eq("kind", "agence_partenaire")
      .order("name", { ascending: true }),
    /* Le consentement de transmission, s'il a été demandé un jour. */
    supabase
      .from("privacy_records")
      .select("choice")
      .eq("buyer_profile_id", buyerProfileId)
      .eq("purpose", "transmission_partenaire")
      .eq("choice", "accorde")
      .limit(1),
    /* La provenance de chaque groupe de champs : lue avec la fiche, affichée
       avec elle. */
    supabase
      .from("buyer_criteria_sources")
      .select("*")
      .eq("buyer_profile_id", buyerProfileId),
    /* Les critères normalisés ACTIFS. Un critère retiré de la liste reste
       lisible sur les fiches qui le portent (la valeur est un slug, pas une
       jointure) ; il n'est simplement plus proposable. */
    supabase
      .from("search_tags")
      .select("*")
      .eq("actif", true)
      .order("famille", { ascending: true })
      .order("label", { ascending: true }),
    supabase
      .from("tasks")
      .select("*")
      .eq("buyer_profile_id", buyerProfileId)
      .order("due_at", { ascending: true }),
    supabase
      .from("activities")
      .select("*")
      .eq("buyer_profile_id", buyerProfileId)
      .order("occurred_at", { ascending: false }),
    /* L'historique est lisible par l'administration, et par celui qui
       travaille le dossier (politique `audit_events_crm_read`). Un refus de la
       base n'est PAS une absence d'événement : il se journalise, sinon il
       s'affiche en « Aucun événement » et on cherche le bug pendant une
       journée — c'est exactement ce qui est arrivé. */
    supabase
      .from("audit_events")
      .select("*")
      .eq("entity_type", "buyer_profile")
      .eq("entity_id", buyerProfileId)
      .order("created_at", { ascending: false }),
    getMembersMap(),
  ]);

  /* Un refus de la base n'est PAS une absence d'événement. Sans cette
     trace, « permission denied for function » s'affichait en « Aucun
     événement » et se cherchait une journée. */
  if (auditError) {
    console.warn("historique acquereur refuse par la base", {
      buyerProfileId,
      code: auditError.code,
      message: auditError.message,
    });
  }

  const interests = (interestRows ?? []) as BuyerInterestRow[];
  const propertyIds = [
    ...new Set([
      ...interests.map((i) => i.property_id),
      ...(profile.offer_property_id ? [profile.offer_property_id] : []),
    ]),
  ];
  const { data: propertyRows } = propertyIds.length
    ? await supabase.from("properties").select("*").in("id", propertyIds)
    : { data: [] };
  const propertyById = new Map(((propertyRows ?? []) as PropertyRow[]).map((p) => [p.id, p]));

  /* Le message WhatsApp du bien de la demande la plus recente. Le bouton est
     sur cette fiche : lui laisser le texte de Cassis enverrait « la maison a
     Cassis » au prospect des 2 Alpes. */
  const { data: configRows } = propertyIds.length
    ? await supabase
        .from("property_public_config")
        .select("property_id, whatsapp_message")
        .in("property_id", propertyIds)
    : { data: [] };
  const bienPrincipal = interests[0]?.property_id ?? null;
  const whatsappMessage =
    (((configRows ?? []) as { property_id: string; whatsapp_message: string | null }[]).find(
      (c) => c.property_id === bienPrincipal,
    )?.whatsapp_message ?? null);

  /* MODE DÉMONSTRATION : la substitution a lieu ICI, à la source, et non dans
     les composants. Un écran oublié afficherait sinon la vraie donnée, et
     `buyer-interests.tsx` — composant client — la recevrait en clair dans la
     charge de page quoi qu'affiche l'écran. En remplaçant la ligne de contact
     dès sa lecture, tout ce qui en découle suit : nom, coordonnées masquées,
     message WhatsApp pré-rempli. */
  const contactReel = (contactRow as ContactRow | null) ?? null;
  const contactDemo =
    contactReel && (await modeDemonstrationActif()) ? contactFictif(contactReel) : contactReel;
  /* LE MASQUAGE PAR DATE, SUR LA FICHE AUSSI, ET AU MEME ENDROIT.
     La fiche est l'ecran ou le numero est le plus en evidence — un bouton
     d'appel. Elle lit UN dossier : le jour se prend donc directement sur lui,
     sans carte intermediaire. */
  const masqueesDepuis = await coordonneesMasqueesDepuis();
  const contact =
    contactDemo === null
      ? null
      : (contactsMasques(
          [contactDemo],
          masqueesDepuis,
          new Map([[contactDemo.id, profile.created_at]]),
        )[0] ?? null);

  const tasks = (taskRows ?? []) as TaskRow[];
  // Une tâche sans échéance passe après celles qui en ont une.
  const nextTask =
    tasks
      .filter((t) => t.status !== "fait" && t.status !== "annule")
      .sort((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999"))[0] ?? null;

  return {
    profile,
    contact,
    name: contactName(contact?.first_name ?? null, contact?.last_name ?? null),
    whatsappMessage,
    email: maskContactValue(contact?.email ?? null, canViewContacts),
    phone: maskContactValue(contact?.phone ?? null, canViewContacts),
    criteria: (criteriaRow as BuyerSearchCriteriaRow | null) ?? null,
    interests: interests.map((interest) => {
      const p = propertyById.get(interest.property_id);
      return {
        interest,
        propertyLabel: propertyLabelOf(p),
        propertyCity: p?.location_city ?? null,
      };
    }),
    assignees: ((assignmentRows ?? []) as BuyerAssignmentRow[]).map((a) => ({
      userId: a.user_id,
      name: memberDisplayName(a.user_id, members),
      responsibility: a.responsibility,
    })),
    tasks,
    nextTask,
    nextTaskOverdue: Boolean(
      nextTask?.due_at && new Date(nextTask.due_at).getTime() < Date.now(),
    ),
    activities: activitesFictives(
      (activityRows ?? []) as ActivityRow[],
      await modeDemonstrationActif(),
    ),
    auditEvents: (auditRows ?? []) as AuditEventRow[],
    auditIndisponible: Boolean(auditError),
    members,
    offerPropertyLabel: profile.offer_property_id
      ? propertyLabelOf(propertyById.get(profile.offer_property_id))
      : null,
    transmissions: (transmissionRows ?? []) as BuyerTransmissionRow[],
    partenaires: (
      (partenaireRows ?? []) as { id: string; name: string; status: string }[]
    ).map((o) => ({ id: o.id, name: o.name, actif: o.status === "actif" })),
    consentementTransmission: (consentementRows ?? []).length > 0,
    provenances: (provenanceRows ?? []) as BuyerCriteriaSourceRow[],
    criteresDisponibles: (tagRows ?? []) as SearchTagRow[],
  };
}


/** Dossiers acquéreurs ayant manifesté un intérêt sur un bien donné (Fabrique). */
export interface PropertyBuyerRow {
  profile: BuyerProfileRow;
  name: string;
  phoneMasked: string | null;
  emailMasked: string | null;
  interest: BuyerInterestRow;
  assigneeNames: string[];
}

export async function listBuyersForProperty(
  propertyId: string,
  canViewContacts: boolean,
): Promise<PropertyBuyerRow[]> {
  const supabase = await createSupabaseServerClient();

  /* LES LIGNES MARQUEES DOUBLON NE COMPTENT PAS. Sans ce filtre, la vue
     retenait la PLUS RECENTE des manifestations d'une personne sur ce bien,
     donc justement celle qui redouble l'autre : la date affichee etait celle
     du second clic, pas celle de la vraie demande. */
  const { data: interestRows } = await supabase
    .from("buyer_interests")
    .select("*")
    .eq("property_id", propertyId)
    .not("buyer_profile_id", "is", null)
    .is("doublon_de", null)
    .order("created_at", { ascending: false });

  const interests = (interestRows ?? []) as BuyerInterestRow[];
  const profileIds = [
    ...new Set(interests.map((i) => i.buyer_profile_id).filter((v): v is string => Boolean(v))),
  ];
  if (profileIds.length === 0) return [];

  const [{ data: profileRows }, { data: assignmentRows }, members] = await Promise.all([
    supabase.from("buyer_profiles").select("*").in("id", profileIds),
    supabase.from("buyer_assignments").select("*").is("released_at", null).in("buyer_profile_id", profileIds),
    getMembersMap(),
  ]);

  const profiles = (profileRows ?? []) as BuyerProfileRow[];
  const profileById = new Map(profiles.map((p) => [p.id, p]));
  const contactIds = [...new Set(profiles.map((p) => p.contact_id))];
  const { data: contactRows } = contactIds.length
    ? await supabase.from("contacts").select("*").in("id", contactIds)
    : { data: [] };
  /* MODE DÉMONSTRATION : la substitution a lieu ICI, à la source, et non dans
     les composants. Un écran oublié afficherait sinon la vraie donnée, et
     `buyer-interests.tsx` — composant client — la recevrait en clair dans la
     charge de page quoi qu'affiche l'écran. En remplaçant la ligne de contact
     dès sa lecture, tout ce qui en découle suit : nom, coordonnées masquées,
     message WhatsApp pré-rempli. */
  const enDemonstration = await modeDemonstrationActif();
  /* LE MASQUAGE PAR DATE, LUI AUSSI A LA SOURCE.
     Le jour du dossier ne vit pas sur `contacts` : la table ignore les
     dossiers, c'est `buyer_profiles.contact_id` qui les relie. On passe donc
     la correspondance. Un contact porteur de plusieurs dossiers retient le
     PLUS ANCIEN : si la personne etait deja suivie avant la bascule, un
     nouveau clic de sa part ne doit pas faire disparaitre un travail en
     cours. */
  const jourDuDossierParContact = new Map<string, string | null>();
  for (const p of (profiles ?? []) as { contact_id: string; created_at: string }[]) {
    const connu = jourDuDossierParContact.get(p.contact_id);
    if (connu === undefined || (p.created_at ?? "") < (connu ?? "")) {
      jourDuDossierParContact.set(p.contact_id, p.created_at ?? null);
    }
  }
  const masqueesDepuis = await coordonneesMasqueesDepuis();
  const contactById = new Map(
    contactsMasques(
      contactsFictifs((contactRows ?? []) as ContactRow[], enDemonstration),
      masqueesDepuis,
      jourDuDossierParContact,
    ).map((c) => [c.id, c]),
  );

  const assigneesByProfile = new Map<string, string[]>();
  for (const a of ((assignmentRows ?? []) as BuyerAssignmentRow[])) {
    const list = assigneesByProfile.get(a.buyer_profile_id) ?? [];
    list.push(memberDisplayName(a.user_id, members));
    assigneesByProfile.set(a.buyer_profile_id, list);
  }

  // Un seul dossier par personne : on garde l'intérêt le plus récent par dossier.
  const seen = new Set<string>();
  const rows: PropertyBuyerRow[] = [];
  for (const interest of interests) {
    const pid = interest.buyer_profile_id;
    if (!pid || seen.has(pid)) continue;
    const profile = profileById.get(pid);
    if (!profile) continue; // non visible pour ce rôle (RLS)
    seen.add(pid);
    const contact = contactById.get(profile.contact_id) ?? null;
    rows.push({
      profile,
      name: contactName(contact?.first_name ?? null, contact?.last_name ?? null),
      phoneMasked: maskContactValue(contact?.phone ?? null, canViewContacts),
      emailMasked: maskContactValue(contact?.email ?? null, canViewContacts),
      interest,
      assigneeNames: assigneesByProfile.get(pid) ?? [],
    });
  }
  return rows;
}

// --- Les fiches archivées (écran administrateur) -----------------------------

export interface ContactArchive {
  buyerProfileId: string;
  nom: string;
  email: string | null;
  telephone: string | null;
  /** ISO. */
  archiveLe: string;
  archivePar: string | null;
  motif: string | null;
  /** Nombre de manifestations d'intérêt rattachées, archivées avec la fiche. */
  nbInterets: number;
}

/**
 * Les fiches archivées, pour que l'administrateur puisse les relire et les
 * rétablir.
 *
 * SANS CET ÉCRAN, L'ARCHIVAGE SERAIT UNE SUPPRESSION. Une fiche retirée des
 * listes et introuvable ensuite est perdue, quoi qu'en dise la base : la
 * réversibilité n'existe que si quelqu'un peut voir ce qu'il y a à rétablir.
 *
 * Volontairement maigre — ni tâches, ni critères, ni agrégats d'activité. On
 * vient ici pour reconnaître une fiche et décider, pas pour la travailler ; et
 * c'est un écran rare, qui n'a pas à coûter ce que coûte la liste de travail.
 *
 * La RLS reste l'autorité sur ce qui est lisible : cette fonction ne lève
 * aucune politique.
 */
export async function loadArchivedBuyers(): Promise<ContactArchive[]> {
  const supabase = await createSupabaseServerClient();

  const [{ data: profiles }, { data: contacts }, { data: interests }, members] = await Promise.all([
    toutesLesLignes(
      (de, a) =>
        supabase
          .from("buyer_profiles")
          .select("*")
          .not("archive_le", "is", null)
          .order("archive_le", { ascending: false })
          .order("id")
          .range(de, a),
      PLAFOND_LISTE,
    ),
    toutesLesLignes(
      (de, a) => supabase.from("contacts").select("*").order("id").range(de, a),
      PLAFOND_LISTE,
    ),
    toutesLesLignes(
      (de, a) =>
        supabase
          .from("buyer_interests")
          .select("id, buyer_profile_id")
          .not("buyer_profile_id", "is", null)
          .order("id")
          .range(de, a),
      PLAFOND_LISTE,
    ),
    getMembersMap(),
  ]);

  /* MODE DÉMONSTRATION : la substitution a lieu ICI, à la source, et non dans
     les composants. Un écran oublié afficherait sinon la vraie donnée, et
     `buyer-interests.tsx` — composant client — la recevrait en clair dans la
     charge de page quoi qu'affiche l'écran. En remplaçant la ligne de contact
     dès sa lecture, tout ce qui en découle suit : nom, coordonnées masquées,
     message WhatsApp pré-rempli. */
  const enDemonstration = await modeDemonstrationActif();
  const contactById = new Map(
    contactsFictifs((contacts ?? []) as ContactRow[], enDemonstration).map((c) => [c.id, c]),
  );

  const interetsParProfil = new Map<string, number>();
  for (const i of (interests ?? []) as { buyer_profile_id: string | null }[]) {
    if (!i.buyer_profile_id) continue;
    interetsParProfil.set(i.buyer_profile_id, (interetsParProfil.get(i.buyer_profile_id) ?? 0) + 1);
  }

  return ((profiles ?? []) as BuyerProfileRow[]).map((p) => {
    const c = contactById.get(p.contact_id);
    const nom = [c?.first_name, c?.last_name].filter(Boolean).join(" ").trim();

    return {
      buyerProfileId: p.id,
      /* Une fiche sans nom lisible reste identifiable : sinon la ligne serait
         vide et on ne saurait pas ce qu'on rétablit. */
      nom: nom || c?.company_name || c?.email || "Contact sans nom",
      email: c?.email ?? null,
      telephone: c?.phone ?? null,
      archiveLe: p.archive_le!,
      archivePar: p.archive_par ? memberDisplayName(p.archive_par, members) : null,
      motif: p.archive_motif,
      nbInterets: interetsParProfil.get(p.id) ?? 0,
    };
  });
}
