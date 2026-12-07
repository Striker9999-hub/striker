import { useCallback, useEffect, useState } from "react";
import type { SendSettings } from "@/shared/limits";
import type { PushSettingsResult, SenderStatus } from "@/shared/types";
import {
  type ConnectInput,
  type ConnectOutcome,
  type StoredSender,
  checkSender,
  connectSender,
  disconnectSender,
  loadSender,
} from "@/utils/connection";
import { type SenderError, type SenderResult, callSender } from "@/utils/sender";

export interface SenderConnection {
  /** undefined while loading, null when not connected. */
  sender: StoredSender | null | undefined;
  status: SenderStatus | null;
  error: SenderError | null;
  busy: boolean;
  connect(input: ConnectInput): Promise<SenderResult<ConnectOutcome>>;
  check(): Promise<void>;
  disconnect(): Promise<void>;
  pushSettings(settings: SendSettings): Promise<SenderResult<PushSettingsResult>>;
  /** Shows a status another action returned (pause, resume). */
  update(status: SenderStatus): void;
}

/** Loads the stored connection and checks it once with getStatus. */
export function useSenderConnection(): SenderConnection {
  const [sender, setSender] = useState<StoredSender | null | undefined>(undefined);
  const [status, setStatus] = useState<SenderStatus | null>(null);
  const [error, setError] = useState<SenderError | null>(null);
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    setBusy(true);
    try {
      const r = await checkSender();
      setSender(await loadSender());
      if (r === null) {
        setStatus(null);
        setError(null);
      } else if (r.ok) {
        setStatus(r.data);
        setError(null);
      } else {
        setError(r.error);
      }
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const connect = useCallback(async (input: ConnectInput) => {
    setBusy(true);
    try {
      const r = await connectSender(input);
      if (r.ok) {
        setSender(await loadSender());
        setStatus(r.data.status);
        setError(null);
      }
      return r;
    } finally {
      setBusy(false);
    }
  }, []);

  const disconnect = useCallback(async () => {
    await disconnectSender();
    setSender(null);
    setStatus(null);
    setError(null);
  }, []);

  const pushSettings = useCallback(
    async (settings: SendSettings): Promise<SenderResult<PushSettingsResult>> => {
      const s = await loadSender();
      if (!s) return { ok: false, error: { kind: "invalid_connection", message: "Not connected to your sender." } };
      const r = await callSender(s, "pushSettings", settings);
      if (r.ok) setStatus((prev) => (prev ? { ...prev, settings: r.data.settings } : prev));
      return r;
    },
    [],
  );

  const update = useCallback((s: SenderStatus) => {
    setStatus(s);
    setError(null);
  }, []);

  return { sender, status, error, busy, connect, check, disconnect, pushSettings, update };
}
