import { useEffect, useState } from "react";
import { View } from "react-native";
import { ExternalLink, RefreshCw } from "lucide-react-native";
import { date, money, short, status } from "../../web/src/shared/core";
import type { Offer, Order } from "./api";
import { canCheckout, expired, orderForm, spoolIds, terms } from "./flow";
import { Button, Card, Check, Field, Row, Txt } from "./ui";
import { ModelView } from "./ModelView";

const support =
  process.env.EXPO_PUBLIC_SUPPORT || "Контакт мастерской пока не настроен";

function Prices({ total, shipAt }: { total: Offer["total"]; shipAt: string }) {
  const fmt = (n: number) => money(n, total.currency);
  return (
    <>
      <Row label="Печать" value={fmt(total.partyPrice)} />
      <Row label="Доставка" value={fmt(total.delivery)} />
      <Row label="Итого" strong value={fmt(total.grandTotal)} />
      <Row label="Передача перевозчику" value={date(shipAt)} />
      <Txt muted small>
        Срок в пути перевозчик уточнит отдельно.
      </Txt>
    </>
  );
}

export function OfferScreen({
  q,
  refresh,
  checkout,
  recalculate,
  goOrder,
  successor,
  busy,
  access,
}: {
  q: Offer;
  refresh: () => void;
  checkout: (ok: boolean) => void;
  recalculate: () => void;
  goOrder: (id: string) => void;
  successor: (id: string) => void;
  busy: boolean;
  access: () => void;
}) {
  const [approved, approve] = useState<string>();
  const snapshot = terms(q);
  const ok = approved === snapshot;
  const agree = (value: boolean) => approve(value ? snapshot : undefined);
  const [, setTime] = useState(Date.now);
  useEffect(() => {
    const ms = Date.parse(q.expiresAt) - Date.now();
    if (ms > 0) {
      const t = setTimeout(
        () => setTime(Date.now()),
        Math.min(ms + 20, 2147483647),
      );
      return () => clearTimeout(t);
    }
  }, [q.expiresAt]);
  const pending = ["pending_operator", "draft"].includes(q.state);
  const overdue =
    expired(q) &&
    !q.orderId &&
    ["accepted", "offered", "expired"].includes(q.state);
  const ams = new Set(q.request.parts.flatMap(spoolIds)).size > 1;
  const ready = canCheckout(q);
  const { previousTotal, previousExpiry } = q.plan;
  const who = orderForm(q.request);
  return (
    <>
      <Card title={overdue ? "Цена истекла" : status(q.state)}>
        <Txt muted>
          Расчёт {short(q.id)}
          {ams ? " · AMS" : ""}
        </Txt>
        {pending && (
          <Txt>
            Мастер проверит{" "}
            {ams ? "разметку и расход по цветам" : "параметры печати"} и
            подтвердит цену. На стенде уведомления остаются в локальной почте.
          </Txt>
        )}
        {overdue && (
          <Txt error>
            Запросите новый расчёт. Его нужно будет подтвердить ещё раз.
          </Txt>
        )}
        {!!q.plan.rejection && <Txt error>{q.plan.rejection}</Txt>}
        {!!q.plan.successor && (
          <Button
            label="Открыть новые условия"
            onPress={() => successor(q.plan.successor!)}
            disabled={busy}
          />
        )}
        {!!q.orderId && (
          <Button
            label="Открыть заказ"
            onPress={() => goOrder(q.orderId!)}
            disabled={busy}
          />
        )}
        <Button
          label="Обновить расчёт"
          secondary
          icon={RefreshCw}
          disabled={busy}
          onPress={refresh}
        />
      </Card>
      <ModelView
        geometry={q.geometry}
        sizes={q.request.parts}
        name={"Модель " + short(q.modelVersionId)}
      />
      <Card title="Состав партии">
        <Txt small muted>
          Версия модели · {q.modelVersionId}
        </Txt>
        <Txt small muted>
          Версия расчёта · {q.id}
        </Txt>
        {q.request.parts.map((part, i) => {
          const index =
            q.geometry?.parts?.findIndex((x) => x.partId === part.partId) ?? -1;
          return (
            <View key={part.partId} style={{ gap: 6 }}>
              <Row
                strong
                label={"Деталь " + (index < 0 ? i + 1 : index + 1)}
                value={part.quantity + " шт."}
              />
              {spoolIds(part).map((id, j) => {
                const src = j
                  ? q.geometry?.faceColors?.[j - 1]
                  : q.geometry?.parts?.[index]?.color;
                return (
                  <Row
                    key={id}
                    label={src ?? (j ? "Участок " + j : "Цвет")}
                    value={q.plan.colors?.[id] ?? "Цвет не закреплён"}
                  />
                );
              })}
            </View>
          );
        })}
        <Txt bold>Получатель и требования</Txt>
        <Txt>{q.request.email}</Txt>
        <Txt>{q.request.requirements || "Нет данных для доставки"}</Txt>
      </Card>
      <Card title={pending ? "Предварительная цена" : "Стоимость партии"}>
        <Prices total={q.total} shipAt={q.plan.shipAt} />
        <Row label="Цена до" value={date(q.expiresAt)} />
        {previousTotal && (
          <Txt small muted>
            Прежние условия · печать{" "}
            {money(previousTotal.partyPrice, previousTotal.currency)}, доставка{" "}
            {money(previousTotal.delivery, previousTotal.currency)}, всего{" "}
            {money(previousTotal.grandTotal, previousTotal.currency)}
            {previousExpiry ? " до " + date(previousExpiry) : ""}
          </Txt>
        )}
        {ready ? (
          <>
            <Txt small muted>
              Получатель · {who.fullName}. Для изменения адреса или параметров
              запросите новый расчёт.
            </Txt>
            <Check
              label="Подтверждаю версию, размеры, цвета, состав, адрес, цену и сроки"
              checked={ok}
              onChange={agree}
              disabled={busy}
            />
            <Button
              label="Оформить заказ"
              onPress={() => {
                agree(false);
                checkout(ok);
              }}
              disabled={!ok || busy}
            />
          </>
        ) : (
          !q.orderId &&
          !pending &&
          !overdue &&
          ["accepted", "offered"].includes(q.state) && (
            <Txt error>
              Не хватает подтверждённых данных. Проверьте адрес, версию и цвета,
              затем запросите расчёт заново.
            </Txt>
          )
        )}
        {!!q.modelId && !q.orderId && (
          <Button
            secondary={!overdue}
            label={overdue ? "Запросить новый расчёт" : "Изменить заявку"}
            onPress={recalculate}
            disabled={busy}
          />
        )}
      </Card>
      <Button
        secondary
        label="Доступ и мои заявки"
        onPress={access}
        disabled={busy}
      />
    </>
  );
}

export function OrderScreen({
  order: o,
  pay,
  refresh,
  cancel,
  composition,
  busy,
  access,
}: {
  order: Order;
  pay: () => void;
  refresh: () => void;
  cancel: (reason: string) => void;
  composition: () => void;
  busy: boolean;
  access: () => void;
}) {
  const [reason, write] = useState("");
  const [confirm, setConfirm] = useState(false);
  const pending =
    o.state === "awaiting_payment" && o.paymentState === "pending";
  return (
    <>
      <Card title={status(o.state)}>
        <Txt muted>Заказ {short(o.id)}</Txt>
        <Row label="Оплата" value={status(o.paymentState)} />
        {!!o.refunded && (
          <Row label="Возвращено" value={money(o.refunded, o.total.currency)} />
        )}
        {!!o.trackingNumber && (
          <>
            <Row label="Перевозчик" value={o.carrier || "Уточняется"} />
            <Row strong label="Трек-номер" value={o.trackingNumber} />
            <Txt small muted>
              Выделите трек-номер, чтобы скопировать его.
            </Txt>
          </>
        )}
        {pending && (
          <>
            <Txt>
              Тестовая оплата откроется в браузере. Деньги не списываются.
              Вернитесь в приложение после подтверждения или отмены.
            </Txt>
            <Button
              label="Перейти к тестовой оплате"
              icon={ExternalLink}
              onPress={pay}
              disabled={busy || !o.paymentUrl}
            />
          </>
        )}
        {o.state === "manual_review" && (
          <Txt>Мастерская проверяет платёж. Не оплачивайте заказ повторно.</Txt>
        )}
        <Button
          secondary
          icon={RefreshCw}
          label={pending ? "Проверить оплату" : "Обновить статус"}
          onPress={refresh}
          disabled={busy}
        />
        <Button
          secondary
          label="Доступ и мои заявки"
          onPress={access}
          disabled={busy}
        />
      </Card>
      <Card title="Доставка">
        <Prices total={o.total} shipAt={o.shipAt} />
        <Txt>
          {o.recipient} · {o.email}
        </Txt>
        <Txt>{o.deliveryAddress}</Txt>
        <Button
          secondary
          label="Посмотреть состав заказа"
          onPress={composition}
          disabled={busy}
        />
      </Card>
      <Card title="История заказа">
        {o.history?.length ? (
          o.history.map((x, i) => (
            <Row key={i} label={status(x.state)} value={date(x.at)} />
          ))
        ) : (
          <Txt muted>История пока пуста.</Txt>
        )}
        <Txt muted small>
          Поддержка · {support}
        </Txt>
      </Card>
      {["awaiting_payment", "queued"].includes(o.state) && (
        <Card title="Отмена">
          <Field
            label="Причина отмены"
            value={reason}
            onChangeText={(v) => {
              write(v);
              setConfirm(false);
            }}
            maxLength={300}
          />
          <Check
            label="Подтверждаю отмену заказа и освобождение резерва"
            checked={confirm}
            onChange={setConfirm}
          />
          <Button
            secondary
            label="Отменить заказ"
            disabled={busy || !confirm || !reason.trim()}
            onPress={() => {
              setConfirm(false);
              cancel(reason.trim());
            }}
          />
        </Card>
      )}
    </>
  );
}
