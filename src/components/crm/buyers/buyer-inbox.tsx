"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Chip, EmptyState } from "@/components/crm/ui";
import { cssVarRef } from "@/modules/crm/status-visuals";
import { useRouter } from "next/navigation";
import { ContactRapide } from "./contact-rapide";
import { OrigineDuNumero } from "./origine-du-numero";
import { fileDAppels, positionDansLaFile, suivantDansLaFile } from "@/modules/buyers/crm/file-appels";
import { PanneauTraitement } from "./panneau-traitement";
import {
  QUALIFICATION_BADGE,
  QUALIFICATION_LABELS,
  QUALIFICATION_TEINTE,
} from "@/modules/buyers/crm/qualification";
import { BadgeProjet } from "./barre-projets";
import { numeroAppelable } from "@/modules/buyers/crm/telephone";
import { formatDateTime, formatJour } from "@/modules/crm/format";
import {
  buyerStageLabels,
  buyerStageVisual,
  BUYER_PIPELINE_STAGES,
} from "@/modules/buyers/crm/labels";
import type { BuyerInboxRow } from "@/modules/buyers/crm/queries";
import { FILTRES_RAPIDES, porteLeSignal, type Signal } from "@/modules/buyers/crm/signaux";
/* Re-exportes pour les appelants historiques (dont les tests) : le vocabulaire
   lui-meme vit desormais dans un module, pour que la page pipeline — un
   composant SERVEUR — puisse filtrer avec exactement les memes tranches. */
export { BUDGET_FILTERS, budgetCorrespond } from "@/modules/buyers/crm/budget";
import { BUDGET_FILTERS, budgetCorrespond, libelleBudget } from "@/modules/buyers/crm/budget";
import {
  QUALIFICATION_FILTERS,
  qualificationCorrespond,
} from "@/modules/buyers/crm/qualification-filtre";
import { lireTri, TRI_PAR_DEFAUT, type TriAcquereurs } from "@/modules/buyers/crm/navigation";
import {
  RESPONSABLE_AUCUN,
  RESPONSABLE_TOUS,
  libelleResponsable,
  responsableCorrespond,
} from "@/modules/buyers/crm/responsable";

/**
 * Boîte de réception opérationnelle des acquéreurs.
 *
 * Recherche, filtres, compteurs réels et tri sont appliqués **en mémoire** sur
 * les dossiers déjà autorisés par la RLS : aucun filtre ne peut élargir la
 * visibilité, il ne fait que restreindre ce que l'utilisateur voit déjà.
 *
 * Les signaux visuels ne reposent jamais sur la seule couleur : chaque signal
 * porte une icône et un libellé.
 */

/**
 * `arrivee` va du plus RECENT au plus ancien, `arrivee_ancienne` l'inverse.
 *
 * Les deux servent, et pas aux memes moments : le plus recent d'abord pour
 * traiter ce qui vient de tomber, le plus ancien d'abord pour retrouver ceux
 * qui attendent depuis trois semaines. Un seul sens obligeait a lire la liste
 * a l'envers de tete.
 */
/* Les valeurs vivent dans `navigation`, avec les filtres : c'est ce module qui
   les écrit dans l'adresse et les relit au retour d'une fiche. Les redéclarer
   ici ferait diverger ce que l'écran propose de ce que l'adresse sait porter. */
type SortKey = TriAcquereurs;


function urgency(row: BuyerInboxRow): number {
  let w = 0;
  if (row.overdue) w += 8;
  if (row.newInterest) w += 5;
  if (row.unassigned) w += 4;
  if (row.noNextAction) w += 3;
  return w;
}

export function BuyerInbox({
  rows,
  members,
  signalInitial = "tous",
  montrerProjet = true,
  contexte = "",
  budgetInitial,
  qualificationInitiale,
  stageInitial,
  responsableInitial,
  triInitial,
  rechercheInitiale,
  resumeDisponible = false,
  moiUserId = null,
  peutAffecterAutrui = false,
  chargeA,
}: {
  rows: BuyerInboxRow[];
  members: { userId: string; name: string }[];
  /** Signal pre-selectionne, lu dans l'URL par la page serveur. */
  signalInitial?: Signal;
  /** Afficher le badge de projet sur chaque ligne. */
  montrerProjet?: boolean;
  /**
   * Selection courante, recopiee dans chaque lien de fiche : c'est ainsi que
   * le retour depuis une fiche retrouve le projet et la vue. Un etat garde en
   * memoire aurait ete efface par l'aller-retour.
   */
  contexte?: string;
  /**
   * Tranche de budget preselectionnee, telle qu'elle arrive dans l'URL.
   *
   * C'est ce qui permet au commercial d'atterrir directement sur les dossiers
   * au-dessus d'un million : la destination apres connexion porte
   * `?budget=plus_1m`. Une valeur inconnue ne filtre rien — la liste des
   * tranches reste ici, et une seule fois, pour qu'elle ne puisse pas deriver.
   */
  budgetInitial?: string;
  /** Niveau de qualification posé par l'URL (`?qualification=`). */
  qualificationInitiale?: string;
  /** Étape et responsable posés par l'URL — mêmes raisons. */
  stageInitial?: string;
  responsableInitial?: string;
  /** L'ordre de la liste (`?tri=`) et la recherche (`?q=`), posés par l'URL eux
      aussi : c'est ce qui les fait survivre à l'aller-retour vers une fiche. */
  triInitial?: string;
  rechercheInitiale?: string;
  /** La mise en forme d'une note par IA est-elle configurée ? Décidé côté
      serveur : la présence d'une clé d'API ne se devine pas du navigateur. */
  resumeDisponible?: boolean;
  /** Mon identifiant, et mon droit de confier un dossier a autrui. */
  moiUserId?: string | null;
  peutAffecterAutrui?: boolean;
  /** Instant de chargement, fourni par le serveur : voir `maintenant`. */
  chargeA: string;
}) {
  const [signal, setSignal] = useState<Signal>(signalInitial);
  const [search, setSearch] = useState(rechercheInitiale ?? "");
  /* Replies sur telephone, deployes au-dela : voir le bloc de filtres. */
  const [filtresDeplies, setFiltresDeplies] = useState(false);

  /*
   * Le dossier ouvert dans le panneau, et l'ORDRE DE LA FILE figé au moment où
   * la session d'appels démarre.
   *
   * Figer l'ordre n'est pas un détail : le dossier qu'on vient d'enregistrer
   * sort de la file (il a désormais un rappel futur), toutes les positions
   * glissent d'un cran, et « suivant » sauterait un dossier sans que personne
   * ne le remarque.
   */
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [ordreFile, setOrdreFile] = useState<string[]>([]);
  const router = useRouter();

  /* Le panneau y tient a jour « il y a une saisie non enregistree ». C'est ICI
     qu'on change de dossier, donc c'est ici qu'il faut prevenir — une note
     dictee au telephone et perdue en changeant de ligne, et l'outil est
     abandonne le jour meme. */
  const saleRef = useRef(false);

  /** Vrai si l'on peut quitter le dossier ouvert : sinon on demande. */
  function peutQuitter(): boolean {
    if (!saleRef.current) return true;
    return window.confirm(
      "Vous avez une saisie non enregistrée sur ce dossier. La perdre ?",
    );
  }
  const [stage, setStage] = useState<string>(stageInitial ?? "tous");
  const [budget, setBudget] = useState<string>(() =>
    BUDGET_FILTERS.some((b) => b.value === budgetInitial) ? budgetInitial! : "tous",
  );
  const [qualif, setQualif] = useState<string>(() =>
    QUALIFICATION_FILTERS.some((q) => q.value === qualificationInitiale)
      ? qualificationInitiale!
      : "tous",
  );
  const [owner, setOwner] = useState<string>(responsableInitial ?? "tous");

  const [sort, setSort] = useState<SortKey>(() => lireTri(triInitial));

  /**
   * La recherche écrite dans l'adresse, en retard d'une pause de frappe.
   *
   * On veut deux choses contradictoires : que la recherche survive à
   * l'ouverture d'une fiche, et que l'adresse ne se réécrive pas vingt fois
   * par mot. Un délai de 400 ms les concilie — on tape sans rien déclencher,
   * et dès qu'on s'arrête l'adresse rattrape. Le lien vers la fiche, lui,
   * emporte la valeur VIVANTE : cliquer juste après avoir tapé ne perd rien.
   */
  const [rechercheDansAdresse, setRechercheDansAdresse] = useState(search);
  useEffect(() => {
    const t = setTimeout(() => setRechercheDansAdresse(search), 400);
    return () => clearTimeout(t);
  }, [search]);

  /* Un filtre replie qui filtre encore est un piege : on cherche un nom, il
     n'apparait pas, et rien a l'ecran ne dit pourquoi. La pastille porte donc
     le nombre de filtres actifs meme quand le bloc est ferme. */
  const filtresReplies =
    (stage !== "tous" ? 1 : 0) +
    (budget !== "tous" ? 1 : 0) +
    (qualif !== "tous" ? 1 : 0) +
    (owner !== "tous" ? 1 : 0);


  /**
   * LES FILTRES VIVENT DANS L'ADRESSE.
   *
   * Le défaut signalé le 5 novembre : « lorsque l'on met des filtres, que l'on
   * clique sur un prospect, si on revient en arrière tous les filtres se sont
   * enlevés et il faut à chaque fois les remettre ». Il est réel et il était
   * entier : ces cinq filtres ne vivaient QUE dans la mémoire de ce composant.
   * Le bouton « Précédent » du navigateur revenait donc sur une adresse qui
   * n'avait jamais su qu'ils existaient, et le composant repartait de zéro.
   *
   * POURQUOI `history.replaceState` ET NON `router.replace`. Ce dernier
   * redemande la page au serveur à CHAQUE clic de pastille — exactement la
   * tempête de rechargements qu'on a passé du temps à supprimer, sur l'écran
   * le plus chargé du CRM. `replaceState` ne fait qu'écrire l'adresse : aucun
   * aller-retour, aucun rendu. Le navigateur la mémorise, et c'est tout ce
   * qu'il faut pour que « Précédent » retrouve l'écran qu'on avait.
   *
   * `replace` et non `push` : filtrer n'est pas naviguer. Sinon, revenir en
   * arrière déferait les filtres un par un au lieu de quitter la liste.
   *
   * LA RECHERCHE ET LE TRI Y SONT MAINTENANT. Ils en étaient absents, et
   * c'était le même défaut, à moitié corrigé : on triait par date d'arrivée ou
   * on cherchait un nom, on ouvrait un dossier, on revenait — et l'ordre comme
   * la recherche étaient repartis de zéro. La recherche passe par une pause de
   * frappe (`rechercheDansAdresse`) : l'adresse ne se réécrit pas vingt fois
   * par mot, mais elle finit toujours par savoir ce qu'on cherche.
   */
  useEffect(() => {
    if (typeof window === "undefined") return;
    const q = new URLSearchParams(window.location.search);
    const poser = (cle: string, valeur: string | null) => {
      if (valeur && valeur !== "tous") q.set(cle, valeur);
      else q.delete(cle);
    };
    poser("signal", signal);
    poser("budget", budget);
    poser("qualification", qualif);
    poser("stage", stage);
    poser("responsable", owner);
    poser("tri", sort === TRI_PAR_DEFAUT ? null : sort);
    poser("q", rechercheDansAdresse.trim() || null);
    const chaine = q.toString();
    const cible = `${window.location.pathname}${chaine ? `?${chaine}` : ""}`;
    /* Ne rien écrire quand rien ne change : une entrée d'historique identique
       n'apporte rien et brouille le « Précédent ». */
    if (cible !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(null, "", cible);
    }
  }, [signal, budget, qualif, stage, owner, sort, rechercheDansAdresse]);

  /**
   * Le contexte emporté vers la fiche : l'état VIVANT des filtres, pas la
   * photo prise par le serveur au chargement. Sans ça, « ← Boîte de réception »
   * ramenait aux filtres qu'on avait en arrivant, pas à ceux qu'on venait de
   * poser.
   */
  const contexteVivant = useMemo(() => {
    const q = new URLSearchParams(contexte.startsWith("?") ? contexte.slice(1) : contexte);
    const poser = (cle: string, valeur: string | null) => {
      if (valeur && valeur !== "tous") q.set(cle, valeur);
      else q.delete(cle);
    };
    poser("signal", signal);
    poser("budget", budget);
    poser("qualification", qualif);
    poser("stage", stage);
    poser("responsable", owner);
    /* Le tri et la recherche VIVANTS, pas ceux de l'adresse : la recherche
       attend une pause de frappe avant d'y être écrite, et cliquer sur une
       ligne juste après avoir tapé ne doit pas perdre le mot qu'on cherchait. */
    poser("tri", sort === TRI_PAR_DEFAUT ? null : sort);
    poser("q", search.trim() || null);
    const chaine = q.toString();
    return chaine ? `?${chaine}` : "";
  }, [contexte, signal, budget, qualif, stage, owner, sort, search]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();

    const filtered = rows.filter((r) => {
      if (needle) {
        // La recherche porte sur ce qui est AFFICHÉ : une coordonnée masquée
        // n'est pas interrogeable (elle n'a jamais quitté le serveur).
        const hay = [
          r.name,
          r.emailMasked,
          r.phoneMasked,
          r.city,
          ...r.properties.map((p) => p.label),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      if (stage !== "tous" && r.stage !== stage) return false;
      /* Le prédicat vit dans `responsable` : le pipeline applique EXACTEMENT
         le même, et les deux vues ne peuvent plus donner deux nombres. */
      if (!responsableCorrespond(r, owner)) return false;
      if (budget !== "tous" && !budgetCorrespond(r, budget)) return false;
      if (qualif !== "tous" && !qualificationCorrespond(r, qualif)) return false;
      if (!porteLeSignal(r, signal)) return false;
      return true;
    });

    const sorted = [...filtered];
    if (sort === "urgence") {
      /* À urgence égale, le plus ancien d'abord : il attend depuis plus
         longtemps. Départager au score ne départageait rien — il valait 45
         pour tout le monde. */
      sorted.sort((a, b) => urgency(b) - urgency(a) || a.createdAt.localeCompare(b.createdAt));
    } else if (sort === "arrivee") {
      sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } else if (sort === "arrivee_ancienne") {
      sorted.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    } else {
      sorted.sort((a, b) => (b.lastInterestAt ?? "").localeCompare(a.lastInterestAt ?? ""));
    }
    return sorted;
  }, [rows, search, stage, budget, qualif, owner, sort, signal]);

  /**
   * La file d'appels porte sur ce qui est À L'ÉCRAN : filtrer par projet ou par
   * qualification doit restreindre la session, sinon « commencer les appels »
   * ramène les dossiers qu'on venait justement d'écarter.
   */
  /* L'instant de référence vient du SERVEUR (`chargeA`). Lire l'horloge
     pendant le rendu donnerait une file différente au serveur et au navigateur
     — et un rendu non reproductible, que React refuse à juste titre. */
  const maintenant = Date.parse(chargeA);
  const file = useMemo(() => fileDAppels(visible, maintenant), [visible, maintenant]);

  /**
   * LES CINQ FILTRES, NOMMES, ET LEUR BOUTON DE SORTIE.
   *
   * L'ecran pouvait se vider sans qu'aucun des cinq ne se designe : on lisait
   * « Aucun dossier acquereur ne correspond » et « Ajustez la recherche ou les
   * filtres », ce qui se lit comme une panne plutot que comme un filtre.
   */
  const filtresActifs = useMemo(() => {
    /* Une valeur VIDE n'est pas un filtre. Un `<select>` retombe a "" quand
       aucune de ses options ne correspond, et on annonçait « etape «  » » —
       un filtre sans nom, encore moins utile que pas de filtre du tout. */
    const actifs: { libelle: string; retirer: () => void }[] = [];
    if (signal && signal !== "tous") {
      const f = FILTRES_RAPIDES.find((x) => x.signal === signal);
      actifs.push({ libelle: `« ${f?.label ?? signal} »`, retirer: () => setSignal("tous") });
    }
    if (budget && budget !== "tous") {
      const b = BUDGET_FILTERS.find((x) => x.value === budget);
      actifs.push({ libelle: `budget « ${b?.label ?? budget} »`, retirer: () => setBudget("tous") });
    }
    if (qualif && qualif !== "tous") {
      const q = QUALIFICATION_FILTERS.find((x) => x.value === qualif);
      actifs.push({
        libelle: `qualification « ${q?.label ?? qualif} »`,
        retirer: () => setQualif("tous"),
      });
    }
    if (stage && stage !== "tous") {
      actifs.push({
        /* `?? stage` et non `|| stage` : un libelle absent se remplace par la
           valeur brute, qui dit au moins quelque chose. */
        libelle: `étape « ${buyerStageLabels[stage] ?? stage} »`,
        retirer: () => setStage("tous"),
      });
    }
    if (owner !== "tous") {
      /* `libelleResponsable` dit « À moi » plutôt que mon propre nom : on sait
         qui on est, le relire n'apprend rien. */
      actifs.push({
        libelle: `responsable « ${libelleResponsable(owner, members, moiUserId)} »`,
        retirer: () => setOwner(RESPONSABLE_TOUS),
      });
    }
    if (search.trim()) {
      actifs.push({ libelle: `recherche « ${search.trim()} »`, retirer: () => setSearch("") });
    }
    return actifs;
  }, [signal, budget, qualif, stage, owner, search, members, moiUserId]);

  /** Revenir a la liste entiere d'un seul geste. */
  function toutRetirer() {
    for (const f of filtresActifs) f.retirer();
  }

  const rowOuverte = useMemo(
    () => visible.find((r) => (r.interestId ?? r.buyerProfileId) === ouvert) ?? null,
    [visible, ouvert],
  );
  const { position, total: totalFile } = positionDansLaFile(ordreFile, ouvert);

  /** Ouvrir un dossier à la main démarre une file : celle de l'écran. */
  function ouvrir(row: BuyerInboxRow) {
    const cle = row.interestId ?? row.buyerProfileId;
    if (cle === ouvert) return;
    if (!peutQuitter()) return;
    if (ordreFile.length === 0) {
      setOrdreFile(file.map((r) => r.interestId ?? r.buyerProfileId));
    }
    setOuvert(cle);
  }

  /** « Commencer les appels » : on repart du haut d'une file fraîche. */
  function commencerLesAppels() {
    if (!peutQuitter()) return;
    const ordre = file.map((r) => r.interestId ?? r.buyerProfileId);
    setOrdreFile(ordre);
    setOuvert(ordre[0] ?? null);
  }

  /* Combien de « cases responsable » les lignes visibles occupent vraiment :
     chaque responsable rencontre, plus « non affectes » s'il y a des lignes
     sans personne. A un seul, le filtre ne peut rendre que tout ou rien. */
  const responsablesDistincts = useMemo(() => {
    const cases = new Set<string>();
    for (const r of rows) {
      if (r.unassigned) cases.add("aucun");
      for (const id of r.assigneeIds ?? []) cases.add(id);
    }
    return cases.size;
  }, [rows]);

  /**
   * « À MOI » EN UN CLIC.
   *
   * Le filtre par responsable existait déjà, mais replié sous « Filtrer et
   * trier » : il fallait ouvrir le bloc, dérouler un menu et y chercher son
   * propre nom. Trois gestes pour la question qu'on se pose en arrivant le
   * matin — et sur Les Airelles, où 378 des 392 demandes n'ont encore personne,
   * c'est le geste du quotidien.
   *
   * « Non affectés » REVIENT ICI, et c'est un revirement assumé : il avait été
   * retiré des filtres rapides le 10/11 parce qu'il « gardait neuf lignes sur
   * dix » et ne séparait donc rien. Le constat était juste, le rangement non :
   * ce n'est pas un signal sur l'état d'un dossier, c'est l'axe « qui le
   * traite ». À côté de « À moi », sur sa propre rangée, il répond à une vraie
   * question — qu'est-ce que personne n'a pris ? — au lieu de concurrencer
   * « en retard » ou « nouveau ».
   *
   * « À moi » n'écrit pas une valeur symbolique mais MON identifiant : un lien
   * partagé montre donc les dossiers de celui qui l'envoie, pas ceux du
   * lecteur. C'est ce qu'on attend d'un lien qu'on envoie pour se faire aider.
   */
  const pastillesResponsable = useMemo(() => {
    const p: { value: string; label: string }[] = [{ value: RESPONSABLE_TOUS, label: "Tous" }];
    if (moiUserId) p.push({ value: moiUserId, label: "À moi" });
    p.push({ value: RESPONSABLE_AUCUN, label: "Non affectés" });
    return p;
  }, [moiUserId]);

  return (
    <div className="flex flex-col gap-4">
      {/* PAS DE COMPTEURS ICI. « DOSSIERS / À CONTACTER / EN RETARD / SANS
          ACTION » en gros, puis « Tous / À contacter / En retard / Sans
          action » en pastilles trente pixels plus bas : deux formes pour une
          seule information, et deux fois la place. Ce sont les pastilles qui
          restent — elles filtrent, alors que les compteurs ne faisaient que
          compter la meme chose. */}

      {/* Recherche + filtres

          La recherche reste TOUJOURS visible : c'est le geste le plus fréquent.
          Le tri et les trois menus, eux, se replient sur téléphone. Dépliés,
          ils poussaient le premier dossier à plus de 700 px du haut : on
          traversait tout l'appareil de filtrage pour atteindre le premier nom,
          et le seul écran où l'on travaille vraiment en mobilité était le seul
          où l'on ne voyait personne. */}
      <div className="flex flex-col gap-2 rounded-[12px] border border-[var(--crm-line)] bg-[var(--crm-panel)] p-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <label className="min-w-0 sm:flex-1">
            <span className="sr-only">Rechercher un acquéreur</span>
            <input
              className="crm-input"
              type="search"
              placeholder="Rechercher (nom, e-mail, téléphone, ville…)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="crm-replier sm:hidden"
            aria-expanded={filtresDeplies}
            onClick={() => setFiltresDeplies((v) => !v)}
          >
            {filtresDeplies ? "Masquer les filtres" : "Filtrer et trier"}
            {filtresReplies > 0 ? (
              <span className="crm-replier__pastille">{filtresReplies}</span>
            ) : null}
          </button>
          <label
            className={`${filtresDeplies ? "flex" : "hidden sm:flex"} w-full min-w-0 items-center gap-1.5 sm:w-auto`}
          >
            <span className="crm-label shrink-0">Trier par</span>
            <select
              className="crm-select text-xs"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
            >
              <option value="urgence">Urgence</option>
              {/* Le SENS est ecrit. « Date d'arrivee » seul n'indiquait pas
                  lequel des deux bouts arrivait en premier. */}
              <option value="arrivee">Arrivée — plus récente d’abord</option>
              <option value="arrivee_ancienne">Arrivée — plus ancienne d’abord</option>
              <option value="activite">Dernière activité</option>
            </select>
          </label>
        </div>

        <div
          className={`${filtresDeplies ? "grid" : "hidden sm:grid"} grid-cols-1 gap-2 sm:flex sm:flex-wrap`}
        >
          <Select label="Étape" value={stage} onChange={setStage} options={[
            { value: "tous", label: "Toutes les étapes" },
            ...BUYER_PIPELINE_STAGES.map((s) => ({
              value: s as string,
              label: buyerStageLabels[s] ?? s,
            })),
          ]} />
          {/* Trier par responsable n'a de sens que si les lignes PEUVENT se
              separer par responsable. Le critere n'est pas le nombre de
              collaborateurs — `members` les liste tous, dans toute
              l'organisation — mais le nombre de responsables distincts
              reellement presents a l'ecran. Edouard, seul sur Les Airelles,
              en voit au plus un : « Tous / Non affectes / Edouard » lui
              propose alors trois formulations d'une meme reponse.
              Le filtre reste joignable par l'URL (`?responsable=`). */}
          {responsablesDistincts > 1 ? (
            <Select label="Responsable" value={owner} onChange={setOwner} options={[
              { value: "tous", label: "Tous" },
              { value: "aucun", label: "Non affectés" },
              ...members.map((m) => ({ value: m.userId, label: m.name })),
            ]} />
          ) : null}
        </div>
      </div>

      {/* Filtres rapides : une pastille, un clic, et la liste dit exactement ce
          que la pastille annonce. Ils se combinent avec les filtres detailles
          en dessous, et « Tous » les reinitialise. */}
      <div className="crm-rapides" role="group" aria-label="Filtres rapides">
        {FILTRES_RAPIDES.map((f) => {
          const n =
            f.signal === "tous" ? rows.length : rows.filter((r) => porteLeSignal(r, f.signal)).length;
          return (
            <button
              key={f.signal}
              type="button"
              className="crm-rapide"
              aria-pressed={signal === f.signal}
              onClick={() => setSignal(f.signal)}
            >
              {f.label}
              <span className="crm-rapide__n">{n}</span>
            </button>
          );
        })}
      </div>

      {/* QUI TRAITE : « Tous / À moi / Non affectés ». Voir
          `pastillesResponsable` pour le pourquoi.

          La rangée disparaît quand les lignes ne PEUVENT pas se séparer par
          responsable — un seul cas distinct à l'écran, et les trois pastilles
          ne seraient que trois formulations de la même réponse. Même critère
          que le menu déroulant au-dessus, et le filtre reste joignable par
          l'adresse (`?responsable=`). */}
      {responsablesDistincts > 1 ? (
        <div className="crm-rapides" role="group" aria-label="Responsable">
          {pastillesResponsable.map((p) => {
            /* Croisé avec le signal courant, mais pas avec le responsable
               courant — sinon les autres pastilles afficheraient zéro. */
            const n = rows.filter(
              (r) => porteLeSignal(r, signal) && responsableCorrespond(r, p.value),
            ).length;
            return (
              <button
                key={p.value}
                type="button"
                className="crm-rapide"
                aria-pressed={owner === p.value}
                onClick={() => setOwner(p.value)}
              >
                {p.label}
                <span className="crm-rapide__n">{n}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* LE BUDGET, SUR SA PROPRE RANGEE. C'etait un menu deroulant replie
          sous « Filtrer et trier » : trois clics pour une question qu'on se
          pose a chaque session. Deux axes separes, donc deux rangees — on
          croise une tranche avec « en retard » au lieu de choisir entre les
          deux. */}
      <div className="crm-rapides">
        {BUDGET_FILTERS.map((b) => {
          /* Le nombre que CETTE tranche ouvrira : croise avec le signal
             courant, mais pas avec la tranche courante — sinon toutes les
             autres afficheraient zero. */
          const n = rows.filter(
            (r) =>
              porteLeSignal(r, signal) &&
              responsableCorrespond(r, owner) &&
              budgetCorrespond(r, b.value),
          ).length;
          return (
            <button
              key={b.value}
              type="button"
              className="crm-rapide"
              aria-pressed={budget === b.value}
              onClick={() => setBudget(b.value)}
            >
              {b.label}
              <span className="crm-rapide__n">{n}</span>
            </button>
          );
        })}
      </div>

      {/* LE NIVEAU DE QUALIFICATION, TROISIÈME RANGÉE — la MÊME que sur le
          pipeline, avec le même vocabulaire et le même prédicat
          (`qualificationCorrespond`). Les deux vues avaient déjà divergé une
          fois en décidant chacune dans son coin qui était « à contacter » ;
          un seul module partagé rend la divergence impossible.

          À ne pas confondre avec « Fort potentiel » de la première rangée :
          celle-là porte sur un score CALCULÉ, celle-ci sur le jugement POSÉ
          par qui a eu la personne au téléphone. */}
      <div className="crm-rapides" role="group" aria-label="Niveau de qualification">
        {QUALIFICATION_FILTERS.map((q) => {
          /* Le nombre que CETTE qualification ouvrira : croisé avec le signal
             et la tranche courants, mais pas avec la qualification courante —
             sinon toutes les autres afficheraient zéro. */
          const n = rows.filter(
            (r) =>
              porteLeSignal(r, signal) &&
              responsableCorrespond(r, owner) &&
              budgetCorrespond(r, budget) &&
              qualificationCorrespond(r, q.value),
          ).length;
          return (
            <button
              key={q.value}
              type="button"
              className="crm-rapide"
              aria-pressed={qualif === q.value}
              onClick={() => setQualif(q.value)}
            >
              {q.label}
              <span className="crm-rapide__n">{n}</span>
            </button>
          );
        })}
      </div>

      {/* La session d'appels : combien de dossiers attendent, et par où
          commencer. Sans ce point d'entrée, « qui j'appelle maintenant » se
          rejoue à chaque fois dans la tête du commercial. */}
      {file.length > 0 ? (
        <div className="crm-session">
          <p className="crm-session__texte">
            <strong>{file.length}</strong> dossier{file.length > 1 ? "s" : ""} à appeler
            maintenant
            <span className="crm-session__detail">
              {" "}
              · retards et rappels du jour en premier, puis les nouveaux
            </span>
          </p>
          <button type="button" className="crm-btn crm-btn--primaire" onClick={commencerLesAppels}>
            Commencer les appels
          </button>
        </div>
      ) : null}

      {/* CE QUI FILTRE EST NOMME, ET SE RETIRE.
          La ligne ne proposait « Retirer le filtre » que pour le signal : si
          c'etait le budget, l'etape, le responsable ou la recherche qui vidait
          l'ecran, il n'y avait aucune porte de sortie — et rien ne disait
          lequel des cinq etait en cause. Un ecran vide sans raison visible se
          lit comme une panne. */}
      <p className="text-xs text-[var(--crm-text-dim)]" role="status" aria-live="polite">
        {visible.length} dossier{visible.length > 1 ? "s" : ""} affiché
        {visible.length > 1 ? "s" : ""} sur {rows.length}.
        {filtresActifs.length > 0 ? (
          <>
            {" "}
            Filtré par {filtresActifs.map((f) => f.libelle).join(" · ")}.{" "}
            <button
              type="button"
              onClick={toutRetirer}
              className="font-semibold text-[var(--crm-univers)] underline underline-offset-2"
            >
              {filtresActifs.length > 1 ? "Tout retirer" : "Retirer le filtre"}
            </button>
          </>
        ) : null}
      </p>

      {visible.length === 0 ? (
        <EmptyState
          /* Rien du tout n’est different de « vos filtres cachent tout » : le
             premier ne se corrige pas en touchant aux filtres. */
          title={
            rows.length === 0
              ? "Aucun acquéreur pour l’instant."
              : "Aucun dossier acquéreur ne correspond."
          }
          hint={
            rows.length === 0
              ? "Les acquéreurs apparaissent ici dès leur première manifestation d’intérêt sur une page publique."
              : filtresActifs.length > 0
                ? `Filtré par ${filtresActifs.map((f) => f.libelle).join(" · ")}. Retirez le filtre pour revoir les ${rows.length} dossiers.`
                : "Ajustez la recherche ou les filtres."
          }
          icon="◉"
        />
      ) : (
        <>
          {/* Dit une fois ce que chaque colonne contient, plutot que de le
              repeter sur chaque ligne. Masque en pile, ou les en-tetes
              reviennent devant chaque valeur. */}
          <div className="crm-liste__entetes" aria-hidden>
            <span>Acquéreur et bien</span>
            <span>Budget déclaré</span>
            <span>Responsable</span>
            <span>Prochaine action</span>
            <span>Qualification</span>
            <span>Étape</span>
            <span>Contact</span>
          </div>
        <ul className="crm-liste">
          {visible.map((row) => (
            <BuyerRow
              key={row.interestId ?? row.buyerProfileId}
              row={row}
              montrerProjet={montrerProjet}
              onOuvrir={ouvrir}
              actif={ouvert === (row.interestId ?? row.buyerProfileId)}
            />
          ))}
        </ul>
        </>
      )}

      {rowOuverte ? (
        <PanneauTraitement
          resumeDisponible={resumeDisponible}
          /* La CLÉ porte la remise à zéro : changer de dossier remonte le
             panneau, donc aucune saisie du précédent ne peut survivre. */
          key={ouvert}
          row={rowOuverte}
          position={position}
          total={totalFile}
          resteUnSuivant={suivantDansLaFile(ordreFile, ouvert) !== null}
          saleRef={saleRef}
          membres={members}
          moiUserId={moiUserId}
          peutAffecterAutrui={peutAffecterAutrui}
          contexte={contexteVivant}
          onFermer={() => {
            if (peutQuitter()) setOuvert(null);
          }}
          /* `router.refresh()` recharge les DONNÉES de la page sans rien
             démonter : la liste reste à l'écran, les filtres et la position de
             défilement sont conservés. */
          onEnregistre={() => router.refresh()}
          onSuivant={() => setOuvert(suivantDansLaFile(ordreFile, ouvert))}
        />
      ) : null}
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="flex w-full min-w-0 items-center gap-1.5 sm:w-auto">
      <span className="crm-label shrink-0">{label}</span>
      <select
        className="crm-select text-xs"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * `phoneMasked` porte le vrai numero quand le role a le droit de le voir, et
 * « •••• masque » sinon. Les boutons d'appel n'ont donc de sens que sur une
 * valeur reellement lisible.
 */
/** Valeur absente : on le DIT, plutot que de laisser une case vide. */
function Manque({ children }: { children: React.ReactNode }) {
  return <span className="text-[var(--crm-text-faint)]">{children}</span>;
}

/**
 * Une ligne de dossier.
 *
 * C'etait une grande carte empilee : trois dossiers remplissaient l'ecran, et
 * les informations qu'on compare — budget, responsable, prochaine action — se
 * lisaient a des hauteurs differentes d'une carte a l'autre. Ce sont desormais
 * des COLONNES alignees : l'oeil descend une colonne au lieu de fouiller
 * chaque carte.
 *
 * Sous `lg`, la grille se replie en pile : sur telephone, une ligne de tableau
 * ne se lit pas.
 */
function BuyerRow({
  row,
  montrerProjet,
  onOuvrir,
  actif,
}: {
  row: BuyerInboxRow;
  montrerProjet: boolean;
  /** Ouvre le panneau de traitement, SANS quitter la liste. */
  onOuvrir: (row: BuyerInboxRow) => void;
  actif: boolean;
}) {
  const stageV = buyerStageVisual(row.stage);
  const appelable = numeroAppelable(row.phoneMasked);
  // Forme COURTE en liste : le libelle long est la question telle qu'elle a ete
  // posee, il passait sur deux lignes et poussait tout le reste.
  const budget = libelleBudget(row);

  /* La TEINTE de la ligne dit la qualification, et rien d'autre. Elle disait
     auparavant « en retard » : un gros potentiel qui n'avait pas decroche
     virait au rouge, et le commercial rappelait les mauvaises personnes. */
  const teinte = QUALIFICATION_TEINTE[row.qualification];

  return (
    <li
      className={`crm-ligne${teinte ? ` crm-ligne--${teinte}` : ""}${actif ? " crm-ligne--actif" : ""}`}
      onClick={() => onOuvrir(row)}
    >
      {/* Identite, coordonnees et projet. Les coordonnees se lisent ICI :
          avoir a ouvrir une fiche pour retrouver un numero, c'est un clic et
          un retour a chaque appel. */}
      <div className="min-w-0">
        {/* UN GESTE, UNE DESTINATION. Le nom menait a la fiche complete et le
            reste de la ligne au panneau : deux ecrans differents sur la meme
            ligne, et rien pour le dire. On tombait sur l'un ou sur l'autre
            selon le pixel touche — « pas tres fluide de savoir s'il faut aller
            sur la fiche complete ou sur la fiche resumee ».
            Toute la ligne ouvre maintenant le panneau ; la fiche s'atteint
            depuis son bouton « Ouvrir la fiche complete », qui sait en plus
            proteger une saisie en cours. */}
        <span className="crm-wrap text-[15px] font-bold text-[var(--crm-text)]">
          {row.name}
        </span>
        <OrigineDuNumero
          numero={row.phoneMasked}
          pays={row.paysDuNumero}
          valide={row.numeroValide}
        />

        <div className="crm-coord mt-1">
          {row.phoneMasked ? (
            appelable ? (
              <a
                href={`tel:${appelable}`}
                onClick={(e) => e.stopPropagation()}
                className="crm-coord__lien"
                title={`Appeler le ${row.phoneMasked}`}
              >
                {row.phoneMasked}
              </a>
            ) : (
              <span>{row.phoneMasked}</span>
            )
          ) : null}
          {row.emailMasked ? (
            row.emailMasked.includes("@") && !row.emailMasked.includes("•") ? (
              <a
                href={`mailto:${row.emailMasked}`}
                onClick={(e) => e.stopPropagation()}
                className="crm-coord__lien crm-ellipsis"
                title={`Écrire à ${row.emailMasked}`}
              >
                {row.emailMasked}
              </a>
            ) : (
              <span className="crm-ellipsis">{row.emailMasked}</span>
            )
          ) : null}
        </div>

        {/* UN REPÈRE PAR BIEN. La personne n'a plus qu'une carte : c'est elle
            qui doit dire sur quoi. Sans ces badges, Éric ressemblerait à un
            acquéreur de Jean Jaurès alors qu'il regarde aussi Verdun, et on
            l'appellerait avec la moitié du dossier. Le nom est ÉCRIT — la
            couleur ne fait qu'aider. */}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {montrerProjet
            ? (row.properties.length > 0
                ? row.properties
                : row.lastPropertyId && row.lastPropertyLabel
                  ? [{ id: row.lastPropertyId, label: row.lastPropertyLabel }]
                  : []
              ).map((p) => <BadgeProjet key={p.id} propertyId={p.id} label={p.label} />)
            : null}
          {!montrerProjet && row.city ? (
            <span className="text-[12.5px] text-[var(--crm-text-dim)]">{row.city}</span>
          ) : null}
          {!row.lastPropertyLabel ? (
            <span className="text-[12.5px] text-[var(--crm-text-faint)]">
              Aucun projet rattaché
            </span>
          ) : null}
          {row.overdue ? <Chip variant="danger">En retard</Chip> : null}
          {/* QUAND LE LEAD EST ARRIVE. Posee sur la ligne des reperes de
              projet, qui a de la place libre, plutot que dans une huitieme
              colonne : la grille en compte deja sept a partir de 1024 px, et
              « Prochaine action » y affiche « 24 oct. 2026, 10:00 » — la plus
              serree des sept. Ici, aucune colonne ne retrecit, la hauteur de
              ligne ne bouge pas, et la date reste visible en pile sur
              telephone, ou la grille n'existe plus. */}
          <span className="text-[12.5px] text-[var(--crm-text-faint)]">
            Arrivé le {formatJour(row.createdAt)}
          </span>
        </div>
      </div>

      {/* Budget declare */}
      <div className="crm-ligne__col min-w-0">
        <span className="crm-ligne__ent">Budget</span>
        {budget ? (
          <span className="crm-wrap text-[13px] font-semibold text-[var(--crm-text)]">{budget}</span>
        ) : (
          <Manque>Non renseigné</Manque>
        )}
      </div>

      {/* Responsable */}
      <div className="crm-ligne__col min-w-0">
        <span className="crm-ligne__ent">Responsable</span>
        {row.assigneeNames.length > 0 ? (
          <span className="crm-ellipsis text-[13px] text-[var(--crm-text)]">
            {row.assigneeNames.join(", ")}
          </span>
        ) : (
          <Manque>Non affecté</Manque>
        )}
        {/* CONFIÉ À UN PARTENAIRE, et toujours en cours chez lui. Sans cette
            marque, un commercial rappelle quelqu'un que le partenaire vient
            d'avoir au téléphone — c'est exactement ce qu'on cherche à éviter
            en gardant la trace des transmissions. Les ventes, les dossiers
            sans suite et les transmissions annulées ne s'affichent pas : le
            dossier n'est plus chez personne. */}
        {row.transmisA.length > 0 ? (
          <span className="crm-ellipsis text-[11.5px] text-[var(--crm-text-dim)]">
            Confié à {row.transmisA.join(", ")}
          </span>
        ) : null}
      </div>

      {/* Prochaine action */}
      <div className="crm-ligne__col min-w-0">
        <span className="crm-ligne__ent">Prochaine action</span>
        {row.nextActionTitle ? (
          <>
            <span className="crm-ellipsis text-[13px] text-[var(--crm-text)]">
              {row.nextActionTitle}
            </span>
            {row.nextActionAt ? (
              <span
                className={`text-[11.5px] ${
                  row.overdue
                    ? "font-semibold text-[var(--crm-danger)]"
                    : "text-[var(--crm-text-faint)]"
                }`}
              >
                {formatDateTime(row.nextActionAt)}
              </span>
            ) : null}
          </>
        ) : (
          <Manque>À programmer</Manque>
        )}
      </div>

      {/* Qualification : le jugement commercial, toujours ecrit, jamais
          seulement une couleur. */}
      <div className="crm-ligne__col">
        <span className="crm-ligne__ent">Qualification</span>
        <span className={`crm-qualif crm-qualif--${QUALIFICATION_BADGE[row.qualification]} w-fit`}>
          {QUALIFICATION_LABELS[row.qualification]}
        </span>
        {row.callAttempts > 0 ? (
          <span className="text-[11.5px] text-[var(--crm-text-faint)]">
            {row.callAttempts} tentative{row.callAttempts > 1 ? "s" : ""}
          </span>
        ) : null}
      </div>

      {/* Etape */}
      <div className="crm-ligne__col">
        <span className="crm-ligne__ent">Étape</span>
        <span
          className="crm-chip crm-chip--accent w-fit"
          style={{ ["--chip-accent" as keyof CSSProperties]: cssVarRef(stageV.cssVar) } as CSSProperties}
        >
          <span aria-hidden>{stageV.icon}</span>
          {stageV.label}
        </span>
      </div>

      {/* Contact */}
      <div className="crm-ligne__col">
        <span className="crm-ligne__ent">Contact</span>
        {appelable || row.emailMasked ? (
          <ContactRapide
            numero={appelable}
            email={
              row.emailMasked && row.emailMasked.includes("@") && !row.emailMasked.includes("•")
                ? row.emailMasked
                : null
            }
            messageWhatsApp={row.whatsappMessage}
            prenom={row.firstName}
            compact
          />
        ) : (
          <Manque>Aucune coordonnée</Manque>
        )}
      </div>
    </li>
  );
}
