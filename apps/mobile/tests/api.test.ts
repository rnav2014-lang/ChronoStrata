import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, createApi, paymentUrl } from "../src/api";

const origin = "https://shop.example.test";

test("a one-time link travels only in the resume body, then private requests use the new bearer", async () => {
  const sent: Request[] = [];
  async function transport(request: Request) {
    sent.push(request);
    return Response.json(
      sent.length === 1 ? { token: "new-session" } : { orders: ["mine"] },
    );
  }
  const session = await createApi(origin, undefined, transport).resume(
    "secret",
    "exchange",
  );
  const library = await createApi(origin, session.token, transport).orders();

  assert.equal(sent[0].url, origin + "/api/v1/guest/resume");
  assert.equal(sent[0].headers.get("Idempotency-Key"), "exchange");
  assert.equal(sent[0].headers.has("Authorization"), false);
  assert.deepEqual(await sent[0].json(), { token: "secret" });
  assert.equal(sent[1].url, origin + "/api/v1/orders");
  assert.equal(sent[1].headers.get("Authorization"), "Bearer new-session");
  assert.deepEqual(library.orders, ["mine"]);
});

test("STL and replacement 3MF uploads preserve raw bytes, UTF-8 names and operation keys", async () => {
  const sent: Request[] = [];
  const api = createApi(origin, "guest", async (request) => {
    sent.push(request);
    return Response.json({ id: "model", state: "uploaded" }, { status: 202 });
  });
  const bytes = Uint8Array.of(0, 128, 255, 13, 10);
  await api.upload(bytes.buffer, "корпус 1.STL", "first");
  await api.upload(bytes.buffer, "ок.3mf", "second", "model");
  assert.equal(sent[0].url, origin + "/api/v1/models");
  assert.equal(sent[1].url, origin + "/api/v1/models/model/versions");
  assert.equal(sent[0].headers.get("Idempotency-Key"), "first");
  assert.equal(sent[1].headers.get("Idempotency-Key"), "second");
  assert.equal(sent[1].headers.get("X-File-Name"), "%D0%BE%D0%BA.3mf");
  for (const request of sent) {
    assert.equal(
      request.headers.get("Content-Type"),
      "application/octet-stream",
    );
    assert.deepEqual(new Uint8Array(await request.arrayBuffer()), bytes);
  }
});

test("empty, unsupported or path-like uploads never leave the device", async () => {
  let calls = 0;
  const api = createApi(origin, "guest", async () => {
    calls++;
    return Response.json({});
  });
  for (const name of [
    "part.stl.exe",
    "../part.3mf",
    "path\\file.stl",
    "x\n.stl",
  ]) {
    await assert.rejects(api.upload(new ArrayBuffer(1), name, "k"), ApiError);
  }
  await assert.rejects(
    api.upload(new ArrayBuffer(0), "empty.stl", "k"),
    ApiError,
  );
  assert.equal(calls, 0);
});

test("acceptance reserves the exact quote version and always sends a JSON object", async () => {
  const sent: Request[] = [];
  const api = createApi(origin, "guest", async (request) => {
    sent.push(request);
    return Response.json({ state: "accepted" });
  });
  await api.accept("v1", "reserve");
  await api.accept("v2", "use-reservation", "slot");
  assert.equal(sent[0].url, origin + "/api/v1/quote-versions/v1/accept");
  assert.deepEqual(await sent[0].json(), {});
  assert.deepEqual(await sent[1].json(), { reservationId: "slot" });
});

test("a lost checkout response is never replayed automatically and retains the key on explicit retry", async () => {
  const sent: Request[] = [];
  const api = createApi(origin, "guest", async (request) => {
    sent.push(request);
    if (sent.length === 1) throw new TypeError("connection lost");
    return Response.json({ id: "same-order" }, { status: 201 });
  });
  const body = {
    quoteVersionId: "v2",
    recipient: "Тест Тестов",
    deliveryAddress: "Россия, Москва",
    confirmedTotal: {
      partyPrice: 12345,
      delivery: 35000,
      grandTotal: 47345,
      currency: "RUB",
    },
  };
  await assert.rejects(api.checkout(body, "one-order"), { status: 0 });
  assert.equal(sent.length, 1);
  assert.equal((await api.checkout(body, "one-order")).id, "same-order");
  for (const request of sent) {
    assert.equal(request.url, origin + "/api/v1/checkout");
    assert.equal(request.headers.get("Idempotency-Key"), "one-order");
    assert.deepEqual(await request.json(), body);
  }
});

test("errors preserve HTTP status without passing server details or invalid success data to the UI", async () => {
  for (const status of [401, 409, 413, 429, 503]) {
    const api = createApi(
      origin,
      "guest",
      async () => new Response("private debug data", { status }),
    );
    await assert.rejects(
      api.order("o"),
      (error) =>
        error instanceof ApiError &&
        error.status === status &&
        !error.message.includes("private"),
    );
  }
  for (const body of ["", "not JSON", "null"]) {
    const api = createApi(origin, "guest", async () => new Response(body));
    await assert.rejects(api.orders(), ApiError);
  }
});

test("only a pending payment on the configured sandbox origin can open the browser", () => {
  const path = "/api/v1/sandbox/pay#6479db86-5c2a-45fd-af2a-023352940a7c";
  const pending = {
    state: "awaiting_payment",
    paymentState: "pending",
    paymentUrl: path,
  } as const;
  assert.equal(paymentUrl(origin + "/", pending), origin + path);
  for (const url of [
    undefined,
    "https://other.test" + path,
    "//other.test" + path,
    path + "?x",
    "/api/v1/sandbox/pay",
  ]) {
    assert.throws(
      () => paymentUrl(origin, { ...pending, paymentUrl: url }),
      ApiError,
    );
  }
  assert.throws(
    () => paymentUrl(origin, { ...pending, state: "cancelled" }),
    ApiError,
  );
  assert.throws(
    () => paymentUrl(origin, { ...pending, paymentState: "succeeded" }),
    ApiError,
  );
});

test("registration retains the guest owner, verification and revocation accept empty responses", async () => {
  const sent: Request[] = [];
  const transport = async (request: Request) => {
    sent.push(request);
    if (request.url.endsWith("/register")) {
      return Response.json({ token: "customer" }, { status: 201 });
    }
    return new Response(null, {
      status: request.url.endsWith("/verification") ? 202 : 204,
    });
  };
  const guest = createApi(origin, "guest", transport);
  await guest.revokeLinks();
  const session = await guest.register(
    "buyer@example.test",
    "only-a-test",
    "registration",
  );
  const customer = createApi(origin, session.token, transport);
  await customer.sendCode("resend");
  await customer.verify("012345", "verify");
  await customer.logout();
  assert.deepEqual(
    sent.map((r) => [
      r.method,
      r.url.slice(origin.length),
      r.headers.get("Authorization"),
    ]),
    [
      ["DELETE", "/api/v1/guest/links", "Bearer guest"],
      ["POST", "/api/v1/customer/register", "Bearer guest"],
      ["POST", "/api/v1/customer/verification", "Bearer customer"],
      ["POST", "/api/v1/customer/verify", "Bearer customer"],
      ["DELETE", "/api/v1/guest/sessions", "Bearer customer"],
    ],
  );
  assert.deepEqual(await sent[3].json(), { code: "012345" });
});

test("server previews preserve AMS data without retaining large mesh buffers", async () => {
  const preview = {
    views: ["png"],
    faceColors: ["#3365ce"],
    faceSlots: "AAE=",
    parts: [],
  };
  const api = createApi(origin, "guest", async () =>
    Response.json({
      geometry: { ...preview, positions: [1, 2, 3], positionsF32: "XYZ" },
    }),
  );
  for (const item of [
    await api.model("m"),
    await api.quote("q"),
    await api.offer("v"),
  ]) {
    assert.deepEqual(item.geometry, preview);
  }
});
