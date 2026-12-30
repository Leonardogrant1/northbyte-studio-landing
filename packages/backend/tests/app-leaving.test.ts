import { describe, expect, test } from "vitest";
import { afterAnswer, leaveQuestion } from "../../../apps/mobile/src/lib/leaving";

const idle = { dirty: false, savingSince: null, offline: false, now: 100_000 };

describe("Formular verlassen", () => {
  test("ohne Eingaben keine Frage, sonst „Verwerfen?“", () => {
    expect(leaveQuestion(idle)).toBeNull();
    expect(leaveQuestion({ ...idle, dirty: true })).toBe("discard");
    expect(leaveQuestion({ ...idle, dirty: true, offline: true })).toBe("discard");
  });
  test("während des Speicherns nie „Verwerfen?“, auch ohne geänderte Eingaben", () => {
    for (const dirty of [true, false]) {
      expect(leaveQuestion({ ...idle, dirty, savingSince: 99_000 })).toBe("saving");
      expect(leaveQuestion({ ...idle, dirty, savingSince: 90_001 })).toBe("saving");
    }
  });
  test("hängt das Speichern, darf man gehen: offline gleich, sonst nach 10 Sekunden", () => {
    expect(leaveQuestion({ ...idle, savingSince: 99_999, offline: true })).toBe("hanging");
    expect(leaveQuestion({ ...idle, dirty: true, savingSince: 90_000 })).toBe("hanging");
  });
});

describe("Stand beim Antippen der Antwort", () => {
  test("„Verwerfen“: nur wenn seitdem nichts gespeichert wurde und gerade nichts läuft", () => {
    expect(afterAnswer("discard", { saving: false, savedMeanwhile: false })).toBe("leave");
    expect(afterAnswer("discard", { saving: true, savedMeanwhile: false })).toBe("ask");
    expect(afterAnswer("discard", { saving: false, savedMeanwhile: true })).toBe("saved");
  });
  test("„Trotzdem gehen“: Ist das Speichern inzwischen gescheitert, wird neu gefragt", () => {
    expect(afterAnswer("hanging", { saving: true, savedMeanwhile: false })).toBe("leave");
    expect(afterAnswer("hanging", { saving: false, savedMeanwhile: true })).toBe("leave");
    expect(afterAnswer("hanging", { saving: false, savedMeanwhile: false })).toBe("ask");
  });
});
