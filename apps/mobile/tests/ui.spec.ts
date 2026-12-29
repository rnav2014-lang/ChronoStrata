import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import type {
  Catalog,
  Checkout,
  Model,
  Offer,
  Order,
  QuoteRequest,
} from "../src/api";

const stl = Buffer.from(
  "solid fixture\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 45 0 0\nvertex 0 45 10\nendloop\nendfacet\nendsolid fixture",
);
// 64×64 grayscale triangle. The actual geometry worker is exercised by test:pilot.
const view =
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAAAAACPAi4CAAAAtElEQVR4nO3XOw7AIAyDYY7Y+6uH6VqIk9h4aSWy/594LYzbnHGAA0zAJY0LuCtwt+CegXuI7i241+i+g7VXgdCLQOw1APQSgHoFgL0A4J4Hkp4Gsp4F0p4E8p4Dip4Cqp4Byp4A6r4Hmr4Fur4D2r4B+r4GiL4EmL4CqL4AuD4HyD4F2D4D6D4B+B4DQg8BpUeA1ANA6yMg9gFQ+xWQ+wXQ+xnY6Cdgp38DW/2n/gsH+DHwAORKcXqJ1veqAAAAAElFTkSuQmCC";

async function sandbox(page: Page) {
  const partId = randomUUID(),
    spoolId = randomUUID(),
    orderId = randomUUID();
  const model: Model = {
    id: randomUUID(),
    versionId: randomUUID(),
    fileName: "sample.stl",
    state: "awaiting_confirmation",
    geometry: {
      parts: [{ partId, sizeMm: [45, 45, 10], start: 0, count: 1 }],
      views: [view, view, view],
      warnings: ["stl_assumed_mm"],
    },
  };
  const catalog: Catalog = {
    materials: [],
    spools: [
      { id: randomUUID(), color: "Белый", material: "PLA" },
      { id: spoolId, color: "Оранжевый", material: "PLA" },
    ],
  };
  const total = {
    currency: "RUB",
    partyPrice: 52000,
    delivery: 31000,
    grandTotal: 83000,
  };
  const now = Date.now();
  const at = (hours: number) => new Date(now + hours * 3600_000).toISOString();
  const writes: { key: string; body: QuoteRequest }[] = [];
  let offer: Offer | undefined, order: Order | undefined;
  const state = {
    writes,
    sessions: 0,
    checkouts: 0,
    reviewed: false,
    shipped: false,
    confirmed: false,
  };
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    expect(url.origin).toBe("http://127.0.0.1:58080");
    const send = (json: unknown, status = 200) =>
      route.fulfill({
        status,
        json,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers":
            "authorization, content-type, idempotency-key, x-file-name, cache-control, pragma",
          "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        },
      });
    if (req.method() === "OPTIONS") return send({});
    const call = req.method() + " " + url.pathname.slice("/api/v1".length);
    if (call === "POST /guest/sessions") {
      state.sessions++;
      return send({ token: "test-session", expiresAt: at(48) }, 201);
    }
    expect(req.headers().authorization).toBe("Bearer test-session");
    switch (call) {
      case "GET /orders":
        return send({
          models: [],
          quotes: offer ? [offer.id] : [],
          orders: order ? [order.id] : [],
        });
      case "GET /catalog":
        return send(catalog);
      case "POST /models":
        expect(req.postDataBuffer()).toEqual(stl);
        return send(
          { id: model.id, versionId: model.versionId, state: "uploaded" },
          202,
        );
      case "GET /models/" + model.id:
        return send(model);
      case "POST /model-versions/" + model.versionId + "/confirm":
        model.state = "ready";
        state.confirmed = true;
        return send(model);
      case "POST /quotes": {
        const body: QuoteRequest = req.postDataJSON();
        writes.push({ key: req.headers()["idempotency-key"], body });
        expect(state.confirmed).toBe(true);
        expect(body.parts).toEqual([{ partId, spoolId, quantity: 2 }]);
        if (writes.length === 1) return route.abort("internetdisconnected");
        offer = {
          id: randomUUID(),
          modelId: model.id,
          modelVersionId: model.versionId,
          geometry: model.geometry,
          request: body,
          state: "pending_operator",
          total,
          estimatedPartyPrice: total.partyPrice,
          plan: {
            colors: { [spoolId]: "PLA · Оранжевый" },
            beds: body.parts,
            printerId: randomUUID(),
            profileId: randomUUID(),
            slicer: "test",
            milligrams: { [spoolId]: 20000 },
            seconds: 1800,
            startsAt: at(1),
            shipAt: at(24),
          },
          expiresAt: at(1),
          tariffProfileId: randomUUID(),
        };
        return send(offer, 202);
      }
      case "GET /quotes/" + offer?.id:
      case "GET /quote-versions/" + offer?.id:
        if (state.reviewed && offer?.state === "pending_operator")
          offer.state = "offered";
        return send(offer);
      case "POST /quote-versions/" + offer?.id + "/accept":
        offer!.state = "accepted";
        offer!.reservationId = randomUUID();
        return send(offer);
      case "POST /checkout": {
        state.checkouts++;
        expect(offer?.state).toBe("accepted");
        const body: Checkout = req.postDataJSON();
        expect(body).toEqual({
          recipient: "Иванов Иван",
          deliveryAddress: "101000, Россия, Москва, Мира, д. 1",
          confirmedTotal: total,
          quoteVersionId: offer!.id,
        });
        offer!.orderId = orderId;
        const paymentId = randomUUID();
        order = {
          id: orderId,
          state: "awaiting_payment",
          paymentState: "pending",
          paymentId,
          quoteVersionId: offer!.id,
          paymentUrl: "/api/v1/sandbox/pay#" + paymentId,
          shipAt: offer!.plan.shipAt,
          total,
          recipient: body.recipient,
          deliveryAddress: body.deliveryAddress,
          email: offer!.request.email,
          history: [{ state: "awaiting_payment", at: at(0) }],
        };
        return send(order, 201);
      }
      case "GET /orders/" + orderId:
        return send(
          state.shipped
            ? {
                ...order,
                state: "shipped",
                paymentState: "succeeded",
                carrier: "Стенд",
                trackingNumber: "TEST-4281",
                paymentUrl: undefined,
                history: [
                  ...order!.history,
                  { state: "queued", at: at(1) },
                  { state: "shipped", at: at(24) },
                ],
              }
            : order,
        );
      default:
        throw new Error("Unexpected mobile API request: " + call);
    }
  });
  return state;
}

for (const theme of ["dark", "light"]) {
  test(
    theme + " · STL → retry after network failure → order → tracking",
    async ({ page }, info) => {
      const state = await sandbox(page);
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      const check = (name: RegExp) => page.getByRole("checkbox", { name });
      const shot = async (name: string) => {
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await page.screenshot({
          path: info.outputPath(theme + "-" + name + ".png"),
        });
      };
      await page.goto("/");
      const upload = button("Загрузить модель");
      await expect(upload).toBeEnabled();
      if (theme === "light") await button("Включить светлую тему").click();
      const switchTheme = button(
        theme === "dark" ? "Включить светлую тему" : "Включить тёмную тему",
      );
      await expect(switchTheme).toBeVisible();
      await shot("upload");
      const chooser = page.waitForEvent("filechooser");
      await upload.click();
      await (
        await chooser
      ).setFiles({ name: "sample.stl", mimeType: "model/stl", buffer: stl });
      await expect(page.getByText("45 × 45 × 10 мм")).toBeVisible({
        timeout: 10000,
      });
      await button("Спереди").click();
      await expect(page.getByLabel(/Спереди, оси XZ/)).toBeVisible();
      await shot("model");
      const recipient = button("Указать получателя");
      await expect(recipient).toBeDisabled();
      await check(/Размеры верны/).click();
      await page.getByRole("radio", { name: "Оранжевый" }).click();
      await button("Увеличить количество").click();
      await check(/Подтверждаю материал/).click();
      await shot("options");
      await recipient.click();
      for (const [name, value] of Object.entries({
        "ФИО получателя": "Иванов Иван",
        "Электронная почта": "guest@example.test",
        Телефон: "+7 999 555 00 00",
        "Почтовый индекс": "101000",
        "Город или населённый пункт": "Москва",
        Улица: "Мира",
        "Дом и корпус": "1",
      }))
        await page.getByLabel(name, { exact: true }).fill(value);
      await switchTheme.click();
      await expect(
        page.getByLabel("Дом и корпус", { exact: true }),
      ).toHaveValue("1");
      await button(
        theme === "dark" ? "Включить тёмную тему" : "Включить светлую тему",
      ).click();
      await shot("recipient");
      await check(/Согласен на обработку/).click();
      const send = button("Отправить заявку");
      await send.click();
      await expect(page.getByText(/Нет ответа от сервера/)).toBeVisible();
      await shot("offline");
      await send.click();
      await expect(
        page.getByText("На проверке в мастерской", { exact: true }),
      ).toBeVisible();
      const checkout = button("Оформить заказ");
      await expect(checkout).toHaveCount(0);
      await shot("review");
      state.reviewed = true;
      await button("Обновить расчёт").click();
      await expect(checkout).toBeVisible();
      expect(state.writes).toHaveLength(2);
      expect(state.writes[0].key).toBeTruthy();
      expect(state.writes[1]).toEqual(state.writes[0]);
      await expect(checkout).toBeDisabled();
      await check(/Подтверждаю версию/).click();
      await shot("offer");
      await checkout.click();
      await expect(button("Перейти к тестовой оплате")).toBeEnabled();
      await shot("order");
      state.shipped = true;
      await page.reload();
      await expect(page.getByText("TEST-4281", { exact: true })).toBeVisible();
      await expect(switchTheme).toBeVisible();
      expect(state.sessions).toBe(1);
      expect(state.checkouts).toBe(1);
      await shot("tracking");
    },
  );
}

test("guest access rejects foreign links and restores the private library without a new guest", async ({
  page,
}) => {
  const id = randomUUID();
  const token = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let exchanges = 0;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers":
        "authorization, content-type, idempotency-key, cache-control, pragma",
      "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
    };
    if (request.method() === "OPTIONS")
      return route.fulfill({ headers, status: 204 });
    if (url.pathname === "/api/v1/guest/resume") {
      expect(request.headers().authorization).toBeUndefined();
      expect(request.postDataJSON()).toEqual({ token });
      expect(url.search).toBe("");
      exchanges++;
      return route.fulfill({
        status: 201,
        headers,
        json: {
          token: "restored",
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
        },
      });
    }
    expect(request.headers().authorization).toBe("Bearer restored");
    if (url.pathname === "/api/v1/orders")
      return route.fulfill({
        headers,
        json: { models: [], quotes: [], orders: [id] },
      });
    expect(request.method()).toBe("DELETE");
    expect(url.pathname).toBe("/api/v1/guest/sessions");
    return route.fulfill({ status: 204, headers });
  });
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Открыть мои заявки").click();
  const field = page.getByLabel("Защищённая ссылка", { exact: true });
  await field.fill("https://wrong.example/resume#" + token);
  await button("Открыть по ссылке").click();
  await expect(
    page.getByText("Нужна одноразовая ссылка с сайта мастерской."),
  ).toBeVisible();
  expect(exchanges).toBe(0);
  await field.fill("http://127.0.0.1:3011/resume#" + token);
  await button("Открыть по ссылке").click();
  await expect(button("Открыть № " + id.slice(0, 8))).toBeVisible();
  expect(exchanges).toBe(1);
  await expect(field).toHaveValue("");
  await page.getByRole("checkbox", { name: /Для возврата/ }).click();
  await button("Выйти").click();
  await expect(button("Загрузить модель")).toBeVisible();
  await page.reload();
  await button("Открыть мои заявки").click();
  await expect(button("Выйти")).toHaveCount(0);
});
