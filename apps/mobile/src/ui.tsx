import { LinearGradient } from "expo-linear-gradient";
import {
  ArrowLeft,
  Check as Tick,
  Moon,
  Package,
  Sun,
  type LucideIcon,
} from "lucide-react-native";
import {
  createContext,
  Fragment,
  use,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
  type TextInputProps,
  type TextProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const palettes = {
  dark: {
    bg: "#0e171d",
    panel: "#18252e",
    tool: "#24343f",
    stage: "#13212a",
    text: "#f3f6f8",
    muted: "#b0bfc8",
    line: "#30414b",
    border: "#465b69",
    accent: "#ff7138",
    onAccent: "#1a100b",
    error: "#ff9984",
    focus: "#ffb28c",
  },
  light: {
    bg: "#ffffff",
    panel: "#ffffff",
    tool: "#ffffff",
    stage: "#f2f4f6",
    text: "#1b1d21",
    muted: "#626874",
    line: "#e3e5e9",
    border: "#ccd0d7",
    accent: "#fa581c",
    onAccent: "#ffffff",
    error: "#b83113",
    focus: "#b43b0d",
  },
};
export type Theme = keyof typeof palettes;
const Colors = createContext(palettes.dark);
export const useColors = () => use(Colors);

const heading = { fontFamily: "Manrope_800ExtraBold", letterSpacing: -0.8 };
const horizontal = { flexDirection: "row", alignItems: "center" } as const;
const rounded = {
  borderCurve: "continuous",
  borderRadius: 11,
  borderWidth: 1,
} as const;

export function Txt({
  muted,
  small,
  bold,
  error,
  style,
  ...props
}: TextProps & {
  muted?: boolean;
  small?: boolean;
  bold?: boolean;
  error?: boolean;
}) {
  const c = useColors();
  return (
    <Text
      selectable
      accessibilityRole={error ? "alert" : undefined}
      {...props}
      style={[
        {
          fontFamily: bold ? "Manrope_700Bold" : "Manrope_500Medium",
          color: error ? c.error : muted ? c.muted : c.text,
          fontSize: small ? 13 : 15,
          lineHeight: small ? 19 : 22,
          flexShrink: 1,
          fontVariant: ["tabular-nums"],
        },
        style,
      ]}
    />
  );
}

type ShellProps = {
  children: ReactNode;
  title: string;
  theme: Theme;
  onTheme: () => void;
  onOrders?: () => void;
  onHome?: () => void;
  onBack?: () => void;
  onRetry?: () => void;
  screenKey?: string;
  step?: number;
  busy?: boolean;
  error?: string;
};

function Header({ theme, onTheme, onHome, onOrders, busy }: ShellProps) {
  const insets = useSafeAreaInsets();
  const Icon = theme === "dark" ? Sun : Moon;
  return (
    <LinearGradient
      colors={["#1e2b31", "#243137", "#19262e", "#0e191f"]}
      locations={[0, 0.26, 0.73, 1]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{
        paddingTop: insets.top,
        borderBottomWidth: 1,
        borderColor: "#ffffff24",
      }}
    >
      <View
        style={{
          ...horizontal,
          minHeight: 68,
          paddingHorizontal: 16 + Math.max(insets.left, insets.right),
          width: "100%",
          maxWidth: 660,
          alignSelf: "center",
          gap: 5,
        }}
      >
        <Pressable
          disabled={!onHome}
          onPress={onHome}
          accessibilityRole={onHome ? "button" : "text"}
          accessibilityLabel={
            onHome ? "ChronoStrata, новый заказ" : "ChronoStrata"
          }
          style={({ pressed }) => [
            { ...horizontal, gap: 8, minHeight: 44, flexShrink: 1 },
            pressed && { opacity: 0.7 },
          ]}
        >
          <Image
            source={require("../assets/logo.png")}
            style={{ width: 32, height: 32 }}
          />
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.1}
            style={{ ...heading, color: "#fff", fontSize: 21, flexShrink: 1 }}
          >
            ChronoStrata
          </Text>
        </Pressable>
        <View style={{ flex: 1 }} />
        {busy && !onOrders && (
          <ActivityIndicator
            accessibilityLabel="Загрузка"
            color="#ffb28c"
            size="small"
          />
        )}
        <Pressable
          onPress={onTheme}
          accessibilityRole="button"
          accessibilityLabel={
            theme === "dark" ? "Включить светлую тему" : "Включить тёмную тему"
          }
          style={({ pressed }) => ({ padding: 12, opacity: pressed ? 0.6 : 1 })}
        >
          <Icon size={20} color="#fff" />
        </Pressable>
        {onOrders && (
          <Pressable
            onPress={onOrders}
            disabled={busy}
            aria-busy={busy}
            accessibilityRole="button"
            accessibilityLabel={busy ? "Загрузка" : "Мои заявки"}
            style={({ pressed }) => ({
              ...rounded,
              borderColor: "#ffffff66",
              padding: 11,
              backgroundColor: pressed ? "#ffffff28" : "#ffffff0a",
            })}
          >
            {busy ? (
              <ActivityIndicator color="#ffb28c" size="small" />
            ) : (
              <Package size={20} color="#fff" />
            )}
          </Pressable>
        )}
      </View>
    </LinearGradient>
  );
}

function Steps({ step }: { step: number }) {
  const c = useColors();
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 355;
  return (
    <View style={{ ...horizontal, gap: compact ? 4 : 7 }}>
      {["Модель", "Параметры", "Заявка"].map((label, i) => {
        const done = i + 1 < step;
        const current = i + 1 === step;
        return (
          <Fragment key={label}>
            {i > 0 && (
              <View style={{ flex: 1, height: 1, backgroundColor: c.border }} />
            )}
            <View
              accessible
              accessibilityLabel={
                label + (current ? ", текущий шаг" : done ? ", пройдено" : "")
              }
              style={{ ...horizontal, gap: 4, flexShrink: 1 }}
            >
              <View
                style={{
                  width: 23,
                  height: 23,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 12,
                  backgroundColor: current ? c.accent : done ? c.text : c.line,
                }}
              >
                {done ? (
                  <Tick color={c.bg} size={16} />
                ) : (
                  <Txt
                    small
                    bold
                    selectable={false}
                    maxFontSizeMultiplier={1.1}
                    style={{ color: current ? c.onAccent : c.text }}
                  >
                    {i + 1}
                  </Txt>
                )}
              </View>
              <Txt
                small
                bold
                muted={!current && !done}
                selectable={false}
                style={{ fontSize: compact ? 12 : 13 }}
              >
                {label}
              </Txt>
            </View>
          </Fragment>
        );
      })}
    </View>
  );
}

export function Shell(props: ShellProps) {
  const {
    theme,
    children,
    title,
    step,
    screenKey,
    error,
    busy,
    onRetry,
    onBack,
  } = props;
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [screenKey]);
  useEffect(() => {
    if (error) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [error]);

  return (
    <Colors.Provider value={palettes[theme]}>
      <View style={{ flex: 1, backgroundColor: palettes[theme].bg }}>
        <StatusBar barStyle="light-content" />
        <Header {...props} />
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={{
            width: "100%",
            maxWidth: 660,
            alignSelf: "center",
            gap: 16,
            paddingTop: 20,
            paddingBottom: insets.bottom + 28,
            paddingHorizontal: 16 + Math.max(insets.left, insets.right),
          }}
        >
          <View style={horizontal}>
            {onBack && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Назад"
                onPress={onBack}
                style={({ pressed }) => ({
                  padding: 11,
                  marginLeft: -11,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <ArrowLeft color={palettes[theme].text} size={22} />
              </Pressable>
            )}
            <Txt
              accessibilityRole="header"
              style={{ ...heading, fontSize: 28, lineHeight: 35 }}
            >
              {title}
            </Txt>
          </View>
          {step != null && <Steps step={step} />}
          {!!error && (
            <Card>
              <Txt error>{error}</Txt>
              {onRetry && (
                <Button
                  secondary
                  disabled={busy}
                  label="Повторить"
                  onPress={onRetry}
                />
              )}
            </Card>
          )}
          {children}
        </ScrollView>
      </View>
    </Colors.Provider>
  );
}

export function Card({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  const c = useColors();
  return (
    <View
      style={{
        ...rounded,
        borderRadius: 16,
        backgroundColor: c.panel,
        borderColor: c.line,
        padding: 16,
        gap: 14,
        boxShadow: "0 4px 16px rgba(0,0,0,0.04)",
      }}
    >
      {!!title && (
        <Txt
          accessibilityRole="header"
          style={{ ...heading, fontSize: 22, lineHeight: 28 }}
        >
          {title}
        </Txt>
      )}
      {children}
    </View>
  );
}

type Action = { label: string; onPress: () => void; disabled?: boolean };

export function Button({
  label,
  onPress,
  secondary,
  disabled,
  icon: Icon,
}: Action & {
  secondary?: boolean;
  icon?: LucideIcon;
}) {
  const c = useColors();
  const color = secondary ? c.text : c.onAccent;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        ...horizontal,
        ...rounded,
        minHeight: secondary ? 46 : 54,
        gap: 9,
        justifyContent: "center",
        padding: 10,
        backgroundColor: secondary ? c.tool : c.accent,
        borderColor: secondary ? c.border : c.accent,
        opacity: disabled ? 0.5 : pressed ? 0.78 : 1,
      })}
    >
      {Icon && <Icon size={20} color={color} />}
      <Txt
        bold
        selectable={false}
        style={{ color, textAlign: "center", fontSize: secondary ? 15 : 17 }}
      >
        {label}
      </Txt>
    </Pressable>
  );
}

export function Check({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="checkbox"
      aria-checked={checked}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={({ pressed }) => ({
        ...horizontal,
        gap: 9,
        minHeight: 44,
        opacity: disabled ? 0.55 : pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{
          ...rounded,
          width: 22,
          height: 22,
          borderRadius: 6,
          justifyContent: "center",
          alignItems: "center",
          borderColor: checked ? c.accent : c.muted,
          backgroundColor: checked ? c.accent : c.panel,
        }}
      >
        {checked && <Tick size={17} color={c.onAccent} strokeWidth={3} />}
      </View>
      <Txt selectable={false} bold small>
        {label}
      </Txt>
    </Pressable>
  );
}

export function Field({
  label,
  error,
  style,
  onFocus,
  onBlur,
  ...input
}: TextInputProps & {
  label: string;
  error?: string;
}) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt bold>{label}</Txt>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error}
        placeholderTextColor={c.muted}
        keyboardAppearance={c === palettes.dark ? "dark" : "light"}
        {...input}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[
          {
            ...rounded,
            fontFamily: "Manrope_500Medium",
            fontSize: 16,
            color: c.text,
            backgroundColor: c.tool,
            borderColor: error ? c.error : focused ? c.focus : c.border,
            minHeight: input.multiline ? 92 : 48,
            textAlignVertical: input.multiline ? "top" : "center",
            paddingHorizontal: 12,
            paddingVertical: 11,
            opacity: input.editable === false ? 0.65 : 1,
          },
          style,
        ]}
      />
      {!!error && (
        <Txt small error>
          {error}
        </Txt>
      )}
    </View>
  );
}

export function Row({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <View
      style={{
        ...horizontal,
        flexWrap: "wrap",
        justifyContent: "space-between",
        gap: 6,
      }}
    >
      <Txt muted={!strong} bold={strong}>
        {label}
      </Txt>
      <Txt
        bold
        style={{ maxWidth: "100%", marginLeft: "auto", textAlign: "right" }}
      >
        {value}
      </Txt>
    </View>
  );
}

export function Swatch({
  label,
  color,
  selected,
  onPress,
  disabled,
}: Action & {
  color: string;
  selected: boolean;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={selected}
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 22,
        borderWidth: 2,
        padding: 3,
        borderColor: selected ? c.accent : "transparent",
        opacity: disabled ? 0.55 : pressed ? 0.75 : 1,
      })}
    >
      <View
        style={{
          flex: 1,
          borderRadius: 20,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: 1,
          borderColor: c.border,
          backgroundColor: color,
        }}
      >
        {selected && (
          <View
            style={{
              borderRadius: 10,
              backgroundColor: "#101820b0",
              padding: 2,
            }}
          >
            <Tick size={15} strokeWidth={3} color="#fff" />
          </View>
        )}
      </View>
    </Pressable>
  );
}
