import test from "node:test";
import assert from "node:assert/strict";
import {
  routeLink,
  colorOptions,
  makeRequest,
  orderForm,
  validateForm,
  prepareParts,
  validateParts,
  submitOrder,
  canCheckout,
  intentKey,
  validateFile,
} from "../src/flow";
import type { Api, Offer, Model, Catalog, Order } from "../src/api";

const id = "f302d4dc-3463-4bae-a5a0-b2fd8bb5eac1";
const part = {
  partId: id,
  sizeMm: [25, 20, 1],
  start: 0,
  count: 6,
  color: "#ff0000",
};
const model: Model = {
  id,
  versionId: id,
  state: "ready",
  geometry: {
    views: ["png"],
    parts: [part],
    faceColors: ["#0000ff"],
    faceSlots: "AAE=",
  },
};
const catalog: Catalog = {
  materials: [],
  spools: [
    { id: "a", material: "PLA", color: "Красный" },
    { id: "b", material: "PLA", color: "Синий" },
  ],
};
const details = {
  ...orderForm(),
  email: "guest@example.test",
  fullName: "Иванов Иван",
  phone: "+7 999 555 00 00",
  city: "Москва",
  postalCode: "101000",
  street: "Мира",
  house: "1",
  consent: true,
  comment: "Точно\nДом: 20",
};
const parts = [
  {
    partId: id,
    spoolId: "a",
    quantity: 2,
    paint: { spools: ["b"], faces: "AAE=" },
  },
];
const total = {
  currency: "RUB",
  partyPrice: 5000,
  delivery: 1000,
  grandTotal: 6000,
};
const offer = {
  id,
  estimatedPartyPrice: 5000,
  tariffProfileId: id,
  modelVersionId: id,
  geometry: model.geometry,
  request: makeRequest(id, parts, details),
  state: "offered",
  total,
  expiresAt: "2099-01-01T00:00:00Z",
  plan: {
    printerId: id,
    profileId: id,
    slicer: "test",
    beds: [],
    milligrams: { a: 10, b: 5 },
    seconds: 50,
    startsAt: "2099-01-01",
    colors: { a: "PLA · Красный", b: "PLA · Синий" },
    shipAt: "2099-02-01T00:00:00Z",
  },
} as Offer;

test("Trust only the configured origin and never accept a payment result in a link", () => {
  const web = "https://site.example";
  const token = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  assert.deepEqual(routeLink(web + "/resume#" + token, web), {
    kind: "resume",
    token,
  });
  assert.deepEqual(routeLink(web + "/quotes/" + id, web), {
    kind: "quote",
    id,
  });
  assert.deepEqual(routeLink("chronostrata://orders/" + id, web), {
    kind: "order",
    id,
  });
  for (const bad of [
    "https://site.example.evil/resume#" + token,
    "https://evil@site.example/resume#" + token,
    web + "/resume?token=" + token,
    "chronostrata://resume#" + token,
    "chronostrata://orders/" + id + "?paid=true",
    web + "/orders/foo",
    web + "/resume#",
  ])
    assert.equal(routeLink(bad, web), undefined);
});
test("Upload limit, extension and empty file are checked before transport", () => {
  validateFile("Шестерня.STL", 1024, 1024);
  validateFile("case.3mf", 1, 1024);
  for (const [name, size] of [
    ["a.gcode", 1],
    ["x.stl", 1025],
    ["a.3mf", 0],
  ] as const)
    assert.throws(() => validateFile(name, size, 1024));
});
test("AMS uses face slots from the server and distinct spools of the same material", () => {
  const chosen = prepareParts(model, catalog);
  assert.deepEqual(chosen[0].paint, parts[0].paint);
  assert.equal(validateParts(chosen, model, catalog), "");
  assert.ok(
    validateParts([{ ...chosen[0], paint: undefined }], model, catalog),
  );
  assert.ok(
    validateParts(
      [{ ...chosen[0], paint: { spools: ["a"], faces: "AAE=" } }],
      model,
      catalog,
    ),
  );
  assert.ok(validateParts([{ ...chosen[0], quantity: 101 }], model, catalog));
  assert.ok(
    validateParts(chosen, model, { ...catalog, spools: [catalog.spools[0]] }),
  );
  assert.ok(
    validateParts(
      chosen,
      { ...model, geometry: { ...model.geometry, faceSlots: undefined } },
      catalog,
    ),
  );
});
test("Consent, contacts and destination are tied to the request, line breaks cannot change fields", () => {
  assert.deepEqual(validateForm(details), {});
  assert.ok(validateForm({ ...details, consent: false }).consent);
  assert.ok(
    validateForm({ ...details, phone: "12", postalCode: "000000" }).postalCode,
  );
  const restored = orderForm(offer.request);
  assert.equal(restored.house, "1");
  assert.equal(restored.consent, false);
  assert.equal(restored.email, details.email);
  assert.equal(restored.comment, "Точно Дом: 20");
});
test("An old quote without delivery consent requires a new request", () => {
  const request = makeRequest(id, parts, { ...details, consent: false });
  assert.equal(canCheckout({ ...offer, request }), false);
});
test("The same pending mutation reuses its key only for identical data", () => {
  let n = 0;
  const next = intentKey(() => String(++n));
  assert.equal(next("quote", parts), next("quote", structuredClone(parts)));
  assert.notEqual(
    next("quote", parts),
    next("quote", [{ ...parts[0], quantity: 3 }]),
  );
});
test("Fresh server terms and explicit final confirmation are required before checkout", async () => {
  const calls: string[] = [];
  const api = {
    offer: async () => offer,
    accept: async () => {
      calls.push("accept");
    },
    checkout: async (body: unknown) => {
      calls.push("checkout");
      assert.deepEqual(body, {
        recipient: "Иванов Иван",
        deliveryAddress: "101000, Россия, Москва, Мира, д. 1",
        quoteVersionId: id,
        confirmedTotal: total,
      });
      return { id };
    },
  } as unknown as Api;
  const key = () => id;
  assert.equal(canCheckout(offer), true);
  assert.equal(canCheckout({ ...offer, state: "pending_operator" }), false);
  assert.equal(canCheckout({ ...offer, expiresAt: "2000-01-01" }), false);
  assert.equal(
    canCheckout({ ...offer, total: { ...total, grandTotal: 1 } }),
    false,
  );
  assert.equal(
    canCheckout({
      ...offer,
      request: { ...offer.request, parts: [{ ...parts[0], paint: undefined }] },
    }),
    false,
  );
  assert.equal(
    canCheckout({ ...offer, plan: { ...offer.plan, colors: { a: "PLA" } } }),
    false,
  );
  for (const changed of [
    { state: "superseded" },
    { expiresAt: "2000-01-01" },
    { modelVersionId: "new" },
    { total: { ...total, delivery: 2000, grandTotal: 7000 } },
    { plan: { ...offer.plan, shipAt: "2099-03-01" } },
    { request: { ...offer.request, requirements: "changed" } },
  ]) {
    await assert.rejects(
      submitOrder(
        { ...api, offer: async () => ({ ...offer, ...changed }) as Offer },
        offer,
        true,
        key,
      ),
    );
  }
  await assert.rejects(submitOrder(api, offer, false, key));
  assert.deepEqual(calls, []);
  assert.equal(await submitOrder(api, offer, true, key), id);
  assert.deepEqual(calls, ["accept", "checkout"]);
});
test("Lost checkout response is recovered by reading the existing order before retry", async () => {
  const api = {
    offer: async () => ({ ...offer, orderId: "exists" }),
  } as unknown as Api;
  assert.equal(await submitOrder(api, offer, true, () => id), "exists");
  const q = { ...offer, state: "accepted" as const, reservationId: id };
  const accepted = {
    offer: async () => q,
    checkout: async () => ({ id }) as Order,
  } as unknown as Api;
  assert.equal(await submitOrder(accepted, q, true, () => id), id);
});

test("Identical swatches retain the selected spool and do not occupy extra AMS slots", () => {
  const spools = [
    catalog.spools[0],
    { ...catalog.spools[0], id: "copy" },
    catalog.spools[1],
  ];
  assert.deepEqual(
    colorOptions(spools, "PLA", "copy").map((s) => s.id),
    ["copy", "b"],
  );
  assert.deepEqual(
    prepareParts(model, { ...catalog, spools })[0].paint,
    parts[0].paint,
  );
});
