-- ============================================================================
-- MIGRAÇÃO 006: Precificação por Custo/Hora (Custos Fixos + Mão de Obra)
-- Cria `configuracoes_negocio` (id=1), adiciona `tempo_preparo_horas` em `receitas`
-- e atualiza a view `vw_receitas_custos` com toda a lógica de Custo por Hora.
-- ============================================================================
-- INSTRUÇÕES:
-- 1. Acesse o SQL Editor no painel do Supabase
-- 2. Cole todo este script e clique em "Run"
-- ============================================================================

-- 1. Criar tabela configuracoes_negocio (registro único com id = 1)
CREATE TABLE IF NOT EXISTS public.configuracoes_negocio (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  custos_fixos_mensais NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (custos_fixos_mensais >= 0),
  salario_desejado NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (salario_desejado >= 0),
  dias_trabalhados_mes INTEGER NOT NULL DEFAULT 20 CHECK (dias_trabalhados_mes > 0 AND dias_trabalhados_mes <= 31),
  horas_trabalhadas_dia INTEGER NOT NULL DEFAULT 4 CHECK (horas_trabalhadas_dia > 0 AND horas_trabalhadas_dia <= 24),
  total_horas_mes INTEGER GENERATED ALWAYS AS (
    dias_trabalhados_mes * horas_trabalhadas_dia
  ) STORED,
  custo_fixo_hora NUMERIC(12, 4) GENERATED ALWAYS AS (
    ROUND((custos_fixos_mensais / (dias_trabalhados_mes * horas_trabalhadas_dia))::NUMERIC, 4)
  ) STORED,
  custo_mao_obra_hora NUMERIC(12, 4) GENERATED ALWAYS AS (
    ROUND((salario_desejado / (dias_trabalhados_mes * horas_trabalhadas_dia))::NUMERIC, 4)
  ) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS set_configuracoes_negocio_updated_at ON public.configuracoes_negocio;
CREATE TRIGGER set_configuracoes_negocio_updated_at
  BEFORE UPDATE ON public.configuracoes_negocio
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- Insere o registro inicial único (id = 1) com base nos números da sua planilha
-- (Você poderá editar esses valores livremente pela tela do sistema!)
INSERT INTO public.configuracoes_negocio (
  id,
  custos_fixos_mensais,
  salario_desejado,
  dias_trabalhados_mes,
  horas_trabalhadas_dia
)
VALUES (1, 217.50, 1200.00, 20, 4)
ON CONFLICT (id) DO NOTHING;

-- Ativar Row Level Security (RLS) em configuracoes_negocio
ALTER TABLE public.configuracoes_negocio ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "configuracoes_negocio_select_auth" ON public.configuracoes_negocio;
CREATE POLICY "configuracoes_negocio_select_auth" ON public.configuracoes_negocio
  FOR SELECT TO authenticated
  USING (id = 1);

DROP POLICY IF EXISTS "configuracoes_negocio_insert_auth" ON public.configuracoes_negocio;
CREATE POLICY "configuracoes_negocio_insert_auth" ON public.configuracoes_negocio
  FOR INSERT TO authenticated
  WITH CHECK (id = 1);

DROP POLICY IF EXISTS "configuracoes_negocio_update_auth" ON public.configuracoes_negocio;
CREATE POLICY "configuracoes_negocio_update_auth" ON public.configuracoes_negocio
  FOR UPDATE TO authenticated
  USING (id = 1)
  WITH CHECK (id = 1);

-- 2. Adicionar tempo_preparo_horas e garantir margem_lucro_desejada em receitas
ALTER TABLE public.receitas
  ADD COLUMN IF NOT EXISTS tempo_preparo_horas NUMERIC(10, 4) NOT NULL DEFAULT 1.0 CHECK (tempo_preparo_horas >= 0),
  ADD COLUMN IF NOT EXISTS margem_lucro_desejada NUMERIC(6, 2) NOT NULL DEFAULT 25.00 CHECK (margem_lucro_desejada >= 0);

-- 3. Recriar a view vw_receitas_custos com a lógica completa de Custo por Hora
DROP VIEW IF EXISTS public.vw_receitas_custos;

CREATE VIEW public.vw_receitas_custos
WITH (security_invoker = TRUE) AS
WITH base AS (
  SELECT
    r.id,
    r.user_id,
    r.nome,
    r.descricao,
    r.categoria,
    r.rendimento,
    r.unidade_rendimento,
    r.tempo_preparo_horas,
    r.margem_lucro_desejada,
    r.ativo,
    r.created_at,
    r.updated_at,
    COALESCE(cn.custo_fixo_hora, 0.0000)::NUMERIC AS custo_fixo_hora,
    COALESCE(cn.custo_mao_obra_hora, 0.0000)::NUMERIC AS custo_mao_obra_hora,
    COALESCE(SUM(ri.quantidade_usada * i.custo_unitario), 0.00)::NUMERIC AS custo_insumos_total
  FROM public.receitas r
  LEFT JOIN public.receita_ingredientes ri ON ri.receita_id = r.id
  LEFT JOIN public.insumos i ON i.id = ri.insumo_id
  LEFT JOIN public.configuracoes_negocio cn ON cn.id = 1
  GROUP BY
    r.id,
    cn.custo_fixo_hora,
    cn.custo_mao_obra_hora
),
calculado AS (
  SELECT
    b.*,
    (b.custo_insumos_total / b.rendimento) AS custo_insumos_un_raw,
    ((b.tempo_preparo_horas * b.custo_fixo_hora) / b.rendimento) AS custo_fixo_un_raw,
    ((b.tempo_preparo_horas * b.custo_mao_obra_hora) / b.rendimento) AS custo_mao_obra_un_raw,
    ((b.tempo_preparo_horas * (b.custo_fixo_hora + b.custo_mao_obra_hora)) / b.rendimento) AS custo_tempo_un_raw
  FROM base b
),
final AS (
  SELECT
    c.*,
    (c.custo_insumos_un_raw + c.custo_tempo_un_raw) AS custo_total_un_raw,
    ((c.custo_insumos_un_raw + c.custo_tempo_un_raw) * (1 + (c.margem_lucro_desejada / 100.0))) AS preco_venda_raw
  FROM calculado c
)
SELECT
  f.id,
  f.user_id,
  f.nome,
  f.descricao,
  f.categoria,
  f.rendimento,
  f.unidade_rendimento,
  f.tempo_preparo_horas,
  f.margem_lucro_desejada,
  f.ativo,
  ROUND(f.custo_fixo_hora, 4) AS custo_fixo_hora,
  ROUND(f.custo_mao_obra_hora, 4) AS custo_mao_obra_hora,
  ROUND(f.custo_insumos_total, 2) AS custo_insumos_total,
  ROUND(f.custo_insumos_total + (f.tempo_preparo_horas * (f.custo_fixo_hora + f.custo_mao_obra_hora)), 2) AS custo_total,
  ROUND(f.custo_insumos_un_raw, 4) AS custo_insumos_unidade,
  ROUND(f.custo_fixo_un_raw, 4) AS custo_fixo_unidade,
  ROUND(f.custo_mao_obra_un_raw, 4) AS custo_mao_obra_unidade,
  ROUND(f.custo_tempo_un_raw, 4) AS custo_tempo_unidade,
  ROUND(f.custo_total_un_raw, 4) AS custo_total_unitario,
  ROUND(f.custo_total_un_raw, 4) AS custo_unitario,
  ROUND(f.preco_venda_raw, 2) AS preco_sugerido_venda,
  ROUND(f.preco_venda_raw - f.custo_total_un_raw, 2) AS lucro_liquido_unidade,
  CASE
    WHEN f.preco_venda_raw > 0 THEN
      ROUND(((f.preco_venda_raw - f.custo_total_un_raw) / f.preco_venda_raw) * 100.0, 2)
    ELSE 0.00
  END AS porcentagem_lucro_real,
  f.created_at,
  f.updated_at
FROM final f;
