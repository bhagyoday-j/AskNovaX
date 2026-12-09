import './globals.css';
import { ToastProvider } from '@/components/ToastProvider';

export const metadata = {
  title: { default: 'AskNovaX', template: '%s · AskNovaX' },
  description: 'AI customer support dashboard with knowledge base, RAG answers and human handover.',
  robots: { index: false, follow: false },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
