import { consumeStaffHandoff } from './staffHandoff';

// A module of its own so main.tsx can import it BEFORE './router': React Router copies the
// location (hash included) when the router is created, and the compact-token redirect in HubShell
// would write the fragment back into the address bar and history.
consumeStaffHandoff();
