import { Platform } from "react-native";
import {
  isNativeMobileOs,
  punchClientHintFor,
  supportsDeviceGpsFor,
} from "./platformLogic";

export {
  isNativeMobileOs,
  punchClientHintFor,
  supportsDeviceGpsFor,
} from "./platformLogic";

/** Native phones send GPS; Expo web (Windows PC browser) does not. */
export function isNativeMobile(): boolean {
  return isNativeMobileOs(Platform.OS);
}

export function punchClientHint() {
  return punchClientHintFor(Platform.OS);
}

export function supportsDeviceGps(): boolean {
  return supportsDeviceGpsFor(Platform.OS);
}
