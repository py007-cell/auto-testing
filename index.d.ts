export const name: 'auto-testing'
export const inject: readonly string[]

export interface AutoTestingConfig {
  /** Absolute state directory. Defaults to $DSH_HOME/state/auto-testing/<profile>. */
  stateDir?: string
  /** Optional path to a real GitHub CLI executable. */
  ghPath?: string
  /** Maximum minutes a generated unit-test conversation may run. */
  generateTimeoutMinutes?: number
  /** Maximum minutes a direct unit-test command may run. */
  verifyTimeoutMinutes?: number
}

export function apply(ctx: unknown, config?: AutoTestingConfig): Promise<void>
