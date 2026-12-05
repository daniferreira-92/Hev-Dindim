-- ============================================================================
-- MIGRAÇÃO 008: Preço de Venda Real, Mão de Obra Unitária nas Receitas e
-- Atualização da View vw_receitas_custos (com Gás R$ 0,30/lote e Lucro Real)
-- ============================================================================
-- INSTRUÇÕES:
-- 1. Acesse o SQL Editor no painel do Supabase
-- 2. Cole todo este script e clique em "Run"
-- ============================================================================

-- 1. Adicionar Preço de Venda Real e Custo de Mão de Obra por Unidade em `receitas`
ALTER TABLE public.receitas
  ADD COLUMN IF NOT EXISTS preco_venda_real NUMERIC(12, 2) CHECK (preco_venda_real >= 0),
  ADD COLUMN IF NOT EXISTS custo_mao_obra_unidade NUMERIC(12, 4) NOT NULL DEFAULT 0.0000 CHECK (custo_mao_obra_unidade >= 0);

-- 2. Garantir valores base Petrolina-PE em `configuracoes_globais` (somente se ainda não existirem)
INSERT INTO public.configuracoes_globais (
  id, fatura_agua, percentual_rateio_agua, tarifa_kwh, consumo_freezer_kwh,
  percentual_uso_freezer, consumo_liquidificador_kwh, meta_vendas_mensal,
  valor_botijao_gas, custo_gas_por_lote, salario_desejado, dias_trabalhados, horas_trabalhadas_dia
)
VALUES (1, 114.00, 10.00, 1.0700, 60.00, 50.00, 1.60, 300, 116.00, 0.3000, 1200.00, 20, 4)
ON CONFLICT (id) DO NOTHING;

-- 3. Recriar a view `vw_receitas_custos` incorporando:
--    - custo_mao_obra_unidade manual (quando > 0) ou calculado pelo tempo
--    - gás variável (R$ 0,30 / rendimento quando requer_fogo = TRUE)
--    - preco_venda_real, lucro_real_unidade e margem_real_pct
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
    r.preco_venda_real,
    r.custo_mao_obra_unidade AS mao_obra_manual_un,
    r.ativo,
    r.created_at,
    r.updated_at,
    COALESCE(cg.custo_fixo_unitario, 0.0000)::NUMERIC AS custo_fixo_un_global,
    COALESCE(cg.custo_gas_por_lote, 0.3000)::NUMERIC AS custo_gas_lote_global,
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
    (CASE
      WHEN b.mao_obra_manual_un > 0 THEN b.mao_obra_manual_un
      ELSE ((b.tempo_preparo_horas * b.custo_mao_obra_hora) / b.rendimento)
    END) AS custo_mao_obra_un_raw
  FROM base b
),
final AS (
  SELECT
    c.*,
    (c.custo_fixo_un_raw + c.custo_gas_un_raw + c.custo_mao_obra_un_raw) AS custo_tempo_un_raw,
    (c.custo_insumos_un_raw + c.custo_fixo_un_raw + c.custo_gas_un_raw + c.custo_mao_obra_un_raw) AS custo_total_un_raw,
    ((c.custo_insumos_un_raw + c.custo_fixo_un_raw + c.custo_gas_un_raw + c.custo_mao_obra_un_raw) * (1 + (c.margem_lucro_desejada / 100.0))) AS preco_sugerido_raw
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
  f.preco_venda_real,
  f.mao_obra_manual_un AS custo_mao_obra_unidade_manual,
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
  ROUND(f.preco_sugerido_raw, 2) AS preco_sugerido_venda,
  ROUND(COALESCE(f.preco_venda_real, f.preco_sugerido_raw) - f.custo_total_un_raw, 2) AS lucro_liquido_unidade,
  CASE
    WHEN COALESCE(f.preco_venda_real, f.preco_sugerido_raw) > 0 THEN
      ROUND(((COALESCE(f.preco_venda_real, f.preco_sugerido_raw) - f.custo_total_un_raw) / COALESCE(f.preco_venda_real, f.preco_sugerido_raw)) * 100.0, 2)
    ELSE 0.00
  END AS porcentagem_lucro_real,
  f.created_at,
  f.updated_at
FROM final f;
