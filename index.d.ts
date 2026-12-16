export const name: 'auto-testing'
export const inject: readonly string[]

export interface AutoTestingConfig {
  /** Absolute state directory. Defaults to $DSH_HOME/state/auto-testing/<profile>. */
  stateDir?: string
  /** Optional path to a real GitHub CLI executable. */
  ghPath?: string
  /** Maximum minutes a generated test conversation may run (unit, integration, API/browser e2e or benchmark). */
  generateTimeoutMinutes?: number
  /** Maximum minutes a direct test or Host integration/e2e/benchmark rerun command may run. */
  verifyTimeoutMinutes?: number
}

export function apply(ctx: unknown, config?: AutoTestingConfig): Promise<void>
