import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { cookies, headers } from 'next/headers';
import { LanguageProvider } from '@/lib/i18n/LanguageContext';
import type { Language } from '@/lib/i18n/types';
import SessionChrome from '@/components/session/SessionChrome';
import { AiPromptDebugProvider } from '@/components/ai/AiPromptDebugContext';
import { isAiPromptsDebugEnabled } from '@/lib/ai-prompts-debug';
import './globals.css';

const inter = localFont({
  src: '../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  weight: '100 900',
  variable: '--font-sans',
});

const outfit = localFont({
  src: '../../node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2',
  weight: '100 900',
  variable: '--font-display',
});

const instrumentSerif = localFont({
  src: [
    { path: '../../node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2', style: 'normal', weight: '400' },
    { path: '../../node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-italic.woff2', style: 'italic', weight: '400' },
  ],
  variable: '--font-serif-accent',
});

const jetbrainsMono = localFont({
  src: '../../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
  weight: '400 700',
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
