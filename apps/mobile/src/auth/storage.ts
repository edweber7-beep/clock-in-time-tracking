import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { WorkerSummary } from "@/api/types";

const TOKEN_KEY = "clock_in_auth_token";
const WORKER_KEY = "clock_in_worker";

async function setItem(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    await AsyncStorage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function getItem(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    return AsyncStorage.getItem(key);
  }
  return SecureStore.getItemAsync(key);
}

async function deleteItem(key: string): Promise<void> {
  if (Platform.OS === "web") {
    await AsyncStorage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export async function saveSession(
  token: string,
  worker: WorkerSummary,
): Promise<void> {
  await setItem(TOKEN_KEY, token);
  await setItem(WORKER_KEY, JSON.stringify(worker));
}

export async function loadSession(): Promise<{
  token: string;
  worker: WorkerSummary;
} | null> {
  const token = await getItem(TOKEN_KEY);
  const raw = await getItem(WORKER_KEY);
  if (!token || !raw) return null;
  try {
    const worker = JSON.parse(raw) as WorkerSummary;
    return { token, worker };
  } catch {
    return null;
  }
}

export async function clearSession(): Promise<void> {
  await deleteItem(TOKEN_KEY);
  await deleteItem(WORKER_KEY);
}
