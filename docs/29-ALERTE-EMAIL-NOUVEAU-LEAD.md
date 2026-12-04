# Alerte e-mail « nouveau lead » — EN PLACE et VÉRIFIÉE

**Besoin.** Antoine et JC n'ouvrent ni Slack ni WhatsApp. Les alertes n'allaient
que dans Slack : elles partaient, personne ne les lisait.

**En place :** à chaque dépôt, Prodigio appelle un webhook Make dédié, et Make
envoie l'e-mail via le compte Google de l'agence.

```
dépôt → Prodigio OS → webhook Make → routeur → Gmail (agence@indescale.com)
```

## Qui reçoit l'alerte, et pour quel bien

Le routeur du scénario sépare les biens : chacun a sa branche et sa liste. Un
commercial des Airelles ne reçoit donc rien de Cassis, et l'inverse.

| Branche | Biens | Destinataires |
|---|---|---|
| Alerte interne Cassis | Villa Verdun, Villa Jean Jaurès | `adelombares@kprojects.fr`, `casteljc69@gmail.com`, `orofino.nicolas@gmail.com` |
| Alerte interne Les Airelles | Les Airelles aux 2 Alpes | `adelombares@kprojects.fr`, `casteljc69@gmail.com`, `edouard.rowlandson@cimalpes.com`, `lilwen.bergamelli@cimalpes.com` |
| Alerte interne Parc Ducup | Parc Ducup Perpignan | `thibautrazeyre@gmail.com`, `adelombares@kprojects.fr`, `casteljc69@gmail.com` |

La branche Cassis était écrite « tout sauf Les Airelles » : un lead de Perpignan
y tombait donc, et réveillait l'équipe de Cassis. Elle exclut maintenant les
deux biens nommément.

⚠️ **CES LISTES SONT ÉCRITES DANS MAKE, PAS DANS LE CRM.** Le récapitulatif de
8 h 30 / 13 h / 17 h 30, lui, déduit ses destinataires de qui suit le bien
(`crm_recap_recipients`) : confier un bien à quelqu'un suffit. L'alerte
instantanée n'a pas encore cette mécanique, donc **ajouter ou retirer quelqu'un
demande les deux gestes** — le CRM pour le récapitulatif, le scénario `9990198`
pour l'instantané. Les deux listes devront un jour venir de la base.

## Le premier contact à l'acquéreur

Une seconde famille de branches appelle, par bien, un sous-scénario qui écrit
AU PROSPECT. Celui-là part de la connexion `contact@prodigio.fr` (id 14723864)
et porte un **Reply-To à deux adresses** : le commercial du bien, et
`contact@prodigio.fr`. Une réponse atteint donc les deux, et rien ne se perd si
l'un est absent.

| Bien | Sous-scénario | Signé par | Reply-To |
|---|---|---|---|
| Villa Verdun, Jean Jaurès | `10034711` | — | — |
| Les Airelles | `10117802` | Édouard Rowlandson | `edouard.rowlandson@cimalpes.com`, `contact@prodigio.fr` |
| Parc Ducup | `10288656` | Thibaut Razeyre | `thibautrazeyre@gmail.com`, `contact@prodigio.fr` |

Chaque sous-scénario tient sa propre réserve anti-doublon (`JCAN IMMO` 200888,
`Les Airelles` 206909, `Parc Ducup` 218110), clé = `sha256` de l'adresse : un
prospect ne reçoit jamais deux fois le premier contact d'un même bien.

⚠️ **Le Parc Ducup est branché mais MUET.** Le routeur lui passe un
`brochure_url` VIDE, et le sous-scénario exige `https://` avant d'envoyer :
tant que le site n'est pas en ligne, aucun e-mail ne part — plutôt qu'un
e-mail portant un lien mort. Mettre l'adresse de la brochure dans le module 12
du routeur suffit à l'allumer.

Lilwen Bergamelli (Cimalpes, elle rappelle les leads des Airelles avec Édouard)
a été ajoutée à la branche Airelles le 4 décembre 2026. Elle n'a **pas** de
compte CRM et ne reçoit **pas** le récapitulatif : l'alerte instantanée seule.
L'adresse initialement transmise était `@cimapes.com`, domaine qui ne résout
pas — c'est `@cimalpes.com`, celui d'Édouard, qui est branché.

## Le piège à ne jamais réintroduire

`buyer_form_webhook_url` (en base, par bien) **n'est plus appelé**. Dans
`universal-submit.ts`, l'accusé de réception prend le chemin SMSFactor dès que
le jeton existe — et **sort de la fonction** :

```ts
if (isSmsFactorConfigured()) { …envoyerSms(…); return; }
if (!config.webhookUrl) return;        // ← jamais atteint
…envoyerAccuseDepot(…)                 // ← code mort en production
```

Y brancher une alerte produirait des e-mails qui ne partent jamais, et une
attente silencieuse de plus. L'alerte équipe a donc son **webhook dédié**,
appelé explicitement : `ALERTE_LEAD_WEBHOOK_URL`.

Les deux webhooks enregistrés en base pointent d'ailleurs vers un compte Make
**introuvable** (ni Indescale, ni celui connecté) — vestige sans effet, puisque
plus rien ne les appelle.

## Le montage

| Pièce | Référence |
|---|---|
| Compte Make | Indescale Agency, `agence@indescale.com`, zone `eu2`, team `2752388` |
| Webhook | « Prodigio — alerte nouveau lead », id `4443795` |
| Scénario | « Prodigio — Nouveau lead → e-mail Antoine & JC », id `9990198`, **actif** |
| Connexion Gmail | id `14675983`, `agence@indescale.com`, expire le **16/04/2027** |
| Variable Vercel | `ALERTE_LEAD_WEBHOOK_URL` (production + preview) |
| Expéditeur affiché | « Prodigio OS » |

⚠️ **La connexion Google expire le 16 avril 2027.** Passé cette date, les
alertes s'arrêtent — en silence, comme toujours. À réautoriser avant.

## Côté code

| Élément | Où |
|---|---|
| Point d'entrée unique des deux tunnels | `alerterEquipe()` dans `notifications/alerte-email.ts` |
| Chemin actif | `alerterEquipeParWebhook()` — prime quand la variable existe |
| Chemin de repli | `alerterEquipeParEmail()` — Lumail, prêt mais sans transport |
| Convertisseurs | `ficheLeadUniverselle()` et `ficheLeadHistorique()` |
| Branchements | `universal-submit.ts` (landings) et `submit.ts` (historique) |

**Jamais les deux canaux** : deux canaux actifs, c'est Antoine qui reçoit deux
fois la même alerte. Le webhook prime, sinon l'e-mail Lumail, sinon rien.

Le chemin Lumail reste en place pour le jour où l'on voudra sortir de Make :
trois variables (`LUMAIL_API_KEY`, `LUMAIL_FROM_EMAIL`, `ALERTES_LEADS_EMAILS`)
et on bascule sans redévelopper.

## Vérifié / pas vérifié au 16/10/2026

- ✅ webhook → Make → Gmail : vérifié le 16/10 par un envoi de test.
- ✅ **Prodigio → webhook** : vérifié le 19/10 sur la production. **48 exécutions
  du scénario, toutes en `SUCCESS`**, du 17/10 05 h 15 au 19/10 09 h 36, aucun
  échec. La chaîne complète fonctionne sur de vrais dépôts.

Si les alertes s'arrêtent un jour, regarder dans cet ordre : la connexion
Google (elle **expire le 16/04/2027**), puis le scénario `9990198` (actif ?),
puis la variable `ALERTE_LEAD_WEBHOOK_URL` en production.

## Canal de repli, si Make lâche

Le **SMS est déjà branché** (`SMSFACTOR_API_TOKEN` et `SMSFACTOR_SENDER` en
production, transport `smsfactor.ts` écrit et utilisé tous les jours pour
l'accusé au prospect). C'est le seul canal activable sans aucune action de
l'utilisateur : il ne manque que les numéros d'Antoine et JC.
