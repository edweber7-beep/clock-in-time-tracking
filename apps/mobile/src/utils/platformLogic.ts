import type { PunchClient } from "@/api/types";

export function isNativeMobileOs(os: string): boolean {
  return os === "ios" || os === "android";
}

export function punchClientHintFor(os: string): PunchClient {
  return isNativeMobileOs(os) ? "mobile" : "pc";
}

export function supportsDeviceGpsFor(os: string): boolean {
  return isNativeMobileOs(os);
}
