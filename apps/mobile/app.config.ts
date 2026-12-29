import type { ExpoConfig } from "expo/config";

// The checked-in API only serves commerce with PILOT_MODE=test.
export default function config(): ExpoConfig {
  const target = process.env.EAS_BUILD_PROFILE || process.env.MOBILE_TARGET;
  if (target === "production") {
    throw new Error(
      "Сборка для магазинов заблокирована до подключения и проверки рабочей оплаты на шаге 13.",
    );
  }
  const projectId = process.env.EAS_PROJECT_ID;
  const bundleIdentifier = process.env.IOS_BUNDLE_IDENTIFIER;
  const packageName = process.env.ANDROID_PACKAGE;
  const api = new URL(
    process.env.EXPO_PUBLIC_API_ORIGIN || "http://127.0.0.1:58080",
  );
  const web = new URL(
    process.env.EXPO_PUBLIC_WEB_ORIGIN || "http://127.0.0.1:3011",
  );

  for (const url of [api, web]) {
    const local = ["127.0.0.1", "localhost", "10.0.2.2"].includes(url.hostname);
    const localHttp = target !== "preview" && local && url.protocol === "http:";
    if (
      (!localHttp && url.protocol !== "https:") ||
      url.href !== url.origin + "/" ||
      url.hostname.includes("*")
    ) {
      throw new Error(
        "Нужен адрес HTTPS без маски, пароля, пути, запроса или фрагмента.",
      );
    }
  }
  const host = web.protocol === "https:" ? web.hostname : undefined;
  if (host && web.port) {
    throw new Error(
      "Для Universal Links нужен HTTPS-домен без нестандартного порта.",
    );
  }
  if (
    target === "preview" &&
    (!projectId || !bundleIdentifier || !packageName)
  ) {
    throw new Error(
      "Для preview задайте EAS_PROJECT_ID, IOS_BUNDLE_IDENTIFIER и ANDROID_PACKAGE.",
    );
  }

  return {
    name: "ChronoStrata",
    slug: "chronostrata-mobile",
    version: "0.1.0",
    scheme: "chronostrata",
    icon: "./assets/icon.png",
    plugins: ["expo-font", ["expo-secure-store", { faceIDPermission: false }]],
    extra: projectId ? { eas: { projectId } } : {},
    ios: {
      bundleIdentifier: bundleIdentifier || "com.example.chronostrata",
      supportsTablet: false,
      associatedDomains: host ? ["applinks:" + host] : [],
    },
    android: {
      package: packageName || "com.example.chronostrata",
      blockedPermissions: [
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.WRITE_EXTERNAL_STORAGE",
        "android.permission.SYSTEM_ALERT_WINDOW",
      ],
      adaptiveIcon: {
        foregroundImage: "./assets/adaptive-icon.png",
        backgroundColor: "#142329",
      },
      intentFilters: host
        ? [
            {
              action: "VIEW",
              autoVerify: true,
              category: ["BROWSABLE", "DEFAULT"],
              data: [
                { scheme: "https", host, path: "/resume" },
                { scheme: "https", host, pathPrefix: "/orders/" },
                { scheme: "https", host, pathPrefix: "/quotes/" },
              ],
            },
          ]
        : [],
    },
  };
}
