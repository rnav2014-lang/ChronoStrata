import { useId, useState } from "react";
import { Image, Pressable, View } from "react-native";
import Svg, { Circle, Defs, Pattern, Rect } from "react-native-svg";
import type { components } from "../../../packages/api-client";
import { Check, Txt, useColors } from "./ui";

type S = components["schemas"];

// The geometry worker projects the entire original mesh to three grayscale PNGs.
const projections = [
  { label: "Сверху", axes: "XY" },
  { label: "Спереди", axes: "XZ" },
  { label: "Сбоку", axes: "YZ" },
];
const warnings: Record<string, string> = {
  stl_assumed_mm:
    "В STL нет единиц измерения. Проверьте масштаб в миллиметрах.",
  invalid_unsupported_or_over_limit:
    "Файл повреждён, превышает лимит или содержит неподдерживаемую разметку. Выберите другой файл.",
  binary_stl_triangle_limit:
    "В STL больше 500 000 треугольников. Упростите модель и загрузите её заново.",
  worker_exhausted:
    "Серверу не удалось проверить модель. Загрузите файл ещё раз.",
};

function Projection({ views }: { views: string[] }) {
  const c = useColors();
  const pattern = "dots" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const [index, select] = useState(0);
  const [failed, setFailed] = useState<string>();
  const active = views[index] ? index : 0;
  const image = views[active];
  const { label, axes } = projections[active];
  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: c.stage,
        gap: 14,
        padding: 14,
      }}
    >
      <Svg
        width="100%"
        height="100%"
        style={{ position: "absolute", top: 0, left: 0 }}
      >
        <Defs>
          <Pattern
            id={pattern}
            patternUnits="userSpaceOnUse"
            width={19}
            height={19}
          >
            <Circle cx={9} cy={9} r={0.9} fill={c.border} />
          </Pattern>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${pattern})`} />
      </Svg>
      {failed === image ? (
        <Txt error>Не удалось открыть ракурс.</Txt>
      ) : (
        <Image
          source={{ uri: "data:image/png;base64," + image }}
          accessible
          accessibilityLabel={`Контур исходной модели. ${label}, оси ${axes}`}
          onError={() => setFailed(image)}
          resizeMode="contain"
          style={{
            width: "100%",
            maxWidth: 228,
            aspectRatio: 1,
            borderRadius: 12,
            boxShadow: "0 6px 12px rgba(0,0,0,0.18)",
          }}
        />
      )}
      <View
        style={{
          flexDirection: "row",
          width: "100%",
          maxWidth: 350,
          borderRadius: 12,
          borderColor: c.border,
          borderWidth: 1,
          padding: 3,
          backgroundColor: c.tool,
        }}
      >
        {projections.slice(0, views.length).map(({ label, axes }, i) => (
          <Pressable
            key={axes}
            accessibilityRole="button"
            accessibilityLabel={label}
            aria-selected={active === i}
            onPress={() => select(i)}
            style={({ pressed }) => ({
              flex: 1,
              alignItems: "center",
              paddingVertical: 4,
              borderRadius: 9,
              backgroundColor: i === active ? c.accent : "transparent",
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Txt
              bold
              small
              selectable={false}
              style={{
                textAlign: "center",
                color: active === i ? c.onAccent : c.text,
              }}
            >
              {label}
            </Txt>
            <Txt
              small
              selectable={false}
              style={{ color: active === i ? c.onAccent : c.muted }}
            >
              {axes}
            </Txt>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function OriginalColor({ color }: { color: string }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View
        style={{
          width: 16,
          height: 16,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: c.border,
          backgroundColor: color.slice(0, 7),
        }}
      />
      <Txt small muted>
        {color}
      </Txt>
    </View>
  );
}

export function ModelView({
  geometry,
  name,
  sizes,
  checked,
  onChange,
}: {
  geometry?: S["Geometry"];
  name?: string;
  sizes?: S["QuotePart"][];
  checked?: boolean;
  onChange?: (value: boolean) => void;
}) {
  const c = useColors();
  const { parts, views, faceColors } = geometry ?? {};
  return (
    <View
      style={{
        borderRadius: 16,
        borderWidth: 1,
        borderColor: c.line,
        backgroundColor: c.panel,
        overflow: "hidden",
      }}
    >
      {!!name && (
        <Txt bold numberOfLines={2} style={{ padding: 14 }}>
          {name}
        </Txt>
      )}
      {!!views?.length && <Projection key={parts?.[0]?.partId} views={views} />}
      <View
        style={{ padding: 14, gap: 10, borderTopWidth: 1, borderColor: c.line }}
      >
        {!views?.length && (
          <Txt muted>
            {geometry ? "Ракурсы недоступны." : "Ожидаем ракурсы от сервера."}
          </Txt>
        )}
        {!!views?.length && (
          <Txt muted small>
            На ракурсах видны все детали исходного файла без цветов печати.
          </Txt>
        )}
        {parts?.map(({ partId, sizeMm, color }, i) => {
          const item = sizes?.find((p) => p.partId === partId);
          if (sizes && !item) return null;
          const size = (item?.sizeMm ?? sizeMm)
            .map((mm) => mm.toLocaleString("ru", { maximumFractionDigits: 3 }))
            .join(" × ");
          return (
            <View
              key={partId}
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                justifyContent: "space-between",
                gap: 6,
              }}
            >
              <Txt bold>
                {parts.length > 1 ? `Деталь ${i + 1} · ` : ""}
                {size} мм
              </Txt>
              {!!color && <OriginalColor color={color} />}
            </View>
          );
        })}
        {!!faceColors?.length && (
          <>
            <Txt muted small>
              Дополнительные цвета в файле
            </Txt>
            <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
              {faceColors.map((color) => (
                <OriginalColor key={color} color={color} />
              ))}
            </View>
          </>
        )}
        {geometry?.warnings?.map((code) => (
          <Txt key={code} small error={code !== "stl_assumed_mm"}>
            {warnings[code] ?? code}
          </Txt>
        ))}
        {onChange && (
          <Check
            label="Размеры верны"
            checked={!!checked}
            disabled={!parts?.length || !views?.length || sizes?.length === 0}
            onChange={onChange}
          />
        )}
      </View>
    </View>
  );
}
