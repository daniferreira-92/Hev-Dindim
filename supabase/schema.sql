-- ============================================================================
-- TABELA DINDIN - Script SQL Completo (Supabase / PostgreSQL)
-- Fase 1: Tabelas, Relacionamentos, Cálculos Automáticos, Triggers e RLS
-- ============================================================================
-- INSTRUÇÕES:
-- 1. Acesse o painel do seu projeto no Supabase (https://supabase.com/dashboard)
-- 2. No menu lateral esquerdo, clique em "SQL Editor"
-- 3. Clique em "+ New query"
-- 4. Cole todo este script e clique em "Run" (ou pressione Ctrl + Enter)
-- ============================================================================

-- Extensão para geração de UUIDs (já habilitada por padrão no Supabase)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- FUNÇÃO AUXILIAR: Atualizar automaticamente a coluna updated_at
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 1. TABELA: insumos
-- Armazena ingredientes/matérias-primas e calcula automaticamente o custo/un.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.insumos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  unidade TEXT NOT NULL CHECK (unidade IN ('kg', 'g', 'l', 'ml', 'un')),
  conteudo_embalagem NUMERIC(12, 4) NOT NULL CHECK (conteudo_embalagem > 0),
  preco_embalagem NUMERIC(12, 2) NOT NULL CHECK (preco_embalagem >= 0),
  custo_unitario NUMERIC(14, 6) GENERATED ALWAYS AS (
    ROUND((preco_embalagem / conteudo_embalagem)::NUMERIC, 6)
  ) STORED,
  marca TEXT,
  fornecedor TEXT,
  estoque_atual NUMERIC(12, 4) NOT NULL DEFAULT 0,
  estoque_minimo NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (estoque_minimo >= 0),
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_insumos_user_id ON public.insumos(user_id);
CREATE INDEX IF NOT EXISTS idx_insumos_nome ON public.insumos(user_id, nome);

DROP TRIGGER IF EXISTS set_insumos_updated_at ON public.insumos;
CREATE TRIGGER set_insumos_updated_at
  BEFORE UPDATE ON public.insumos
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 2. TABELA: receitas
-- Armazena as receitas, rendimento esperado e margem de lucro desejada (%).
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.receitas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  descricao TEXT,
  categoria TEXT DEFAULT 'Tradicional',
  rendimento NUMERIC(10, 2) NOT NULL CHECK (rendimento > 0),
  rendimento_esperado INTEGER NOT NULL DEFAULT 12 CHECK (rendimento_esperado > 0),
  unidade_rendimento TEXT NOT NULL DEFAULT 'un',
  requer_fogo BOOLEAN NOT NULL DEFAULT FALSE,
  tempo_preparo_horas NUMERIC(10, 4) NOT NULL DEFAULT 1.0 CHECK (tempo_preparo_horas >= 0),
  margem_lucro_desejada NUMERIC(6, 2) NOT NULL DEFAULT 25.00 CHECK (margem_lucro_desejada >= 0),
  preco_venda_real NUMERIC(12, 2) CHECK (preco_venda_real >= 0),
  custo_mao_obra_unidade NUMERIC(12, 4) NOT NULL DEFAULT 0.0000 CHECK (custo_mao_obra_unidade >= 0),
  usa_ingrediente_base_estocavel BOOLEAN NOT NULL DEFAULT FALSE,
  ingrediente_base_nome TEXT,
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_receitas_user_id ON public.receitas(user_id);

DROP TRIGGER IF EXISTS set_receitas_updated_at ON public.receitas;
CREATE TRIGGER set_receitas_updated_at
  BEFORE UPDATE ON public.receitas
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 3. TABELA: receita_ingredientes
-- Relacionamento N:N entre receitas e insumos com a quantidade utilizada.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.receita_ingredientes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  receita_id UUID NOT NULL REFERENCES public.receitas(id) ON DELETE CASCADE,
  insumo_id UUID NOT NULL REFERENCES public.insumos(id) ON DELETE RESTRICT,
  quantidade_usada NUMERIC(12, 4) NOT NULL CHECK (quantidade_usada > 0),
  observacao TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_receita_insumo UNIQUE (receita_id, insumo_id)
);

CREATE INDEX IF NOT EXISTS idx_receita_ingredientes_user_id ON public.receita_ingredientes(user_id);
CREATE INDEX IF NOT EXISTS idx_receita_ingredientes_receita_id ON public.receita_ingredientes(receita_id);
CREATE INDEX IF NOT EXISTS idx_receita_ingredientes_insumo_id ON public.receita_ingredientes(insumo_id);

DROP TRIGGER IF EXISTS set_receita_ingredientes_updated_at ON public.receita_ingredientes;
CREATE TRIGGER set_receita_ingredientes_updated_at
  BEFORE UPDATE ON public.receita_ingredientes
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 4. TABELA: producao
-- Registra cada lote produzido e calcula automaticamente faturamento e lucro.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.producao (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  receita_id UUID NOT NULL REFERENCES public.receitas(id) ON DELETE RESTRICT,
  data_producao DATE NOT NULL DEFAULT CURRENT_DATE,
  lote TEXT NOT NULL,
  quantidade_real NUMERIC(10, 2) NOT NULL CHECK (quantidade_real > 0),
  custo_total_insumos_lote NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (custo_total_insumos_lote >= 0),
  custo_embalagem_unidade NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (custo_embalagem_unidade >= 0),
  custo_fixo_unitario_lote NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (custo_fixo_unitario_lote >= 0),
  custo_gas_unitario_lote NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (custo_gas_unitario_lote >= 0),
  custo_mao_obra_unitario_lote NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (custo_mao_obra_unitario_lote >= 0),
  tempo_preparo_horas_lote NUMERIC(10, 4) NOT NULL DEFAULT 1.0 CHECK (tempo_preparo_horas_lote >= 0),
  preco_sugerido_unitario NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (preco_sugerido_unitario >= 0),
  preco_venda_definido NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (preco_venda_definido >= 0),
  custo_total_producao NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (custo_total_producao >= 0),
  valor_unitario_venda NUMERIC(12, 2) NOT NULL CHECK (valor_unitario_venda >= 0),
  custo_unitario_real NUMERIC(12, 4) GENERATED ALWAYS AS (
    ROUND((custo_total_producao / quantidade_real)::NUMERIC, 4)
  ) STORED,
  faturamento NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND((quantidade_real * valor_unitario_venda)::NUMERIC, 2)
  ) STORED,
  lucro NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND(((quantidade_real * valor_unitario_venda) - custo_total_producao)::NUMERIC, 2)
  ) STORED,
  status TEXT NOT NULL DEFAULT 'concluido' CHECK (status IN ('planejado', 'em_producao', 'concluido', 'cancelado')),
  usou_estoque_previo BOOLEAN NOT NULL DEFAULT FALSE,
  economia_sobras NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (economia_sobras >= 0),
  observacoes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_producao_user_id ON public.producao(user_id);
CREATE INDEX IF NOT EXISTS idx_producao_receita_id ON public.producao(receita_id);
CREATE INDEX IF NOT EXISTS idx_producao_data ON public.producao(user_id, data_producao DESC);

DROP TRIGGER IF EXISTS set_producao_updated_at ON public.producao;
CREATE TRIGGER set_producao_updated_at
  BEFORE UPDATE ON public.producao
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 5. TABELA: custos_fixos
-- Despesas fixas mensais (energia, gás, aluguel, MEI, internet, etc.).
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.custos_fixos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  categoria TEXT NOT NULL DEFAULT 'Operacional',
  valor_mensal NUMERIC(12, 2) NOT NULL CHECK (valor_mensal >= 0),
  dia_vencimento INTEGER CHECK (dia_vencimento BETWEEN 1 AND 31),
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  observacoes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_custos_fixos_user_id ON public.custos_fixos(user_id);

DROP TRIGGER IF EXISTS set_custos_fixos_updated_at ON public.custos_fixos;
CREATE TRIGGER set_custos_fixos_updated_at
  BEFORE UPDATE ON public.custos_fixos
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 6. TABELA: vendas e venda_itens
-- Registra pedidos com múltiplos sabores, desconto e cálculo automático de total/lucro.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.vendas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  data_venda DATE NOT NULL DEFAULT CURRENT_DATE,
  subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  desconto NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (desconto >= 0),
  custo_total NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (custo_total >= 0),
  total_unidades NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (total_unidades >= 0),
  valor_total NUMERIC(12, 2) GENERATED ALWAYS AS (
    GREATEST(ROUND((subtotal - desconto)::NUMERIC, 2), 0.00)
  ) STORED,
  lucro_estimado NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND((GREATEST(subtotal - desconto, 0) - custo_total)::NUMERIC, 2)
  ) STORED,
  forma_pagamento TEXT NOT NULL DEFAULT 'Pix' CHECK (
    forma_pagamento IN (
      'Pix',
      'Dinheiro',
      'Cartão de Débito',
      'Cartão de Crédito',
      'iFood/Delivery'
    )
  ),
  cliente TEXT,
  observacoes TEXT,
  local_id UUID,
  receita_id UUID REFERENCES public.receitas(id) ON DELETE RESTRICT,
  quantidade_vendida NUMERIC(10, 2) CHECK (quantidade_vendida IS NULL OR quantidade_vendida > 0),
  valor_unitario_venda NUMERIC(12, 2) CHECK (valor_unitario_venda IS NULL OR valor_unitario_venda >= 0),
  custo_unitario_snapshot NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (custo_unitario_snapshot >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vendas_user_id ON public.vendas(user_id);
CREATE INDEX IF NOT EXISTS idx_vendas_data ON public.vendas(user_id, data_venda DESC);

DROP TRIGGER IF EXISTS set_vendas_updated_at ON public.vendas;
CREATE TRIGGER set_vendas_updated_at
  BEFORE UPDATE ON public.vendas
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

CREATE TABLE IF NOT EXISTS public.venda_itens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  venda_id UUID NOT NULL REFERENCES public.vendas(id) ON DELETE CASCADE,
  receita_id UUID NOT NULL REFERENCES public.receitas(id) ON DELETE RESTRICT,
  quantidade NUMERIC(10, 2) NOT NULL CHECK (quantidade > 0),
  valor_unitario NUMERIC(12, 2) NOT NULL CHECK (valor_unitario >= 0),
  custo_unitario NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (custo_unitario >= 0),
  subtotal NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND((quantidade * valor_unitario)::NUMERIC, 2)
  ) STORED,
  custo_total NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND((quantidade * custo_unitario)::NUMERIC, 2)
  ) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_venda_itens_user_id ON public.venda_itens(user_id);
CREATE INDEX IF NOT EXISTS idx_venda_itens_venda_id ON public.venda_itens(venda_id);
CREATE INDEX IF NOT EXISTS idx_venda_itens_receita_id ON public.venda_itens(receita_id);

DROP TRIGGER IF EXISTS set_venda_itens_updated_at ON public.venda_itens;
CREATE TRIGGER set_venda_itens_updated_at
  BEFORE UPDATE ON public.venda_itens
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 6B. TABELA: envios (Distribuição / Consignação para Comércios)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.envios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  data_envio DATE NOT NULL DEFAULT CURRENT_DATE,
  receita_id UUID NOT NULL REFERENCES public.receitas(id) ON DELETE RESTRICT,
  quantidade_enviada INTEGER NOT NULL CHECK (quantidade_enviada > 0),
  destino TEXT NOT NULL,
  valor_venda_unidade NUMERIC(12, 2) NOT NULL CHECK (valor_venda_unidade >= 0),
  custo_unitario_snapshot NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (custo_unitario_snapshot >= 0),
  faturamento_previsto NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND((quantidade_enviada * valor_venda_unidade)::NUMERIC, 2)
  ) STORED,
  custo_total_envio NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND((quantidade_enviada * custo_unitario_snapshot)::NUMERIC, 2)
  ) STORED,
  lucro_estimado NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND(((quantidade_enviada * valor_venda_unidade) - (quantidade_enviada * custo_unitario_snapshot))::NUMERIC, 2)
  ) STORED,
  status_pagamento TEXT NOT NULL DEFAULT 'pendente' CHECK (status_pagamento IN ('pendente', 'pago')),
  observacoes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_envios_user_id ON public.envios(user_id);
CREATE INDEX IF NOT EXISTS idx_envios_receita_id ON public.envios(receita_id);
CREATE INDEX IF NOT EXISTS idx_envios_data ON public.envios(user_id, data_envio DESC);
CREATE INDEX IF NOT EXISTS idx_envios_destino ON public.envios(user_id, destino);
CREATE INDEX IF NOT EXISTS idx_envios_status ON public.envios(user_id, status_pagamento);

DROP TRIGGER IF EXISTS set_envios_updated_at ON public.envios;
CREATE TRIGGER set_envios_updated_at
  BEFORE UPDATE ON public.envios
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

CREATE OR REPLACE FUNCTION public.validar_estoque_freezer_envio()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_total_produzido NUMERIC := 0;
  v_total_enviado NUMERIC := 0;
  v_disponivel NUMERIC := 0;
BEGIN
  SELECT COALESCE(SUM(p.quantidade_real), 0)
  INTO v_total_produzido
  FROM public.producao p
  WHERE p.user_id = NEW.user_id
    AND p.receita_id = NEW.receita_id
    AND p.status <> 'cancelado';

  SELECT COALESCE(SUM(e.quantidade_enviada), 0)
  INTO v_total_enviado
  FROM public.envios e
  WHERE e.user_id = NEW.user_id
    AND e.receita_id = NEW.receita_id
    AND (TG_OP = 'INSERT' OR e.id <> OLD.id);

  v_disponivel := v_total_produzido - v_total_enviado;

  IF NEW.quantidade_enviada > v_disponivel THEN
    RAISE EXCEPTION 'Estoque insuficiente no freezer para este sabor. Disponível: % unidade(s), solicitado: % unidade(s).',
      GREATEST(FLOOR(v_disponivel)::INTEGER, 0),
      NEW.quantidade_enviada;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validar_estoque_freezer_envio ON public.envios;
CREATE TRIGGER trg_validar_estoque_freezer_envio
  BEFORE INSERT OR UPDATE OF receita_id, quantidade_enviada ON public.envios
  FOR EACH ROW
  EXECUTE FUNCTION public.validar_estoque_freezer_envio();

-- ============================================================================
-- 7. TABELA: financeiro
-- Fluxo de caixa (entradas e saídas), podendo vincular à produção, venda ou custo fixo.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.financeiro (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  data_lancamento DATE NOT NULL DEFAULT CURRENT_DATE,
  tipo TEXT NOT NULL CHECK (tipo IN ('receita', 'despesa')),
  categoria TEXT NOT NULL,
  descricao TEXT NOT NULL,
  valor NUMERIC(12, 2) NOT NULL CHECK (valor > 0),
  status TEXT NOT NULL DEFAULT 'pago' CHECK (status IN ('pago', 'pendente', 'cancelado')),
  forma_pagamento TEXT,
  producao_id UUID REFERENCES public.producao(id) ON DELETE SET NULL,
  custo_fixo_id UUID REFERENCES public.custos_fixos(id) ON DELETE SET NULL,
  venda_id UUID REFERENCES public.vendas(id) ON DELETE CASCADE,
  observacoes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_financeiro_user_id ON public.financeiro(user_id);
CREATE INDEX IF NOT EXISTS idx_financeiro_data ON public.financeiro(user_id, data_lancamento DESC);
CREATE INDEX IF NOT EXISTS idx_financeiro_tipo ON public.financeiro(user_id, tipo);
CREATE INDEX IF NOT EXISTS idx_financeiro_venda_id ON public.financeiro(venda_id);

DROP TRIGGER IF EXISTS set_financeiro_updated_at ON public.financeiro;
CREATE TRIGGER set_financeiro_updated_at
  BEFORE UPDATE ON public.financeiro
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 7. TABELA: configuracoes
-- Identidade visual, textos personalizados e tema de cores do sistema.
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
  logo_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_configuracoes_user_id ON public.configuracoes(user_id);

DROP TRIGGER IF EXISTS set_configuracoes_updated_at ON public.configuracoes;
CREATE TRIGGER set_configuracoes_updated_at
  BEFORE UPDATE ON public.configuracoes
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 8. TABELA: configuracoes_negocio (Registro único id = 1)
-- Armazena custos fixos mensais, pró-labore e jornada para cálculo de Custo/Hora.
-- ============================================================================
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

INSERT INTO public.configuracoes_negocio (
  id, custos_fixos_mensais, salario_desejado, dias_trabalhados_mes, horas_trabalhadas_dia
)
VALUES (1, 217.50, 1200.00, 20, 4)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 9. TABELA: configuracoes_globais (Registro único id = 1 - Petrolina-PE)
-- Armazena custos reais de água, energia (freezer/liquidificador), gás e pró-labore.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.configuracoes_globais (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  fatura_agua NUMERIC(12, 2) NOT NULL DEFAULT 114.00 CHECK (fatura_agua >= 0),
  percentual_rateio_agua NUMERIC(6, 2) NOT NULL DEFAULT 10.00 CHECK (percentual_rateio_agua >= 0 AND percentual_rateio_agua <= 100),
  tarifa_kwh NUMERIC(10, 4) NOT NULL DEFAULT 1.0700 CHECK (tarifa_kwh >= 0),
  consumo_freezer_kwh NUMERIC(10, 2) NOT NULL DEFAULT 60.00 CHECK (consumo_freezer_kwh >= 0),
  percentual_uso_freezer NUMERIC(6, 2) NOT NULL DEFAULT 50.00 CHECK (percentual_uso_freezer >= 0 AND percentual_uso_freezer <= 100),
  consumo_liquidificador_kwh NUMERIC(10, 2) NOT NULL DEFAULT 1.60 CHECK (consumo_liquidificador_kwh >= 0),
  meta_vendas_mensal INTEGER NOT NULL DEFAULT 300 CHECK (meta_vendas_mensal > 0),
  valor_botijao_gas NUMERIC(12, 2) NOT NULL DEFAULT 116.00 CHECK (valor_botijao_gas >= 0),
  custo_gas_por_lote NUMERIC(12, 4) NOT NULL DEFAULT 0.3000 CHECK (custo_gas_por_lote >= 0),
  salario_desejado NUMERIC(12, 2) NOT NULL DEFAULT 1200.00 CHECK (salario_desejado >= 0),
  dias_trabalhados INTEGER NOT NULL DEFAULT 20 CHECK (dias_trabalhados > 0 AND dias_trabalhados <= 31),
  horas_trabalhadas_dia INTEGER NOT NULL DEFAULT 4 CHECK (horas_trabalhadas_dia > 0 AND horas_trabalhadas_dia <= 24),
  valor_hora_mao_obra NUMERIC(12, 2) NOT NULL DEFAULT 1.00 CHECK (valor_hora_mao_obra >= 0),
  lucro_minimo_percentual NUMERIC(6, 2) NOT NULL DEFAULT 20.00 CHECK (lucro_minimo_percentual >= 0 AND lucro_minimo_percentual <= 100),
  taxa_cartao_percentual NUMERIC(6, 2) NOT NULL DEFAULT 4.00 CHECK (taxa_cartao_percentual >= 0 AND taxa_cartao_percentual < 100),
  margem_perdas_percentual NUMERIC(6, 2) NOT NULL DEFAULT 5.00 CHECK (margem_perdas_percentual >= 0 AND margem_perdas_percentual <= 100),
  markup_padrao_percentual NUMERIC(6, 2) NOT NULL DEFAULT 100.00 CHECK (markup_padrao_percentual >= 0),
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

INSERT INTO public.configuracoes_globais (
  id, fatura_agua, percentual_rateio_agua, tarifa_kwh, consumo_freezer_kwh,
  percentual_uso_freezer, consumo_liquidificador_kwh, meta_vendas_mensal,
  valor_botijao_gas, custo_gas_por_lote, salario_desejado, dias_trabalhados, horas_trabalhadas_dia
)
VALUES (1, 114.00, 10.00, 1.0700, 60.00, 50.00, 1.60, 300, 116.00, 0.3000, 1200.00, 20, 4)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- VIEW: vw_receitas_custos
-- Calcula automaticamente Insumos, Custos Fixos + Mão de Obra por Hora,
-- Custo Total Unitário, Preço Sugerido, Lucro Líquido e % de Lucro Real.
-- ============================================================================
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
    COALESCE(cg.valor_hora_mao_obra, 1.00)::NUMERIC AS valor_hora_mao_obra,
    COALESCE(cg.lucro_minimo_percentual, 20.00)::NUMERIC AS lucro_minimo_percentual,
    COALESCE(cg.taxa_cartao_percentual, 4.00)::NUMERIC AS taxa_cartao_percentual,
    COALESCE(cg.margem_perdas_percentual, 5.00)::NUMERIC AS margem_perdas_percentual,
    COALESCE(cg.markup_padrao_percentual, 100.00)::NUMERIC AS markup_padrao_percentual,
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
    cg.valor_hora_mao_obra,
    cg.lucro_minimo_percentual,
    cg.taxa_cartao_percentual,
    cg.margem_perdas_percentual,
    cg.markup_padrao_percentual,
    cn.custo_fixo_hora
),
calculado AS (
  SELECT
    b.*,
    ((b.custo_insumos_total / b.rendimento) * (1 + (b.margem_perdas_percentual / 100.0))) AS custo_insumos_un_raw,
    b.custo_fixo_un_global AS custo_fixo_un_raw,
    (CASE WHEN b.requer_fogo THEN b.custo_gas_lote_global / b.rendimento ELSE 0.0000 END) AS custo_gas_un_raw,
    (CASE
      WHEN b.mao_obra_manual_un > 0 THEN b.mao_obra_manual_un
      ELSE ((b.tempo_preparo_horas * b.valor_hora_mao_obra) / b.rendimento)
    END) AS custo_mao_obra_un_raw
  FROM base b
),
final AS (
  SELECT
    c.*,
    (c.custo_fixo_un_raw + c.custo_gas_un_raw + c.custo_mao_obra_un_raw) AS custo_tempo_un_raw,
    (c.custo_insumos_un_raw + c.custo_fixo_un_raw + c.custo_gas_un_raw + c.custo_mao_obra_un_raw) AS custo_total_un_raw,
    ((c.custo_insumos_un_raw + c.custo_fixo_un_raw + c.custo_gas_un_raw + c.custo_mao_obra_un_raw) * (1 + (c.markup_padrao_percentual / 100.0))) AS preco_sugerido_raw
  FROM calculado c
),
com_liquido AS (
  SELECT
    f.*,
    (COALESCE(f.preco_venda_real, f.preco_sugerido_raw) * (1 - (f.taxa_cartao_percentual / 100.0))) AS receita_liquida_raw
  FROM final f
)
SELECT
  l.id,
  l.user_id,
  l.nome,
  l.descricao,
  l.categoria,
  l.rendimento,
  l.rendimento_esperado,
  l.unidade_rendimento,
  l.requer_fogo,
  l.tempo_preparo_horas,
  l.margem_lucro_desejada,
  l.preco_venda_real,
  l.mao_obra_manual_un AS custo_mao_obra_unidade_manual,
  l.ativo,
  ROUND(l.custo_fixo_hora, 4) AS custo_fixo_hora,
  ROUND(l.valor_hora_mao_obra, 4) AS custo_mao_obra_hora,
  ROUND(l.custo_insumos_total, 2) AS custo_insumos_total,
  ROUND(l.custo_total_un_raw * l.rendimento, 2) AS custo_total,
  ROUND(l.custo_insumos_un_raw, 4) AS custo_insumos_unidade,
  ROUND(l.custo_fixo_un_raw, 4) AS custo_fixo_unidade,
  ROUND(l.custo_gas_un_raw, 4) AS custo_gas_unidade,
  ROUND(l.custo_mao_obra_un_raw, 4) AS custo_mao_obra_unidade,
  ROUND(l.custo_tempo_un_raw, 4) AS custo_tempo_unidade,
  ROUND(l.custo_total_un_raw, 4) AS custo_total_unitario,
  ROUND(l.custo_total_un_raw, 4) AS custo_unitario,
  ROUND(l.preco_sugerido_raw, 2) AS preco_sugerido_venda,
  ROUND(l.receita_liquida_raw, 4) AS receita_liquida_unidade,
  ROUND(l.receita_liquida_raw - l.custo_total_un_raw, 2) AS lucro_liquido_unidade,
  CASE
    WHEN l.receita_liquida_raw > 0 THEN
      ROUND(((l.receita_liquida_raw - l.custo_total_un_raw) / l.receita_liquida_raw) * 100.0, 2)
    ELSE 0.00
  END AS porcentagem_lucro_real,
  l.created_at,
  l.updated_at
FROM com_liquido l;

-- ============================================================================
-- VIEW: vw_estoque_freezer
-- Calcula o Estoque Atual no Freezer por sabor (Produzido - Enviado).
-- ============================================================================
DROP VIEW IF EXISTS public.vw_estoque_freezer;

CREATE VIEW public.vw_estoque_freezer
WITH (security_invoker = TRUE) AS
WITH prod AS (
  SELECT
    p.user_id,
    p.receita_id,
    COALESCE(SUM(p.quantidade_real), 0)::NUMERIC AS total_produzido,
    CASE
      WHEN COALESCE(SUM(p.quantidade_real), 0) > 0 THEN
        ROUND((SUM(p.custo_total_producao) / SUM(p.quantidade_real))::NUMERIC, 4)
      ELSE 0.0000
    END AS custo_unitario_real_lotes
  FROM public.producao p
  WHERE p.status <> 'cancelado'
  GROUP BY p.user_id, p.receita_id
),
env AS (
  SELECT
    e.user_id,
    e.receita_id,
    COALESCE(SUM(e.quantidade_enviada), 0)::NUMERIC AS total_enviado
  FROM public.envios e
  GROUP BY e.user_id, e.receita_id
)
SELECT
  rc.id AS receita_id,
  rc.user_id,
  rc.nome AS nome_receita,
  rc.unidade_rendimento,
  rc.preco_venda_real,
  rc.preco_sugerido_venda,
  COALESCE(prod.total_produzido, 0)::NUMERIC AS total_produzido,
  COALESCE(env.total_enviado, 0)::NUMERIC AS total_enviado,
  (COALESCE(prod.total_produzido, 0) - COALESCE(env.total_enviado, 0))::NUMERIC AS estoque_freezer,
  CASE
    WHEN COALESCE(prod.custo_unitario_real_lotes, 0) > 0 THEN prod.custo_unitario_real_lotes
    ELSE rc.custo_total_unitario
  END AS custo_unitario_real
FROM public.vw_receitas_custos rc
LEFT JOIN prod ON prod.receita_id = rc.id AND prod.user_id = rc.user_id
LEFT JOIN env ON env.receita_id = rc.id AND env.user_id = rc.user_id;

-- ============================================================================
-- SEGURANÇA: ROW LEVEL SECURITY (RLS)
-- Garante que cada usuário autenticado acesse apenas seus próprios dados.
-- ============================================================================

-- Habilitar RLS em todas as tabelas
ALTER TABLE public.insumos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receitas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receita_ingredientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.producao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custos_fixos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venda_itens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.envios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financeiro ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracoes_negocio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracoes_globais ENABLE ROW LEVEL SECURITY;

-- Políticas: insumos
DROP POLICY IF EXISTS "insumos_select_own" ON public.insumos;
CREATE POLICY "insumos_select_own" ON public.insumos
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insumos_insert_own" ON public.insumos;
CREATE POLICY "insumos_insert_own" ON public.insumos
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "insumos_update_own" ON public.insumos;
CREATE POLICY "insumos_update_own" ON public.insumos
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "insumos_delete_own" ON public.insumos;
CREATE POLICY "insumos_delete_own" ON public.insumos
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Políticas: receitas
DROP POLICY IF EXISTS "receitas_select_own" ON public.receitas;
CREATE POLICY "receitas_select_own" ON public.receitas
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "receitas_insert_own" ON public.receitas;
CREATE POLICY "receitas_insert_own" ON public.receitas
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "receitas_update_own" ON public.receitas;
CREATE POLICY "receitas_update_own" ON public.receitas
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "receitas_delete_own" ON public.receitas;
CREATE POLICY "receitas_delete_own" ON public.receitas
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Políticas: receita_ingredientes
DROP POLICY IF EXISTS "receita_ingredientes_select_own" ON public.receita_ingredientes;
CREATE POLICY "receita_ingredientes_select_own" ON public.receita_ingredientes
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "receita_ingredientes_insert_own" ON public.receita_ingredientes;
CREATE POLICY "receita_ingredientes_insert_own" ON public.receita_ingredientes
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "receita_ingredientes_update_own" ON public.receita_ingredientes;
CREATE POLICY "receita_ingredientes_update_own" ON public.receita_ingredientes
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "receita_ingredientes_delete_own" ON public.receita_ingredientes;
CREATE POLICY "receita_ingredientes_delete_own" ON public.receita_ingredientes
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Políticas: producao
DROP POLICY IF EXISTS "producao_select_own" ON public.producao;
CREATE POLICY "producao_select_own" ON public.producao
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "producao_insert_own" ON public.producao;
CREATE POLICY "producao_insert_own" ON public.producao
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "producao_update_own" ON public.producao;
CREATE POLICY "producao_update_own" ON public.producao
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "producao_delete_own" ON public.producao;
CREATE POLICY "producao_delete_own" ON public.producao
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Políticas: custos_fixos
DROP POLICY IF EXISTS "custos_fixos_select_own" ON public.custos_fixos;
CREATE POLICY "custos_fixos_select_own" ON public.custos_fixos
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "custos_fixos_insert_own" ON public.custos_fixos;
CREATE POLICY "custos_fixos_insert_own" ON public.custos_fixos
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "custos_fixos_update_own" ON public.custos_fixos;
CREATE POLICY "custos_fixos_update_own" ON public.custos_fixos
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "custos_fixos_delete_own" ON public.custos_fixos;
CREATE POLICY "custos_fixos_delete_own" ON public.custos_fixos
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Políticas: vendas
DROP POLICY IF EXISTS "vendas_select_own" ON public.vendas;
CREATE POLICY "vendas_select_own" ON public.vendas
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "vendas_insert_own" ON public.vendas;
CREATE POLICY "vendas_insert_own" ON public.vendas
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "vendas_update_own" ON public.vendas;
CREATE POLICY "vendas_update_own" ON public.vendas
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "vendas_delete_own" ON public.vendas;
CREATE POLICY "vendas_delete_own" ON public.vendas
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Políticas: venda_itens
DROP POLICY IF EXISTS "venda_itens_select_own" ON public.venda_itens;
CREATE POLICY "venda_itens_select_own" ON public.venda_itens
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "venda_itens_insert_own" ON public.venda_itens;
CREATE POLICY "venda_itens_insert_own" ON public.venda_itens
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "venda_itens_update_own" ON public.venda_itens;
CREATE POLICY "venda_itens_update_own" ON public.venda_itens
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "venda_itens_delete_own" ON public.venda_itens;
CREATE POLICY "venda_itens_delete_own" ON public.venda_itens
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Políticas: envios
DROP POLICY IF EXISTS "envios_select_own" ON public.envios;
CREATE POLICY "envios_select_own" ON public.envios
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "envios_insert_own" ON public.envios;
CREATE POLICY "envios_insert_own" ON public.envios
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "envios_update_own" ON public.envios;
CREATE POLICY "envios_update_own" ON public.envios
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "envios_delete_own" ON public.envios;
CREATE POLICY "envios_delete_own" ON public.envios
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Políticas: financeiro
DROP POLICY IF EXISTS "financeiro_select_own" ON public.financeiro;
CREATE POLICY "financeiro_select_own" ON public.financeiro
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "financeiro_insert_own" ON public.financeiro;
CREATE POLICY "financeiro_insert_own" ON public.financeiro
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "financeiro_update_own" ON public.financeiro;
CREATE POLICY "financeiro_update_own" ON public.financeiro
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "financeiro_delete_own" ON public.financeiro;
CREATE POLICY "financeiro_delete_own" ON public.financeiro
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Políticas: configuracoes
DROP POLICY IF EXISTS "configuracoes_select_own" ON public.configuracoes;
CREATE POLICY "configuracoes_select_own" ON public.configuracoes
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "configuracoes_select_public_login" ON public.configuracoes;
CREATE POLICY "configuracoes_select_public_login" ON public.configuracoes
  FOR SELECT TO anon
  USING (TRUE);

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

-- Políticas: configuracoes_negocio (registro único id = 1)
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

-- Políticas: compras_insumos
CREATE TABLE IF NOT EXISTS public.compras_insumos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  insumo_id UUID NOT NULL REFERENCES public.insumos(id) ON DELETE CASCADE,
  data_compra DATE NOT NULL DEFAULT CURRENT_DATE,
  quantidade_comprada NUMERIC(12, 4) NOT NULL CHECK (quantidade_comprada > 0),
  valor_pago NUMERIC(12, 2) NOT NULL CHECK (valor_pago >= 0),
  custo_unitario_compra NUMERIC(14, 6) GENERATED ALWAYS AS (
    ROUND((valor_pago / quantidade_comprada)::NUMERIC, 6)
  ) STORED,
  observacoes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_compras_insumos_user_id ON public.compras_insumos(user_id);
CREATE INDEX IF NOT EXISTS idx_compras_insumos_insumo_id ON public.compras_insumos(insumo_id);
CREATE INDEX IF NOT EXISTS idx_compras_insumos_data ON public.compras_insumos(user_id, data_compra DESC);

DROP TRIGGER IF EXISTS set_compras_insumos_updated_at ON public.compras_insumos;
CREATE TRIGGER set_compras_insumos_updated_at
  BEFORE UPDATE ON public.compras_insumos
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.compras_insumos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "compras_insumos_select_own" ON public.compras_insumos;
CREATE POLICY "compras_insumos_select_own" ON public.compras_insumos
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "compras_insumos_insert_own" ON public.compras_insumos;
CREATE POLICY "compras_insumos_insert_own" ON public.compras_insumos
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "compras_insumos_update_own" ON public.compras_insumos;
CREATE POLICY "compras_insumos_update_own" ON public.compras_insumos
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "compras_insumos_delete_own" ON public.compras_insumos;
CREATE POLICY "compras_insumos_delete_own" ON public.compras_insumos
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Políticas: configuracoes_globais (registro único id = 1)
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

-- ============================================================================
-- STORAGE: Bucket público `brand-assets` para logotipos e referências de tema
-- ============================================================================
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

DROP POLICY IF EXISTS "brand_assets_public_read" ON storage.objects;
CREATE POLICY "brand_assets_public_read" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'brand-assets');

DROP POLICY IF EXISTS "brand_assets_auth_insert" ON storage.objects;
CREATE POLICY "brand_assets_auth_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'brand-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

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

DROP POLICY IF EXISTS "brand_assets_auth_delete" ON storage.objects;
CREATE POLICY "brand_assets_auth_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'brand-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
