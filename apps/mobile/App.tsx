import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Linking,
  Platform,
  View,
} from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { randomUUID } from "expo-crypto";
import { useFonts } from "expo-font";
import { Manrope_500Medium } from "@expo-google-fonts/manrope/500Medium";
import { Manrope_600SemiBold } from "@expo-google-fonts/manrope/600SemiBold";
import { Manrope_700Bold } from "@expo-google-fonts/manrope/700Bold";
import { Manrope_800ExtraBold } from "@expo-google-fonts/manrope/800ExtraBold";
import { Access, History } from "./src/account";
import {
  ApiError,
  createApi,
  paymentUrl,
  type AccessLink,
  type Library,
  type Offer,
  type Order,
  type Schema,
  type Session,
} from "./src/api";
import { OfferScreen, OrderScreen } from "./src/details";
import {
  limit,
  loadTheme,
  origin,
  pickModel,
  restore,
  save,
  storeTheme,
  website,
  type Account,
} from "./src/device";
import {
  InputError,
  intentKey,
  makeRequest,
  routeLink,
  submitOrder,
  validateParts,
  type Target,
} from "./src/flow";
import { Button, Card, Shell, Txt, type Theme } from "./src/ui";
import {
  selectedParts,
  startDraft,
  Upload,
  Wizard,
  type Draft,
} from "./src/wizard";

type Screen =
  | { kind: "home" }
  | { kind: "draft"; step: 2 | 3; draft: Draft }
  | { kind: "access"; list?: Library; incoming?: string }
  | { kind: "quote"; data: Offer }
  | { kind: "order"; data: Order };
const titles = {
  home: "Новый заказ",
  draft: "Новый заказ",
  access: "Мои заявки",
  quote: "Предложение",
  order: "Заказ",
};
const home: Screen = { kind: "home" };
type Work = () => Promise<void>;

export default function App() {
  return (
    <SafeAreaProvider>
      <Client />
    </SafeAreaProvider>
  );
}

function Client() {
  const [fonts, fontError] = useFonts({
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
  });
  const [theme, setTheme] = useState<Theme>("dark");
  const [screen, show] = useState<Screen>(home);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, fail] = useState<{ message: string; retry?: Work }>();
  const [profile, setProfile] = useState<Schema["CustomerProfile"]>();
  const [link, setLink] = useState<AccessLink>();
  const [message, notify] = useState("");
  const [pending, setPending] = useState<string>();
  const [active, setActive] = useState(true);
  const [identity, setIdentity] = useState(0);
  const account = useRef<Account | undefined>(undefined);
  const locked = useRef(false);
  const key = useRef(intentKey(randomUUID));
  const api = () => createApi(origin, account.current?.token);

  function reset() {
    account.current = undefined;
    setIdentity((i) => i + 1);
    key.current = intentKey(randomUUID);
    setProfile(undefined);
    setLink(undefined);
    notify("");
    show(home);
  }
  async function identify(session: Session, registered = false) {
    const next = {
      token: session.token,
      expiresAt: session.expiresAt,
      origin,
      registered,
    };
    await save(next);
    reset();
    account.current = next;
  }
  async function ensureGuest() {
    if (!account.current) {
      const session = await api().guest(randomUUID());
      const guest = { ...session, origin };
      await save(guest);
      account.current = guest;
    }
  }
  async function remember(last?: Target) {
    if (!account.current) return;
    const previous = account.current.last;
    if (previous?.kind === last?.kind && previous?.id === last?.id) return;
    const next = { ...account.current, last };
    await save(next);
    account.current = next;
  }

  // Only one foreground operation may mutate the current session and screen.
  async function run(task: Work, retry?: Work, silent = false) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    if (!silent) {
      fail(undefined);
      notify("");
    }
    try {
      await task();
      fail(undefined);
    } catch (e) {
      if (e instanceof ApiError && e.sessionExpired && account.current) {
        reset();
        await save().catch(() => undefined);
        show({ kind: "access" });
        retry = undefined;
      }
      const message =
        e instanceof ApiError || e instanceof InputError
          ? e.message
          : "Не удалось выполнить действие. Проверьте доступ к файлам и хранилищу устройства.";
      fail({ message, retry });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  const read = (action: Work) => void run(action, action);
  async function open(target: Target, previous?: Offer) {
    const { kind, id } = target;
    if (!account.current) {
      show({ kind: "access" });
      throw new InputError(
        "Сначала войдите или откройте одноразовую ссылку гостя.",
      );
    }
    if (kind === "model") {
      const [model, catalog] = await Promise.all([
        api().model(id),
        api().catalog(),
      ]);
      const draft = startDraft(model, catalog, previous?.request, profile);
      show({ kind: "draft", draft, step: 2 });
      if (previous && previous.modelVersionId !== model.versionId)
        notify(
          "У файла новая версия. Проверьте детали и выберите цвета заново.",
        );
    } else if (kind === "quote") {
      const data = await api().quote(id);
      show({ kind, data });
    } else {
      const data = await api().order(id);
      show({ kind, data });
    }
    await remember(target);
  }
  async function history() {
    setLink(undefined);
    show({ kind: "access" });
    if (!account.current) return;
    const list = await api().orders();
    show({ kind: "access", list });
    if (list.email) setProfile(await api().profile());
  }
  async function follow(url: string) {
    const target = routeLink(url, website);
    if (target?.kind === "resume") {
      setLink(undefined);
      show({ kind: "access", incoming: url });
    } else if (target) await open(target);
    else throw new InputError("Ссылка не подходит для этого стенда.");
  }
  const access = () => read(history);
  const go = (target: Target) => read(() => open(target));
  function newOrder() {
    if (locked.current) return;
    key.current = intentKey(randomUUID);
    setLink(undefined);
    notify("");
    fail(undefined);
    show(home);
    void run(() => remember());
  }
  const back = () => {
    if (locked.current) return;
    if (screen.kind === "draft" && screen.step === 3) {
      fail(undefined);
      show({ ...screen, step: 2 });
    } else if (screen.kind === "quote" || screen.kind === "order") access();
    else newOrder();
  };

  useEffect(() => {
    let disposed = false;
    const listener = Linking.addEventListener("url", ({ url }) =>
      setPending(url),
    );
    async function start() {
      const [stored, mode, url] = await Promise.all([
        restore().catch(() => undefined),
        loadTheme().catch(() => null),
        Linking.getInitialURL().catch(() => null),
      ]);
      if (disposed) return;
      setTheme(mode === "light" ? "light" : "dark");
      account.current = stored;
      setLoaded(true);
      if (url && routeLink(url, website)) {
        if (Platform.OS === "web" && window.location.hash)
          window.history.replaceState(null, "", "/");
        setPending(url);
      } else if (stored?.last) go(stored.last);
    }
    void start();
    return () => {
      disposed = true;
      listener.remove();
    };
  }, []);
  useEffect(() => {
    if (loaded && pending && !busy) {
      setPending(undefined);
      read(() => follow(pending));
    }
  }, [loaded, pending, busy]);

  async function refresh() {
    if (screen.kind === "quote" || screen.kind === "order")
      await open({ kind: screen.kind, id: screen.data.id });
    if (screen.kind === "draft") {
      const { draft } = screen;
      const model = await api().model(draft.model.id);
      const catalog = await api().catalog();
      const updated = startDraft(model, catalog);
      const preserve =
        model.versionId === draft.model.versionId && draft.parts.length > 0;
      show({
        ...screen,
        draft: preserve
          ? { ...draft, model, catalog }
          : { ...updated, form: draft.form },
      });
    }
  }
  useEffect(() => {
    const events = AppState.addEventListener("change", (state) => {
      setActive(state === "active");
      if (
        state === "active" &&
        (screen.kind === "order" || screen.kind === "quote")
      )
        read(refresh);
    });
    const keys = BackHandler.addEventListener("hardwareBackPress", () => {
      if (screen.kind === "home") return false;
      back();
      return true;
    });
    return () => {
      events.remove();
      keys.remove();
    };
  }, [screen]);
  useEffect(() => {
    if (!active || failure || busy || pending) return;
    const polling =
      screen.kind === "draft" &&
      ["uploaded", "processing"].includes(screen.draft.model.state)
        ? 3000
        : screen.kind === "quote" && screen.data.state === "pending_operator"
          ? 15000
          : screen.kind === "order" &&
              !["cancelled", "completed", "shipped"].includes(screen.data.state)
            ? 20000
            : 0;
    if (!polling) return;
    const timer = setTimeout(() => void run(refresh, refresh, true), polling);
    return () => clearTimeout(timer);
  }, [active, screen, failure, busy, pending]);

  function pick() {
    const fileKey = randomUUID();
    let file: Awaited<ReturnType<typeof pickModel>>;
    let uploaded: string | undefined;
    async function upload() {
      file ??= await pickModel();
      if (!file) return;
      await ensureGuest();
      uploaded ??= (await api().upload(file.bytes, file.name, fileKey)).id;
      await remember({ kind: "model", id: uploaded });
      await open({ kind: "model", id: uploaded });
    }
    read(upload);
  }
  function advance() {
    if (screen.kind !== "draft") return;
    const { draft } = screen;
    const parts = selectedParts(draft);
    const task = async () => {
      if (
        !draft.colors ||
        !draft.dimensions ||
        validateParts(parts, draft.model, draft.catalog)
      )
        throw new InputError("Проверьте размеры, материал и цвета.");
      const id = draft.model.versionId;
      if (screen.step === 2) {
        if (draft.model.state !== "ready")
          await api().confirm(id, key.current("confirm", id));
        show({
          ...screen,
          step: 3,
          draft: { ...draft, model: { ...draft.model, state: "ready" } },
        });
      } else {
        const body = makeRequest(id, parts, draft.form);
        const q = await api().requestQuote(body, key.current("quote", body));
        const target = { kind: "quote", id: q.id } as const;
        await remember(target);
        show({
          kind: "quote",
          data: {
            ...q,
            modelId: draft.model.id,
            geometry: draft.model.geometry,
          },
        });
        key.current = intentKey(randomUUID);
      }
    };
    // The live form owns a retry. Its idempotency key changes only after an edit.
    void run(task);
  }
  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    void storeTheme(next).catch(() => undefined);
  }

  if (!loaded || (!fonts && !fontError))
    return (
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          backgroundColor: "#0e171d",
        }}
      >
        <ActivityIndicator color="#ff7138" />
      </View>
    );
  const step =
    screen.kind === "draft"
      ? screen.step
      : screen.kind === "home"
        ? 1
        : undefined;
  const screenKey =
    screen.kind +
    (step ?? "") +
    (screen.kind === "order" || screen.kind === "quote"
      ? screen.data.id
      : screen.kind === "draft"
        ? screen.draft.model.versionId
        : "");
  const session = account.current;
  const retry = failure?.retry;
  return (
    <Shell
      theme={theme}
      onTheme={toggle}
      title={titles[screen.kind]}
      screenKey={screenKey}
      step={step}
      busy={busy}
      error={failure?.message}
      onRetry={retry ? () => read(retry) : undefined}
      onHome={newOrder}
      onOrders={access}
      onBack={screen.kind === "home" ? undefined : back}
    >
      {screen.kind === "home" && (
        <Upload busy={busy} limit={limit} onPick={pick} onAccess={access} />
      )}
      {screen.kind === "draft" && (
        <>
          {!!message && (
            <Card>
              <Txt>{message}</Txt>
            </Card>
          )}
          <Wizard
            draft={screen.draft}
            step={screen.step}
            busy={busy}
            next={advance}
            pick={pick}
            reload={() => read(refresh)}
            patch={(patch) => {
              if (!locked.current) {
                fail(undefined);
                show({ ...screen, draft: { ...screen.draft, ...patch } });
              }
            }}
          />
        </>
      )}
      {screen.kind === "quote" && (
        <OfferScreen
          key={screen.data.id}
          q={screen.data}
          busy={busy}
          refresh={() => read(refresh)}
          access={access}
          checkout={(confirmed) =>
            void run(async () => {
              const id = await submitOrder(
                api(),
                screen.data,
                confirmed,
                key.current,
              );
              await remember({ kind: "order", id });
              await open({ kind: "order", id });
            }, refresh)
          }
          recalculate={() =>
            read(() =>
              open({ kind: "model", id: screen.data.modelId! }, screen.data),
            )
          }
          goOrder={(id) => go({ kind: "order", id })}
          successor={(id) => go({ kind: "quote", id })}
        />
      )}
      {screen.kind === "order" && (
        <OrderScreen
          key={screen.data.id}
          order={screen.data}
          busy={busy}
          refresh={() => read(refresh)}
          access={access}
          pay={() =>
            void run(async () => {
              const fresh = await api().order(screen.data.id);
              show({ kind: "order", data: fresh });
              if (
                fresh.state !== "awaiting_payment" ||
                fresh.paymentState !== "pending"
              )
                return;
              await remember({ kind: "order", id: fresh.id });
              const url = paymentUrl(origin, fresh);
              try {
                await Linking.openURL(url);
              } catch {
                throw new InputError(
                  "Не удалось открыть браузер. Проверьте статус оплаты и попробуйте снова.",
                );
              }
            }, refresh)
          }
          cancel={(reason) =>
            void run(async () => {
              const id = screen.data.id;
              await api().cancel(
                id,
                reason,
                key.current("cancel", [id, reason]),
              );
              await refresh();
            }, refresh)
          }
          composition={() =>
            go({ kind: "quote", id: screen.data.quoteVersionId })
          }
        />
      )}
      {screen.kind === "access" && (
        <>
          {!screen.incoming && (
            <>
              <Button label="Новый заказ" onPress={newOrder} disabled={busy} />
              <History
                list={screen.list}
                busy={busy}
                open={go}
                refresh={access}
              />
            </>
          )}
          <Access
            key={screen.incoming ? "incoming" : identity}
            busy={busy}
            active={!!session}
            registered={session?.registered}
            incoming={screen.incoming}
            link={link}
            profile={profile}
            message={message}
            resume={(url) =>
              void run(async () => {
                const item = routeLink(url, website);
                if (item?.kind !== "resume")
                  throw new InputError(
                    "Нужна одноразовая ссылка с сайта мастерской.",
                  );
                await identify(
                  await createApi(origin).resume(item.token, randomUUID()),
                );
                await history();
              })
            }
            issue={() =>
              void run(async () => {
                const next = await api().link(randomUUID());
                if (routeLink(website + next.url, website)?.kind !== "resume")
                  throw new InputError("Ошибка ссылки. Запросите новую.");
                setLink(next);
              })
            }
            revoke={() =>
              void run(async () => {
                await api().revokeLinks();
                setLink(undefined);
                notify("Неиспользованные ссылки отозваны.");
              })
            }
            login={(email, password, register) =>
              void run(async () => {
                if (register) await ensureGuest();
                const next = register
                  ? await api().register(email, password, randomUUID())
                  : await createApi(origin).login(
                      email,
                      password,
                      randomUUID(),
                    );
                await identify(next, true);
                await history();
              })
            }
            verify={(code) =>
              void run(async () => {
                if (code) {
                  await api().verify(code, randomUUID());
                  setProfile(await api().profile());
                } else {
                  await api().sendCode(randomUUID());
                  notify("Код запрошен. Проверьте локальную почту стенда.");
                }
              })
            }
            logout={() =>
              void run(async () => {
                await api().logout();
                await save();
                reset();
              })
            }
          />
        </>
      )}
      <Txt muted small>
        Тестовый режим · без списания денег
      </Txt>
    </Shell>
  );
}
