'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { createClient } from '@/utils/supabase/client';
import {
  applyThemeToDocument,
  DEFAULT_BRANDING,
  normalizeBranding,
  type BrandingSettings,
} from '@/utils/theme';

const STORAGE_KEY = 'tabela_dindim_branding_v1';

interface BrandingContextValue {
  branding: BrandingSettings;
  loaded: boolean;
  updateBrandingLocal: (next: BrandingSettings) => void;
  refreshBranding: () => Promise<void>;
}

const BrandingContext = createContext<BrandingContextValue>({
  branding: DEFAULT_BRANDING,
  loaded: false,
  updateBrandingLocal: () => {},
  refreshBranding: async () => {},
});

function readCachedBranding(): BrandingSettings | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return normalizeBranding(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeCachedBranding(settings: BrandingSettings) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignora caso localStorage não esteja disponível
  }
}

export function BrandingProvider({ children }: { children: React.ReactNode }) {
  const [branding, setBranding] = useState<BrandingSettings>(DEFAULT_BRANDING);
  const [loaded, setLoaded] = useState(false);

  const applyAndStore = useCallback((next: BrandingSettings) => {
    const clean = normalizeBranding(next);
    setBranding(clean);
    applyThemeToDocument(clean.cor_primaria, clean.cor_destaque);
    writeCachedBranding(clean);
    if (typeof document !== 'undefined') {
      document.title = `${clean.nome_site} | ${clean.subtitulo_menu}`;
    }
  }, []);

  const fetchFromSupabase = useCallback(async (): Promise<BrandingSettings | null> => {
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        const { data, error } = await supabase
          .from('configuracoes')
          .select(
            'nome_site, subtitulo_menu, login_titulo, login_subtitulo, tema_id, cor_primaria, cor_destaque, logo_url'
          )
          .eq('user_id', user.id)
          .maybeSingle();

        if (!error && data) {
          return normalizeBranding(data);
        }
      } else {
        // Na tela de login (visitante), busca a configuração visual pública mais recente
        const { data, error } = await supabase
          .from('configuracoes')
          .select(
            'nome_site, subtitulo_menu, login_titulo, login_subtitulo, tema_id, cor_primaria, cor_destaque, logo_url'
          )
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!error && data) {
          return normalizeBranding(data);
        }
      }
    } catch {
      // Fallback silencioso para padrões caso a tabela ainda não tenha sido criada
    }
    return null;
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      const cached = readCachedBranding();
      if (cached && !cancelled) {
        applyThemeToDocument(cached.cor_primaria, cached.cor_destaque);
        setBranding(cached);
        if (typeof document !== 'undefined') {
          document.title = `${cached.nome_site} | ${cached.subtitulo_menu}`;
        }
      }

      const remote = await fetchFromSupabase();
      if (!cancelled) {
        if (remote) {
          applyAndStore(remote);
        } else if (!cached) {
          applyThemeToDocument(
            DEFAULT_BRANDING.cor_primaria,
            DEFAULT_BRANDING.cor_destaque
          );
        }
        setLoaded(true);
      }
    }

    init();
    return () => {
      cancelled = true;
    };
  }, [fetchFromSupabase, applyAndStore]);

  const refreshBranding = useCallback(async () => {
    const remote = await fetchFromSupabase();
    if (remote) {
      applyAndStore(remote);
    }
  }, [fetchFromSupabase, applyAndStore]);

  const value = useMemo(
    () => ({
      branding,
      loaded,
      updateBrandingLocal: applyAndStore,
      refreshBranding,
    }),
    [branding, loaded, applyAndStore, refreshBranding]
  );

  return (
    <BrandingContext.Provider value={value}>
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding() {
  return useContext(BrandingContext);
}
