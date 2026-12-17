# 20 — CRM Acquéreurs V1

CRM opérationnel permettant à l'équipe Prodigio de **centraliser, qualifier,
affecter et suivre** tous les acquéreurs générés par les expériences publiques
des biens.

Cette tranche transforme les `buyer_interests` déjà capturés par le Funnel
Acquéreur ([19-PUBLIC-PROPERTY-EXPERIENCE.md](19-PUBLIC-PROPERTY-EXPERIENCE.md))
en **dossiers acquéreurs** exploitables, **sans dupliquer** les contacts, tâches,
activités, utilisateurs, propriétés, systèmes d'audit ni composants CRM
existants.

> **Statut.** Migration **APPLIQUÉE** au projet `wmhrpweefutwldbhllhg` le
> 2026-08-16 (version distante `20260816172831`, nom `buyers_crm_v1`,
> enregistrée **exactement une fois**). Recette contrôlée exécutée sur données
> **entièrement fictives** en transaction annulée, retour à la baseline vérifié.
> Voir §9 pour le détail, les contrôles et les écarts constatés.

---

## 1. Principe fondamental — une personne, un dossier

| Objet | Rôle | Réutilisé ? |
|---|---|---|
| `contacts` | **La personne**. Un vendeur peut aussi devenir acquéreur. | ✅ existant |
| `buyer_profiles` | **Le dossier acquéreur global** de cette personne (1-1 avec le contact). | 🆕 |
| `buyer_search_criteria` | **Ses critères de recherche** (1-1 avec le dossier). | 🆕 |
| `buyer_interests` | **Ses intérêts ponctuels**, un par bien. | ✅ existant, rattaché |
| `buyer_assignments` | **Son affectation** (N-N dossier ↔ utilisateur). | 🆕 |
| `tasks` / `activities` | **Son suivi opérationnel**. | ✅ existantes, **élargies** |
| `audit_events` | **Son historique audité**, immuable. | ✅ existante, étendue |

Règles non négociables :

- **Jamais de doublon de contact.** Le dédoublonnage reste **conservateur** :
  rapprochement sur l'**e-mail normalisé uniquement**, jamais sur un signal
  faible (nom, téléphone approchant, ville). Deux personnes ne sont jamais
  fusionnées automatiquement.
- **Jamais d'écrasement des données vendeur.** Quand un contact existant est
  réutilisé, `submit_buyer_interest` ne fait **aucun `UPDATE` sur `contacts`**.
  Les données issues du parcours vendeur restent intactes.
- **Un intérêt ponctuel n'est pas le dossier global.** Un acquéreur peut
  manifester plusieurs intérêts sur plusieurs biens : les intérêts s'accumulent,
  le dossier reste unique (contrainte `buyer_profiles_contact_unique`).
- **La soumission d'origine est conservée telle quelle.** `buyer_interests`
  n'est jamais remplacée par le dossier ; on lui ajoute seulement un lien.

### Pas de tables en double

`tasks` et `activities` sont **élargies**, pas dupliquées : `opportunity_id`
devient nullable, `buyer_profile_id` est ajouté, et une contrainte impose
**exactement un** rattachement :

```sql
check ((opportunity_id is not null and buyer_profile_id is null)
    or (opportunity_id is null and buyer_profile_id is not null))
```

Toutes les lignes existantes portent `opportunity_id` : **aucune donnée
invalidée**. Les requêtes du CRM Mandats excluent explicitement les lignes
acquéreur, et l'écran « Tâches » affiche les deux types en indiquant le dossier
d'origine.

---

## 2. Quatre notions à ne jamais confondre

C'est la distinction structurante de cette tranche. Elles vivent dans des
colonnes séparées, avec des cycles de vie indépendants :

| Notion | Où | Qui la produit |
|---|---|---|
| **Score automatique** | `buyer_interests.overall_score` (+ dimensions) | Calculé **en base** à la soumission (`compute_buyer_scores`, `buyer-scoring-v1`) |
| **Recommandation opérationnelle** | `buyer_profiles.recommended_priority` | **Dérivée** des scores des intérêts, recalculée en base |
| **Qualification humaine** | `buyer_profiles.qualification_status` | **Décidée par une personne** (`crm_buyer_qualify`), jamais déduite d'un score |
| **Étape commerciale** | `buyer_profiles.pipeline_stage` | Progression dans le pipeline acquéreur |

Un dossier peut parfaitement afficher un score de 62, une recommandation
« à qualifier », une qualification humaine « qualifié » et une étape « suivi
après visite » : ce sont quatre informations différentes.

> **Le navigateur ne peut jamais injecter ni modifier un score.** Le scoring du
> funnel est recalculé côté serveur avec la valeur de référence **interne** du
> bien, inconnue du client. Les actions serveur n'acceptent aucun score en
> entrée.

---

## 3. Pipeline Acquéreurs

Distinct du pipeline Mandats.

> **Historique.** Le tableau ci-dessous décrit la V1 (août 2026). Depuis le
> 10/11/2026, le pipeline compte **neuf étapes**, définies une seule fois en
> base (`crm_etapes_acquereur()`) : à contacter, à rappeler, R1 planifié,
> dossier envoyé / à relancer, visite planifiée, offre en cours, pas
> intéressé, vivier, mauvais numéro. Aucune n'est plus protégée : le
> glisser-déposer accepte toutes les colonnes. Les actions métier de la fiche
> sont décrites plus bas, telles qu'elles fonctionnent aujourd'hui.

Onze étapes en V1 :

| Étape | Libellé |
|---|---|
| `nouveau` | Nouveau |
| `a_contacter` | À contacter |
| `contact_en_cours` | Contact en cours |
| `qualifie` | Qualifié |
| `bien_a_proposer` | Bien à proposer |
| `visite_a_planifier` | Visite à planifier |
| `visite_planifiee` | Visite planifiée |
| `suivi_apres_visite` | Suivi après visite |
| `offre_en_cours` | Offre en cours 🔒 |
| `acquereur_gagne` | Acquéreur gagné 🔒 |
| `perdu` | Perdu 🔒 |

### Actions métier de la fiche : offre, résultat, réouverture

En V1, « Offre en cours », « Acquéreur gagné » et « Perdu » étaient des étapes
**protégées**, atteintes seulement par une action dédiée. Depuis le pipeline à
neuf étapes, la protection est levée ; les trois actions restent les seules à
**noter une offre, un résultat ou une réouverture**, avec motif et journal :

- `crm_buyer_record_offer` — bien concerné, montant facultatif, commentaire ;
  le dossier passe en « **Offre en cours** » ;
- `crm_buyer_record_outcome` — **motif obligatoire si « perdu »**, réservé
  administrateur / manager ; « **perdu** » range le dossier dans « **Pas
  intéressé** », « **gagné** » laisse l'étape **inchangée** (le résultat est
  noté sur la fiche) ;
- `crm_buyer_reopen` — réouverture d'un dossier clos, **motif obligatoire**,
  réservé administrateur / manager ; le résultat est effacé et le dossier
  repart dans « **À rappeler** ».

Du 10/11 au 23/11/2026, ces trois actions échouaient : elles écrivaient encore
des étapes du pipeline à huit colonnes (`offre`, `gagne`, `perdu`, `visite`),
que la base refusait. Remises en état par la migration
`20261123200000_formulaires_acquereur_neuf_etapes` (docs/07 § 18, installée
le 28/11/2026), selon la règle décidée par Victor le 23/11/2026.

### Standards du Kanban (identiques au CRM Mandats)

- glisser-déposer desktop ;
- alternative accessible « Déplacer vers… » ;
- déplacement au clavier (Entrée pour saisir, flèches, Entrée/Échap) ;
- annonces `aria-live` à chaque étape ;
- optimisme avec **rollback** en cas de refus serveur ;
- **verrou anti-double-envoi** (un seul déplacement à la fois) ;
- **aucune carte dupliquée** (une carte = une colonne) ;
- **filtres conservés** après déplacement (ils ne dépendent pas de la position) ;
- colonnes protégées signalées et non « droppables ».

---

## 4. Interfaces

| Route | Rôle |
|---|---|
| `/crm/acquereurs` | Boîte de réception : recherche (nom, e-mail, téléphone, ville), filtres (statut, priorité, budget, horizon, responsable, bien), compteurs réels, tri par urgence / arrivée / dernière activité |
| `/crm/acquereurs/pipeline` | Kanban Acquéreurs complet |
| `/crm/acquereurs/[id]` | Fiche acquéreur consolidée |
| `/crm/biens/[id]` | Section « Dossiers acquéreurs » — **autre vue des mêmes dossiers**, filtrée sur le bien |

Une entrée principale « Acquéreurs » est ajoutée à la navigation CRM.

### Signaux visuels de la boîte de réception

Nouvel acquéreur non traité · rappel en retard · fort potentiel · absence de
prochaine action · nouvel intérêt sur un dossier existant · non affecté.

Comme partout dans le CRM, **la couleur n'est jamais le seul signal** : chaque
signal porte une icône et un libellé, et les couleurs passent par des variables
CSS thème-adaptatives (clair / sombre / système).

### Fiche acquéreur

Identité et coordonnées (avec boutons copier) · qualification globale · critères
de recherche · financement et horizon · intérêts par bien · réponses détaillées
aux funnels · scores et facteurs explicatifs · attribution marketing ·
affectation · prochaine action · tâches · activités · notes internes ·
historique audité · actions de qualification et de changement d'étape · points
d'extension (visite, offre, e-mail, SMS) explicitement signalés comme **non
développés** en V1.

---

## 5. Critères de recherche — amorçage puis verrou humain

`buyer_search_criteria.source` distingue deux régimes :

- **`funnel`** — critères amorcés automatiquement depuis les réponses et le bien
  concerné (type et localisation viennent du **bien qui a suscité l'intérêt** :
  `residence_area` indique où la personne *habite*, jamais où elle veut
  acheter). À chaque nouvel intérêt, types et localisations s'**unionnent** et le
  budget s'**élargit**.
- **`humain`** — dès la première modification par l'équipe, les critères sont
  **verrouillés** : plus aucun intérêt ne les écrase.

Les bornes de budget par tranche sont un **miroir exact** entre
`public.buyer_band_bounds` (SQL) et `src/modules/buyers/crm/criteria.ts` (TS),
et reprennent celles déjà utilisées par `compute_buyer_scores` — **aucune
nouvelle valeur économique n'est introduite**. Une borne absente signifie « non
bornée » et le reste : l'élargissement ne resserre jamais une fourchette à tort.

---

## 6. Matching biens ↔ acquéreurs — fondation V1

`crm_buyer_property_matches(buyer_profile_id, limit)` — versionné
**`buyer-matching-v1`**.

Propriétés garanties :

- **distinct du scoring du funnel** — le scoring qualifie la *demande*, le
  matching compare des *critères explicites* à des *biens réels* ;
- **calculé côté serveur**, jamais dans le navigateur ;
- **versionné** — le numéro accompagne chaque résultat ;
- **critères explicites uniquement**, aucune boîte noire, **aucune IA** ;
- **explicable** — trois listes distinctes : facteurs positifs,
  incompatibilités, données manquantes ;
- **recommandation, jamais décision** — aucune campagne, aucun envoi automatique.

| Critère | Poids |
|---|---|
| Budget (valeur de référence interne du bien vs fourchette) | 40 |
| Type de bien | 25 |
| Localisation | 25 |
| Disponibilité commerciale (statut de publication) | 10 |

**Pas de fausse précision.** Un critère sans donnée est **exclu du
dénominateur** : le score est calculé sur les seuls critères réellement
évaluables, et `evaluable_weight` permet d'afficher un niveau de confiance
(« Évaluation complète / partielle / Peu de critères évaluables »). Les biens
dont aucun critère n'est évaluable sont écartés.

Le cloisonnement s'applique : seuls les biens **réellement accessibles** à
l'utilisateur (`crm_property_access`) entrent dans le calcul.

L'architecture permet qu'un même acquéreur reçoive **plusieurs suggestions** ;
aucune campagne automatique n'est construite dans cette mission.

---

## 7. Permissions et sécurité

### Matrice appliquée

| Rôle | Accès aux dossiers acquéreurs |
|---|---|
| `administrateur` | Complet, y compris résultat commercial et réouverture |
| `manager` | Complet opérationnel, y compris résultat et réouverture |
| `setter` | Traitement, qualification, affectation, étapes non sensibles |
| `agent_immobilier` | **Uniquement** les dossiers qui lui sont affectés, ou liés à un bien auquel il a accès |
| `partenaire_lecture` | **Aucun accès en V1** — voir ci-dessous |

> **`partenaire_lecture` — exigence définitive V1.** Ce rôle **n'a aucun accès**
> aux dossiers acquéreurs **tant qu'aucun partage explicite et précisément
> limité n'existe**. Aucun mécanisme de partage de *dossier acquéreur* n'est
> conçu à ce jour (l'équivalent d'`OpportunityOrganization` côté acquéreurs
> reste à décider — [05-OPEN-QUESTIONS.md](05-OPEN-QUESTIONS.md)). Accorder une
> visibilité par défaut ouvrirait *tous* les dossiers : c'est exclu. Le rôle
> reste par ailleurs non attribuable en V1
> ([12-USERS-AND-ACCESS.md](12-USERS-AND-ACCESS.md)).

### Garanties vérifiées

- **RLS active** sur `buyer_profiles`, `buyer_search_criteria`,
  `buyer_assignments`, `buyer_interests`, `tasks`, `activities`.
- **Aucune lecture directe pour `anon`** : aucun privilège, aucune politique.
- **Aucune fonction du CRM Acquéreurs exécutable par `anon` ou `PUBLIC`**
  (17 fonctions vérifiées : `EXECUTE` = false pour les deux).
- **Écritures via fonctions `SECURITY DEFINER` auditées** — seul chemin
  d'écriture ; chaque fonction re-vérifie le rôle.
- **`search_path` figé** sur les 17 fonctions.
- **Audit immuable** — trigger `audit_events_immutable` conservé (ni `UPDATE`
  ni `DELETE`).
- **Coordonnées masquées côté serveur** selon le rôle (`maskContactValue`) : une
  valeur non autorisée ne quitte jamais le serveur, et n'est donc pas
  interrogeable par la recherche.
- **Aucune donnée propriétaire altérée** lors du dédoublonnage.
- **Aucune note interne, PII ou donnée privée dans les bundles publics** —
  vérifié sur le build : 0 occurrence de `crm_buyer_`, `qualification_reason`,
  `outcome_reason`, `buyer_search_criteria`, `raw_answers`, `score_breakdown`,
  `SLACK_BUYER` dans les chunks client ; les pages publiques prérendues ne
  référencent aucun code du CRM Acquéreurs.

### Comportement du CRM Mandats — strictement inchangé

La politique RLS de `tasks` / `activities` est réécrite pour couvrir les deux
cas, en reproduisant **mot pour mot** la branche mandat en vigueur :

```sql
case when buyer_profile_id is not null
     then public.crm_buyer_profile_access(buyer_profile_id)
     else (
       public.crm_is_operator()
       or (public.crm_has_role('agent_immobilier')
           and opportunity_id in (select public.crm_assigned_opportunity_ids()))
     ) end
```

> ⚠️ **Piège identifié et corrigé pendant l'audit.** La politique en vigueur est
> celle posée par `20260730190000_users_and_access_v1` (isolation *role-aware*),
> qui avait **déjà remplacé** la version initiale plus permissive de
> `20260730120000_crm_internal_v1` (`crm_has_access()`). Reprendre cette version
> initiale aurait rouvert **toutes** les tâches et activités Mandats aux agents
> **non affectés** et à `partenaire_lecture` — pour qui `crm_has_access()`
> renvoie `true`. Vérifié en base : agent affecté 1/1, agent non affecté 0/0,
> `partenaire_lecture` 0/0, administrateur 1/1.

---

## 8. Slack et événements métier

L'alerte Slack Acquéreurs existante est **réutilisée** (webhook dédié
`SLACK_BUYER_LEADS_WEBHOOK_URL`, canal `#alertes-acquereurs`). Sa valeur n'est
**jamais lue, affichée ni journalisée**, et **aucun message réel n'est envoyé
pendant les tests automatisés** (les tests injectent un `fetch` factice).

Le **deep link du bouton** pointe désormais vers la fiche exacte :

```
https://go.prodigio.fr/crm/acquereurs/{buyerProfileId}
```

`buyer_profile_id` est résolu **en base** par `submit_buyer_interest` et renvoyé
au serveur uniquement (jamais au navigateur). Si aucun dossier n'a pu être résolu
(cas limite : contact non résolu), le lien retombe sur la réception du bien —
**jamais de lien mort**. Les deux comportements sont couverts par des tests.

---

## 9. Application de la migration

`supabase/migrations/20260803120000_buyers_crm_v1.sql` est **strictement
additive**. Elle a été **appliquée une seule fois** au projet
`wmhrpweefutwldbhllhg` via l'outil officiel Supabase (`apply_migration`).

| Élément | Valeur |
|---|---|
| Project ref | `wmhrpweefutwldbhllhg` |
| Nom de migration | `buyers_crm_v1` |
| Version distante | `20260816172831` |
| Occurrences enregistrées | **1** (total : 14 migrations) |
| Migrations historiques rejouées | **aucune** |

### Baseline distante avant application (agrégats, aucune PII)

`contacts` 2 · `privacy_records` 2 · `audit_events` 60 · `opportunities` 2 ·
`funnel_submissions` 2 · `estimation_appointments` 7 · `activities` 10 ·
`opportunity_assignments` 2 · `opportunity_contacts` 2 ·
`opportunity_organizations` 2 · `organization_invitations` 1 ·
`organization_memberships` 1 · `organizations` 1 · `tasks` 0 · `mandates` 0 ·
`properties` 0 · `property_public_config` 0 · `buyer_interests` 0.

Le backfill est donc un **no-op** (aucun intérêt acquéreur préexistant), tout en
restant correct si des données apparaissent.

### Contrôles post-application (mesurés sur le projet distant)

| Contrôle | Résultat |
|---|---|
| Fonctions CRM Acquéreurs exécutables par `anon`/`PUBLIC` | **0 sur 17** |
| Privilèges table directs `anon`/`PUBLIC` | **0** |
| RLS active | `buyer_profiles`, `buyer_search_criteria`, `buyer_assignments`, `buyer_interests`, `tasks`, `activities` = toutes `true` |
| `search_path` figé | **17 sur 17** |
| Audit immuable | trigger `audit_events_immutable` présent |
| Unicité 1-1 profil/contact | `buyer_profiles_contact_unique` présente |
| Rattachement exclusif | `tasks_owner_exactly_one`, `activities_owner_exactly_one` présentes |
| Funnels publics | `submit_mandate_funnel` et `submit_buyer_interest` toujours exécutables par `anon` |
| Branche Mandats des politiques RLS | empreinte `aea0beab…` — **identique avant et après**, et identique à la référence locale |
| Advisors sécurité Supabase | **0 ERROR** ; uniquement des `WARN` attendus (fonctions `SECURITY DEFINER` exécutables par `authenticated` = architecture d'écriture) |

### Recette contrôlée (données fictives, transaction annulée)

Exécutée sur le domaine réservé `.invalid`, dans un bloc terminé par `RAISE` —
**rollback atomique garanti**. Aucun vrai webhook Slack, aucun contournement de
Turnstile (le dépôt SQL direct ne passe pas par la couche applicative).

| # | Preuve | Résultat |
|---|---|---|
| 1 | Même e-mail sur deux biens | 1 contact, 1 dossier, 2 intérêts |
| 2 | Contact vendeur réutilisé | `RecetteVendeur/Fictif/+33000000001/qualifie` **inchangé** |
| 3 | Deux e-mails différents | **deux dossiers distincts, aucune fusion** |
| 4 | Rattachement exclusif | 1 tâche Mandat + 1 tâche Acquéreur, cloisonnées |
| 5 | Quatre notions distinctes | score `88` / reco `prioritaire` / qualification `qualifie` / étape `visite_planifiee` |
| 6 | Matching | `buyer-matching-v1`, deux appels identiques ⇒ résultat identique ; sans budget ni localisation, poids évaluable **60/100** et `missing = ["budget"]` |
| 7 | Non-membre | **0 dossier** |
| 8 | `partenaire_lecture` | **0 dossier, 0 critère** |
| 9 | Matrice opérateurs | agent non affecté 0 / agent affecté 2 ; setter 2 / admin 2 |
| 9c | **Non-régression Mandats** | tâches Mandats : agent non affecté **0**, agent affecté **1** |
| 10 | Mutations interdites | étape protégée refusée ; perte sans motif refusée ; setter ne peut pas clore — **refus en base**, pas seulement dans l'interface |
| 11 | Audit | 6 événements, **0** contenant e-mail, téléphone, nom ou texte libre |
| 12 | Accès anonyme | lecture dossiers refusée (`permission denied for table buyer_profiles`) ; matching refusé |

**Retour à la baseline vérifié** après la recette : tous les compteurs sont
identiques à l'avant-application, et **0** utilisateur fictif subsiste.

### Réconciliation dépôt ↔ production (post-application)

Le fichier de migration versionné a été **réconcilié** pour qu'une installation
neuve reproduise **exactement** les définitions présentes en production. Seuls
**48 lignes de commentaires** ont été retirées de **9 corps de fonctions** —
aucune sémantique, politique, permission, contrainte ni signature modifiée, et
**aucune écriture distante** n'a été effectuée.

Fonctions réconciliées : `buyer_attach_interest`, `crm_buyer_assign`,
`crm_buyer_property_matches`, `crm_buyer_qualify`, `crm_buyer_record_offer`,
`crm_buyer_record_outcome`, `crm_buyer_set_stage`, `crm_buyer_upsert_criteria`,
`submit_buyer_interest`.

Vérification après rejeu des 14 migrations sur PostgreSQL vierge : les **17
fonctions** sont identiques à la production sur `prosrc` (**commentaires
inclus**), arguments, `SECURITY DEFINER`, volatilité et `search_path`. Les
empreintes des politiques Mandats restent `aea0beab…`, inchangées.

### Surface EXECUTE — classification et durcissement

Migration **`20260817120000_buyers_crm_restrict_internal_execute.sql`**
(appliquée le 2026-08-17, version distante `20260817181644`, enregistrée **une
seule fois**). Strictement limitée aux **privilèges** : aucune table, colonne,
contrainte, politique, fonction ni donnée touchée.

Les 18 fonctions SQL du module (les 17 de `buyers_crm_v1` +
`crm_buyer_interest_set_status`) sont classées en quatre catégories, déclarées
dans `src/modules/buyers/crm/execute-surface.ts` et **vérifiées par un test**.

| Catégorie | Fonctions | `anon` | `authenticated` |
|---|---|:--:|:--:|
| **1. Point d'entrée public** | `submit_buyer_interest(jsonb)` | ✅ | ✅ |
| **2. Actions CRM** (13) | `crm_buyer_set_stage`, `crm_buyer_qualify`, `crm_buyer_assign`, `crm_buyer_unassign`, `crm_buyer_upsert_criteria`, `crm_buyer_record_offer`, `crm_buyer_record_outcome`, `crm_buyer_reopen`, `crm_buyer_log_activity`, `crm_buyer_create_task`, `crm_buyer_set_task_status`, `crm_buyer_property_matches`, `crm_buyer_interest_set_status` | ❌ | ✅ |
| **3. Helpers internes** (3) | `buyer_attach_interest(uuid)`, `buyer_band_bounds(text)`, `crm_buyer_can_operate(uuid)` | ❌ | ❌ |
| **4. Helper requis par RLS** | `crm_buyer_profile_access(uuid)` | ❌ | ✅ |

`service_role` conserve `EXECUTE` partout : c'est le rôle serveur de confiance.

#### Pourquoi ces trois helpers étaient exposés

`buyer_attach_interest` l'était via les **`ALTER DEFAULT PRIVILEGES` de
Supabase**, qui accordent `EXECUTE` aux rôles du schéma `public` : la révocation
d'origine, limitée à `public, anon`, ne suffisait pas. `buyer_band_bounds` et
`crm_buyer_can_operate` l'étaient via un `grant … to authenticated` explicite,
en réalité inutile.

`buyer_attach_interest` a des **effets de bord** (création/rattachement d'un
dossier, recalcul d'agrégats, amorçage de critères, écriture d'audit). Qu'elle ne
renvoie aucune donnée personnelle ne suffit pas à la laisser appelable
directement hors de `submit_buyer_interest`.

#### Pourquoi `crm_buyer_profile_access` n'est PAS durcie

C'est le **seul** helper invoqué directement par les politiques RLS
(`buyer_profiles_read`, `buyer_search_criteria_read`, `buyer_assignments_read`,
`buyer_interests_profile_read`, `tasks_crm_read`, `activities_crm_read`). Une
expression de politique est évaluée avec les privilèges du **rôle appelant** :
lui retirer `EXECUTE` casse la lecture autorisée. Vérifié par un **test
contrefactuel** — « permission denied for function crm_buyer_profile_access »
dès la première lecture d'un administrateur.

#### Preuves mesurées en production (transaction annulée)

| Preuve | Résultat |
|---|---|
| Appel direct de `buyer_attach_interest` sous `authenticated` | **refusé** — `permission denied for function buyer_attach_interest` |
| Aucune mutation avant le refus | dossiers `1 → 1` |
| `submit_buyer_interest` — dépôt | `created=true`, dossier rattaché, scoring serveur `88` |
| Réponse neutre | aucun score, priorité ni détail renvoyé au client |
| Idempotence | rejeu ⇒ `created=false`, 1 seul intérêt |
| Dédoublonnage e-mail | 1 seul contact |
| Contact vendeur | `RecetteVendeur/Fictif/+33000000001/qualifie` **inchangé** |
| 6 actions CRM sous un rôle setter | **OK** |
| RLS | admin 1 · setter 1 · agent non affecté 0 · `partenaire_lecture` 0 · non-membre 0 · `anon` refusé |

Non-régression : les 17 empreintes `prosrc` et les politiques Mandats
(`aea0beab…`) sont **inchangées**, la baseline distante est identique, aucune
donnée fictive résiduelle.

#### Convention pour les migrations futures

1. **`REVOKE ALL`** sur chaque nouvelle fonction — pour `public`, `anon` **et
   `authenticated`**. Ne jamais se reposer sur les privilèges par défaut :
   Supabase accorde `EXECUTE` par défaut aux rôles du schéma `public`.
2. **`GRANT EXECUTE` explicite** aux seuls rôles réellement nécessaires.

Les `ALTER DEFAULT PRIVILEGES` du projet ne sont **pas** modifiés : cela
affecterait d'autres modules. Le garde-fou vit dans
`src/modules/buyers/crm/execute-surface.test.ts`, qui relit les migrations et
échoue si un helper interne acquiert `EXECUTE authenticated`.

### Écarts historiques constatés et assumés

1. **Commentaires non transmis à l'application (mon erreur, réconciliée).** Le corps déployé
   de 9 fonctions ne contient pas tous les commentaires `--` du fichier
   versionné : ils ont été condensés lors de la composition de l'appel
   d'application. **Les sémantiques sont prouvées identiques** : en retirant les
   commentaires des deux côtés, les 17 fonctions de cette migration ont des
   empreintes **strictement égales** à la référence locale construite depuis le
   fichier réel (dont `submit_buyer_interest`, `e3f72f73…`, 7392 caractères des
   deux côtés). Aucune correction n'a été appliquée en production pour ce seul
   écart cosmétique : une réécriture supplémentaire ferait courir un risque
   sémantique là où il n'y en a aucun. **Écart désormais résolu par la
   réconciliation ci-dessus : le fichier versionné reproduit exactement la
   production.**
2. **Dérive préexistante, hors périmètre.** `crm_buyer_interest_set_status`
   (posée par `20260802120000_public_property_experience_v1`) diffère entre le
   dépôt et la base : le message d'erreur déployé est `'interet introuvable'`
   au lieu de `'intérêt introuvable'` (accents retirés). Écart **cosmétique**,
   **antérieur** à cette PR, non corrigé ici — corriger reviendrait à rejouer
   une migration historique.
3. **Observation préexistante.** `crm_can_decide` et
   `crm_can_report_estimation` sont exécutables par `anon` (héritage de
   `estimation_to_mandate_v1`). Elles ne renvoient qu'un booléen et valent
   `false` pour `anon` (`auth.uid()` nul). Aucune fonction du CRM Acquéreurs
   n'est dans ce cas. À traiter séparément si souhaité.

## 10. Points d'extension (hors périmètre V1)

Préparés par l'architecture, **non développés** ici — et l'interface le dit
explicitement plutôt que de laisser croire à une fonction disponible :

- planification de visite rattachée à l'Agenda existant ;
- suivi structuré des offres et contre-offres ;
- envoi d'e-mails et de SMS depuis la fiche ;
- proposition de biens suggérés à l'acquéreur (aucune campagne automatique) ;
- partage d'un dossier acquéreur avec une organisation partenaire (préalable à
  l'ouverture du rôle `partenaire_lecture`).

---

## 11. Garde RGPD — périmètre des traitements et bloquants

> **Aucune conformité n'est affirmée.** Le CRM Acquéreurs **n'est pas déclaré
> juridiquement conforme**. La base légale des `privacy_records` acquéreurs reste
> `a_valider_juridiquement`, et cette valeur **ne doit pas être changée** sans
> validation juridique écrite.

### Trois finalités à ne jamais confondre

| # | Finalité | Nature |
|---|---|---|
| 1 | **Réponse et suivi de la demande explicite** relative à **un bien précis** | La personne a sollicité Prodigio sur ce bien : le traitement sert à traiter *sa* demande. |
| 2 | **Communications nécessaires au service demandé** | Organisation d'une visite, échanges sur ce bien, informations indispensables au suivi. |
| 3 | **Prospection ultérieure** — autres biens, campagnes, e-mails et SMS marketing | Finalité **distincte**, qui ne découle **pas** de la demande initiale. |

Les finalités 1 et 2 relèvent du traitement de la demande. **La finalité 3 est
une autre chose** : elle ne peut pas être déduite du simple fait qu'une personne
a manifesté un intérêt pour un bien.

En principe, les **communications marketing électroniques B2C** (e-mail, SMS)
nécessitent un **consentement distinct, spécifique et prouvable**, recueilli
séparément de la demande initiale. Le consentement enregistré aujourd'hui par le
funnel porte sur la demande, **pas** sur de la prospection.

### Bloquants avant toute activation marketing

Aucune campagne, aucun envoi d'e-mail ou de SMS marketing ne doit être activé
tant que **tous** les points suivants ne sont pas traités et validés :

1. **validation de la base légale** de chaque finalité (par un conseil qualifié) ;
2. **texte d'information** présenté à la personne, versionné ;
3. **durée de conservation** définie par finalité ;
4. **mécanisme d'opposition / désinscription** effectif et documenté ;
5. **exercice des droits** (accès, rectification, effacement, opposition,
   portabilité) : procédure et responsable identifiés ;
6. **suppression ou anonymisation** au terme de la durée retenue ;
7. **liste d'opposition** (« ne plus contacter ») respectée par tous les canaux.

### Référence de durée — indicative, non implémentée

La **CNIL retient une référence de trois ans** à compter du dernier contact pour
les données de **prospects** utilisées à des fins de **prospection**. Cette
référence est mentionnée ici **à titre indicatif** : elle **n'est pas
implémentée** comme règle juridique définitive et **ne doit pas l'être** avant
validation. Aucune purge automatique n'existe dans cette version.

### Hors périmètre de cette PR

Ne sont **pas** construits ici, volontairement : moteur d'e-mailing, workflows
automatisés, campagnes, purge automatique, calcul de fin de conservation. Le
modèle conserve les preuves et l'historique nécessaires pour les concevoir plus
tard, sans préjuger de leur régime juridique.

---

## 12. Réserves et questions ouvertes

- **RGPD.** Les intérêts acquéreurs portent un `PrivacyRecord` dont la base
  légale reste `a_valider_juridiquement`. Le dossier acquéreur consolide des
  données personnelles sur une durée potentiellement longue : **durée de
  conservation, information de la personne et base légale doivent être validées
  juridiquement avant mise en production**. Aucune conformité n'est présumée
  ([05-OPEN-QUESTIONS.md](05-OPEN-QUESTIONS.md)).
- **Aucune fusion automatique de dossiers — exigence définitive V1.** Deux
  e-mails différents produisent **deux dossiers distincts**. Aucune fusion
  automatique n'existe et aucune ne doit être introduite. Une éventuelle fusion
  future devra être **manuelle**, **réservée aux administrateurs**, **auditée**,
  et conçue dans une **mission séparée**.
- **Matching.** La compatibilité budgétaire dépend de
  `property_public_config.reference_value_cents`, saisie par un opérateur. Sans
  cette valeur, le critère budget est neutre et signalé comme « donnée
  manquante » — jamais deviné.

---

## 13. La fiche de recherche et le réveil du vivier (16/12/2026)

Migrations `20261216193220_fiche_de_recherche_schema`,
`20261216193747_fiche_de_recherche_fonctions`,
`20261216193917_fiche_de_recherche_droits`,
`20261216194033_un_critere_a_une_identite`,
`20261216194138_fiche_de_recherche_reprise`.

### Le défaut corrigé

`BuyerCriteriaForm` existait depuis la V1, exportée et **montée sur aucun
écran** : `getBuyerProfileDetail` chargeait bien les critères, la fiche ne les
affichait nulle part. Personne ne pouvait donc renseigner une recherche. État de
la base avant cette étape, sur 1 715 fiches : **1 budget chiffré**, 2 horizons,
2 financements, 0 note, 0 fiche affinée. Et les 1 715 lieux n'étaient pas des
zones recherchées : c'était le bien cliqué (811 Font-Romeu, 458 Cassis, 378 Les
Deux Alpes).

### Ce qui a été ajouté

- **`buyer_search_criteria`** gagne 22 colonnes : zones exclues et rayon, neuf ou
  ancien, source du budget, vente préalable et bien à vendre, tranche d'horizon
  **et sa date de pose**, date cible, échéance de réveil (et si elle a été posée
  à la main), critères indispensables et éliminatoires, quatre minimums
  chiffrés, motivation, décideurs, langue, canal préféré, créneaux.
- **`search_tags`** : la liste commune des critères (slug, libellé, famille,
  actif), amorcée de 27 critères, vérifiée par déclencheur. Un critère ne peut
  pas être à la fois indispensable et éliminatoire.
- **`buyer_criteria_sources`** : une ligne par **groupe de champs** et par
  dossier (onze groupes), avec origine, aperçu, date, auteur, et validation.

### Fonctions

| Fonction | Rôle | Porte |
|---|---|---|
| `crm_horizon_tranches()`, `crm_criteres_champs()` | vocabulaires constants | aucune (comme `crm_etapes_acquereur`) |
| `crm_reveil_echeance(text, date, date)` | l'unique règle de calcul de l'échéance | aucune (fonction pure) |
| `crm_buyer_criteres_enregistrer(uuid, jsonb, text)` | écrire la fiche **par patch** | `crm_buyer_can_operate()` |
| `crm_tag_recherche_ajouter(text, text)` | enrichir la liste commune | tous sauf `partenaire_lecture` |
| `crm_buyer_reveil_tache(uuid, uuid)` | poser la relance, idempotente | `crm_buyer_can_operate()` |
| `crm_reprise_fiche_de_recherche(boolean)` | tracer l'existant, dater les horizons | `service_role` seul |

Les trois fonctions d'écriture sont inscrites à l'inventaire EXECUTE (§ 9,
surface portée de 26 à 29 entrées, compte vérifié par test).

### Le défaut trouvé avant livraison

`crm_tag_recherche_ajouter` écrivait `null` dans `audit_events.entity_id`, qui
est `uuid NOT NULL` : **le premier critère ajouté depuis un appel aurait
échoué**. Trouvé en relisant `information_schema.columns` avant de livrer,
corrigé par `20261216194033` (colonne `search_tags.id`, journalisée). Les
fonctions écrites en une fois ne sont pas relues par les tests : la base l'était.

### Vérifications

- Échéances mesurées en base : `6_12_mois` posé le 16/12/2026 → 2027-06-16 ;
  date cible 2027-07-01 → 2027-04-01 ; cible proche → jamais dans le passé.
- Droits relus après application : les trois fonctions d'écriture ont
  `authenticated` et `service_role`, **pas `anon`** ; le déclencheur n'a plus
  rien.
- Reprise : essai à blanc (1 715 / 1 296 / 2), application, **second essai à
  blanc à 0** — rejouable. 3 011 provenances écrites, **toutes non validées**,
  1 715 fiches intactes.

## 14. La reprise du rappel des nouveaux leads (17/12/2026)

Décision de Rayyân : les nouveaux leads Prodigio sont rappelés par
Jean-Charles, avec Antoine en second. Cimalpes ne les reçoit plus et n'en a plus
les coordonnées. Ce qui est déjà ouvert ne bouge pas.

Le bien concerné est unique — « Les Airelles aux 2 Alpes » est le seul bien
confié à Édouard — mais le mécanisme, lui, ne nomme personne.

### Les trois canaux qu'il a fallu couper

Les notifications de nouveau lead ne partaient pas d'un seul endroit, et deux
des trois ne sont pas dans ce dépôt.

1. **Make, module « Cimalpes — tous les leads des Airelles »** : un e-mail à la
   boîte Sales de Cimalpes à *chaque* demande, sans filtre d'urgence.
   **Désactivé**, pas supprimé.
2. **Make, module « Alerte Airelles »** : il écrivait à Antoine, JC et Édouard.
   **Édouard retiré** ; le module s'appelle désormais « Alerte Airelles —
   Antoine et JC ».
3. **Le récapitulatif de 8 h 30, 13 h et 17 h 30** : ses destinataires ne sont
   pas écrits dans Make, ils sont **calculés par le CRM**
   (`crm_recap_recipients`, à partir de qui suit le bien, filtré par
   `recoit_alertes_email`). C'était le canal le plus facile à oublier, et le
   plus bavard : il porte les noms et les numéros des leads du créneau, trois
   fois par jour. `recoit_alertes_email` passé à `false`.

Reste **Slack**, canal unique alimenté par `SLACK_BUYER_LEADS_WEBHOOK_URL`.
Rien dans le code ne dit qui le lit : si quelqu'un de Cimalpes y est invité, la
coupure se fait **dans Slack**, en le retirant du canal.

### Ce qui change dans l'outil

Le masquage par date est décrit dans
[06-ACCESS-MODEL.md](06-ACCESS-MODEL.md) — ce qu'il couvre, ce qu'il ne couvre
pas, et pourquoi la lecture et l'écriture vont ensemble.

Du point de vue d'Édouard, dans l'écran : ses dossiers antérieurs au 17/12 sont
inchangés, coordonnées comprises, et il continue de les travailler. Les leads
qui arrivent ensuite apparaissent dans ses listes — il voit le lead arriver,
c'était la demande — avec le prénom et l'initiale, sans téléphone ni e-mail, et
la fiche en lecture seule. Deux bandeaux le disent, un en haut de la liste et un
sur la fiche concernée : un champ qui affiche `•••• masqué` sans explication
passe pour une panne, et la personne appelle pour signaler un bug qui n'en est
pas un.

### Ce qui n'a pas été fait, et pourquoi

**Lui retirer le bien** aurait été le geste le plus court — une ligne de
`property_assignments`. Il lui coupait aussi les 394 dossiers en cours, c'est-à-dire
exactement ce qu'il fallait préserver.

**Faire suivre les coordonnées à l'affectation** (`buyer_assignments`) ne disait
rien des 400 dossiers des Airelles : un seul lui est affecté, il les voit par le
bien.

## 15. Ce qui bloque, et la carte de la demande (17/12/2026)

Migrations `20261217122739_ce_qui_bloque_en_un_mot_qui_se_compte`,
`20261217122847_le_frein_entre_dans_la_fiche_de_recherche`,
`20261217123009_la_provenance_lit_la_liste_des_champs`,
`20261217123100_reprise_des_motifs_deja_ecrits_en_clair`,
`20261217123328_la_carte_de_la_demande`,
`20261217124718_ecarter_un_dossier_laisse_un_mot_qui_se_compte`.

### Le défaut corrigé

Le CRM savait tout dire d'un dossier et **rien de l'ensemble**. On lisait que
M. Untel cherche trois chambres à Cassis ; on ne pouvait pas savoir que quarante
personnes le cherchent aussi, ni que douze d'entre elles bloquent sur le prix du
bien qu'on leur propose. C'est pourtant cette seconde question qui décide d'une
baisse de prix, d'un rappel de vivier ou d'un argumentaire.

La cause tenait en une colonne : le motif d'un dossier écarté
(`buyer_profiles.qualification_reason`) est du **texte libre**. Relevé sur les
496 dossiers écartés : « Trop cher » (1), « Trop cher, voulait seulement le
prix » (1), « Trouve le bien trop cher » (1), « Pas le budget » (1), « Pas de
budget » (1), « Budget incompatible » (2) — **sept dossiers, une raison, six
formulations**. Aucune addition possible.

### Ce qui a été ajouté

- **`buyer_search_criteria.frein`** : un mot parmi dix, contraint par
  `check (frein is null or frein = any (public.crm_freins()))`. La contrainte
  **lit la fonction** plutôt que d'en recopier la liste.
- **`crm_freins()`** : budget, pas_de_projet, ailleurs, bien_inadapte,
  deja_achete, calendrier, financement, vente_prealable, injoignable, autre.
- **`crm_carte_demande(uuid, date, date)`** : seize rubriques en table longue
  (`rubrique, cle, n, sur`), filtrable par bien et par période.
- **L'écran** `/crm/acquereurs/carte-demande`, atteignable depuis la boîte de
  réception et, **déjà filtré sur le bien**, depuis la fiche d'un bien
  (« Ce qu'ils demandent »).

Le frein vit dans la fiche de recherche, **pas à côté de la qualification** : un
frein n'attend pas qu'on écarte le dossier. « Doit vendre avant » est une
information de travail, pas un échec. Il ne remplace pas la note d'appel, il la
double d'un mot qu'une machine peut additionner.

### Fonctions

| Fonction | Rôle | Porte |
|---|---|---|
| `crm_freins()` | le vocabulaire constant, lu par la contrainte | aucune (comme `crm_etapes_acquereur`) |
| `crm_frein_depuis_motif(text)` | traduire un motif écrit en clair, sans deviner | aucune (fonction pure) |
| `crm_carte_demande(uuid, date, date)` | les seize rubriques comptées | **aucune : `security invoker`** |
| `crm_reprise_freins(boolean)` | reprendre les motifs déjà écrits | `service_role` seul |

`crm_buyer_criteres_enregistrer` accepte la clé `frein` (douzième champ de
`crm_criteres_champs()`), **sans changement de signature**.

### La signature de `crm_buyer_enregistrer` n'a pas bougé, et c'est délibéré

Le panneau de traitement n'a **pas** gagné de champ. Lui ajouter un second menu
à côté du motif, pour dire deux fois la même chose, aurait ralenti le geste le
plus fréquent du CRM. Le motif « Budget incompatible » **est** déjà un frein :
`crm_buyer_enregistrer` le lit et écrit `budget` tout seul. Trois précautions :

1. seuls les motifs certains se traduisent — des quatre motifs du produit,
   « Budget incompatible » donne `budget` et « Autre » donne `autre` ; « Projet
   incompatible » et « Pas intéressé » ne se traduisent **pas** ;
2. un frein déjà posé n'est **jamais** remplacé (`and frein is null`) ;
3. la fiche est créée vide si elle manque, comme le fait
   `crm_buyer_criteres_enregistrer`.

La fonction porte déjà deux surcharges (douze et treize paramètres). Une
troisième aurait rendu la résolution PostgREST fragile pour un gain nul.

### Le défaut trouvé avant livraison

`buyer_criteria_sources_champ_check` gardait une **copie en dur** des onze
groupes de champs : elle aurait refusé `'frein'` au premier enregistrement, et
la fiche aurait échoué en production. Trouvé en relisant les contraintes de la
table **avant** d'écrire la reprise. Le correctif (`20261217123009`) ne se
contente pas d'ajouter la valeur : il **supprime la copie**, la contrainte lit
désormais `crm_criteres_champs()`. Le test qui vérifiait la copie a été réécrit
pour interdire son retour.

### Pourquoi la carte est `security invoker`

Un `definer` aurait exigé de **réimplémenter le périmètre de visibilité** dans
la fonction, et c'est la faute par laquelle les rapports fuient. Les quatre
tables lues (`buyer_profiles`, `buyer_interests`, `buyer_search_criteria`,
`properties`) portent déjà une politique de lecture fondée sur
`crm_visible_buyer_profile_ids()` / `crm_visible_property_ids()` : un `invoker`
hérite du bon périmètre sans une ligne de code. Mesuré en production : en
simulant Jean-Charles, la carte compte **891 dossiers** ; en `service_role`,
**1 723**. Le rapport ne lit aucune colonne de contact (vérifié par test).

### Ce que l'écran dit de lui-même

Chaque rubrique affiche **son taux de remplissage**. « 441 dossiers entre
500 k€ et 1 M€ » ne veut rien dire si l'on ignore que 276 autres n'ont déclaré
aucun budget. La fiche de recherche est neuve : sur 1 721 lignes, 0 chambres,
0 surface, 0 critère, 1 budget affiné, 2 horizons. **L'écran le dit au lieu de
l'habiller**, et les rubriques vides restent affichées avec « Personne n'a
encore répondu ».

Les parts se lisent **sur le périmètre entier**, jamais sur les seuls dossiers
renseignés : une zone citée par 3 dossiers sur 400 reste une zone citée par
3 dossiers, pas « 100 % des réponses ».

### Vérifications

- Reprise : essai à blanc **475 à écrire / 21 sans correspondance**, puis
  application de 475, puis **second essai à blanc à 0** — rejouable. 475 traces
  dans `audit_events`, **aucune ligne de provenance** (la trace vit dans
  l'audit, pas dans `buyer_criteria_sources`).
- Les 21 non repris le sont volontairement : « Pas intéressé » (10), « Projet
  incompatible » (7) et quatre formulations uniques. Deviner y serait inventer
  une statistique.
- Droits relus après application : `anon` révoqué sur `crm_freins`,
  `crm_frein_depuis_motif` et `crm_carte_demande` ; `crm_reprise_freins`
  réservée au `service_role` ; `crm_buyer_criteres_enregistrer` garde
  `authenticated` et **une seule surcharge**.
- Répartition des freins en base après reprise : `pas_de_projet` 415,
  `autre` 47, `budget` 7, `injoignable` 4, `ailleurs` 1, `deja_achete` 1.

## 16. Lire la note d'appel et proposer la fiche (17/12/2026)

Étape 4 de la mission « mettre le bon bien en face du bon acheteur ».
**Le volet consentement des landing pages n'est pas traité** : décision
explicite, « on y va sans verrou de consentement ».

### Le problème

La fiche de recherche existe depuis l'étape 2, et personne ne la remplit. Non
par mauvaise volonté : au téléphone, on note ce qui se dit dans la zone de
compte rendu, en prose, parce que c'est ce que permet de faire la main pendant
qu'on écoute. La zone, le budget, l'échéance, le nombre de chambres y sont
presque toujours. Ils y restent. Les champs de la fiche, eux, attendent un
second passage que personne ne fait.

L'étape 4 ne demande pas un effort de plus : elle **relit la note déjà écrite**
et propose ce qu'elle y trouve.

### Quatre règles, tenues par le code

1. **Rien ne s'écrit sans un clic.** L'action qui lit la note (
   `proposerFicheDepuisNoteAction`) ne fait aucune écriture, et c'est vérifié
   par un test. Elle rend des propositions. L'écriture passe par l'action
   d'enregistrement existante, celle qu'un humain déclenche.
2. **Chaque proposition porte sa citation.** Le modèle doit rendre, pour chaque
   bloc, le fragment de la note qui le justifie. Un bloc sans citation est
   jeté avant même d'arriver à l'écran : pas de citation, pas de proposition.
3. **Ce qu'un humain a dit ne se fait pas écraser en silence.** Une proposition
   qui contredit une valeur déjà posée par un humain (origine `formulaire`,
   `appel` ou `appel_assiste`) arrive **décochée**. Ce qui contredit une valeur
   seulement déduite arrive cochée. Ce qui confirme l'existant est affiché mais
   jamais renvoyé en base : on ne réécrit pas une valeur identique pour le
   plaisir d'en changer la provenance.
4. **Tout ce qui n'est pas dans un vocabulaire fermé est jeté.** Les tranches
   d'horizon, les usages, le neuf ou l'ancien, les financements, les freins, les
   canaux : le schéma remis au modèle est **construit depuis les listes du
   produit**, pas recopié. Une valeur hors liste ne franchit pas le module de
   lecture.

### La cinquième origine : `appel_assiste`

« Dit au téléphone, saisi avec l'aide de l'IA ». Pourquoi pas `ia` : l'origine
dit **d'où vient l'information**, pas qui a cliqué. Ce qui est écrit après
lecture d'une note vient de la bouche de l'acquéreur, pas du modèle ; classé
`ia`, le CRM le traiterait comme une déduction et `origineFiable()` le
rejetterait, si bien que la relecture suivante l'écraserait sans prévenir.
Pourquoi pas `appel` tout court : on perdrait l'information qu'une machine
l'avait proposé et qu'un humain l'a coché, la seule chose qui permettra un jour
de mesurer si cette lecture vaut quelque chose.

`appel_assiste` compte donc comme `appel` dans `origineFiable()`, et se
distingue dans la provenance.

### Fonctions

| Fonction | Rôle | Droits |
| --- | --- | --- |
| `crm_criteres_origines()` | Les cinq origines, liste unique | `authenticated`, `service_role` |
| `crm_origine_se_valide(text)` | Une origine peut-elle se dire validée | `authenticated`, `service_role` |

Les deux contraintes de `buyer_criteria_sources` les **lisent** au lieu d'en
garder une copie : `buyer_criteria_sources_origine_check` appelle
`crm_criteres_origines()`, `buyer_criteria_sources_deduit_non_valide` appelle
`crm_origine_se_valide(origine)`. Ajouter une sixième origine un jour ne
demandera pas de retrouver les deux endroits où la liste était recopiée.

### Le défaut trouvé avant livraison

`crm_buyer_criteres_enregistrer` refusait une origine inconnue en testant
`p_origine not in ('bien_clique','formulaire','appel','ia')`, et ne retirait la
validation que pour `'ia'`. Or la contrainte, elle, refuse aussi
`bien_clique` : un appel avec `p_origine => 'bien_clique'` serait tombé sur une
**violation de contrainte** au lieu d'une erreur métier lisible. Les deux tests
passent maintenant par les fonctions, donc par la même liste.

### L'inventaire de sécurité, rouvert

En inscrivant les fonctions de l'étape 4 à `execute-surface.ts`, le filet s'est
révélé troué : l'inventaire s'était arrêté aux dix-sept fonctions d'origine
pendant que le module en gagnait trente-six. **Vingt-quatre noms manquaient.**
Le test passait quand même, parce qu'il ne vérifiait que les droits des
fonctions inscrites, jamais l'exhaustivité.

Les cinquante-cinq signatures du module y figurent désormais, et un test
d'exhaustivité relit chaque `create function` des migrations : une fonction
nouvelle ne peut plus échapper à l'inventaire, donc plus être livrée sans que
quelqu'un ait écrit noir sur blanc qui a le droit de l'appeler.

Ce que l'inventaire a mis au jour, et qui **a été refermé le même jour**
(migrations `20261217140022` puis `20261217140103`) : **huit fonctions étaient
exécutables par `anon`**, dont deux écritures, `crm_buyer_create_task` (la
surcharge à six paramètres) et `crm_buyer_update_task`. Même cause pour toutes :
`create or replace function` conserve les droits quand la signature ne bouge
pas, mais une signature différente crée une fonction **neuve**, qui repart des
privilèges par défaut de Supabase, c'est à dire `EXECUTE` pour `public`. La
surcharge d'origine de `crm_buyer_create_task`, à cinq paramètres, était restée
fermée : la révocation avait été écrite une fois, puis oubliée en ajoutant le
bien. La porte interne tenait (`auth.uid()` est nul pour un anonyme : les deux
fonctions refusent), mais une porte de secours n'est pas une porte.

Trois vocabulaires constants (`crm_criteres_champs`, `crm_horizon_tranches`,
`crm_reveil_echeance`) et trois helpers internes (`crm_buyer_interest_rank`,
`buyer_choice_bounds`, `crm_buyer_sync_profile_stage`) étaient dans le même cas.

**Et la première migration n'a pas suffi.** Elle écrivait `revoke all … from
anon` ; relecture des droits juste après : quatre fonctions sur huit restaient
ouvertes. La raison tient dans une ligne d'ACL, `=X/postgres` : le droit n'était
pas accordé **à** `anon`, il était accordé **à `PUBLIC`**, donc à tout le monde,
`anon` compris. Révoquer `anon` ne retire pas ce qui a été donné à `PUBLIC`.
C'est exactement le piège que ce dépôt documente depuis le premier jour (« une
révocation limitée à `anon` ne suffit pas ») et dans lequel on vient de tomber :
la deuxième migration révoque `public`. **Ne jamais vérifier une révocation sur
le texte de la migration seul : la relire dans `pg_proc.proacl`.**

Après les deux migrations, les seules fonctions du module encore ouvertes à
l'anonyme sont les **quatre portes du funnel** (`submit_buyer_interest`,
`buyer_form_context`, `buyer_form_budget`, `buyer_form_brochure`) et
`buyer_rouvrir_si_archive`, une fonction de déclencheur dont PostgreSQL refuse
tout appel direct.

### Vérifications

- `crm_criteres_origines()` rend les cinq valeurs ;
  `crm_origine_se_valide('appel_assiste')` vrai, `('ia')` et `('bien_clique')`
  faux ; `crm_buyer_criteres_enregistrer` garde **une seule surcharge** ; les
  deux contraintes citent bien les fonctions et plus aucune valeur en dur.
- Diff du corps de `crm_buyer_criteres_enregistrer` relu ligne à ligne :
  **exactement deux changements**, les deux ci-dessus.
- 37 tests sur le module de lecture, dont « sans citation, pas de proposition »,
  « rien hors des vocabulaires du produit », « ce qu'un humain a dit ne s'écrase
  pas en silence », « seul ce qui est coché part en base » et « l'action qui
  propose n'écrit rien ».
- **Aucun appel réel au modèle n'a été exercé** : le chemin passe par
  l'interface et aucune clé n'était disponible en session. Le premier appel
  véritable sera celui du premier commercial qui cliquera.
- Aucune note d'appel n'est journalisée, nulle part : elle porte un nom, un
  budget et parfois une situation familiale. On consigne la cause d'une erreur,
  jamais la matière.
- Après la fermeture des portes : **plus aucune fonction du module n'est
  exécutable par `anon`** hors les quatre portes du funnel et la fonction de
  déclencheur (relevé dans `pg_proc`, pas dans le texte des migrations).
  Vérifié ensuite **en conditions réelles**, en rôle `anon` : le funnel public
  rend toujours ses tranches de budget (`buyer_form_budget`, qui appelle
  `buyer_choice_bounds` désormais révoquée) et sa configuration de page
  (`buyer_form_context`), tandis que `crm_criteres_champs()` est refusée. À
  l'intérieur d'une fonction `security definer`, les privilèges vérifiés sont
  ceux du propriétaire : c'est ce qui rend la fermeture sans effet de bord.
