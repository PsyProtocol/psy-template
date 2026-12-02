import { useCallback, useEffect, useRef, useState } from "react";
import {
  approvedAccounts,
  connect,
  waitForPsy,
  PsyWalletNotInstalledError,
  normalizeAccounts,
} from "../lib/psy";
import type { PsyProvider } from "../psy";

export type PsyStatus = "detecting" | "available" | "missing";

export function usePsy() {
  const [status, setStatus] = useState<PsyStatus>("detecting");
  const [account, setAccount] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const busy = useRef(false);
  const accountRevision = useRef(0);

  useEffect(() => {
    let cancelled = false;
    let provider: PsyProvider | undefined;
    const onAccounts = (accounts: unknown) => {
      if (cancelled) return;
      accountRevision.current++;
      try {
        const approved = normalizeAccounts(accounts)[0] ?? null;
        setAccount(approved);
        if (approved) setError(null);
      } catch {
        setAccount(null);
        setError("Invalid wallet account update. Reconnect your wallet.");
      }
    };
    waitForPsy(3000)
      .then((p) => {
        if (cancelled) return;
        setStatus("available");
        provider = p;
        p.on("accountsChanged", onAccounts);
        if (busy.current) return;
        const revision = accountRevision.current;
        void approvedAccounts(p).then((accounts) => {
          if (!cancelled && accountRevision.current === revision) {
            setAccount(accounts[0] ?? null);
          }
        }).catch(() => {
          // Provider discovery still allows a user-initiated connection.
        });
      })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof PsyWalletNotInstalledError) {
          setStatus("missing");
        } else {
          setError(String(e));
        }
      });
    return () => {
      cancelled = true;
      provider?.removeListener("accountsChanged", onAccounts);
    };
  }, []);

  const doConnect = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const revision = ++accountRevision.current;
    setConnecting(true);
    setError(null);
    try {
      const accounts = await connect();
      if (accountRevision.current === revision) setAccount(accounts[0] ?? null);
    } catch (e) {
      if (accountRevision.current === revision) {
        setError(e instanceof Error ? e.message : "Wallet connection failed");
      }
    } finally {
      busy.current = false;
      setConnecting(false);
    }
  }, []);

  return { status, account, error, connecting, connect: doConnect };
}
