// Was beim Verlassen des Formulars gefragt wird. Ohne React, damit es sich testen lässt.

/** So lange bitten wir ums Warten, danach darf man auch während des Speicherns gehen. */
const HANGING_MS = 10_000;

export type LeaveQuestion = "discard" | "saving" | "hanging";

export function leaveQuestion({ dirty, savingSince, offline, now }: { dirty: boolean; savingSince: number | null; offline: boolean; now: number }): LeaveQuestion | null {
  if (savingSince !== null) return offline || now - savingSince >= HANGING_MS ? "hanging" : "saving";
  return dirty ? "discard" : null;
}

/** Zwischen Frage und Antwort kann ein Speichern begonnen haben, fertig geworden oder gescheitert sein. */
export function afterAnswer(question: "discard" | "hanging", { saving, savedMeanwhile }: { saving: boolean; savedMeanwhile: boolean }): "leave" | "ask" | "saved" {
  if (question === "discard") return saving ? "ask" : savedMeanwhile ? "saved" : "leave";
  return saving || savedMeanwhile ? "leave" : "ask";
}
