import { useEffect, useState } from "react";
import { date, short } from "../../web/src/shared/core";
import { Button, Card, Field, Txt, Check } from "./ui";
import type { AccessLink, Library, Schema } from "./api";
import type { Target } from "./flow";
import { website } from "./device";

export function History({
  list,
  open,
  refresh,
  busy,
}: {
  list?: Library;
  open: (item: Target) => void;
  refresh: () => void;
  busy: boolean;
}) {
  const [count, show] = useState(8);
  if (!list) return null;
  const groups = [
    ["Заказы", "order", list.orders],
    ["Расчёты", "quote", list.quotes ?? []],
    ["Модели", "model", list.models ?? []],
  ] as const;
  return (
    <>
      {groups.every(([, , ids]) => !ids.length) && (
        <Card>
          <Txt muted>В этом сеансе ещё нет моделей, расчётов или заказов.</Txt>
        </Card>
      )}
      {groups.map(
        ([title, kind, ids]) =>
          ids.length > 0 && (
            <Card title={title} key={kind}>
              {ids.slice(0, count).map((id) => (
                <Button
                  key={id}
                  secondary
                  label={"Открыть " + short(id)}
                  onPress={() => open({ kind, id })}
                  disabled={busy}
                />
              ))}
              {count < ids.length && (
                <Button
                  secondary
                  label="Показать ещё"
                  onPress={() => show(count + 8)}
                />
              )}
            </Card>
          ),
      )}
      <Button
        secondary
        disabled={busy}
        label="Обновить список"
        onPress={refresh}
      />
    </>
  );
}
type AccessProps = {
  busy: boolean;
  active: boolean;
  profile?: Schema["CustomerProfile"];
  registered?: boolean;
  incoming?: string;
  link?: AccessLink;
  message?: string;
  resume: (url: string) => void;
  issue: () => void;
  revoke: () => void;
  login: (email: string, password: string, register: boolean) => void;
  verify: (code?: string) => void;
  logout: () => void;
};
export function Access({
  busy,
  active,
  profile,
  registered,
  incoming,
  link,
  message,
  resume,
  issue,
  revoke,
  login,
  verify,
  logout,
}: AccessProps) {
  const [url, setUrl] = useState(incoming ?? "");
  useEffect(() => setUrl(incoming ?? ""), [incoming]);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [exit, allowExit] = useState(false);
  const register = mode === "register";
  return (
    <>
      {!!message && <Txt accessibilityLiveRegion="polite">{message}</Txt>}
      {(!registered || !!incoming) && (
        <Card title="Восстановить доступ">
          <Txt small muted>
            Вставьте одноразовую ссылку целиком. Она откроет все заявки гостя и
            заменит текущий сеанс.
          </Txt>
          <Field
            label="Защищённая ссылка"
            secureTextEntry
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect={false}
            value={url}
            onChangeText={setUrl}
          />
          <Button
            secondary={!url}
            label="Открыть по ссылке"
            disabled={busy || !url.trim()}
            onPress={() => resume(url.trim())}
          />
        </Card>
      )}
      {registered ? (
        <Card title="Личный кабинет">
          <Txt>{profile?.email || "Аккаунт клиента"}</Txt>
          {profile?.emailVerified ? (
            <Txt muted>Электронная почта подтверждена.</Txt>
          ) : (
            <>
              <Txt muted>
                Для оформления подтвердите почту. На стенде код остаётся в
                локальной почте.
              </Txt>
              <Field
                label="Код из письма"
                value={code}
                onChangeText={setCode}
                autoComplete="one-time-code"
              />
              <Button
                label="Подтвердить почту"
                disabled={busy || !code.trim()}
                onPress={() => verify(code.trim())}
              />
              <Button
                secondary
                label="Запросить код"
                disabled={busy}
                onPress={() => verify()}
              />
            </>
          )}
        </Card>
      ) : (
        <>
          {active && (
            <Card title="Ссылка для другого устройства">
              <Txt small muted>
                Даёт доступ ко всем вашим моделям, заявкам и адресам. Не
                передавайте другим людям. Сохраните перед выходом.
              </Txt>
              <Button
                secondary
                disabled={busy}
                label="Создать одноразовую ссылку"
                onPress={issue}
              />
              {link && (
                <>
                  <Txt selectable>{website + link.url}</Txt>
                  <Txt small muted>
                    Действует до {date(link.expiresAt)}. Выделите ссылку, чтобы
                    скопировать.
                  </Txt>
                </>
              )}
              <Button
                secondary
                disabled={busy}
                label="Отозвать все ссылки"
                onPress={revoke}
              />
            </Card>
          )}
          <Card title={register ? "Регистрация" : "Вход в аккаунт"}>
            {active && (
              <Txt small muted>
                {register
                  ? "Ваши заявки сохранятся в аккаунте. Ссылки гостя перестанут действовать."
                  : "При входе гостевые заявки останутся в отдельном сеансе. Сохраните ссылку для доступа к ним."}
              </Txt>
            )}
            <Field
              label="Почта аккаунта"
              value={email}
              autoComplete="email"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={setEmail}
            />
            <Field
              label="Пароль"
              value={password}
              secureTextEntry
              autoCapitalize="none"
              autoComplete={register ? "new-password" : "current-password"}
              onChangeText={setPassword}
              placeholder={register ? "От 8 символов" : undefined}
            />
            <Button
              secondary
              label={register ? "Создать аккаунт" : "Войти"}
              onPress={() => login(email.trim(), password, register)}
              disabled={
                busy ||
                !email.trim() ||
                !password ||
                (register && [...password].length < 8)
              }
            />
            <Button
              secondary
              label={register ? "Уже есть аккаунт" : "Зарегистрироваться"}
              onPress={() => {
                setMode(register ? "login" : "register");
                setPassword("");
              }}
              disabled={busy}
            />
          </Card>
        </>
      )}
      {active && (
        <Card>
          <Check
            checked={exit}
            label={
              registered
                ? "Завершить сеанс на этом устройстве"
                : "Для возврата мне понадобится сохранённая ссылка"
            }
            onChange={allowExit}
          />
          <Button
            secondary
            label="Выйти"
            disabled={!exit || busy}
            onPress={logout}
          />
        </Card>
      )}
    </>
  );
}
