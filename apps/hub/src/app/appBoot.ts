import { enterAppModeFromPath } from './mode';

// A module of its own so main.tsx can import it right after staffHandoffBoot: imports hoist, so
// the flag must be set by a side effect before anything that reads app mode at boot.
enterAppModeFromPath(window.location.pathname);
