import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import '../styles/globals.css';
import { AppLayoutShell } from '@/components/layout';

const inter = Inter({ subsets: ['latin'], display: 'swap', variable: '--font-inter' });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://humanizero.vercel.app'),
  title: 'Humanizero — Make AI-generated text read naturally',
  description:
    'Rewrite AI-generated text so it reads like a person wrote it, while keeping its meaning, facts, numbers, quotes and citations. Works with articles, essays, emails, stories, posts, research and technical writing.',
  icons: {
    icon: [
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  openGraph: {
    title: 'Humanizero — Make AI-generated text read naturally',
    description: 'Natural rewriting that keeps your meaning, facts and voice.',
    siteName: 'Humanizero',
    images: [{ url: '/humanizero-banner.jpg', width: 1200, height: 630, alt: 'Humanizero' }],
    locale: 'en_US',
    type: 'website',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen bg-white text-slate-900 font-sans antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 z-50 px-4 py-2 bg-teal-accent text-white font-semibold rounded-lg shadow-lg"
        >
          Skip to main content
        </a>
        <AppLayoutShell>{children}</AppLayoutShell>
      </body>
    </html>
  );
}
