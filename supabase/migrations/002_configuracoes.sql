-- ============================================================================
-- MIGRAÇÃO 002: Tabela de Configurações (Identidade Visual e Textos)
-- Cole e execute este script no SQL Editor do Supabase.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.configuracoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  nome_site TEXT NOT NULL DEFAULT 'Tabela Dindin',
  subtitulo_menu TEXT NOT NULL DEFAULT 'Gestão de Doces',
  login_titulo TEXT NOT NULL DEFAULT 'Descubra o lucro real de cada receita e lote produzido.',
  login_subtitulo TEXT NOT NULL DEFAULT 'Cadastre seus insumos uma única vez, monte fichas técnicas com precificação automática e acompanhe o faturamento do seu negócio em tempo real.',
  tema_id TEXT NOT NULL DEFAULT 'framboesa',
  cor_primaria TEXT NOT NULL DEFAULT '#c23b5a',
  cor_destaque TEXT NOT NULL DEFAULT '#e0657f',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_configuracoes_user_id ON public.configuracoes(user_id);

DROP TRIGGER IF EXISTS set_configuracoes_updated_at ON public.configuracoes;
CREATE TRIGGER set_configuracoes_updated_at
  BEFORE UPDATE ON public.configuracoes
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- Ativar Row Level Security (RLS)
ALTER TABLE public.configuracoes ENABLE ROW LEVEL SECURITY;

-- Leitura: o próprio usuário autenticado lê sua configuração
DROP POLICY IF EXISTS "configuracoes_select_own" ON public.configuracoes;
CREATE POLICY "configuracoes_select_own" ON public.configuracoes
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- Leitura pública apenas para carregar nome, textos e cores na tela de login
DROP POLICY IF EXISTS "configuracoes_select_public_login" ON public.configuracoes;
CREATE POLICY "configuracoes_select_public_login" ON public.configuracoes
  FOR SELECT TO anon
  USING (TRUE);

-- Escrita: somente o próprio usuário autenticado pode inserir, atualizar ou excluir
DROP POLICY IF EXISTS "configuracoes_insert_own" ON public.configuracoes;
CREATE POLICY "configuracoes_insert_own" ON public.configuracoes
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "configuracoes_update_own" ON public.configuracoes;
CREATE POLICY "configuracoes_update_own" ON public.configuracoes
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "configuracoes_delete_own" ON public.configuracoes;
CREATE POLICY "configuracoes_delete_own" ON public.configuracoes
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);
