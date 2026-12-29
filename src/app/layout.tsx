import type { Metadata } from 'next';
import { Instrument_Serif, Inter, JetBrains_Mono, Outfit } from 'next/font/google';
import { cookies, headers } from 'next/headers';
import { LanguageProvider } from '@/lib/i18n/LanguageContext';
import type { Language } from '@/lib/i18n/types';
import SessionChrome from '@/components/session/SessionChrome';
import { AiPromptDebugProvider } from '@/components/ai/AiPromptDebugContext';
import { isAiPromptsDebugEnabled } from '@/lib/ai-prompts-debug';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-sans',
});

const outfit = Outfit({
  subsets: ['latin'],
  variable: '--font-display',
});

const instrumentSerif = Instrument_Serif({
  subsets: ['latin'],
  weight: '400',
  style: ['normal', 'italic'],
  variable: '--font-serif-accent',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mono',
});

export const metadata: Metadata = {
  title: 'Matchply | Generador e Inteligencia de Currículums Híbrido',
  description: 'Adapta tu CV al lenguaje de cada oferta en 60 segundos, sin inventar experiencia. Prueba gratis con tu última vacante.',
  keywords: ['cv', 'curriculum', 'ia', 'deepseek', 'gemini', 'openrouter', 'pdfkit', 'stripe', 'trabajos'],
  authors: [{ name: 'Matchply Team' }],
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const cookieLang = (await headers()).get('x-matchply-blog-language') || cookieStore.get('lang')?.value;
  const initialLanguage: Language = (cookieLang === 'es' || cookieLang === 'en') ? cookieLang : 'es';

  const isDebugEnabled = isAiPromptsDebugEnabled();

  return (
    <html
      lang={initialLanguage}
      className={`${inter.variable} ${outfit.variable} ${instrumentSerif.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var savedTheme = localStorage.getItem('theme');
                if (savedTheme === 'dark') {
                  document.documentElement.classList.add('dark');
                } else {
                  document.documentElement.classList.remove('dark');
                }
              } catch (e) {}
            `,
          }}
        />
      </head>
      <body className="bg-canvas text-text min-h-screen">
        <LanguageProvider initialLanguage={initialLanguage}>
          <AiPromptDebugProvider initialDebugEnabled={isDebugEnabled}>
            <SessionChrome>
              {children}
            </SessionChrome>
          </AiPromptDebugProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
export const dynamic = 'force-dynamic';
