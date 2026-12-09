export type UistreamsServiceOptions = {
  /**
   * When true (default), outbound Decentro requires DECENTRO_LIVE_CALLS_ENABLED
   * in addition to DECENTRO_UISTREAMS_ENABLED.
   * Unit tests may set false while injecting a mock DecentroClient transport.
   */
  enforceLiveGate?: boolean;
  /**
   * When true (default), require DECENTRO_UISTREAMS_ENABLED.
   * Unit/route tests may set false only together with a mock transport when
   * specifically testing disabled-flag behavior via featureFlag overrides.
   */
  enforceUistreamsFlag?: boolean;
};

export function shouldEnforceLiveGate(
  options: UistreamsServiceOptions | undefined,
): boolean {
  return options?.enforceLiveGate !== false;
}

export function shouldEnforceUistreamsFlag(
  options: UistreamsServiceOptions | undefined,
): boolean {
  return options?.enforceUistreamsFlag !== false;
}
