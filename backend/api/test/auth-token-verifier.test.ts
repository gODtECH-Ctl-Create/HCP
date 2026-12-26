import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import {
  AuthenticationProviderUnavailableError,
  createNeonTokenVerifier,
} from "../src/auth/neon-token-verifier.js";

const authBaseUrl = "https://auth.example.test/neondb/auth";
const issuer = "https://auth.example.test";
const jwksUrl = `${authBaseUrl}/.well-known/jwks.json`;
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const exportedKey = publicKey.export({ format: "jwk" });
const originalFetch = globalThis.fetch;

function makeToken(overrides: Record<string, unknown> = {}) {
  const header = Buffer.from(
    JSON.stringify({ alg: "EdDSA", typ: "JWT", kid: "hcp-test-key" }),
  ).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      sub: "auth-user-123",
      iss: issuer,
      aud: issuer,
      exp: Math.floor(Date.now() / 1000) + 60,
      email: "patient@example.test",
      emailVerified: true,
      name: "Test Patient",
      ...overrides,
    }),
  ).toString("base64url");
  const signingInput = `${header}.${payload}`;
  const signature = sign(null, Buffer.from(signingInput), privateKey).toString("base64url");
  return `${signingInput}.${signature}`;
}

function mockJwks() {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        keys: [
          {
            ...exportedKey,
            kid: "hcp-test-key",
            use: "sig",
            alg: "EdDSA",
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
}

test("verifies a valid Managed Better Auth EdDSA token", async () => {
  mockJwks();
  try {
    const verifier = createNeonTokenVerifier(authBaseUrl, jwksUrl);
    const principal = await verifier.verify(makeToken());
    assert.deepEqual(principal, {
      subject: "auth-user-123",
      email: "patient@example.test",
      name: "Test Patient",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects a token with an invalid signature", async () => {
  mockJwks();
  try {
    const verifier = createNeonTokenVerifier(authBaseUrl, jwksUrl);
    const token = makeToken();
    const [header, payload] = token.split(".");
    const invalid = `${header}.${payload}.${Buffer.alloc(64).toString("base64url")}`;
    assert.equal(await verifier.verify(invalid), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects expired tokens and tokens without verified email", async () => {
  mockJwks();
  try {
    const verifier = createNeonTokenVerifier(authBaseUrl, jwksUrl);
    assert.equal(
      await verifier.verify(makeToken({ exp: Math.floor(Date.now() / 1000) - 1 })),
      null,
    );
    assert.equal(
      await verifier.verify(makeToken({ emailVerified: false })),
      null,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("distinguishes a signing-key service outage from an invalid token", async () => {
  globalThis.fetch = async () => {
    throw new Error("network unavailable");
  };
  try {
    const verifier = createNeonTokenVerifier(authBaseUrl, jwksUrl);
    await assert.rejects(
      verifier.verify(makeToken()),
      AuthenticationProviderUnavailableError,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
