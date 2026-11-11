import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { ErrorState } from './ErrorState';
import { isChunkLoadError, reloadOnceForNewDeploy } from './chunkReload';

interface State {
  error: unknown;
}

/**
 * Without a boundary, any render error - including a lazy page whose bundle is gone after a deploy -
 * unmounts the whole tree and leaves a blank page. A missing bundle reloads the page once (picking
 * up the new deploy); anything else shows an error with a "Reintentar" (reload) button.
 */
export class AppErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('[AppErrorBoundary]', error, info.componentStack);
    if (isChunkLoadError(error)) reloadOnceForNewDeploy();
  }

  render(): ReactNode {
    if (this.state.error === null) return this.props.children;
    const message = isChunkLoadError(this.state.error)
      ? 'Hay una versión nueva del sistema. Recarga la página para continuar.'
      : 'Ocurrió un error al mostrar esta página.';
    return <ErrorState message={message} onRetry={() => window.location.reload()} />;
  }
}
