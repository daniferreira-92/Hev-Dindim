'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  IceCreamCone,
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  Sparkles,
  CheckCircle2,
  Calculator,
  TrendingUp,
  Package,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { FeedbackBanner } from '@/components/Feedback';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (password.length < 6) {
      setError('A senha precisa ter pelo menos 6 caracteres.');
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();

      if (mode === 'login') {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (signInError) {
          if (signInError.message.toLowerCase().includes('invalid login')) {
            setError('E-mail ou senha incorretos. Verifique seus dados.');
          } else if (
            signInError.message.toLowerCase().includes('email not confirmed')
          ) {
            setError(
              'Seu e-mail ainda não foi confirmado. Verifique sua caixa de entrada (ou desative a confirmação de e-mail no painel do Supabase em Authentication > Providers > Email).'
            );
          } else {
            setError(signInError.message);
          }
          return;
        }

        router.push('/');
        router.refresh();
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });

        if (signUpError) {
          setError(signUpError.message);
          return;
        }

        if (data.session) {
          router.push('/');
          router.refresh();
        } else {
          setSuccess(
            'Conta criada! Verifique seu e-mail para confirmar o cadastro e depois faça login.'
          );
          setMode('login');
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível conectar ao Supabase. Confira suas chaves no arquivo .env.local.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[#faf6f1]">
      {/* Painel decorativo esquerdo */}
      <div className="hidden lg:flex flex-col justify-between p-12 bg-gradient-to-br from-[#3a1d24] via-[#592332] to-[#9c2f4b] text-white relative overflow-hidden">
        <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-white/5 blur-2xl" />
        <div className="absolute -bottom-32 -left-20 w-96 h-96 rounded-full bg-[#f59e0b]/15 blur-3xl" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-white/15 backdrop-blur flex items-center justify-center border border-white/20">
            <IceCreamCone className="w-7 h-7 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight">
              Tabela Dindin
            </h1>
            <p className="text-xs text-rose-200 font-medium">
              Gestão Profissional para Doces & Geladinhos
            </p>
          </div>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-rose-100">
            <Sparkles className="w-3.5 h-3.5" />
            Sua planilha transformada em sistema moderno
          </div>
          <h2 className="text-4xl font-extrabold leading-tight">
            Descubra o lucro real de cada receita e lote produzido.
          </h2>
          <p className="text-rose-100/85 text-base leading-relaxed">
            Cadastre seus insumos uma única vez, monte fichas técnicas com
            precificação automática e acompanhe o faturamento do seu negócio em
            tempo real.
          </p>

          <div className="grid gap-3 pt-2">
            {[
              {
                icon: Package,
                title: 'Custo automático por grama ou unidade',
                desc: 'Atualizou o preço do leite condensado? Suas receitas recalculam sozinhas.',
              },
              {
                icon: Calculator,
                title: 'Preço sugerido com sua margem de lucro',
                desc: 'Saiba exatamente por quanto vender sem perder dinheiro.',
              },
              {
                icon: TrendingUp,
                title: 'Controle de lotes e fluxo de caixa',
                desc: 'Faturamento, despesas fixas e lucro líquido no mesmo painel.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-white/10 border border-white/10 backdrop-blur-xs"
                >
                  <div className="p-2 rounded-xl bg-white/15 shrink-0">
                    <Icon className="w-4 h-4 text-rose-100" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-white">{item.title}</p>
                    <p className="text-xs text-rose-100/75 mt-0.5">
                      {item.desc}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-2 text-xs text-rose-200/80">
          <CheckCircle2 className="w-4 h-4" />
          <span>Dados protegidos com autenticação e segurança no Supabase</span>
        </div>
      </div>

      {/* Formulário direito */}
      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md bg-white rounded-3xl border border-[#e8ddd1] shadow-xl shadow-[#2b1b17]/5 p-8">
          <div className="lg:hidden flex items-center gap-3 mb-6">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#c23b5a] to-[#e0657f] text-white flex items-center justify-center shadow-md">
              <IceCreamCone className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-[#2b1b17]">
                Tabela Dindin
              </h1>
              <p className="text-xs text-[#6e5a53]">
                Gestão Financeira e Produção
              </p>
            </div>
          </div>

          <div className="mb-6">
            <h2 className="text-2xl font-extrabold text-[#2b1b17]">
              {mode === 'login' ? 'Bem-vindo de volta!' : 'Crie sua conta'}
            </h2>
            <p className="text-sm text-[#6e5a53] mt-1">
              {mode === 'login'
                ? 'Entre para gerenciar seus insumos, receitas e vendas.'
                : 'Comece agora a organizar sua produção e lucratividade.'}
            </p>
          </div>

          {/* Abas Entrar / Criar conta */}
          <div className="grid grid-cols-2 p-1 rounded-2xl bg-[#f5efe8] mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`py-2.5 text-sm font-bold rounded-xl transition-all cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-[#c23b5a] shadow-xs'
                  : 'text-[#6e5a53] hover:text-[#2b1b17]'
              }`}
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`py-2.5 text-sm font-bold rounded-xl transition-all cursor-pointer ${
                mode === 'signup'
                  ? 'bg-white text-[#c23b5a] shadow-xs'
                  : 'text-[#6e5a53] hover:text-[#2b1b17]'
              }`}
            >
              Criar conta
            </button>
          </div>

          <div className="space-y-4">
            {error && (
              <FeedbackBanner
                type="error"
                message={error}
                onDismiss={() => setError(null)}
              />
            )}
            {success && (
              <FeedbackBanner
                type="success"
                message={success}
                onDismiss={() => setSuccess(null)}
              />
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="email"
                  className="block text-sm font-semibold text-[#2b1b17] mb-1.5"
                >
                  E-mail
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#9c867c] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="seuemail@exemplo.com"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm transition-all"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="password"
                  className="block text-sm font-semibold text-[#2b1b17] mb-1.5"
                >
                  Senha
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#9c867c] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo de 6 caracteres"
                    className="w-full pl-10 pr-11 py-3 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#8e786f] hover:text-[#2b1b17] cursor-pointer"
                    aria-label="Mostrar ou ocultar senha"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl bg-[#c23b5a] hover:bg-[#a52d49] text-white font-bold text-sm shadow-md shadow-[#c23b5a]/20 transition-all cursor-pointer disabled:opacity-60"
              >
                <span>
                  {loading
                    ? 'Aguarde...'
                    : mode === 'login'
                    ? 'Entrar no Sistema'
                    : 'Criar Minha Conta'}
                </span>
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
