/**
 * Paths a single window may act on, kept per window so one window can never
 * read another window's documents. Kept free of Electron imports so the
 * isolation rules can be unit-tested without starting the app.
 */
export class PathAllowlist {
  private readonly paths = new Map<number, Set<string>>();

  /** Grants one window access to a path the user handed to that window. */
  allow(windowId: number, filePath: string): void {
    const set = this.paths.get(windowId) ?? new Set<string>();
    set.add(filePath);
    this.paths.set(windowId, set);
  }

  /** True only when this exact window was granted this exact path. */
  allows(windowId: number, filePath: unknown): filePath is string {
    return (
      typeof filePath === 'string' &&
      (this.paths.get(windowId)?.has(filePath) ?? false)
    );
  }

  /** Drops everything granted to a window; called when the window closes. */
  forget(windowId: number): void {
    this.paths.delete(windowId);
  }
}
