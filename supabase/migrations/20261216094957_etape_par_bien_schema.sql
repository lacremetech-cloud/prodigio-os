-- L'ETAPE REVIENT SUR LE BIEN, SANS DEFAIRE LA REPRISE DU 14/10/2026.
--
-- Le 14 octobre 2026 l'etape a ete deplacee sur la personne pour une bonne
-- raison : deplacer la carte « Verdun » laissait la carte « Jean Jaures » en
-- arriere, et deux cartes a des etapes differentes designaient un seul homme a
-- rappeler. Le probleme d'aujourd'hui est le symetrique : une seule etape pour
-- tous ses biens, et le pipe d'un bien compte des visites prevues sur un autre.
--
-- Cette migration ne retire rien a la personne. Elle redonne une etape vivante
-- a chaque manifestation, avec LE MEME VOCABULAIRE des neuf etapes — le depot
-- impose « une seule liste d'etapes », une liste restreinte cote bien la
-- violerait. La personne garde la sienne, desormais calculee comme le plus
-- avance de ses biens, et l'interface continue de la lire jusqu'a ce qu'elle
-- soit basculee. Rien ne change donc a l'ecran aujourd'hui.

-- 1. De quoi marquer un doublon sans rien detruire.
--    `contacts.doublon_probable_de` est deja la convention maison : on marque,
--    on ne supprime pas. `buyer_interests` n'avait pas son equivalent, ce qui
--    rendait tout dedoublonnage irreversible — donc impossible a faire.
alter table public.buyer_interests
  add column if not exists doublon_de uuid references public.buyer_interests(id);

comment on column public.buyer_interests.doublon_de is
  'Renseigne quand cette ligne redouble une autre manifestation du meme couple (personne, bien) : elle pointe celle qui fait foi. La ligne est conservee — ses activites, sa conversion Meta et sa cle d''idempotence restent verifiables.';

create index if not exists buyer_interests_doublon_de_idx
  on public.buyer_interests (doublon_de) where doublon_de is not null;

-- 2. Sauver l'etat fige d'avant la reprise AVANT de le recouvrir.
--    `src/modules/buyers/crm/reprise.ts` l'affiche comme de l'histoire sur la
--    fiche. Il ne vit que dans `pipeline_stage`, que l'etape 4 va reecrire.
alter table public.buyer_interests
  add column if not exists etape_figee_avant_reprise text;

comment on column public.buyer_interests.etape_figee_avant_reprise is
  'L''etape que portait cette manifestation avant la reprise du 14/10/2026, dans son vocabulaire d''origine. Renseignee uniquement pour les manifestations anterieures a la reprise, les seules ou elle veut dire quelque chose. Lecture seule : c''est une archive.';

update public.buyer_interests
   set etape_figee_avant_reprise = pipeline_stage
 where created_at < timestamptz '2026-10-14 19:00:00+00'
   and etape_figee_avant_reprise is null;

-- 3. Liberer la contrainte : elle est restee sur les huit valeurs d'avant.
alter table public.buyer_interests
  drop constraint if exists buyer_interests_pipeline_stage_check;

-- 4. Remettre une etape vivante sur chaque manifestation.
--
--    DEUX COHORTES, DEUX REGLES — et non une recopie uniforme.
--
--    • AVANT la reprise, l'etape de la manifestation etait reelle et propre au
--      bien. On la garde, traduite dans le vocabulaire actuel. C'est ce qui
--      preserve l'historique du tableur Eliom (chalet Mitja, 01/06/2026) :
--      Eleonore Sauerwein reste « en discussion » sur Verdun et garde sur Mitja
--      l'etat ou ce dossier s'etait arrete.
--
--    • APRES la reprise, la colonne n'a jamais porte que sa valeur par defaut :
--      elle ne decrit rien. La seule information disponible est l'etape de la
--      personne, et on la recopie sur TOUS ses biens.
--
--      Recopier sur tous, et non sur le plus recent : les notes montrent que le
--      commercial vend plusieurs biens a la meme personne, exprement. Son
--      e-mail de premier contact est consigne comme « (Jean Jaures + Verdun,
--      mention proprietaire) », et a Franck Charie-Marsaines il propose
--      « les enchainer sur une meme visite ». Faire repartir les autres biens a
--      « a contacter » effacerait un travail reellement fait.
update public.buyer_interests bi
   set pipeline_stage = case
         when bi.created_at < timestamptz '2026-10-14 19:00:00+00'
           then public.crm_etape_v2(bi.pipeline_stage)
         else coalesce(bp.pipeline_stage, public.crm_etape_v2(bi.pipeline_stage))
       end
  from public.buyer_profiles bp
 where bp.id = bi.buyer_profile_id;

--    Les manifestations sans dossier acquereur : rien a recopier, on traduit.
update public.buyer_interests
   set pipeline_stage = public.crm_etape_v2(pipeline_stage)
 where buyer_profile_id is null;

-- 5. La contrainte et la valeur par defaut, sur les neuf etapes.
--    La valeur par defaut est posee explicitement : une contrainte resserree
--    sans que le defaut ne suive avait deja coute une soiree de leads, le
--    visiteur lisant « Une erreur est survenue » pendant que rien ne
--    s'enregistrait (cf. `buyer_attach_interest`).
alter table public.buyer_interests
  alter column pipeline_stage set default 'a_contacter';

alter table public.buyer_interests
  add constraint buyer_interests_pipeline_stage_check
  check (pipeline_stage = any (public.crm_etapes_acquereur()));
