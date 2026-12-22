import { Component } from 'react'

/** Default error report: the console, with the component stack for debugging. */
export function logRenderError(error, info) {
  console.error('[RMS] A screen failed to render:', error, info?.componentStack ?? '')
}

/**
 * Catches errors thrown while rendering the screens below it, so one broken page
 * shows `fallback({ error, reset })` instead of unmounting the whole app. Errors
 * are reported through `onError` (the console by default), never swallowed.
 * A new `resetKey` (the route, in App) clears the error, so navigating away recovers.
 * Plain JS without JSX so the unit tests can import it.
 */
export class ErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    const report = this.props.onError ?? logRenderError
    report(error, info)
  }

  componentDidUpdate(previous) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.reset()
  }

  reset = () => this.setState({ error: null })

  render() {
    return this.state.error ? this.props.fallback({ error: this.state.error, reset: this.reset }) : this.props.children
  }
}
