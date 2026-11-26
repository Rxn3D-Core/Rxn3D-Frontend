import test from "node:test";
import assert from "node:assert/strict";

import { cspRealtimeConnectExtra } from "./content-security-policy.mjs";

test("cspRealtimeConnectExtra allows only the configured Reverb origin", () => {
  const cases = [
    { name: "no host", env: {}, expected: "" },
    { name: "https", env: { NEXT_PUBLIC_REVERB_HOST: "ws.example.test", NEXT_PUBLIC_REVERB_PORT: "443", NEXT_PUBLIC_REVERB_SCHEME: "https" }, expected: " wss://ws.example.test:443" },
    { name: "http falls back to wss too", env: { NEXT_PUBLIC_REVERB_HOST: "localhost" }, expected: " ws://localhost:6001 wss://localhost:6001" },
    { name: "bad port uses default", env: { NEXT_PUBLIC_REVERB_HOST: "h.test", NEXT_PUBLIC_REVERB_PORT: "x", NEXT_PUBLIC_REVERB_SCHEME: "https" }, expected: " wss://h.test:6001" },
    { name: "host with CSP characters is ignored", env: { NEXT_PUBLIC_REVERB_HOST: "a.test; script-src *" }, expected: "" },
  ];
  for (const c of cases) {
    assert.equal(cspRealtimeConnectExtra(c.env), c.expected, c.name);
  }
});
