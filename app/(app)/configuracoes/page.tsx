'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Palette,
  Type,
  Save,
  RotateCcw,
  Check,
  Sparkles,
  LayoutDashboard,
  Eye,
  Upload,
  Image as ImageIcon,
  Wand2,
  Trash2,
  Sliders,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { useBranding } from '@/components/BrandingProvider';
import { BrandLogo } from '@/components/BrandLogo';
import { GlobalCostsSettings } from '@/components/GlobalCostsSettings';
import {
  applyThemeToDocument,
  DEFAULT_BRANDING,
  isValidHex,
  normalizeBranding,
  THEME_PRESETS,
  type BrandingSettings,
} from '@/utils/theme';
import {
  extractPaletteFromImageFile,
  type ExtractedPaletteSuggestion,
  type ImageColorExtractionResult,
} from '@/utils/colorExtractor';
import { FeedbackBanner } from '@/components/Feedback';

const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export default function ConfiguracoesPage() {
  const [activeTab, setActiveTab] = useState<'globais' | 'visual'>('globais');
  const { branding, loaded, updateBrandingLocal } = useBranding();
  const [form, setForm] = useState<BrandingSettings>(branding);
  const [initialized, setInitialized] = useState(false);
  const [saving, setSaving] = useState(false);

  // Estado de upload e extração de paleta pela imagem
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [extracted, setExtracted] =
    useState<ImageColorExtractionResult | null>(null);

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

  // Limpa URL temporária ao desmontar ou trocar a imagem
  useEffect(() => {
    return () => {
      if (localPreviewUrl) {
        URL.revokeObjectURL(localPreviewUrl);
      }
    };
  }, [localPreviewUrl]);

  // Aplica pré-visualização ao vivo das cores enquanto edita; reverte ao sair se não salvou
  useEffect(() => {
    applyThemeToDocument(form.cor_primaria, form.cor_destaque);
  }, [form.cor_primaria, form.cor_destaque]);

  useEffect(() => {
    return () => {
      applyThemeToDocument(branding.cor_primaria, branding.cor_destaque);
    };
  }, [branding.cor_primaria, branding.cor_destaque]);

  const effectiveLogoPreview = localPreviewUrl ?? form.logo_url;

  async function handleImageSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setFeedback(null);

    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setFeedback({
        type: 'error',
        message: 'Formato inválido. Envie uma imagem PNG, JPG ou WebP.',
      });
      event.target.value = '';
      return;
    }

    if (file.size > MAX_IMAGE_BYTES) {
      setFeedback({
        type: 'error',
        message: 'A imagem deve ter no máximo 5 MB.',
      });
      event.target.value = '';
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    setPendingLogoFile(file);
    setLocalPreviewUrl(previewUrl);
    setExtracting(true);

    try {
      const result = await extractPaletteFromImageFile(file);
      setExtracted(result);

      // Aplica imediatamente a sugestão principal na pré-visualização
      const mainSuggestion = result.suggestions[0];
      if (mainSuggestion) {
        setForm((prev) => ({
          ...prev,
          tema_id: mainSuggestion.id,
          cor_primaria: mainSuggestion.cor_primaria,
          cor_destaque: mainSuggestion.cor_destaque,
        }));
      }

      setFeedback({
        type: 'success',
        message:
          'Cores extraídas da sua imagem! Escolha uma das paletas sugeridas abaixo e clique em "Salvar Configurações" para publicar o logotipo e o tema.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível extrair as cores desta imagem.',
      });
    } finally {
      setExtracting(false);
    }
  }

  function handleApplyExtractedSuggestion(
    suggestion: ExtractedPaletteSuggestion
  ) {
    setForm((prev) => ({
      ...prev,
      tema_id: suggestion.id,
      cor_primaria: suggestion.cor_primaria,
      cor_destaque: suggestion.cor_destaque,
    }));
  }

  function handleRemoveLogo() {
    setPendingLogoFile(null);
    setLocalPreviewUrl(null);
    setExtracted(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setForm((prev) => ({ ...prev, logo_url: null }));
    setFeedback({
      type: 'success',
      message:
        'Logotipo removido da pré-visualização. Clique em "Salvar Configurações" para voltar ao ícone padrão.',
    });
  }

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
    setPendingLogoFile(null);
    setLocalPreviewUrl(null);
    setExtracted(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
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

      let finalLogoUrl = form.logo_url;

      // Faz upload do novo logotipo para o bucket público `brand-assets`
      if (pendingLogoFile) {
        const ext =
          pendingLogoFile.type === 'image/png'
            ? 'png'
            : pendingLogoFile.type === 'image/webp'
            ? 'webp'
            : 'jpg';
        const storagePath = `${user.id}/logo-${Date.now()}.${ext}`;

        const { error: uploadError } = await supabase.storage
          .from('brand-assets')
          .upload(storagePath, pendingLogoFile, {
            cacheControl: '3600',
            upsert: true,
            contentType: pendingLogoFile.type,
          });

        if (uploadError) {
          if (uploadError.message.toLowerCase().includes('bucket')) {
            throw new Error(
              'O bucket público "brand-assets" ainda não foi criado no Supabase Storage. Execute o script supabase/migrations/003_brand_logo_storage.sql no SQL Editor do Supabase e tente novamente.'
            );
          }
          throw new Error(
            `Erro ao enviar a imagem para o Storage: ${uploadError.message}`
          );
        }

        const { data: publicUrlData } = supabase.storage
          .from('brand-assets')
          .getPublicUrl(storagePath);

        finalLogoUrl = publicUrlData.publicUrl;
      }

      const clean = normalizeBranding({
        ...form,
        logo_url: finalLogoUrl,
      });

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
          logo_url: clean.logo_url,
        },
        { onConflict: 'user_id' }
      );

      if (error) {
        if (
          error.code === '42P01' ||
          error.code === '42703' ||
          error.message.toLowerCase().includes('logo_url') ||
          error.message.toLowerCase().includes('configuracoes')
        ) {
          throw new Error(
            'A coluna "logo_url" ou a tabela "configuracoes" ainda não foi atualizada no Supabase. Execute o script SQL supabase/migrations/003_brand_logo_storage.sql no SQL Editor do Supabase e tente novamente.'
          );
        }
        throw error;
      }

      setPendingLogoFile(null);
      setLocalPreviewUrl(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }

      updateBrandingLocal(clean);
      setForm(clean);
      setFeedback({
        type: 'success',
        message:
          'Personalização salva com sucesso! O logotipo, o nome, os textos e o tema já foram aplicados em todo o sistema.',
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
            Configurações
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Gerencie os custos reais de produção (água, energia, gás e
            pró-labore) e personalize a identidade visual do seu negócio.
          </p>
        </div>

        {activeTab === 'visual' && (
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
        )}
      </div>

      {/* Abas de Configurações */}
      <div className="inline-flex p-1.5 rounded-2xl bg-white border border-[#eae0d5] shadow-xs">
        <button
          type="button"
          onClick={() => setActiveTab('globais')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'globais'
              ? 'bg-brand text-white shadow-xs'
              : 'text-[#6e5a53] hover:text-[#2b1b17]'
          }`}
        >
          <Sliders className="w-4 h-4" />
          <span>Ajustes Globais (Água, Luz, Gás e Salário)</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('visual')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'visual'
              ? 'bg-brand text-white shadow-xs'
              : 'text-[#6e5a53] hover:text-[#2b1b17]'
          }`}
        >
          <Palette className="w-4 h-4" />
          <span>Identidade Visual & Tema</span>
        </button>
      </div>

      {activeTab === 'globais' ? (
        <GlobalCostsSettings />
      ) : (
        <>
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
          {/* Card 1: Upload de Logotipo & Extração Automática de Cores */}
          <section className="bg-white rounded-2xl border border-[#eae0d5] p-6 shadow-xs space-y-5">
            <div className="flex items-center gap-3 pb-4 border-b border-[#f3ebe2]">
              <div className="p-2.5 rounded-xl bg-brand-soft text-brand">
                <ImageIcon className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-[#2b1b17]">
                  Logotipo & Tema pela Imagem
                </h2>
                <p className="text-xs text-[#8c766d]">
                  Envie seu logotipo ou uma foto de referência (PNG, JPG ou
                  WebP) para extrair automaticamente a paleta de cores da sua
                  marca.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
              {/* Preview atual da imagem */}
              <div className="relative shrink-0">
                {effectiveLogoPreview ? (
                  <div className="w-24 h-24 rounded-2xl bg-[#fcfaf7] border border-[#e2d6c8] p-1.5 flex items-center justify-center overflow-hidden shadow-xs">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={effectiveLogoPreview}
                      alt="Pré-visualização do logotipo"
                      className="w-full h-full object-contain rounded-xl"
                    />
                  </div>
                ) : (
                  <div className="w-24 h-24 rounded-2xl border-2 border-dashed border-[#dfd2c3] bg-[#fcfaf7] flex flex-col items-center justify-center text-[#9c867c] gap-1">
                    <ImageIcon className="w-6 h-6" />
                    <span className="text-[10px] font-semibold">Sem logo</span>
                  </div>
                )}
              </div>

              {/* Botões de upload */}
              <div className="flex-1 space-y-2.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleImageSelected}
                  className="hidden"
                  id="brand-logo-upload"
                />

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={extracting}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-xs transition-all cursor-pointer disabled:opacity-60"
                  >
                    <Upload className="w-4 h-4" />
                    <span>
                      {extracting
                        ? 'Extraindo cores...'
                        : effectiveLogoPreview
                        ? 'Trocar Imagem'
                        : 'Enviar Logotipo / Imagem'}
                    </span>
                  </button>

                  {effectiveLogoPreview && (
                    <button
                      type="button"
                      onClick={handleRemoveLogo}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-red-50 text-[#6e5a53] hover:text-red-600 border border-[#e5d9cc] hover:border-red-200 text-xs font-bold transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remover logotipo</span>
                    </button>
                  )}
                </div>

                <p className="text-xs text-[#8c766d]">
                  PNG, JPG ou WebP até 5 MB. O logotipo substituirá o ícone
                  padrão na barra lateral e na tela de login.
                </p>
              </div>
            </div>

            {/* Resultado da Extração Automática via HTML5 Canvas */}
            {extracted && (
              <div className="p-4 rounded-2xl bg-[#fcfaf7] border border-[#eae0d5] space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wand2 className="w-4 h-4 text-brand" />
                    <p className="text-sm font-extrabold text-[#2b1b17]">
                      Paletas geradas a partir da sua imagem
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-[#8c766d] mr-1">
                      Cores detectadas:
                    </span>
                    {extracted.dominantColors.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            tema_id: 'personalizado',
                            cor_primaria: hex,
                          }))
                        }
                        title={`Usar ${hex} como cor primária`}
                        className="w-5 h-5 rounded-full border-2 border-white shadow-xs hover:scale-110 transition-transform cursor-pointer"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {extracted.suggestions.map((sug) => {
                    const selected =
                      form.tema_id === sug.id &&
                      form.cor_primaria.toLowerCase() ===
                        sug.cor_primaria.toLowerCase();

                    return (
                      <button
                        key={sug.id}
                        type="button"
                        onClick={() => handleApplyExtractedSuggestion(sug)}
                        className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                          selected
                            ? 'border-brand bg-brand-soft ring-2 ring-brand/20'
                            : 'border-[#e5d9cc] bg-white hover:border-[#cbb9a6]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <div className="flex items-center -space-x-1.5">
                            <span
                              className="w-6 h-6 rounded-full border-2 border-white shadow-xs"
                              style={{ backgroundColor: sug.cor_primaria }}
                              title={`Primária: ${sug.cor_primaria}`}
                            />
                            <span
                              className="w-6 h-6 rounded-full border-2 border-white shadow-xs"
                              style={{ backgroundColor: sug.cor_secundaria }}
                              title={`Secundária: ${sug.cor_secundaria}`}
                            />
                            <span
                              className="w-6 h-6 rounded-full border-2 border-white shadow-xs"
                              style={{ backgroundColor: sug.cor_destaque }}
                              title={`Destaque: ${sug.cor_destaque}`}
                            />
                          </div>
                          {selected && (
                            <span className="w-5 h-5 rounded-full bg-brand text-white flex items-center justify-center">
                              <Check className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-extrabold text-[#2b1b17]">
                          {sug.name}
                        </p>
                        <p className="text-[11px] text-[#7d6860] mt-0.5">
                          {sug.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Card 2: Textos e Marca */}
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

          {/* Card 3: Paleta de Cores */}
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
                  Escolha uma paleta pronta ou ajuste manualmente as cores
                  extraídas da sua imagem.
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
              <BrandLogo
                logoUrl={effectiveLogoPreview}
                alt={form.nome_site || DEFAULT_BRANDING.nome_site}
                size="md"
              />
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
              <span>Início (Ativo)</span>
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
            <div className="flex items-center gap-2.5">
              <BrandLogo
                logoUrl={effectiveLogoPreview}
                alt={form.nome_site || DEFAULT_BRANDING.nome_site}
                size="sm"
                variant="glass"
              />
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
        </>
      )}
    </div>
  );
}
