import { Component } from 'react';
import { Link } from 'react-router-dom';
import Button from '../ui/Button';
import { logClientError } from '../../utils/clientLogger';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    logClientError('Unhandled render error', {
      error,
      componentStack: info?.componentStack,
    });
  }

  handleRetry = () => {
    this.setState({ hasError: false });
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <main className="min-h-screen bg-base-200 px-4 py-10 text-base-content sm:px-6 lg:px-8">
        <section
          role="alert"
          aria-live="assertive"
          className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-3xl items-center justify-center"
        >
          <div className="w-full rounded-[2rem] border border-base-300 bg-base-100 p-6 text-center shadow-sm sm:p-10">
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-error/10 text-2xl text-error">
              !
            </div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-error">Application error</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight">Something went wrong.</h1>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-base-content/70">
              The app hit an unexpected problem. Your data was not exposed in this message. Try again, or return to the dashboard.
            </p>
            <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
              <Button onClick={this.handleRetry}>Try Again</Button>
              <Button as={Link} to="/dashboard" variant="outline">
                Go to Dashboard
              </Button>
            </div>
          </div>
        </section>
      </main>
    );
  }
}
