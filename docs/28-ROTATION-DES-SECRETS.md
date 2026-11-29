# Rotation des secrets — procédure et registre

## Pourquoi ce document

Des secrets de production ont circulé dans un canal non prévu pour eux
(conversation d'assistance, copier-coller). Un secret qui a quitté son coffre
doit être considéré comme **public**, même si rien ne prouve qu'il a été
utilisé : on ne rattrape pas une valeur, on la remplace.

Ce document liste ce qui est à renouveler, dans quel ordre, et ce qui casse
pendant l'opération. Il sert aussi de modèle pour les prochaines fois.

## Règle qui vaut pour toutes les lignes

**Une variable modifiée dans Vercel ne prend effet qu'au build suivant.**
Changer la valeur sans redéployer laisse l'ancienne en service : on croit avoir
tourné la clé, et c'est encore l'ancienne qui ouvre. Après chaque rotation,
redéployer, puis vérifier `GET /api/health` — il annonce quelles intégrations
sont configurées, sans jamais révéler une valeur.

**Les anciens déploiements restent joignables un jour.** La Skew Protection
de Vercel est active sur le projet, avec une durée maximale d'un jour depuis
le 29/11/2026 (docs/27), comptée depuis la création de chaque déploiement.
Elle envoie une requête qui porte l'identifiant d'un ancien déploiement vers
ce déploiement-là, avec son ancien code et ses anciennes valeurs. Cela vaut
pour un onglet resté ouvert, mais aussi pour quiconque envoie cet identifiant
exprès. Deux conséquences :

- une rotation n'est complète que si l'ancienne valeur est **révoquée chez le
  fournisseur**. Remplacer la valeur dans Vercel et redéployer ne suffit pas :
  les anciens déploiements la gardent encore un jour ;
- après un **correctif de sécurité dans le code**, couper les déploiements
  plus anciens avec le seuil de la Skew Protection, dans les réglages du
  projet Vercel. Sinon, l'ancienne version reste utilisable jusqu'à un jour.

## À renouveler

| # | Secret | Où | Ce qui casse en attendant | Priorité |
|---|--------|----|---------------------------|----------|
| 1 | Mot de passe CRM de JC | Prodigio OS → profil, ou réinitialisation par e-mail | Rien : la session en cours reste valide | **Immédiate** |
| 2 | Mot de passe CRM d'Antoine | idem | Rien | **Immédiate** |
| 3 | Webhook Slack entrant (acquéreurs) | Slack → l'app → *Incoming Webhooks* : supprimer l'URL, en créer une neuve → `SLACK_BUYER_LEADS_WEBHOOK_URL` dans Vercel | Les alertes « nouvelle demande » ne partent plus jusqu'au redéploiement. Le dépôt lui-même continue de fonctionner | Haute |
| 4 | Jeton Meta — API de conversions | Business Manager → Gestionnaire d'événements → *Conversions API* : révoquer, régénérer → `META_CAPI_ACCESS_TOKEN` | Les conversions ne remontent plus à Meta : l'optimisation des campagnes se dégrade si la coupure dure | Haute |
| 5 | Clé secrète Supabase (`sb_secret_…`) | Supabase → Settings → API Keys → *Rotate* → `SUPABASE_SECRET_KEY` | Invitations d'utilisateurs et documents de mandat (Storage privé) désactivés jusqu'au redéploiement. Le CRM, lui, n'en dépend pas | Haute |
| 6 | Identifiants SMSFactor (compte) | SMSFactor → mot de passe du compte | Rien tant que le jeton d'API reste valide | Moyenne |
| 7 | Les deux webhooks Make | Make → chaque scénario → régénérer l'URL du déclencheur, mettre à jour l'appelant | Le scénario concerné ne se déclenche plus | Moyenne |
| 8 | Identifiants Académie Florale | Le service concerné | Hors Prodigio OS | Moyenne |
| 9 | Mots de passe du compte de recette `recette.claude@prodigio.fr` (deux valeurs, gardées dans mon bac à sable) | Prodigio OS → profil du compte, ou réinitialisation par e-mail | Rien : le compte est déjà neutralisé et ne se connecte plus | Basse |
| 10 | Mot de passe choisi pour `orofino.nicolas@gmail.com` | Le compte n'existe pas encore : passer par l'invitation, qui laisse la personne choisir le sien | Rien | **Ne pas l'utiliser** |
| ~~11~~ | ~~Jeton du récapitulatif de leads (`RECAP_LEADS_TOKEN`)~~ — **fait le 6 novembre** : valeur renouvelée, et déplacée dans un trousseau Make (elle ne figure plus dans le blueprint du scénario) | — | — | **Réglée** |
| 12 | Mot de passe CRM d'Édouard ROWLANDSON (Cimalpes) | Prodigio OS → profil, ou lien de réinitialisation envoyé par un administrateur | Rien : il se reconnecte avec le sien | **Haute** — posé le 6 novembre à la demande du propriétaire, après avoir circulé dans une conversation et dans une commande SQL. Court et devinable (nom de la société). À faire changer par Édouard à sa première connexion |

**Non concerné :** le jeton d'API SMSFactor n'a jamais transité par la
conversation — il a été posé directement dans Vercel. Rien à faire, sauf
rotation de principe.

Les deux valeurs de la ligne 9 ont été affichées en clair dans une
conversation de travail le 19 octobre 2026, par moi, en inspectant mes propres
fichiers de recette : la règle du dernier paragraphe vaut aussi pour les
secrets qu'on croit sans importance. Le compte étant déjà neutralisé, rien
n'est exposé qui puisse servir — la ligne est là pour que le renouvellement ne
soit pas oublié le jour où ce compte serait réactivé.

Le mot de passe de la ligne 10 a ete dicte dans une conversation de travail le
22 octobre 2026, pour un compte a creer. Il n'a jamais ete pose nulle part, et
il ne doit pas l'etre : l'invitation laisse la personne choisir le sien, ce
qui supprime le probleme au lieu de le gerer. Voir
`29-AJOUTER-UN-COMMERCIAL.md`.

> **Note du 6 novembre — réglée le même jour.** Le jeton du récapitulatif
> était écrit en clair dans le blueprint du scénario Make, visible de
> quiconque ouvrait le scénario ou lisait l'API Make. Il a été renouvelé et
> déplacé dans un trousseau Make (`apikeyauth`) : le blueprint ne le contient
> plus, et la valeur exposée ne vaut plus rien. Voir
> `30-RECAPITULATIF-PAR-BIEN.md`.

## Pilotage pub — les secrets de la lecture Meta (12 novembre 2026)

Inscrits au registre dès leur création, **sans avoir circulé** : Victor les
crée et les colle lui-même dans Vercel (Settings → Environment Variables) ;
aucune valeur ne passe par une conversation ni par le dépôt, qui est public.
Voir [33-PILOTAGE-PUB.md](33-PILOTAGE-PUB.md) § 7.4.

| Variable | Où la créer, où la renouveler | Ce qui casse si elle manque ou est révoquée | Droits |
|---|---|---|---|
| `META_ADS_READ_TOKEN` | Business Manager → Paramètres de l'entreprise → Utilisateurs système → « Prodigio » → *Générer un jeton*, application **Demetrias Ads API**, droit **`ads_read` seul** ; pour renouveler : en générer un neuf, le coller, redéployer, puis révoquer l'ancien | La lecture du matin s'arrête et le dit (« jeton refusé ») ; les chiffres déjà lus restent affichés. Les conversions, le CRM, les dépôts ne sont **pas** touchés | Lecture seule : ne peut rien écrire chez Meta. **Jamais** remplacé par `META_CAPI_ACCESS_TOKEN`, qui écrit dans le pixel |
| `META_AD_ACCOUNT_ID` | Gestionnaire de publicités → identifiant du compte (avec ou sans `act_`) | Lecture désactivée (« lecture Meta non configurée ») | Pas un secret au sens strict, mais tenu hors du dépôt public |
| `CRON_SECRET` | Une longue suite aléatoire — 64 caractères avec `openssl rand -hex 32` ; en dessous de 16, la route reste fermée — posée en **Production** ; Vercel Cron l'envoie lui-même à la route | La lecture automatique du matin n'a plus lieu (la route répond « introuvable » sans secret, « refusé » avec un mauvais) ; le bouton « Lire Meta maintenant » marche toujours | N'ouvre que la route `/api/pilotage/meta/synchro`, qui ne fait que lire Meta et écrire les chiffres du pilotage |

**Posées le 22/11/2026** par Victor : les deux premières en Production et
Preview, `CRON_SECRET` en Production seulement. Elles sont pour l'instant en
type « Config » : **à repasser en « Secret »**, pour que leur valeur ne soit
plus relisible dans Vercel.

Contrôle après pose ou rotation, une fois redéployé : `GET /api/health` →
`"meta_lecture_pub": true` et `"lecture_du_matin": true`.

## Ordre conseillé

1. **Les deux mots de passe CRM** (1 et 2). Ce sont les seuls qui donnent accès
   aux données des acquéreurs : nom, téléphone, e-mail de personnes réelles.
   Rien ne casse, rien n'attend — à faire en premier.
2. **La clé Supabase** (5), puis redéployer.
3. **Slack** (3) et **Meta** (4), puis redéployer. Les deux peuvent se faire
   dans le même redéploiement que 5.
4. **SMSFactor**, **Make**, **Académie Florale** (6, 7, 8) — à leur rythme.

## Vérification après coup

```
curl -s https://go.prodigio.fr/api/health
```

Les intégrations configurées doivent rester `true`. Une qui passe à `false` signale
une variable mal recopiée — l'application se désactive proprement plutôt que
d'échouer en silence, mais la fonction est alors hors service.

## Ce qu'on ne fait plus

Un secret ne se colle pas dans une conversation, un ticket, un message ou un
commit, même temporairement, même « juste pour vérifier ». Les valeurs se
posent directement là où elles servent — Vercel, Supabase, Slack — et se
lisent depuis là. Lorsqu'un outil a besoin d'une valeur, on lui donne un accès,
pas la valeur.
