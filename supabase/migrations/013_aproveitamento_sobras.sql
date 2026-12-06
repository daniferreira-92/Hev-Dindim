-- ============================================================================
-- MIGRAÇÃO 013: Aproveitamento de Sobras / Produção com Custo Parcial
-- 1. Adiciona `usou_estoque_previo` (boolean, padrão false) e
--    `economia_sobras` (numeric, padrão 0) na tabela `public.producao`.
-- 2. Adiciona `usa_ingrediente_base_estocavel` (boolean, padrão false) e
--    `ingrediente_base_nome` (text) na tabela `public.receitas`.
-- ============================================================================
-- INSTRUÇÕES:
-- 1. Acesse o SQL Editor no painel do Supabase
-- 2. Cole todo este script e clique em "Run"
-- ============================================================================

-- 1. Atualizar tabela `public.producao`
ALTER TABLE public.producao
  ADD COLUMN IF NOT EXISTS usou_estoque_previo BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS economia_sobras NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (economia_sobras >= 0);

CREATE INDEX IF NOT EXISTS idx_producao_sobras
  ON public.producao(user_id, usou_estoque_previo, data_producao DESC);

-- 2. Atualizar tabela `public.receitas` (identificação opcional de ingrediente base estocável)
ALTER TABLE public.receitas
  ADD COLUMN IF NOT EXISTS usa_ingrediente_base_estocavel BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ingrediente_base_nome TEXT;
