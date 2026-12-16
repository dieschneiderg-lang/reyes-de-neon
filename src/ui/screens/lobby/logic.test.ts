import { describe, expect, it } from "vitest";
import { normalizeRoomCode, parseRoomFromUrl } from "../../../net/codes";
import { cleanCodeInput, ERROR_TITLES, statusText } from "./logic";

describe("cleanCodeInput", () => {
  it("pasa a mayúsculas y quita separadores", () => {
    expect(cleanCodeInput("ab-c d")).toBe("ABCD");
    expect(cleanCodeInput(" xk7p2q9 ")).toBe("XK7P2");
  });
  it("deja letras fuera del alfabeto para poder avisar", () => {
    const typed = cleanCodeInput("hola1");
    expect(typed).toBe("HOLA1");
    expect(normalizeRoomCode(typed)).toBeNull();
  });
  it("un enlace pegado se resuelve con parseRoomFromUrl", () => {
    expect(parseRoomFromUrl("https://x.io/rdn/#sala=k7p2q")).toBe("K7P2Q");
  });
});

describe("statusText", () => {
  const base = {
    mode: "host" as const,
    hasCode: false,
    found: false,
    hasOpponent: false,
  };
  it("cuenta el progreso del anfitrión", () => {
    expect(statusText({ ...base, status: "idle" })).toBe("Creando sala…");
    expect(statusText({ ...base, status: "opening" })).toBe("Creando sala…");
    expect(statusText({ ...base, status: "waiting", hasCode: true })).toBe(
      "Esperando a tu rival…",
    );
    expect(statusText({ ...base, status: "waiting", hasOpponent: true })).toBe(
      "¡Rival encontrado!",
    );
    expect(statusText({ ...base, status: "connected" })).toBe(
      "¡Rival encontrado!",
    );
  });
  it("el invitado sin código no muestra estado", () => {
    expect(statusText({ ...base, mode: "join", status: "idle" })).toBeNull();
    expect(statusText({ ...base, mode: "join", status: "connecting" })).toBe(
      "Entrando en la sala…",
    );
  });
});

describe("ERROR_TITLES", () => {
  it("tiene titular para cada código", () => {
    for (const t of Object.values(ERROR_TITLES))
      expect(t.length).toBeGreaterThan(5);
  });
});
