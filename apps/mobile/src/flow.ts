import type { Api, Catalog, Model, Offer, QuoteRequest, Schema } from "./api";
import {
  consentField,
  fullNamePattern,
  localDay,
  phoneError,
  valid,
} from "../../web/src/shared/core";
import { postalError } from "../../web/src/shared/postal";
import { checkBatch } from "../../web/src/shared/fit";

export type Part = Schema["QuotePart"];
export type Target = { kind: "order" | "quote" | "model"; id: string };
export type Link = Target | { kind: "resume"; token: string };
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export function routeLink(url: string, web: string): Link | undefined {
  // An unverified scheme may only trigger a read using the current session.
  const scheme = "chronostrata://orders/";
  if (url.startsWith(scheme)) {
    const id = url.slice(scheme.length);
    if (uuid.test(id)) return { kind: "order", id };
    return;
  }
  if (!url.startsWith(web + "/")) return;
  const path = url.slice(web.length);
  const match = /^\/resume#([a-zA-Z0-9_-]{20,128})$/.exec(path);
  if (match) return { kind: "resume", token: match[1] };
  const detail = /^\/(orders|quotes)\/([a-f\d-]+)$/i.exec(path);
  if (detail && uuid.test(detail[2]))
    return {
      kind: detail[1].toLowerCase() === "orders" ? "order" : "quote",
      id: detail[2],
    };
}

export class InputError extends Error {}
export function validateFile(
  name: string,
  size: number | undefined,
  limit: number,
) {
  if (!/\.(stl|3mf)$/i.test(name))
    throw new InputError("Выберите файл STL или 3MF.");
  if (size !== undefined && size <= 0) throw new InputError("Файл пуст.");
  if (size !== undefined && size > limit)
    throw new InputError(
      "Файл больше " + (limit / 1048576).toLocaleString("ru") + " МиБ.",
    );
}

export function intentKey(random: () => string) {
  const last = new Map<string, { value: string; key: string }>();
  return (action: string, body: unknown) => {
    const value = JSON.stringify(body);
    const previous = last.get(action);
    if (previous?.value === value) return previous.key;
    const key = random();
    last.set(action, { value, key });
    return key;
  };
}

const labels: Record<string, string> = {
  белый: "#fafafa",
  черный: "#343538",
  серый: "#a8aaaf",
  оранжевый: "#ff621e",
  синий: "#3365ce",
  зеленый: "#37936a",
  красный: "#d74546",
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  blue: "#0000ff",
  green: "#008000",
  orange: "#ffa500",
};
export function tint(value: string) {
  const name = value.trim().toLowerCase().replace(/ё/g, "е");
  return labels[name] || (/^#[\da-f]{6}$/.test(name) ? name : "#a8aaaf");
}

// Keep a previously assigned physical spool when several have the same swatch.
export function colorOptions(
  spools: Catalog["spools"],
  material: string,
  current?: string,
) {
  const byColor = new Map<string, Schema["AvailableSpool"]>();
  for (const spool of spools) {
    if (spool.material !== material) continue;
    const name = spool.color.trim().toLowerCase().replace(/ё/g, "е");
    const color = labels[name] ?? name;
    if (!byColor.has(color) || spool.id === current) byColor.set(color, spool);
  }
  return [...byColor.values()];
}

export function prepareParts(
  model: Model,
  catalog: Catalog,
  previous?: QuoteRequest,
  material?: string,
): Part[] {
  const g = model.geometry;
  const spools = catalog.spools ?? [];
  const saved = previous?.parts ?? model.printColors?.parts;
  const selected =
    material ??
    spools.find((s) => s.id === saved?.[0]?.spoolId)?.material ??
    spools[0]?.material;
  const choices = colorOptions(spools, selected);
  const palette = (source: string | undefined, used: string[]) => {
    const available = choices.filter((s) => !used.includes(s.id));
    return (
      (
        available.find(
          (s) => source && tint(s.color) === source.toLowerCase(),
        ) ?? available[0]
      )?.id ?? ""
    );
  };
  return (g?.parts ?? []).map((p) => {
    const before = previous?.parts.find((x) => x.partId === p.partId);
    const old = saved?.find((x) => x.partId === p.partId);
    const spoolId = (!material && old?.spoolId) || palette(p.color, []);
    const row: Part = {
      partId: p.partId,
      quantity: before?.quantity ?? 1,
      spoolId,
      sizeMm: before?.sizeMm,
    };
    if (old?.paint && !material) row.paint = old.paint;
    else if (g?.faceSlots && g.faceColors?.length) {
      const extra: string[] = [];
      for (const color of g.faceColors)
        extra.push(palette(color, [spoolId, ...extra]));
      row.paint = { faces: g.faceSlots, spools: extra };
    }
    return row;
  });
}

export function spoolIds(p: Part) {
  return [p.spoolId, ...(p.paint?.spools ?? [])];
}
function mappingIntact(part: Part, g: Schema["Geometry"]) {
  if (!g.faceSlots && !g.faceColors?.length) return true;
  return (
    !!g.faceSlots &&
    !!g.faceColors?.length &&
    part.paint?.faces === g.faceSlots &&
    part.paint.spools.length === g.faceColors.length
  );
}
export function validateParts(parts: Part[], model: Model, catalog: Catalog) {
  const { geometry: g } = model;
  if (
    !g?.views?.length ||
    !g.parts?.length ||
    !["awaiting_confirmation", "ready"].includes(model.state)
  )
    return "Дождитесь проверки модели и ракурсов.";
  if (!catalog.spools?.length)
    return "Нет доступных катушек. Обновите каталог позже.";
  if (!valid(parts))
    return "Выберите детали, цвета и количество от 1 до 100 шт.";
  const ids = parts.flatMap(spoolIds);
  const material = catalog.spools.find((s) => s.id === ids[0])?.material;
  if (
    !material ||
    ids.some(
      (id) =>
        !catalog.spools.some((s) => s.id === id && s.material === material),
    )
  )
    return "Для каждого цвета нужна доступная катушка одного материала.";
  for (const p of parts) {
    const src = g.parts.find((x) => x.partId === p.partId);
    if (!src) return "Версия модели изменилась. Заново проверьте размеры.";
    if (!mappingIntact(p, g))
      return "Не удалось сопоставить разметку 3MF. Загрузите исправленный файл.";
    if (
      p.paint &&
      (g.parts.length !== 1 ||
        p.paint.spools.length > 3 ||
        !p.paint.faces ||
        new Set(spoolIds(p)).size !== spoolIds(p).length)
    )
      return "Назначьте каждому участку AMS отдельную катушку.";
  }
  if (new Set(ids).size > 4)
    return "Для AMS выберите не больше четырёх катушек.";
  if (checkBatch(parts, g.parts, catalog.spools)?.adjustment)
    return "Размеры не подходят для доступных принтеров. Измените модель или материал.";
  return "";
}

const fields = {
  fullName: "ФИО",
  phone: "Телефон",
  postalCode: "Индекс",
  city: "Город",
  street: "Улица",
  house: "Дом",
  flat: "Квартира",
  comment: "Комментарий",
  deadline: "Желаемая дата",
} as const;
export function orderForm(
  request?: QuoteRequest,
  profile?: Schema["CustomerProfile"],
) {
  const read = (name: string) =>
    request?.requirements
      ?.split("\n")
      .find((s) => s.startsWith(name + ": "))
      ?.slice(name.length + 2) ?? "";
  const form = {
    fullName: "",
    email: request?.email ?? profile?.email ?? "",
    phone: "",
    postalCode: "",
    city: "",
    street: "",
    house: "",
    flat: "",
    comment: "",
    deadline: "",
    consent: false,
  };
  for (const key of Object.keys(fields) as (keyof typeof fields)[])
    form[key] = read(fields[key]);
  if (!request)
    Object.assign(form, profile?.delivery, { deadline: localDay(7) });
  return form;
}
export type Form = ReturnType<typeof orderForm>;
export function validateForm(form: Form) {
  const errors: Partial<Record<keyof Form, string>> = {};
  if (!new RegExp("^" + fullNamePattern + "$", "u").test(form.fullName))
    errors.fullName = "Укажите фамилию и имя.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
    errors.email = "Проверьте электронную почту.";
  if (phoneError(form.phone)) errors.phone = phoneError(form.phone);
  if (postalError(form.postalCode))
    errors.postalCode = postalError(form.postalCode);
  for (const key of ["city", "street", "house"] as const)
    if (!form[key].trim()) errors[key] = "Заполните поле.";
  const day = form.deadline;
  if (
    day &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      isNaN(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day ||
      day < localDay())
  )
    errors.deadline =
      "Укажите сегодняшнюю или будущую дату в формате ГГГГ-ММ-ДД.";
  if (!form.consent) errors.consent = "Отметьте согласие для отправки заявки.";
  return errors;
}
export function makeRequest(
  modelVersionId: string,
  parts: Part[],
  form: Form,
): QuoteRequest {
  const lines = ["Страна: Россия"];
  for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
    const value = form[key]?.trim().replace(/[\r\n]+/g, " ");
    if (value) lines.push(fields[key] + ": " + value);
  }
  if (form.consent) lines.push(consentField + ": Да");
  return {
    modelVersionId,
    parts,
    email: form.email.trim(),
    requirements: lines.join("\n"),
  };
}
export function address(f: Form) {
  return [
    f.postalCode,
    "Россия",
    f.city.trim(),
    f.street.trim(),
    "д. " + f.house.trim(),
    f.flat.trim() && "кв. / офис " + f.flat.trim(),
  ]
    .filter(Boolean)
    .join(", ");
}
export function expired(q: Offer) {
  return q.state === "expired" || !(Date.parse(q.expiresAt) > Date.now());
}
export function canCheckout(q: Offer) {
  const lines = q.request.requirements?.split("\n") ?? [];
  if (!lines.includes("Страна: Россия")) return false;
  const errors = validateForm({
    ...orderForm(q.request),
    consent: lines.includes(consentField + ": Да"),
    deadline: "",
  });
  const { partyPrice, delivery, grandTotal } = q.total;
  const totalValid =
    [partyPrice, delivery, grandTotal].every(Number.isSafeInteger) &&
    partyPrice > 0 &&
    delivery >= 0 &&
    grandTotal === partyPrice + delivery;
  return (
    totalValid &&
    !q.orderId &&
    !q.plan.successor &&
    ["offered", "accepted"].includes(q.state) &&
    !expired(q) &&
    !Object.keys(errors).length &&
    !!q.geometry?.views?.length &&
    q.request.modelVersionId === q.modelVersionId &&
    valid(q.request.parts) &&
    q.request.parts.every(
      (p) =>
        q.geometry?.parts?.some((part) => part.partId === p.partId) &&
        mappingIntact(p, q.geometry) &&
        spoolIds(p).every((id) => !!q.plan.colors?.[id]),
    )
  );
}

// Compare the terms shown to the customer, excluding mesh coordinates and status history.
export function terms(q: Offer) {
  return JSON.stringify([
    q.id,
    q.modelVersionId,
    q.state,
    q.reservationId,
    q.request,
    q.total,
    q.tariffProfileId,
    q.plan.shipAt,
    q.plan.colors,
    q.expiresAt,
    q.geometry?.parts,
  ]);
}
export async function submitOrder(
  api: Api,
  shown: Offer,
  confirmed: boolean,
  key: ReturnType<typeof intentKey>,
) {
  if (!confirmed || !canCheckout(shown))
    throw new InputError("Проверьте и подтвердите действующее предложение.");
  const q = await api.offer(shown.id);
  if (q.orderId) return q.orderId;
  if (!canCheckout(q) || terms(q) !== terms(shown))
    throw new InputError(
      "Условия изменились. Обновите расчёт и проверьте сводку заново.",
    );
  if (q.state !== "accepted" || !q.reservationId)
    await api.accept(q.id, key("accept", terms(q)), q.reservationId);
  const form = orderForm(q.request);
  const body = {
    quoteVersionId: q.id,
    confirmedTotal: q.total,
    recipient: form.fullName.trim(),
    deliveryAddress: address(form),
  };
  return (await api.checkout(body, key("checkout", body))).id;
}
