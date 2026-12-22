import React from 'react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let msg = error.message;
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && parsed.error) {
        msg = `${parsed.error} (${parsed.operationType} on ${parsed.path})`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, errorMessage: msg };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-[#050505] p-6">
          <div className="max-w-lg w-full border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-8 space-y-4 text-center">
            <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
              حدث خطأ غير متوقع / Unexpected Error
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 break-words">
              {this.state.errorMessage}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-semibold hover:opacity-90 transition-opacity"
            >
              إعادة تحميل الصفحة / Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
