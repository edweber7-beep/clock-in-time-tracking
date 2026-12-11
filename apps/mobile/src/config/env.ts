import Constants from "expo-constants";

/**
 * API base URL from Expo public env, with fallbacks for local/dev.
 * Set EXPO_PUBLIC_API_URL in `.env` (see `.env.example`).
 */
export function getApiBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (fromEnv) return stripTrailingSlash(fromEnv);

  const extra = Constants.expoConfig?.extra as { apiUrl?: string } | undefined;
  if (extra?.apiUrl) return stripTrailingSlash(extra.apiUrl);

  return "http://localhost:3000";
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}
