-- ---------------------------------------------------------------------------
-- UNE COULEUR DE BOUTON PAR BIEN
--
-- `--uf-accent: #5c7488` etait code en dur dans globals.css, donc partage par
-- TOUS les tunnels : passer le bouton au rouge pour Perpignan l'aurait passe
-- au rouge pour Cassis et pour les 2 Alpes. La couleur devient un reglage du
-- bien, et les biens sans reglage ne bougent pas d'un pixel.
--
-- LE FORMAT EST CONTRAINT. La valeur finit dans un attribut `style` : une
-- chaine libre y serait une injection CSS. D'ou la contrainte ci-dessous, ET
-- une seconde verification cote code (`public-queries.ts`, `universal-form.tsx`)
-- — une contrainte de base se leve d'un `alter table`, une regle de rendu non.
--
-- LE SURVOL NE SE REGLE PAS, IL SE CALCULE. Ne poser que `--uf-accent`
-- laisserait `--uf-accent-hover` au bleu commun : le bouton rouge deviendrait
-- bleu sous la souris. Le composant assombrit l'accent de 18 %.
-- ---------------------------------------------------------------------------

alter table public.property_public_config
  add column if not exists buyer_form_accent text;

alter table public.property_public_config
  drop constraint if exists property_public_config_buyer_form_accent_hex;

alter table public.property_public_config
  add constraint property_public_config_buyer_form_accent_hex
  check (buyer_form_accent is null or buyer_form_accent ~ '^#[0-9a-fA-F]{6}$');

comment on column public.property_public_config.buyer_form_accent is
  'Couleur du bouton du formulaire acquereur pour ce bien, en #RRGGBB. Nul : la couleur par defaut de globals.css.';

-- La fonction de contexte expose la couleur. Elle n'expose toujours PAS
-- l'adresse de la brochure, seulement sa disponibilite.
create or replace function public.buyer_form_context(p_slug text)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select case
    when c.property_id is null then null
    when coalesce(c.buyer_form_status, 'inactif') <> 'actif'
         and c.publication_status <> 'publie' then null
    else jsonb_build_object(
      'slug', c.slug,
      'public_name', case when c.publication_status = 'publie' then c.public_name end,
      'published', c.publication_status = 'publie',
      'brochure_available', c.buyer_form_brochure_url is not null,
      'accent', c.buyer_form_accent,
      'allowed_origins', to_jsonb(coalesce(c.buyer_form_allowed_origins, '{}')))
  end
  from public.property_public_config c
  where lower(c.slug) = public.normalize_public_slug(p_slug)
  limit 1;
$function$;

-- Le Parc Ducup prend le rouge de sa brochure. Les autres biens restent nuls,
-- donc inchanges.
update public.property_public_config c
   set buyer_form_accent = '#B23A26'
  from public.properties p
 where p.id = c.property_id and p.project_name ilike '%ducup%';
