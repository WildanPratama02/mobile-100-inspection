import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button, Notice } from '../ui';
import '../screens/screens.css';

interface State {
  error: Error | null;
}

/**
 * Last resort: an error while drawing a screen would leave React with an empty page. This shows what failed and
 * the app version, so the PSI can photograph it for QIP Digital. It reads and deletes nothing: sessions and the
 * outbox stay in IndexedDB. MUAT ULANG reloads the app.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const stack = (error.stack ?? '').split('\n').slice(0, 8).join('\n');
    return (
      <main className="app-screen start">
        <div className="start__box">
          <Notice tone="danger" title="Aplikasi mengalami kesalahan.">
            Data inspeksi di tablet tidak dihapus. Foto layar ini dan kirim ke admin, lalu tekan
            MUAT ULANG.
          </Notice>
          <pre aria-label="Detail kesalahan" className="start__error">
            {`Versi ${__APP_VERSION__}\n${error.name}: ${error.message}\n${stack}`}
          </pre>
          <Button variant="primary" size="lg" block onClick={() => window.location.reload()}>
            MUAT ULANG
          </Button>
        </div>
      </main>
    );
  }
}
