import type { Metadata } from 'next';
import { DM_Sans, JetBrains_Mono, Outfit } from 'next/font/google';
import './globals.css';

const outfit = Outfit({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-outfit',
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-dm-sans',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains-mono',
});

export const metadata: Metadata = {
  title: 'Karo — Online 1v1 Carrom',
  description:
    'Desktop-first minimalistic real-time 1v1 online multiplayer Carrom board game with Nordic birch aesthetics and Classic Queen cover rules.',
  openGraph: {
    title: 'Karo — Online 1v1 Carrom',
    description:
      'Desktop-first minimalistic real-time 1v1 online multiplayer Carrom board game with Nordic birch aesthetics and Classic Queen cover rules.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Karo — Online 1v1 Carrom',
    description:
      'Desktop-first minimalistic real-time 1v1 online multiplayer Carrom board game with Nordic birch aesthetics and Classic Queen cover rules.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${outfit.variable} ${dmSans.variable} ${jetbrainsMono.variable}`}
    >
      <body
        className="font-sans antialiased selection:bg-[#C9923E]/30 selection:text-[#F4EFE6]"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
