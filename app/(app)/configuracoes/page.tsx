'use client';

import { useEffect, useState } from 'react';
import {
  Palette,
  Type,
  Save,
  RotateCcw,
  Check,
  Sparkles,
  IceCreamCone,
  LayoutDashboard,
  Eye,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { useBranding } from '@/components/BrandingProvider';
import {
  applyThemeToDocument,
  DEFAULT_BRANDING,
  isValidHex,
  normalizeBranding,
  THEME_PRESETS,
  type BrandingSettings,
} from '@/utils/theme';
import { FeedbackBanner } from '@/components/Feedback';

export default function ConfiguracoesPage() {
  const { branding, loaded, updateBrandingLocal } = useBranding();
  const [form, setForm] = useState<BrandingSettings>(branding);
  const [initialized, setInitialized] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  // Sincroniza o formulário assim que o BrandingProvider carregar do Supabase
  useEffect(() => {
    if (loaded && !initialized) {
      const timer = window.setTimeout(() => {
        setForm(branding);
        setInitialized(true);
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [loaded, initialized, branding]);

  // Aplica pré-visualização ao vivo das cores enquanto edita; reverte ao sair se não salvou
  useEffect(() => {
    applyThemeToDocument(form.cor_primaria, form.cor_destaque);
  }, [form.cor_primaria, form.cor_destaque]);

  useEffect(() => {
    return () => {
      applyThemeToDocument(branding.cor_primaria, branding.cor_destaque);
    };
  }, [branding.cor_primaria, branding.cor_destaque]);

  function handleSelectPreset(presetId: string) {
    const preset = THEME_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setForm((prev) => ({
      ...prev,
      tema_id: preset.id,
      cor_primaria: preset.cor_primaria,
      cor_destaque: preset.cor_destaque,
    }));
  }

  function handleResetDefaults() {
    setForm(DEFAULT_BRANDING);
    setFeedback({
      type: 'success',
      message:
        'Valores padrão restaurados na pré-visualização. Clique em "Salvar Configurações" para confirmar.',
    });
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    if (!form.nome_site.trim()) {
      setFeedback({ type: 'error', message: 'Informe o nome do site.' });
      return;
    }
    if (!isValidHex(form.cor_primaria) || !isValidHex(form.cor_destaque)) {
      setFeedback({
        type: 'error',
        message: 'Informe cores válidas no formato hexadecimal (ex: #c23b5a).',
      });
      return;
    }

    const clean = normalizeBranding(form);
    setSaving(true);
    try {
      const supabase = createClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        throw new Error('Sua sessão expirou. Faça login novamente.');
      }

      const { error } = await supabase.from('configuracoes').upsert(
        {
          user_id: user.id,
          nome_site: clean.nome_site,
          subtitulo_menu: clean.subtitulo_menu,
          login_titulo: clean.login_titulo,
          login_subtitulo: clean.login_subtitulo,
          tema_id: clean.tema_id,
          cor_primaria: clean.cor_primaria,
          cor_destaque: clean.cor_destaque,
        },
        { onConflict: 'user_id' }
      );

      if (error) {
        if (
          error.code === '42P01' ||
          error.message.toLowerCase().includes('configuracoes')
        ) {
          throw new Error(
            'A tabela "configuracoes" ainda não foi criada no seu Supabase. Execute o script SQL supabase/migrations/002_configuracoes.sql no SQL Editor do Supabase e tente novamente.'
          );
        }
        throw error;
      }

      updateBrandingLocal(clean);
      setForm(clean);
      setFeedback({
        type: 'success',
        message:
          'Personalização salva com sucesso! O nome, os textos e o tema já foram aplicados em todo o sistema.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Erro ao salvar configurações.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Configurações & Personalização
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Personalize o nome da sua marca, os textos da tela de login e a
            paleta de cores do sistema.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#f5eee6] text-[#54413b] border border-[#e5d9cc] text-sm font-semibold transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Restaurar Padrão</span>
          </button>
        </div>
      </div>

      {feedback && (
        <FeedbackBanner
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      <form
        onSubmit={handleSave}
        className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start"
      >
        {/* Coluna esquerda (2/3): Formulários */}
        <div className="xl:col-span-2 space-y-6">
          {/* Card 1: Textos e Marca */}
          <section className="bg-white rounded-2xl border border-[#eae0d5] p-6 shadow-xs space-y-5">
            <div className="flex items-center gap-3 pb-4 border-b border-[#f3ebe2]">
              <div className="p-2.5 rounded-xl bg-brand-soft text-brand">
                <Type className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-[#2b1b17]">
                  Identidade e Textos
                </h2>
                <p className="text-xs text-[#8c766d]">
                  Estes textos aparecem no menu lateral, cabeçalho mobile e tela
                  de login.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Nome do Site / Marca *
                </label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={form.nome_site}
                  onChange={(e) =>
                    setForm({ ...form, nome_site: e.target.value })
                  }
                  placeholder="Ex: Tabela Dindin"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Subtítulo do Menu
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={form.subtitulo_menu}
                  onChange={(e) =>
                    setForm({ ...form, subtitulo_menu: e.target.value })
                  }
                  placeholder="Ex: Gestão de Doces"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Título de Boas-vindas (Tela de Login)
              </label>
              <input
                type="text"
                maxLength={140}
                value={form.login_titulo}
                onChange={(e) =>
                  setForm({ ...form, login_titulo: e.target.value })
                }
                placeholder="Ex: Descubra o lucro real de cada receita e lote produzido."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Subtítulo de Boas-vindas (Tela de Login)
              </label>
              <textarea
                rows={3}
                maxLength={320}
                value={form.login_subtitulo}
                onChange={(e) =>
                  setForm({ ...form, login_subtitulo: e.target.value })
                }
                placeholder="Breve descrição exibida na coluna esquerda da tela de login..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm resize-none"
              />
            </div>
          </section>

          {/* Card 2: Paleta de Cores */}
          <section className="bg-white rounded-2xl border border-[#eae0d5] p-6 shadow-xs space-y-5">
            <div className="flex items-center gap-3 pb-4 border-b border-[#f3ebe2]">
              <div className="p-2.5 rounded-xl bg-brand-soft text-brand">
                <Palette className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-[#2b1b17]">
                  Tema de Cores do Sistema
                </h2>
                <p className="text-xs text-[#8c766d]">
                  Escolha uma paleta pronta ou personalize exatamente as cores da
                  sua marca.
                </p>
              </div>
            </div>

            {/* Paletas Pré-definidas */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#8c766d] mb-3">
                Paletas Pré-definidas
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {THEME_PRESETS.map((preset) => {
                  const selected =
                    form.tema_id === preset.id &&
                    form.cor_primaria.toLowerCase() ===
                      preset.cor_primaria.toLowerCase();

                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset.id)}
                      className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                        selected
                          ? 'border-brand bg-brand-soft ring-2 ring-brand/20'
                          : 'border-[#eae0d5] bg-[#fcfaf7] hover:bg-white hover:border-[#d5c6b5]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="flex items-center -space-x-1.5">
                          <span
                            className="w-6 h-6 rounded-full border-2 border-white shadow-xs"
                            style={{ backgroundColor: preset.cor_primaria }}
                          />
                          <span
                            className="w-6 h-6 rounded-full border-2 border-white shadow-xs"
                            style={{ backgroundColor: preset.cor_destaque }}
                          />
                        </div>
                        {selected && (
                          <span className="w-5 h-5 rounded-full bg-brand text-white flex items-center justify-center">
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-bold text-[#2b1b17]">
                        {preset.name}
                      </p>
                      <p className="text-[11px] text-[#7d6860] mt-0.5">
                        {preset.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Seletor Personalizado */}
            <div className="pt-3 border-t border-[#f3ebe2]">
              <p className="text-xs font-bold uppercase tracking-wider text-[#8c766d] mb-3">
                Cores Personalizadas
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-2xl bg-[#fcfaf7] border border-[#eae0d5] flex items-center justify-between gap-3">
                  <div>
                    <label
                      htmlFor="cor-primaria"
                      className="block text-sm font-bold text-[#2b1b17]"
                    >
                      Cor Primária
                    </label>
                    <p className="text-xs text-[#8c766d]">
                      Botões, menu ativo e gráficos
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="cor-primaria"
                      type="color"
                      value={
                        isValidHex(form.cor_primaria)
                          ? form.cor_primaria
                          : DEFAULT_BRANDING.cor_primaria
                      }
                      onChange={(e) =>
                        setForm({
                          ...form,
                          tema_id: 'personalizado',
                          cor_primaria: e.target.value,
                        })
                      }
                      className="w-10 h-10 rounded-xl border border-[#dfd2c3] bg-white cursor-pointer p-1"
                    />
                    <input
                      type="text"
                      value={form.cor_primaria}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          tema_id: 'personalizado',
                          cor_primaria: e.target.value,
                        })
                      }
                      className="w-24 px-2.5 py-2 rounded-lg border border-[#e2d6c8] bg-white font-mono text-xs uppercase text-[#2b1b17]"
                    />
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-[#fcfaf7] border border-[#eae0d5] flex items-center justify-between gap-3">
                  <div>
                    <label
                      htmlFor="cor-destaque"
                      className="block text-sm font-bold text-[#2b1b17]"
                    >
                      Cor de Destaque
                    </label>
                    <p className="text-xs text-[#8c766d]">
                      Gradiente da marca e detalhes
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="cor-destaque"
                      type="color"
                      value={
                        isValidHex(form.cor_destaque)
                          ? form.cor_destaque
                          : DEFAULT_BRANDING.cor_destaque
                      }
                      onChange={(e) =>
                        setForm({
                          ...form,
                          tema_id: 'personalizado',
                          cor_destaque: e.target.value,
                        })
                      }
                      className="w-10 h-10 rounded-xl border border-[#dfd2c3] bg-white cursor-pointer p-1"
                    />
                    <input
                      type="text"
                      value={form.cor_destaque}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          tema_id: 'personalizado',
                          cor_destaque: e.target.value,
                        })
                      }
                      className="w-24 px-2.5 py-2 rounded-lg border border-[#e2d6c8] bg-white font-mono text-xs uppercase text-[#2b1b17]"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-[#f3ebe2]">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md transition-all cursor-pointer disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                <span>
                  {saving ? 'Salvando...' : 'Salvar Configurações'}
                </span>
              </button>
            </div>
          </section>
        </div>

        {/* Coluna direita (1/3): Pré-visualização ao vivo */}
        <aside className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs space-y-5 xl:sticky xl:top-6">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#8c766d]">
            <Eye className="w-4 h-4 text-brand" />
            <span>Pré-visualização ao vivo</span>
          </div>

          {/* Miniatura do Menu */}
          <div className="rounded-2xl border border-[#efe5da] p-4 bg-[#fcfaf7] space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#9c867c]">
              Barra Lateral
            </p>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl brand-gradient text-white flex items-center justify-center shadow-sm shrink-0">
                <IceCreamCone className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-[#2b1b17] truncate">
                  {form.nome_site || DEFAULT_BRANDING.nome_site}
                </p>
                <p className="text-[10px] font-bold uppercase tracking-wider text-brand inline-flex items-center gap-1 truncate max-w-full">
                  <Sparkles className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">
                    {form.subtitulo_menu || DEFAULT_BRANDING.subtitulo_menu}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-brand-soft text-brand ring-1 ring-brand-border text-xs font-bold">
              <LayoutDashboard className="w-4 h-4" />
              <span>Dashboard (Ativo)</span>
            </div>

            <button
              type="button"
              className="w-full py-2 px-3 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold transition-colors"
            >
              Botão Principal
            </button>
          </div>

          {/* Miniatura da Tela de Login */}
          <div className="rounded-2xl brand-hero-gradient p-5 text-white space-y-3 shadow-md">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center">
                <IceCreamCone className="w-4 h-4" />
              </div>
              <span className="text-xs font-extrabold truncate">
                {form.nome_site || DEFAULT_BRANDING.nome_site}
              </span>
            </div>
            <p className="text-base font-extrabold leading-snug">
              {form.login_titulo || DEFAULT_BRANDING.login_titulo}
            </p>
            <p className="text-xs text-white/80 leading-relaxed line-clamp-4">
              {form.login_subtitulo || DEFAULT_BRANDING.login_subtitulo}
            </p>
          </div>
        </aside>
      </form>
    </div>
  );
}
