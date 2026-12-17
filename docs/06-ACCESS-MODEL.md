# 06 — Modèle d'accès

Ce document définit le **modèle conceptuel d'accès** de Prodigio OS : comment les
utilisateurs, organisations et dossiers se combinent pour décider **qui voit et
modifie quoi**. Il complète le [modèle de domaine](03-DOMAIN-MODEL.md) et la
[constitution](../CLAUDE.md).

> **Principe du moindre privilège.** Par défaut, un utilisateur ne voit et ne
> modifie que ce que son rôle et son organisation exigent. Toute règle non encore
> tranchée figure dans les **décisions ouvertes** ci-dessous et dans
> [05-OPEN-QUESTIONS.md](05-OPEN-QUESTIONS.md) — elle n'est pas présumée.

---

## 1. Concepts d'accès

- **Utilisateur** — compte authentifié.
- **Organisation** — entité interne (opérateur Prodigio, agence partenaire).
- **OrganizationMembership** — lien Utilisateur ↔ Organisation, porteur d'un
  **rôle**. Un utilisateur peut, si nécessaire, appartenir à plusieurs
  organisations (extension future ; au MVP, une appartenance active suffit).
- **OpportunityOrganization** — organisations **participant à un dossier**, avec
  une **fonction** (`opérateur Prodigio`, `agence porteuse du mandat`,
  `partenaire commercial`).
- **OpportunityAssignment** — utilisateurs **affectés à un dossier**, avec une
  **responsabilité** (`setter`, `manager`, `agent immobilier`, `responsable
  marketing`).

La visibilité d'un dossier se calcule à partir de **deux niveaux** :

1. **Frontière organisationnelle** — l'organisation de l'utilisateur
   participe-t-elle au dossier (via OpportunityOrganization) ?
2. **Affectation / rôle** — au sein de cette organisation, le rôle et
   l'éventuelle affectation autorisent-ils l'action demandée ?

Un dossier peut être **opéré par Prodigio** tout en ayant son **mandat porté par
une agence partenaire** : plusieurs organisations participent, chacune avec sa
fonction et sa visibilité propre.

---

## 2. Matrice provisoire des rôles

> **Provisoire.** À affiner ; les cases marquées « à décider » renvoient aux
> décisions ouvertes. `✔` = autorisé, `—` = non autorisé, `∂` = limité au
> périmètre partagé/affecté.

| Capacité | Admin Prodigio | Manager | Setter | Agent partenaire | Lecture seule | Propriétaire (futur) |
|---|:--:|:--:|:--:|:--:|:--:|:--:|
| Voir tous les dossiers Prodigio | ✔ | ✔ | ∂ | — | ∂ | — |
| Voir les dossiers d'un **autre** partenaire | — | — | — | — | — | — |
| Voir les dossiers partagés avec **son** organisation | ✔ | ✔ | ∂ | ∂ | ∂ | — |
| Voir **son propre** dossier (bien) | — | — | — | — | — | ✔ |
| Créer / éditer une opportunité | ✔ | ✔ | ✔ | ∂ | — | — |
| Setting (appels, notes, tâches, RDV) | ✔ | ✔ | ✔ | ∂ | — | — |
| Modifier le **segment** validé | ✔ | ✔ | ∂ | — | — | — |
| Enregistrer le **résultat commercial / mandat** | ✔ | ✔ | ∂ | ∂ | — | — |
| Modifier les **paramètres économiques** (règles, seuil, partages) | ✔ | — | — | — | — | — |
| Gérer utilisateurs / memberships / permissions | ✔ | ∂ | — | — | — | — |
| Consulter le **journal d'audit** | ✔ | ∂ | — | — | ∂ | — |

Le **propriétaire** n'accède qu'à son propre dossier, et uniquement via le
**Portail Propriétaire** (hors MVP).

---

## 3. Frontières organisationnelles (règles retenues)

- Un **partenaire ne voit jamais** les dossiers d'un **autre partenaire**.
- Un **setter** peut opérer les dossiers de son périmètre mais **ne modifie pas**
  les **paramètres économiques**.
- Un **agent partenaire** ne voit **que** les dossiers **explicitement partagés**
  avec **son** organisation (via OpportunityOrganization).
- Les **données propres et non partagées** d'une organisation restent
  **cloisonnées**. **Seules** les données d'un **dossier explicitement partagé**
  via `OpportunityOrganization` deviennent accessibles à l'autre organisation, et
  cet accès dépend de la **fonction**, du **rôle** et de l'**affectation**.
- Le **partage d'un dossier** (p. ex. entre Prodigio opérateur et l'agence
  porteuse du mandat) **ne donne jamais** accès aux **autres dossiers** ni aux
  **données internes** de l'organisation.
- Chaque changement de **permission**, d'**affectation**, de **stade** ou de
  **segment** génère un **AuditEvent** retraçable.

---

## 4. Décisions encore ouvertes

Ces règles ne sont **pas** tranchées et **ne doivent pas** être codées en dur —
elles figurent aussi dans [05-OPEN-QUESTIONS.md](05-OPEN-QUESTIONS.md) :

- Granularité exacte de la **visibilité setter** (tous les dossiers Prodigio vs
  uniquement les dossiers affectés).
- Ce qu'un **agent partenaire** peut **modifier** (au-delà de consulter) sur un
  dossier partagé.
- Portée du rôle **manager** sur la gestion des utilisateurs.
- Règles de **partage** d'un dossier entre Prodigio et l'agence porteuse (à quel
  stade le dossier devient-il visible côté partenaire ?).
- **Propriété et attribution des leads** entre Prodigio et l'agence.
- Étendue exacte du rôle **lecture seule**.
- Conditions d'appartenance d'un utilisateur à **plusieurs organisations**.

---

## 5. Implémentation V1 (RLS PostgreSQL)

Le modèle d'accès est appliqué **en base** (défense en profondeur avec les
contrôles applicatifs) :

- **Lecture** : RLS active sur toutes les tables métier ; politique `SELECT` pour
  `authenticated` conditionnée par des helpers `SECURITY DEFINER`
  (`crm_has_access`, `crm_has_role`) lisant les memberships sans récursion. `anon`
  n'a **aucun** privilège.
- **Écriture** : aucun `INSERT/UPDATE/DELETE` direct pour `authenticated` ; toute
  mutation passe par des fonctions `SECURITY DEFINER` (`crm_change_stage`,
  `crm_assign_opportunity`, `crm_decide_segment`, `crm_record_outcome`, …) qui
  **revérifient le rôle** du·de la caller·euse et écrivent un **AuditEvent**.
- **Frontière organisationnelle** : la V1 accorde la visibilité au niveau de
  l'**organisation opérateur Prodigio** (seule organisation active). La table
  `opportunity_organizations` et le rattachement automatique (trigger + backfill)
  **préparent** l'isolation par partenaire, activable sans refonte lorsque les
  décisions ouvertes (§4) seront tranchées.
- **Coordonnées sensibles** : masquées côté application pour les rôles non
  autorisés (`partenaire_lecture`).
- **Isolation `agent_immobilier` (V1)** : la RLS role-aware restreint ce rôle aux
  **seules opportunités affectées** (et à leurs contacts / activités / tâches /
  soumissions) ; les rôles opérateur (admin/manager/setter) conservent la
  visibilité complète. `partenaire_lecture` reste **préparé mais non attribuable**
  (aucun partage activé en V1). Détail : [12-USERS-AND-ACCESS.md](12-USERS-AND-ACCESS.md).
- **Journal d'audit** : consultable par admin/manager, **non modifiable**
  (déclencheur bloquant UPDATE/DELETE).

Détails et guide : [09-CRM-GUIDE.md](09-CRM-GUIDE.md).

---

## 6. Accès aux dossiers acquéreurs (CRM Acquéreurs V1)

Le CRM Acquéreurs introduit une **frontière d'accès dédiée**, portée par
`crm_buyer_profile_access(buyer_profile_id)`. Elle est **plus restrictive** que
`crm_has_access()` : la visibilité d'un lead Mandats n'ouvre pas celle d'un
dossier acquéreur.

| Capacité | Admin Prodigio | Manager | Setter | Agent immobilier | Partenaire lecture |
|---|:--:|:--:|:--:|:--:|:--:|
| Voir les dossiers acquéreurs | ✔ | ✔ | ✔ | ∂ | — |
| Traiter / qualifier un dossier | ✔ | ✔ | ✔ | ∂ | — |
| Affecter un responsable | ✔ | ✔ | ✔ | — | — |
| Modifier les critères de recherche | ✔ | ✔ | ✔ | ∂ | — |
| Changer d'étape (hors étapes protégées) | ✔ | ✔ | ✔ | ∂ | — |
| Enregistrer une **offre** | ✔ | ✔ | ✔ | ∂ | — |
| Enregistrer le **résultat commercial** (gagné / perdu) | ✔ | ✔ | — | — | — |
| **Rouvrir** un dossier clos | ✔ | ✔ | — | — | — |
| Voir les coordonnées non masquées | ✔ | ✔ | ✔ | ✔ | — |
| Consulter l'historique audité | ✔ | ✔ | — | — | — |
| **Confier** un dossier à une agence partenaire | ✔ | ✔ | ✔ | ∂ | — |
| Noter le **retour** du partenaire, annuler une transmission | ✔ | ✔ | ✔ | ∂ | — |
| **Lire** le tableau des partenaires (transmis, visites, ventes) | ✔ | ✔ | ✔ | ✔ | — |
| **Nommer, activer ou suspendre** une agence partenaire | ✔ | — | — | — | — |
| Remplir la **fiche de recherche** (zones, budget, horizon, critères) | ✔ | ✔ | ✔ | ∂ | — |
| **Ajouter un critère** à la liste commune | ✔ | ✔ | ✔ | ✔ | — |
| Poser la **relance d'horizon**, lire « À réveiller » | ✔ | ✔ | ✔ | ∂ | — |

`∂` (agent immobilier) = **uniquement** les dossiers qui lui sont **affectés**
(`buyer_assignments`) **ou** liés à un bien auquel il a accès via ses
opportunités affectées.

### Transmission à un partenaire — ce qu'elle n'est pas

Confier un dossier à une agence partenaire **ne lui donne aucun accès au CRM**.
La transmission est une **trace interne** : qui a été confié, à qui, pourquoi, et
ce que le partenaire en a fait. Le partenaire ne lit rien, n'écrit rien, et n'a
pas de compte — l'échange avec lui se fait hors de l'outil, comme aujourd'hui.
La ligne `buyer_transmissions` ne change donc **aucune** frontière d'accès.

- **Lecture** : `buyer_transmissions_read` reprend exactement la frontière des
  dossiers (`crm_visible_buyer_profile_ids()`) — voir une transmission, c'est
  voir le dossier qu'elle concerne, ni plus ni moins. `anon` : aucun privilège.
- **Écriture** : `crm_buyer_transmettre`, `crm_buyer_transmission_retour` et
  `crm_buyer_transmission_annuler` passent par `crm_buyer_can_operate()` — la
  porte ordinaire du traitement, commerciaux compris : c'est celui qui a la
  personne au téléphone qui décide de la confier.
- **Les partenaires eux-mêmes** sont des Organisations (`kind =
  'agence_partenaire'`). Les nommer et les suspendre est réservé à
  l'**administrateur seul** (`crm_register_partner_organization`,
  `crm_partenaire_statut`, toutes deux derrière
  `crm_require_role('administrateur')`). **On suspend, on ne supprime pas** : les
  transmissions posées pointent sur l'organisation.
- **Trace de finalité** : chaque transmission écrit un `PrivacyRecord` de
  finalité `transmission_partenaire`. Le consentement n'est pas un **verrou** en
  l'état — les formulaires ne posent pas encore la question, et l'exiger
  interdirait toute transmission. Le choix vaut alors `non_demande`, l'écran
  l'annonce, et le verrou arrivera avec la question (n° 53 des questions
  ouvertes).

### Fiche de recherche et réveil du vivier — qui écrit quoi

- **Écriture de la fiche** : `crm_buyer_criteres_enregistrer` passe par
  `crm_buyer_can_operate()`, la porte ordinaire du traitement, commerciaux
  compris : c'est pendant l'appel qu'on apprend la zone, le budget et
  l'échéance, et c'est l'appelant qui les note. L'écriture est un **patch** :
  seuls les champs transmis sont touchés.
- **Ce que le navigateur ne peut pas déclarer** : la provenance `bien_clique` et
  la provenance `ia`. L'action serveur n'accepte que `appel` et `formulaire` —
  un écran ne peut donc pas faire passer une déduction pour une parole, ni
  présenter une proposition de l'IA comme validée. La contrainte
  `buyer_criteria_sources_deduit_non_valide` le refuse de toute façon en base.
- **Ce que la base calcule seule**, jamais dicté par le formulaire :
  `horizon_pose_le`, `reveil_a_la_main`, `source`, `updated_by`. Un test
  (`fiche-recherche.test.ts`) vérifie que la liste blanche de l'écran et celle
  de la fonction SQL sont exactement la même.
- **Ajouter un critère** à la liste commune (`crm_tag_recherche_ajouter`) est
  ouvert à tous les rôles **sauf** `partenaire_lecture` : la liste n'a de valeur
  que si celui qui entend « il lui faut un ponton » peut l'ajouter sur-le-champ.
  Un critère existant n'est jamais renommé ni dupliqué.
- **Lecture** : `search_tags` est lisible par toute adhésion active
  (`crm_has_access()`) — c'est un vocabulaire, pas une donnée personnelle ;
  `buyer_criteria_sources` reprend exactement la frontière des dossiers
  (`crm_visible_buyer_profile_ids()`).
- **Poser la relance** (`crm_buyer_reveil_tache`) crée une tâche ordinaire,
  affectée au responsable du dossier à défaut à celui qui clique. Idempotente :
  la tâche est reconnue à son titre figé.
- **La reprise** (`crm_reprise_fiche_de_recherche`) est réservée à
  `service_role` : `public`, `anon` et `authenticated` en sont révoqués. Elle
  commence par un essai à blanc et ne modifie aucune valeur existante.
- **`anon`** : aucune de ces fonctions ne lui est exécutable. Le déclencheur
  `buyer_search_criteria_tags_valides` est révoqué pour `public`, `anon` et
  `authenticated` — un déclencheur n'a pas à être appelable.

### Les coordonnées peuvent être masquées À PARTIR D'UNE DATE

Jusqu'au 17/12/2026, voir un téléphone était une affaire de rôle et rien
d'autre : `crm_can_view_contact_details()` en base,
`canViewContactDetails(roles)` côté écrans — on voit tout, ou on ne voit rien.

La réaffectation du traitement des nouveaux leads des Airelles, de Cimalpes vers
Jean-Charles, ne rentrait pas dans cette forme. Édouard devait **garder** son
compte et ses 394 dossiers en cours, coordonnées comprises, et **perdre** les
leads arrivant à partir de ce jour. Ni le rôle, ni le bien, ni l'affectation ne
tracent cette frontière : c'est une **date**.

`organization_memberships.coordonnees_masquees_depuis_le` (date, nullable) la
porte. `null` — la valeur de tout le monde — ne masque rien.

| | Dossier créé AVANT la date | Dossier créé LE JOUR de la date ou après |
|---|---|---|
| Le dossier apparaît dans les listes | oui | **oui** — il voit le lead arriver |
| Nom | complet | **prénom + initiale** (« Jean D. ») |
| Téléphone, e-mail | en clair | **`•••• masqué`** |
| Écriture (note, appel, stade, tâche, visite, affectation) | oui | **non, lecture seule** |
| Alertes et récapitulatifs par e-mail | `recoit_alertes_email` décide | idem |

Trois choses à savoir sur cette règle :

1. **La lecture et l'écriture vont ensemble.** Masquer un numéro à l'écran sans
   fermer l'écriture laisserait une faille bête : une note libre, un compte rendu
   d'appel, et le numéro revient en clair dans un champ que personne ne masque.
   Le verrou tient en **un** endroit, `crm_buyer_can_operate`, point de passage
   des dix-neuf fonctions d'écriture du CRM acquéreurs.
2. **Le jour retenu est celui du DOSSIER**, pas celui de la demande. Une personne
   déjà suivie avant la bascule qui reclique reste un dossier en cours.
3. **Le jour se lit à Paris**, jamais en UTC — convention de tout le CRM. La
   comparaison est **stricte** : la bascule prend effet le jour même.

Côté écrans, la substitution a lieu **à la source** (`contactsMasques`, à côté de
`contactsFictifs`), jamais dans les composants : ce qui en découle suit tout
seul, jusqu'à la charge de page d'un composant client. Le panneau des demandes
(`listBuyerInterests`) est traité à part, parce qu'il lit ses coordonnées sur
`buyer_interests` et non sur `contacts` — exactement la raison pour laquelle il
avait déjà fallu le traiter à part pour le mode démonstration.

**Ce que ce masquage ne fait pas.** Il ferme l'écriture en base, mais il ne
retire pas au membre le **droit de lire la table** `contacts` et les colonnes de
contact de `buyer_interests` : la RLS reste au niveau de la LIGNE, pas de la
colonne. Quelqu'un qui interrogerait l'API avec son propre jeton verrait donc
encore la valeur brute. C'est le même niveau de garantie que le masquage par
rôle qui existait avant, et il est proportionné à ce qu'on protège ici — un
partenaire, pas un adversaire. Le fermer complètement demande de faire passer la
lecture des contacts par une vue ou une fonction dédiée, ce qui touche tous les
modules qui lisent `contacts` (mandats, agenda, messagerie) : voir
[05-OPEN-QUESTIONS.md](05-OPEN-QUESTIONS.md) n° 57.

La date est **posée par migration**, comme `recoit_alertes_email` avant elle. Il
n'y a pas d'écran pour la changer.

### Pourquoi `partenaire_lecture` est exclu en V1

Aucun mécanisme de **partage de dossier acquéreur** n'existe encore :
l'équivalent d'`OpportunityOrganization` côté acquéreurs reste à décider (§4).
Accorder une visibilité par défaut reviendrait à ouvrir **tous** les dossiers à
ce rôle, ce que la règle « lecture strictement limitée aux dossiers explicitement
partagés » interdit. Le rôle est donc **exclu** tant que le partage n'est pas
conçu — et il reste par ailleurs **non attribuable** en V1.

### Règles structurelles

- **Écriture** : aucun `INSERT/UPDATE/DELETE` direct ; toute mutation passe par
  une fonction `SECURITY DEFINER` (`crm_buyer_*`) qui **revérifie le rôle**,
  applique la règle métier et écrit un **AuditEvent**. `search_path` figé.
- **Étapes protégées** : « offre en cours », « acquéreur gagné » et « perdu » ne
  sont **jamais** atteignables par un simple changement d'étape — elles exigent
  une action métier dédiée (confirmation, motif, audit).
- **Tâches et activités partagées** : la politique RLS distingue les deux cas
  sans changer le comportement Mandats — branche `opportunity_id` inchangée
  (`crm_has_access()`), branche `buyer_profile_id` soumise à
  `crm_buyer_profile_access()`.
- **`anon`** : aucun privilège table, aucune politique, **aucune fonction du CRM
  Acquéreurs exécutable**. Seul `submit_buyer_interest` (dépôt public contrôlé)
  reste accessible, et ne renvoie qu'un accusé neutre.

Détail complet : [20-CRM-ACQUEREURS.md](20-CRM-ACQUEREURS.md).

---

## Communications V1 — accès aux messages, modèles et oppositions

Détail complet : [21-COMMUNICATIONS.md](21-COMMUNICATIONS.md).

### Matrice

| Rôle | Historique des messages | Modèles | Oppositions | Automatisations | File d'attente |
|---|---|---|---|---|---|
| administrateur | ✅ tout | ✅ créer / activer | ✅ créer **et lever** | ✅ | ✅ |
| manager | ✅ tout | ✅ créer / activer | ✅ créer | 👁 lecture | ✅ |
| setter | ✅ dossiers accessibles | 👁 lecture | 👁 lecture | 👁 lecture | ✅ |
| agent immobilier | ∂ **ses** dossiers, biens et rendez-vous | 👁 lecture | 👁 lecture | ⛔ | ⛔ |
| partenaire_lecture | ⛔ **aucun accès** | ⛔ | ⛔ | ⛔ | ⛔ |

`∂` = restreint en base par `comm_message_access()`, qui **réutilise** les règles
d'accès existantes (`crm_assigned_opportunity_ids`, `crm_buyer_profile_access`,
`crm_property_access`) plutôt que d'en inventer de nouvelles.

`partenaire_lecture` est **exclu** pour la même raison que côté acquéreurs :
aucun mécanisme de partage explicite de communication n'existe en V1, et une
visibilité par défaut ouvrirait **tous** les messages.

### Règles structurelles

- **Écriture** : aucun `INSERT/UPDATE/DELETE` direct sur les six tables ; toute
  mutation passe par une fonction `SECURITY DEFINER` (`crm_comm_*`) qui
  revérifie le rôle, applique la politique et écrit un **AuditEvent**.
  `search_path` figé sur chaque fonction.
- **Décisions sensibles** : la **levée d'une opposition** est réservée à
  l'administrateur et exige un **motif obligatoire**, tracé. L'annulation d'un
  message exige également un motif.
- **Politique d'envoi côté serveur** : `crm_comm_eligibility` fait autorité. Le
  navigateur ne peut ni injecter un statut, ni contourner une opposition, ni
  décider qu'un message est éligible.
- **Helpers internes** (`comm_operator_org`, `comm_can_manage`,
  `comm_google_covers_appointment`, `comm_enqueue`, les trois déclencheurs) :
  aucun `EXECUTE` pour `public`, `anon` ni `authenticated`.
  `comm_message_access` conserve `authenticated` car il est appelé
  **directement** par les politiques RLS.
- **`anon`** : aucun privilège table, aucune politique, **aucune fonction du
  module exécutable**.
- **Masquage** : les coordonnées suivent les règles existantes
  (`crm_can_view_contact_details` / `maskContactValue`), appliquées **côté
  serveur**. La recherche ne porte jamais sur une coordonnée masquée.

---

## Pilotage pub — accès réservé aux administrateurs

Décision du 12/11/2026. Détail : [33-PILOTAGE-PUB.md](33-PILOTAGE-PUB.md).

| Capacité | Admin Prodigio | Manager | Setter | Commercial | Agent immobilier | Partenaire lecture | `anon` |
|---|:--:|:--:|:--:|:--:|:--:|:--:|:--:|
| Lire conditions, lots, coûts fixes, commissions | ✔ | — | — | — | — | — | — |
| Saisir une version des conditions, un lot, un coût | ✔ | — | — | — | — | — | — |
| Annuler un coût fixe | ✔ | — | — | — | — | — | — |
| Lire les chiffres Meta, le journal des lectures, les règles de rattachement | ✔ | — | — | — | — | — | — |
| Lancer une lecture Meta (« Lire Meta maintenant ») | ✔ | — | — | — | — | — | — |
| Ajouter ou retirer une règle de rattachement | ✔ | — | — | — | — | — | — |
| Ouvrir la page Pilotage (vue générale, onglet d'un bien) | ✔ | — | — | — | — | — | — |
| Lire les chiffres du CRM du pilotage (comptes par bien et sur la période) | ✔ | — | — | — | — | — | — |

- **En base** : RLS `crm_has_role('administrateur')` sur `pilotage_conditions`,
  `pilotage_lots`, `pilotage_lot_versions`, `pilotage_couts_fixes` ; droits par
  défaut retirés à `anon` et `authenticated`, seule la lecture filtrée rendue ;
  aucune écriture directe. Écritures par les fonctions `crm_pilotage_*`
  (`SECURITY DEFINER`, rôle revérifié, `EXECUTE` refusé à `public` et `anon`).
- **À l'écran** : `canPiloter` (administrateur) masque l'entrée « Pilotage pub »
  et les pages ; masquer n'est pas un droit — c'est la base qui refuse.
- **Aucun chiffre de commission** n'entre dans une table lisible par un
  commercial (`property_public_config`, notamment).
- **Journal d'audit** : lisible par les managers (politique existante). Les
  événements du pilotage n'y portent donc que des identifiants, jamais un
  montant, un taux, une part ou un motif. Victor a décidé le 22/11/2026 de ne
  pas les masquer aux managers ([05-OPEN-QUESTIONS.md](05-OPEN-QUESTIONS.md), E 26).
- **Lecture Meta (étape 2)** : mêmes règles sur les six tables
  `pilotage_meta_*`. Les chiffres Meta ne s'écrivent **que par le rôle de
  service** : la route du matin (Vercel Cron, protégée par `CRON_SECRET`) et le
  bouton d'un administrateur, côté serveur. Aucun navigateur, même
  administrateur, ne peut écrire un chiffre Meta. Les règles passent par
  `crm_pilotage_meta_ajouter_regle` / `crm_pilotage_meta_retirer_regle`
  (administrateur, auditées sans contenu).
- **Lecture seule chez Meta** : le jeton n'a que le droit `ads_read`, et le code
  n'émet que des `GET`. Le jeton qui écrit (`META_CAPI_ACCESS_TOKEN`) n'est
  jamais utilisé pour lire.
- **`buyer_interests.meta_ad_id`** suit les droits existants de la demande
  acquéreur : c'est un identifiant de pub, pas un chiffre du pilotage. Le
  pilotage n'en tire que des **nombres agrégés**.
- **Chiffres du CRM (étape 3b)** : cinq fonctions de lecture
  `crm_pilotage_crm_*`, **`SECURITY INVOKER`** (la RLS de l'appelant
  s'applique) et refusées à tout autre rôle qu'administrateur dès leur
  première ligne (`crm_has_role`) ; `EXECUTE` refusé à `public` et `anon`.
  Aucune ne rend de nom, de téléphone, d'e-mail ni d'adresse d'acquéreur, et
  aucune n'écrit. Les quatre que lit la page ne rendent **que des comptes** ;
  `crm_pilotage_crm_demandes_resolues`, leur base, rend une ligne par demande
  faite d'identifiants seulement (demande, bien, personne, jour, pub,
  provenance), à l'administrateur seul. La requête de recette
  (`scripts/pilotage-crm-controles.sql`) suit la même règle : lecture seule,
  comptes seulement.

- **La carte de la demande (acquéreurs, étape 3)** : `crm_carte_demande` est
  **`SECURITY INVOKER`**, et c'est le cœur de sa sûreté. Un `definer` aurait
  exigé de réimplémenter le périmètre de visibilité dans la fonction, et c'est
  la faute par laquelle les rapports fuient. Les quatre tables qu'elle lit
  (`buyer_profiles`, `buyer_interests`, `buyer_search_criteria`, `properties`)
  portent déjà une politique de lecture fondée sur
  `crm_visible_buyer_profile_ids()` / `crm_visible_property_ids()` : l'appelant
  ne compte que ce qu'il voit, sans une règle de plus à oublier. Mesuré en
  production : un commercial compte 891 dossiers là où le rôle de service en
  compte 1 723. Elle ne rend **que des comptes**, ne touche à aucune colonne de
  contact (vérifié par test) et n'écrit rien. `EXECUTE` refusé à `public` et
  `anon`. `crm_freins()` et `crm_frein_depuis_motif()` suivent la même règle ;
  `crm_reprise_freins(boolean)`, qui écrit, est réservée au `service_role`.

- **Lire une note d'appel ne donne aucun droit (acquéreurs, étape 4)** :
  `proposerFicheDepuisNoteAction` **n'écrit rien**, et c'est vérifié par un
  test. Elle lit le dossier **sous RLS, avant** tout appel au modèle : un
  commercial qui n'a pas accès au dossier n'obtient pas de proposition, et la
  note ne quitte jamais le périmètre de celui qui la voit déjà. L'écriture
  passe par l'action d'enregistrement existante, déclenchée par un clic humain,
  avec l'origine `appel_assiste`. Aucune note n'est journalisée : on consigne la
  cause d'une erreur, jamais la matière.

- **La liste des origines et la règle de validation sont des fonctions**, pas
  des copies : `crm_criteres_origines()` et `crm_origine_se_valide(text)` sont
  lues par les deux contraintes de `buyer_criteria_sources`. `EXECUTE` refusé à
  `public` et `anon`, accordé à `authenticated` et `service_role`.

- **L'inventaire de la surface EXECUTE est exhaustif, et vérifié comme tel**
  (`src/modules/buyers/crm/execute-surface.ts`). Les cinquante-cinq signatures
  du module y figurent, chacune avec sa catégorie, ses droits et ses appelants ;
  un test relit chaque `create function` des migrations et refuse qu'une
  fonction du module manque. Il a été ajouté après avoir constaté que
  l'inventaire s'était arrêté aux dix-sept fonctions d'origine pendant que le
  module en gagnait trente-six.

- **Huit fonctions ouvertes à `anon` ont été refermées le 17/12/2026**
  (migrations `20261217140022` et `20261217140103`), dont deux écritures
  (`crm_buyer_create_task` à six paramètres, `crm_buyer_update_task`). Cause
  unique : un changement de signature crée une fonction neuve, qui repart des
  privilèges par défaut de Supabase. **La première migration, qui ne révoquait
  que `anon`, a laissé quatre fonctions ouvertes** : leur droit venait de
  `PUBLIC` (`=X/postgres` dans l'ACL), et révoquer `anon` ne retire pas ce qui
  est donné à `PUBLIC`. Règle qui en découle : **une révocation se vérifie dans
  `pg_proc.proacl`, jamais sur le texte de la migration.** Restent ouvertes à
  l'anonyme les quatre portes du funnel (`submit_buyer_interest`,
  `buyer_form_context`, `buyer_form_budget`, `buyer_form_brochure`) et
  `buyer_rouvrir_si_archive`, fonction de déclencheur dont tout appel direct est
  refusé par PostgreSQL. `ANON_A_REVOQUER` est désormais **vide**, et un test
  refuse qu'elle se rouvre sans justification écrite.
