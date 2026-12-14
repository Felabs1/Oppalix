// Settings Vite builds into the public site from web/.env.production (Vite docs: "Env Variables and Modes").
// `npm run dev` and Node's tests have none, so callers fall back to the Mac's development values.
const env = (import.meta as { env?: Record<string, unknown> }).env ?? {};

/** A VITE_ setting from this build, or undefined when the build has none. */
export function buildSetting(name: `VITE_${string}`): string | undefined {
  const value = env[name];
  return typeof value === "string" && value !== "" ? value : undefined;
}
