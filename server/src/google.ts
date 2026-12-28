// "Continue with Google" (OAuth 2.0 authorization-code flow).
//   1. We send the browser to Google with our client id and a random `state`.
//   2. The person picks an account; Google sends the browser back to our callback with a one-time `code`.
//   3. Our server swaps the code for an access token (server-to-Google, using the client secret),
//      then asks Google who the person is (id, email, name).
// The `state` value (also kept in a short-lived cookie) proves the callback started on our site.
export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;   // must match the one registered in Google Cloud Console exactly
}

export interface GoogleProfile {
  sub: string;           // Google's permanent id for the person
  email: string;
  emailVerified: boolean;
  name: string;
}

const CALLBACK = "/api/auth/google/callback";

// The address Google sends people back to. Google only accepts https:// (except localhost), and it must
// match a redirect URI in Google Cloud exactly. In order:
//   1. GOOGLE_REDIRECT_URI, cleaned up (spaces / trailing slash removed, http:// -> https:// unless localhost)
//   2. the app's public address: PUBLIC_URL, or RENDER_EXTERNAL_URL (Render sets it automatically)
//   3. the local app: http://localhost:5173
export function redirectUriFrom(env: NodeJS.ProcessEnv): string {
  const explicit = env.GOOGLE_REDIRECT_URI?.trim().replace(/\/+$/, "");
  if (explicit) {
    const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(explicit);
    return local ? explicit : explicit.replace(/^http:\/\//, "https://");
  }
  const base = (env.PUBLIC_URL ?? env.RENDER_EXTERNAL_URL)?.trim().replace(/\/+$/, "");
  return base ? `${base}${CALLBACK}` : `http://localhost:5173${CALLBACK}`;
}

export function googleConfig(env = process.env): GoogleConfig | null {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return null;
  return {
    clientId: env.GOOGLE_CLIENT_ID.trim(),
    clientSecret: env.GOOGLE_CLIENT_SECRET.trim(),
    redirectUri: redirectUriFrom(env),
  };
}

export function googleAuthUrl(config: GoogleConfig, state: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export async function googleProfileFromCode(config: GoogleConfig, code: string, fetchFn: typeof fetch = fetch): Promise<GoogleProfile> {
  const tokenRes = await fetchFn("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!tokenRes.ok) throw new Error(`Google sign-in failed (token ${tokenRes.status})`);
  const { access_token } = (await tokenRes.json()) as { access_token?: string };
  if (!access_token) throw new Error("Google sign-in failed (no access token)");

  const infoRes = await fetchFn("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${access_token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!infoRes.ok) throw new Error(`Google sign-in failed (userinfo ${infoRes.status})`);
  const info = (await infoRes.json()) as { sub?: string; email?: string; email_verified?: boolean; name?: string };
  if (!info.sub || !info.email) throw new Error("Google didn't share an email address");
  return { sub: info.sub, email: info.email.toLowerCase(), emailVerified: info.email_verified === true, name: info.name ?? "" };
}
