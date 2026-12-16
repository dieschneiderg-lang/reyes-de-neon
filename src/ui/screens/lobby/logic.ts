// Lógica pura de la sala (textos de estado y de error, limpieza del código tecleado).
// Sin DOM: se prueba con Vitest en Node.
import type { NetErrorCode, NetStatus } from "../../../net";

/** Titular corto y claro para cada error; el detalle accionable lo da la sesión. */
export const ERROR_TITLES: Record<NetErrorCode, string> = {
  "room-not-found": "Esa sala no existe o ya se cerró",
  "room-full": "La sala está llena",
  "signal-unreachable": "Sin conexión con el servidor de salas",
  "connect-timeout": "Tiempo agotado",
  "version-mismatch": "Versiones distintas",
  unsupported: "Este navegador no juega online",
  lost: "Se cortó la conexión",
};

/**
 * Lo que se teclea en el campo del código: mayúsculas, sin espacios, guiones ni signos, como
 * mucho 5 caracteres. Deja pasar letras fuera del alfabeto (I, L, O, 0, 1) para poder avisar.
 */
export function cleanCodeInput(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 5);
}

export interface StatusInput {
  mode: "host" | "join";
  status: NetStatus;
  hasCode: boolean;
  found: boolean;
  hasOpponent: boolean;
}

/** Texto del estado en vivo de la sala, o null si no hay nada que contar todavía. */
export function statusText(s: StatusInput): string | null {
  if (s.found || s.status === "connected" || s.hasOpponent)
    return "¡Rival encontrado!";
  switch (s.status) {
    case "opening":
      return "Creando sala…";
    case "waiting":
      return "Esperando a tu rival…";
    case "connecting":
      return "Entrando en la sala…";
    case "reconnecting":
      return "Reconectando…";
    case "idle":
      return s.mode === "host" ? "Creando sala…" : null;
    case "closed":
      return null;
  }
}
