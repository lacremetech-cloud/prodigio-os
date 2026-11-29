# Conversions Meta (API de conversions)

Trois conversions ordinaires remontent vers Meta, émises **depuis le
serveur**, au moment du fait métier ; les signaux de l'étape 4 s'y ajoutent
(section suivante) :

| Ce qu'on suit            | Événement Meta         | Déclencheur réel                               |
| ------------------------ | ---------------------- | ---------------------------------------------- |
| Prospect                 | `Lead`                 | une demande est déposée depuis un tunnel       |
| Inscription terminée     | `CompleteRegistration` | le dossier entre à l’étape « En discussion »   |
| Rendez-vous programmé    | `Schedule`             | le dossier entre à l'étape « Visite planifiée », ou une visite est inscrite à l'agenda |

### D'où elles partent (depuis le 28/11/2026)

| Geste dans le CRM | Inscription terminée | Rendez-vous programmé |
| --- | --- | --- |
| Glisser la carte (Kanban), changer l'étape d'une demande | entrée en discussion | entrée en visite planifiée |
| « Planifier une visite » | — | toujours |
| Panneau « Enregistrer et suivant » (`crm_buyer_enregistrer`) | entrée en discussion | entrée en visite planifiée, ou visite inscrite (une seule fois si les deux) |
| Ancien panneau de traitement | entrée en discussion | entrée en visite |

Le panneau « Enregistrer et suivant », le plus utilisé, **n'envoyait rien**
jusqu'au 28/11/2026 (étape 4 du pilotage, PR « réparer »). La règle suit ce que
la base a écrit (l'étape avant et après, la visite réellement inscrite), pas le
seul choix fait à l'écran. Sans bien précis (« Général »), la conversion se
rattache à la demande la plus récente de la personne.

## Les nouveaux signaux de l'étape 4

Décidés par Victor le 28/11/2026 (noms validés le même jour), construits en
essai. **En essai, rien ne part chez Meta** : le journal note ce qui serait
parti (`simulee`), ou pourquoi cela ne partirait pas (`hors_production`,
`sans_correspondance`, `deja_envoyee`).

**État en production :**

- `LeadQualifie`, `Contact` et `SubmitApplication` : **envoi réel depuis le
  29/11/2026 à 13 h 17** (`META_CAPI_SIGNAUX=envoi`, en Production seulement).
  Victor l'a décidé le même jour à 13 h 00 (« le texte validé suffit »). À sa
  demande, la session de l'iMac a posé la variable et lancé le redéploiement
  de la production, du même code ; Victor a fait lui-même la vérification
  d'identité demandée par Vercel.
- Paliers de budget : **toujours en essai** (`META_CAPI_PALIERS` n'est pas
  posé), jusqu'aux trois conditions de la section suivante.

| Ce qu'on suit | Événement | Déclencheur réel | Identifiant | Interrupteur |
| --- | --- | --- | --- | --- |
| Qualifié | `LeadQualifie` | la personne devient « qualifié » ou « gros potentiel » (panneau, ancien traitement, qualification) | `leadqualifie-<demande>` | `META_CAPI_SIGNAUX` |
| R1 planifié | `Contact` | le dossier entre en « R1 planifié » (Kanban, panneau) | `contact-<demande>` | `META_CAPI_SIGNAUX` |
| Offre | `SubmitApplication` | une offre est enregistrée (la demande du bien de l'offre) | `offre-<demande>` | `META_CAPI_SIGNAUX` |
| Paliers de budget | `LeadBudgetAuMoins500k`, `…1M`, `…2M`, `…3M` | au dépôt, un par palier que la réponse **déclarée** atteint (cumulatifs) | `<palier>-<demande>` | `META_CAPI_PALIERS` |

- **Chaque signal ne s'essaie qu'une fois** par demande (`crm_meta_conversion_deja_simulee`) ;
  un essai ne compte pas comme un envoi : au passage à l'envoi réel, il partira.
  En essai, un signal déjà essayé **n'écrit rien** (une ligne `deja_envoyee`
  se lirait comme un envoi) : sa première ligne `simulee` suffit.
- **Aucun montant ne part**, jamais : un palier porte son nom, qui dit ce qu'il
  est, et le bien, comme les autres conversions. `LeadQualifie` ne porte ni
  montant ni réponse de budget.
- **Les interrupteurs** se posent dans Vercel, par Victor lui-même : seule la
  valeur `envoi` envoie vraiment — les espaces autour sont ignorés, la casse
  non (« Envoi » garde l'essai) ; toute autre valeur, ou l'absence, garde
  l'essai. `/api/health` dit l'état des deux (`signaux_meta` : « essai » ou
  « envoi »). `META_CAPI_PALIERS=envoi` n'est posé **qu'aux trois
  conditions** de la section suivante. Pour tous les signaux, la mention du
  formulaire vient d'abord : corrigée et validée le 29/11/2026 (dernière
  section).
- **Un interrupteur ne vaut qu'après un redéploiement**, et la Skew Protection
  (1 jour, dernière section) sert encore l'ancien déploiement aux onglets
  ouverts avant. Un onglet du CRM ouvert avant le changement écrit donc
  `simulee` sans rien envoyer, et rien ne relance ensuite ces signaux. Après
  chaque changement d'interrupteur, faire recharger la page du CRM à
  l'équipe.

## Pourquoi côté serveur

Les bloqueurs, le refus des cookies tiers et iOS font disparaître une part
importante des événements du pixel navigateur. Surtout, nos formulaires vivent
dans une **iframe** : les cookies de la page d'atterrissage nous sont de toute
façon inaccessibles. Ici, une conversion part quand elle a lieu — pas quand un
script a pu s'exécuter.

Les deux dernières conversions n'ont d'ailleurs **aucun équivalent navigateur** :
elles se produisent dans le CRM, des jours après la visite du site.

## Configuration

Deux variables, en production uniquement (Vercel) — **décocher « Preview »** :

```
META_CAPI_PIXEL_ID=<identifiant du pixel>
META_CAPI_ACCESS_TOKEN=<jeton de l'API de conversions>
```

Le jeton se crée dans le **Gestionnaire d'événements → votre pixel → Paramètres
→ API de conversions → Générer un jeton d'accès**. Il donne le droit d'écrire
dans le pixel : il se traite comme un mot de passe et se révoque depuis le
Business Manager.

Absentes, **aucune conversion n'est émise** et l'application fonctionne à
l'identique. C'est volontaire : une preview ne doit jamais polluer les
statistiques d'un compte publicitaire.

**Hors du déploiement de production, rien ne part, même si les variables sont
là** (depuis le 28/11/2026). Elles étaient aussi posées pour les aperçus ; or un
aperçu écrit dans la base de production : une demande de recette y aurait
compté un vrai Lead. Le code vérifie désormais `VERCEL_ENV = production`, et le
journal note `hors_production`.

Pour vérifier, le temps d'un test, renseigner `META_CAPI_TEST_EVENT_CODE` avec
le code affiché dans **Événements de test**. ⚠️ Laissé en place, il écarte les
événements des statistiques réelles — à retirer après la vérification.

## Ce qui est envoyé

Jamais une coordonnée en clair. L'e-mail, le téléphone et le nom sont
normalisés puis hachés en SHA-256 (`hash.ts`) ; seules les empreintes partent.
Meta compare ces empreintes aux siennes : c'est ce qui rattache la conversion à
la campagne, sans qu'une adresse lisible circule.

S'y ajoute le `fbclid` relevé sur l'URL d'arrivée, reconstitué au format du
cookie `_fbc`. **C'est le signal d'attribution le plus fort dont nous
disposions** : il relie la conversion à la publicité exacte, des semaines plus
tard, sans dépendre d'aucun cookie. Il est conservé avec la demande, et relu
pour les conversions ultérieures.

L'IP et le user-agent ne partent qu'au dépôt du formulaire (`Lead`, et les
paliers de budget le jour où ils partiront) : c'est le seul moment où le
navigateur est celui du prospect. Pour les conversions du CRM, le navigateur
présent est celui du commercial — l'envoyer dégraderait la correspondance au
lieu de l'améliorer.

La visite d'une page de bien part aussi du serveur (`PageView`,
`/api/mesure/visite`), appelée par une balise de la vitrine : l'IP, le
navigateur, l'adresse de la page et le `fbclid` quand la visite vient d'une
publicité ; aucune coordonnée, le visiteur n'en a donné aucune. Elle n'est
pas notée au journal des envois.

## Dédoublonnage

Chaque événement porte un `event_id` déterministe :

- `lead-<id de la demande>` — une demande, une conversion ;
- `qualifie-<id du dossier>` — un dossier n'entre en discussion qu'une fois ;
  y revenir plus tard ne recompte pas la conversion. Meta ne dédoublonne un
  même identifiant que sur **48 heures** : depuis le 28/11/2026, le serveur
  demande d'abord au journal si la conversion est déjà partie
  (`crm_meta_conversion_deja_envoyee`), et n'envoie rien si c'est le cas
  (`deja_envoyee` au journal) ;
- `visite-<id du dossier>-<date>` — un retour en visite des mois plus tard est
  une vraie seconde conversion ; glisser la carte deux fois le même jour n'en
  est pas une (même vérification au journal). L'identifiant porte le **jour du
  geste** : une visite replanifiée un autre jour (panneau ou « Planifier une
  visite ») renvoie donc un « rendez-vous programmé ». Et si l'étape d'avant
  ne peut pas être lue au moment de l'enregistrement, une personne déjà en
  visite planifiée peut en renvoyer un un autre jour.

Si un pixel navigateur est ajouté plus tard sur les pages d'atterrissage, il
devra réutiliser ces mêmes identifiants pour que Meta dédoublonne.

## Le journal des envois

`meta_conversion_log` garde le résultat de chaque envoi : `envoyee`, ou le
motif — `non_configure`, `hors_production`, `deja_envoyee`,
`sans_correspondance`, `refus`, `erreur`, `simulee`. **Aucun client ne le lit
directement** : en production, le rôle `authenticated` n'a pas le droit de
lecture de la table (la politique de lecture existe, sans effet sans ce
droit). Il se lit par l'éditeur SQL de Supabase, et l'application ne lui pose
que des questions par des fonctions qui rendent un booléen
(`crm_meta_conversion_deja_envoyee`, `crm_meta_conversion_deja_simulee`). Il
ne s'écrit que par `crm_meta_conversion_log`.

**Il n'est plus ouvert au public** (28/11/2026). La fonction était exécutable
sans compte, donc n'importe qui pouvait y écrire. Le dépôt public du
formulaire en a besoin pour tracer son `Lead` : sans session, elle n'accepte
plus que le `Lead` d'une demande réelle, arrivée il y a moins de quinze
minutes, et pas encore tracée ; tout le reste est ignoré, sans erreur. Avec
une session, il faut être **de l'équipe** (adhésion active) : l'inscription
libre est ouverte dans Supabase Auth, et un compte créé de l'extérieur ne doit
rien écrire — surtout pas une fausse conversion « partie », que la question
« déjà partie ? » lirait.

**Contrôle** : `scripts/conversions-meta-controles.sql` (lecture seule) met,
semaine par semaine, les faits du CRM (demandes, entrées en discussion,
entrées en visite et visites inscrites, qualifications — panneau et ancien
bouton « Qualifier » —, entrées en R1 planifié, offres, paliers déclarés) en
face du journal. Recette locale : `scripts/conversions-meta.sql`.

## Le rattrapage des 7 derniers jours

Jusqu'au 28/11/2026, le panneau « Enregistrer et suivant » n'envoyait rien :
des entrées « en discussion » et « visite planifiée » n'ont jamais été
signalées. Meta n'accepte un événement que s'il a moins de 7 jours ; au-delà,
c'est perdu.

**Pilotage pub → Meta Ads → « Rattrapage des conversions »**, réservé à
l'administrateur, en deux gestes :

1. **« Voir ce qui partirait »** : n'envoie rien. La liste des faits du CRM de
   la fenêtre (7 jours moins une heure de marge) — entrées en discussion, en
   visite planifiée et en R1 planifié, qualifications et offres lues au
   journal d'audit, visites inscrites à l'agenda — dont la conversion n'est
   pas déjà partie (la question est posée à
   `crm_meta_conversion_deja_envoyee`, identifiant par identifiant). Le type,
   la date et le bien ; aucune donnée personnelle.
2. **L'envoi**, seulement après la case « Victor a donné son feu vert » : le
   serveur recalcule la liste, et n'envoie rien si elle a changé depuis
   l'aperçu. Chaque conversion part avec **l'heure réelle du fait** et le
   **même identifiant qu'à l'ordinaire** (`qualifie-<demande>`,
   `visite-<demande>-<jour du fait>`, `leadqualifie-<demande>`,
   `contact-<demande>`, `offre-<demande>`) : Meta dédoublonne, et le serveur
   vérifie d'abord qu'elle n'est pas déjà partie. Sans demande notée, la
   demande la plus récente de la personne au moment du fait ; pour une offre,
   la demande du bien de l'offre. Tout s'écrit au journal.

**Les trois signaux du CRM se rattrapent depuis le 29/11/2026**, à la demande
de Victor : la personne devenue « qualifié » ou « gros potentiel » (panneau)
ou passée au statut « qualifié » par l'ancien bouton « Qualifier » de la
fiche ; l'entrée en « R1 planifié » ; l'offre enregistrée. Trois règles :

- seulement quand `META_CAPI_SIGNAUX` est sur « envoi » : en essai, ils
  s'affichent à part et ne partent pas ;
- un « qualifié » ne se rattrape que si la personne l'est encore aujourd'hui,
  jugé sur le champ qui a porté le fait (la qualification du panneau, ou le
  statut de l'ancien bouton) : l'équipe a pu revenir sur sa décision, et Meta
  apprendrait d'un signal retiré ;
- un fait de plus de 7 jours ne part pas. Meta refuse un `event_time` de plus
  de 7 jours, et l'envoyer à la date du jour fausserait la mesure.

Les `Lead` manquants sont plus anciens que 7 jours : aucun ne se rattrape. Les
paliers de budget ne se rattrapent jamais.

**Rattrapage des signaux du CRM fait le 29/11/2026**, en production, sur le
feu vert de Victor : l'aperçu suivant ne montrait plus rien à rattraper.

**Fait le 29/11/2026**, en production, sur le feu vert de Victor : l'aperçu
suivant ne montrait plus rien à rattraper.

## Une mesure ne casse jamais le métier

Aucun appel n'est bloquant : tout part après la réponse, et les erreurs sont
avalées avec un simple avertissement. Un Meta injoignable ne retarde pas un
dépôt, ne fait pas échouer un changement d’étape, ne bloque pas un déplacement de
carte.

Un événement sans e-mail, téléphone ni `fbclid` n'est **pas** envoyé : il serait
compté sans jamais être rattaché à personne, et fausserait la lecture des
campagnes.

## Ce qui ne part jamais chez Meta : le budget

Les conditions des Outils Meta Business (section 1.h, lues à la source le
28/11/2026) interdisent de transmettre des données qui comprennent des
informations financières **ou qui en sont tirées, directement ou
indirectement** ; les **noms et les critères** des événements, des conversions
personnalisées et des audiences ne doivent ni refléter ces informations, ni
les laisser deviner, ni en dépendre. Depuis le 02/09/2025, Meta restreint
d'office les conversions personnalisées qui suggèrent une situation
financière.

D'où trois règles, pour l'étape 4 et après :

- **Un événement fondé sur la réponse de budget porte un nom qui le dit**
  (« au moins 1 M€ », par exemple), jamais un nom neutre (« LeadPalier1 ») :
  un nom neutre ne ferait que cacher le critère au contrôle de Meta. Victor a
  choisi les paliers le 28/11/2026 et rapporte le même jour un accord **oral**
  de Meta : selon son interlocuteur, le budget d'un projet immobilier n'entre
  pas dans les informations visées. Aucun écrit à ce jour. Les paliers peuvent
  donc être construits **en simulation** — rien ne part, le journal note ce
  qui serait parti. **L'envoi réel attend trois conditions** : l'accord
  **écrit** de Meta entre les mains de Victor (un accord oral ne protège pas
  le compte si le contrôle automatique bloque la conversion ou si un examen
  vient plus tard), la mention du formulaire corrigée et validée par un
  juriste (validée le 29/11/2026 ; reste à dire si elle doit nommer les
  paliers, ci-dessous), puis son feu vert explicite pour le premier envoi
  (docs/05, n° 46). Validé par Victor le 28/11/2026, avec les noms
  `LeadBudgetAuMoins500k`, `LeadBudgetAuMoins1M`, `LeadBudgetAuMoins2M` et
  `LeadBudgetAuMoins3M` ; construits en essai (interrupteur
  `META_CAPI_PALIERS`, section précédente).
- **« A un projet » n'est pas un critère neutre** tant qu'il est tiré de la
  question du budget : toutes les réponses « oui » sont des tranches qui
  commencent à 500 000 €. Victor a choisi le 28/11/2026 de ne pas séparer la
  question : « aucun projet = lead mort ». Aucun signal « projet déclaré » à
  part ; avec le formulaire d'aujourd'hui, le palier « au moins 500 000 € »
  vaut toute demande sauf « pas de projet », aux mêmes conditions que les
  autres paliers (docs/05, n° 47).
- **« Qualifié » est une décision de l'équipe** sur l'ensemble du dossier :
  projet réel, sérieux, délai, adéquation au bien. Ce n'est jamais un seuil
  de budget recopié sous un autre nom, et l'événement ne porte ni montant ni
  réponse de budget. Qu'il corresponde souvent aux bons budgets est une
  conséquence observée, pas son critère.

Aujourd'hui, rien de budgétaire ne part : le budget déclaré se lit dans
Prodigio OS, pub par pub (docs/33 § 10).

## L'information affichée au prospect

Une phrase sous les champs du formulaire universel, sans case à cocher
(docs/25).

**v1 (septembre 2026), devenue inexacte** : « Vos coordonnées servent
uniquement à répondre à votre demande et à vous transmettre la brochure. Elles
ne sont pas cédées à des tiers. » Transmettre une empreinte de l'e-mail à Meta
pour mesurer les campagnes est une communication à un tiers, même hachée.

**v2, validée par Victor, juriste, le 29/11/2026**, telle que proposée : une
phrase courte, au même endroit, sans case à cocher. Elle a été validée sur une
fiche du même jour, qui décrit ce qui part chez Meta champ par champ, les
autres services qui reçoivent les coordonnées et les questions ouvertes
ci-dessous.

> Vos coordonnées servent à répondre à votre demande et à vous envoyer la
> brochure. Pour mesurer et améliorer nos publicités, une empreinte de ces
> coordonnées et vos données de connexion (adresse IP, navigateur, clic
> publicitaire) sont transmises à Meta. Elles ne sont jamais vendues.

> Your details are used to answer your enquiry and send you the brochure. To
> measure and improve our advertising, a hashed version of these details and
> your connection data (IP address, browser, ad click) are shared with Meta.
> They are never sold.

« Elles ne sont jamais vendues » est un engagement de Prodigio, confirmé par
Victor le même jour. Le texte français vit dans `universal.ts`
(`UNIVERSAL_PRIVACY_NOTICE`), l'anglais dans `langue.ts` ; un test les garde
mot pour mot : en changer un mot demande une nouvelle validation et une
nouvelle version (`UNIVERSAL_CONSENT_NOTICE_VERSION`).

**La preuve suit la langue affichée.** Chaque demande conserve le texte montré
et sa version, suffixée par la langue : `buyer-universal-v2-2026-11-fr` ou
`buyer-universal-v2-2026-11-en`. Jusque-là, une demande remplie en anglais
gardait le texte français et la version `buyer-universal-v1-2026-09`, sans
langue : pour ces demandes, la preuve ne dit pas dans quelle langue la mention
a été lue.

**Un onglet resté ouvert pendant une mise en ligne.** Le texte et sa version
sont posés par le serveur (`buildUniversalPayload`), pas par le navigateur :
un onglet ouvert avant un changement de mention, qui envoie sa demande après,
pourrait faire enregistrer un texte que la personne n'a pas lu. La
**Skew Protection** de Vercel règle ce cas. Elle était déjà active sur le
projet, avec une durée maximale de 12 heures (constaté dans Vercel le
29/11/2026 à 12 h 17, sans aucun événement de modification au journal
d'activité du projet). Victor l'a fixée à **1 jour** le même jour, à
12 h 24, après quatre minutes à 30 jours : avec 30 jours, un onglet du CRM
laissé ouvert aurait gardé l'ancien code, donc sans les réparations, jusqu'à
son rechargement. La durée se compte depuis la création de chaque
déploiement. Pendant ce jour, l'onglet ancien envoie sa demande à son propre
déploiement, qui enregistre le texte qu'il affichait. Au-delà, il parle au
déploiement du moment. Si l'identifiant de l'action n'a pas changé (clé de
construction gardée 14 jours dans le cache de construction, ou fixée par
`NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`), la demande est acceptée et la preuve
dit le nouveau texte. Sinon, elle est refusée (erreur serveur à l'écran) et la
personne recharge la page. À chaque changement de mention : vérifier que la
protection est toujours active. Une preuve indépendante du déploiement, où le
formulaire enverrait la version affichée, n'a pas été retenue le 29/11/2026 :
la protection suffit.

**Restent ouverts** (questions de la fiche que le texte ne règle pas) :

- les personnes inscrites sous la v1 : leurs conversions suivantes (entrée en
  discussion, visite programmée) partent ;
- les paliers de budget : la mention doit-elle dire que la tranche déclarée
  part chez Meta ? À trancher avant `META_CAPI_PALIERS=envoi` (docs/05,
  n° 46) ;
- la vitrine, qui signale chaque visite à Meta (`PageView`) : quelle
  information y afficher ;
- le responsable du traitement (docs/05, n° 15), que la mention courte ne
  nomme pas.
