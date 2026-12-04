import type { Metadata } from 'next';
import './globals.css';
import { BrandingProvider } from '@/components/BrandingProvider';

export const metadata: Metadata = {
  title: 'Tabela Dindin | Gestão Financeira e Produção',
  description:
    'Sistema moderno de precificação, ficha técnica, controle de produção e gestão financeira para negócios de doces.',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="pt-BR" className="h-full antialiased">
      <body className="min-h-full bg-[#faf6f1] text-[#2b1b17] flex flex-col">
        <BrandingProvider>{children}</BrandingProvider>
      </body>
    </html>
  );
}
