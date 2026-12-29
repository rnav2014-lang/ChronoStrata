// Opt-in only. This creates synthetic equipment, changes the active tariff and leaves test orders.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { createApiClient } from "../../../packages/api-client";
import {
  createApi,
  paymentUrl,
  type Api,
  type Catalog,
  type Offer,
} from "../src/api";
import {
  canCheckout,
  intentKey,
  makeRequest,
  orderForm,
  prepareParts,
  routeLink,
  submitOrder,
  validateFile,
  validateForm,
  validateParts,
} from "../src/flow";

const stl = new TextEncoder().encode(
  "solid fixture\nfacet normal 0 0 1\nouter loop\n" +
    "vertex 0 0 0\nvertex 45 0 0\nvertex 0 45 10\nendloop\nendfacet\nendsolid fixture",
);

const write = () => ({ header: { "Idempotency-Key": randomUUID() } });
const params = (id: string) => ({ ...write(), path: { id } });

async function result<T>(
  operation: Promise<{ data?: T; response: Response }>,
): Promise<T> {
  const { data, response } = await operation;
  if (!response.ok || data == null) {
    throw Error(
      new URL(response.url).pathname + " returned HTTP " + response.status,
    );
  }
  return data;
}

type Client = ReturnType<typeof createApiClient>;

async function seed(admin: Client) {
  const printer = await result(
    admin.POST("/operator/printers", {
      params: write(),
      body: {
        name: "Mobile-" + randomUUID().slice(0, 8),
        x: 100,
        y: 100,
        z: 100,
        nozzle: 0.4,
      },
    }),
  );
  await result(
    admin.POST("/operator/profiles", {
      params: write(),
      body: {
        printerId: printer.id,
        name: "Mobile",
        material: "PLA",
        nozzle: 0.4,
      },
    }),
  );
  const ids = new Set<string>();
  for (const color of ["#ff621e", "#3365ce"]) {
    const spool = await result(
      admin.POST("/operator/spools", {
        params: write(),
        body: { color, material: "PLA", milligrams: 1_000_000 },
      }),
    );
    ids.add(spool.id);
  }
  await result(
    admin.POST("/operator/tariffs", {
      params: write(),
      body: {
        currency: "RUB",
        pricePerKilogram: 100000,
        machineHourlyRate: 10000,
        laborHourlyRate: 12000,
        packaging: 500,
        minimumPartyPrice: 1000,
        fixedPaymentFee: 0,
        defectBasisPoints: 100,
        marginBasisPoints: 1000,
        paymentBasisPoints: 0,
        taxBasisPoints: 0,
      },
    }),
  );
  return ids;
}

async function submitModel(
  api: Api,
  catalog: Catalog,
  name: string,
  bytes: Uint8Array,
) {
  validateFile(name, bytes.byteLength, 32 * 1024 * 1024);
  let model = await api.upload(
    new Uint8Array(bytes).buffer,
    name,
    randomUUID(),
  );
  for (
    let i = 0;
    i < 30 && ["uploaded", "processing"].includes(model.state);
    i++
  ) {
    await wait(1000);
    model = await api.model(model.id);
  }
  assert.equal(model.state, "awaiting_confirmation");
  assert.equal(model.geometry?.views?.length, 3);
  const parts = prepareParts(model, catalog);
  assert.equal(validateParts(parts, model, catalog), "");
  assert.equal(
    (await api.confirm(model.versionId, randomUUID())).state,
    "ready",
  );
  const form = {
    ...orderForm(),
    email: "mobile@example.test",
    fullName: "Тестов Тест",
    phone: "+7 999 000 00 00",
    postalCode: "101000",
    city: "Москва",
    street: "Тестовая",
    house: "1",
    consent: true,
  };
  assert.deepEqual(validateForm(form), {});
  const quote = await api.requestQuote(
    makeRequest(model.versionId, parts, form),
    randomUUID(),
  );
  assert.equal(quote.state, "pending_operator");
  assert.equal(canCheckout(quote), false);
  return quote;
}

async function review(admin: Client, quote: Offer, duration = 3600000) {
  const approved = await result(
    admin.POST("/operator/quotes/{id}/review", {
      params: params(quote.id),
      body: {
        tariffProfileId: quote.tariffProfileId,
        total: quote.total,
        expiresAt: new Date(Date.now() + duration).toISOString(),
        reason: "Mobile test",
      },
    }),
  );
  assert.equal(approved.state, "offered");
}

async function manufacture(admin: Client, orderId: string) {
  const order = await result(
    admin.GET("/operator/orders/{id}", { params: { path: { id: orderId } } }),
  );
  assert.equal(order.jobs?.length, 1);
  const job = order.jobs[0];
  assert.equal(job.parts?.length, 1);
  const part = job.parts[0];
  assert.equal(part.quantity, 1);
  await result(
    admin.POST("/operator/jobs/{id}/attempts", {
      params: params(job.id),
      body: { state: "running", parts: [] },
    }),
  );
  await result(
    admin.POST("/operator/jobs/{id}/attempts", {
      params: params(job.id),
      body: {
        state: "succeeded",
        parts: [{ partId: part.partId, good: 1, defective: 0 }],
      },
    }),
  );
  await result(
    admin.POST("/operator/orders/{id}/quality", {
      params: params(orderId),
      body: {
        approved: true,
        reason: "Mobile test",
        dimensionsOK: true,
        colorsOK: true,
        packed: true,
      },
    }),
  );
  const shipment = await result(
    admin.POST("/operator/shipments", { params: write(), body: { orderId } }),
  );
  const trackingNumber = "MOBILE-" + randomUUID().slice(0, 8);
  await result(
    admin.POST("/operator/shipments/{id}/tracking", {
      params: params(shipment.id),
      body: { trackingNumber, carrier: "local" },
    }),
  );
  return trackingNumber;
}

async function pilot() {
  const { PILOT_API_ORIGIN, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  assert(
    PILOT_API_ORIGIN &&
      /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?\/?$/.test(
        PILOT_API_ORIGIN,
      ),
    "Set PILOT_API_ORIGIN to an isolated loopback test server.",
  );
  assert(
    ADMIN_EMAIL && ADMIN_PASSWORD,
    "Set ADMIN_EMAIL and ADMIN_PASSWORD for the isolated server.",
  );
  const origin = new URL(PILOT_API_ORIGIN).origin;
  const baseUrl = origin + "/api/v1";
  const anon = createApiClient({ baseUrl, redirect: "error" });
  const sandbox = await anon.GET("/sandbox/pay", { parseAs: "text" });
  assert(
    sandbox.response.ok && sandbox.data?.includes("/api/v1/sandbox/confirm"),
    "Missing test payment page",
  );
  const staff = await result(
    anon.POST("/operator/sessions", {
      params: write(),
      body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    }),
  );
  const admin = createApiClient({
    baseUrl,
    redirect: "error",
    headers: { Authorization: "Bearer " + staff.token },
  });
  const ids = await seed(admin);
  const guest = await createApi(origin).guest(randomUUID());
  const api = createApi(origin, guest.token);
  const catalog = await api.catalog();
  catalog.spools = catalog.spools.filter((s) => ids.has(s.id));
  assert.equal(catalog.spools.length, 2);

  const quote = await submitModel(api, catalog, "Деталь.stl", stl);
  assert.equal(quote.request.parts.length, 1);
  await review(admin, quote);
  const shown = await api.quote(quote.id);
  assert(canCheckout(shown));
  assert.deepEqual(shown.geometry?.parts?.[0].sizeMm, [45, 45, 10]);

  // Drop a real, successful checkout response and recover by reading the quote.
  const lost = createApi(origin, guest.token, async (request) => {
    const response = await fetch(request);
    if (request.url === baseUrl + "/checkout" && response.ok) {
      await response.arrayBuffer();
      throw Error("Dropped checkout response");
    }
    return response;
  });
  const key = intentKey(randomUUID);
  await assert.rejects(submitOrder(lost, shown, true, key), { status: 0 });
  const orderId = await submitOrder(api, shown, true, key);
  const unpaid = await api.order(orderId);
  assert.equal(unpaid.state, "awaiting_payment");
  assert.deepEqual(unpaid.total, shown.total);
  const page = new URL(paymentUrl(origin, unpaid));
  assert.equal(page.pathname, "/api/v1/sandbox/pay");
  const access = await api.link(randomUUID());
  const link = routeLink(origin + access.url, origin);
  assert(link?.kind === "resume", "Missing one-time recovery link");
  await api.logout();

  // Same anonymous request as the sandbox page, without an application session.
  const payment = await result(
    anon.POST("/sandbox/confirm", {
      params: write(),
      body: { token: page.hash.slice(1) },
    }),
  );
  assert.equal(payment.state, "succeeded");
  const renewed = await createApi(origin).resume(link.token, randomUUID());
  await assert.rejects(createApi(origin).resume(link.token, randomUUID()), {
    status: 401,
  });
  const restored = createApi(origin, renewed.token);
  assert.deepEqual((await restored.orders()).orders, [orderId]);
  const paid = await restored.order(orderId);
  assert.equal(paid.state, "queued");
  assert.equal(paid.paymentState, "succeeded");
  const tracking = await manufacture(admin, orderId);
  const shipped = await restored.order(orderId);
  assert.equal(shipped.state, "shipped");
  assert.equal(shipped.trackingNumber, tracking);
  assert(shipped.history.some((event) => event.state === "quality_control"));
  console.log(
    "STL, dropped checkout response, sandbox payment, one-time recovery and tracking passed.",
  );

  const pair = await readFile(resolve(__dirname, "../../web/tests/pair.3mf"));
  const ams = await submitModel(restored, catalog, "Пара.3mf", pair);
  const colors = ams.request.parts.map((p) =>
    ams.plan.colors?.[p.spoolId]?.toLowerCase(),
  );
  assert.deepEqual(colors, ["pla · #ff621e", "pla · #3365ce"]);
  await review(admin, ams, 2000);
  await wait(2200);
  const expired = await restored.offer(ams.id);
  assert.equal(expired.state, "expired");
  assert.equal(canCheckout(expired), false);
  await assert.rejects(restored.accept(ams.id, randomUUID()), { status: 409 });
  const next = await restored.requestQuote(expired.request, randomUUID());
  assert.notEqual(next.id, ams.id);
  assert.equal(next.state, "pending_operator");
  await review(admin, next);
  const pendingConfirmation = await restored.offer(next.id);
  assert(canCheckout(pendingConfirmation));
  await assert.rejects(submitOrder(restored, pendingConfirmation, false, key));
  assert.deepEqual((await restored.orders()).orders, [orderId]);
  console.log(
    "Two-color 3MF, manual review, expiry, recalculation and renewed consent gate passed.",
  );
}

pilot().catch((error) => {
  console.error(error instanceof Error ? error.message : "Pilot check failed");
  process.exitCode = 1;
});
