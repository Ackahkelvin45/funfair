import './globals.css';

import type { Metadata, Viewport } from 'next';
import { Montserrat, Roboto } from 'next/font/google';

const body = Roboto({ subsets: ['latin'], weight: ['400', '500', '700'], variable: '--font-body' });
const heading = Montserrat({ subsets: ['latin'], variable: '--font-heading' });

export const metadata: Metadata = {
  title: 'FunFair Event Manager',
  appleWebApp: { capable: true, title: 'FunFair', statusBarStyle: 'black-translucent' },
  icons: { icon: '/pwa-icon/64', apple: '/pwa-icon/180' },
};
export const viewport: Viewport = { themeColor: '#13206b', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${heading.variable}`}>
      <body>
        {children}
      </body>
    </html>
  );
}
