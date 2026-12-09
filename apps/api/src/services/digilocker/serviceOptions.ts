export type DigilockerServiceOptions = {
  /**
   * When true (default), Decentro HTTP requires DECENTRO_LIVE_CALLS_ENABLED.
   * Unit tests may set false while injecting a mock DecentroClient transport.
   */
  enforceLiveGate?: boolean;
};

export function shouldEnforceLiveGate(
  options: DigilockerServiceOptions | undefined,
): boolean {
  return options?.enforceLiveGate !== false;
}
