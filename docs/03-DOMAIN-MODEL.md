# 03 — Modèle de domaine (conceptuel)

Modèle **conceptuel**, sans SQL ni choix d'implémentation. Il définit les objets
métier, leurs attributs principaux et leurs relations. Le schéma de base de
données concret et les migrations viendront lors de la phase Fondations.

> **Principe directeur** : la base de données centrale est l'**unique source de
> vérité**. Systeme.io et Google Sheets ne sont pas le CRM.

> **Convention de lecture.** Pour chaque objet, la **décision MVP** fixe la
> cardinalité et les relations retenues maintenant ; les **extensions futures**
> signalent l'évolution prévue. Aucune relation n'est laissée sous forme
> ambiguë (« N-N ou rôle principal », « et/ou »).

---

## Distinctions fondamentales

- **Stade ≠ Segment.** Le **Stade** décrit la **progression commerciale** de
  l'opportunité dans le pipeline (ex. « qualification en cours »). Le **Segment**
  décrit la **catégorie du bien** au regard du modèle Prodigio (ex. « cible
  Prodigio premium »). **Un lead peut changer de stade sans changer de segment**,
  et inversement. Deux dimensions **indépendantes**.
- **Personne / Contact ≠ Opportunité de mandat.** Un contact du monde réel peut
  porter plusieurs opportunités ; l'opportunité est le projet de vente. Une
  opportunité peut réunir **plusieurs contacts**.
- **Opportunité de mandat ≠ Mandat ≠ Résultat commercial.** L'opportunité est le
  *dossier commercial*. Le **Mandat** est la *proposition puis le contrat* de
  mandat (brouillon → proposé → signé…). Le **résultat commercial de
  l'opportunité** (`OpportunityOutcome`) est l'*issue du dossier* (gagné / refusé
  après proposition / perdu ou disqualifié avant signature). Une opportunité
  **perdue avant toute proposition** peut n'avoir **aucun Mandat**. En parcours
  utilisateur, l'expression métier « résultat du mandat » peut rester employée,
  mais le modèle utilise « résultat commercial de l'opportunité ».
- **Contact ≠ Organisation ≠ Utilisateur.** Un **Contact** est une partie
  externe (personne physique ou morale) ; une **Organisation** est une entité
  interne au fonctionnement de Prodigio OS (Prodigio, agence partenaire) ; un
  **Utilisateur** est un compte authentifié opérant le système.
- **Activité métier ≠ AuditEvent.** L'**Activité** trace les interactions
  commerciales (appel, e-mail, rendez-vous…) ; l'**AuditEvent** trace les
  changements techniques sensibles (création, changement de stade, d'affectation,
  de permission…) et n'est **pas** modifiable par les utilisateurs ordinaires.
  L'Activité n'est **pas** l'unique journal d'audit.

---

## Objets

### Organisation
Entité **interne** au fonctionnement de Prodigio OS (Prodigio, agence
partenaire). **Ce n'est pas un contact externe.**
- Nom, type (opérateur Prodigio / agence partenaire), statut.
- **Multi-organisations dès la conception.** Le MVP n'exploite qu'un partenaire,
  mais rien n'est mono-organisation en dur.
- Frontière de cloisonnement des données et des permissions.
- **Décision MVP** : plusieurs organisations existent ; une opportunité peut en
  réunir plusieurs (voir **OpportunityOrganization**).

### Utilisateur
Compte **authentifié** opérant Prodigio OS.
- Identité, e-mail, statut.
- Rattaché à une ou plusieurs organisations via **OrganizationMembership**.
- **≠ Contact** (un utilisateur opère le système ; un contact est une partie
  externe).
- **Décision MVP** : un utilisateur appartient à **au moins une** organisation.
  **Extension future** : appartenance à plusieurs organisations si nécessaire.

### OrganizationMembership
Relation **Utilisateur ↔ Organisation**, porteuse d'un **rôle**.
- Utilisateur, organisation, rôle (voir la matrice dans
  [06-ACCESS-MODEL.md](06-ACCESS-MODEL.md)), statut, dates.
- **Décision MVP** : relation N-N explicite ; en pratique un utilisateur a un
  seul membership actif au lancement, mais le modèle en autorise plusieurs.

### Contact
Partie **externe** au projet de vente : **personne physique ou personne morale**
(ex. SCI, indivision représentée). Objet du monde réel.
- Type (personne physique / personne morale), identité ou raison sociale,
  coordonnées normalisées (téléphone, e-mail), statut.
- **Distinct** d'une **Organisation** interne et d'un **Utilisateur**.
- Relié à ses **PrivacyRecord** (RGPD), **Notes**, **Documents**.
- **Décision MVP** : un même contact peut être relié à **plusieurs
  opportunités** ; une opportunité peut réunir **plusieurs contacts** (via
  **OpportunityContact**).

### OpportunityContact
Relation **N-N Opportunité ↔ Contact**, porteuse d'un **rôle** et d'un marqueur
**contact principal**.
- Opportunité, contact, rôle, indicateur « contact principal », dates.
- **Rôles** (exemples) : `propriétaire`, `copropriétaire`, `conjoint`,
  `représentant`, `intermédiaire`, `décisionnaire`.
- Couvre les cas d'**indivision** et de **détention par une personne morale**.
- **Décision MVP** : **exactement un** contact principal par opportunité ;
  plusieurs contacts secondaires autorisés. Pas de propriétaire unique imposé.

### Opportunité de mandat
Le **projet de vente** d'un bien. Objet central du CRM Mandats.
- Reliée à **un bien candidat** et à **un ou plusieurs contacts** (via
  OpportunityContact).
- Porte un **Stade** (pipeline) et un **Segment** — **séparés**.
- Reliée à ses **organisations participantes** (OpportunityOrganization) et à ses
  **affectations** d'utilisateurs (OpportunityAssignment).
- Reliée à : **FunnelSubmission** d'origine, **Attributions**, **Qualification**,
  **Activités**, **AuditEvents**, **Notes**, **Tâches**, **Rendez-vous**,
  **Documents**, un **OpportunityOutcome** (résultat commercial), et le cas
  échéant un **Mandat**.
- Porte un **résultat commercial** (`OpportunityOutcome`) : `signé/gagné` /
  `refusé après proposition` / `perdu ou disqualifié avant signature`.
- La **raison de perte / disqualification** appartient **principalement à
  l'opportunité** (voir énumérations).
- **Décision MVP** : une opportunité **n'est pas** rattachée à une organisation
  unique exclusive — elle peut être **opérée par Prodigio** tout en ayant son
  **mandat porté par une agence partenaire**.

### OpportunityOrganization
Relation **N-N Opportunité ↔ Organisation**, porteuse d'une **fonction**.
- Opportunité, organisation, fonction, dates.
- **Fonctions** (exemples) : `opérateur Prodigio`, `agence porteuse du mandat`,
  `partenaire commercial`.
- **Décision MVP** : au moins l'organisation **opérateur Prodigio** ; l'agence
  porteuse est ajoutée lorsqu'elle est connue.

### OpportunityAssignment
Relation **N-N Opportunité ↔ Utilisateur**, porteuse d'une **responsabilité**.
- Opportunité, utilisateur, responsabilité, dates.
- **Responsabilités** (exemples) : `setter`, `manager`, `agent immobilier`,
  `responsable marketing`.
- **Décision MVP** : à la capture du lead, l'opportunité est **soit** affectée
  automatiquement à un **setter actif**, **soit** placée dans une **file « non
  affecté »** explicite avec **alerte visible**. **Aucun lead** ne reste sans
  affectation **ni** sans prochaine action de façon silencieuse.

### Bien candidat
Le bien immobilier rattaché à une opportunité, **avant** signature du mandat.
- Localisation, type, caractéristiques principales, estimation indicative.
- Reçoit un **Segment** (via l'opportunité) selon les règles de segmentation.
- **Décision MVP** : **un** bien candidat par opportunité. **Extension future** :
  un bien commercialisé relèvera du moteur Biens & Acquéreurs (hors MVP).

### FunnelSubmission
La **soumission originale** issue du funnel. **Conservée telle quelle** pendant
sa **durée de conservation applicable** ; **jamais** remplacée par la seule
création de contact/opportunité.
- **Identifiant unique** et **clé d'idempotence**.
- Date et heure ; **version du formulaire** ; **landing** et **variante**.
- **Réponses originales** (brutes) et **données normalisées** (e-mail/téléphone).
- **Paramètres UTM** ; **source**, **campagne**, **ad set**, **annonce** si
  disponibles ; **identifiants de clic** (ex. `fbclid`) si disponibles.
- **URL d'origine** et **referrer**.
- **Preuves d'information** et **choix de contact** (portent la **preuve RGPD
  originale**, reliée à un **PrivacyRecord** — voir cet objet).
- **Résultat du traitement** : `nouveau contact` / `contact existant` /
  `nouvelle opportunité` / `doublon`.
- **Décision MVP** (conservation et effacement) :
  - **aucune** soumission n'est supprimée **simplement parce qu'elle est un
    doublon** ;
  - la soumission originale reste **immuable pendant sa durée de conservation
    applicable** ;
  - une **suppression ou anonymisation** peut intervenir conformément aux
    **règles de rétention**, à une **obligation légale** ou à une **demande
    recevable** ;
  - toute **suppression / anonymisation** est **tracée** (via AuditEvent) ;
  - le **journal d'audit ne conserve pas indirectement** les données
    personnelles qui devaient être effacées.
  - le rattachement à un contact existant et la **résolution des doublons**
    restent **retraçables**.

### Source / Attribution
Modèle d'attribution **multi-points de contact** (plus « une source unique »).
- Un ou plusieurs **événements d'attribution** par opportunité : `premier
  contact`, `dernier contact avant conversion`, plus points intermédiaires.
- Chaque événement : canal, **campagne**, **ad set**, **annonce**, **contenu**,
  UTM, identifiants de clic, horodatage.
- **Rattachée à la FunnelSubmission** d'origine.
- **Historique conservé** même si une campagne est renommée (les valeurs
  capturées ne sont pas réécrites).
- **Décision MVP** : capter et conserver les données nécessaires à l'attribution
  (premier/dernier contact au minimum). **Extension future** : modèles
  d'attribution avancés (hors MVP). La **lecture des dépenses** publicitaires
  entre dans le périmètre avec le pilotage pub (décision du 12/11/2026, étape 2 —
  voir [33-PILOTAGE-PUB.md](33-PILOTAGE-PUB.md)).

### Qualification
Informations recueillies pour évaluer le bien et le projet.
- Informations bien / projet / motivation / calendrier / estimation indicative.
- **Distincte du pipeline** (décrit *ce que l'on sait*, pas *où en est* le
  dossier) et **distincte du segment**.
- **Décision MVP** : **un** enregistrement de qualification **évolutif** par
  opportunité (mis à jour dans le temps) ; les modifications sensibles génèrent
  des **AuditEvents**. (Choix explicite : pas de multiplicité d'enregistrements
  au MVP.)

### Activité (métier)
Interaction commerciale **horodatée**.
- **Types** : `appel`, `tentative d'appel`, `e-mail`, `SMS/WhatsApp`,
  `rendez-vous`, `commentaire d'interaction`, `résultat d'interaction`.
- Auteur (utilisateur), horodatage, détails, résultat éventuel.
- **Décision MVP** : rattachée à l'**opportunité** (le contact concerné est
  précisé en attribut). Le **nombre de tentatives** est **calculé** à partir des
  activités, ce n'est pas un stade.
- **N'est pas** le journal d'audit.

### AuditEvent
Événement technique **non modifiable** par les utilisateurs ordinaires.
- **Types** : `création`, `modification d'un champ sensible`, `changement de
  stade`, `changement de segment`, `changement d'affectation`, `changement de
  permission`, `résolution de doublon`.
- Auteur, date, **ancienne / nouvelle valeur** lorsque pertinent, objet visé.
- **Décision MVP** : rattaché à l'objet concerné (opportunité, contact, mandat,
  membership…) ; constitue le **journal d'audit** retraçable.

### Note
Commentaire libre rédigé par un utilisateur.
- Auteur, horodatage, contenu.
- **Décision MVP** : rattachée soit à un **Contact**, soit à une **Opportunité**
  (cible unique explicite, jamais « et/ou »).

### Tâche
Action à réaliser (prochaine action du setting).
- Intitulé, échéance, statut, responsable (utilisateur).
- **Décision MVP** : rattachée à une **Opportunité** ; sert la vue « à rappeler »
  et l'alerte des tâches **en retard**.

### Rendez-vous
Événement planifié avec le(s) contact(s).
- Date/heure, lieu ou modalité (physique/visio), participants, statut
  (`planifié` / `réalisé` / `annulé`) et **résultat de rendez-vous**.
- **Décision MVP** : rattaché à une **Opportunité** ; les participants contacts
  sont référencés en attributs.

### OpportunityOutcome (résultat commercial de l'opportunité)
L'**issue** du dossier commercial. **Distinct du Mandat.**
- **Valeur** : `signé/gagné` / `refusé après proposition` / `perdu ou disqualifié
  avant signature`.
- **Raison** de perte / disqualification (appartient **principalement à
  l'opportunité**), auteur, date.
- **Décision MVP** : un **OpportunityOutcome** par opportunité (l'issue courante) ;
  une opportunité perdue **avant proposition** a un résultat sans Mandat associé.

### Mandat
La **proposition puis le contrat** de mandat résultant d'une opportunité.
**Distinct de l'opportunité** et **distinct du résultat commercial**
(`OpportunityOutcome`). Une opportunité **perdue avant toute proposition** peut
n'avoir **aucun Mandat**.
- **Statut** : `brouillon` / `proposé` / `en attente de signature` / `signé` /
  `refusé` / `expiré ou annulé`.
- **Organisation porteuse** du mandat (référence à une Organisation).
- **Type de mandat** et **exclusivité**.
- **Document signé** et **date de signature** : **obligatoires uniquement** pour
  un Mandat **signé** (le document est une référence à un Document).
- **Snapshot des conditions économiques** (référence à une version de
  **EconomicRuleSet**) : **obligatoire à partir du statut `proposé`**, afin de
  conserver les conditions **réellement proposées**.
- La **raison de perte / refus** appartient **principalement à l'opportunité**
  (via `OpportunityOutcome`) ; le Mandat peut porter un motif propre de refus/
  d'annulation contractuelle.
- **Décision MVP** : saisie **manuelle** du statut et des attributs ci-dessus ;
  **pas** d'intégration de signature électronique (hors MVP).
- **Relations** : Opportunité 1 → **0..1** Mandat ; Mandat → **0..1** document
  signé ; Mandat → **snapshot économique obligatoire dès le statut `proposé`**.

### EconomicRuleSet (règles économiques versionnées)
Paramètres économiques **versionnés**, jamais de simples valeurs globales
réécrites.
- **Par organisation partenaire** et **par segment**.
- Seuil de valeur, base du seuil (à confirmer), partages, base HT/TTC des
  honoraires (à confirmer) — **toutes configurables**.
- **Date d'entrée en vigueur** ; **historique des versions**.
- **Décision MVP** : stockage et **versionnage** des règles + **snapshot** dans
  le Mandat **dès sa formalisation (statut `proposé`)**, pour figer les
  conditions réellement proposées ; **pas** de calcul financier automatique des
  partages d'un mandat. Modifier une règle **ne réinterprète pas** les anciens
  dossiers. Le calcul des commissions du **pilotage pub** s'appuie sur des
  **conditions de commercialisation par bien**, objet distinct (voir l'extension
  ci-dessous) : il ne modifie ni une règle, ni un mandat.

### Décision de segment
Segmentation **traçable**, pas seulement dérivée de la valeur.
- **Segment recommandé** par les règles ; **segment validé** par un humain.
- **Raison de décision**, **auteur**, **date**.
- **Dérogation manuelle** possible et **tracée** (AuditEvent).
- **Décision MVP** : au minimum critère de **valeur estimée** vs seuil
  configurable + validation humaine. **Extension future** : localisation, type/
  qualité, motivation, délai, commercialisabilité, conditions du mandat.
- ⚠️ La **base du seuil de valeur du bien** et la **base HT/TTC des honoraires**
  sont **deux choses distinctes** : ne jamais associer HT/TTC à la valeur
  immobilière du bien.
- **Préqualification (scoring) — recommandation, pas décision.** À la capture, le
  système calcule **deux scores indépendants et versionnés** (`score_version`) :
  la **compatibilité** de la propriété avec le Système Prodigio et la **maturité**
  du projet de vente. Ils **ne sont jamais fusionnés** en un score unique. En
  découlent une **priorité opérationnelle** interne (rappel prioritaire /
  nurturing / circuit partenaire / suivi long terme) et une **appréciation
  publique** qualitative montrée au propriétaire (**jamais** « non éligible » :
  la décision reste humaine). Ces éléments alimentent le **segment recommandé**
  ci-dessus ; le **segment validé** demeure une décision humaine tracée. Le
  scoring est **calculé côté serveur** (non falsifiable depuis le navigateur) et
  ses paramètres restent **configurables et versionnés** (seuils, pondérations),
  jamais codés en dur dans l'UI. Voir
  [07-SUPABASE-SETUP.md](07-SUPABASE-SETUP.md) §7.

### PrivacyRecord / ConsentRecord
Traçabilité **RGPD** — **ne présume pas** qu'un traitement équivaut à un
consentement explicite.
- **Finalité** ; **base légale retenue** ; **version de la notice d'information**.
- **Responsable(s) de traitement** ; **destinataires / partenaires** annoncés.
- **Canal autorisé** : `téléphone` / `e-mail` / `SMS` / `WhatsApp`.
- **Choix** : `accordé` / `refusé` / `retiré` ; date, heure, **source**.
- **Preuve** de l'action de l'utilisateur.
- Préférence **« ne plus contacter »** par canal.
- **Décision MVP** (rattachement) : le PrivacyRecord est relié **directement à la
  FunnelSubmission** qui porte la **preuve originale**, **puis au Contact** une
  fois celui-ci résolu ou créé. Une soumission **invalide, en attente de
  résolution ou considérée comme doublon** conserve sa **preuve sans dépendre
  immédiatement d'un Contact**. Conserver la preuve nécessaire **n'affirme pas**
  la conformité (voir [05-OPEN-QUESTIONS.md](05-OPEN-QUESTIONS.md)).

### Document
Fichier rattaché au dossier.
- Type, nom, référence de stockage, auteur, horodatage.
- **Décision MVP** : rattaché à **un** objet parmi Contact, Opportunité, Bien
  candidat ou Mandat (cible unique explicite ; le document de mandat signé est
  rattaché au **Mandat**).

---

## Deux portes d'entrée pour un bien

Un bien entre dans la Fabrique par **l'une ou l'autre** de ces portes, jamais les
deux. La colonne `properties.commercialization_origin` le dit explicitement, et
une contrainte garantit la cohérence.

| | `mandat_prodigio` | `partenaire_commercialisation` |
|---|---|---|
| Origine | Un **mandat signé** confié à Prodigio | Un **partenaire propriétaire** de son bien |
| `opportunity_id` | renseigné | **nul** |
| `mandate_id` | renseigné | **nul** |
| Créé par | `crm_handoff_create_property(mandate_id)` | `crm_property_create_partner(org, nom)` |
| Organisation porteuse | facultative | **obligatoire** |
| Garde | premium validé + mandat signé + porteuse + document signé | décisionnaire (`crm_can_decide`) |

**L'invariant est porté par la base, pas par l'application.** Une contrainte
`CHECK` interdit tout état intermédiaire, et la clé étrangère de l'organisation
porteuse est en `ON DELETE RESTRICT` : une organisation qui porte encore des
biens ne se supprime pas. Aucun bien ne peut donc exister sans mandat **ni**
organisation porteuse.

**Pourquoi la seconde porte existe.** Un **marchand de biens lui-même agent
immobilier** vend ses propres biens : il n'a personne à qui confier un mandat.
Prodigio l'assiste en commercialisation — création, landings, campagnes — et lui
transmet les acquéreurs générés, qu'il traite dans le CRM.

> ⚠️ Cette porte ne **contourne** pas le mandat : elle reconnaît qu'il n'y en a
> pas. On ne fabrique jamais un mandat de complaisance ni une opportunité fictive
> pour satisfaire une contrainte technique — ce serait inventer un fait
> contractuel, ce que la constitution du projet interdit.

**Accès.** `crm_property_access` couvre les deux cas : l'opérateur Prodigio voit
tout ; l'agent immobilier voit les biens du dossier auquel il est affecté **ou**
les biens de l'**organisation porteuse** dont il est membre. C'est cette seconde
branche qui donne au partenaire l'accès à ses propres biens.

L'accès aux **dossiers acquéreurs** est indépendant : il passe par
`buyer_assignments` (affectation explicite) ou par le bien. Un partenaire peut
donc traiter ses acquéreurs sans qu'aucune opportunité n'existe.

## Relations principales (cardinalités décidées pour le MVP)

- **Organisation** 1 — N **OrganizationMembership** N — 1 **Utilisateur**
  (relation N-N Utilisateur↔Organisation via membership, avec rôle).
- **Opportunité** 1 — N **OpportunityContact** N — 1 **Contact**
  (N-N, avec rôle ; **un** contact principal par opportunité).
- **Opportunité** 1 — N **OpportunityOrganization** N — 1 **Organisation**
  (N-N, avec fonction).
- **Opportunité** 1 — N **OpportunityAssignment** N — 1 **Utilisateur**
  (N-N, avec responsabilité).
- **Opportunité** 1 — 1 **Bien candidat** *(uniquement pour les biens entrés par la porte `mandat_prodigio` ; un bien partenaire n'a pas d'opportunité)*.
- **Opportunité** 1 — 1 **Stade** courant ; 1 — 1 **Segment** courant
  (**dimensions séparées**) ; segmentation via **Décision de segment**.
- **FunnelSubmission** 1 — 0..1 **Opportunité** et 0..1 **Contact** (résultat de
  traitement ; une soumission peut aussi être un doublon rattaché à un contact
  existant sans nouvelle opportunité).
- **FunnelSubmission** 1 — N **PrivacyRecord** (la soumission porte la preuve
  originale) ; **PrivacyRecord** N — 0..1 **Contact** (rattaché une fois le
  contact résolu/créé ; une preuve peut exister **sans** Contact).
- **Opportunité** 1 — N **Attribution** (événements ; premier/dernier contact),
  chacune reliée à la **FunnelSubmission**.
- **Opportunité** 1 — 1 **Qualification** (enregistrement évolutif).
- **Opportunité** 1 — 1 **OpportunityOutcome** (résultat commercial courant).
- **Opportunité** 1 — N **Activités**, **AuditEvents**, **Notes**, **Tâches**,
  **Rendez-vous**, **Documents**.
- **Opportunité** 1 — **0..1 Mandat** ; **Mandat** 1 — 1 **Organisation
  porteuse** ; **Mandat** 1 — **0..1 Document** signé (obligatoire si `signé`) ;
  **Mandat** 1 — 1 **snapshot EconomicRuleSet** (**obligatoire dès le statut
  `proposé`**).
- **Contact** 1 — N **PrivacyRecord**, **Notes**, **Documents** (le PrivacyRecord
  est d'abord porté par la FunnelSubmission, puis relié au Contact).
- **EconomicRuleSet** : N versions **par organisation partenaire × segment**,
  avec date d'entrée en vigueur.

---

## Énumérations métier (valeurs configurables, historique préservé)

> Les libellés peuvent rester **configurables**, mais un changement de
> configuration **ne doit pas casser l'historique** (les valeurs passées restent
> lisibles).

### Stades du pipeline mandat (proposition cohérente)
`nouveau` · `prise de contact en cours` · `contact établi` ·
`qualification en cours` · `rendez-vous planifié` · `rendez-vous réalisé` ·
`estimation / étude du dossier` · `proposition de mandat` ·
`en attente de signature` · `mandat signé` · `perdu`.

> La **tentative de contact** n'est **pas** un stade : c'est une **activité
> répétable**, le nombre de tentatives est **calculé** depuis les activités. Le
> **nurturing** est un **état secondaire / file dédiée** (voir
> [02-MVP-SCOPE.md](02-MVP-SCOPE.md)), pas un stade linéaire.

### Segments (séparés des stades)
`non déterminé` · `cible Prodigio premium` · `agence partenaire classique` ·
`hors périmètre` · `à réévaluer`.

### Résultats et raisons (attributs, non stades)
- **Résultat de rendez-vous** : ex. `réalisé favorable`, `réalisé défavorable`,
  `reporté`, `absent`.
- **Raisons de perte** : ex. `sans réponse`, `vendu ailleurs`, `projet
  abandonné`, `honoraires refusés`, `hors périmètre`.
- **Raisons de disqualification** : ex. `bien hors zone`, `non vendeur`,
  `coordonnées invalides`, `doublon`.
- **Résultat commercial de l'opportunité** (`OpportunityOutcome`) :
  `signé/gagné` / `refusé après proposition` / `perdu ou disqualifié avant
  signature`.
- **Statut de Mandat** : `brouillon` / `proposé` / `en attente de signature` /
  `signé` / `refusé` / `expiré ou annulé`.

> Le rattachement d'un segment premium dépend d'un **seuil configurable**
> (hypothèse 800 000 €) dont la **base** (estimation / prix de mandat / prix de
> vente, et distinctement HT / TTC pour les honoraires) est **à confirmer** — voir
> [05-OPEN-QUESTIONS.md](05-OPEN-QUESTIONS.md). Modèle d'accès et frontières
> organisationnelles : [06-ACCESS-MODEL.md](06-ACCESS-MODEL.md).

---

## Implémentation — CRM Mandats V1 (mise en correspondance)

La tranche **CRM interne V1** matérialise une partie de ce modèle en tables
PostgreSQL (migration `supabase/migrations/20260730120000_crm_internal_v1.sql`),
**sans dupliquer** les objets déjà créés par la capture (`contacts`,
`opportunities`, `funnel_submissions`, `opportunity_contacts`, `privacy_records`) :

| Objet du modèle | Table |
|---|---|
| Organisation | `organizations` |
| OrganizationMembership | `organization_memberships` |
| OpportunityOrganization | `opportunity_organizations` |
| OpportunityAssignment | `opportunity_assignments` |
| Activité (métier) | `activities` |
| Tâche | `tasks` |
| AuditEvent | `audit_events` |
| OpportunityOutcome | colonnes `outcome*` sur `opportunities` |
| Décision de segment | colonnes `segment_decided_*` / `segment_is_derogation` |

- La **Note** est représentée en V1 comme une **activité de type `note`** (timeline
  unifiée) ; l'objet Note distinct pourra être introduit si un rattachement
  Contact seul devient nécessaire.
- Le **Mandat**, l'**EconomicRuleSet**, le **Rendez-vous** en tant qu'objet dédié
  et le **Document** ne sont **pas** matérialisés en V1 (hors périmètre de la
  tranche) — l'architecture reste prête à les accueillir.
- Distinctions préservées en base : **Stade ≠ Segment**, **Activité ≠ AuditEvent**,
  recommandation du scoring ≠ **décision de segment humaine** (tracée).

---

## Extension — CRM Acquéreurs V1 (objets du domaine acquéreur)

La tranche **CRM Acquéreurs V1** (migration
`supabase/migrations/20260803120000_buyers_crm_v1.sql`) étend le modèle au
**parcours acquéreur**, en **réutilisant** les objets existants plutôt qu'en les
dupliquant. Détail complet : [20-CRM-ACQUEREURS.md](20-CRM-ACQUEREURS.md).

### Nouveaux objets

| Objet du modèle | Définition | Table |
|---|---|---|
| **Profil acquéreur** | Dossier acquéreur **global** d'une personne. **1-1 avec le Contact** : une personne = un dossier, quel que soit le nombre d'intérêts. Distinct du Contact, de l'Intérêt et du résultat commercial. | `buyer_profiles` |
| **Critères de recherche** | Ce que l'acquéreur recherche (types, localisations, fourchette de budget, horizon, financement). Amorcés depuis le funnel, puis **verrouillés dès qu'un humain les affine**. | `buyer_search_criteria` |
| **Ce qui bloque** | Le frein principal d'un dossier, **un mot parmi dix** (`crm_freins()`), porté par la fiche de recherche et non par la qualification : un frein n'attend pas qu'on écarte le dossier. Il ne remplace pas le motif en texte libre ni la note d'appel — il les double d'une valeur qui s'additionne, pour que « sur ce bien, combien bloquent sur le prix ? » ait une réponse. | `buyer_search_criteria.frein` |
| **BuyerAssignment** | Relation N-N Profil acquéreur ↔ Utilisateur, avec responsabilité. Miroir d'`OpportunityAssignment`. | `buyer_assignments` |
| **Intérêt acquéreur** | Manifestation d'intérêt **ponctuelle**, rattachée à **un bien**. Soumission d'origine conservée telle quelle. | `buyer_interests` (existante, rattachée) |
| **Transmission partenaire** | Un dossier acquéreur **confié à une agence partenaire**, avec son motif, la date de relance attendue et le stade le plus avancé atteint (`transmis` → `rappele` → `rdv` → `visite` → `vente`, ou `sans_suite`). La ligne n'est **jamais supprimée** : une transmission posée par erreur est marquée annulée, motif à l'appui. | `buyer_transmissions` |

### Distinctions fondamentales ajoutées

- **Contact ≠ Profil acquéreur.** Le contact est la personne (potentiellement
  aussi vendeuse) ; le profil est son dossier acquéreur. Réutiliser un contact
  ne modifie **jamais** ses données issues du parcours vendeur.
- **Intérêt ponctuel ≠ dossier acquéreur global.** Un acquéreur peut porter
  plusieurs intérêts sur plusieurs biens ; le dossier reste unique.
- **Score automatique ≠ recommandation opérationnelle ≠ qualification humaine
  ≠ étape du pipeline.** Quatre notions, quatre colonnes, quatre cycles de vie
  (voir [20-CRM-ACQUEREURS.md](20-CRM-ACQUEREURS.md) §2).
- **Scoring du funnel ≠ matching biens ↔ acquéreurs.** Le scoring qualifie la
  *demande* ; le matching (`buyer-matching-v1`) compare des *critères explicites*
  à des *biens réels*. Il reste une **recommandation**, jamais une décision.
- **Pipeline Mandats ≠ pipeline Acquéreurs.** Deux cycles distincts, deux jeux
  d'étapes, deux Kanban.
- **Affectation ≠ transmission.** Affecter confie le dossier à un **Utilisateur**
  de la maison (`buyer_assignments`) ; transmettre le confie à une **Organisation
  partenaire** (`buyer_transmissions`). Les deux répondent à « qui s'en
  occupe », mais pas de la même personne ni avec les mêmes droits : un
  partenaire n'a **aucun accès** au CRM (voir
  [06-ACCESS-MODEL.md](06-ACCESS-MODEL.md) §6).
- **Étape du pipeline ≠ stade de transmission.** L'étape dit où en est le
  traitement **chez nous** ; le stade dit où en est le dossier **chez le
  partenaire**. Deux échelles, deux colonnes, et aucune ne déplace l'autre.
- **Un partenaire est une Organisation**, pas un objet de plus. Il n'existe
  aucune table « partenaires » : ce serait un deuxième objet pour la même chose.
  Un partenaire se retire en passant l'organisation à `suspendu`
  (`crm_partenaire_statut`), jamais en la supprimant — les transmissions posées
  pointent dessus.

### Objets réutilisés (aucune table en double)

- **Activité (métier)** et **Tâche** : tables `activities` / `tasks`
  **élargies** — `opportunity_id` devient nullable, `buyer_profile_id` est
  ajouté, et une contrainte impose **exactement un** rattachement. Aucune ligne
  existante n'est invalidée.
- **Note** : toujours représentée comme une **activité de type `note`**.
- **AuditEvent** : même journal immuable, entité `buyer_profile` et événements
  `acquereur_*` ajoutés de manière additive.
- **Contact**, **Organisation**, **Utilisateur**, **OrganizationMembership**,
  **Bien** (`properties`) : inchangés.

### Résultat commercial du dossier acquéreur

`buyer_profiles.outcome` (`gagne` / `perdu`) est **distinct de l'étape du
pipeline** et de l'`OpportunityOutcome` du parcours mandat. Le **motif de perte
est obligatoire**, l'enregistrement est réservé aux rôles décisionnaires et
tracé dans le journal d'audit. La réouverture d'un dossier clos est également
une décision motivée et tracée.

### Transmission à une agence partenaire

Migrations `20261216155213` à `20261216155409` et `20261216161155`.

Les partenaires qui font les visites ne rendaient **aucun compte** de leur
traitement, et l'un d'eux sort les leads vers son propre CRM : on confiait des
gens sans savoir ce qu'ils devenaient, donc sans rien à opposer le jour où il
faut décider quel partenaire garder.

- **Le motif est obligatoire** : « pourquoi celui-là chez celui-ci » est
  exactement ce qu'on ne retrouve plus six mois après.
- **Le stade est le plus avancé ATTEINT**, et non le dernier événement en date.
  Les compteurs par partenaire se lisent donc **cumulativement** : une personne
  arrivée en visite compte aussi dans « rappelés » et dans « rendez-vous ».
  Compter le dernier événement la ferait disparaître des étapes qu'elle a
  pourtant franchies, et l'entonnoir présenté au partenaire serait faux —
  toujours à son désavantage. On ne **recule** jamais un stade ; un stade moins
  avancé n'écrit rien (`{ ok, inchange: true }`).
- **`sans_suite` n'est pas un progrès, c'est une sortie** : rang −1, compté à
  part, jamais dans l'entonnoir de travail.
- **Le consentement est tracé, pas exigé** : chaque transmission écrit un
  `PrivacyRecord` de finalité `transmission_partenaire`, dont le choix vaut
  `non_demande` tant que les formulaires ne posent pas la question. Décision du
  16/12/2026, voir [05-OPEN-QUESTIONS.md](05-OPEN-QUESTIONS.md) n° 53.

Sur les neuf étapes du pipeline (décision de Victor du 23/11/2026, migration
`20261123200000_formulaires_acquereur_neuf_etapes`) : une **offre** place le
dossier en « Offre en cours » ; **perdu** le range dans « Pas intéressé » ;
**gagné** laisse l'étape inchangée (le résultat est noté sur la fiche) ; la
**réouverture** efface le résultat et le ramène dans « À rappeler ».

### La fiche de recherche, et l'horizon qui réveille le vivier

Migrations `20261216193220` à `20261216194138`.

Un formulaire de critères existait depuis le début **monté sur aucun écran** :
personne ne pouvait renseigner une zone, un budget ou une échéance. La base en
portait la trace le 16/12/2026 — **1 budget chiffré sur 1 715 fiches**, 2
horizons, 0 note. Et les 1 715 « zones recherchées » n'étaient pas des zones :
c'était le bien cliqué (811 fois Font-Romeu, 458 fois Cassis).

- **Une valeur sans provenance n'est pas une information.** Chaque groupe de
  champs (`buyer_criteria_sources`, douze groupes) porte d'où il vient —
  `bien_clique`, `formulaire`, `appel`, `appel_assiste`, `ia` — avec sa date et
  son auteur. « Déduit du bien cliqué » n'est pas « dit au téléphone » : l'écran
  le dit à l'endroit où la valeur est lue, et la liste « À réveiller » n'affiche
  une zone que si quelqu'un l'a dite. La liste des origines vit dans
  `crm_criteres_origines()`, que la contrainte **lit** au lieu d'en garder une
  copie.
- **« Dit au téléphone, saisi avec l'aide de l'IA » est une origine à part.**
  `appel_assiste` (étape 4) désigne une valeur que le modèle a proposée en
  relisant la note d'appel et qu'un humain a cochée. Elle vient de la bouche de
  l'acquéreur, pas du modèle : elle compte donc comme `appel` pour la fiabilité,
  tout en restant distincte dans la provenance, pour qu'on puisse un jour
  mesurer ce que cette lecture vaut.
- **Une valeur proposée par l'IA n'est vraie qu'une fois validée.** Ce n'est pas
  une règle de fonction mais une **contrainte** :
  `buyer_criteria_sources_deduit_non_valide` interdit à une origine `ia` ou
  `bien_clique` de porter une validation. Elle appelle
  `crm_origine_se_valide(origine)` : la règle est écrite à un seul endroit.
- **L'horizon se date** (`horizon_pose_le`). Sans la date de pose, « 6 à 12
  mois » dit il y a un an se relit comme dit aujourd'hui, et le vivier ne
  remonte jamais.
- **On rappelle à l'OUVERTURE de la fenêtre, pas à sa fermeture.** « 6 à 12
  mois » noté en décembre remonte en juin (`crm_reveil_echeance`). Avec une date
  cible, on remonte trois mois avant, jamais dans le passé. Les trois mois sont
  le seul nombre arbitraire : il est nommé des deux côtés
  (`ANTICIPATION_DATE_CIBLE_MOIS`, `interval '3 months'`) et un test vérifie que
  les deux disent la même chose.
- **Les critères sont une liste commune aux acquéreurs et aux biens**
  (`search_tags`, 27 critères à l'amorce), vérifiée par déclencheur : sans elle,
  « vue mer », « vue-mer » et « Vue Mer » ne croiseraient jamais un bien. Elle
  s'enrichit depuis l'interface (`crm_tag_recherche_ajouter`), qui dérive le
  slug et rend le critère existant plutôt que d'en créer un jumeau. Un critère
  ne peut pas être à la fois indispensable et éliminatoire.
- **Les minimums sont des nombres, pas des étiquettes** : surface, terrain,
  chambres, stationnements. « 200 m² minimum » ne se compare pas avec un tag.
- **L'écriture se fait par patch** (`crm_buyer_criteres_enregistrer`) : une clé
  absente n'est pas touchée, un `null` explicite efface. Deux commerciaux
  travaillent le même vivier — celui qui note le budget ne doit pas effacer la
  zone que l'autre vient d'ajouter. L'ancienne `crm_buyer_upsert_criteria`, qui
  réécrit la fiche entière, reste en place : on ne supprime rien.
- **La relance est une tâche ordinaire** (`kind = 'rappel'`), reconnue à son
  titre figé, donc idempotente : deux clics ne font pas deux tâches. Aucun
  ordonnanceur n'a été ajouté — la mécanique de retard des tâches existe déjà.

**Usage ≠ colonne de plus** : « résidence principale, secondaire,
investissement, location saisonnière » étend le vocabulaire de
`project_nature` au lieu d'ouvrir un champ parallèle qui aurait divergé au
premier appel.

**Reprise du 16/12/2026** (`crm_reprise_fiche_de_recherche`, essai à blanc par
défaut, rejouable) : 3 011 provenances `bien_clique` **non validées** écrites
sur les zones et les types venus du funnel, et 2 horizons déclarés datés depuis
leur date de création. Aucune valeur existante n'a été modifiée.

---

## Extension — Communications V1 (objets du domaine communication)

La tranche **Communications V1** (migration
`supabase/migrations/20260818120000_communications_v1.sql`) ajoute la couche
d'**envoi aux contacts**, indépendante de tout fournisseur. Détail complet :
[21-COMMUNICATIONS.md](21-COMMUNICATIONS.md) et
[adr/002-COMMUNICATIONS-LAYER.md](adr/002-COMMUNICATIONS-LAYER.md).

### Nouveaux objets

| Objet du modèle | Définition | Table |
|---|---|---|
| **Modèle de message** | Contenu **versionné** (clé stable + version), avec ses **variables déclarées**, son canal, sa catégorie et son statut. Un modèle non actif ne peut jamais être envoyé. | `communication_templates` |
| **Communication** | **Historique** d'un message adressé à un Contact : pourquoi, quand, par quel canal, livré, échoué ou bloqué. | `communication_messages` |
| **Événement de communication** | Événement métier en attente de traitement, écrit dans la **même transaction** que l'événement d'origine. Charge utile **sans donnée personnelle**. | `communication_outbox` |
| **Opposition** | **Fait** bloquant (rebond définitif, plainte, désinscription, demande). Complète le PrivacyRecord sans le remplacer. | `communication_suppressions` |
| **Automatisation** | Définition **versionnée** : déclencheur métier, conditions, délai, action, règles de sortie. | `communication_automations` |
| **Exécution d'automatisation** | Exécution pour une entité donnée, conservant la **version exécutée**. Idempotente. | `communication_automation_runs` |

### Distinctions fondamentales ajoutées

- **Communication ≠ Activité métier.** Une activité est une interaction
  commerciale **saisie par un humain** ; une communication est un message **du
  système** au contact. Deux objets, deux cycles de vie.
- **Communication ≠ AuditEvent.** L'audit trace le changement technique ; il ne
  contient **jamais** le contenu du message ni une coordonnée.
- **PrivacyRecord ≠ Opposition.** Le PrivacyRecord porte le **choix** de la
  personne et la **base légale** ; l'opposition porte un **fait** bloquant.
  Ni l'un ni l'autre ne peut **autoriser** un envoi : les deux ne font que
  restreindre.
- **Catégorie transactionnelle ≠ marketing.** Le transactionnel répond à une
  demande de la personne ou exécute le service ; le marketing relève d'une
  finalité **distincte**, exigeant une base légale établie.
- **Modèle ≠ version de modèle.** La clé est stable, la version évolue ; la
  communication conserve une **photographie** (clé + version) de ce qui a servi.
- **Fournisseur ≠ modèle métier.** `provider` et `provider_message_id` sont des
  **traces**, jamais des clés. Changer de fournisseur n'invalide aucun dossier,
  aucun consentement, aucun modèle.

### Objets réutilisés (aucune table en double)

- **Contact** : reste l'**unique** porteur des coordonnées. Aucune adresse
  n'est dupliquée dans une communication : le destinataire est le contact.
- **PrivacyRecord** : **étendu** de deux colonnes de rattachement facultatives
  (`opportunity_id`, `buyer_profile_id`). Reste la **source de vérité** du
  consentement, de la base légale et des canaux autorisés.
- **AuditEvent** : même journal immuable ; entités `communication_*` et
  événements `communication_*` / `modele_*` / `automatisation_*` /
  `opposition_*` ajoutés de manière additive.
- **Opportunité**, **Profil acquéreur**, **Bien**, **Rendez-vous d'estimation** :
  inchangés — simplement rattachables à une communication.

---

## Extension — Pilotage pub, étape 1 : les données

Décision de Victor du 12/11/2026 (extension du périmètre du MVP, voir
[02-MVP-SCOPE.md](02-MVP-SCOPE.md)). Migration
`supabase/migrations/20261112150000_pilotage_conditions_lots_et_couts_fixes.sql`,
**strictement additive**. Détail : [33-PILOTAGE-PUB.md](33-PILOTAGE-PUB.md).
Tout est **réservé aux administrateurs**, en lecture comme en écriture.

### Nouveaux objets

| Objet du modèle | Définition | Table |
|---|---|---|
| **Conditions de commercialisation** | Ce qui détermine la commission d'**un bien** : vente en un bloc ou par lots, nature du prix, prix affiché, taux de commission, base HT/TTC des honoraires, part de Prodigio, TVA des honoraires, statut commercial et vente. **Versionnées** : chaque changement est une nouvelle ligne (date d'effet, auteur, motif) ; la version **en vigueur** à une date est la plus récente par date d'effet sans la dépasser. | `pilotage_conditions` |
| **Lot de programme** | Unité vendue d'un programme (Les Airelles). Identité immuable : bien + **numéro**. | `pilotage_lots` |
| **État d'un lot** | Description, prix, statut, prix de vente final, date de vente, retrait. États successifs ; le **dernier** fait foi. | `pilotage_lot_versions` |
| **Coût fixe** | Dépense HT d'un bien (production/tournage, montage, photos, autre), avec note. Date et auteur de saisie notés d'office. **S'annule, ne s'efface pas** : l'annulation est datée et la ligne sort des calculs. | `pilotage_couts_fixes` |
| **Budget du formulaire** (28/11/2026) | Pour **un bien** : les **tranches** de budget que son formulaire acquéreur propose (prises dans l'échelle commune ; « pas de projet » toujours en plus) et la **cible** (budget minimum d'une demande qui vaut la peine, au bas d'une tranche proposée). **Versionné** comme les conditions (date d'effet, auteur, motif ; rien ne se réécrit). Le formulaire public n'en lit que les tranches en vigueur ; la cible sert à Pilotage pub. **Distinct** du segment du bien et de la qualification de la personne ; rien n'en part chez Meta. | `pilotage_budget_formulaire` |

### Énumérations

- **Statut commercial** (bien vendu en un bloc, ou lot) : `a_vendre` →
  `sous_offre` → `compromis_signe` → `vendu`.
- **Nature du prix** : `fai` (prix affiché frais d'agence inclus) ·
  `ht_grille_promoteur` (prix HT de la grille d'un promoteur, pris comme prix
  affiché — question ouverte, [05](05-OPEN-QUESTIONS.md) E).
- **Base des honoraires** : `TTC` · `HT` · `a_confirmer`. La règle de calcul
  validée suppose `TTC` ; sinon, aucun calcul.
- **Type de coût fixe** : `production` · `montage` · `photos` · `autre`.

### Distinctions fondamentales ajoutées

- **Conditions de commercialisation ≠ EconomicRuleSet ≠ photographie du
  mandat.** La règle économique (par partenaire × segment) sert à proposer un
  mandat ; la photographie fige ce qui a été proposé ; les conditions décrivent
  la commercialisation d'un bien, y compris d'un bien partenaire sans mandat.
  Pour un bien sous mandat, une part laissée vide reprend la photographie ; un
  écart entre les deux est **signalé**, jamais tranché en silence.
- **Nature du prix ≠ base HT/TTC des honoraires.** Le HT d'une grille de
  promoteur concerne la valeur du bien ; le HT/TTC des honoraires concerne le
  taux de commission. Deux champs, jamais déduits l'un de l'autre.
- **Statut commercial ≠ statut de la Fabrique ≠ étape du pipeline.** « Vendu »
  dit l'issue de la commercialisation ; `properties.status` dit l'avancement de
  la production du bien ; le pipeline acquéreur dit où en est un dossier.
- **Commission potentielle ≠ commission encaissée.** La première se calcule sur
  le prix affiché ; la seconde, seulement pour un bien ou un lot vendu, sur le
  prix de vente final.
- **Coût annulé ≠ coût supprimé.** Rien ne s'efface : l'annulation garde la
  ligne, sa date et son auteur.
- **Pilotage ≠ AuditEvent.** L'historique complet (valeurs, motifs) vit dans les
  tables du pilotage, lisibles des seuls administrateurs. Le journal d'audit ne
  reçoit que des identifiants — il est lisible par les managers.

### Relations

- **Bien** 1 — N **Conditions de commercialisation** (versions).
- **Bien** 1 — N **Lot de programme** 1 — N **État d'un lot**.
- **Bien** 1 — N **Coût fixe**.
- **Bien** 0..1 — **Mandat** : sa photographie peut fournir la part de Prodigio.
- Un bien qui porte un historique de pilotage ne se supprime pas
  (`on delete restrict`).

---

## Extension — Pilotage pub, étape 2 : la lecture Meta

Migration `supabase/migrations/20261112170000_pilotage_lecture_meta.sql`,
**strictement additive**. Détail : [33-PILOTAGE-PUB.md](33-PILOTAGE-PUB.md) § 7.
**Lecture seule chez Meta** : rien n'y est jamais écrit. Tables lisibles des
seuls administrateurs ; les chiffres Meta ne s'écrivent que par le rôle de
service (la lecture du matin), jamais depuis un navigateur.

### Nouveaux objets

| Objet du modèle | Définition | Table |
|---|---|---|
| **Lecture Meta** (synchro) | Une lecture : déclencheur (`matin` ou `manuel`, et qui l'a demandée), période relue, jusqu'où les chiffres sont complets, nombre d'appels et de lignes, devise du compte, statut `en_cours` → `reussie` · `partielle` · `echec`, message d'erreur clair. **Journal figé** : une lecture close ne se modifie plus, aucune ne s'efface. | `pilotage_meta_synchros` |
| **Statistique d'une pub, un jour** | Ce que Meta rapporte pour **une pub un jour donné** : dépense en centimes (HT), impressions, couverture et fréquence du jour, clics, clics sur lien, CTR, CPM, leads (action `lead` seule), actions et coûts par action **bruts**, identifiants et noms de la campagne, de l'ensemble et de la pub **tels que Meta les donnait**. Une ligne par (jour, pub) ; une période relue **remplace** la précédente. | `pilotage_meta_insights` |
| **Contrôle du jour** | Pour chaque jour lu : la somme des pubs (calculée en base) face à la dépense du compte lue au niveau du compte. | `pilotage_meta_controles` |
| **Pub** | Nom, ensemble, campagne, statut de diffusion, **lien d'aperçu** (`https` seulement), date de création chez Meta. | `pilotage_meta_pubs` |
| **Couverture d'une période** | Personnes uniques touchées sur une **période proposée** (aujourd'hui … toute la période), pour un bien ou pour le total : la couverture **ne s'additionne pas**, elle se lit chez Meta pour chaque portée. Vide (avec la raison) quand elle ne peut pas être lue. | `pilotage_meta_couverture` |
| **Règle de rattachement** | Relie une dépense à des biens : un **jeton** de la convention de nommage (`VERDUN` dans `VERDUN \| ANGLE \| FORMAT \| V1`) ou un **identifiant de campagne** (exception), vers **un ou plusieurs biens** (groupe, au prorata du prix affiché) ou vers **« hors portefeuille »**. **Se retire, ne s'efface pas** ; une règle en vigueur par jeton ou campagne. | `pilotage_meta_regles` |
| **Pub d'origine d'une demande** | L'identifiant de la pub Meta d'une demande acquéreur, tiré d'`utm_id` (adresse du formulaire, puis première visite) ou d'un `utm_content` numérique. Complété sans jamais écraser. | `buyer_interests.meta_ad_id` |

### Énumérations

- **Déclencheur d'une lecture** : `matin` (Vercel Cron) · `manuel` (bouton d'un
  administrateur).
- **Statut d'une lecture** : `en_cours` → `reussie` · `partielle` (le temps a
  manqué, la suivante reprend) · `echec`.
- **Période proposée** : `aujourdhui` · `hier` · `7_derniers_jours` ·
  `cette_semaine` · `30_derniers_jours` · `ce_mois` · `mois_dernier` ·
  `cette_annee` · `toute_la_periode`. Les 7 et 30 derniers jours s'arrêtent à
  hier ; une semaine commence le lundi.
- **Type de règle** : `jeton` · `campagne`. **Cible** : `biens` ·
  `hors_portefeuille`.
- **Rattachement d'une dépense** (calculé, non stocké) : un ou plusieurs biens ·
  hors portefeuille · **orpheline**.

### Distinctions fondamentales ajoutées

- **Rattachement calculé ≠ rattachement stocké.** Les statistiques gardent les
  noms et identifiants **tels que Meta les donnait** ; le rattachement à un bien
  se **calcule à la lecture**, à partir des règles en vigueur (exception de
  campagne, puis jeton du nom de la pub, puis jeton du nom de la campagne).
  Changer une règle reclasse tout l'historique sans relire Meta, et sans
  réécrire une seule statistique.
- **Hors portefeuille ≠ orpheline.** Hors portefeuille : rattachée **exprès** à
  rien (un ancien bien), visible mais exclue des indicateurs. Orpheline :
  rattachée à rien **faute de règle**, comptée dans les totaux et signalée.
- **Lead Meta ≠ demande du CRM.** Le lead est un chiffre que Meta rapporte ; la
  demande acquéreur est un dossier du CRM. `meta_ad_id` les relie pub par pub ;
  aucun nombre de l'un ne remplace l'autre.
- **Couverture ≠ somme des couvertures.** Une même personne touchée par deux
  pubs ne compte qu'une fois : la couverture d'une portée se lit chez Meta, elle
  ne s'additionne jamais.
- **Lecture Meta ≠ AuditEvent.** Le journal des lectures est une table du
  pilotage ; seules les règles (ajout, retrait) laissent une trace au journal
  d'audit, sans leur contenu.

### Relations

- **Lecture Meta** 1 — N **Statistique d'une pub, un jour** (la dernière lecture
  qui a relu ce jour).
- **Pub** 1 — N **Statistique d'une pub, un jour** (par l'identifiant Meta, sans
  clé étrangère : une statistique peut précéder la fiche de la pub).
- **Règle de rattachement** N — N **Bien** (liste de biens de la règle).
- **Bien** 0..1 — N **Couverture d'une période** (aucun bien : le total).
- **Demande acquéreur** N — 0..1 **Pub** (par `meta_ad_id`).

## Extension — Pilotage pub, étape 3b : les chiffres du CRM

Migration `supabase/migrations/20261123170000_pilotage_crm_agregats.sql`,
détail dans [33-PILOTAGE-PUB.md](33-PILOTAGE-PUB.md) § 9. **Aucun nouvel
objet** : cinq fonctions de lecture comptent, par bien et sur une période, des
objets existants — demande acquéreur, personne (profil acquéreur), tâche de
visite, affectation, journal d'audit. La page n'en reçoit que des nombres ;
la fonction de base (`crm_pilotage_crm_demandes_resolues`) rend une ligne par
demande, faite d'identifiants seulement.

### Distinctions à ne jamais confondre (ajouts 3b)

- **Demande ≠ personne.** Une demande est un dossier entrant (`buyer_interests`) ;
  une personne (`buyer_profiles`) peut en avoir plusieurs, sur plusieurs biens.
  Chaque nombre de la page dit ce qu'il compte ; le total compte des personnes
  **distinctes**.
- **Étape d'une demande ≠ étape de la personne.** Seule l'étape de la personne
  (`buyer_profiles.pipeline_stage`) est tenue à jour ; celle de la demande
  garde sa valeur de départ et n'est jamais lue.
- **Étape actuelle ≠ étape atteinte.** L'étape atteinte compte aussi les étapes
  passées, d'après le journal : un « vivier » a pu avoir une visite.
- **Pub d'une demande ≠ `meta_ad_id`.** La pub se décide à la lecture, d'après
  les identifiants connus de la lecture Meta ; `meta_ad_id` reste la valeur
  brute reçue et n'est pas réécrit.
