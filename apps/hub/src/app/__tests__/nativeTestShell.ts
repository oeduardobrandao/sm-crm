/** Puts a fake Mesaas Hub shell on `window.Capacitor` for the native-branch tests. */
type CapWindow = { Capacitor?: unknown };

export function installHubShell(plugin: Record<string, unknown>): void {
  (window as unknown as CapWindow).Capacitor = {
    isNativePlatform: () => true,
    Plugins: { MesaasHubNative: plugin },
    PluginHeaders: [
      { name: 'MesaasHubNative', methods: Object.keys(plugin).map((name) => ({ name })) },
    ],
  };
}

export function removeHubShell(): void {
  delete (window as unknown as CapWindow).Capacitor;
}
