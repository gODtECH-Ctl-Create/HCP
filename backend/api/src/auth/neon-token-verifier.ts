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

export class AuthenticationProviderUnavailableError extends Error {
  constructor(message = "Authentication signing keys are temporarily unavailable.") {
    super(message);
    this.name = "AuthenticationProviderUnavailableError";
  }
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

    let response: Response;
    try {
      response = await fetch(keySetUrl, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(5_000),
      });
    } catch {
      throw new AuthenticationProviderUnavailableError();
    }

    if (!response.ok) {
      throw new AuthenticationProviderUnavailableError(
        `Authentication signing-key service returned HTTP ${response.status}.`,
      );
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new AuthenticationProviderUnavailableError(
        "Authentication signing-key service returned an unreadable response.",
      );
    }

    if (
      !body ||
      typeof body !== "object" ||
      !("keys" in body) ||
      !Array.isArray(body.keys)
    ) {
      throw new AuthenticationProviderUnavailableError(
        "Authentication signing-key service returned an invalid key set.",
      );
    }

    cachedKeys = body as JsonWebKeySet;
    cacheExpiresAt = Date.now() + 5 * 60_000;
    return cachedKeys;
  }

  return {
    async verify(token: string): Promise<AuthPrincipal | null> {
      const parts = token.split(".");
      if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
        return null;
      }

      let header: JwtHeader;
      let payload: JwtPayload;
      try {
        header = JSON.parse(
          Buffer.from(parts[0]!, "base64url").toString("utf8"),
        ) as JwtHeader;
        payload = JSON.parse(
          Buffer.from(parts[1]!, "base64url").toString("utf8"),
        ) as JwtPayload;
      } catch {
        return null;
      }

      if (header.alg !== "EdDSA" || !header.kid) return null;

      let keySet = await loadKeys();
      let jwk = keySet.keys.find(
        (key) =>
          key.kid === header.kid &&
          key.kty === "OKP" &&
          key.crv === "Ed25519" &&
          (!key.use || key.use === "sig") &&
          (!("alg" in key) || key.alg === "EdDSA"),
      );

      if (!jwk) {
        keySet = await loadKeys(true);
        jwk = keySet.keys.find(
          (key) =>
            key.kid === header.kid &&
            key.kty === "OKP" &&
            key.crv === "Ed25519" &&
            (!key.use || key.use === "sig") &&
            (!("alg" in key) || key.alg === "EdDSA"),
        );
      }
      if (!jwk) return null;

      let signatureValid = false;
      try {
        const publicKey = createPublicKey({ key: jwk as never, format: "jwk" });
        const signedContent = Buffer.from(`${parts[0]}.${parts[1]}`, "utf8");
        const signature = Buffer.from(parts[2]!, "base64url");
        signatureValid = verifySignature(null, signedContent, publicKey, signature);
      } catch {
        return null;
      }
      if (!signatureValid) return null;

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
        payload.email.trim().length === 0 ||
        payload.emailVerified !== true
      ) {
        return null;
      }

      return {
        subject: payload.sub,
        email: payload.email.trim().toLowerCase(),
        name: typeof payload.name === "string" ? payload.name.trim() : null,
      };
    },
  };
}
