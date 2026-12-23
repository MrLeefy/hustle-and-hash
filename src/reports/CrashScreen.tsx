import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportError } from './reports';

/** A fault while drawing a screen would leave it blank. This offers a way back instead. */
export class CrashScreen extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };

  static getDerivedStateFromError() { return { broken: true }; }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const parts = (info.componentStack ?? '').trim().split('\n').slice(0, 4).map(line => line.trim()).join(' < ');
    const told = new Error(error.message);
    told.name = error.name;
    told.stack = (error.stack ?? '') + '\n' + parts;
    reportError('screen', told);
  }

  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="crash-screen" role="alert" data-testid="crash-screen">
        <h1>Order dropped!</h1>
        <p>Something went wrong. Your career is safe on this device.</p>
        <button type="button" className="btn-enamel btn-green" onClick={() => window.location.reload()}>Back to the diner</button>
      </main>
    );
  }
}
