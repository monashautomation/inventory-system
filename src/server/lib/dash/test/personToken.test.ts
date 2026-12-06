// @vitest-environment node
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import {
  bearerToken,
  personTokenConfig,
  verifyPersonToken,
} from "../personToken";
import { printState } from "../summary";

const ISSUER = "https://auth.example.test/application/o/dash/";
const config = { issuers: [ISSUER], audiences: ["dash-client"] };

let sign: (
  claims: Record<string, unknown>,
  opts?: { iss?: string; aud?: string; exp?: string },
) => Promise<string>;
let keysFor: () => ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" };
  const set = createLocalJWKSet({ keys: [jwk] });
  keysFor = () => set;
  sign = (claims, opts = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(opts.iss ?? ISSUER)
      .setAudience(opts.aud ?? "dash-client")
      .setIssuedAt()
      .setExpirationTime(opts.exp ?? "5m")
      .sign(privateKey);
});

describe("person token", () => {
  it("accepts a token from a configured issuer and audience and returns the sub", async () => {
    expect(
      await verifyPersonToken(await sign({ sub: "abc" }), config, keysFor),
    ).toBe("abc");
  });

  it("rejects another audience, another issuer, an expired token and a missing sub", async () => {
    expect(
      await verifyPersonToken(
        await sign({ sub: "abc" }, { aud: "other" }),
        config,
        keysFor,
      ),
    ).toBeNull();
    expect(
      await verifyPersonToken(
        await sign({ sub: "abc" }, { iss: "https://evil.test/" }),
        config,
        keysFor,
      ),
    ).toBeNull();
    expect(
      await verifyPersonToken(
        await sign({ sub: "abc" }, { exp: "-5m" }),
        config,
        keysFor,
      ),
    ).toBeNull();
    expect(await verifyPersonToken(await sign({}), config, keysFor)).toBeNull();
  });

  it("rejects a token signed with a shared secret (HS256)", async () => {
    const hs = await new SignJWT({ sub: "abc" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer(ISSUER)
      .setAudience("dash-client")
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode("x".repeat(32)));
    expect(await verifyPersonToken(hs, config, keysFor)).toBeNull();
  });

  it("is off unless both issuers and audiences are set", () => {
    expect(personTokenConfig({})).toBeNull();
    expect(personTokenConfig({ PERSON_TOKEN_ISSUERS: ISSUER })).toBeNull();
    expect(
      personTokenConfig({
        PERSON_TOKEN_ISSUERS: `${ISSUER}, `,
        PERSON_TOKEN_AUDIENCES: "a,b",
      }),
    ).toEqual({
      issuers: [ISSUER],
      audiences: ["a", "b"],
    });
  });

  it("reads only Bearer tokens", () => {
    expect(bearerToken("Bearer t")).toBe("t");
    expect(bearerToken("Basic t")).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});

describe("printState", () => {
  it("folds Bambuddy statuses into what a person cares about", () => {
    expect(printState(null)).toBe("waiting");
    expect(printState("completed")).toBe("finished");
    expect(printState("cancelled")).toBe("cancelled");
    expect(printState("skipped")).toBe("cancelled");
    expect(printState("failed")).toBe("failed");
    expect(printState("missed")).toBe("failed");
  });
});
