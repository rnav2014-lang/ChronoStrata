import assert from "node:assert/strict";
import test from "node:test";
import config from "../app.config";

const preview = {
  MOBILE_TARGET: "preview",
  EAS_PROJECT_ID: "00000000-0000-4000-8000-000000000000",
  IOS_BUNDLE_IDENTIFIER: "test.example.ios",
  ANDROID_PACKAGE: "test.example.android",
  EXPO_PUBLIC_API_ORIGIN: "https://api.example.test",
  EXPO_PUBLIC_WEB_ORIGIN: "https://shop.example.test",
};

function build(env: Record<string, string | undefined>) {
  const previous = process.env;
  try {
    process.env = env as NodeJS.ProcessEnv;
    return config();
  } finally {
    process.env = previous;
  }
}

test("local builds do not claim web links, preview claims only the configured site", () => {
  const local = build({});
  assert.equal(local.scheme, "chronostrata");
  assert.deepEqual(local.ios?.associatedDomains, []);
  assert.deepEqual(local.android?.intentFilters, []);

  const app = build(preview);
  assert.equal(app.ios?.bundleIdentifier, preview.IOS_BUNDLE_IDENTIFIER);
  assert.equal(app.android?.package, preview.ANDROID_PACKAGE);
  assert.deepEqual(app.ios?.associatedDomains, ["applinks:shop.example.test"]);
  assert.deepEqual(app.android?.intentFilters, [
    {
      action: "VIEW",
      autoVerify: true,
      category: ["BROWSABLE", "DEFAULT"],
      data: [
        { scheme: "https", host: "shop.example.test", path: "/resume" },
        { scheme: "https", host: "shop.example.test", pathPrefix: "/orders/" },
        { scheme: "https", host: "shop.example.test", pathPrefix: "/quotes/" },
      ],
    },
  ]);
});

test("preview needs signed app identifiers and HTTPS origins, store builds cannot ship the simulator", () => {
  for (const name of Object.keys(preview).filter(
    (key) => key !== "MOBILE_TARGET",
  )) {
    assert.throws(() => build({ ...preview, [name]: "" }));
  }
  for (const url of [
    "http://127.0.0.1:3011",
    "https://*.example.test",
    "https://user@shop.example.test",
    "https://shop.example.test/other",
    "https://shop.example.test?q=x",
    "https://shop.example.test#token",
    "https://shop.example.test:444",
  ]) {
    assert.throws(() => build({ ...preview, EXPO_PUBLIC_WEB_ORIGIN: url }));
  }
  assert.throws(() => build({ ...preview, MOBILE_TARGET: "production" }), /13/);
});
