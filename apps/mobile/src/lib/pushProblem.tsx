import { createContext, use, type ReactNode } from "react";
import { usePushRegistration } from "./usePush";

const PushProblemContext = createContext<ReturnType<typeof usePushRegistration>>(null);

export function PushProvider({ children }: { children: ReactNode }) {
  return <PushProblemContext value={usePushRegistration()}>{children}</PushProblemContext>;
}

/** Warum dieses Gerät keine Pushes bekommt, oder null, wenn alles passt. */
export const usePushProblem = () => use(PushProblemContext);
