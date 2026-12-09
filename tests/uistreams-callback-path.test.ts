import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { env } from "../apps/api/src/config/env.js";
import {
  alignUistreamsCallbackUrl,
  getUistreamsVendorCallbackPath,
} from "../apps/api/src/services/uistreams/callbackPath.js";

describe("alignUistreamsCallbackUrl", () => {
  it("preserves a Webhook.site URL with a unique inbox path", () => {
    const inbox =
      "https://webhook.site/01234567-89ab-cdef-0123-456789abcdef";
    assert.equal(alignUistreamsCallbackUrl(inbox), inbox);
  });

  it("preserves a Webhook.site URL with query parameters", () => {
    const withQuery =
      "https://webhook.site/01234567-89ab-cdef-0123-456789abcdef?source=poc&trace=1";
    assert.equal(alignUistreamsCallbackUrl(withQuery), withQuery);
  });

  it("aligns an ngrok base URL with the ingress-protected callback path", () => {
    assert.ok(
      env.DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN,
      "ingress token must be configured for this POC alignment assertion",
    );
    const aligned = alignUistreamsCallbackUrl(
      "https://produce-tannery-legume.ngrok-free.dev",
    );
    const url = new URL(aligned);
    assert.equal(url.protocol, "https:");
    assert.equal(url.host, "produce-tannery-legume.ngrok-free.dev");
    assert.equal(url.pathname, getUistreamsVendorCallbackPath());
    assert.equal(url.search, "");
    assert.equal(url.hash, "");
    assert.match(
      url.pathname,
      /^\/api\/digilocker\/uistreams\/callback\/.+/,
    );
  });

  it("aligns a normal application callback URL with the ingress token path", () => {
    assert.ok(
      env.DIGILOCKER_UISTREAMS_CALLBACK_INGRESS_TOKEN,
      "ingress token must be configured for this POC alignment assertion",
    );
    const aligned = alignUistreamsCallbackUrl(
      "https://app.example.invalid/api/digilocker/uistreams/callback",
    );
    const url = new URL(aligned);
    assert.equal(url.host, "app.example.invalid");
    assert.equal(url.pathname, getUistreamsVendorCallbackPath());
    assert.equal(url.search, "");
    assert.equal(url.hash, "");
  });
});
