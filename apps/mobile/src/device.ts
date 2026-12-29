import * as SecureStore from "expo-secure-store";
import { getDocumentAsync } from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import { InputError, validateFile, type Target } from "./flow";
import type { Session } from "./api";

export const origin = (
  process.env.EXPO_PUBLIC_API_ORIGIN || "http://127.0.0.1:58080"
).replace(/\/$/, "");
export const website = (
  process.env.EXPO_PUBLIC_WEB_ORIGIN || "http://127.0.0.1:3011"
).replace(/\/$/, "");
const max = Number(process.env.EXPO_PUBLIC_MAX_UPLOAD_BYTES);
export const limit = Number.isSafeInteger(max) && max > 0 ? max : 33554432;
const web = Platform.OS === "web";
const sessionKey = "chronostrata.session.v1";
const themeKey = "chronostrata.theme";

export type Account = Session & {
  origin: string;
  last?: Target;
  registered?: boolean;
};
export async function restore() {
  const value = web
    ? sessionStorage.getItem(sessionKey)
    : await SecureStore.getItemAsync(sessionKey);
  if (!value) return;
  const account: Account = JSON.parse(value);
  if (
    account.origin === origin &&
    account.token &&
    Date.parse(account.expiresAt) > Date.now()
  )
    return account;
  await save();
}
export async function save(account?: Account) {
  if (!account) {
    if (web) sessionStorage.removeItem(sessionKey);
    else await SecureStore.deleteItemAsync(sessionKey);
    return;
  }
  const data = JSON.stringify(account);
  if (web) sessionStorage.setItem(sessionKey, data);
  else
    await SecureStore.setItemAsync(sessionKey, data, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
}
export async function loadTheme() {
  return web
    ? localStorage.getItem(themeKey)
    : SecureStore.getItemAsync(themeKey);
}
export async function storeTheme(value: string) {
  if (web) localStorage.setItem(themeKey, value);
  else await SecureStore.setItemAsync(themeKey, value);
}

export async function pickModel() {
  const pick = await getDocumentAsync({
    copyToCacheDirectory: true,
    multiple: false,
    type: "*/*",
    base64: false,
  });
  if (pick.canceled || !pick.assets.length) return;
  const asset = pick.assets[0];
  const file = web ? undefined : new File(asset.uri);
  try {
    validateFile(asset.name, asset.size ?? file?.size, limit);
    const bytes = await (asset.file ?? file)?.arrayBuffer();
    if (!bytes)
      throw new InputError(
        "Не удалось прочитать модель. Сохраните её в файлы устройства и повторите.",
      );
    validateFile(asset.name, bytes.byteLength, limit);
    return { name: asset.name, bytes };
  } finally {
    if (web) URL.revokeObjectURL(asset.uri);
    // Only remove the picker's own local cache copy. Never delete the original document.
    if (
      file?.uri.startsWith(
        Paths.cache.uri.replace(/\/$/, "") + "/DocumentPicker/",
      )
    ) {
      try {
        file.delete();
      } catch {
        /* cache eviction is also handled by the OS */
      }
    }
  }
}
