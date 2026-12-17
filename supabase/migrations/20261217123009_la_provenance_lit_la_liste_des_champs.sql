-- UNE CONTRAINTE QUI RECOPIAIT UNE LISTE, ET L'A LAISSÉE DERRIÈRE ELLE.
--
-- `crm_criteres_champs()` existe précisément pour dire une fois quels champs
-- la fiche de recherche connaît. La contrainte de `buyer_criteria_sources`,
-- elle, en gardait une copie écrite à la main. Résultat : la migration qui
-- vient d'ajouter le groupe « frein » à la fonction a bien ouvert l'écriture
-- du champ, mais la provenance de ce champ serait refusée au premier
-- enregistrement — exactement la divergence que la fonction devait empêcher.
--
-- Le correctif ne consiste pas à ajouter « frein » à la copie. Il consiste à
-- supprimer la copie : la contrainte lit désormais la fonction, comme celle du
-- frein lit `crm_freins()`. Le prochain champ ajouté n'aura plus deux endroits
-- à mettre d'accord.
--
-- Rien n'est perdu : les onze valeurs d'avant sont les onze premières que la
-- fonction rend, aucune ligne existante ne devient invalide.
alter table public.buyer_criteria_sources
  drop constraint if exists buyer_criteria_sources_champ_check;

alter table public.buyer_criteria_sources
  add constraint buyer_criteria_sources_champ_check
  check (champ = any (public.crm_criteres_champs()));
