import { createPublicKey, verify as verifySignature } from "node:crypto";
import type { AuthPrincipal, TokenVerifier } from "./types.js";

interface JwtHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface JwtPayload {
  sub?: string;
  iss?: string;
  aud?: string | string[];
  exp?: number;
  nbf?: number;
  iat?: number;
  email?: string;
  emailVerified?: boolean;
  name?: string;
}

interface JsonWebKeySet {
  keys: Array<Record<string, unknown> & { kid?: string; kty?: string; crv?: string; use?: string }>;
}

export function createNeonTokenVerifier(
  authBaseUrl: string,
  jwksUrl: string,
): TokenVerifier {
  const issuer = new URL(authBaseUrl).origin;
  const keySetUrl = new URL(jwksUrl);
  let cachedKeys: JsonWebKeySet | null = null;
  let cacheExpiresAt = 0;

  async function loadKeys(forceRefresh = false): Promise<JsonWebKeySet> {
    if (!forceRefresh && cachedKeys && Date.now() < cacheExpiresAt) {
      return cachedKeys;
    }

    const response = await fetch(keySetUrl, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      throw new Error(`Unable to load authentication signing keys (HTTP ${response.status}).`);
    }

    const body: unknown = await response.json();
    if (
      !body ||
      typeof body !== "object" ||
      !("keys" in body) ||
      !Array.isArray(body.keys)
    ) {
      throw new Error("Authentication signing-key response is invalid.");
    }

    cachedKeys = body as JsonWebKeySet;
    cacheExpiresAt = Date.now() + 5 * 60_000;
    return cachedKeys;
  }

  return {
    async verify(token: string): Promise<AuthPrincipal | null> {
      try {
        const parts = token.split(".");
        if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
          return null;
        }

        const [encodedHeader, encodedPayload, encodedSignature] = parts;
        const header = JSON.parse(
          Buffer.from(encodedHeader!, "base64url").toString("utf8"),
        ) as JwtHeader;
        const payload = JSON.parse(
          Buffer.from(encodedPayload!, "base64url").toString("utf8"),
        ) as JwtPayload;

        if (header.alg !== "EdDSA" || !header.kid) return null;

        let keySet = await loadKeys();
        let jwk = keySet.keys.find(
          (key) =>
            key.kid === header.kid &&
            key.kty === "OKP" &&
            key.crv === "Ed25519" &&
            (!key.use || key.use === "sig"),
        );

        if (!jwk) {
          keySet = await loadKeys(true);
          jwk = keySet.keys.find(
            (key) =>
              key.kid === header.kid &&
              key.kty === "OKP" &&
              key.crv === "Ed25519" &&
              (!key.use || key.use === "sig"),
          );
        }
        if (!jwk) return null;

        const publicKey = createPublicKey({
          key: jwk as JsonWebKey,
          format: "jwk",
        });
        const signedContent = Buffer.from(
          `${encodedHeader}.${encodedPayload}`,
          "utf8",
        );
        const signature = Buffer.from(encodedSignature!, "base64url");
        if (!verifySignature(null, signedContent, publicKey, signature)) {
          return null;
        }

        const now = Math.floor(Date.now() / 1000);
        const audienceMatches = Array.isArray(payload.aud)
          ? payload.aud.includes(issuer)
          : payload.aud === issuer;

        if (
          payload.iss !== issuer ||
          !audienceMatches ||
          typeof payload.exp !== "number" ||
          payload.exp <= now ||
          (typeof payload.nbf === "number" && payload.nbf > now) ||
          (typeof payload.iat === "number" && payload.iat > now + 60) ||
          typeof payload.sub !== "string" ||
          payload.sub.length === 0 ||
          typeof payload.email !== "string" ||
          payload.email.length === 0 ||
          payload.emailVerified !== true
        ) {
          return null;
        }

        return {
          subject: payload.sub,
          email: payload.email.trim().toLowerCase(),
          name: typeof payload.name === "string" ? payload.name.trim() : null,
        };
      } catch {
        return null;
      }
    },
  };
}
