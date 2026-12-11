export type GeofenceResult = "inside" | "outside" | "unknown" | "skipped";
export type GeofenceEnforcement = "block" | "warn" | "off";
export type LocationType = "store" | "property";
export type PunchSource = "mobile" | "pc" | "api";

export type AuthPrincipal =
  | {
      kind: "worker";
      workerId: string;
      email: string | null;
    }
  | {
      kind: "admin";
      adminId: string;
      email: string;
      role: "admin" | "manager";
    }
  | {
      kind: "api_key";
      apiKeyId: string;
      name: string;
      scopes: string[];
    };

export type CoordsInput = {
  lat: number;
  lng: number;
} | null;

declare global {
  namespace Express {
    interface Request {
      auth?: AuthPrincipal;
    }
  }
}
