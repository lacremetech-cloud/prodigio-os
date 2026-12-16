-- MARQUER LES DOUBLONS, ET CORRIGER CE QUE LES NOTES DEMENTENT.

-- 1. LES DOUBLONS DE FORMULAIRE.
--
--    Un meme couple (personne, bien) peut avoir plusieurs lignes. Elles ne se
--    valent pas : 17 groupes tiennent dans les 24 h — un double clic, deux
--    onglets, un renvoi dans la foulee — tandis que 14 groupes s'etalent sur
--    une a plusieurs semaines. Ceux-la NE SONT PAS des doublons : la personne
--    est revenue sur le meme bien, et les fondre effacerait precisement ce
--    fait. Seuls les premiers sont marques.
--
--    On marque, on ne supprime pas : une ligne en trop porte sa cle
--    d'idempotence, parfois une activite, et le plus souvent une conversion
--    Meta deja envoyee. Ces trois choses doivent rester verifiables.
with garde as (
  select distinct on (buyer_profile_id, property_id)
         id, buyer_profile_id, property_id, created_at
    from public.buyer_interests
   where buyer_profile_id is not null
   order by buyer_profile_id, property_id, created_at, id)
update public.buyer_interests bi
   set doublon_de = g.id
  from garde g
 where bi.buyer_profile_id = g.buyer_profile_id
   and bi.property_id = g.property_id
   and bi.id <> g.id
   and bi.created_at - g.created_at < interval '24 hours'
   and bi.doublon_de is null;

-- 2. CE QUE LES NOTES DEMENTENT.
--
--    Philippe Richoux, Les Airelles aux 2 Alpes. La recopie lui a pose
--    « visite planifiee » sur les deux biens. Or trois traces concordent pour
--    dire que la visite portait sur Villa Verdun : la piste d'audit du 26/11
--    (carte tiree du pipe de Verdun), la tache « Visite du bien » du 30/11
--    rattachee a Verdun, et la note du 01/12 — « Visite effectuee le 30/11 […]
--    est-il possible de creer une piscine a l'arriere de la maison ». Sa
--    demande sur Les Airelles est du 12/12, douze jours APRES cette visite, et
--    n'a jamais ete travaillee : elle est a contacter.
update public.buyer_interests bi
   set pipeline_stage = 'a_contacter'
  from public.buyer_profiles bp, public.contacts c, public.properties p
 where bi.buyer_profile_id = bp.id
   and bp.contact_id = c.id
   and bi.property_id = p.id
   and c.email = 'richoux.philippe@gmail.com'
   and p.project_name = 'Les Airelles aux 2 Alpes'
   and bi.pipeline_stage = 'visite_planifiee';
