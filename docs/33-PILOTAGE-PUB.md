# 33 — Pilotage pub

Relier la dépense publicitaire aux commissions de Prodigio, bien par bien :
combien chaque bien peut rapporter, combien on a investi pour le vendre, et si
cela vaut le coup. Une vue générale et une vue par bien. **Réservé aux
administrateurs**, en base comme à l'écran.

> « Cockpit » est déjà pris (« Cockpit du bien », `/crm/biens/[id]`) : la page
> s'appelle **Pilotage pub** (`/crm/pilotage`).

## 1. Décision et découpage

Décision de Victor du **12 novembre 2026** : le cockpit construit sur son poste
(projet local, Python) entre dans Prodigio OS, où sont déjà les mandats et le
CRM acquéreurs. Cette décision **étend le périmètre du MVP** (voir
[02-MVP-SCOPE.md](02-MVP-SCOPE.md)) : la lecture des dépenses publicitaires et
le calcul des commissions, jusque-là exclus, y entrent.

Quatre étapes, une PR chacune, dans cet ordre, chacune validée par Victor avant
la suivante :

| Étape | Contenu | État |
|---|---|---|
| **1. Les données** | Conditions de commercialisation versionnées, lots, coûts fixes, formulaires d'administration | **fusionnée** (PR #79) |
| **2. Lecture Meta** | Statistiques Meta Ads chaque matin, **en lecture seule** ; rattachement des campagnes aux biens | PR #80 — migrations appliquées le 22/11/2026 |
| **3a. Page Pilotage** | Vue générale et onglet par bien : la parité avec le cockpit (commissions, rentabilité, Meta par période, fréquence, pubs gagnantes, coûts, alertes) | **cette PR** |
| 3b. Données du CRM | Par bien et sur la période, en nombres seulement : demandes, pipeline, qualification, visites, offres, par pub, coûts par étape | à venir |
| 4. Remontée vers Meta | Conversions (API de conversions) — **à la toute fin, avec Victor, rien avant son feu vert** | à venir |

Deux consignes de Victor tiennent pour toutes les étapes : lire les chiffres
Meta, oui ; **rien n'est écrit chez Meta avant l'étape 4**. Et aucune donnée
personnelle d'acquéreur dans le pilotage : uniquement des nombres agrégés.

---

## 2. Étape 1 — les données

### 2.1 Ce qui se saisit

Écran **`/crm/pilotage/donnees`** — menu **Biens → Pilotage pub**, ou
**Paramètres → Données du pilotage pub**. Une page par bien.

| Objet | Contenu | Table |
|---|---|---|
| **Conditions de commercialisation** (versionnées) | vente en un bloc ou par lots ; nature du prix ; prix affiché ; taux de commission ; base HT/TTC des honoraires ; part de Prodigio ; TVA des honoraires ; statut commercial ; prix de vente final et date (si vendu) ; **date d'effet, auteur, motif** | `pilotage_conditions` |
| **Lots d'un programme** | numéro (immuable) ; puis, par état successif : description, prix, statut, prix de vente final, date de vente, retrait | `pilotage_lots`, `pilotage_lot_versions` |
| **Coûts fixes** | type (Production — tournage, Montage, Photos, Autre), montant **HT**, note ; **date et heure de saisie notées d'office** ; annulation datée | `pilotage_couts_fixes` |

Statuts commerciaux d'un bien ou d'un lot : **À vendre → Sous offre → Compromis
signé → Vendu**. Ils sont distincts du statut de la Fabrique de biens
(`properties.status` : préparation, production, en diffusion…) et des étapes du
pipeline acquéreur.

### 2.2 Rien ne s'efface, rien ne se réécrit

- **Conditions** : chaque changement est une **nouvelle ligne**. La version qui
  s'applique un jour donné est celle dont la **date d'effet** est la plus
  récente sans dépasser ce jour ; à date égale, la dernière saisie. Corriger une
  saisie du jour = enregistrer une nouvelle version datée du même jour. Une
  version datée de demain est enregistrée, mais ne s'applique que demain.
- **Lots** : le numéro est l'identité du lot ; il ne change pas (une erreur de
  numéro se corrige en retirant le lot et en créant le bon). Chaque modification
  ajoute un état ; le dernier fait foi. **Retirer** un lot le sort du pilotage
  sans rien effacer ; il peut y revenir.
- **Coûts fixes** : une erreur se corrige par **« Annuler »** : la saisie reste
  visible, barrée, avec la date d'annulation, et sort des calculs.

Ces règles sont tenues **par la base**, pas seulement par l'écran : des
déclencheurs refusent toute modification ou suppression — y compris par le rôle
de service —, sauf l'annulation d'un coût, une fois. Un bien qui porte un
historique de pilotage ne peut pas être supprimé (`on delete restrict`).

### 2.3 Les valeurs de départ

Les valeurs du portefeuille (prix, taux, parts, lots des Airelles) se saisissent
**par ces formulaires**, par Victor ou par une session Claude avec son accord
écrit. **Jamais par une migration, ni dans le code** : le dépôt est public, et
les aperçus Vercel écrivent dans la base de production. Un test refuse toute
migration qui insérerait une ligne du pilotage.

Pour la même raison, ce document ne recopie pas le tableau du portefeuille.

> ⚠️ Un aperçu Vercel lit et écrit **la base de production**. Ce qu'on saisit
> sur un aperçu est réel : **aucune donnée d'essai**.

---

## 3. Le calcul (règles validées le 12/11/2026)

1. `prix_net_vendeur = prix_affiché_FAI ÷ (1 + taux_com)`
2. `com_totale_TTC = prix_affiché_FAI − prix_net_vendeur`
3. `com_prodigio_TTC = com_totale_TTC × part_prodigio`
4. `com_prodigio_HT = com_prodigio_TTC ÷ (1 + TVA)` — TVA à 20 % aujourd'hui,
   **saisie** avec les conditions, jamais écrite dans le code
5. la dépense Meta est prise comme HT *(étape 2)*
6. `ROAS = com_prodigio_HT ÷ pub_meta_HT`, sans les coûts fixes ; intitulé
   « ROAS potentiel » tant que rien n'est vendu *(étape 3)*
7. `marge_nette_HT = com_prodigio_HT − pub_meta_HT − coûts_fixes_HT` *(étape 3)*
8. **potentiel** sur le prix affiché ; **encaissé** seulement pour un bien ou un
   lot **vendu**, sur le **prix de vente final**

**Calcul exact, arrondi seulement à l'affichage.** Les montants sont en
centimes ; les divisions sont tenues en **fractions exactes**
(`src/modules/pilotage/exact.ts`), jamais en virgule flottante. Les totaux
additionnent les valeurs exactes et n'arrondissent qu'une fois : additionner
des lots déjà arrondis fausserait le total d'un à deux euros.

**Chiffres de contrôle**, couverts par des tests
(`src/modules/pilotage/commission.test.ts`) :

| Exemple | Net vendeur | Com totale TTC | Com Prodigio TTC | Com Prodigio HT |
|---|---|---|---|---|
| 1 400 000 € FAI, 3,75 %, 70 % | 1 349 398 € | 50 602 € | 35 422 € | 29 518 € |
| 1 200 000 € FAI, 3,75 %, 50 % | 1 156 627 € | 43 373 € | 21 687 € | 18 072 € |

**Ce qui manque reste manquant, jamais 0**, avec sa raison : prix, taux, part
ou TVA absents ; base des honoraires « à confirmer » ou « HT » — la règle
validée suppose un **taux TTC**, et aucune autre formule n'a été validée ; prix
de vente final non saisi pour un bien vendu. Un total auquel manque une ligne
s'affiche « au moins … (1 ligne manque) ».

### Notions à ne pas confondre

- **Nature du prix ≠ base HT/TTC des honoraires.** Les Airelles sont vendues sur
  une grille de prix **HT** de promoteur (TVA immobilière sur le neuf). Victor a
  tranché le 28/11/2026 : la commission se calcule sur le **prix TTC** des
  lots ; les lots sont donc saisis à leur prix TTC, comme prix affiché FAI
  ([05](05-OPEN-QUESTIONS.md), n° 21). La base HT/TTC des honoraires, elle, dit
  si le **taux de commission** est TTC. Deux champs distincts ; jamais l'un
  n'est déduit de l'autre (constitution, §1). Le choix « Prix HT de la grille
  du promoteur, pris comme prix affiché » reste proposé ; son retrait attend
  Victor (n° 48).
- **Cible du budget ≠ segment ≠ qualification.** La cible du budget du
  formulaire (§ 10) dit quelles **réponses** de budget valent la peine pour un
  bien ; elle ne classe ni le bien (segment) ni la personne (qualification,
  décision de l'équipe).
- **Part saisie ≠ photographie du mandat.** Pour un bien sous mandat, la part de
  Prodigio peut venir de la photographie économique du mandat (part laissée
  vide). Si les deux existent et diffèrent, le calcul retient la part saisie et
  **l'écart est signalé**. Le mandat n'est jamais réinterprété.
- **Conditions par bien ≠ règles économiques.** Les règles économiques
  (`economic_rule_sets`, par partenaire et segment) servent à proposer un mandat
  et à en figer la photographie. Les conditions du pilotage décrivent la
  commercialisation **d'un bien** — y compris les biens partenaires, qui n'ont
  pas de mandat. Elles ne modifient aucune règle ni aucun mandat.

---

## 4. Accès et sécurité

| | Administrateur | Manager | Setter | Commercial | Agent | `anon` |
|---|:--:|:--:|:--:|:--:|:--:|:--:|
| Lire le pilotage | ✅ | ⛔ | ⛔ | ⛔ | ⛔ | ⛔ |
| Saisir conditions, lots, coûts | ✅ | ⛔ | ⛔ | ⛔ | ⛔ | ⛔ |
| Annuler un coût | ✅ | ⛔ | ⛔ | ⛔ | ⛔ | ⛔ |

- **RLS** sur les quatre tables : lecture `crm_has_role('administrateur')`.
  Droits par défaut de Supabase retirés à `anon` et `authenticated` ; seule la
  lecture filtrée est rendue. **Aucune** écriture directe, même pour un
  administrateur.
- **Écritures** : `crm_pilotage_enregistrer_conditions`,
  `crm_pilotage_enregistrer_lot`, `crm_pilotage_saisir_cout_fixe`,
  `crm_pilotage_annuler_cout_fixe` — `SECURITY DEFINER`, `search_path` figé,
  rôle revérifié, `EXECUTE` refusé à `public` et `anon`. Les deux fonctions de
  déclencheur ne sont exécutables par aucun client.
- **Journal d'audit sans montant.** `audit_events` est lisible par les
  managers. Les événements du pilotage (`pilotage_conditions_saisies`,
  `pilotage_lot_cree`, `pilotage_lot_modifie`, `pilotage_cout_saisi`,
  `pilotage_cout_annule`) n'y portent que des identifiants (bien, version, lot,
  numéro de lot, date d'effet) : ni prix, ni taux, ni part, ni montant, ni motif.
  Leurs types d'entité (`pilotage_*`) les tiennent hors de l'historique du bien
  affiché sur la fiche. *Un manager peut donc voir qu'une saisie a eu lieu, pas
  ce qu'elle contient* — Victor a décidé le 22/11/2026 de laisser cette trace
  visible ([05](05-OPEN-QUESTIONS.md), E 26).
- **Double envoi** : un coût porte une clé tirée à l'affichage du formulaire ; la
  base la tient pour unique. Un double clic ne compte qu'une fois.
- **Lecture complète** : les pages lisent page après page ; un total n'est
  jamais calculé sur une liste tronquée par PostgREST.

Garde-fous automatiques (Vitest, sur le SQL versionné) :

- `src/modules/pilotage/migration.test.ts` — RLS, politiques, droits, aucune
  clé autre qu'un identifiant au journal, **aucune ligne du pilotage insérée par
  une migration**, chaque jeton de la base a son libellé ;
- `src/modules/crm/audit-contraintes.test.ts` — **pour tout le dépôt** : chaque
  réécriture des listes fermées d'`audit_events` garde toutes les valeurs de la
  précédente, et tout type écrit par une fonction y figure.

---

## 5. Mise en service

1. **Appliquer la migration** `supabase/migrations/20261112150000_pilotage_conditions_lots_et_couts_fixes.sql`
   sur le projet Supabase, **une seule fois** (éditeur SQL ou outil officiel ;
   voir [07-SUPABASE-SETUP.md](07-SUPABASE-SETUP.md) §14). Elle est
   transactionnelle et additive. Tant qu'elle ne l'est pas, les pages du pilotage
   affichent « Pas encore installé » au lieu d'échouer.
2. **Vérifier** avec les requêtes de contrôle de [07](07-SUPABASE-SETUP.md) §14.
3. **Saisir les valeurs de départ** dans `/crm/pilotage/donnees`, bien par bien,
   et contrôler les montants affichés (« Contrôle du calcul »).

Aucune variable d'environnement n'est nécessaire à l'étape 1.

**Fait le 22/11/2026** : migration appliquée, contrôles conformes, valeurs de
départ saisies et contrôlées ([07](07-SUPABASE-SETUP.md) §14).

### Recette locale (sans toucher à aucune base distante)

```bash
bash scripts/replay-migrations.sh
psql -h /var/run/postgresql -p 55432 -U postgres -d prodigio -f scripts/pilotage-donnees.sql
```

`scripts/pilotage-donnees.sql` rejoue les droits de chaque rôle, les refus de la
base, l'immuabilité, l'annulation et le double envoi. Il refuse de tourner sur
une base qui contient déjà un bien, et annule tout à la fin (`ROLLBACK`).

## 6. Limites de l'étape 1

- Ni dépense Meta, ni ROAS, ni marge, ni données du CRM : étapes 2 et 3. Les
  pages de l'étape 1 servent à **saisir et vérifier** ; elles montrent le calcul
  de la commission à titre de contrôle.
- Un coût fixe d'un programme est commun à ses lots : sa répartition au prorata
  du prix se fera sur la page Pilotage (étape 3).
- La commission encaissée d'un bien vendu sans prix final saisi est
  « manquante » (pas de repli sur le prix affiché) : décidé par Victor le
  22/11/2026 ([05](05-OPEN-QUESTIONS.md), E 23).

---

## 7. Étape 2 — la lecture des chiffres Meta, chaque matin, en lecture seule

Décision de Victor du 12/11/2026 : lire, oui ; **écrire chez Meta, non**. Le
jeton utilisé n'a que le droit `ads_read`, et le client n'émet que des requêtes
`GET` (vérifié par un test). La remontée de conversions reste l'étape 4.

### 7.1 Ce qui est lu, et quand

**Chaque matin à 5 h 17 UTC** (6 h 17 l'hiver, 7 h 17 l'été, heure de Paris ;
selon l'offre Vercel, l'appel peut glisser dans l'heure), Vercel Cron appelle
`/api/pilotage/meta/synchro` (`vercel.json`). Vercel envoie
lui-même le secret `CRON_SECRET` ; la route refuse tout appel qui ne le porte
pas, et Vercel ne la déclenche que sur la production. Un administrateur peut
aussi cliquer **« Lire Meta maintenant »** (Pilotage pub → Meta Ads).

| Lecture | Requête Graph v27.0 | Rangée dans |
|---|---|---|
| Les pubs, jour par jour | `insights`, `level=ad`, `time_increment=1`, tranches de 30 jours, pagination par curseur | `pilotage_meta_insights` |
| La dépense du compte (contrôle) | `insights`, `level=account`, `time_increment=1` | `pilotage_meta_controles` |
| Les pubs (nom, statut, aperçu) | `ads` avec `preview_shareable_link` | `pilotage_meta_pubs` |
| La couverture de chaque période proposée, par bien et au total | `insights`, `level=account`, `date_preset`, filtre `ad.id IN` (ou `NOT_IN` pour écarter le hors portefeuille) | `pilotage_meta_couverture` |

Champs lus : `date_start`, `date_stop`, `campaign_id/name`, `adset_id/name`,
`ad_id/name`, `spend`, `impressions`, `reach`, `frequency`, `clicks`,
`inline_link_clicks`, `ctr`, `cpm`, `actions`, `cost_per_action_type`.

- **Leads = l'action `lead` seule.** Meta renvoie aussi `onsite_web_lead`,
  `offsite_conversion.fb_pixel_lead` et `offsite_lead_add_20_s_calls`, aux
  mêmes valeurs : les additionner compterait chaque demande plusieurs fois.
- **La première fois, tout l'historique** (depuis la création du compte, sans
  remonter au-delà des 37 mois que Meta conserve) ; **ensuite, les 7 jours qui
  précèdent le dernier jour enregistré**, jusqu'à aujourd'hui : Meta corrige
  ses chiffres après coup.
- **Remplacement par période, sans doublon.** Chaque période relue est effacée
  puis réécrite d'un bloc, dans une seule transaction : ce que Meta a corrigé
  est remplacé, ce qu'il ne renvoie plus disparaît.
- **Contrôle chaque jour** : la somme des pubs, calculée en base, doit égaler
  la dépense du compte. Écart toléré : un centime par pub et par jour (arrondis
  de Meta). Les écarts s'affichent sur l'écran Meta.
- **Une lecture à la fois** (verrou en base). Une lecture coupée en route
  (limite de durée de la fonction) est close d'office vingt minutes plus tard ;
  la suivante repart du dernier jour entièrement enregistré.
- **Le temps est compté** : au-delà de 200 secondes, la lecture n'entame plus de
  tranche, se déclare « partielle » et la suivante reprend. La couverture n'est
  remplacée que si elle a été relue en entier.
- **Erreurs** : reprise automatique sur les limites de débit (codes 4, 17, 32,
  613, 80000–80014) ; message clair pour un jeton refusé (190) ou des droits
  manquants ; jamais le texte brut de Meta, jamais le jeton, jamais l'adresse.

### 7.2 Le rattachement des dépenses aux biens

Réglable dans l'application (Pilotage pub → Meta Ads → Règles), jamais dans le
code. Ordre, du plus fort au plus faible :

1. une **exception par identifiant de campagne** ;
2. le **BIEN du nom de la pub**, convention `BIEN | ANGLE | FORMAT | V1` ;
3. le **BIEN du nom de la campagne**, convention `PRODIGIO | BIEN | LEADS`.

Un jeton ne compte que s'il correspond à une règle en vigueur (accents et casse
ignorés : « Jaurès » = « JAURES »). Une règle vise **un bien**, **plusieurs**
(un groupe : la dépense se répartit **au prorata du prix affiché** — prix du
bien, ou somme de ses lots ; un prix manquant rend la répartition impossible,
et l'écran le dit), ou **« hors portefeuille »** (visible, mais hors des
indicateurs — les quatre campagnes ELIOM, par exemple, par exception de
campagne). Une dépense rattachée à rien est **orpheline** : comptée dans les
totaux, et signalée.

**Le rattachement n'est pas recopié dans chaque ligne** : il se calcule à la
lecture, à partir des règles en vigueur. Changer une règle reclasse tout
l'historique d'un coup, sans relancer de lecture. Une règle ne se modifie pas :
elle se retire (datée, motif facultatif) et se remplace. Seule la **couverture**
se lit chez Meta avec les règles du moment : après un changement de règle, elle
suit à la lecture suivante ([05](05-OPEN-QUESTIONS.md), E).

### 7.3 La pub exacte de chaque demande : `buyer_interests.meta_ad_id`

Rempli à partir d'`utm_id` (adresse du formulaire, puis première visite) et, à
défaut, d'un `utm_content` **numérique** — les campagnes de Cassis y
envoyaient l'identifiant de la pub ([31](31-TRACKING-PUBLICITAIRE.md)) ; un
texte n'est jamais pris pour un identifiant. **Les anciennes demandes sont
complétées sans rien écraser**, sans toucher à leur date de mise à jour ; les
nouvelles le sont à l'insertion, par un déclencheur qui avale toute erreur — un
identifiant manquant ne fait jamais perdre une demande. C'est ce qui reliera, à
l'étape 3, chaque demande du CRM à la pub exacte.

### 7.4 Les variables — à coller par Victor dans Vercel

Aucune ne passe par une conversation, aucune n'est dans le dépôt. Une variable
posée vide compte comme absente : elle ne fait jamais tomber le site.

| Variable | Valeur | Environnements |
|---|---|---|
| `META_ADS_READ_TOKEN` | jeton de l'utilisateur système « Prodigio », application Demetrias Ads API, **droit `ads_read` seul** | Production (et Preview pour essayer sur un aperçu) |
| `META_AD_ACCOUNT_ID` | identifiant du compte publicitaire (avec ou sans `act_`) | Production (et Preview) |
| `CRON_SECRET` | une longue suite aléatoire (64 caractères avec `openssl rand -hex 32` ; en dessous de 16, la route reste fermée) | Production |

⚠️ **Jamais `META_CAPI_ACCESS_TOKEN`** pour lire : il écrit dans le pixel. Un
test refuse qu'il apparaisse dans le module de lecture.

Les aperçus Vercel utilisent la base de production : lire Meta depuis un
aperçu y écrit les **vrais** chiffres, les mêmes que la production écrirait —
aucune donnée de test.

Après avoir ajouté les variables : **redéployer**, puis vérifier
`https://go.prodigio.fr/api/health` → `"meta_lecture_pub": true` et
`"lecture_du_matin": true`.

### 7.5 Mise en service de l'étape 2

1. Appliquer la migration `20261112170000_pilotage_lecture_meta.sql` (après
   celle de l'étape 1 ; voir [07](07-SUPABASE-SETUP.md) §15).
2. Poser les trois variables (§ 7.4) et redéployer.
3. Pilotage pub → Meta Ads → **Lire Meta maintenant** : la première lecture
   remonte l'historique (plusieurs clics peuvent être nécessaires si elle est
   longue — elle reprend où elle s'est arrêtée).
4. Saisir les **règles** : un jeton par bien, un groupe pour une dépense
   commune à plusieurs biens, les exceptions par identifiant de campagne (dont
   les quatre campagnes ELIOM, « hors portefeuille »). Vérifier qu'aucune
   dépense ne reste orpheline sans raison.

**Fait le 22/11/2026** : étapes 1 et 2 (migration appliquée, contrôles
conformes, variables posées par Victor ; [07](07-SUPABASE-SETUP.md) §15).
Restent le redéploiement — la fusion de la PR le déclenche —, la première
lecture et les règles.

### 7.6 Recette locale

```bash
bash scripts/replay-migrations.sh
psql -h /var/run/postgresql -p 55432 -U postgres -d prodigio -f scripts/pilotage-meta.sql
# Avec la règle safeupdate de la production, si l'extension est installée :
PGOPTIONS='-c session_preload_libraries=safeupdate' psql -h /var/run/postgresql -p 55432 -U postgres -d prodigio -f scripts/pilotage-meta.sql
```

Droits (rôle de service seul pour écrire les chiffres), verrou d'une lecture à
la fois, remplacement sans doublon ni reste, contrôle calculé en base, journal
figé, règles (administrateur seul, retirées sans effacement), extraction de
`meta_ad_id`, dépôt jamais bloqué, remplissage sans écraser. Les tests Vitest
jouent la lecture entière avec un **faux Meta**, sans réseau.

### 7.7 Limites de l'étape 2

- Aucun tableau de bord encore : dépense par bien, ROAS, marge, données du CRM,
  pubs gagnantes viendront à l'étape 3. L'écran Meta sert à **vérifier** la
  lecture et à **régler** le rattachement.
- La couverture est lue et rangée chaque matin, mais **aucun écran ne l'affiche
  encore** : la fréquence (impressions ÷ couverture) est attendue sur la page
  Pilotage, par période, au total et par bien (étape 3).
- La couverture d'une portée de plus de 100 pubs ne se lit pas en une requête :
  elle s'affichera « — », comme pour des dates au choix.
- Les leads sont comptés selon la fenêtre d'attribution que l'API applique
  quand on ne lui en précise aucune, comme dans la requête du brief. Si un
  ensemble de publicités est réglé autrement dans le Gestionnaire, ses leads
  peuvent différer : c'est la première piste en cas d'écart. Choix validé par
  Victor le 22/11/2026 ([05](05-OPEN-QUESTIONS.md), E 31).
- Les dépenses sont prises **HT**, comme le veut la règle de calcul. La devise
  du compte est relevée à chaque lecture : un compte tenu dans une autre devise
  que l'euro est signalé à l'écran.

### 7.8 Incident du 22/11/2026 : la couverture refusée par `safeupdate`

La première lecture en production a bien lu et enregistré l'historique
(statistiques, contrôle sans écart, pubs et liens d'aperçu ; totaux par
campagne identiques au cockpit précédent, au centime près), puis s'est arrêtée
en « Échec » à l'écriture de la **couverture**.

- **Cause** : en production, toute requête passée par l'API est soumise à
  l'extension `safeupdate`, qui refuse un `DELETE` ou un `UPDATE` sans `WHERE`
  — même dans une fonction `SECURITY DEFINER`. La fonction de la couverture
  vidait sa table par un `delete` sans `WHERE`. En local, sans `safeupdate`,
  tout passait.
- **Correctif** : migration `20261122200000` — la même fonction, avec
  `where true` ([07](07-SUPABASE-SETUP.md) § 16).
- **Garde-fou** : `src/modules/crm/sans-where.test.ts` refuse désormais, pour
  tout le dépôt, une fonction SQL qui écrit sans `WHERE` ; les recettes se
  jouent aussi sous la règle (`PGOPTIONS`, § 7.6).
- **Journal** : une panne de la base dit maintenant son étape et son code — au
  journal de Vercel (`pilotage : lecture Meta interrompue {erreur, etape,
  code}`) et à l'écran (« … à l'étape « couverture » (code 21000) … »). Jamais
  le texte brut de la base, qui peut citer une valeur.
- **Appliqué le 22/11/2026** vers 20 h 40 : la lecture suivante a fini
  « Réussie », couverture relue et recoupée avec le cockpit précédent. Les
  règles de rattachement sont saisies : plus aucune campagne orpheline.

---

## 8. Étape 3a — la page Pilotage : la parité avec le cockpit

Décision de Victor du 23/11/2026 : l'étape 3 se livre en **deux PR** — 3a, la
parité avec le cockpit de l'iMac ; 3b, les données du CRM. Aucune migration :
la page lit ce que les étapes 1 et 2 enregistrent déjà.

### 8.1 Les pages

- **`/crm/pilotage` — vue générale** (l'entrée « Pilotage pub » du menu) :
  la commission Prodigio potentielle en grand (HT, et TTC à côté) avec le
  calcul bien par bien et la formule écrite ; « Rentabilité · depuis le
  début » ; « Performance Meta » sur la période ; les graphiques de la dépense
  et des leads, une couleur par bien ; le tableau par bien en deux groupes de
  colonnes (« depuis le début », « sur la période ») ; les 3 pubs gagnantes
  tous biens ; les coûts fixes bien par bien et par type ; « À savoir ».
- **`/crm/pilotage/biens/[id]` — un onglet par bien** : la commission en
  grand, **pas le ROAS**, puis son calcul pas à pas ; pour un programme vendu
  par lots, **lot par lot**, la pub et les coûts fixes du programme répartis
  entre les lots **au prorata du prix** ; la rentabilité, ROAS potentiel
  compris ; les coûts fixes avec leur journal (annulation comprise) ; la
  performance Meta et ses graphiques ; les 3 pubs gagnantes, chacune avec
  « Voir la pub ».
- Les onglets : Vue générale, un onglet par bien, puis les saisies et Meta
  Ads. La période choisie suit d'un onglet de chiffres à l'autre.

Réservé aux administrateurs : chaque page vérifie le rôle **avant** de lire
(un test le refuse sinon), et la RLS de chaque table ne rend les lignes qu'à
un administrateur.

### 8.2 Les périodes

Les neuf périodes proposées (aujourd'hui, hier, 7 derniers jours, cette
semaine, 30 derniers jours, ce mois-ci, le mois dernier, cette année, toute la
période) ou **des dates au choix** ; les 7 et 30 derniers jours s'arrêtent à
hier. La période se lit dans l'adresse (`?periode=…`, ou `?du=…&au=…`) :
elle se partage, et une valeur illisible retombe sur la période par défaut
en le disant. Comme le cockpit de l'iMac, la page **rouvre sur la dernière
période proposée choisie** (des dates au choix ne se retiennent pas), retenue
par le navigateur (cookie de préférence `pilotage_periode`, limité aux pages
du pilotage, relu avec la même validation) ; la première fois, sur **toute la
période**, qui commence à la première dépense du portefeuille (une campagne
hors portefeuille ne l'avance pas).

**Tout ce qui vient de Meta suit la période. La commission et la rentabilité
restent « depuis le début ».**

### 8.3 Ce qui se calcule, et comment

Le calcul est une fonction pure, testée : `src/modules/pilotage/tableau.ts`.

- **Commission** : celle de l'étape 1, exacte, arrondie à l'affichage ; le
  total est la somme exacte des biens. Un bien sans conditions rend la
  commission « manquante » et le total « au moins … ».
- **Rentabilité · depuis le début** : pub Meta investie HT (hors
  portefeuille exclu, dépense non rattachée comprise dans le total) ;
  **ROAS potentiel = commission Prodigio HT ÷ pub HT** ; **marge nette HT
  potentielle = commission HT − pub − coûts fixes** ; commission encaissée HT
  (biens et lots vendus, au prix final) ; coûts fixes HT.
- **Performance Meta · période** : pub HT, leads (l'action `lead`), coût par
  lead, **CTR = tous les clics ÷ impressions** (le champ `ctr` de Meta), CPM ;
  tous calculés sur des **sommes**, jamais en moyennant des taux.
- **Fréquence = impressions ÷ couverture**, lues ensemble chez Meta pour
  chaque période proposée, au total et par bien (`pilotage_meta_couverture`) ;
  « — » pour des dates au choix, et pour un bien qui n'a rien diffusé sur la
  période (la lecture n'écrit une ligne que pour les biens qui ont diffusé) ;
  « en attente » seulement si la période n'a pas encore été relue (couverture
  d'un autre jour) ou si une règle a changé depuis la lecture.
- **Une pub commune à plusieurs biens** se répartit au prorata du prix
  affiché — sa dépense, et avec elle ses impressions, clics et leads : la
  somme des biens égale le total, et le coût par lead d'un bien reste
  cohérent. Un prix manquant rend la répartition impossible : la dépense est
  alors comptée dans le total, signalée, et absente des biens.
- **Pubs gagnantes** : le plus de leads sur la période ; à égalité, le moins
  cher par lead ; jamais une pub hors portefeuille.
- **Graphiques** : une colonne par jour, par semaine au-delà de deux mois ;
  une couleur par bien, dans un ordre fixe (celui des premières saisies), qui
  ne change pas avec la période. Palette validée par calcul sur les surfaces
  claire et sombre du CRM ; légende, survol au clavier comme à la souris, et
  le tableau des chiffres pour qui ne lit pas les couleurs.

### 8.4 Trois états, jamais un zéro inventé

- « **manquant** » — une donnée du pilotage manque (conditions, prix, part…),
  avec sa raison ;
- « **en attente** » — Meta n'a pas encore été lu (ou pas pour cette
  période) ;
- « — » — sans objet (aucun lead, aucune dépense) ;
- un vrai **0** — Meta a été lu, et il ne s'est rien passé.

### 8.5 « À savoir »

Lecture Meta en échec ou trop ancienne, dépense non rattachée, dépense hors
portefeuille exclue, pub commune impossible à répartir, écarts de contrôle,
devise autre que l'euro, et les alertes de chaque bien (conditions, lots sans
prix…). Chaque alerte mène où la régler.

### 8.6 Performance

Quelques milliers de lignes au plus ; les totaux par pub s'agrègent en base
(`crm_pilotage_meta_totaux`), le reste se lit page après page. Chaque requête
reste loin des 8 secondes que la production accorde à l'API.

### 8.7 La suite : 3b

Les chiffres du CRM, par bien et sur la période : § 9.

---

## 9. Étape 3b — les chiffres du CRM, par bien et sur la période

Feu vert de Victor le 23/11/2026 (« Oui va s'y go on attaque ce chantier »,
relayé par la session de l'iMac). **Des nombres seulement** : aucune ligne
d'acquéreur ne quitte la base, aucun nom, téléphone ni e-mail à l'écran, dans
les journaux ou dans les tests. Réservé aux administrateurs, en base comme à
l'écran.

**Installée en production le 28/11/2026, recette conforme sur tous les blocs**
(docs/07 § 17).

### 9.1 Ce que montre la page

- **Vue générale**, section « Le CRM · *période* », entre « Bien par bien » et
  les pubs gagnantes :
  - les définitions, en une phrase, et le nombre de demandes écartées
    (personnes archivées) ;
  - tuiles : **demandes reçues** (et le nombre de personnes), **personnes
    qualifiées**, **visites** (faites, à faire, annulées à part), **offres** ;
    puis **coût par demande, par personne qualifiée, par visite, par offre**,
    chacun avec le nombre qui le divise ;
  - « **Mêmes jours** », quand la période commence avant le CRM (§ 9.2) ;
  - « **Meta et CRM** » : leads comptés par Meta, demandes reliées à une pub,
    demandes en tout ;
  - le graphique des **demandes reçues par jour** (par semaine au-delà de deux
    mois), une couleur par bien — les mêmes que les graphiques Meta ;
  - le tableau **bien par bien** (demandes, personnes, qualifiées, visites,
    offres, leads Meta, demandes d'une pub, coût par demande) et son total en
    **personnes distinctes** ;
  - qualification, provenance, responsable du dossier.
- **Onglet d'un bien**, section « Le CRM », avant « À savoir » : les mêmes
  tuiles pour le bien ; « **Commission en jeu** » (la commission HT du bien, et
  les personnes aujourd'hui en « visite planifiée » et en « offre en cours ») ;
  le graphique ; le **tableau des étapes** (aujourd'hui, atteinte au moins une
  fois, part des personnes arrivées) et les **taux de passage** « dossier
  envoyé → visite planifiée → offre en cours » ; qualification, provenance,
  responsables ; **pub par pub** (demandes, personnes, qualifiées, visites,
  dont faites, offres), avec la part non rattachée ; sous chaque pub, sa
  campagne, ses jours de diffusion chez Meta et le lien « Voir la pub », qui
  distinguent deux pubs de même nom.
- Tant que la migration du 23/11/2026 n'est pas installée (docs/07 § 17),
  seule la section « Le CRM » le dit ; le reste de la page s'affiche.

### 9.2 Les définitions

| Nombre | Définition exacte |
|---|---|
| **Période** | La **date d'arrivée de la demande** : `buyer_interests.created_at`, jour de Paris, du « du » au « au » inclus. |
| **Demandes** | Des **demandes** (`buyer_interests`). Une personne qui demande deux fois compte deux demandes. |
| **Personnes** | Les personnes (`buyer_profiles`) qui ont au moins une demande sur la période. Une personne qui a demandé deux biens compte **dans chacun**, et **une fois au total**. |
| **Archivées** | Les demandes d'une personne archivée (`archive_le` : faux numéro, test, doublon) sont **écartées** partout, et leur nombre est dit. |
| **Étape, qualification** | Celles de la **personne, aujourd'hui** : `buyer_profiles.pipeline_stage` (anciennes clés traduites par `crm_etape_v2`) et `.qualification`. Jamais les colonnes du même nom de `buyer_interests`, jamais `qualification_status` (valeurs par défaut, pas tenues à jour). |
| **Personnes qualifiées** | Qualification « qualifié » ou « gros potentiel », aujourd'hui. |
| **Étape atteinte** | L'étape actuelle, ou toute étape portée par un **événement de la personne** au journal (`audit_events`, `entity_type = 'buyer_profile'`, clé `stage` de `new_value` **ou** de `old_value`, **quel que soit le type** : stade, traitement, offre, résultat, réouverture…) ; « à contacter » pour toute personne arrivée. Une personne passée par une étape compte même si elle en est sortie — y compris quand elle y est arrivée par le formulaire Offre ou Résultat, qui écrivent leurs propres types d'événement. **Part** = atteinte ÷ personnes. **Taux de passage « A → B »**, sur les **mêmes personnes** : passées par A **et** par B ÷ passées par A (jamais au-delà de 100 % ; migration du 28/11/2026, § 9.7). |
| **Visites** | Les tâches `kind = 'visite'` rattachées à une demande comptée (`tasks.interest_id`). La tuile = **à faire** (`a_faire`) + **faites** (`fait`) ; « à venir » = à faire et prévues à partir de maintenant ; annulées (`annule`) à part. |
| **Offres** | Les personnes qui ont atteint « offre en cours » ; les **montants** saisis (`offer_amount_cents`) comptent pour le bien de l'offre (`offer_property_id`). Aucune offre : « aucune offre saisie », jamais 0 €. |
| **Pub d'une demande** | Le premier identifiant **connu de la lecture Meta** (`pilotage_meta_pubs` ∪ `pilotage_meta_insights`) parmi : `meta_ad_id`, `utm_content` (colonne, adresse du formulaire, première visite), `utm_id` (adresse, première visite) ; sinon le **nom exact** d'une pub, s'il n'est porté que par une seule ; sinon la première **campagne** connue parmi `utm_campaign` (colonne, adresses) et `utm_id` ; sinon « **non rattachée** ». Un `utm_id` qui porte l'identifiant d'une campagne (Les Airelles) n'est donc jamais pris pour une pub. `meta_ad_id` n'est pas réécrit. |
| **Provenance** | `utm_source` de la demande, regroupé à l'écran : fb et facebook → Facebook ; ig et instagram → Instagram ; prodigio-site → Site Prodigio ; vide → Non renseignée. |
| **Responsable du dossier** | L'affectation **active de la personne** (`buyer_assignments`, `released_at` vide ; la première s'il y en a plusieurs), ou « sans responsable ». L'équipe du bien (`property_assignments`) est une autre liste, et l'écran le dit. |
| **Mêmes jours** | Les coûts et les leads Meta mis en face des demandes ne comptent la dépense et les leads Meta qu'**à partir de la première demande reçue dans le CRM** pour ce bien (pour le total : la première, tous biens ; personnes archivées exclues), si ce jour est plus tardif que le début de la période : avant, les demandes n'arrivaient pas dans le CRM. L'écran donne ce jour (docs/05, n° 43). |
| **Coût par …** | Pub HT Meta des mêmes jours (celle du bien, part des pubs communes comprise ; au total, celle du portefeuille, dépense non rattachée comprise, hors portefeuille exclu) ÷ le nombre du CRM. Rien à diviser : « — », jamais 0 € ; Meta pas encore lu : « en attente ». |

### 9.3 En base

Cinq fonctions de lecture (migration `20261123170000_pilotage_crm_agregats`,
docs/07 § 17) : `crm_pilotage_crm_par_jour`, `…_cohorte`, `…_par_pub`,
`…_debuts`, et `…_demandes_resolues` qui leur sert de base. Elles :

- ne lisent **aucune colonne personnelle** (un test le vérifie sur la
  migration et sur tout le code du pilotage) ; les quatre que lit la page ne
  rendent **que des comptes** ; `…_demandes_resolues`, leur base, rend une
  ligne par demande faite d'identifiants seulement (demande, bien, personne,
  jour, pub ou campagne, provenance) — la page ne l'appelle pas ;
- s'exécutent **avec les droits de l'appelant** (la RLS s'applique) et
  vérifient d'abord le rôle **administrateur** (`crm_has_role`) ; un manager
  est refusé ; `anon` ne peut pas les appeler ;
- **n'écrivent rien** (aucune table, aucune colonne, aucune donnée touchée) ;
- lisent chaque table une fois par appel : essayées sur dix fois le volume du
  CRM de novembre 2026, 2,5 secondes au plus chacune (la production en
  accorde 8 à l'API). Réécrites pour cela, elles donnaient exactement les
  mêmes chiffres que leur première version (5 500 demandes fictives, quatre
  périodes) ; la lecture élargie du journal (§ 9.2) est venue ensuite, à la
  relecture de la session de l'iMac, et la requête de contrôle la suit.

### 9.4 La recette, bloc par bloc

`scripts/pilotage-crm-controles.sql` : **une seule requête, en lecture
seule**, qui recalcule chaque chiffre directement sur les tables, sans passer
par les fonctions de la page, et ne rend que des comptes (bloc, bien, mesure,
valeur ; « TOTAL » en personnes distinctes ; une mesure absente vaut 0).
Mettre dans `p` les dates de la période affichée (« Dates au choix » est le
plus simple), lancer, comparer :

| Bloc de la page | Lignes du contrôle |
|---|---|
| Tuile « Demandes reçues » et « N personnes » ; tableau bien par bien, colonnes Demandes et Personnes | `01 demandes` · demandes ; `02 personnes` |
| Définitions : « N demandes écartées » | `01 demandes` · demandes archivées écartées |
| Graphique « Demandes reçues » | `03 par jour` (une semaine = la somme de ses jours, du lundi au dimanche) |
| Tuile « Personnes qualifiées » ; liste « Qualification » | `04 qualification` (la tuile = qualifie + gros_potentiel) |
| Étapes, colonne « Aujourd'hui » ; « Commission en jeu » | `05 étape aujourd'hui` |
| Étapes, « Atteinte au moins une fois », part | `06 étape atteinte` (÷ `02 personnes`) |
| Taux de passage « A → B » (« M des N personnes passées par A ») | `14 passage` · A>B (= M) ÷ `06 étape atteinte` · A (= N) |
| Tuile « Visites » (faites, à faire, annulées) | `07 visites` (la tuile = à faire + faites) |
| Tuile « Offres », montants saisis | `08 offres` |
| Liste « Provenance » | `09 provenance` (regroupée à l'écran, § 9.2) |
| Liste « Responsable du dossier » | `10 responsable` (l'identifiant du membre ; son nom à l'écran) |
| « Meta et CRM » : demandes reliées à une pub ; colonne « Demandes d'une pub » | `11 rattachement` · pub |
| Pub par pub (onglet d'un bien), et « Non rattachées : N demande(s) » | `12 pub par pub` ; `11 rattachement` |
| « Mêmes jours » | `13 premier jour du CRM` |
| Leads Meta, coûts | voir ci-dessous |

**Leads Meta et coûts.** Choisir des dates au choix qui commencent au jour
donné par « Mêmes jours » (ou au début de la période s'il est plus tardif) :
la section « Performance Meta » donne alors, pour ces jours, la **pub HT** et
les **leads** du bien (ou du total) ; les nombres du CRM ne bougent pas
(aucune demande avant ce jour). Coût = pub HT ÷ le nombre du CRM, arrondi au
centime à l'affichage.

La recette locale (`scripts/pilotage-crm.sql`, § 9.6) vérifie que cette
requête donne **exactement** les chiffres que la page tire des fonctions.

### 9.5 Limites connues

- **Les offres ne peuvent pas être saisies aujourd'hui** :
  `crm_buyer_record_offer` écrit une étape `offre` qui n'existe plus dans le
  pipeline ; les formulaires « Résultat commercial » et « Rouvrir » de la
  fiche acquéreur sont en panne pour la même raison (docs/05, n° 38). La page
  affiche « aucune offre saisie » et le coût par offre « — », jamais 0 €.
- **« R1 planifié » et « Offre en cours »** n'existent que depuis le
  09/11/2026 (« Offre en cours » avait quitté le pipeline le 14/10/2026) :
  avant, personne ne pouvait les atteindre. L'écran le dit.
- **Le journal** se rattache à la personne, pas au bien : l'étape atteinte
  d'une personne vaut pour chacun de ses biens, comme son étape actuelle. Il
  se lit dans **tout** événement de la personne, avant comme après le
  changement : le formulaire Offre écrit un événement `acquereur_offre`, le
  formulaire Résultat un `acquereur_resultat` (PR #85), et une personne
  passée par l'offre puis déplacée reste comptée.
  Recoupé en production le 23/11/2026 par la session de l'iMac (lecture
  seule, comptes seulement) : chaque personne sortie de « à contacter » a un
  changement d'étape tracé, et le dernier événement donne bien l'étape
  actuelle.
- **Une visite « faite »** est une tâche close : la sauvegarde d'un traitement
  peut clore n'importe quelle tâche, quelle que soit l'activité notée
  (docs/05, n° 39).
- **Les Airelles** : les adresses des pubs portent `utm_id` = l'identifiant de
  la **campagne** (docs/31 annonce celui de la pub). La page retrouve la pub
  par `utm_content` ; si une demande n'a que l'identifiant de campagne, elle
  est rattachée à la campagne (« pub inconnue »). Corriger les paramètres des
  pubs est une décision de Victor (docs/05, n° 40) ; la page n'en dépend pas.
- **Personnes archivées** : écartées partout, leur nombre dit (docs/05,
  n° 41).
- Le « **compterDossiers** » du CRM et sa tuile « En cours » comptent encore
  sur l'ancienne étape `nouveau` : la page Pilotage ne s'en sert pas
  (docs/05, n° 42).
- Relevés à la recette du 28/11/2026 et repris par la suite du 28/11/2026
  (§ 9.7) : deux pubs homonymes d'un même bien donnaient deux lignes de même
  libellé dans « pub par pub » (docs/05, n° 44) ; le taux de passage
  comparait deux groupes différents et pouvait dépasser 100 % (docs/05,
  n° 45).

### 9.6 Recette locale

- `scripts/pilotage-crm.sql`, sur une base locale vierge
  (`scripts/replay-migrations.sh`), lancé depuis la racine du dépôt : droits
  (administrateur seul, manager refusé, jamais `anon`) ; jour de Paris aux
  bornes ; personne archivée exclue ; cohorte par bien et au total ; étapes
  actuelles et atteintes (ancienne clé `visite` traduite) ; visites ; offres ;
  provenance ; responsables ; rattachement par identifiant, par la première
  visite, par nom unique, par campagne ; premier jour du CRM ; enfin, la
  requête de contrôle du § 9.4 donne les chiffres de la page. Tout est
  annulé à la fin.
- Avec la règle `safeupdate` de la production émulée : même résultat (aucune
  écriture).
- `src/modules/pilotage/crm.test.ts` : coûts et leurs états, mêmes jours,
  parts et passages, provenance, graphique ; garde-fous (aucune colonne
  personnelle, rôle vérifié, jamais `anon`, contrôle en lecture seule).

### 9.7 Suite du 28/11/2026 : taux de passage et pubs homonymes

Décidée par Victor le 28/11/2026 (« Oui, PR de suite »), après la recette.
Migration installée en production le 28/11/2026, recette conforme (docs/07
§ 19).

- **Taux de passage sur les mêmes personnes.** La migration
  `20261128110000_pilotage_crm_passages` (docs/07 § 19) remplace la seule
  fonction `crm_pilotage_crm_cohorte` : elle rend en plus, par bien et au
  total, les personnes passées par les **deux** étapes de chaque passage suivi
  (`passages` : « dossier envoyé » → « visite planifiée », « visite
  planifiée » → « offre en cours »). La page en tire le taux (passées par les
  deux ÷ passées par le départ) et l'écrit en clair : « M des N personnes
  passées par « A » ». Tant que la migration n'est pas installée, le taux est
  « manquant », jamais deviné. Contrôle : bloc `14 passage`.
- **Pubs homonymes.** Sous chaque pub de « pub par pub » : sa campagne, ses
  premier et dernier jours de diffusion lus chez Meta, et le lien « Voir la
  pub ». Rien en base : ces informations viennent de la lecture Meta déjà
  enregistrée.

---

## 10. Le budget du formulaire, bien par bien (28/11/2026)

Demande de Victor du 28/11/2026 : « à chaque bien, ça va plus ou moins
dépendre ». Un chalet à 4 M€ ne pose pas la même question qu'un programme à
500 000 €, et un bon lead ne s'y juge pas au même seuil. Les seuils qu'il a
validés pour le portefeuille se saisissent **dans l'application** après
l'installation de la migration, jamais dans le dépôt.

**Le budget reste dans le site** : rien de ce qui suit n'est envoyé à Meta
(§ 10.5).

### 10.1 Le réglage, dans les données du pilotage

Pilotage pub → Données → le bien → **Budget du formulaire**. Une version
porte :

- **les tranches** que le formulaire propose, prises dans l'échelle commune :
  500 000 € – 1 M€, plus d'1 M€, 1 – 2 M€, 2 – 3 M€, plus de 3 M€. « Non, je
  n'ai pas de projet » est **toujours** proposé, en premier, et n'est pas une
  tranche. Les tranches se suivent sans trou ni chevauchement, de la plus
  basse à la plus haute ; la dernière est **ouverte** (« plus de … ») ; quatre
  au plus ;
- **la cible** : le budget minimum d'une demande qui vaut la peine, pris au
  **bas d'une tranche proposée** (une demande est dans la cible si le bas de
  sa réponse l'atteint ; « pas de projet » n'y est jamais) ;
- une date d'effet, un motif, l'auteur et l'heure de saisie.

Comme les conditions : **rien ne se réécrit, rien ne s'efface** ; modifier,
c'est ajouter une version. La version en vigueur un jour donné est la plus
récente par date d'effet sans dépasser ce jour ; à date égale, la dernière
saisie. La règle des tranches et de la cible est tenue par la base
(`pilotage_budget_erreur`, dans la contrainte de la table et dans la fonction
de saisie) et reprise à l'écran pour répondre tout de suite. Le journal
d'audit ne reçoit que le bien et la date d'effet.

**Une proposition d'après le prix**, à valider ou modifier, jamais appliquée
d'office : le prix affiché (vente en un bloc) ou le lot suivi le moins cher
(programme). Sous 2 M€, les tranches d'aujourd'hui (500 000 € – 1 M€, plus
d'1 M€) ; à partir de 2 M€, 1 – 2 M€, 2 – 3 M€, plus de 3 M€. La cible
proposée est le plus haut bas de tranche qui ne dépasse pas le prix.

### 10.2 Le formulaire public

`/bien/<slug>/interet` propose « pas de projet », puis les tranches **en
vigueur aujourd'hui** pour le bien, lues par `buyer_form_budget(slug)` —
ouverte au visiteur, mêmes conditions que le contexte du formulaire
(formulaire actif ou vitrine publiée), et qui ne rend **que les tranches** :
jamais la cible, jamais l'historique.

**Sans réglage, avec un réglage illisible, ou tant que la migration n'est pas
installée, le formulaire garde ses trois réponses d'aujourd'hui** : une panne
ici ne coûte jamais une demande. Un réglage enregistré atteint le formulaire
en une minute au plus (mémoire courte du serveur). L'envoi accepte toute
réponse de l'échelle : une demande commencée avant un changement de réglage
n'est pas refusée.

### 10.3 Dans Pilotage pub : « Le budget déclaré »

Une section de l'onglet de chaque bien, sur la période choisie :

- **les tuiles** : demandes qui ont répondu (sur le total) ; demandes dans la
  cible et leur part ; **coût par demande dans la cible** ; personnes
  qualifiées dans la cible ;
- **par réponse** : demandes, part des réponses, personnes, qualifiées, et si
  la réponse est dans la cible ; une réponse que le formulaire ne propose plus
  reste lue, et le dit ;
- **pub par pub** : demandes, celles qui ont répondu, celles dans la cible,
  leur part, et le coût par demande dans la cible.

LES DÉFINITIONS (dites à l'écran) :

| Notion | Définition |
|---|---|
| Réponse retenue d'une demande | Le budget **corrigé par l'équipe** sur la personne (`buyer_profiles.budget_choice_corrige`), sinon la réponse déclarée (`buyer_interests.budget_choice`) ; aucune des deux : « sans réponse ». |
| Réponse d'une personne | Sa correction, sinon la réponse de sa demande la plus récente **qui en porte une** — la règle de la fiche acquéreur, prise dans le bien, la pub ou le total. Une personne compte une fois. |
| Dans la cible | Le bas de la réponse atteint la cible **en vigueur aujourd'hui** (pour toute période, comme les conditions de commission). « Pas de projet » : jamais — pour Victor, « aucun projet = lead mort » (28/11/2026). Sans réponse : ni dedans ni dehors. |
| Part dans la cible | Demandes dans la cible ÷ demandes **qui ont répondu**. |
| Coût par demande dans la cible | La dépense Meta des **mêmes jours** que le CRM (à partir de sa première demande pour le bien) ÷ ces demandes ; par pub, la dépense de la pub pour ce bien (sa part, si elle est commune). Une ligne « campagne » (pub inconnue) n'a pas de coût : sa dépense est comptée sur les pubs ; une demande non rattachée non plus. |
| Qualifiée | « Qualifié » ou « gros potentiel » aujourd'hui, comme partout dans la page. |

**Sans cible réglée**, les réponses se lisent, mais la part et le coût sont
« manquants » — jamais 0. La période, les personnes archivées écartées et la
pub de chaque demande suivent les définitions du § 9.2.

En base : `crm_pilotage_crm_budget(début, fin)`, SECURITY INVOKER,
administrateur seul, qui ne rend que des comptes par regroupement (`bien`,
`pub`, `total`) et par réponse retenue. Elle s'appuie sur
`crm_pilotage_crm_demandes_resolues` : les demandes et leur pub sont
exactement celles des autres chiffres du CRM.

### 10.4 La recette

`scripts/budget-par-bien-controles.sql` : **une seule requête, en lecture
seule**, qui recalcule les nombres de la section sur les tables, sans passer
par la fonction de la page. Mettre les dates de la période dans `p`, lancer,
comparer :

| Bloc de la page | Lignes du contrôle |
|---|---|
| Tableau « par réponse » (demandes, personnes, qualifiées) ; « TOTAL » en personnes distinctes | `15 budget par réponse` · `<réponse> · demandes / personnes / qualifiées` |
| Tuile « Ont répondu » | la somme des `· demandes` du bien, sauf `(sans réponse)` |
| Demandes dans la cible, part | les `· demandes` dont la réponse est dans la cible (§ 10.3) ÷ « ont répondu » |
| Pub par pub | `16 budget par pub` · `<pub ou campagne> · <réponse> · demandes` |
| Coût par demande dans la cible | la pub HT des mêmes jours (§ 9.4, « Leads Meta et coûts ») ÷ les demandes dans la cible |

Les réponses s'y écrivent par leur clé : `aucun_projet` (« Pas de projet »),
`500k_1m`, `plus_1m`, `1m_2m`, `2m_3m`, `plus_3m`.

Recette locale : `scripts/budget-par-bien.sql` (§ 10.6). Au volume (dix fois
le CRM de novembre 2026, données fictives), la fonction répond comme la
lecture « pub par pub » déjà en place (1,5 s en local), et ses totaux refont
exactement `crm_pilotage_crm_par_pub` et la cohorte.

### 10.5 Rien de budgétaire vers Meta

Les conditions des Outils Meta Business (section 1.h) visent les données
fondées, même indirectement, sur une information financière, et les noms
comme les critères des événements, des conversions et des audiences
(docs/27). Cette section n'envoie rien. Les paliers que Victor a choisis le
28/11/2026 sont construits en essai depuis le 29/11/2026 (étape 4), sous des
noms qui disent ce qu'ils sont ; l'envoi réel attend l'accord écrit de Meta,
la mention du formulaire corrigée et validée (validée le 29/11/2026 ; reste à
dire si elle doit nommer les paliers), et le feu vert explicite de Victor
([05](05-OPEN-QUESTIONS.md), n° 46 et 52). « Qualifié » part chez Meta
depuis le 29/11/2026 (`LeadQualifie`, docs/27). Il reste une décision de
l'équipe sur l'ensemble du dossier, jamais un seuil de budget sous un autre
nom.

### 10.6 Recette locale

- `scripts/budget-par-bien.sql`, sur une base locale vierge
  (`scripts/replay-migrations.sh`), lancé depuis la racine du dépôt : droits
  (l'administrateur règle et lit ; manager et commercial refusés ; `anon` ne
  lit que les tranches, par `buyer_form_budget`) ; règle des tranches et de
  la cible ; motif ; journal sans montant ; rien ne se réécrit, rien ne
  s'efface, et la contrainte tient même hors de la fonction ; le formulaire
  public lit la version en vigueur, pas une version à venir, et rien pour un
  formulaire fermé ou un slug inconnu ; les chiffres par réponse, par bien,
  par pub et au total sur un décor dont chaque réponse est connue ; enfin, la
  requête de contrôle du § 10.4 donne les chiffres de la page. Tout est
  annulé. Même résultat avec la règle `safeupdate` émulée.
- Tests : `src/modules/buyers/funnel/tranches.test.ts` (la règle, ici et en
  base, au mot près), `src/modules/pilotage/budget.test.ts` (cible, part,
  coût, pub par pub, mêmes jours, proposition), le formulaire de saisie et
  le formulaire public.
