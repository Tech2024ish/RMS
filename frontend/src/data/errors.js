/**
 * A rejected action, with messages keyed by form field. `detail` holds a
 * message that belongs to no single field. Shared by the demo store and the
 * API client so screens handle both the same way (see `attempt` in store.jsx).
 */
export class ValidationError extends Error {
  constructor(fields) {
    super(Object.values(fields)[0])
    this.fields = fields
  }
}
