# 07 — Supabase : configuration et application de la migration

Ce document explique comment **activer le dépôt des demandes** de la landing
propriétaire (funnel Mandats — tranche « capture ») : variables d'environnement,
application de la **migration SQL versionnée**, modèle de sécurité, vérification,
et prérequis de production.

> **État actuel — DÉPLOYÉ (capture + scoring + durcissement).** Trois migrations
> sont **appliquées** sur le projet `prodigio-os` (`wmhrpweefutwldbhllhg`, région
> `eu-west-3`, Postgres 17) : `mandate_funnel_capture` (version ledger
> `20260729150515`), `mandate_scoring` (version ledger `20260729165606`) **et**
> `restrict_compute_mandate_scores` (version ledger `20260729172238`) — cette
> dernière retire l'`EXECUTE` public/anon/authenticated sur la fonction interne
> `compute_mandate_scores` (voir §7.2).
> Les variables publiques sont fournies dans l'environnement cloud. Le funnel est
> **fonctionnel de bout en bout** : une soumission réelle depuis
> `/proprietaire/analyse` crée bien FunnelSubmission + Contact + Opportunity +
> OpportunityContact + PrivacyRecord, **calcule et stocke les scores côté base**,
> et affiche l'écran de confirmation.
>
> Vérifié après déploiement (voir §6 pour la capture, §7 pour le scoring) : RLS
> active sur les 5 tables, **aucune politique publique**, **aucun GRANT direct**
> pour `anon`/`authenticated`/`PUBLIC`, fonction `submit_mandate_funnel`
> `SECURITY DEFINER` exécutable par `anon`/`authenticated` uniquement, réponse
> publique neutre `{ accepted: true }`, idempotence et dédoublonnage conservateur
> confirmés, **scores non falsifiables depuis le navigateur** (recalcul serveur).
> Les données de test ont été supprimées ; les tables sont vides.
>
> ✅ **Ajouté (cette tranche)** : **Cloudflare Turnstile** (anti-abus) protège
> désormais le dépôt public — la soumission Supabase n'a lieu **que** si le jeton
> est vérifié côté serveur (siteverify). Aucun changement de schéma ni de
> migration (voir §8). Il reste à **fournir les vraies clés** et le hostname en
> preview / production.
>
> ⚠️ **Non terminé (bloquant de production)** : la **validation juridique RGPD**
> n'est **pas** faite — voir §5.

---

## 1. Variables d'environnement

À définir dans `.env.local` (dev) et dans les variables de l'hébergeur
(preview / production) — **jamais** commitées.

| Variable | Rôle | Secret ? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL publique du projet (`https://<ref>.supabase.co`) | Non |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Clé **publiable** (anon), protégée par RLS | Non (publique par conception) |
| `SUPABASE_PROJECT_REF` | Référence du projet (documentation / CLI) | Non |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Clé de site Cloudflare Turnstile (rendue au navigateur) | Non (publique par conception) |
| `TURNSTILE_SECRET_KEY` | Secret Turnstile pour siteverify | **Oui — strictement serveur** |
| `TURNSTILE_EXPECTED_HOSTNAME` | Hostname attendu (contrôle d'origine ; imposé en prod) | Non |

> **À NE JAMAIS ajouter ici ni dans le dépôt** : clé `service_role`, mot de passe
> Supabase, `SUPABASE_DB_URL`, ou toute chaîne de connexion PostgreSQL. Le funnel
> public n'en a **pas besoin** : il n'utilise que la clé publiable + une fonction
> SQL contrôlée.

Voir [`.env.example`](../.env.example) pour le gabarit commenté.

---

## 2. Migration à appliquer

Fichier **exact** :

```
supabase/migrations/20260729120000_mandate_funnel_capture.sql
```

Elle crée, dans le schéma `public` :

- les tables `contacts`, `opportunities`, `funnel_submissions`,
  `opportunity_contacts`, `privacy_records` (conformes à
  [03-DOMAIN-MODEL.md](03-DOMAIN-MODEL.md)) ;
- les **contraintes**, **index** et un déclencheur `updated_at` ;
- l'activation de **RLS** sur toutes les tables, **sans** politique publique
  (aucun accès direct pour `anon` / `authenticated`) ;
- la fonction `submit_mandate_funnel(payload jsonb)` en **`SECURITY DEFINER`**,
  **seul** point d'entrée public, qui crée/relie **atomiquement**
  `FunnelSubmission + Contact + Opportunity + OpportunityContact + PrivacyRecord`,
  de manière **idempotente** (rejeu sûr sur `idempotency_key`).

### Comment l'appliquer

**Option A — Éditeur SQL Supabase (le plus simple).**
1. Ouvrez le projet sur `app.supabase.com` → **SQL Editor**.
2. Collez l'intégralité du fichier de migration.
3. Exécutez. La migration est transactionnelle (`begin`/`commit`).

**Option B — Supabase CLI** (sans exposer d'URL de base dans le dépôt).
```bash
supabase login
supabase link --project-ref "$SUPABASE_PROJECT_REF"
supabase db push        # applique les migrations de supabase/migrations/
```

> Ne collez **pas** d'URL de connexion PostgreSQL dans le dépôt ou la
> documentation. La CLI gère l'authentification hors dépôt.

---

## 3. Modèle de sécurité (résumé)

- **RLS activé + aucune politique** ⇒ un visiteur public **ne peut ni lire, ni
  modifier, ni supprimer** aucune donnée directement. Privilèges révoqués pour
  `anon`, `authenticated` **et** `public` (défense en profondeur).
- Le dépôt passe **uniquement** par `submit_mandate_funnel`, exécutée avec les
  droits de son propriétaire (`SECURITY DEFINER`, `search_path = public, pg_temp`,
  objets tous qualifiés) et accordée à `anon` / `authenticated`.
- La clé publiable étant publique, **on considère que la fonction peut être
  appelée directement**, sans l'interface, l'action serveur, le honeypot ni Zod.
  Elle se **défend donc elle-même** : validation de structure et de taille du
  payload (≤ 64 Ko), **bornage de tous les textes**, **validation des
  énumérations**, et valeurs de contrôle (stade, segment, statut, canaux
  autorisés, finalité, destinataires) **fixées côté serveur** — jamais issues du
  client.
- **Réponse neutre** : la fonction ne renvoie qu'un **accusé booléen**
  (`{ accepted: true }`). Aucune donnée personnelle, aucun identifiant
  réutilisable, et **l'existence préalable d'un contact n'est jamais révélée**
  (pas d'oracle d'énumération d'e-mails/téléphones).
- **Idempotence sûre** : `insert … on conflict (idempotency_key) do nothing` —
  un double-clic ou deux appels **simultanés** avec la même clé ne créent jamais
  deux dossiers et n'échouent pas.
- **Dédoublonnage conservateur** : rapprochement d'un contact existant **par
  e-mail normalisé uniquement** (identifiant fort). **Pas** de fusion sur le
  téléphone (numéros partagés en famille) ; aucune donnée d'un contact existant
  n'est écrasée ; la soumission est conservée pour une résolution humaine.
- La **soumission originale** est conservée telle quelle ; aucune suppression au
  seul motif de doublon.
- Les accès du futur back-office (lecture des dossiers par rôle/organisation)
  feront l'objet de **politiques dédiées** dans une migration ultérieure — hors
  de cette tranche.

---

## 4. Vérification

1. Renseignez les variables, relancez `npm run dev`.
2. Ouvrez `/proprietaire/analyse`, complétez le parcours, envoyez la demande.
3. Résultat attendu : l'écran de **confirmation** avec récapitulatif.
4. Dans Supabase → **Table editor**, vérifiez une nouvelle ligne dans
   `funnel_submissions` (et les objets reliés). Un second envoi avec la **même**
   clé d'idempotence ne crée **pas** de doublon.

---

## 5. Prérequis de production (bloquants)

Ces points **doivent** être traités avant une mise en production réelle — ils ne
sont **pas** résolus par cette tranche :

- ✅ **Cloudflare Turnstile** (anti-abus) : **implémenté** (voir §8). Le dépôt
  Supabase n'a lieu que si le jeton est vérifié côté serveur. Il reste, avant la
  mise en production, à **créer un widget Turnstile** (mode *Managed*, action
  `mandate_submission`) et à renseigner `NEXT_PUBLIC_TURNSTILE_SITE_KEY`,
  `TURNSTILE_SECRET_KEY` et `TURNSTILE_EXPECTED_HOSTNAME` avec de **vraies**
  clés (les clés de test sont refusées en production).
- ⛔ **Validation juridique RGPD** : la base légale est enregistrée comme
  `a_valider_juridiquement` et la formulation du consentement est **provisoire**.
  Aucune conformité n'est présumée (voir [05-OPEN-QUESTIONS.md](05-OPEN-QUESTIONS.md)).
  En particulier, le **consentement au démarchage téléphonique** devra être
  compatible avec les **règles applicables à partir du 11 août 2026** : la
  formulation actuelle doit être **revue et validée juridiquement** avant toute
  prospection téléphonique. La preuve conservée (texte de notice, version, date,
  finalité, canaux autorisés, préférence) prépare cette mise en conformité mais
  **ne l'établit pas**.
- ⛔ **Environnements séparés** (dev / preview / prod) avec des projets et
  secrets Supabase distincts.
- ⛔ **Déploiement Vercel** et URL canonique (`NEXT_PUBLIC_SITE_URL`).
- ▶️ **VSL** : renseigner `NEXT_PUBLIC_MANDATE_VSL_URL` (Vimeo/Wistia) pour
  activer le lecteur sans reconstruire la page.

---

## 6. Vérification post-déploiement (réalisée)

Contrôles effectués sur le projet distant `wmhrpweefutwldbhllhg` après application
de la migration, puis **nettoyage complet** des données de test.

**Objets déployés**
- Tables : `contacts`, `opportunities`, `funnel_submissions`,
  `opportunity_contacts`, `privacy_records` (RLS activée sur les 5).
- Fonction : `submit_mandate_funnel(payload jsonb)` — `SECURITY DEFINER`,
  `search_path = public, pg_temp`.

**Sécurité (mesurée)**
- `pg_policies` (public) : **aucune politique** → RLS = refus par défaut.
- Sonde REST anonyme sur les 5 tables : **HTTP 401 / `42501 permission denied`**
  (aucune lecture publique).
- `information_schema.role_table_grants` (anon/authenticated/PUBLIC sur les 5
  tables) : **vide** → aucun privilège direct.
- `information_schema.role_routine_grants` : `EXECUTE` accordé à `anon` **et**
  `authenticated` uniquement (PUBLIC exclu).

**Parcours réel (E2E)**
- Une soumission complète depuis `/proprietaire/analyse` (données de test
  identifiables) a créé **1** ligne dans chacune des 5 tables, avec attribution
  (UTM + `fbclid`, premier/dernier contact), `raw_answers` + `normalized_answers`,
  `processing_status = traite`, et les champs de contrôle (stade/segment/statut/
  source/canaux/responsables/destinataires) **fixés côté serveur**.
- **Idempotence** : deux appels avec la même clé → **1** soumission.
- **Dédoublonnage + neutralité** : un appel avec un e-mail déjà connu ne crée
  **pas** de contact en double et renvoie `{ accepted: true }` (l'existence
  préalable n'est jamais révélée).
- **Nettoyage** : toutes les données de test (marqueur e-mail `prodigio-e2e%`)
  supprimées ; les 5 tables sont revenues à **0 ligne**.

> La migration reste appliquée ; **seules les données de test** ont été insérées
> puis supprimées. Aucune donnée réelle n'existe encore en base.

---

## 7. Préqualification (scoring) — migration APPLIQUÉE et vérifiée

Migration **versionnée déployée** :
`supabase/migrations/20260729160000_mandate_scoring.sql` (additive au-dessus de
la capture), appliquée le 2026-07-29 sur `wmhrpweefutwldbhllhg` et enregistrée au
ledger sous la version `20260729165606`.

> **Note de versionnage.** Comme pour la capture (fichier `…120000`, ledger
> `…150515`), l'horodatage du **fichier** (`…160000`) diffère de la version
> **ledger** (`…165606`) : la version est stampée par l'outil au moment de
> l'application. Le **nom** (`mandate_scoring`) et le contenu SQL font foi ;
> l'ordre relatif (scoring après capture) est préservé. `mandate_funnel_capture`
> n'a **pas** été réappliquée.

Ce qu'elle ajoute :
- fonction `compute_mandate_scores(...)` **déterministe, `IMMUTABLE`**, miroir SQL
  de `src/modules/mandates/scoring/config.ts` (version `mandate-scoring-v1`) ;
- colonnes de scoring sur `funnel_submissions` (photographie immuable :
  `compatibility_score`, `maturity_score`, `operational_priority`,
  `public_appreciation`, `score_version`, `score_breakdown`,
  `contact_recall_preference`) et de **recommandation** sur `opportunities`
  (`recommended_priority`, `compatibility_score`, `maturity_score`,
  `score_version`) ;
- mise à jour de `submit_mandate_funnel` : les scores sont **recalculés côté
  base** à partir des réponses validées — tout score fourni dans le payload est
  **ignoré** (impossible d'imposer un score depuis le navigateur). RLS, GRANT,
  idempotence, dédoublonnage et **réponse neutre `{ accepted: true }`** inchangés.

Principes :
- **Deux scores distincts** (compatibilité propriété / maturité projet), jamais
  fusionnés ; en découlent une **priorité opérationnelle** (interne) et une
  **appréciation publique** qualitative (`fort_potentiel` / `a_confirmer` /
  `analyse_personnalisee`) — **jamais** de « non éligible » automatique.
- Le **seuil premium** (docs/05 #6) n'est pas une constante € dans l'UI : il est
  porté par la répartition de points entre bandes de valeur, **versionnée**.
- La **segmentation validée reste humaine** : `opportunities.segment` demeure
  `non_determine` ; le scoring n'est qu'une **recommandation** (docs/03 —
  « Décision de segment »).
- L'appréciation affichée au propriétaire est aussi calculée **côté serveur**
  (action Next, mêmes règles) : le navigateur ne voit **jamais** les scores
  numériques.

> Compatibilité de déploiement : la migration est **additive** (les colonnes
> utilisent `add column if not exists`, la fonction est remplacée). Elle a été
> appliquée **exactement une fois** après contrôle du schéma distant.

### 7.1 Vérification post-déploiement du scoring (réalisée)

Contrôles effectués sur `wmhrpweefutwldbhllhg` après application, puis
**nettoyage complet** des données de test (marqueur e-mail `@e2e-scoring.test`,
clés `e2e-scoring-*`).

**Contrôle préalable (avant écriture)**
- Schéma distant conforme à l'état `mandate_funnel_capture` : colonnes de scoring
  **absentes**, `compute_mandate_scores` **inexistante**, `submit_mandate_funnel`
  **sans** appel au scoring, 5 tables **à 0 ligne**. Aucune divergence bloquante.
- Miroir SQL ↔ `src/modules/mandates/scoring/config.ts` **exact** (barèmes des
  bandes de valeur, types de bien, horizon, situation de mandat ; seuils
  `compat ≥ 60` / `maturité ≥ 55` ; bornes d'appréciation `≥ 60` / `≥ 35` ;
  versions `mandate-scoring-v1` / `economic-baseline-v1`).

**Objets déployés (mesurés)**
- Fonction `compute_mandate_scores(text,text,text,text)` — `IMMUTABLE`,
  `search_path = pg_catalog, pg_temp`.
- Colonnes `funnel_submissions` : `contact_recall_preference`,
  `compatibility_score`, `maturity_score`, `operational_priority`,
  `public_appreciation`, `score_version`, `score_breakdown`.
- Colonnes `opportunities` : `recommended_priority`, `compatibility_score`,
  `maturity_score`, `score_version`.
- Contraintes CHECK : `funnel_submissions_recall_pref_check`,
  `funnel_submissions_priority_check`, `funnel_submissions_appreciation_check`,
  `opportunities_recommended_priority_check`.
- RLS toujours active sur les 5 tables, **0 politique**.

**Trois parcours E2E identifiables (scores stockés, recalculés côté base)**

| Parcours | property_type / value_band | horizon / mandat | compat | maturité | priorité interne | appréciation publique | rappel |
|---|---|---|---|---|---|---|---|
| **Fort potentiel** | villa_architecte / plus_2m | des_que_possible / mandat_simple | 100 | 100 | `rappel_prioritaire` | `fort_potentiel` | matin |
| **À confirmer** | appartement_exception / 500k_800k | six_mois / aucun_mandat | 59 | 64 | `circuit_partenaire` | `a_confirmer` | apres_midi |
| **Analyse personnalisée** | autre / accompagnement_estimation | en_reflexion / autre | 58 | 29 | `suivi_long_terme` | `analyse_personnalisee` (needs_estimation) | debut_soiree |

- Sur l'`opportunité` : `recommended_priority` + scores portés, `segment` resté
  **`non_determine`** (la segmentation validée reste humaine).

**Non-falsifiabilité (tentative de manipulation)**
- Un payload injectant `compatibility_score=1`, `maturity_score=2`,
  `operational_priority='suivi_long_terme'`, `public_appreciation='analyse_personnalisee'`,
  `score_version='HACKED-CLIENT'`, `score_breakdown={"hacked":true}` a été **entièrement
  ignoré** : la base a stocké les valeurs **recalculées** (100/100,
  `rappel_prioritaire`, `fort_potentiel`, `mandate-scoring-v1`,
  `needs_estimation=false`). Les scores fournis par le client n'ont **aucun effet**.

**Idempotence, dédoublonnage, neutralité**
- Rejeu d'une même `idempotency_key` → **1** seule soumission (aucun doublon).
- Nouvelle soumission avec un e-mail déjà connu → **contact réutilisé**
  (`resolution = contact_existant`, aucun contact en double) mais soumission et
  opportunité distinctes conservées.
- Les **5 appels** (dont manipulation et dédoublonnage) renvoient exactement
  `{ accepted: true }` — aucun score, aucune donnée, aucune existence révélée.

**Nettoyage**
- Toutes les données de test supprimées ; les 5 tables sont revenues à **0 ligne**.
  Les objets de scoring (fonctions, colonnes, migration au ledger) **persistent**.

**Contrôles de validation (locaux, dépendances verrouillées)**
- `npm run lint` ✅ · `npm run typecheck` ✅ · `npm run test:run` ✅ (**54/54**)
  · `npm run build` ✅.

### 7.2 Durcissement — `compute_mandate_scores` verrouillée (CORRIGÉ, déployé)

**Constat.** La migration de scoring révoquait `compute_mandate_scores` de
`public` avec l'intention de la garder **interne** (appelée uniquement par
`submit_mandate_funnel`). Mais l'ACL réelle (`pg_proc.proacl`) montrait que `anon`
et `authenticated` conservaient un `EXECUTE` **explicite** hérité des *default
privileges* Supabase sur les fonctions du schéma `public`, que `revoke … from
public` ne retire pas. La fonction restait donc appelable directement par le
public (divulgation du barème ; **ni lecture, ni falsification** de données —
`submit_mandate_funnel` recalcule toujours côté serveur).

**Correction déployée.** Migration additive et versionnée dédiée :
`supabase/migrations/20260729170000_restrict_compute_mandate_scores.sql`
(ledger `20260729172238`). Elle exécute uniquement, sur la signature exacte
`public.compute_mandate_scores(text, text, text, text)` :

```sql
revoke execute on function public.compute_mandate_scores(text, text, text, text) from public;
revoke execute on function public.compute_mandate_scores(text, text, text, text) from anon;
revoke execute on function public.compute_mandate_scores(text, text, text, text) from authenticated;
```

Elle **ne touche pas** `submit_mandate_funnel`, ni la RLS, ni les tables, ni la
logique de scoring, et ne modifie **aucune migration antérieure**.

**ACL de `compute_mandate_scores` — avant / après :**

| | ACL (`proacl`) |
|---|---|
| Avant | `postgres=X` · **`anon=X`** · **`authenticated=X`** · `service_role=X` |
| Après | `postgres=X` · `service_role=X` |

**Vérification effective (`has_function_privilege`) :**
- `compute_mandate_scores` exécutable par `public` / `anon` / `authenticated` :
  **false / false / false** ✅
- `submit_mandate_funnel` exécutable par `anon` / `authenticated` : **true / true**
  ✅ (inchangé — seul point d'entrée public)
- RLS active sur les 5 tables, **0 politique**, **aucun** grant direct de table
  pour `anon`/`authenticated`/`PUBLIC` ✅

**Fonctionnement préservé.** `submit_mandate_funnel` est `SECURITY DEFINER` :
elle appelle `compute_mandate_scores` avec les droits de son **propriétaire**
(qui conserve l'`EXECUTE`), donc le funnel continue de calculer et stocker les
scores. Test E2E **exécuté sous le rôle `anon`** après la correction : dépôt
`domaine_caractere` / `plus_2m` / `des_que_possible` / `aucun_mandat` →
`{ accepted: true }`, ligne créée avec `compatibility_score = 100`,
`maturity_score = 96`, `operational_priority = rappel_prioritaire`,
`public_appreciation = fort_potentiel` (scores bien recalculés côté base). Donnée
de test ensuite supprimée ; les 5 tables sont revenues à **0 ligne**.

> `service_role` (clé serveur / back-office) conserve volontairement son
> `EXECUTE` ; seuls les rôles publics `PUBLIC`/`anon`/`authenticated` sont
> concernés par le retrait.

---

## 8. Cloudflare Turnstile — anti-abus du dépôt public (APPLIQUÉ, app-layer)

Le funnel public est désormais protégé par **Cloudflare Turnstile** (mode
**Managed**). Le dépôt Supabase (`submit_mandate_funnel`) n'est exécuté **que**
si un **jeton** Turnstile a été **vérifié côté serveur**. **Aucun changement de
schéma** ni **de migration** : Turnstile est entièrement une couche applicative
(Next.js), la base reste inchangée.

### 8.1 Principe

```
Navigateur (widget Turnstile, action=mandate_submission)
  → obtient un JETON (le SEUL élément anti-abus transmis)
  → Action serveur submitMandateFunnelAction
      → siteverify (https://challenges.cloudflare.com/turnstile/v0/siteverify)
      → si et seulement si OK : RPC submit_mandate_funnel (dépôt Supabase)
```

- Le **secret** reste **strictement côté serveur** (jamais `NEXT_PUBLIC_`, jamais
  renvoyé au client).
- Le **jeton n'est jamais** stocké (Supabase / FunnelSubmission / `raw_answers`),
  **ni journalisé**, **ni** placé dans les analytics ou les erreurs client : il
  vit à part du payload et n'est utilisé que pour la vérification.
- **Rendu « interaction-only »** : le widget reste **invisible** tant que
  Cloudflare ne juge pas un challenge nécessaire (discret, premium).
- **Réinitialisation** propre du widget après échec / expiration (nouvel essai).

### 8.2 Le dépôt Supabase est refusé si…

La vérification (`verifyTurnstileToken`) échoue — et donc **aucune RPC** n'est
appelée — dans chacun de ces cas :

- jeton **absent** ;
- jeton **invalide** (`success=false`) ;
- jeton **expiré** ou **déjà utilisé** (`timeout-or-duplicate` / `token-already-spent`) ;
- **action** ≠ `mandate_submission` ;
- **hostname** ≠ `TURNSTILE_EXPECTED_HOSTNAME` (imposé **en production**) ;
- **siteverify indisponible** (timeout / erreur réseau) — message utilisateur
  **neutre** : « Nous n'avons pas pu vérifier votre demande. Veuillez réessayer
  dans quelques instants. »

Sont **intégralement préservés** : idempotence, dédoublonnage conservateur,
**réponse publique neutre** `{ accepted: true }`, **scoring serveur**, UTM /
attribution, **préférence de rappel**, RLS et permissions (§3, §6, §7).

### 8.3 Variables et garde-fou de production

| Variable | Rôle |
|---|---|
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Clé de site (publique) rendue au navigateur |
| `TURNSTILE_SECRET_KEY` | Secret serveur pour siteverify (**jamais** exposé) |
| `TURNSTILE_EXPECTED_HOSTNAME` | Hostname attendu (imposé en production) |

**Garde-fou** : en **production**, les **clés de test** Cloudflare sont
**refusées** (`isTurnstileProductionSafe`) — une clé de test ne peut jamais
accorder l'accès en prod ; le dépôt est refusé (message neutre) plutôt que
« validé » par une clé de test.

### 8.4 Clés de test officielles (dev / tests)

- Sitekey succès : `1x00000000000000000000AA` · échec : `2x00000000000000000000AB`
  · challenge forcé : `3x00000000000000000000FF`.
- Secret succès : `1x0000000000000000000000000000000AA` · échec :
  `2x0000000000000000000000000000000AA` · déjà utilisé :
  `3x0000000000000000000000000000000AA`.

### 8.5 Vérifications réalisées

- **Tests unitaires / intégration** (Vitest) : jeton valide, absent, invalide,
  expiré / déjà utilisé, mauvaise action, mauvais hostname, timeout / erreur
  réseau, **absence de RPC Supabase quand Turnstile échoue**, **RPC exécutée
  quand Turnstile réussit**, exclusion du jeton du payload, garde-fou de
  production. `lint` · `typecheck` · `test:run` · `build` : **verts**.
- **E2E local avec les clés de test officielles** contre l'endpoint **réel**
  `siteverify` : succès → `ok` ; secret d'échec → `invalid-token` ; secret
  « déjà utilisé » → `duplicate-or-expired` ; jeton absent → `missing-token`
  (sans réseau) ; action vide en mode production → `action-mismatch`.

### 8.6 Captures (étape finale)

`docs/assets/turnstile/` — desktop et mobile :

- `normal-*.png` — état normal (widget « interaction-only » invisible, mention
  discrète « Demande protégée … par Cloudflare ») ;
- `verifying-*.png` — vérification / transmission en cours (spinner) ;
- `error-*.png` — message neutre d'erreur avec **possibilité de réessayer**
  (widget réinitialisé).

> Note : la capture du **challenge interactif** Cloudflare lui-même n'a pas pu
> être produite depuis l'environnement de développement (accès navigateur à
> `challenges.cloudflare.com` bloqué : `ERR_CONNECTION_RESET`). Le challenge
> n'apparaît, en production, que lorsque Cloudflare le juge nécessaire (mode
> *interaction-only*), dans la zone réservée au-dessus de la mention de sécurité.

---

## 9. CRM interne Mandats V1 — migrations et sécurité (APPLIQUÉ)

Trois migrations **additives** déploient le CRM interne au-dessus du funnel,
**sans** modifier les migrations antérieures ni la fonction publique
`submit_mandate_funnel`. Appliquées sur `wmhrpweefutwldbhllhg` :

| Fichier | Ledger | Rôle |
|---|---|---|
| `20260730120000_crm_internal_v1.sql` | `20260730153703` | Tables CRM + colonnes additives + helpers + RLS + fonctions de mutation + org opérateur |
| `20260730160000_crm_lock_anon_execute.sql` | `20260730160843`* | Retire `EXECUTE` à `anon`/`public` sur toutes les fonctions `crm_*` |
| `20260730170000_harden_set_updated_at.sql` | `20260730…`* | Fixe un `search_path` immuable sur `set_updated_at()` |

<sub>* version ledger stampée par l'outil au moment de l'application.</sub>

**Objets créés** (schéma `public`) :
- Tables : `organizations`, `organization_memberships`, `opportunity_organizations`,
  `opportunity_assignments`, `activities`, `tasks`, `audit_events`.
- Colonnes additives sur `opportunities` : `outcome`, `outcome_reason`,
  `outcome_recorded_by/at`, `segment_decided_by/at`, `segment_decision_reason`,
  `segment_is_derogation`.
- Helpers `SECURITY DEFINER` : `crm_active_roles`, `crm_has_access`,
  `crm_has_role`, `crm_can_view_contact_details`, `crm_list_members`.
- Fonctions de mutation `SECURITY DEFINER` (revérifient le rôle + écrivent l'audit) :
  `crm_assign_opportunity`, `crm_self_assign`, `crm_change_stage`,
  `crm_log_activity`, `crm_create_task`, `crm_set_task_status`,
  `crm_decide_segment`, `crm_record_outcome`.
- Bootstrap / administration : `crm_bootstrap_first_admin`, `crm_invite_member`.
- Organisation opérateur **Prodigio** (`slug='prodigio'`) + **trigger** de
  rattachement automatique (`opportunity_organizations`) + **backfill** des
  opportunités existantes.
- Journal d'audit **immuable** (déclencheur bloquant UPDATE/DELETE).

**Modèle de sécurité (mesuré sur le projet distant, après déploiement) :**
- RLS **active** sur les **12** tables métier, **1 politique de lecture** chacune.
- `anon` : `has_table_privilege = false` (SELECT **et** INSERT) sur **toutes** les
  tables ; sonde `select` sous `role anon` → `42501 permission denied`.
- `authenticated` : **SELECT uniquement** (`INSERT/UPDATE/DELETE = false`) ; toute
  écriture passe par les fonctions `SECURITY DEFINER`.
- `anon` ne peut exécuter **aucune** fonction `crm_*` (`has_function_privilege =
  false`) ; `submit_mandate_funnel` reste exécutable par `anon` (funnel inchangé),
  `compute_mandate_scores` reste verrouillée.
- Advisors sécurité : seuls des WARN **attendus** subsistent (fonctions
  `SECURITY DEFINER` exécutables par `authenticated` — c'est **l'architecture
  d'écriture** voulue ; et `submit_mandate_funnel` exécutable par `anon` — point
  d'entrée public du funnel). `function_search_path_mutable` sur `set_updated_at`
  est **corrigé** par la 3ᵉ migration.

**Vérifications fonctionnelles (simulation de JWT côté base, transactions
annulées) :**
- Admin (membre actif) : lit les dossiers sous RLS (5 opportunités de test).
- Utilisateur authentifié **sans** membership : **0** dossier visible (RLS).
- `anon` : lecture directe → `permission denied`.
- `crm_change_stage` : admin → OK ; sans rôle → `42501` ; `anon` → `permission
  denied for function`.
- **Idempotence** : deux `crm_self_assign` → **1** seule affectation.
- **Audit immuable** : UPDATE sur `audit_events` → exception `0A000`.

**Parcours réel (E2E navigateur, données de test identifiables) :**
connexion → CRM → liste des leads → fiche → affectation → activité → prochaine
action → changement de stade. Captures desktop et mobile dans
`docs/assets/crm/` (données réelles **masquées**, données de démo clairement
identifiables `@crm-e2e.test`).

**Données préservées.** La **soumission réelle** déjà présente (1 opportunité,
1 contact, 1 soumission, 1 privacy record) est **conservée** et rattachée à
l'organisation opérateur (backfill). Seules les données de **test** créées pour
cette mission ont été supprimées. **Premier administrateur réel** créé à la
demande du propriétaire (`agence@indescale.com`, rôle `administrateur`).

Guide d'utilisation, rôles et bootstrap : [09-CRM-GUIDE.md](09-CRM-GUIDE.md).

---

## 10. RPC `submit_mandate_funnel` — retour enrichi (alerte Slack)

Migration **additive** `20260730180000_mandate_funnel_return_ids` (appliquée sur
`wmhrpweefutwldbhllhg`). `CREATE OR REPLACE` de `submit_mandate_funnel` avec un
**corps identique** à la version déployée — **seules** les deux instructions
`return` changent :

- nouvelle demande réellement enregistrée →
  `{ accepted:true, created:true, opportunity_id:<uuid> }` ;
- rejeu idempotent (même clé) → `{ accepted:true, created:false }`.

Ces champs `created` / `opportunity_id` sont destinés au **serveur uniquement**
(déclenchement d'une **alerte Slack sans doublon** — voir
[10-SLACK-ALERTS.md](10-SLACK-ALERTS.md)) : l'action Next ne les renvoie **jamais**
au navigateur. La **neutralité** publique est préservée (`created` reflète la
fraîcheur de la clé d'idempotence, jamais l'existence d'un contact ;
`opportunity_id` est un UUID qui n'ouvre aucun accès sans authentification). RLS,
GRANT (`anon`/`authenticated` conservés par `CREATE OR REPLACE`), scoring,
dédoublonnage, preuve RGPD et idempotence **inchangés**.

Vérification (transaction annulée, aucune donnée persistée) : nouvelle demande →
`created:true` + `opportunity_id` + 5 objets créés (dont rattachement org
opérateur) ; rejeu même clé → `created:false` ; `anon`/`authenticated` conservent
l'`EXECUTE`.

---

## 11. Utilisateurs, invitations, rôles & accès — V1 (APPLIQUÉ)

Deux migrations **additives** déploient la gestion des utilisateurs au-dessus du
CRM, **sans** modifier les migrations antérieures ni `submit_mandate_funnel`.
Appliquées sur `wmhrpweefutwldbhllhg` :

| Fichier | Rôle |
|---|---|
| `20260730190000_users_and_access_v1.sql` | Table `organization_invitations` + fonctions d'administration (invitations, rôles, activation) + acceptation + isolation RLS `agent_immobilier` (dossiers affectés) + extension additive des contraintes `audit_events` |
| `20260730191000_users_access_lock_anon_execute.sql` | Retire `EXECUTE` à `anon`/`public` sur les nouvelles fonctions (même correctif que `crm_lock_anon_execute`) |

**Objets créés** (schéma `public`) :
- Table `organization_invitations` (RLS active, lecture réservée aux
  administrateurs, aucune écriture directe, index unique partiel « une invitation
  active par organisation et e-mail », **aucun token brut stocké**).
- Fonctions `SECURITY DEFINER` (`search_path` figé) : `crm_create_invitation`,
  `crm_resend_invitation`, `crm_mark_invitation_sent`, `crm_revoke_invitation`,
  `crm_accept_invitation`, `crm_my_pending_invitation`, `crm_change_member_role`,
  `crm_set_member_status`, `crm_list_team`, `crm_list_invitations`, et les helpers
  d'isolation `crm_is_operator`, `crm_assigned_opportunity_ids`,
  `crm_role_is_assignable`.
- Politiques RLS de lecture **role-aware** : les rôles opérateur
  (admin/manager/setter) conservent la visibilité complète ; `agent_immobilier`
  est restreint à ses **dossiers affectés** ; `partenaire_lecture` ne voit aucun
  dossier (partage non activé en V1).
- Contraintes `audit_events` **étendues** (entité `invitation` ; événements
  `invitation_*`, `changement_role`, `activation_membre`, `desactivation_membre`).

**Sécurité (mesurée sur le projet distant, transactions annulées)** — voir le
détail dans [12-USERS-AND-ACCESS.md](12-USERS-AND-ACCESS.md) §8 :
- **Aucune régression** : l'admin réel voit toujours le dossier réel ; `anon`
  refusé ; `submit_mandate_funnel` toujours exécutable par `anon` (funnel intact).
- `anon` **ne peut exécuter aucune** fonction de gestion (`EXECUTE` = false) ;
  `authenticated` conserve l'`EXECUTE` (chaque fonction re-vérifie le rôle).
- Isolation RLS vérifiée : non-membre → 0 dossier ; `agent_immobilier` → dossiers
  affectés uniquement ; `partenaire_lecture` → 0 dossier ; mutations refusées.
- Invariants : admin seul invite ; auto-élévation / auto-désactivation impossibles ;
  **dernier administrateur actif protégé** ; désactivation = perte immédiate
  d'accès sans suppression du compte `auth.users` ; acceptation unique/idempotente.
- Advisors sécurité : seuls des **WARN attendus** (fonctions `SECURITY DEFINER`
  exécutables par `authenticated` = architecture d'écriture ; funnel public).

**Clé serveur.** Les opérations d'invitation Auth utilisent `SUPABASE_SECRET_KEY`
(clé `sb_secret_…`), **strictement serveur**. Absente de l'environnement de
travail → l'envoi d'e-mail d'invitation est **désactivé proprement** (erreur de
configuration réservée aux administrateurs ; **aucune invitation réelle envoyée**,
aucune valeur inventée). Manipulation manuelle unique restante : voir
[12-USERS-AND-ACCESS.md](12-USERS-AND-ACCESS.md) §6.

**Données préservées.** Le compte administrateur réel (`agence@indescale.com`) et
l'unique dossier propriétaire réel sont **intacts** ; **aucune** donnée de test
persistée.

---

## 12. CRM Acquéreurs V1 — migration **APPLIQUÉE**

| Fichier | Rôle |
|---|---|
| `20260803120000_buyers_crm_v1.sql` | Dossiers acquéreurs consolidés : `buyer_profiles`, `buyer_search_criteria`, `buyer_assignments` ; élargissement de `tasks`/`activities` ; RLS dédiée ; 17 fonctions `SECURITY DEFINER` ; matching versionné ; `submit_buyer_interest` étendu (retour `buyer_profile_id`) |

**Appliquée une seule fois** sur `wmhrpweefutwldbhllhg` via `apply_migration` :
nom `buyers_crm_v1`, version distante `20260816172831`, **1 occurrence**
(total : 14 migrations). **Aucune migration historique rejouée.**

**Strictement additive.** Aucune table, colonne ou donnée supprimée. Seules
modifications d'objets existants (toutes des élargissements) :

- `tasks.opportunity_id` / `activities.opportunity_id` deviennent **nullable**,
  avec `buyer_profile_id` et une contrainte « exactement un rattachement ».
  Toutes les lignes existantes portent `opportunity_id` : **aucune donnée
  invalidée** (vérifié : 10 activités et 0 tâche préexistantes intactes).
- Contraintes `audit_events` **étendues** (sur-ensemble strict).
- `buyer_interests` reçoit `buyer_profile_id`.
- Politiques RLS `tasks`/`activities` réécrites en **préservant à l'identique**
  la branche mandat (empreinte `aea0beab…` inchangée avant/après).
- `submit_buyer_interest` remplacée : comportement public inchangé, ajout du
  rattachement au dossier et du champ serveur `buyer_profile_id`.

### Baseline avant application (agrégats, aucune PII)

`contacts` 2 · `privacy_records` 2 · `audit_events` 60 · `opportunities` 2 ·
`funnel_submissions` 2 · `estimation_appointments` 7 · `activities` 10 ·
`tasks` 0 · `properties` 0 · `buyer_interests` 0. Backfill = **no-op**.

> ⚠️ **Correction d'un rapport antérieur.** Une note de session avait indiqué que
> « toutes les tables sont vides ». C'était **faux** : cette affirmation reposait
> sur les statistiques du planificateur renvoyées par `list_tables`
> (`reltuples`), non sur un `COUNT(*)`. La base distante **contient des données
> réelles** (voir baseline ci-dessus). Seules les **nouvelles** tables du CRM
> Acquéreurs étaient — et sont — vides.

### Contrôles post-application

`anon`/`PUBLIC` sans `EXECUTE` sur les **17** fonctions · **0** privilège table
direct · RLS active sur les 6 tables · `search_path` figé **17/17** · trigger
`audit_events_immutable` présent · `buyer_profiles_contact_unique` présente ·
`tasks_owner_exactly_one` + `activities_owner_exactly_one` présentes ·
`submit_mandate_funnel` et `submit_buyer_interest` toujours ouverts à `anon` ·
advisors Supabase : **0 ERROR**, uniquement des `WARN` attendus.

Recette contrôlée sur données fictives en transaction annulée, et **retour à la
baseline vérifié** : voir [20-CRM-ACQUEREURS.md](20-CRM-ACQUEREURS.md) §9.

### Écarts constatés

1. **Commentaires non transmis** dans le corps déployé de 9 fonctions
   (condensés lors de la composition de l'appel d'application). Sémantiques
   **prouvées identiques** — empreintes égales après retrait des commentaires
   des deux côtés. Le fichier versionné reste la référence.
2. **Dérive préexistante** : `crm_buyer_interest_set_status` (migration
   `20260802…`) affiche `'interet introuvable'` au lieu de
   `'intérêt introuvable'`. Cosmétique, antérieure à cette PR, non corrigée
   (corriger = rejouer une migration historique).
3. **Observation préexistante** : `crm_can_decide` et
   `crm_can_report_estimation` restent exécutables par `anon` (héritage
   `estimation_to_mandate_v1`) ; elles ne renvoient qu'un booléen `false` pour
   `anon`. Aucune fonction du CRM Acquéreurs n'est concernée.

Détail fonctionnel : [20-CRM-ACQUEREURS.md](20-CRM-ACQUEREURS.md).

---

## 13. CRM Acquéreurs — durcissement de la surface EXECUTE (APPLIQUÉ)

| Fichier | Rôle |
|---|---|
| `20260817120000_buyers_crm_restrict_internal_execute.sql` | Retire `EXECUTE` à `public`/`anon`/`authenticated` sur les trois **helpers internes** du CRM Acquéreurs |

**Appliquée une seule fois** sur `wmhrpweefutwldbhllhg` : nom
`buyers_crm_restrict_internal_execute`, version distante `20260817181644`,
**1 occurrence** (total : 15 migrations). **Aucune migration précédente
rejouée**, `20260803120000_buyers_crm_v1.sql` **non modifiée**, aucune donnée
métier touchée.

Fonctions durcies : `buyer_attach_interest(uuid)`, `buyer_band_bounds(text)`,
`crm_buyer_can_operate(uuid)`.

| Fonction | `anon` avant → après | `authenticated` avant → après | `service_role` |
|---|:--:|:--:|:--:|
| `buyer_attach_interest` | false → false | **true → false** | true (conservé) |
| `buyer_band_bounds` | false → false | **true → false** | true (conservé) |
| `crm_buyer_can_operate` | false → false | **true → false** | true (conservé) |
| `crm_buyer_profile_access` | false → false | true → **true** (requis par RLS) | true |
| `submit_buyer_interest` | true → **true** | true → true | true |

Les 13 actions CRM restent exécutables par `authenticated` (13/13).

**Motif.** `buyer_attach_interest` était exposée via les `ALTER DEFAULT
PRIVILEGES` de Supabase (la révocation d'origine ne portait que sur
`public, anon`) ; les deux autres via un `grant` explicite inutile. Ce sont des
helpers internes avec effets de bord, appelés uniquement depuis des fonctions
`SECURITY DEFINER`.

**`crm_buyer_profile_access` volontairement préservée** : seul helper invoqué
directement par les politiques RLS, dont l'expression est évaluée avec les
privilèges du rôle appelant. Un test contrefactuel confirme que la révoquer
casserait la lecture autorisée.

**Convention retenue pour les migrations futures** : `REVOKE ALL` (`public`,
`anon`, `authenticated`) puis `GRANT EXECUTE` explicite aux seuls rôles
nécessaires. Les `ALTER DEFAULT PRIVILEGES` du projet ne sont pas modifiés.

Preuves et non-régression : voir
[20-CRM-ACQUEREURS.md](20-CRM-ACQUEREURS.md) § surface EXECUTE.

---

## 13. Migration Communications V1 (`20260818120000_communications_v1`)

**Strictement additive.** Ne supprime aucune table, colonne, contrainte,
politique ni fonction. Ne modifie aucune migration historique.

### Ce qu'elle crée

Six tables : `communication_templates`, `communication_messages`,
`communication_outbox`, `communication_suppressions`,
`communication_automations`, `communication_automation_runs` — toutes avec RLS
active, `select` réservé à `authenticated` sous politique, et **aucun** droit
pour `anon`.

Vingt-et-une fonctions `SECURITY DEFINER` à `search_path` figé : quatorze
actions CRM (`crm_comm_*`), sept helpers internes (`comm_*`, dont trois
fonctions de déclencheur), plus le helper de politique RLS
`comm_message_access`.

Trois déclencheurs, qui écrivent l'événement **dans la même transaction** que
l'écriture métier : `comm_funnel_submission_enqueue`,
`comm_buyer_interest_enqueue`, `comm_estimation_appointment_enqueue`.

### Ce qu'elle modifie sur l'existant

| Objet | Modification | Nature |
|---|---|---|
| `privacy_records` | Ajout de `opportunity_id` et `buyer_profile_id` (nullables) | **Additive** — aucune colonne existante touchée |
| `audit_events` | CHECK `entity_type` et `event_type` **étendus** | **Additive** — aucune valeur retirée |

Vérifié localement par empreintes, sur une base rejouant toutes les migrations :
les politiques préexistantes (`c504a754…`) et les fonctions préexistantes
(`f84a0b6c…`) sont **strictement identiques** avant et après la migration.

### Application

⚠️ **Ne pas exécuter automatiquement.** Appliquer **une seule fois** via l'outil
officiel Supabase, sans réécrire le fichier au moment de l'application.

### Après application

Aucun envoi n'est possible : les six modèles sont amorcés en **`brouillon`**, et
la politique refuse tout modèle non actif. L'interrupteur
`COMMUNICATIONS_DISPATCH_ENABLED` doit valoir **exactement** `true` pour qu'un
envoi réel ait lieu — il n'est pas renseigné.

Variables à créer manuellement dans Vercel (aucune n'est requise pour que
l'application fonctionne) : voir [21-COMMUNICATIONS.md](21-COMMUNICATIONS.md) §12.

---

## 14. Pilotage pub — étape 1 (`20261112150000_pilotage_conditions_lots_et_couts_fixes`) — **APPLIQUÉE le 22/11/2026**

Détail fonctionnel : [33-PILOTAGE-PUB.md](33-PILOTAGE-PUB.md).

### Ce qu'elle crée

- Quatre tables, **RLS active**, lecture réservée à l'administrateur
  (`crm_has_role('administrateur')`), droits par défaut retirés à `anon` et
  `authenticated`, aucune écriture directe : `pilotage_conditions`,
  `pilotage_lots`, `pilotage_lot_versions`, `pilotage_couts_fixes`.
- Quatre fonctions d'écriture `SECURITY DEFINER` (`search_path` figé,
  administrateur seul, audit sans montant), `EXECUTE` refusé à `public` et
  `anon` : `crm_pilotage_enregistrer_conditions`, `crm_pilotage_enregistrer_lot`,
  `crm_pilotage_saisir_cout_fixe`, `crm_pilotage_annuler_cout_fixe`.
- Deux fonctions de déclencheur (`pilotage_ligne_immuable`,
  `pilotage_cout_fixe_garde`), exécutables par **aucun** client : aucune ligne
  ne se modifie ni ne s'efface, sauf l'annulation d'un coût, une fois.

### Ce qu'elle modifie sur l'existant

| Objet | Modification | Nature |
|---|---|---|
| `audit_events` | CHECK `entity_type` (18 → 21 valeurs) et `event_type` (84 → 89) **réécrits en entier** | **Additive** — aucune valeur retirée (test `src/modules/crm/audit-contraintes.test.ts`) |

**Aucune donnée insérée.** Vérifié localement par empreintes, sur une base
rejouant toutes les migrations : politiques, fonctions, contraintes (hors les
deux listes d'audit), droits de table et déclencheurs **préexistants
strictement identiques** avant et après. Rejouée deux fois de suite : sans
erreur.

### Application

Une seule fois, par l'outil officiel Supabase ou l'éditeur SQL (le fichier est
transactionnel : `begin` / `commit`). Tant qu'elle n'est pas appliquée, les
pages `/crm/pilotage/donnees` affichent « Pas encore installé ».

⚠️ Les aperçus Vercel utilisent la base de production : une fois la migration
appliquée, tout ce qui est saisi depuis un aperçu est **réel**.

### Contrôles après application

```sql
-- Quatre tables, RLS active.
select tablename, rowsecurity from pg_tables
 where schemaname = 'public' and tablename like 'pilotage_%' order by 1;

-- Aucun droit pour anon, aucune écriture directe pour authenticated.
select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type)
  from information_schema.role_table_grants
 where table_schema = 'public' and table_name like 'pilotage_%'
   and grantee in ('anon', 'authenticated')
 group by 1, 2 order by 1, 2;
-- attendu : authenticated | SELECT, sur les quatre tables ; aucune ligne anon.

-- Fonctions : anon ne peut rien exécuter.
select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as authentifie
  from pg_proc p where p.proname like '%pilotage%' order by 1;
-- attendu : anon = false partout ; authentifie = true pour les quatre crm_pilotage_*.

-- Listes d'audit élargies.
select conname, (select count(*) from regexp_matches(pg_get_constraintdef(oid), '''([a-z_]+)''', 'g'))
  from pg_constraint where conname in ('audit_events_event_type_check', 'audit_events_entity_type_check');
-- attendu : 89 et 21.
```

### Résultat de l'application (22/11/2026)

Appliquée en production dans l'éditeur SQL de Supabase, avec l'accord de
Victor. Relevés faits sur place ce jour-là (non revérifiables depuis le dépôt) :

- **Avant** : listes d'audit à 18 et 84 valeurs ; aucune ligne du journal hors
  de ces listes.
- **Après**, contrôles ci-dessus conformes : quatre tables en RLS ; `SELECT`
  seul pour `authenticated`, rien pour `anon` ; les quatre fonctions
  `crm_pilotage_*` fermées à `anon` et ouvertes à `authenticated` ; les deux
  fonctions de déclencheur fermées ; 21 et 89 valeurs ; quatre déclencheurs
  actifs, quatre politiques.
- Valeurs de départ saisies ensuite par les formulaires de
  `/crm/pilotage/donnees` (date d'effet 12/11/2026) ; le contrôle du calcul
  donne le même total que le cockpit précédent. Aucune de ces valeurs n'est
  recopiée dans le dépôt.

> Ces contrôles valent **juste après l'étape 1**. Une fois l'étape 2 appliquée
> (§ 15), le motif `pilotage_%` trouve dix tables et plus de fonctions, et les
> listes d'audit comptent 91 et 22.

## 15. Pilotage pub — étape 2 (`20261112170000_pilotage_lecture_meta`) — **APPLIQUÉE le 22/11/2026**

Détail fonctionnel : [33-PILOTAGE-PUB.md](33-PILOTAGE-PUB.md) § 7. À appliquer
**après** celle de l'étape 1 (§ 14).

### Ce qu'elle crée

- Six tables, **RLS active**, lecture réservée à l'administrateur, droits par
  défaut retirés à `anon` et `authenticated`, aucune écriture directe :
  `pilotage_meta_synchros` (journal des lectures, figé une fois clos),
  `pilotage_meta_controles`, `pilotage_meta_insights`, `pilotage_meta_pubs`,
  `pilotage_meta_couverture`, `pilotage_meta_regles`.
- Cinq fonctions d'écriture des chiffres Meta, `SECURITY DEFINER`,
  `search_path` figé, exécutables par le **seul rôle de service** (la lecture
  du matin et le bouton, côté serveur) : `crm_pilotage_meta_synchro_demarrer`,
  `crm_pilotage_meta_remplacer_tranche`, `crm_pilotage_meta_enregistrer_pubs`,
  `crm_pilotage_meta_remplacer_couverture`, `crm_pilotage_meta_synchro_terminer`.
- Deux fonctions de règles, administrateur seul, auditées sans contenu :
  `crm_pilotage_meta_ajouter_regle`, `crm_pilotage_meta_retirer_regle` ; une
  lecture des totaux sous la RLS de l'appelant (`SECURITY INVOKER`) :
  `crm_pilotage_meta_totaux`.
- Trois fonctions de déclencheur (`pilotage_meta_synchro_garde`,
  `pilotage_meta_regle_garde`, `pilotage_buyer_interest_meta_ad_id`) et une
  extraction (`pilotage_extraire_meta_ad_id`), fermées à `anon` et
  `authenticated`.

### Ce qu'elle modifie sur l'existant

| Objet | Modification | Nature |
|---|---|---|
| `audit_events` | CHECK `entity_type` (21 → 22 valeurs) et `event_type` (89 → 91) **réécrits en entier** | **Additive** — aucune valeur retirée |
| `buyer_interests` | Colonne `meta_ad_id` (vide par défaut) + index partiel | **Additive** |
| `buyer_interests` | Déclencheur `buyer_interests_meta_ad_id` **avant insertion** : pose l'identifiant de pub, **avale toute erreur** (un dépôt n'échoue jamais à cause de lui), n'écrase jamais une valeur | **Additive** |
| `buyer_interests` | **Remplissage** de `meta_ad_id` sur les anciennes lignes **où il est vide** et où un identifiant se lit — demandé par le brief, « en ajoutant sans rien écraser ». Le déclencheur de date de mise à jour est suspendu le temps de ce remplissage, dans la transaction : aucune demande ne paraît modifiée aujourd'hui | Ajout de valeurs dans une colonne **neuve** ; aucune autre colonne touchée |

Deux protections, dans la migration elle-même :

- **Attente bornée** : `lock_timeout` de 2 s. Si un verrou n'est pas obtenu à
  temps, elle s'arrête (rien n'est modifié) au lieu de faire patienter les
  dépôts du formulaire derrière elle. Il suffit alors de la relancer.
- **Aucun autre déclencheur de mise à jour** sur `buyer_interests` que la date
  de mise à jour : sinon (un webhook posé à la main, par exemple), le
  remplissage pourrait envoyer une alerte par ligne — elle s'arrête, sans rien
  avoir modifié, et le dit.

**Aucune donnée de test, aucune valeur du compte publicitaire.** Vérifié
localement sur une base rejouant les 66 migrations : politiques, fonctions,
contraintes (hors les deux listes d'audit), droits, colonnes et déclencheurs
**préexistants strictement identiques** avant et après ; rejouée deux fois de
suite, sans erreur et sans différence ; la garde arrête bien la migration
devant un déclencheur inconnu. Recette : `scripts/pilotage-meta.sql`.

### Application

Une seule fois, par l'outil officiel Supabase ou l'éditeur SQL (fichier
transactionnel : `begin` / `commit`). De préférence à un moment calme. Tant
qu'elle n'est pas appliquée, l'écran `/crm/pilotage/meta` affiche « Pas encore
installé ».

### Contrôles après application

```sql
-- Six tables Meta, RLS active.
select tablename, rowsecurity from pg_tables
 where schemaname = 'public' and tablename like 'pilotage_meta_%' order by 1;

-- Écriture des chiffres : rôle de service seul.
select p.proname,
       has_function_privilege('anon', p.oid, 'execute') as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as authentifie,
       has_function_privilege('service_role', p.oid, 'execute') as service
  from pg_proc p where p.proname like '%pilotage_meta%' order by 1;
-- attendu : anon = false partout ; authentifie = true seulement pour
-- ajouter_regle, retirer_regle et totaux ; service = true pour les cinq
-- fonctions de la lecture (demarrer, remplacer_tranche, enregistrer_pubs,
-- remplacer_couverture, terminer).

-- Le déclencheur de date de mise à jour est bien réactivé.
select tgname, tgenabled from pg_trigger
 where tgrelid = 'public.buyer_interests'::regclass and not tgisinternal order by 1;
-- attendu : buyer_interests_meta_ad_id, buyer_interests_set_updated_at et
-- comm_buyer_interest_enqueue, tous à « O » (actifs).

-- Combien de demandes ont retrouvé leur pub (un nombre, aucune donnée).
select count(*) filter (where meta_ad_id is not null) as avec_pub, count(*) as demandes
  from public.buyer_interests;

-- Listes d'audit élargies.
select conname, (select count(*) from regexp_matches(pg_get_constraintdef(oid), '''([a-z_]+)''', 'g'))
  from pg_constraint where conname in ('audit_events_event_type_check', 'audit_events_entity_type_check');
-- attendu : 91 et 22.
```

### Résultat de l'application (22/11/2026)

Appliquée en production dans l'éditeur SQL de Supabase, après l'étape 1 et
avec l'accord de Victor, le fichier relu en entier avant. Relevés faits sur
place (non revérifiables depuis le dépôt) :

- **Avant** : listes d'audit à 21 et 89 valeurs ; PostgreSQL 17.6 (la recette
  locale tourne sur 16) ; sur `buyer_interests`, seulement
  `buyer_interests_set_updated_at` (avant mise à jour) et
  `comm_buyer_interest_enqueue` (après insertion) ; aucune transaction ouverte.
- **Après**, contrôles ci-dessus conformes : six tables en RLS ; `anon` fermé
  partout ; `authenticated` ouvert seulement à `ajouter_regle`,
  `retirer_regle` et `totaux` ; le rôle de service ouvert aux cinq fonctions de
  la lecture ; les trois déclencheurs de `buyer_interests` actifs ; **465
  demandes sur 514** ont retrouvé leur pub (`meta_ad_id`) ; 22 et 91 valeurs.
  Le site et le CRM fonctionnent.
- Variables posées par Victor dans Vercel le même jour :
  `META_ADS_READ_TOKEN` et `META_AD_ACCOUNT_ID` (Production et Preview),
  `CRON_SECRET` (Production seulement). Constaté le soir : elles sont en type
  « Config » et non « Secret » — à repasser en « Secret », sans effet sur le
  fonctionnement.
- Première lecture, le soir même : statistiques, contrôle et pubs enregistrés
  (totaux par campagne identiques au cockpit précédent, contrôle sans écart),
  puis **« Échec » à l'écriture de la couverture** — corrigé par la migration
  du § 16.

Rejouée localement dans l'ordre de la production (la migration du 19/11
d'abord, puis celles du 12/11) : sans erreur, mêmes listes d'audit.

## 16. Pilotage pub — correctif de la couverture (`20261122200000_pilotage_couverture_safeupdate`) — **APPLIQUÉE le 22/11/2026**

Détail : [33-PILOTAGE-PUB.md](33-PILOTAGE-PUB.md) § 7.8.

### Pourquoi

En production, Supabase charge l'extension **`safeupdate`** pour toute requête
passée par l'API (`session_preload_libraries` du rôle `authenticator`) : un
`DELETE` ou un `UPDATE` **sans `WHERE`** y est refusé (`21000`), y compris à
l'intérieur d'une fonction `SECURITY DEFINER`. La fonction
`crm_pilotage_meta_remplacer_couverture` vidait la table de couverture par un
`delete` sans `WHERE` : la première lecture Meta, le 22/11/2026, s'est arrêtée
là. Une base locale ne charge pas `safeupdate` : la recette ne pouvait pas le
voir.

### Ce qu'elle change

| Objet | Modification | Nature |
|---|---|---|
| `crm_pilotage_meta_remplacer_couverture(uuid, jsonb)` | `create or replace` : le même corps, avec `where true` sur le `delete` (tout remplacer, exprès) | Remplacement d'une fonction de l'étape 2 — même signature, même `SECURITY DEFINER`, même `search_path`, mêmes droits (rôle de service seul, rappelés) |

**Aucune table, aucune colonne, aucune donnée touchée.** Rejouable. Attente de
verrou bornée à 2 s, comme l'étape 2.

### Avant d'appliquer (lecture seule)

```sql
-- La version en place vide la table sans WHERE.
select position('delete from public.pilotage_meta_couverture;' in prosrc) > 0 as ancienne_version
  from pg_proc where proname = 'crm_pilotage_meta_remplacer_couverture';
-- attendu : true

-- La règle qui l'a refusée.
select rolname, rolconfig from pg_roles where rolname = 'authenticator';
-- attendu : session_preload_libraries contient safeupdate
```

### Contrôles après application

```sql
select position('where true' in prosrc) > 0 as corrigee,
       prosecdef as security_definer,
       has_function_privilege('anon', oid, 'execute') as anon,
       has_function_privilege('authenticated', oid, 'execute') as authentifie,
       has_function_privilege('service_role', oid, 'execute') as service
  from pg_proc where proname = 'crm_pilotage_meta_remplacer_couverture';
-- attendu : true, true, false, false, true
```

Puis, dans l'application : Pilotage pub → Meta Ads → **Lire Meta maintenant**.
La lecture doit finir « Réussie », couverture relue ; en base, une ligne de
couverture par période proposée (et par bien rattaché) :

```sql
select periode, count(*) from public.pilotage_meta_couverture group by 1 order by 1;
```

### Résultat de l'application (22/11/2026, vers 20 h 40)

Appliquée en production dans l'éditeur SQL de Supabase, avec l'accord écrit de
Victor : le fichier lancé est celui de la PR #81 (empreinte SHA-256 vérifiée
avant de lancer). Relevés faits sur place (non revérifiables depuis le dépôt) :

- **Avant** : l'ancienne version en place (`delete` sans `WHERE`),
  `safeupdate` présent sur `authenticator`, aucune lecture en cours, aucune
  ligne de couverture.
- **Après**, contrôle ci-dessus conforme : `true, true, false, false, true` ;
  une seule fonction de ce nom.
- **Lecture relancée** au bouton : « Réussie », couverture relue — une ligne
  par période proposée pour le total et pour chaque bien ayant des pubs sur la
  période (27 lignes, aucune sans valeur). Couvertures, impressions et dépense
  du portefeuille recoupées avec le cockpit précédent, relu chez Meta dans la
  foulée : identiques.

### Vérification locale

- `src/modules/crm/sans-where.test.ts` relit **toutes** les fonctions des
  migrations (leur dernière version) et refuse tout `DELETE` ou `UPDATE` sans
  `WHERE` à son niveau. Le 22/11/2026, une seule fonction du dépôt était en
  faute : celle-ci. Recoupé sur les 188 fonctions `plpgsql`/`sql` installées
  par le rejeu.
- `safeupdate` n'est pas empaqueté pour Ubuntu, et sa source (sur GitHub) est
  hors d'atteinte de l'environnement de développement : la règle a été
  **émulée** localement (même refus, au même moment : à l'analyse de chaque
  requête, fonctions comprises). Avec elle : la lecture échouait comme en
  production avant le correctif (`21000: DELETE requires a WHERE clause`) et
  passe après ; les deux recettes passent.
- Avec la vraie extension installée :
  `PGOPTIONS='-c session_preload_libraries=safeupdate' psql -d prodigio -f scripts/pilotage-meta.sql`.


---

## 17. Pilotage pub — étape 3b, les chiffres du CRM (`20261123170000_pilotage_crm_agregats`) — **APPLIQUÉE le 28/11/2026**

Détail : [33-PILOTAGE-PUB.md](33-PILOTAGE-PUB.md) § 9. Sur une base où elle
manque, la section « Le CRM » de la page Pilotage affiche « les chiffres du CRM
attendent l'installation de la migration du 23/11/2026 » ; le reste de la page
s'affiche.

### Ce qu'elle crée

| Objet | Rôle |
|---|---|
| `crm_pilotage_crm_demandes_resolues(date, date)` | Les demandes de la période, résolues (bien, personne, jour de Paris, pub ou campagne, provenance) ; base des trois suivantes. |
| `crm_pilotage_crm_par_jour(date, date)` | Les demandes reçues par bien et par jour (graphique). |
| `crm_pilotage_crm_cohorte(date, date)` | Par bien et au total : demandes, personnes, étapes (aujourd'hui, atteintes), qualification, visites, offres, provenance, responsables, rattachement aux pubs. |
| `crm_pilotage_crm_par_pub(date, date)` | Par bien et par pub (ou campagne, ou non rattachée) : demandes, personnes, qualifiées, visites, dont faites, offres. |
| `crm_pilotage_crm_debuts()` | Le jour de la première demande reçue, par bien et au total (« mêmes jours »). |

Toutes : `plpgsql`, `stable`, **`security invoker`** (la RLS de l'appelant
s'applique), `search_path` fixé, contrôle du rôle **administrateur** en
première ligne (`crm_has_role` : `crm_require_role` n'est pas exécutable par
un client) ; `execute` retiré à `public` et à `anon`, accordé à
`authenticated`.

**Ce qu'elles rendent.** Les quatre que lit la page (`par_jour`, `cohorte`,
`par_pub`, `debuts`) ne rendent **que des comptes**. La cinquième,
`crm_pilotage_crm_demandes_resolues`, leur sert de base et rend **une ligne
par demande**, faite d'identifiants seulement : demande, bien, personne, jour,
pub ou campagne, provenance (`utm_source`). Aucun champ personnel (ni nom, ni
téléphone, ni e-mail, ni adresse de formulaire), administrateur seulement ; la
page ne l'appelle pas. L'en-tête de la migration les résume trop vite en
« elles ne rendent que des comptes » : c'est ce paragraphe qui fait foi.

### Ce qu'elle modifie sur l'existant

**Rien.** Aucune table, aucune colonne, aucune donnée, aucune fonction
existante remplacée ; aucune écriture (`safeupdate` n'a rien à refuser).
`meta_ad_id` n'est pas réécrit. Rejouable ; attente de verrou bornée à 2 s.

### Avant d'appliquer (lecture seule)

```sql
-- Aucune des cinq fonctions n'existe encore.
select count(*) from pg_proc
 where pronamespace = 'public'::regnamespace and proname like 'crm\_pilotage\_crm\_%';
-- attendu : 0

-- Les deux fonctions qu'elles appellent sont en place et exécutables par un client connecté.
select proname, has_function_privilege('authenticated', oid, 'execute') as authentifie
  from pg_proc
 where pronamespace = 'public'::regnamespace and proname in ('crm_has_role', 'crm_etape_v2')
 order by 1;
-- attendu : crm_etape_v2 | true ; crm_has_role | true
```

### Contrôles après application

```sql
select p.proname,
       pg_get_function_identity_arguments(p.oid) as arguments,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as authentifie
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname like 'crm\_pilotage\_crm\_%'
 order by 1;
-- attendu : 5 lignes — cohorte, debuts, demandes_resolues, par_jour, par_pub ;
--           security_definer = false, anon = false, authentifie = true

-- Sans administrateur connecté (l'éditeur SQL n'en a pas), l'appel est refusé.
select * from public.crm_pilotage_crm_debuts();
-- attendu : ERREUR « pilotage réservé aux administrateurs »
```

Puis, sur la page Pilotage (aperçu de la branche, ou production après la
fusion) : la section « Le CRM » affiche ses chiffres. La recette les compare,
bloc par bloc, à `scripts/pilotage-crm-controles.sql` (une requête en lecture
seule, comptes seulement ; correspondance des blocs : docs/33 § 9.4).

Retour arrière, s'il le fallait et avec l'accord de Victor : supprimer les cinq
fonctions ; aucune donnée n'en dépend, et la page revient à « attendent
l'installation ».

### Vérification locale

- Rejeu des 69 migrations sur une base vierge ; migration appliquée deux fois
  de suite sans erreur.
- `scripts/pilotage-crm.sql` : **RECETTE RÉUSSIE**, avec et sans la règle
  `safeupdate` émulée ; la requête de contrôle y donne exactement les
  chiffres de la page.
- Sur dix fois le volume du CRM de novembre 2026 (fictif) : 2,5 secondes au
  plus par fonction ; mêmes chiffres que la requête de contrôle, sur
  plusieurs périodes.
- Révision du 28/11/2026, avant toute application : l'étape atteinte se lit
  dans tout événement de la personne (`old_value` comme `new_value`, quel que
  soit le type), pour compter les offres et résultats écrits par les
  formulaires de la fiche (PR #85). Relevé par la session de l'iMac.

### Résultat de l'application (28/11/2026)

Appliquée en production par la session de l'iMac, dans l'éditeur SQL de
Supabase, avec l'accord écrit de Victor (« Oui, les deux », le 28/11/2026 vers
9 h 30, pour cette migration et celle du § 18) ; empreinte vérifiée dans
l'éditeur avant chaque lancement. Relevés faits sur place (non revérifiables
depuis le dépôt ; aucun chiffre du CRM n'est écrit ici) :

- **Avant** : rien n'avait bougé depuis le 23/11 (aucune fonction
  `crm_pilotage_crm_%`, aucune migration nouvelle sur `main`).
- **Vers 9 h 33** : la version du 23/11 (empreinte `da62349d…`), le message
  annonçant la révision n'étant pas encore arrivé ; contrôles conformes.
- **Vers 9 h 40** : la version révisée (empreinte `2f9077f6…`, celle du
  dépôt), installée par-dessus après relecture du différentiel. Contrôles
  conformes : cinq fonctions, `security_definer = false`, `anon = false`,
  `authenticated = true` ; `crm_pilotage_crm_debuts()` refusée dans l'éditeur
  (« pilotage réservé aux administrateurs ») ; les cinq définitions en base
  sont identiques au fichier, au caractère près.
- **Recette** (aperçu de la branche, requête de contrôle lancée dans la même
  minute) : conforme sur tous les blocs, vue générale et onglet de chacun des
  trois biens, sur toute la période et sur des dates au choix (01/11 au
  15/11/2026, graphique compris) ; « aucune offre saisie » et « — », jamais
  0 € ; les demandes des Airelles retrouvent leurs pubs ; coûts cohérents
  avec la pub HT de la page ; la révision ne change aucun chiffre du jour.
  Page complète en 2,4 à 3,9 s sur toute la période (limite de 8 s). Non
  vérifiés : téléphone, thème sombre, autres périodes proposées.
- **Remarques pour la suite** (docs/05, n° 44 et 45) : des pubs homonymes
  d'un même bien donnent deux lignes de même libellé dans « pub par pub » ;
  le taux de passage compare deux groupes différents et peut dépasser
  100 %.

---

## 18. Fiche acquéreur — offre, résultat, réouverture (`20261123200000_formulaires_acquereur_neuf_etapes`) — **APPLIQUÉE le 28/11/2026**

Détail : [20-CRM-ACQUEREURS.md](20-CRM-ACQUEREURS.md), « Actions métier de la
fiche ». Indépendante du pilotage pub (§ 17) : l'ordre des deux est
indifférent.

### Pourquoi

Le 12/10/2026, `20261012170000_pipeline_acquereur_huit_colonnes` a réécrit le
corps de `crm_buyer_record_offer`, `crm_buyer_record_outcome` et
`crm_buyer_reopen` vers les clés du pipeline à huit colonnes (`offre`,
`gagne`, `perdu`, `visite`). Le pipeline compte neuf étapes depuis le
10/11/2026, sans aucune de ces clés : la contrainte
`buyer_profiles_pipeline_stage_check` refuse chaque appel (`23514`). Les
formulaires « Offre », « Résultat commercial » et « Rouvrir » de la fiche
acquéreur échouent donc tous. Constaté le 23/11/2026 : en production pour
l'offre (relevé de la session de l'iMac), sur une base locale pour les trois.

### Ce qu'elle change

| Objet | Modification |
|---|---|
| `crm_buyer_record_offer(uuid, uuid, bigint, text)` | Le dossier passe en `offre_en_cours` (au lieu de `offre`) ; le journal de l'offre dit l'étape d'arrivée. |
| `crm_buyer_record_outcome(uuid, text, text)` | `perdu` → `pas_interesse` ; `gagne` → **étape inchangée** (le résultat est noté sur la fiche). |
| `crm_buyer_reopen(uuid, text)` | Le dossier repart en `a_rappeler` (au lieu de `visite`). |

Règle décidée par Victor le 23/11/2026. Le reste de chaque fonction est
inchangé : mêmes signatures, mêmes contrôles (`SECURITY DEFINER`,
`search_path` fixé, rôles), mêmes écritures et même journal. Droits rappelés :
`authenticated` et `service_role`, jamais `anon`. **Aucune table, aucune
colonne, aucune donnée touchée.** Rejouable ; attente de verrou bornée à 2 s.

### Avant d'appliquer (lecture seule)

```sql
-- Les trois versions en place écrivent des étapes que le pipeline refuse.
select proname,
       prosrc like '%''offre''%' or prosrc like '%''gagne'' else ''perdu''%' or prosrc like '%''visite''%' as ancienne_version
  from pg_proc
 where pronamespace = 'public'::regnamespace
   and proname in ('crm_buyer_record_offer', 'crm_buyer_record_outcome', 'crm_buyer_reopen')
 order by 1;
-- attendu : trois lignes, ancienne_version = true
```

### Contrôles après application

```sql
select proname,
       prosecdef as security_definer,
       has_function_privilege('anon', oid, 'execute') as anon,
       has_function_privilege('authenticated', oid, 'execute') as authentifie,
       has_function_privilege('service_role', oid, 'execute') as service
  from pg_proc
 where pronamespace = 'public'::regnamespace
   and proname in ('crm_buyer_record_offer', 'crm_buyer_record_outcome', 'crm_buyer_reopen')
 order by 1;
-- attendu : trois lignes, true, false, true, true

-- Plus aucune fonction acquéreur n'écrit une étape hors des neuf.
select p.proname, m[1] as etape
  from pg_proc p
  cross join lateral regexp_matches(p.prosrc, 'pipeline_stage\s*=\s*''([a-z_]+)''', 'g') as m
 where p.pronamespace = 'public'::regnamespace
   and p.proname like 'crm\_buyer\_%'
   and not (m[1] = any (public.crm_etapes_acquereur()));
-- attendu : aucune ligne
```

Puis, dans l'application, sur la fiche d'un acquéreur : enregistrer une offre
(le dossier passe en « Offre en cours »), et selon le cas un résultat ou une
réouverture. Sur un vrai dossier seulement, comme le travail normal de
l'équipe : aucune donnée de test en base.

### Vérification locale

- Rejeu des migrations sur une base vierge ; migration appliquée deux fois de
  suite sans erreur.
- `scripts/formulaires-acquereur.sql` : **RECETTE RÉUSSIE**, avec et sans la
  règle `safeupdate` émulée — aucune étape hors des neuf, droits conservés,
  offre, gagné (étape inchangée), perdu (motif exigé), réouverture (motif
  exigé, résultat effacé), commercial refusé pour le résultat, dossier témoin
  intact. Son premier contrôle échoue bien sur l'ancienne version de l'offre.
- `src/modules/buyers/crm/etapes-ecrites.test.ts` relit la dernière
  définition de chaque fonction `crm_buyer_*` des migrations.

### Résultat de l'application (28/11/2026)

Appliquée en production par la session de l'iMac, dans l'éditeur SQL de
Supabase, vers 9 h 34, avec l'accord écrit de Victor (« Oui, les deux », le
28/11/2026 vers 9 h 30) ; empreinte `ba565bda…` vérifiée dans l'éditeur avant
de lancer. Relevés faits sur place (non revérifiables depuis le dépôt) :

- **Avant** : contrôle d'avant conforme (les trois versions en place
  écrivaient des étapes refusées) ; leurs définitions étaient identiques à
  celles relevées le 23/11.
- **Après** : `security_definer = true`, `anon = false`,
  `authenticated = true`, `service_role = true` ; plus aucune fonction
  `crm_buyer_%` n'écrit une étape hors des neuf ; les trois définitions en
  base sont identiques au fichier, au caractère près.
- **Aucun essai d'écriture** : pas de donnée de test en production. La
  première vraie offre saisie par l'équipe passera le dossier en « Offre en
  cours ».

---

## 19. Pilotage pub — taux de passage sur les mêmes personnes (`20261128110000_pilotage_crm_passages`) — **APPLIQUÉE le 28/11/2026**

Détail : [33-PILOTAGE-PUB.md](33-PILOTAGE-PUB.md) § 9.7. Sur une base où elle
manque, la page Pilotage affiche le taux de passage « manquant (attend
l'installation de la migration du 28/11/2026) » ; tout le reste s'affiche.

### Pourquoi

Relevé à la recette du 28/11/2026 (docs/05, n° 45). Le taux de passage
« A → B » divisait les personnes ayant atteint B par celles ayant atteint A,
soit deux groupes différents. Il pouvait dépasser 100 %.

### Ce qu'elle change

| Objet | Modification |
|---|---|
| `crm_pilotage_crm_cohorte(date, date)` | `create or replace` : le même corps que la version du § 17 (révisée), plus une clé `passages` dans chaque objet de comptes. Elle donne, par bien et au total, les personnes passées par « dossier envoyé » ET « visite planifiée », et par « visite planifiée » ET « offre en cours ». |

Même signature, même `SECURITY INVOKER`, même contrôle du rôle administrateur
en première ligne. Droits rappelés : `authenticated`, jamais `anon`. **Aucune
table, aucune colonne, aucune donnée touchée ; aucune écriture.** Rejouable ;
attente de verrou bornée à 2 s.

### Avant d'appliquer (lecture seule)

```sql
-- La cohorte en place ne rend pas encore les passages.
select position('''passages''' in prosrc) > 0 as passages
  from pg_proc where pronamespace = 'public'::regnamespace and proname = 'crm_pilotage_crm_cohorte';
-- attendu : false
```

### Contrôles après application

```sql
select position('''passages''' in prosrc) > 0 as passages,
       prosecdef as security_definer,
       has_function_privilege('anon', oid, 'execute') as anon,
       has_function_privilege('authenticated', oid, 'execute') as authentifie
  from pg_proc where pronamespace = 'public'::regnamespace and proname = 'crm_pilotage_crm_cohorte';
-- attendu : true, false, false, true

-- Sans administrateur connecté (l'éditeur SQL n'en a pas), l'appel est refusé.
select * from public.crm_pilotage_crm_cohorte(null, current_date);
-- attendu : ERREUR « pilotage réservé aux administrateurs »
```

Ensuite, sur la page Pilotage (onglet d'un bien), chaque taux de passage
s'écrit « X % — M des N personnes passées par « A » ». La recette le compare
au bloc `14 passage` de `scripts/pilotage-crm-controles.sql`.

### Vérification locale

- Rejeu de toutes les migrations sur une base vierge ; la migration,
  appliquée deux fois de suite, passe sans erreur. Sa fonction ne diffère de
  celle du § 17 que par les deux comptes de passage et la clé `passages`.
- `scripts/pilotage-crm.sql` : **RECETTE RÉUSSIE**, avec et sans la règle
  `safeupdate` émulée. Elle vérifie notamment un passage qu'on comptait à
  200 % et qui vaut désormais 100 %. La requête de contrôle y donne exactement
  les chiffres de la page (124 lignes).
- Sur dix fois le volume du CRM de novembre 2026 (fictif) : cohorte en 2,1 s ;
  la requête de contrôle donne les mêmes chiffres que la page sur plusieurs
  périodes.

### Résultat de l'application (28/11/2026)

Appliquée en production par la session de l'iMac, dans l'éditeur SQL de
Supabase, vers 10 h 30, avec l'accord écrit de Victor (« Oui, installe-la »,
le 28/11/2026 vers 10 h 28) ; empreinte `74d3ad18…` vérifiée dans l'éditeur
avant de lancer. Relevés faits sur place (non revérifiables depuis le dépôt ;
aucun chiffre du CRM n'est écrit ici) :

- **Avant** : contrôle d'avant conforme (`passages = false`) ; la fonction du
  fichier ne différait de celle installée le matin que par les deux comptes et
  la clé `passages`.
- **Après** : `passages = true`, `security_definer = false`, `anon = false`,
  `authenticated = true` ; cinq fonctions `crm_pilotage_crm_%` ; appel refusé
  dans l'éditeur (« pilotage réservé aux administrateurs ») ; définition en
  base identique au fichier, au caractère près.
- **Production, ancien code** : la section du CRM s'affiche toujours, mêmes
  chiffres ; la clé en plus est ignorée jusqu'à la fusion.
- **Recette** (aperçu de la branche, requête de contrôle lancée dans la même
  minute, toute la période) : taux de passage et « M des N personnes »
  conformes aux blocs 14 et 06 pour les trois biens ; « pub par pub »
  identique au contrôle ligne à ligne, chaque pub avec sa campagne, ses jours
  de diffusion et « Voir la pub » — les pubs homonymes se distinguent par
  leurs dates ; le reste du contrôle est inchangé.
- **Temps** : 4,5 à 5,3 s pour un onglet sur l'aperçu (premiers
  chargements), 3,4 s en production avec la même fonction ; plus long que le
  matin (2,4 à 3,9 s) : à surveiller.
- **Non vérifiés** : un taux non nul sur des données réelles (il n'en existe
  pas au 28/11/2026 ; couvert par la recette locale), la cible des liens
  « Voir la pub », la vue générale de l'aperçu, téléphone et thème sombre.

---

## 20. Budget du formulaire par bien (`20261128150000_budget_du_formulaire_par_bien`) — **APPLIQUÉE le 28/11/2026**

Détail : [33-PILOTAGE-PUB.md](33-PILOTAGE-PUB.md) § 10. Empreinte SHA-256 du
fichier : `06fb599f7b478f1137c80d40576a5a0b1d68eb0fb9a01ff9ddb70b74652d3d4c`.

Sur une base où elle manque, rien ne tombe : le formulaire public garde ses
trois réponses d'aujourd'hui, l'écran des données dit « attend l'installation
de la migration du 28/11/2026 », et la section « Le budget déclaré » de
Pilotage pub aussi ; tout le reste s'affiche.

### Pourquoi

Demande de Victor du 28/11/2026 : des réponses de budget et une cible propres
à chaque bien, réglées dans l'application ; et, dans Pilotage pub, la part et
le coût des demandes dans la cible, pub par pub. Rien n'est envoyé à Meta.

### Ce qu'elle crée

| Objet | Rôle |
|---|---|
| `pilotage_budget_formulaire` | Par bien, versionné : les tranches proposées (`text[]`), la cible (`cible_min_cents`), date d'effet, motif, auteur. RLS : lecture par un administrateur seul ; aucun droit d'écriture accordé ; déclencheur `pilotage_ligne_immuable` (ni réécriture, ni effacement) ; contrainte `pilotage_budget_formulaire_regle`. |
| `pilotage_budget_erreur(text[], bigint)` | La règle d'un réglage (tranches connues, contiguës, croissantes, la dernière ouverte ; cible au bas d'une tranche proposée). `immutable` ; exécutable par aucun client. |
| `crm_pilotage_enregistrer_budget(uuid, date, text[], bigint, text)` | Ajoute une version. `SECURITY DEFINER`, `search_path` fixé, `crm_require_role('administrateur')` ; journal `pilotage_budget` / `pilotage_budget_saisi` avec le bien et la date d'effet seulement. `authenticated`, jamais `anon`. |
| `buyer_form_budget(text)` | Pour le formulaire PUBLIC : les seules tranches en vigueur aujourd'hui (jour de Paris), aux mêmes conditions que `buyer_form_context`. Jamais la cible. `anon` et `authenticated`. |
| `crm_pilotage_crm_budget(date, date)` | Pilotage pub : demandes, personnes et qualifiées par réponse retenue, par bien, par pub et au total. `SECURITY INVOKER`, administrateur seul, des comptes seulement. `authenticated`, jamais `anon`. |

### Ce qu'elle modifie sur l'existant

Les deux listes fermées du journal d'audit, **réécrites en entier en
sur-ensemble strict** (reprise de `20261112170000`, une valeur ajoutée à
chacune : `pilotage_budget`, `pilotage_budget_saisi` ; le test
`audit-contraintes` le vérifie). La réécriture relit la table du journal : son
verrou est borné à 2 s, la migration échoue plutôt que d'attendre. **Aucune
table existante modifiée, aucune donnée insérée ni réécrite.** Rejouable.

### Avant d'appliquer (lecture seule)

```sql
-- Rien de la migration n'existe encore.
select to_regclass('public.pilotage_budget_formulaire') as table_budget,
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
          and proname in ('pilotage_budget_erreur', 'crm_pilotage_enregistrer_budget',
                          'buyer_form_budget', 'crm_pilotage_crm_budget')) as fonctions;
-- attendu : null | 0

-- Les valeurs ajoutées au journal ne sont pas encore écrites (la réécriture
-- des contraintes ne peut donc rien refuser), et les fonctions appelées existent.
select (select count(*) from public.audit_events
         where entity_type = 'pilotage_budget' or event_type = 'pilotage_budget_saisi') as deja_ecrits,
       to_regprocedure('public.crm_pilotage_crm_demandes_resolues(date,date)') is not null as resolution,
       to_regprocedure('public.buyer_choice_bounds(text)') is not null as bornes,
       to_regprocedure('public.pilotage_ligne_immuable()') is not null as garde;
-- attendu : 0 | true | true | true
```

### Contrôles après application

```sql
select p.proname,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as authentifie
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('pilotage_budget_erreur', 'crm_pilotage_enregistrer_budget',
                     'buyer_form_budget', 'crm_pilotage_crm_budget')
 order by 1;
-- attendu :
--   buyer_form_budget               | true  | true  | true
--   crm_pilotage_crm_budget         | false | false | true
--   crm_pilotage_enregistrer_budget | true  | false | true
--   pilotage_budget_erreur          | false | false | false

select relrowsecurity as rls,
       has_table_privilege('anon', oid, 'select') as anon_lit,
       has_table_privilege('authenticated', oid, 'insert') as client_ecrit,
       (select count(*) from public.pilotage_budget_formulaire) as versions
  from pg_class where oid = 'public.pilotage_budget_formulaire'::regclass;
-- attendu : true | false | false | 0

-- Sans réglage, le formulaire public garde ses réponses d'aujourd'hui.
select public.buyer_form_budget('<slug d''un bien>');
-- attendu : null

-- Sans administrateur connecté (l'éditeur SQL n'en a pas), la lecture des chiffres est refusée.
select * from public.crm_pilotage_crm_budget(null, current_date);
-- attendu : ERREUR « pilotage réservé aux administrateurs »
```

Ensuite, dans l'application, sous le compte administrateur : saisir le budget
de chaque bien (Pilotage pub → Données → le bien → « Budget du formulaire »),
avec ses seuils validés (docs/33 § 10). Le formulaire du bien les propose
dans la minute. La recette compare la section « Le budget déclaré » de
l'onglet d'un bien à `scripts/budget-par-bien-controles.sql` (lecture seule,
§ 10.4 de docs/33).

### Vérification locale

- Rejeu de toutes les migrations sur une base vierge ; la migration,
  appliquée deux fois de suite, passe sans erreur.
- `scripts/budget-par-bien.sql` : **RECETTE RÉUSSIE**, avec et sans la règle
  `safeupdate` émulée : droits, saisie et refus, journal sans montant,
  immuabilité, contrainte tenue hors de la fonction, formulaire public (version
  en vigueur, pas une version à venir, rien pour un bien fermé), chiffres par
  réponse sur un décor connu ; la requête de contrôle y donne exactement les
  chiffres de la page (46 lignes).
- `scripts/pilotage-crm.sql`, `scripts/pilotage-donnees.sql`,
  `scripts/pilotage-meta.sql`, `scripts/formulaires-acquereur.sql` : toujours
  **RÉUSSIES** après la réécriture des listes du journal.
- Sur dix fois le volume du CRM de novembre 2026 (fictif) :
  `crm_pilotage_crm_budget` en 1,5 s, comme `crm_pilotage_crm_par_pub` ; ses
  totaux refont exactement `crm_pilotage_crm_par_pub` et la cohorte, et la
  requête de contrôle donne les mêmes chiffres que la page (4 352 lignes).

### Résultat de l'application (28/11/2026)

Appliquée en production par la session de l'iMac, dans l'éditeur SQL de
Supabase, à 14 h 59, avec l'accord écrit de Victor (« Oui, les deux », pour
l'installation puis la saisie de ses seuils) ; tête de la PR et empreinte
`06fb599f…3d4c` revérifiées juste avant, empreinte recontrôlée dans
l'éditeur. Relevés faits sur place (non revérifiables depuis le dépôt ; aucun
chiffre du CRM ni aucun seuil n'est écrit ici) :

- **Avant** : contrôles d'avant conformes (table absente, aucune fonction,
  aucun événement des deux nouveaux types) ; listes du journal relues, aucune
  valeur écrite hors des nouvelles listes ; fonctions et colonnes appelées
  présentes.
- **Après** : droits des quatre fonctions et de la table exactement comme
  ci-dessus ; listes du journal à jour, les deux valeurs présentes ;
  `buyer_form_budget` à null pour chaque bien avant la saisie ; lecture des
  chiffres refusée dans l'éditeur (42501) ; texte des fonctions en base
  identique au fichier, au caractère près ; règle des tranches essayée sur
  sept cas (trois valables, quatre refusés avec la bonne phrase).
- **Saisie** : les seuils de Victor, un réglage par bien, saisis par l'écran
  des données sous le compte administrateur (15 h 01 – 15 h 02), avec un
  motif ; une version par bien en base, un événement au journal par saisie
  (bien et date d'effet seulement) ; `buyer_form_budget` rend ensuite les
  tranches de chaque bien. La proposition d'après le prix donnait d'emblée la
  cible retenue.
- **Recette** (aperçu de la branche, toute la période, requête de contrôle
  lancée dans la minute) : blocs 15 et 16 identiques à l'écran pour les trois
  biens et au total — demandes, personnes, qualifiées, « dans la cible »,
  pub par pub et non rattachées ; le coût par demande dans la cible retombe
  sur la dépense des mêmes jours divisée par ces demandes.
- **Temps** : 4,0 à 4,3 s par onglet sur l'aperçu ; à surveiller.
- **Défaut relevé, non bloquant** : sur la page des données d'un bien vendu
  par lots, après « Enregistrer le budget du formulaire », le bouton est
  resté sur « Enregistrement… » plus de trente secondes et la nouvelle version
  ne s'est affichée qu'après rechargement ; l'écriture, elle, était faite
  (visible à l'historique). Sur les deux autres biens, la page s'est mise à
  jour en quelques secondes. Corrigé dans la même PR : « Enregistré »
  s'affiche dès que la base a confirmé (docs/05, n° 49).
- **Non vérifiés** : téléphone, thème sombre, les autres périodes, un réglage
  à quatre tranches sur un vrai bien, la vue générale.

---

## 21. Conversions Meta — le journal des envois (`20261128190000_conversions_meta_reparees`) — **APPLIQUÉE le 28/11/2026**

Détail : [27-CONVERSIONS-META.md](27-CONVERSIONS-META.md). Empreinte SHA-256
du fichier : `848c5c33e85677be64af0c86105649b7068c129ffd07cd611cdff63a24bd79c4`
(version complétée le 28/11/2026 après la relecture de la session de l'iMac :
garde « membre de l'équipe » et fonction de ménage ; la version
`a0868a90…ef51` n'a pas été installée).

Sur une base où elle manque, rien ne tombe : les conversions partent comme
avant ; `hors_production` et `deja_envoyee` s'écrivent « erreur » au journal
(l'ancienne fonction ne les connaît pas), et la vérification « déjà partie ? »
répond non (la fonction n'existe pas) — au pire un doublon, jamais une perte.

### Pourquoi

Étape 4 du pilotage, PR « réparer », validée par Victor le 28/11/2026. Le
journal des envois était ouvert au public : `crm_meta_conversion_log`
s'exécutait sans compte (droit par défaut du schéma, relevé en production).
Et Meta ne dédoublonne qu'à 48 heures : un dossier revenu « en discussion »
plus tard recomptait sa conversion. Relevé à la relecture : l'inscription
libre est ouverte dans Supabase Auth, donc « avec une session » ne veut pas
dire « de l'équipe » ; et une fonction de ménage posée à la main le
22/10/2026, `menage_ponctuel_20261022()`, absente du dépôt, était exécutable
sans compte.

### Ce qu'elle change

| Objet | Modification |
|---|---|
| `meta_conversion_log_resultat_check` | Réécrite en **sur-ensemble strict** : les cinq motifs d'avant, plus `hors_production` et `deja_envoyee`. |
| `crm_meta_conversion_log(text, text, uuid, text, text)` | `create or replace`, même signature. **Sans session**, n'écrit plus que le `Lead` d'une demande réelle de moins de quinze minutes, pas encore tracée (le dépôt public, et le client serveur qui trace le Lead en production) ; tout le reste est ignoré, sans erreur. **Avec une session**, un membre de l'équipe seulement (`crm_has_access()`, adhésion active) ; sinon l'appel est ignoré, sans erreur. Les deux motifs nouveaux sont acceptés. Droits : `anon` et `authenticated`, donnés explicitement ; plus `public`. |
| `crm_meta_conversion_deja_envoyee(text)` | Nouvelle : vrai si une conversion de cet identifiant est déjà partie (`envoyee`). `SECURITY DEFINER`, membre de l'équipe seulement (faux sinon), un booléen. |
| Deux index du journal | Par identifiant d'événement, et par demande et événement. |
| `menage_ponctuel_20261022()` | **Si elle existe** : exécution retirée à `public`, `anon` et `authenticated`. Elle n'est pas supprimée (accord de Victor requis). |

**Aucune ligne du journal touchée.** Rejouable ; verrou borné à 2 s.

### Avant d'appliquer (lecture seule)

```sql
select pg_get_constraintdef(oid) from pg_constraint
 where conrelid = 'public.meta_conversion_log'::regclass and conname = 'meta_conversion_log_resultat_check';
-- attendu : les cinq motifs (envoyee, non_configure, sans_correspondance, refus, erreur)

select resultat, count(*) from public.meta_conversion_log group by 1 order by 1;
-- attendu : seulement ces cinq motifs (la contrainte réécrite ne peut rien refuser)

select has_function_privilege('anon', 'public.crm_meta_conversion_log(text,text,uuid,text,text)', 'execute') as anon,
       to_regprocedure('public.crm_meta_conversion_deja_envoyee(text)') is not null as deja;
-- attendu : true | false
```

### Contrôles après application

```sql
select pg_get_constraintdef(oid) from pg_constraint
 where conrelid = 'public.meta_conversion_log'::regclass and conname = 'meta_conversion_log_resultat_check';
-- attendu : les sept motifs

select p.proname, p.prosecdef as definer,
       has_function_privilege('public', p.oid, 'execute') as public,
       has_function_privilege('anon', p.oid, 'execute') as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as authentifie,
       position('if auth.uid() is null then' in p.prosrc) > 0 as porte_etroite,
       position('crm_has_access()' in p.prosrc) > 0 as equipe
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('crm_meta_conversion_log', 'crm_meta_conversion_deja_envoyee')
 order by 1;
-- attendu :
--   crm_meta_conversion_deja_envoyee | true | false | false | true | false | true
--   crm_meta_conversion_log          | true | false | true  | true | true  | true

-- La fonction de ménage, si elle existe : plus aucun client.
select has_function_privilege('public', p.oid, 'execute') as public,
       has_function_privilege('anon', p.oid, 'execute') as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as authentifie
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname = 'menage_ponctuel_20261022';
-- attendu : false | false | false (aucune ligne si elle n'existe pas)

select count(*) from public.meta_conversion_log;
-- attendu : le même nombre qu'avant (aucune ligne touchée)
```

Ensuite, après la fusion et le déploiement : lancer
`scripts/conversions-meta-controles.sql` (lecture seule) sur les semaines qui
suivent, et vérifier que les entrées en discussion et en visite faites depuis
le panneau « Enregistrer et suivant » ont leur ligne au journal.

### Vérification locale

- Rejeu de toutes les migrations sur une base vierge ; la migration, appliquée
  deux fois de suite, passe sans erreur.
- `scripts/conversions-meta.sql` : **RECETTE RÉUSSIE**, avec et sans la règle
  `safeupdate` émulée : droits ; sans session, une seule ligne écrite (le Lead
  de la demande fraîche) sur sept tentatives ; les sept motifs avec une
  session, un motif inconnu devient « erreur » ; un compte hors de l'équipe
  n'écrit ni ne lit rien ; « déjà partie ? » vrai seulement pour un envoi
  réel ; la requête de contrôle compte ce décor.
- La fonction de ménage, recréée à l'identique en local, ouverte à `anon` et
  `authenticated`, puis la migration rejouée : plus aucun client ne
  l'exécute (seuls `postgres` et `service_role`) ; la copie locale est
  ensuite effacée.

### Résultat de l'application (28/11/2026)

Appliquée en production par la session de l'iMac, dans l'éditeur SQL de
Supabase, à 19 h 14, avec l'accord écrit de Victor (« Oui, installe-la »,
19 h 13, pour la version complétée) ; tête de la PR et empreinte
`848c5c33…79c4` revérifiées juste avant, sur le contenu collé ; contrôle
automatique au vert. Relevés faits sur place (non revérifiables depuis le
dépôt ; aucun chiffre du CRM n'est écrit ici) :

- **Avant** : contrainte aux cinq motifs ; le journal ne portait que deux
  d'entre eux ; fonction d'origine en place ; `crm_has_access()` présente,
  sans argument ; `menage_ponctuel_20261022()` présente, exécutable par
  `public`, `anon`, `authenticated` et `service_role`.
- **Après** : contrainte aux sept motifs ; `crm_meta_conversion_log` : même
  signature, definer, `public` false, `anon` true, `authenticated` true, porte
  étroite et garde « équipe » présentes, corps identique au fichier ;
  `crm_meta_conversion_deja_envoyee` : definer, `public` false, `anon` false,
  `authenticated` true, garde « équipe » présente, corps identique au
  fichier, faux sans session ; `menage_ponctuel_20261022()` : plus aucun
  client (restent `postgres` et `service_role`) ; les deux index créés ;
  journal : le même nombre de lignes qu'avant, RLS et politique de lecture
  inchangées. Aucun essai d'écriture.
- **À voir en usage réel** : la trace du premier `Lead` arrivé après la
  migration (porte étroite, par le client serveur) ; après la fusion, le
  premier envoi depuis le panneau « Enregistrer et suivant ».

---

## 22. Conversions Meta — les nouveaux signaux en essai (`20261128210000_signaux_meta_en_essai`) — **APPLIQUÉE le 29/11/2026**

Détail : [27-CONVERSIONS-META.md](27-CONVERSIONS-META.md), « Les nouveaux
signaux de l'étape 4 ». Empreinte SHA-256 du fichier :
`9c52846ae722eec3e51e0619959cb37ddc0a206199512dd2596f043d9ea1687b`.

Sur une base où elle manque, rien ne tombe et rien ne part : le code des
nouveaux signaux est en essai ; leurs lignes « simulee » s'écrivent
« erreur » (le motif est inconnu de l'ancienne fonction) ; celles des paliers,
nées sans session, sont ignorées par l'ancienne porte étroite ; « déjà
essayé ? » répond non.

### Pourquoi

Étape 4, PR « nouveaux signaux », décidée par Victor le 28/11/2026 (« 1. OUi
go », « 3. ok ») : `LeadQualifie`, `Contact`, `SubmitApplication` et les
paliers `LeadBudgetAuMoins…`, d'abord en essai.

### Ce qu'elle change

| Objet | Modification |
|---|---|
| `meta_conversion_log_resultat_check` | Réécrite en **sur-ensemble strict** : les sept motifs de § 21, plus `simulee`. |
| `crm_meta_conversion_log(text, text, uuid, text, text)` | `create or replace`, même signature, mêmes droits (`anon`, `authenticated` ; plus `public`). Sans session, la porte étroite accepte le `Lead` **et les quatre paliers** d'une demande réelle de moins de quinze minutes, **chacun une seule fois** ; rien d'autre. Avec une session, toujours l'équipe seulement. `simulee` accepté. |
| `crm_meta_conversion_deja_simulee(text)` | Nouvelle : vrai si ce signal a déjà été essayé (`simulee`) ou envoyé. `SECURITY DEFINER`, membre de l'équipe seulement (faux sinon), un booléen. |

**Aucune ligne du journal touchée.** Rejouable ; verrou borné à 2 s.

### Avant d'appliquer (lecture seule)

```sql
select pg_get_constraintdef(oid) from pg_constraint
 where conrelid = 'public.meta_conversion_log'::regclass and conname = 'meta_conversion_log_resultat_check';
-- attendu : les sept motifs du § 21

select resultat, count(*) from public.meta_conversion_log group by 1 order by 1;
-- attendu : aucun motif hors de ces sept

select to_regprocedure('public.crm_meta_conversion_deja_simulee(text)') is not null as deja_simulee,
       position('elsif not public.crm_has_access() then' in prosrc) > 0 as garde_equipe
  from pg_proc where pronamespace = 'public'::regnamespace and proname = 'crm_meta_conversion_log';
-- attendu : false | true (la version du § 21 est en place)
```

### Contrôles après application

```sql
select pg_get_constraintdef(oid) from pg_constraint
 where conrelid = 'public.meta_conversion_log'::regclass and conname = 'meta_conversion_log_resultat_check';
-- attendu : les huit motifs (… 'simulee')

select p.proname, p.prosecdef as definer,
       has_function_privilege('public', p.oid, 'execute') as public,
       has_function_privilege('anon', p.oid, 'execute') as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as authentifie,
       position('LeadBudgetAuMoins3M' in p.prosrc) > 0 as paliers,
       position('crm_has_access()' in p.prosrc) > 0 as equipe
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('crm_meta_conversion_log', 'crm_meta_conversion_deja_simulee', 'crm_meta_conversion_deja_envoyee')
 order by 1;
-- attendu :
--   crm_meta_conversion_deja_envoyee | true | false | false | true | false | true
--   crm_meta_conversion_deja_simulee | true | false | false | true | false | true
--   crm_meta_conversion_log          | true | false | true  | true | true  | true

select count(*) from public.meta_conversion_log;
-- attendu : le même nombre qu'avant (aucune ligne touchée)
```

Ensuite, après la fusion et le déploiement, sans rien provoquer : à la
prochaine demande réelle, le journal doit porter son `Lead` « envoyee » et,
pour une réponse de budget, ses paliers « simulee » ; aux prochains gestes de
l'équipe, `LeadQualifie`, `Contact`, `SubmitApplication` « simulee ». Rien ne
part chez Meta tant que Victor n'a pas posé les interrupteurs.
`scripts/conversions-meta-controles.sql` met ces lignes en face des faits du
CRM.

### Vérification locale

- Rejeu de toutes les migrations sur une base vierge ; la migration, appliquée
  deux fois de suite, passe sans erreur.
- `scripts/conversions-meta.sql` : **RECETTE RÉUSSIE**, avec et sans la règle
  `safeupdate` émulée, y compris la section « les nouveaux signaux, en
  essai » : sans session, les paliers d'une demande fraîche passent, chacun
  une fois — pas ceux d'une demande d'hier, ni un signal du CRM, ni un nom
  forgé ; « déjà essayé ? » vrai pour un essai et pour un envoi, faux pour un
  refus, faux hors de l'équipe ; un essai ne compte pas comme un envoi.

### Résultat de l'application (29/11/2026)

Appliquée en production par la session de l'iMac, dans l'éditeur SQL de
Supabase, à 9 h 25, avec l'accord écrit de Victor (« Oui, tout d'un coup »,
9 h 23, pour chaque migration de l'étape 4 relue et conforme qui ne touche
aucune ligne existante, ne supprime rien et ne fait rien partir chez Meta —
ce qui est le cas de celle-ci) ; tête de la PR et empreinte `9c52846a…687b`
revérifiées juste avant, sur le contenu collé ; contrôle automatique au vert.
Relevés faits sur place (aucun chiffre du journal ni du CRM n'est écrit ici) :

- **Avant** : la base dans l'état du § 21 (sept motifs, fonction de la
  version du § 21, `crm_meta_conversion_deja_simulee` absente).
- **Après** : contrainte aux huit motifs ; `crm_meta_conversion_log` : même
  signature, definer, `public` false, `anon` true, `authenticated` true,
  porte étroite, garde d'équipe et paliers présents, corps identique au
  fichier ; `crm_meta_conversion_deja_simulee` : definer, sql stable,
  `public` false, `anon` false, `authenticated` true, garde d'équipe, corps
  identique au fichier, faux sans session ; `crm_meta_conversion_deja_envoyee`
  inchangée ; journal : le même nombre de lignes, les mêmes événements et
  motifs qu'avant ; index, RLS et politique de lecture inchangés. Aucun essai
  d'écriture.
- **Usage réel** depuis la migration du § 21 : chaque demande arrivée a son
  `Lead` « envoyee » en une seconde environ. Le premier envoi depuis le
  panneau, et les premières lignes « simulee », restent à voir après la
  fusion.
