-- ============================================================================
-- MIGRAÇÃO 003: Logotipo (logo_url) + Bucket Público `brand-assets` no Storage
-- Cole e execute este script no SQL Editor do Supabase.
-- ============================================================================

-- 1. Adicionar coluna logo_url na tabela configuracoes (caso ainda não exista)
ALTER TABLE public.configuracoes
  ADD COLUMN IF NOT EXISTS logo_url TEXT;

-- 2. Criar (ou atualizar) o bucket público `brand-assets` no Supabase Storage
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'brand-assets',
  'brand-assets',
  TRUE,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = TRUE,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp'];

-- 3. Políticas de acesso (RLS) do bucket `brand-assets`

-- Leitura pública (permite exibir o logotipo na tela de login e no painel)
DROP POLICY IF EXISTS "brand_assets_public_read" ON storage.objects;
CREATE POLICY "brand_assets_public_read" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'brand-assets');

-- Upload: apenas o usuário autenticado pode enviar na sua própria pasta (<user_id>/...)
DROP POLICY IF EXISTS "brand_assets_auth_insert" ON storage.objects;
CREATE POLICY "brand_assets_auth_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'brand-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Atualização: apenas na própria pasta do usuário
DROP POLICY IF EXISTS "brand_assets_auth_update" ON storage.objects;
CREATE POLICY "brand_assets_auth_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'brand-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'brand-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Exclusão: apenas na própria pasta do usuário
DROP POLICY IF EXISTS "brand_assets_auth_delete" ON storage.objects;
CREATE POLICY "brand_assets_auth_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'brand-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
