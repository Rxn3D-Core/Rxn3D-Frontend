import test from "node:test"
import assert from "node:assert/strict"

import { withCacheBuster } from "./image-url.ts"

const SIGNED =
  "https://bucket.s3.us-west-2.amazonaws.com/a/b.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=abc123"

test("plain http(s) URL gets the buster", () => {
  assert.equal(withCacheBuster("https://x.test/a.png", 5), "https://x.test/a.png?t=5")
  assert.equal(withCacheBuster("http://x.test/a.png", 5), "http://x.test/a.png?t=5")
})

test("URL with a query string is unchanged", () => {
  assert.equal(withCacheBuster("https://x.test/a.png?v=1", 5), "https://x.test/a.png?v=1")
})

test("presigned URL is unchanged", () => {
  assert.equal(withCacheBuster(SIGNED, 5), SIGNED)
  assert.equal(withCacheBuster("https://x.test/a.png#X-Amz-Signature", 5), "https://x.test/a.png#X-Amz-Signature")
})

test("data:, blob: and relative URLs are unchanged", () => {
  assert.equal(withCacheBuster("data:image/png;base64,AAAA", 5), "data:image/png;base64,AAAA")
  assert.equal(withCacheBuster("blob:http://localhost/abc", 5), "blob:http://localhost/abc")
  assert.equal(withCacheBuster("/images/a.png", 5), "/images/a.png")
})

test("empty, null and undefined return an empty string", () => {
  assert.equal(withCacheBuster("", 5), "")
  assert.equal(withCacheBuster(null, 5), "")
  assert.equal(withCacheBuster(undefined, 5), "")
})

test("default token is a timestamp", () => {
  assert.match(withCacheBuster("https://x.test/a.png"), /^https:\/\/x\.test\/a\.png\?t=\d+$/)
})
