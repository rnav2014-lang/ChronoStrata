import {
  createApiClient,
  type components,
  type operations,
} from "../../../packages/api-client";

export type Schema = components["schemas"];
export type Session = Schema["Session"];
export type Model = Schema["Model"];
export type Catalog = Schema["Catalog"];
export type QuoteRequest = Schema["QuoteRequest"];
export type Offer = Schema["Offer"];
export type Checkout = Schema["Checkout"];
export type Order = Schema["Order"];
export type AccessLink = Schema["AccessLink"];
export type Library =
  operations["listOrders"]["responses"][200]["content"]["application/json"];
export type Api = ReturnType<typeof createApi>;

const messages: Record<number, string> = {
  0: "Нет ответа от сервера. Проверьте сеть и обновите данные перед повтором.",
  400: "Проверьте введённые данные.",
  401: "Сеанс истёк. Войдите снова или восстановите доступ по ссылке.",
  403: "Нет доступа к этой операции.",
  404: "Данные не найдены. Проверьте ссылку и аккаунт.",
  409: "Условия изменились. Обновите данные и проверьте версию, материалы и цену.",
  413: "Файл превышает допустимый размер.",
  422: "Проверьте параметры заказа и формат модели.",
  429: "Слишком много запросов. Попробуйте через минуту.",
  503: "Сервис временно недоступен. Попробуйте позже.",
};

export class ApiError extends Error {
  readonly status: number;
  readonly sessionExpired: boolean;

  constructor(status: number, message?: string) {
    super(
      message ??
        messages[status] ??
        "Ошибка сервера. Обновите данные перед повтором.",
    );
    this.name = "ApiError";
    this.status = status;
    this.sessionExpired = status === 401 && !message;
  }
}

type Operation<T> = (
  signal: AbortSignal,
) => Promise<{ data?: T; response: Response }>;

// Never replay a write here. Its owner keeps the key until the outcome is known.
async function send<T>(run: Operation<T>, errors?: Record<number, string>) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    const { data, response } = await run(controller.signal);
    if (!response.ok)
      throw new ApiError(response.status, errors?.[response.status]);
    return data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(error instanceof SyntaxError ? 502 : 0);
  } finally {
    clearTimeout(timer);
  }
}

async function read<T>(
  run: Operation<T>,
  errors?: Record<number, string>,
): Promise<T> {
  const data = await send(run, errors);
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new ApiError(502);
  return data;
}

// The shared response includes the web mesh. Mobile needs projections and color slots only.
function preview<T extends Model | Offer>(data: T): T {
  if (data.geometry) {
    delete data.geometry.positions;
    delete data.geometry.positionsF32;
  }
  return data;
}

function apiOrigin(origin: string) {
  const url = new URL(origin);
  if (
    !/^https?:$/.test(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new ApiError(400, "Проверьте адрес сервера.");
  }
  return url.origin;
}

const header = (key: string) => ({ "Idempotency-Key": key });
const path = (id: string) => ({ path: { id } });

export function createApi(
  origin: string,
  token?: string,
  transport: (request: Request) => Promise<Response> = (request) =>
    fetch(request, { redirect: "error" }),
) {
  const client = createApiClient({
    baseUrl: apiOrigin(origin) + "/api/v1",
    headers: token ? { Authorization: "Bearer " + token } : {},
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    fetch: transport,
  });

  return {
    guest: (key: string) =>
      read((signal) =>
        client.POST("/guest/sessions", {
          params: { header: header(key) },
          signal,
        }),
      ),
    resume: (linkToken: string, key: string) =>
      read(
        (signal) =>
          client.POST("/guest/resume", {
            params: { header: header(key) },
            body: { token: linkToken },
            signal,
          }),
        { 401: "Ссылка недействительна, уже использована или устарела." },
      ),
    link: (key: string) =>
      read((signal) =>
        client.POST("/guest/links", {
          params: { header: header(key) },
          signal,
        }),
      ),
    async revokeLinks() {
      await send((signal) => client.DELETE("/guest/links", { signal }));
    },
    async logout() {
      await send((signal) => client.DELETE("/guest/sessions", { signal }));
    },
    login: (email: string, password: string, key: string, rememberMe = false) =>
      read(
        (signal) =>
          client.POST("/customer/sessions", {
            params: { header: header(key) },
            body: { email, password, rememberMe },
            signal,
          }),
        { 401: "Проверьте электронную почту и пароль." },
      ),
    register: (email: string, password: string, key: string) =>
      read(
        (signal) =>
          client.POST("/customer/register", {
            params: { header: header(key) },
            body: { email, password },
            signal,
          }),
        { 409: "Этот адрес уже зарегистрирован. Войдите в аккаунт." },
      ),
    async verify(code: string, key: string) {
      await send(
        (signal) =>
          client.POST("/customer/verify", {
            params: { header: header(key) },
            body: { code },
            signal,
          }),
        { 400: "Проверьте код из письма или запросите новый." },
      );
    },
    async sendCode(key: string) {
      await send((signal) =>
        client.POST("/customer/verification", {
          params: { header: header(key) },
          signal,
        }),
      );
    },
    profile: () =>
      read((signal) => client.GET("/customer/profile", { signal })),
    catalog: () => read((signal) => client.GET("/catalog", { signal })),
    async upload(
      bytes: ArrayBuffer,
      fileName: string,
      key: string,
      modelId?: string,
    ) {
      if (
        !bytes.byteLength ||
        !/\.(stl|3mf)$/i.test(fileName) ||
        /[/\\\x00-\x1f\x7f]/.test(fileName)
      ) {
        throw new ApiError(422, "Выберите непустой файл STL или 3MF.");
      }
      const file = {
        ...header(key),
        "X-File-Name": encodeURIComponent(fileName),
      };
      return read((signal) =>
        modelId
          ? client.POST("/models/{id}/versions", {
              params: { ...path(modelId), header: file },
              body: bytes,
              signal,
            })
          : client.POST("/models", {
              params: { header: file },
              body: bytes,
              signal,
            }),
      );
    },
    model: (id: string) =>
      read((signal) =>
        client.GET("/models/{id}", { params: path(id), signal }),
      ).then(preview),
    confirm: (versionId: string, key: string) =>
      read((signal) =>
        client.POST("/model-versions/{id}/confirm", {
          params: { ...path(versionId), header: header(key) },
          signal,
        }),
      ),
    requestQuote: (body: QuoteRequest, key: string) =>
      read((signal) =>
        client.POST("/quotes", {
          params: { header: header(key) },
          body,
          signal,
        }),
      ),
    quote: (id: string) =>
      read((signal) =>
        client.GET("/quotes/{id}", { params: path(id), signal }),
      ).then(preview),
    offer: (id: string) =>
      read((signal) =>
        client.GET("/quote-versions/{id}", { params: path(id), signal }),
      ).then(preview),
    accept: (versionId: string, key: string, reservationId?: string) =>
      read((signal) =>
        client.POST("/quote-versions/{id}/accept", {
          params: { ...path(versionId), header: header(key) },
          body: reservationId ? { reservationId } : {},
          signal,
        }),
      ),
    checkout: (body: Checkout, key: string) =>
      read(
        (signal) =>
          client.POST("/checkout", {
            params: { header: header(key) },
            body,
            signal,
          }),
        { 403: "Подтвердите почту в аккаунте перед оформлением заказа." },
      ),
    order: (id: string) =>
      read((signal) =>
        client.GET("/orders/{id}", { params: path(id), signal }),
      ),
    orders: () => read((signal) => client.GET("/orders", { signal })),
    cancel: (id: string, reason: string, key: string) =>
      read((signal) =>
        client.POST("/orders/{id}/cancel", {
          params: { ...path(id), header: header(key) },
          body: { reason },
          signal,
        }),
      ),
  };
}

// The pilot exposes only this same-origin, fragment-based payment page.
export function paymentUrl(
  origin: string,
  order: Pick<Order, "state" | "paymentState" | "paymentUrl">,
) {
  const path = order.paymentUrl;
  if (
    order.state !== "awaiting_payment" ||
    order.paymentState !== "pending" ||
    !path ||
    !/^\/api\/v1\/sandbox\/pay#[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(
      path,
    )
  ) {
    throw new ApiError(409, "Оплата недоступна. Обновите статус заказа.");
  }
  return apiOrigin(origin) + path;
}
