-- ============================================================================
-- MIGRAÇÃO 007: Custos Reais (Petrolina-PE) + Novo Modelo de Lotes de Produção
-- 1. Cria `configuracoes_globais` (id=1) com valores reais pré-preenchidos
-- 2. Atualiza `receitas` com `requer_fogo`, `rendimento_esperado` e `margem_lucro_desejada`
-- 3. Evolui `producao` para suportar memória de cálculo completa por lote
-- ============================================================================
-- INSTRUÇÕES:
-- 1. Acesse o SQL Editor no painel do Supabase
-- 2. Cole todo este script e clique em "Run"
-- ============================================================================

-- 1. Criar tabela configuracoes_globais (registro único id = 1)
CREATE TABLE IF NOT EXISTS public.configuracoes_globais (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  -- Água
  fatura_agua NUMERIC(12, 2) NOT NULL DEFAULT 114.00 CHECK (fatura_agua >= 0),
  percentual_rateio_agua NUMERIC(6, 2) NOT NULL DEFAULT 10.00 CHECK (percentual_rateio_agua >= 0 AND percentual_rateio_agua <= 100),
  -- Energia Elétrica
  tarifa_kwh NUMERIC(10, 4) NOT NULL DEFAULT 1.0700 CHECK (tarifa_kwh >= 0),
  consumo_freezer_kwh NUMERIC(10, 2) NOT NULL DEFAULT 60.00 CHECK (consumo_freezer_kwh >= 0),
  percentual_uso_freezer NUMERIC(6, 2) NOT NULL DEFAULT 50.00 CHECK (percentual_uso_freezer >= 0 AND percentual_uso_freezer <= 100),
  consumo_liquidificador_kwh NUMERIC(10, 2) NOT NULL DEFAULT 1.60 CHECK (consumo_liquidificador_kwh >= 0),
  -- Meta mensal de produção/vendas
  meta_vendas_mensal INTEGER NOT NULL DEFAULT 300 CHECK (meta_vendas_mensal > 0),
  -- Gás de cozinha
  valor_botijao_gas NUMERIC(12, 2) NOT NULL DEFAULT 116.00 CHECK (valor_botijao_gas >= 0),
  custo_gas_por_lote NUMERIC(12, 4) NOT NULL DEFAULT 0.3000 CHECK (custo_gas_por_lote >= 0),
  -- Mão de obra (Pró-labore)
  salario_desejado NUMERIC(12, 2) NOT NULL DEFAULT 1200.00 CHECK (salario_desejado >= 0),
  dias_trabalhados INTEGER NOT NULL DEFAULT 20 CHECK (dias_trabalhados > 0 AND dias_trabalhados <= 31),
  horas_trabalhadas_dia INTEGER NOT NULL DEFAULT 4 CHECK (horas_trabalhadas_dia > 0 AND horas_trabalhadas_dia <= 24),
  -- Colunas calculadas automaticamente
  custo_agua_mensal NUMERIC(12, 4) GENERATED ALWAYS AS (
    ROUND((fatura_agua * (percentual_rateio_agua / 100.0))::NUMERIC, 4)
  ) STORED,
  custo_energia_mensal NUMERIC(12, 4) GENERATED ALWAYS AS (
    ROUND((((consumo_freezer_kwh * (percentual_uso_freezer / 100.0)) + consumo_liquidificador_kwh) * tarifa_kwh)::NUMERIC, 4)
  ) STORED,
  custo_fixo_mensal_total NUMERIC(12, 4) GENERATED ALWAYS AS (
    ROUND(((fatura_agua * (percentual_rateio_agua / 100.0)) + (((consumo_freezer_kwh * (percentual_uso_freezer / 100.0)) + consumo_liquidificador_kwh) * tarifa_kwh))::NUMERIC, 4)
  ) STORED,
  custo_fixo_unitario NUMERIC(12, 4) GENERATED ALWAYS AS (
    ROUND((((fatura_agua * (percentual_rateio_agua / 100.0)) + (((consumo_freezer_kwh * (percentual_uso_freezer / 100.0)) + consumo_liquidificador_kwh) * tarifa_kwh)) / meta_vendas_mensal)::NUMERIC, 4)
  ) STORED,
  custo_mao_obra_hora NUMERIC(12, 4) GENERATED ALWAYS AS (
    ROUND((salario_desejado / (dias_trabalhados * horas_trabalhadas_dia))::NUMERIC, 4)
  ) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS set_configuracoes_globais_updated_at ON public.configuracoes_globais;
CREATE TRIGGER set_configuracoes_globais_updated_at
  BEFORE UPDATE ON public.configuracoes_globais
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- Insere o registro padrão (id = 1) com os valores técnicos reais de Petrolina-PE
INSERT INTO public.configuracoes_globais (
  id,
  fatura_agua,
  percentual_rateio_agua,
  tarifa_kwh,
  consumo_freezer_kwh,
  percentual_uso_freezer,
  consumo_liquidificador_kwh,
  meta_vendas_mensal,
  valor_botijao_gas,
  custo_gas_por_lote,
  salario_desejado,
  dias_trabalhados,
  horas_trabalhadas_dia
)
VALUES (
  1,
  114.00,
  10.00,
  1.0700,
  60.00,
  50.00,
  1.60,
  300,
  116.00,
  0.3000,
  1200.00,
  20,
  4
)
ON CONFLICT (id) DO NOTHING;

-- Ativar Row Level Security (RLS) em configuracoes_globais
ALTER TABLE public.configuracoes_globais ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "configuracoes_globais_select_auth" ON public.configuracoes_globais;
CREATE POLICY "configuracoes_globais_select_auth" ON public.configuracoes_globais
  FOR SELECT TO authenticated
  USING (id = 1);

DROP POLICY IF EXISTS "configuracoes_globais_insert_auth" ON public.configuracoes_globais;
CREATE POLICY "configuracoes_globais_insert_auth" ON public.configuracoes_globais
  FOR INSERT TO authenticated
  WITH CHECK (id = 1);

DROP POLICY IF EXISTS "configuracoes_globais_update_auth" ON public.configuracoes_globais;
CREATE POLICY "configuracoes_globais_update_auth" ON public.configuracoes_globais
  FOR UPDATE TO authenticated
  USING (id = 1)
  WITH CHECK (id = 1);

-- 2. Atualizar tabela public.receitas
ALTER TABLE public.receitas
  ADD COLUMN IF NOT EXISTS requer_fogo BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS rendimento_esperado INTEGER NOT NULL DEFAULT 12 CHECK (rendimento_esperado > 0),
  ADD COLUMN IF NOT EXISTS margem_lucro_desejada NUMERIC(6, 2) NOT NULL DEFAULT 25.00 CHECK (margem_lucro_desejada >= 0),
  ADD COLUMN IF NOT EXISTS tempo_preparo_horas NUMERIC(10, 4) NOT NULL DEFAULT 1.0 CHECK (tempo_preparo_horas >= 0);

-- Sincroniza rendimento_esperado com o rendimento já cadastrado nas receitas existentes
UPDATE public.receitas
SET rendimento_esperado = GREATEST(ROUND(rendimento)::INTEGER, 1)
WHERE rendimento IS NOT NULL;

-- 3. Evoluir tabela public.producao (mantendo 100% dos lotes históricos e relacionamentos)
ALTER TABLE public.producao
  ADD COLUMN IF NOT EXISTS custo_total_insumos_lote NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (custo_total_insumos_lote >= 0),
  ADD COLUMN IF NOT EXISTS custo_embalagem_unidade NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (custo_embalagem_unidade >= 0),
  ADD COLUMN IF NOT EXISTS custo_fixo_unitario_lote NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (custo_fixo_unitario_lote >= 0),
  ADD COLUMN IF NOT EXISTS custo_gas_unitario_lote NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (custo_gas_unitario_lote >= 0),
  ADD COLUMN IF NOT EXISTS custo_mao_obra_unitario_lote NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (custo_mao_obra_unitario_lote >= 0),
  ADD COLUMN IF NOT EXISTS tempo_preparo_horas_lote NUMERIC(10, 4) NOT NULL DEFAULT 1.0 CHECK (tempo_preparo_horas_lote >= 0),
  ADD COLUMN IF NOT EXISTS preco_sugerido_unitario NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (preco_sugerido_unitario >= 0),
  ADD COLUMN IF NOT EXISTS preco_venda_definido NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (preco_venda_definido >= 0);

-- Preenche os novos campos nos lotes antigos importados da planilha
UPDATE public.producao
SET
  custo_total_insumos_lote = CASE
    WHEN custo_total_insumos_lote = 0 THEN custo_total_producao
    ELSE custo_total_insumos_lote
  END,
  preco_venda_definido = CASE
    WHEN preco_venda_definido = 0 THEN valor_unitario_venda
    ELSE preco_venda_definido
  END
WHERE custo_total_insumos_lote = 0 OR preco_venda_definido = 0;

-- 4. Atualizar vw_receitas_custos para também expor `requer_fogo` e `rendimento_esperado`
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
    r.rendimento_esperado,
    r.unidade_rendimento,
    r.requer_fogo,
    r.tempo_preparo_horas,
    r.margem_lucro_desejada,
    r.ativo,
    r.created_at,
    r.updated_at,
    COALESCE(cg.custo_fixo_unitario, 0.0000)::NUMERIC AS custo_fixo_un_global,
    COALESCE(cg.custo_gas_por_lote, 0.0000)::NUMERIC AS custo_gas_lote_global,
    COALESCE(cg.custo_mao_obra_hora, cn.custo_mao_obra_hora, 0.0000)::NUMERIC AS custo_mao_obra_hora,
    COALESCE(cn.custo_fixo_hora, 0.0000)::NUMERIC AS custo_fixo_hora,
    COALESCE(SUM(ri.quantidade_usada * i.custo_unitario), 0.00)::NUMERIC AS custo_insumos_total
  FROM public.receitas r
  LEFT JOIN public.receita_ingredientes ri ON ri.receita_id = r.id
  LEFT JOIN public.insumos i ON i.id = ri.insumo_id
  LEFT JOIN public.configuracoes_globais cg ON cg.id = 1
  LEFT JOIN public.configuracoes_negocio cn ON cn.id = 1
  GROUP BY
    r.id,
    cg.custo_fixo_unitario,
    cg.custo_gas_por_lote,
    cg.custo_mao_obra_hora,
    cn.custo_mao_obra_hora,
    cn.custo_fixo_hora
),
calculado AS (
  SELECT
    b.*,
    (b.custo_insumos_total / b.rendimento) AS custo_insumos_un_raw,
    b.custo_fixo_un_global AS custo_fixo_un_raw,
    (CASE WHEN b.requer_fogo THEN b.custo_gas_lote_global / b.rendimento ELSE 0.0000 END) AS custo_gas_un_raw,
    ((b.tempo_preparo_horas * b.custo_mao_obra_hora) / b.rendimento) AS custo_mao_obra_un_raw
  FROM base b
),
final AS (
  SELECT
    c.*,
    (c.custo_fixo_un_raw + c.custo_gas_un_raw + c.custo_mao_obra_un_raw) AS custo_tempo_un_raw,
    (c.custo_insumos_un_raw + c.custo_fixo_un_raw + c.custo_gas_un_raw + c.custo_mao_obra_un_raw) AS custo_total_un_raw,
    ((c.custo_insumos_un_raw + c.custo_fixo_un_raw + c.custo_gas_un_raw + c.custo_mao_obra_un_raw) * (1 + (c.margem_lucro_desejada / 100.0))) AS preco_venda_raw
  FROM calculado c
)
SELECT
  f.id,
  f.user_id,
  f.nome,
  f.descricao,
  f.categoria,
  f.rendimento,
  f.rendimento_esperado,
  f.unidade_rendimento,
  f.requer_fogo,
  f.tempo_preparo_horas,
  f.margem_lucro_desejada,
  f.ativo,
  ROUND(f.custo_fixo_hora, 4) AS custo_fixo_hora,
  ROUND(f.custo_mao_obra_hora, 4) AS custo_mao_obra_hora,
  ROUND(f.custo_insumos_total, 2) AS custo_insumos_total,
  ROUND(f.custo_total_un_raw * f.rendimento, 2) AS custo_total,
  ROUND(f.custo_insumos_un_raw, 4) AS custo_insumos_unidade,
  ROUND(f.custo_fixo_un_raw, 4) AS custo_fixo_unidade,
  ROUND(f.custo_gas_un_raw, 4) AS custo_gas_unidade,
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
