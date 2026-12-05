import React from "react";

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : "Unexpected UI error",
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <main>
          <article className="empty-state">
            <h1>Something went wrong</h1>
            <p>{this.state.message}</p>
            <button type="button" onClick={() => window.location.reload()}>
              Reload AgentFlow
            </button>
          </article>
        </main>
      );
    }
    return this.props.children;
  }
}
