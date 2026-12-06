import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

/**
 * Verifies a bearer token another Monash Automation app sends on behalf of a signed-in
 * person (docs: central-platform-argocd docs/standards/cross-app-api.md).
 *
 * Accepts Authentik access tokens (JWTs) from the issuers and audiences configured here,
 * e.g. the Automation Dashboard's provider. The token says who the person is (`sub`);
 * what they may see is decided by this app, exactly as for its own pages.
 *
 * Config (both comma-separated, both required, unset = feature off):
 *   PERSON_TOKEN_ISSUERS    e.g. https://auth.monashautomation.com/application/o/dash/
 *   PERSON_TOKEN_AUDIENCES  the client ids of those providers
 */

export interface PersonTokenConfig {
  issuers: string[];
  audiences: string[];
}

export function personTokenConfig(
  env: NodeJS.ProcessEnv = process.env,
): PersonTokenConfig | null {
  const list = (v: string | undefined) =>
    (v ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  const issuers = list(env.PERSON_TOKEN_ISSUERS);
  const audiences = list(env.PERSON_TOKEN_AUDIENCES);
  return issuers.length && audiences.length ? { issuers, audiences } : null;
}

const keySets = new Map<string, JWTVerifyGetKey>();

/** Authentik serves each provider's keys at <issuer>jwks/. Cached per issuer by jose. */
function remoteKeys(issuer: string): JWTVerifyGetKey {
  let keys = keySets.get(issuer);
  if (!keys) {
    keys = createRemoteJWKSet(
      new URL("jwks/", issuer.endsWith("/") ? issuer : `${issuer}/`),
      {
        timeoutDuration: 3000,
        cooldownDuration: 30_000,
      },
    );
    keySets.set(issuer, keys);
  }
  return keys;
}

export function bearerToken(header: string | null | undefined): string | null {
  if (!header) return null;
  const [scheme, token] = header.split(" ");
  return scheme?.toLowerCase() === "bearer" && token ? token : null;
}

/**
 * The person's Authentik `sub`, or null if the token isn't valid for this app.
 * Only asymmetric signatures: a token signed with a shared client secret can't be checked here.
 */
export async function verifyPersonToken(
  token: string,
  config: PersonTokenConfig,
  keysFor: (issuer: string) => JWTVerifyGetKey = remoteKeys,
): Promise<string | null> {
  for (const issuer of config.issuers) {
    try {
      const { payload } = await jwtVerify(token, keysFor(issuer), {
        issuer,
        audience: config.audiences,
        algorithms: ["RS256", "ES256", "ES384", "RS384", "RS512", "ES512"],
        clockTolerance: 30,
      });
      return typeof payload.sub === "string" && payload.sub
        ? payload.sub
        : null;
    } catch {
      // Wrong issuer for this token, or invalid: try the next issuer, else reject.
    }
  }
  return null;
}
