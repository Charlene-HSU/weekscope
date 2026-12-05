import { createContext, useContext } from "react";
import type { Session } from "./models";
export const SessionContext = createContext<{ session: Session; refresh: () => void } | null>(null);
export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error("Session context is required");
  return value;
}
