-- CINQUIEME ORIGINE : « DIT AU TELEPHONE, SAISI AVEC L'AIDE DE L'IA ».
--
-- L'etape 4 fait lire la note d'appel par un modele, qui PROPOSE des valeurs de
-- fiche de recherche. Rien ne s'ecrit sans qu'un humain ait coche. Restait une
-- question qu'il ne fallait pas traiter a la legere : sous quelle origine
-- enregistrer ce qu'il a coche ?
--
-- PAS `ia`. L'origine dit d'ou vient l'INFORMATION, pas qui a clique. Quand le
-- commercial coche « budget 800 000 », il confirme que la personne l'a dit au
-- telephone ; le modele n'a fait que le lire dans la note. Ecrire `ia` ferait
-- apparaitre « Propose par l'IA, a valider » sur une valeur qu'un humain vient
-- precisement de valider, et `origineFiable()` la rejetterait de toute
-- proposition de bien. L'origine `ia` reste pour une extraction ecrite SANS
-- relecture — ce que le produit ne fait pas, et la contrainte
-- `deduit_non_valide` continue d'interdire de la dire validee.
--
-- PAS `appel` TOUT COURT NON PLUS. Ce serait vrai, mais ca effacerait une
-- information utile : le jour ou un commercial conteste une valeur (« je n'ai
-- jamais dit 800 000 »), savoir qu'elle a ete proposee puis cochee, et non
-- tapee champ par champ, change le diagnostic. Ce CRM garde cette trace
-- partout ailleurs ; il n'y a pas de raison de la perdre ici.
--
-- D'OU `appel_assiste`, qui dit exactement les deux choses. Elle se valide
-- comme `appel` : un humain a confirme.

-- 1. LA LISTE DES ORIGINES, ecrite une seule fois.
--    Elle etait recopiee a deux endroits — la contrainte de la table et le
--    controle en tete de `crm_buyer_criteres_enregistrer`. Deux copies, c'est
--    deja une de trop : c'est exactement la copie en dur de la liste des champs
--    qui a failli faire echouer l'enregistrement du frein, hier.
create or replace function public.crm_criteres_origines()
returns text[] language sql immutable
set search_path to 'public', 'pg_temp'
as $fn$
  select array['bien_clique','formulaire','appel','appel_assiste','ia']::text[];
$fn$;

comment on function public.crm_criteres_origines() is
  'Les cinq provenances possibles d''un groupe de champs de la fiche de recherche. Lue par la contrainte de buyer_criteria_sources ET par crm_buyer_criteres_enregistrer : une seule liste.';

revoke all on function public.crm_criteres_origines() from public;
revoke all on function public.crm_criteres_origines() from anon;
grant execute on function public.crm_criteres_origines() to authenticated;
grant execute on function public.crm_criteres_origines() to service_role;

-- 2. QUELLES ORIGINES PEUVENT PORTER UNE VALIDATION.
--    Une deduction n'est pas validee par celui qui l'a declenchee : ni le clic
--    sur un bien, ni une proposition de modele ecrite sans relecture.
--
--    AU PASSAGE, UN DEFAUT REEL EST CORRIGE. La fonction d'enregistrement
--    testait `p_origine = 'ia'` pour decider d'ecrire la validation, alors que
--    la contrainte, elle, refuse AUSSI `bien_clique`. Un appel avec
--    `p_origine => 'bien_clique'` aurait donc ete rejete par la base avec une
--    violation de contrainte — pas une erreur metier lisible. Personne ne
--    l'appelait ainsi ; la fonction et la contrainte lisent desormais la meme
--    regle, et le cas ne peut plus diverger.
create or replace function public.crm_origine_se_valide(p_origine text)
returns boolean language sql immutable
set search_path to 'public', 'pg_temp'
as $fn$
  select p_origine is null or p_origine not in ('bien_clique','ia');
$fn$;

comment on function public.crm_origine_se_valide(text) is
  'Vrai quand une provenance peut porter valide_le / valide_par. Faux pour bien_clique et ia : une deduction n''est pas validee par celui qui l''a declenchee.';

revoke all on function public.crm_origine_se_valide(text) from public;
revoke all on function public.crm_origine_se_valide(text) from anon;
grant execute on function public.crm_origine_se_valide(text) to authenticated;
grant execute on function public.crm_origine_se_valide(text) to service_role;

-- 3. LES DEUX CONTRAINTES LISENT LES FONCTIONS, au lieu d'en garder une copie.
alter table public.buyer_criteria_sources
  drop constraint if exists buyer_criteria_sources_origine_check;
alter table public.buyer_criteria_sources
  add constraint buyer_criteria_sources_origine_check
  check (origine = any (public.crm_criteres_origines()));

alter table public.buyer_criteria_sources
  drop constraint if exists buyer_criteria_sources_deduit_non_valide;
alter table public.buyer_criteria_sources
  add constraint buyer_criteria_sources_deduit_non_valide
  check (public.crm_origine_se_valide(origine) or (valide_le is null and valide_par is null));
