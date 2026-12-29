import { useState } from "react";
import { Pressable, View, type TextInputProps } from "react-native";
import { ArrowRight, Box, FileUp, Minus, Plus } from "lucide-react-native";
import { status } from "../../web/src/shared/core";
import { postalRegion } from "../../web/src/shared/postal";
import { ModelView } from "./ModelView";
import { Card, Txt, Button, Row, Swatch, Field, Check, useColors } from "./ui";
import type { Model, Catalog, QuoteRequest, Schema } from "./api";
import {
  colorOptions,
  prepareParts,
  spoolIds,
  tint,
  validateForm,
  validateParts,
  orderForm,
  type Form,
  type Part,
} from "./flow";

export function Upload({
  onPick,
  onAccess,
  busy,
  limit,
}: {
  onPick: () => void;
  onAccess: () => void;
  busy: boolean;
  limit: number;
}) {
  const c = useColors();
  return (
    <>
      <Card>
        <View
          style={{
            alignItems: "center",
            paddingVertical: 20,
            gap: 14,
            borderRadius: 12,
            borderColor: c.border,
            borderWidth: 1,
            borderStyle: "dashed",
            backgroundColor: c.stage,
          }}
        >
          <Box size={58} strokeWidth={1.3} color={c.accent} />
          <Txt bold>Файл для 3D-печати</Txt>
          <Txt muted>
            STL или 3MF · до {(limit / 1048576).toLocaleString("ru")} МиБ
          </Txt>
        </View>
        <Txt>
          После загрузки проверьте ракурсы и размеры детали. Для печати в
          несколько цветов подготовьте 3MF с разметкой.
        </Txt>
        <Button
          icon={FileUp}
          label="Загрузить модель"
          onPress={onPick}
          disabled={busy}
        />
        <Txt muted small>
          Файл отправится на сервер мастерской. Используйте только тестовые
          модели и данные.
        </Txt>
      </Card>
      <Card title="Уже есть заявка?">
        <Txt muted>
          Откройте историю заказов или восстановите доступ по одноразовой
          ссылке.
        </Txt>
        <Button
          secondary
          label="Открыть мои заявки"
          onPress={onAccess}
          disabled={busy}
        />
      </Card>
    </>
  );
}

export function startDraft(
  model: Model,
  catalog: Catalog,
  request?: QuoteRequest,
  profile?: Schema["CustomerProfile"],
) {
  const same = request?.modelVersionId === model.versionId;
  const parts = prepareParts(model, catalog, same ? request : undefined);
  return {
    model,
    catalog,
    parts,
    form: orderForm(request, profile),
    dimensions: false,
    colors: false,
    excluded: same
      ? parts
          .filter((p) => !request?.parts.some((x) => x.partId === p.partId))
          .map((p) => p.partId)
      : ([] as string[]),
  };
}
export type Draft = ReturnType<typeof startDraft>;
export const selectedParts = (d: Draft) =>
  d.parts.filter((p) => !d.excluded.includes(p.partId));

function Quantity({
  value,
  onChange,
}: {
  value: number;
  onChange: (n: number) => void;
}) {
  const c = useColors();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        flexWrap: "wrap",
        justifyContent: "space-between",
      }}
    >
      <Txt bold>Количество</Txt>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          borderWidth: 1,
          borderColor: c.border,
          borderRadius: 11,
          backgroundColor: c.tool,
        }}
      >
        {[-1, 1].map((n) => {
          const Icon = n === 1 ? Plus : Minus;
          const disabled = value + n < 1 || value + n > 100;
          return (
            <View
              key={n}
              style={{ flexDirection: "row", alignItems: "center" }}
            >
              {n === 1 && (
                <Txt bold style={{ minWidth: 42, textAlign: "center" }}>
                  {value}
                </Txt>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  n === 1 ? "Увеличить количество" : "Уменьшить количество"
                }
                disabled={disabled}
                accessibilityState={{ disabled }}
                onPress={() => onChange(value + n)}
                style={{ padding: 13, opacity: disabled ? 0.35 : 1 }}
              >
                <Icon size={18} color={c.text} />
              </Pressable>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function Parameters({
  draft,
  patch,
}: {
  draft: Draft;
  patch: (d: Partial<Draft>) => void;
}) {
  const { model, catalog, parts, excluded } = draft;
  const spools = catalog.spools ?? [];
  const material =
    spools.find((s) => s.id === parts[0]?.spoolId)?.material ??
    spools[0]?.material;
  const description = catalog.materials?.find(
    (m) => m.name === material,
  )?.description;

  const change = (i: number, next: Partial<Part>) =>
    patch({
      parts: parts.map((x, index) => (index === i ? { ...x, ...next } : x)),
      colors: false,
    });
  const choose = (i: number, slot: number, id: string) => {
    const paint = parts[i].paint;
    if (!slot) change(i, { spoolId: id });
    else if (paint)
      change(i, {
        paint: {
          ...paint,
          spools: paint.spools.map((s, j) => (j === slot - 1 ? id : s)),
        },
      });
  };
  return (
    <>
      <Card title="Параметры печати">
        <Row label="Материал" value={material || "Нет в наличии"} />
        {!!description && (
          <Txt small muted>
            {description}
          </Txt>
        )}
        {[...new Set(spools.map((s) => s.material))]
          .filter((m) => m !== material)
          .map((m) => (
            <Button
              key={m}
              secondary
              label={"Выбрать " + m}
              onPress={() => {
                const next = prepareParts(model, catalog, undefined, m);
                const available = colorOptions(spools, m);
                for (const [i, old] of parts.entries()) {
                  if (old.paint && !next[i].paint) {
                    const more = available.filter(
                      (s) => s.id !== next[i].spoolId,
                    );
                    next[i].paint = {
                      faces: old.paint.faces,
                      spools: old.paint.spools.map((_, j) => more[j]?.id ?? ""),
                    };
                  }
                }
                patch({
                  parts: next.map((p, i) => ({
                    ...p,
                    quantity: parts[i].quantity,
                    sizeMm: parts[i].sizeMm,
                  })),
                  colors: false,
                });
              }}
            />
          ))}
        <Txt small muted>
          Образцы показывают ориентировочный оттенок. Сверьте названия цветов
          перед отправкой.
        </Txt>
      </Card>
      {parts.map((p, i) => {
        const part = model.geometry?.parts?.[i];
        const selected = !excluded.includes(p.partId);
        return (
          <Card key={p.partId}>
            {parts.length > 1 && (
              <Check
                label={"Деталь " + (i + 1)}
                checked={selected}
                onChange={(yes) =>
                  patch({
                    excluded: yes
                      ? excluded.filter((x) => x !== p.partId)
                      : [...excluded, p.partId],
                    colors: false,
                    dimensions: false,
                  })
                }
              />
            )}
            {selected && (
              <>
                {spoolIds(p).map((id, slot) => {
                  const choices = colorOptions(spools, material, id);
                  const source = slot
                    ? model.geometry?.faceColors?.[slot - 1]
                    : part?.color;
                  return (
                    <View key={slot} style={{ gap: 8 }}>
                      <Row
                        label={
                          source
                            ? "В файле " + source
                            : slot
                              ? "Участок " + slot
                              : "Цвет"
                        }
                        value={
                          choices.find((s) => s.id === id)?.color ??
                          "Выберите цвет"
                        }
                      />
                      <View
                        accessibilityRole="radiogroup"
                        style={{
                          flexDirection: "row",
                          flexWrap: "wrap",
                          rowGap: 4,
                        }}
                      >
                        {choices.map((s) => (
                          <Swatch
                            key={s.id}
                            label={s.color}
                            color={tint(s.color)}
                            selected={id === s.id}
                            onPress={() => choose(i, slot, s.id)}
                          />
                        ))}
                      </View>
                    </View>
                  );
                })}
                <Quantity
                  value={p.quantity}
                  onChange={(quantity) => change(i, { quantity })}
                />
              </>
            )}
          </Card>
        );
      })}
    </>
  );
}
const fields: [Exclude<keyof Form, "consent">, string, TextInputProps][] = [
  ["fullName", "ФИО получателя", { autoComplete: "name" }],
  [
    "email",
    "Электронная почта",
    {
      autoComplete: "email",
      keyboardType: "email-address",
      autoCapitalize: "none",
      autoCorrect: false,
    },
  ],
  [
    "phone",
    "Телефон",
    {
      autoComplete: "tel",
      keyboardType: "phone-pad",
      placeholder: "+7 900 123-45-67",
    },
  ],
  [
    "postalCode",
    "Почтовый индекс",
    { autoComplete: "postal-code", keyboardType: "number-pad", maxLength: 6 },
  ],
  ["city", "Город или населённый пункт", {}],
  ["street", "Улица", { autoComplete: "address-line1" }],
  ["house", "Дом и корпус", {}],
  ["flat", "Квартира или офис (если есть)", {}],
  [
    "deadline",
    "Желаемая дата (необязательно)",
    { placeholder: "ГГГГ-ММ-ДД", maxLength: 10 },
  ],
  [
    "comment",
    "Комментарий мастеру (необязательно)",
    {
      multiline: true,
      maxLength: 1200,
      placeholder: "Назначение, допуски или требования к цвету",
    },
  ],
];
function Recipient({
  form,
  onChange,
  onSend,
  busy,
}: {
  form: Form;
  onChange: (f: Form) => void;
  onSend: () => void;
  busy: boolean;
}) {
  const [validate, setValidate] = useState(false);
  const errors = validateForm(form);
  const region = postalRegion(form.postalCode);
  const group = (start: number, end: number) =>
    fields.slice(start, end).map(([key, label, props]) => (
      <View key={key} style={{ gap: 4 }}>
        <Field
          label={label}
          maxLength={254}
          {...props}
          value={form[key]}
          editable={!busy}
          onChangeText={(value) =>
            onChange({ ...form, [key]: value, consent: false })
          }
          error={validate ? errors[key] : undefined}
        />
        {key === "postalCode" && !!region && (
          <Txt small muted>
            {region}
          </Txt>
        )}
      </View>
    ));
  return (
    <>
      <Card title="Получатель">{group(0, 3)}</Card>
      <Card title="Доставка по России">{group(3, 8)}</Card>
      <Card title="Пожелания">
        {group(8, 10)}
        <Txt small muted>
          Мастерская использует контакты и адрес для расчёта, связи и доставки.
          На стенде вводите вымышленные данные.
        </Txt>
        <Check
          label="Согласен на обработку персональных данных"
          checked={form.consent}
          onChange={(consent) => onChange({ ...form, consent })}
          disabled={busy}
        />
        {validate && !!Object.keys(errors).length && (
          <Txt error>{errors.consent ?? "Исправьте отмеченные поля выше."}</Txt>
        )}
        <Button
          label="Отправить заявку"
          onPress={() => {
            setValidate(true);
            if (!Object.keys(errors).length) onSend();
          }}
          disabled={busy}
        />
      </Card>
    </>
  );
}

export function Wizard({
  draft,
  patch,
  step,
  busy,
  next,
  pick,
  reload,
}: {
  draft: Draft;
  patch: (d: Partial<Draft>) => void;
  step: number;
  busy: boolean;
  next: () => void;
  pick: () => void;
  reload: () => void;
}) {
  const { model, form, catalog, dimensions, colors } = draft;
  const parts = selectedParts(draft);
  const issue = validateParts(parts, model, catalog);
  const ready =
    model.state === "ready" || model.state === "awaiting_confirmation";
  if (step === 3)
    return (
      <>
        <Card title="Состав заявки">
          {parts.map((p) => (
            <Row
              key={p.partId}
              label={p.quantity + " шт."}
              value={spoolIds(p)
                .map((id) => {
                  const s = catalog.spools.find((x) => x.id === id);
                  return s?.material + " · " + s?.color;
                })
                .join(", ")}
            />
          ))}
          <Txt small muted>
            Стоимость и срок подтвердит мастер. Итоговую версию вы проверите до
            оплаты.
          </Txt>
        </Card>
        <Recipient
          form={form}
          onChange={(form) => patch({ form })}
          busy={busy}
          onSend={next}
        />
      </>
    );
  return (
    <>
      <ModelView
        geometry={model.geometry}
        sizes={parts}
        name={model.fileName || "Модель " + model.id.slice(0, 8)}
        checked={dimensions}
        onChange={ready ? (value) => patch({ dimensions: value }) : undefined}
      />
      {!ready ? (
        <Card title={status(model.state)}>
          <Txt muted>
            {model.state === "rejected"
              ? "Проверьте целостность файла и поддержку разметки 3MF. Заказ недоступен."
              : "После проверки здесь появятся размеры и ракурсы."}
          </Txt>
          <Button
            secondary
            disabled={busy}
            label="Обновить состояние"
            onPress={reload}
          />
        </Card>
      ) : (
        <>
          <Parameters draft={draft} patch={patch} />
          <Card>
            {issue ? (
              <Txt error>{issue}</Txt>
            ) : (
              <>
                {new Set(parts.flatMap(spoolIds)).size > 1 && (
                  <Txt muted>
                    Печать с AMS. Мастер проверит разметку и расход по каждой
                    катушке.
                  </Txt>
                )}
                <Check
                  label="Подтверждаю материал, цвета и количество"
                  checked={colors}
                  onChange={(colors) => patch({ colors })}
                />
              </>
            )}
            {!dimensions && (
              <Txt small muted>
                Сверьте размеры в миллиметрах под ракурсами.
              </Txt>
            )}
            <Button
              icon={ArrowRight}
              label="Указать получателя"
              disabled={busy || !!issue || !dimensions || !colors}
              onPress={next}
            />
            {issue !== "" && (
              <Button
                secondary
                disabled={busy}
                label="Обновить каталог"
                onPress={reload}
              />
            )}
          </Card>
        </>
      )}
      <Button
        secondary
        icon={FileUp}
        disabled={busy}
        label="Загрузить другую модель"
        onPress={pick}
      />
    </>
  );
}
