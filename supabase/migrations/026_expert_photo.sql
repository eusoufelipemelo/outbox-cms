-- 026: foto do especialista que assina os artigos (E-E-A-T).
-- Aparece no quadro do autor do blog (API pública: author_profile.photo) e no JSON-LD (Person.image).
alter table public.clients add column if not exists expert_photo_url text;
