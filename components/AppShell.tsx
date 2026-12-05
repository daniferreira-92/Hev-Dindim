'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Package,
  BookOpenCheck,
  Factory,
  Snowflake,
  Store,
  ShoppingBag,
  Receipt,
  Wallet,
  Settings,
  LogOut,
  Menu,
  X,
  Sparkles,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { useBranding } from '@/components/BrandingProvider';
import { BrandLogo } from '@/components/BrandLogo';

const navItems = [
  { href: '/', label: 'Início', icon: LayoutDashboard },
  { href: '/insumos', label: 'Insumos', icon: Package },
  { href: '/receitas', label: 'Receitas', icon: BookOpenCheck },
  { href: '/producao', label: 'Lançar Lote', icon: Factory },
  { href: '/freezer', label: 'Meu Freezer', icon: Snowflake },
  { href: '/comercios', label: 'Comércios & Envios', icon: Store },
  { href: '/vendas', label: 'Registrar Venda', icon: ShoppingBag },
  { href: '/custos-fixos', label: 'Custos Fixos', icon: Receipt },
  { href: '/financeiro', label: 'Financeiro', icon: Wallet },
  { href: '/configuracoes', label: 'Configurações', icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { branding } = useBranding();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadUser() {
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (active) {
          setUserEmail(user?.email ?? null);
        }
      } catch {
        // Ignora erro caso .env.local ainda não esteja preenchido
      }
    }
    loadUser();
    return () => {
      active = false;
    };
  }, []);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      router.push('/login');
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  const SidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-[#eae0d5]">
      {/* Marca */}
      <div className="px-6 py-6 border-b border-[#f3ebe2]">
        <Link
          href="/"
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-3 group"
        >
          <div className="group-hover:scale-105 transition-transform">
            <BrandLogo
              logoUrl={branding.logo_url}
              alt={branding.nome_site}
              size="md"
            />
          </div>
          <div className="min-w-0">
            <span className="block text-base font-extrabold tracking-tight text-[#2b1b17] truncate">
              {branding.nome_site}
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-brand truncate max-w-full">
              <Sparkles className="w-3 h-3 shrink-0" />
              <span className="truncate">{branding.subtitulo_menu}</span>
            </span>
          </div>
        </Link>
      </div>

      {/* Menu */}
      <nav className="flex-1 px-3.5 py-5 space-y-1 overflow-y-auto">
        <p className="px-3 mb-2 text-[11px] font-bold uppercase tracking-wider text-[#9c867c]">
          Gestão do Negócio
        </p>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            item.href === '/'
              ? pathname === '/'
              : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                isActive
                  ? 'bg-brand-soft text-brand shadow-xs ring-1 ring-brand-border'
                  : 'text-[#5b4740] hover:bg-[#f8f3ec] hover:text-[#2b1b17]'
              }`}
            >
              <Icon
                className={`w-5 h-5 shrink-0 ${
                  isActive ? 'text-brand' : 'text-[#8e786f]'
                }`}
              />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Rodapé do usuário */}
      <div className="p-4 border-t border-[#f3ebe2] bg-[#fcfaf7]">
        {userEmail && (
          <div className="mb-3 px-2.5 py-2 rounded-xl bg-white border border-[#efe5da]">
            <p className="text-[11px] font-semibold text-[#9c867c] uppercase tracking-wider">
              Conta conectada
            </p>
            <p className="text-xs font-semibold text-[#2b1b17] truncate mt-0.5">
              {userEmail}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
          className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-[#6e5a53] hover:text-brand hover:bg-brand-soft border border-transparent hover:border-brand-border transition-colors cursor-pointer disabled:opacity-60"
        >
          <LogOut className="w-4 h-4" />
          <span>{signingOut ? 'Saindo...' : 'Sair da conta'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#faf6f1]">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:block w-64 shrink-0 fixed inset-y-0 left-0 z-30">
        {SidebarContent}
      </aside>

      {/* Drawer Mobile */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden bg-[#2b1b17]/40 backdrop-blur-[2px]"
          onClick={() => setMobileOpen(false)}
        >
          <div
            className="w-72 h-full relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute top-4 right-4 z-50 p-2 rounded-xl bg-white/90 text-[#2b1b17] shadow-sm cursor-pointer"
              aria-label="Fechar menu"
            >
              <X className="w-5 h-5" />
            </button>
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Conteúdo principal */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">
        {/* Header Mobile */}
        <header className="lg:hidden sticky top-0 z-20 flex items-center justify-between px-4 py-3 bg-white/95 backdrop-blur border-b border-[#eae0d5]">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="p-2 rounded-xl text-[#2b1b17] hover:bg-[#f5eee6] transition-colors cursor-pointer"
            aria-label="Abrir menu"
          >
            <Menu className="w-6 h-6" />
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <BrandLogo
              logoUrl={branding.logo_url}
              alt={branding.nome_site}
              size="sm"
            />
            <span className="font-extrabold text-sm text-[#2b1b17] truncate">
              {branding.nome_site}
            </span>
          </div>
          <div className="w-10" />
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
