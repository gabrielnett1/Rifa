import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'Ocurrió un error inesperado.',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0f1424] text-slate-100 flex items-center justify-center p-6">
          <div className="pixel-panel max-w-lg w-full p-6 space-y-4">
            <h2 className="font-pixel text-xl text-amber-400">
              Error de conexión o permisos
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              No pudimos completar la operación con la base de datos. Si el problema persiste, recarga la página o verifica tu sesión.
            </p>
            <div className="bg-[#0b0f1c] border border-[#2a3658] p-3 text-xs font-data text-slate-400 break-words">
              {this.state.errorMessage}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="pixel-btn inline-flex items-center gap-2 bg-amber-500 text-[#0f1424] font-semibold px-4 py-2 text-sm cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Recargar página
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
