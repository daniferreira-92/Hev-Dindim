/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Script de importação (Seed) — Tabela Dindin
 * Lê ./scripts/TABELA DINDIN.xlsx e popula o Supabase:
 *   - insumos (aba `ingr` + complementos da aba `rect`)
 *   - receitas e receita_ingredientes (abas `rect`, `prec` e `Sheet2`)
 *   - custos_fixos (aba `cfixo`)
 *   - producao e financeiro (aba `Sheet1`)
 *
 * Uso:
 *   node scripts/seed.js --dry-run      (apenas simula e valida o mapeamento)
 *   node scripts/seed.js                (sobe os dados para o Supabase)
 */

const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const { createClient } = require('@supabase/supabase-js');

const EXCEL_PATH = path.join(__dirname, 'TABELA DINDIN.xlsx');
const ENV_PATH = path.join(__dirname, '..', '.env.local');

// ---------------------------------------------------------------------------
// 1. Carregar .env.local sem dependências externas
// ---------------------------------------------------------------------------
function loadEnvLocal() {
  if (!fs.existsSync(ENV_PATH)) return;
  const content = fs.readFileSync(ENV_PATH, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

function getCliArg(prefix) {
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

// ---------------------------------------------------------------------------
// 2. Helpers de normalização
// ---------------------------------------------------------------------------
function normalizeText(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ');
}

function normalizeKey(value) {
  return normalizeText(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

function toTitleCase(value) {
  const lowerWords = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'e', 'em', 'para']);
  return normalizeText(value)
    .toLowerCase()
    .split(' ')
    .map((word, idx) => {
      if (!word) return '';
      if (idx > 0 && lowerWords.has(word)) return word;
      if (word === 'uht' || word === 'cnpj' || word === 'mei') {
        return word.toUpperCase();
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

function normalizeUnit(rawUnit) {
  const u = normalizeKey(rawUnit);
  if (['UN', 'UND', 'UNID', 'UNIDADE', 'UNIDADES', 'PC', 'PCT'].includes(u)) {
    return 'un';
  }
  if (['G', 'GR', 'GRAMA', 'GRAMAS'].includes(u)) return 'g';
  if (['KG', 'QUILO', 'QUILOS'].includes(u)) return 'kg';
  if (['ML', 'MILILITRO', 'MILILITROS'].includes(u)) return 'ml';
  if (['L', 'LT', 'LITRO', 'LITROS'].includes(u)) return 'l';
  return 'un';
}

function toNumber(val, fallback = 0) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val
      .replace(/R\$/gi, '')
      .replace(/\s+/g, '')
      .replace(/\./g, '')
      .replace(',', '.');
    const parsed = parseFloat(cleaned);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function round(val, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round((Number(val) + Number.EPSILON) * factor) / factor;
}

function excelSerialToISO(serial) {
  if (typeof serial === 'string' && /^\d{4}-\d{2}-\d{2}/.test(serial)) {
    return serial.slice(0, 10);
  }
  if (typeof serial !== 'number' || !Number.isFinite(serial)) return null;
  // Excel epoch: 1899-12-30 (25569 dias até 1970-01-01)
  const utcMs = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(utcMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function inferRecipeCategory(recipeName) {
  const k = normalizeKey(recipeName);
  if (k.includes('NUTELLA') || k.includes('OREO') || k.includes('NINHO')) {
    return 'Gourmet';
  }
  if (
    k.includes('MORANGO') ||
    k.includes('MARACUJA') ||
    k.includes('GOIABA')
  ) {
    return 'Frutas';
  }
  return 'Tradicional';
}

function inferFixedCostCategory(name) {
  const k = normalizeKey(name);
  if (k.includes('LUZ') || k.includes('ENERGIA')) return 'Energia Elétrica';
  if (k.includes('GAS')) return 'Gás';
  if (k.includes('ALUGUEL')) return 'Aluguel';
  if (k.includes('IMPOSTO') || k.includes('CNPJ') || k.includes('MEI')) {
    return 'Impostos / MEI';
  }
  if (k.includes('INTERNET') || k.includes('TELEFONE')) {
    return 'Internet / Telefone';
  }
  return 'Operacional';
}

// ---------------------------------------------------------------------------
// 3. Leitura e Mapeamento da Planilha Excel
// ---------------------------------------------------------------------------
function parseWorkbook(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Planilha não encontrada em: ${filePath}`);
  }

  const wb = XLSX.readFile(filePath);

  // ---- A) Insumos (aba `ingr` ou `Insumos`) ----
  const insumosMap = new Map(); // normalizedKey -> objeto insumo
  const ingrSheetName =
    wb.SheetNames.find((n) => normalizeKey(n) === 'INGR') ||
    wb.SheetNames.find((n) => normalizeKey(n).includes('INSUMO'));

  if (ingrSheetName) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[ingrSheetName], {
      header: 1,
      defval: null,
    });

    // Localiza a linha de cabeçalho dinamicamente
    let headerIdx = rows.findIndex((r) =>
      r.some((cell) => {
        const k = normalizeKey(cell);
        return k === 'INGREDIENTE' || k === 'INSUMO';
      })
    );
    if (headerIdx === -1) headerIdx = 4;

    const headerRow = rows[headerIdx] || [];
    const colNome = headerRow.findIndex((c) => {
      const k = normalizeKey(c);
      return k === 'INGREDIENTE' || k === 'INSUMO';
    });
    const colUnid = headerRow.findIndex((c) => normalizeKey(c).startsWith('UNID'));
    const colCont = headerRow.findIndex((c) => normalizeKey(c).startsWith('CONTEUD'));
    const colPreco = headerRow.findIndex((c) => normalizeKey(c).startsWith('PRECO'));

    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i];
      const rawName = r[colNome >= 0 ? colNome : 2];
      const name = normalizeText(rawName);
      if (!name) continue;

      const unidade = normalizeUnit(r[colUnid >= 0 ? colUnid : 3]);
      const conteudo = toNumber(r[colCont >= 0 ? colCont : 4], 0);
      const preco = toNumber(r[colPreco >= 0 ? colPreco : 5], 0);
      if (conteudo <= 0) continue;

      const key = normalizeKey(name);
      insumosMap.set(key, {
        key,
        nome: toTitleCase(name),
        unidade,
        conteudo_embalagem: round(conteudo, 4),
        preco_embalagem: round(preco, 2),
      });
    }
  }

  // ---- B) Preços de venda da aba `Sheet2` e margens da aba `prec` ----
  const sellingPriceByRecipe = new Map();
  if (wb.SheetNames.includes('Sheet2')) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets['Sheet2'], {
      header: 1,
      defval: null,
    });
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const name = normalizeText(r[0]);
      const precoVenda = toNumber(r[2], 0);
      if (name && precoVenda > 0) {
        sellingPriceByRecipe.set(normalizeKey(name), round(precoVenda, 2));
      }
    }
  }

  const precMarginByRecipe = new Map();
  if (wb.SheetNames.includes('prec')) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets['prec'], {
      header: 1,
      defval: null,
    });
    for (let i = 5; i < rows.length; i++) {
      const r = rows[i];
      const name = normalizeText(r[2]);
      const porcLucro = toNumber(r[10], 0);
      if (name && porcLucro > 0) {
        precMarginByRecipe.set(normalizeKey(name), porcLucro * 100);
      }
    }
  }

  // ---- C) Receitas e ingredientes (aba `rect`) ----
  const receitas = [];
  if (wb.SheetNames.includes('rect')) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets['rect'], {
      header: 1,
      defval: null,
    });

    let current = null;
    for (let i = 9; i < rows.length; i++) {
      const r = rows[i];
      const name = normalizeText(r[2]);
      const rendimento = r[4];
      const tempoMin = toNumber(r[5], 0);
      const rawUnit = normalizeText(r[7]);
      const conteudoEmb = toNumber(r[8], 0);
      const precoEmb = toNumber(r[9], 0);
      const qtdUsada = toNumber(r[10], 0);

      // Linha de cabeçalho de receita: tem nome, rendimento numérico > 0 e sem unidade
      if (name && typeof rendimento === 'number' && rendimento > 0 && !rawUnit) {
        const key = normalizeKey(name);
        current = {
          key,
          nome: toTitleCase(name),
          categoria: inferRecipeCategory(name),
          rendimento: round(rendimento, 2),
          unidade_rendimento: 'un',
          tempoMin: tempoMin > 0 ? Math.round(tempoMin) : null,
          ingredientes: new Map(), // insumoKey -> quantidade_usada
        };
        receitas.push(current);
        continue;
      }

      // Linha de ingrediente dentro da receita atual
      if (current && name && rawUnit && qtdUsada > 0) {
        const ingKey = normalizeKey(name);
        // Garante que todo insumo citado na receita exista em insumosMap
        if (!insumosMap.has(ingKey) && conteudoEmb > 0) {
          insumosMap.set(ingKey, {
            key: ingKey,
            nome: toTitleCase(name),
            unidade: normalizeUnit(rawUnit),
            conteudo_embalagem: round(conteudoEmb, 4),
            preco_embalagem: round(precoEmb, 2),
          });
        }
        const prevQtd = current.ingredientes.get(ingKey) || 0;
        current.ingredientes.set(ingKey, round(prevQtd + qtdUsada, 4));
      }
    }
  }

  // Calcula margem efetiva para cada receita para que o preço sugerido bata com a tabela de venda
  const receitasFinal = receitas.map((rec) => {
    let custoTotal = 0;
    const ingList = [];
    for (const [ingKey, qtd] of rec.ingredientes.entries()) {
      const ins = insumosMap.get(ingKey);
      if (!ins) continue;
      const custoUnit = ins.preco_embalagem / ins.conteudo_embalagem;
      custoTotal += qtd * custoUnit;
      ingList.push({ insumoKey: ingKey, quantidade_usada: qtd });
    }

    const custoUnit = rec.rendimento > 0 ? custoTotal / rec.rendimento : 0;
    const precoVendaTabela = sellingPriceByRecipe.get(rec.key);

    let margem = 100;
    if (precoVendaTabela && custoUnit > 0 && precoVendaTabela > custoUnit) {
      margem = round(((precoVendaTabela / custoUnit) - 1) * 100, 2);
    } else if (precMarginByRecipe.has(rec.key)) {
      margem = round(precMarginByRecipe.get(rec.key), 2);
    }

    const descParts = [];
    if (rec.tempoMin) descParts.push(`Tempo de preparo: ${rec.tempoMin} min`);
    if (precoVendaTabela) {
      descParts.push(
        `Preço de venda na planilha: R$ ${precoVendaTabela.toFixed(2).replace('.', ',')}`
      );
    }

    return {
      key: rec.key,
      nome: rec.nome,
      categoria: rec.categoria,
      descricao: descParts.length > 0 ? descParts.join(' | ') : null,
      rendimento: rec.rendimento,
      unidade_rendimento: rec.unidade_rendimento,
      margem_lucro_desejada: Math.max(0, margem),
      ingredientes: ingList,
    };
  });

  // ---- D) Custos Fixos (aba `cfixo`) ----
  const custosFixos = [];
  if (wb.SheetNames.includes('cfixo')) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets['cfixo'], {
      header: 1,
      defval: null,
    });

    for (let i = 5; i < rows.length; i++) {
      const r = rows[i];
      const rawLabel = normalizeText(r[1]);
      if (!rawLabel) continue;
      const key = normalizeKey(rawLabel);
      if (key.startsWith('TOTAL') || key.startsWith('CUSTO FIXO')) break;

      // Remove numeração inicial tipo "1- ", "6 - "
      const cleanName = rawLabel.replace(/^\d+\s*-\s*/, '').trim();
      const valorMes1 = toNumber(r[4], 0);
      const divideCasa = normalizeKey(r[9]) === 'SIM';
      const custoProducao = toNumber(r[11], 0);

      // Importa somente custos que têm valor real > 0
      const valorMensal = custoProducao > 0 ? custoProducao : valorMes1;
      if (valorMensal <= 0) continue;

      const obs = divideCasa
        ? `Rateado com a casa (conta integral: R$ ${valorMes1.toFixed(2).replace('.', ',')})`
        : 'Custo exclusivo da produção';

      custosFixos.push({
        nome: cleanName,
        categoria: inferFixedCostCategory(cleanName),
        valor_mensal: round(valorMensal, 2),
        dia_vencimento: 10,
        ativo: true,
        observacoes: obs,
      });
    }
  }

  // ---- E) Produção / Lotes (aba `Sheet1`) ----
  const producoes = [];
  if (wb.SheetNames.includes('Sheet1')) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets['Sheet1'], {
      header: 1,
      defval: null,
    });

    let currentDate = null;
    let colCustoTotal = 5;
    const seqByDate = new Map();

    // Aliases conhecidos de nomes na planilha de produção -> receitas
    const recipeAliases = {
      'NINHO COM MORANGO': 'NINHO COM GELEIA DE MORANGO',
    };

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const firstCell = r[0];

      // Linha de data (serial do Excel ex: 46348)
      if (typeof firstCell === 'number' && firstCell > 40000 && firstCell < 60000) {
        currentDate = excelSerialToISO(firstCell);
        continue;
      }

      const firstText = normalizeText(firstCell);
      if (!firstText) continue;
      const firstKey = normalizeKey(firstText);

      // Linha de cabeçalho do bloco de produção
      if (firstKey === 'SABOR') {
        const idx = r.findIndex((c) => normalizeKey(c) === 'CUSTO TOTAL');
        colCustoTotal = idx >= 0 ? idx : 4;
        continue;
      }

      // Ignora linhas de resumo
      if (firstKey === 'TOTAL' || firstKey.startsWith('CUSTO VS')) {
        continue;
      }

      if (!currentDate) continue;

      const qtd = toNumber(r[1], 0);
      const valorUnit = toNumber(r[2], 0);
      const custoTotal = toNumber(r[colCustoTotal], 0);
      if (qtd <= 0) continue;

      const resolvedKey = recipeAliases[firstKey] || firstKey;
      const nextSeq = (seqByDate.get(currentDate) || 0) + 1;
      seqByDate.set(currentDate, nextSeq);

      const dateCompact = currentDate.replace(/-/g, '');
      const loteCode = `LOTE-${dateCompact}-${String(nextSeq).padStart(2, '0')}`;

      producoes.push({
        data_producao: currentDate,
        recipeKey: resolvedKey,
        recipeNameRaw: toTitleCase(firstText),
        lote: loteCode,
        quantidade_real: round(qtd, 2),
        custo_total_producao: round(Math.max(0, custoTotal), 2),
        valor_unitario_venda: round(Math.max(0, valorUnit), 2),
        status: 'concluido',
        observacoes: 'Importado da planilha TABELA DINDIN.xlsx',
      });
    }
  }

  return {
    insumos: Array.from(insumosMap.values()),
    receitas: receitasFinal,
    custosFixos,
    producoes,
  };
}

// ---------------------------------------------------------------------------
// 4. Conectar ao Supabase e obter user_id autenticado
// ---------------------------------------------------------------------------
async function createAuthenticatedSupabase() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL não encontrada no .env.local.');
  }

  // Modo A: Service Role Key (ignora RLS, vincula ao usuário real do Auth)
  if (serviceRoleKey) {
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const targetEmail =
      getCliArg('--email=') || process.env.SEED_USER_EMAIL || '';
    const { data, error } = await supabase.auth.admin.listUsers({
      page: 1,
      perPage: 50,
    });
    if (error) throw new Error(`Erro ao listar usuários no Supabase: ${error.message}`);

    const users = data?.users ?? [];
    if (users.length === 0) {
      throw new Error(
        'Nenhum usuário encontrado no Supabase Auth. Crie sua conta na tela /login do site primeiro!'
      );
    }

    const user = targetEmail
      ? users.find(
          (u) => (u.email || '').toLowerCase() === targetEmail.toLowerCase()
        )
      : users[0];

    if (!user) {
      throw new Error(
        `Usuário "${targetEmail}" não encontrado no Supabase Auth.`
      );
    }

    return { supabase, userId: user.id, userEmail: user.email, mode: 'service_role' };
  }

  // Modo B: Anon Key + login com e-mail e senha
  if (!anonKey) {
    throw new Error(
      'NEXT_PUBLIC_SUPABASE_ANON_KEY não encontrada no .env.local.'
    );
  }

  const email = getCliArg('--email=') || process.env.SEED_USER_EMAIL;
  const password = getCliArg('--password=') || process.env.SEED_USER_PASSWORD;

  if (!email || !password) {
    throw new Error(
      [
        'Autenticação necessária por causa do Row Level Security (RLS)!',
        'Adicione no .env.local UMA das opções abaixo:',
        '  Opção 1 (recomendada): SUPABASE_SERVICE_ROLE_KEY=sua-service-role-key',
        '  Opção 2: SEED_USER_EMAIL=seu-email e SEED_USER_PASSWORD=sua-senha',
        'Ou execute passando: node scripts/seed.js --email=SEU_EMAIL --password=SUA_SENHA',
      ].join('\n')
    );
  }

  const supabase = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error || !data.user) {
    throw new Error(
      `Falha ao autenticar com ${email}: ${error?.message || 'Credenciais inválidas'}`
    );
  }

  return { supabase, userId: data.user.id, userEmail: data.user.email, mode: 'anon_login' };
}

// ---------------------------------------------------------------------------
// 5. Execução principal
// ---------------------------------------------------------------------------
async function main() {
  loadEnvLocal();
  const isDryRun = process.argv.includes('--dry-run');

  console.log('Lendo planilha:', EXCEL_PATH);
  const parsed = parseWorkbook(EXCEL_PATH);

  console.log('\nResumo extraído da planilha:');
  console.log(`  - Insumos: ${parsed.insumos.length}`);
  console.log(`  - Receitas: ${parsed.receitas.length}`);
  console.log(
    `  - Ingredientes vinculados às receitas: ${parsed.receitas.reduce(
      (sum, r) => sum + r.ingredientes.length,
      0
    )}`
  );
  console.log(`  - Custos Fixos ativos: ${parsed.custosFixos.length}`);
  console.log(`  - Lotes de Produção: ${parsed.producoes.length}`);

  if (isDryRun) {
    console.log('\n[DRY-RUN] Amostra de dados mapeados:');
    console.log('  Insumos (3 primeiros):', parsed.insumos.slice(0, 3));
    console.log('  Receitas (2 primeiras):', parsed.receitas.slice(0, 2));
    console.log('  Custos Fixos:', parsed.custosFixos);
    console.log('  Produção (3 primeiros):', parsed.producoes.slice(0, 3));
    console.log('\n[DRY-RUN] Nenhum dado foi enviado ao Supabase.');
    return;
  }

  const { supabase, userId, userEmail, mode } =
    await createAuthenticatedSupabase();
  console.log(
    `\nConectado ao Supabase (${mode}) para o usuário: ${userEmail} (${userId})`
  );

  // ---- 1) Inserir / mapear INSUMOS ----
  const { data: existingInsumos, error: errExIns } = await supabase
    .from('insumos')
    .select('id, nome')
    .eq('user_id', userId);
  if (errExIns) throw errExIns;

  const insumoIdByKey = new Map();
  for (const row of existingInsumos ?? []) {
    insumoIdByKey.set(normalizeKey(row.nome), row.id);
  }

  const newInsumos = parsed.insumos.filter((i) => !insumoIdByKey.has(i.key));
  if (newInsumos.length > 0) {
    const { data: insertedIns, error: errIns } = await supabase
      .from('insumos')
      .insert(
        newInsumos.map((i) => ({
          user_id: userId,
          nome: i.nome,
          unidade: i.unidade,
          conteudo_embalagem: i.conteudo_embalagem,
          preco_embalagem: i.preco_embalagem,
        }))
      )
      .select('id, nome');
    if (errIns) throw errIns;
    for (const row of insertedIns ?? []) {
      insumoIdByKey.set(normalizeKey(row.nome), row.id);
    }
  }
  console.log(
    `✓ Insumos: ${newInsumos.length} inserido(s), ${
      parsed.insumos.length - newInsumos.length
    } já existente(s).`
  );

  // ---- 2) Inserir / mapear RECEITAS e RECEITA_INGREDIENTES ----
  const { data: existingReceitas, error: errExRec } = await supabase
    .from('receitas')
    .select('id, nome')
    .eq('user_id', userId);
  if (errExRec) throw errExRec;

  const receitaIdByKey = new Map();
  for (const row of existingReceitas ?? []) {
    receitaIdByKey.set(normalizeKey(row.nome), row.id);
  }

  let receitasCriadas = 0;
  let ingredientesCriados = 0;

  for (const rec of parsed.receitas) {
    let receitaId = receitaIdByKey.get(rec.key);
    let isNew = false;

    if (!receitaId) {
      const { data: insertedRec, error: errRec } = await supabase
        .from('receitas')
        .insert({
          user_id: userId,
          nome: rec.nome,
          categoria: rec.categoria,
          descricao: rec.descricao,
          rendimento: rec.rendimento,
          unidade_rendimento: rec.unidade_rendimento,
          margem_lucro_desejada: rec.margem_lucro_desejada,
        })
        .select('id')
        .single();
      if (errRec) throw errRec;
      receitaId = insertedRec.id;
      receitaIdByKey.set(rec.key, receitaId);
      receitasCriadas++;
      isNew = true;
    }

    if (isNew && rec.ingredientes.length > 0) {
      const ingRows = rec.ingredientes
        .map((item) => {
          const insumoId = insumoIdByKey.get(item.insumoKey);
          if (!insumoId) return null;
          return {
            user_id: userId,
            receita_id: receitaId,
            insumo_id: insumoId,
            quantidade_usada: item.quantidade_usada,
          };
        })
        .filter(Boolean);

      if (ingRows.length > 0) {
        const { error: errRI } = await supabase
          .from('receita_ingredientes')
          .insert(ingRows);
        if (errRI) throw errRI;
        ingredientesCriados += ingRows.length;
      }
    }
  }
  console.log(
    `✓ Receitas: ${receitasCriadas} criada(s), ${
      parsed.receitas.length - receitasCriadas
    } já existente(s).`
  );
  console.log(`✓ Ingredientes vinculados às receitas: ${ingredientesCriados}.`);

  // ---- 3) Inserir CUSTOS FIXOS ----
  const { data: existingCustos, error: errExCF } = await supabase
    .from('custos_fixos')
    .select('id, nome')
    .eq('user_id', userId);
  if (errExCF) throw errExCF;

  const existingCustoKeys = new Set(
    (existingCustos ?? []).map((c) => normalizeKey(c.nome))
  );
  const newCustos = parsed.custosFixos.filter(
    (c) => !existingCustoKeys.has(normalizeKey(c.nome))
  );

  if (newCustos.length > 0) {
    const { error: errCF } = await supabase.from('custos_fixos').insert(
      newCustos.map((c) => ({
        user_id: userId,
        ...c,
      }))
    );
    if (errCF) throw errCF;
  }
  console.log(
    `✓ Custos Fixos: ${newCustos.length} inserido(s), ${
      parsed.custosFixos.length - newCustos.length
    } já existente(s).`
  );

  // ---- 4) Inserir PRODUÇÃO (Lotes) + FINANCEIRO ----
  const { data: existingProd, error: errExProd } = await supabase
    .from('producao')
    .select('id, lote')
    .eq('user_id', userId);
  if (errExProd) throw errExProd;

  const existingLotes = new Set((existingProd ?? []).map((p) => p.lote));
  const prodToInsert = [];

  for (const p of parsed.producoes) {
    if (existingLotes.has(p.lote)) continue;
    const receitaId = receitaIdByKey.get(p.recipeKey);
    if (!receitaId) {
      console.warn(
        `  ⚠ Lote ${p.lote} pulado: receita "${p.recipeNameRaw}" não encontrada.`
      );
      continue;
    }
    prodToInsert.push({
      user_id: userId,
      receita_id: receitaId,
      data_producao: p.data_producao,
      lote: p.lote,
      quantidade_real: p.quantidade_real,
      custo_total_producao: p.custo_total_producao,
      valor_unitario_venda: p.valor_unitario_venda,
      status: p.status,
      observacoes: p.observacoes,
      _recipeLabel: p.recipeNameRaw,
    });
  }

  let finInseridos = 0;
  if (prodToInsert.length > 0) {
    const { data: insertedProd, error: errProd } = await supabase
      .from('producao')
      .insert(
        prodToInsert.map(({ _recipeLabel, ...row }) => {
          void _recipeLabel;
          return row;
        })
      )
      .select('id, lote, data_producao, quantidade_real, faturamento');
    if (errProd) throw errProd;

    const labelByLote = new Map(
      prodToInsert.map((p) => [p.lote, p._recipeLabel])
    );

    const finRows = (insertedProd ?? [])
      .filter((p) => Number(p.faturamento) > 0)
      .map((p) => ({
        user_id: userId,
        data_lancamento: p.data_producao,
        tipo: 'receita',
        categoria: 'Venda de Lote',
        descricao: `Lote ${p.lote} - ${labelByLote.get(p.lote) || 'Produção'} (${p.quantidade_real} un)`,
        valor: Number(p.faturamento),
        status: 'pago',
        forma_pagamento: 'Pix',
        producao_id: p.id,
      }));

    if (finRows.length > 0) {
      const { error: errFin } = await supabase
        .from('financeiro')
        .insert(finRows);
      if (errFin) throw errFin;
      finInseridos = finRows.length;
    }
  }

  console.log(
    `✓ Produção (Lotes): ${prodToInsert.length} inserido(s), ${
      parsed.producoes.length - prodToInsert.length
    } já existente(s).`
  );
  console.log(`✓ Financeiro (Vendas de Lote): ${finInseridos} lançamento(s).`);
  console.log('\n🎉 Importação concluída com sucesso! Atualize a tela do site.');
}

main().catch((err) => {
  console.error('\n❌ Erro na importação:\n', err.message || err);
  process.exit(1);
});
