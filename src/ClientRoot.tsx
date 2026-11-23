import { useEffect, useState } from "react";
import App from "./App";
import "./i18n";
import { ThemeProvider } from "./ThemeContext";
import { UserContext } from "./UserContext";
import { getOrSetUserId } from "./utils/getOrSetUserId";
import { waitForBackendReady } from "./utils/easyUtils";

export default function ClientRoot() {
  const [userId, setUserId] = useState(0);
  const [backendReady, setBackendReady] = useState(false);

  useEffect(() => {
    setUserId(getOrSetUserId());
  }, []);

  useEffect(() => {
    let cancelled = false;
    waitForBackendReady().then((ready) => {
      if (cancelled) return;
      if (!ready) {
        console.warn("[Backend] /readyz не ответил за 8с, продолжаем загрузку");
      }
      setBackendReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!backendReady) return null;

  return <UserContext.Provider value={userId}>
    <ThemeProvider><App /></ThemeProvider>
  </UserContext.Provider>;
}
