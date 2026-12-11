import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "react-native";
import type { ApiClient } from "@/api/client";
import type { WorkerNotification } from "@/api/types";

const POLL_MS = 20_000;

/**
 * Polls server-driven notifications (auto lunch start/end) and surfaces them.
 */
export function useNotificationsPoll(
  api: ApiClient,
  active: boolean,
  onChange?: () => void,
) {
  const [notifications, setNotifications] = useState<WorkerNotification[]>([]);
  const seenRef = useRef<Set<string>>(new Set());
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const refresh = useCallback(async () => {
    if (!active) return;
    const list = await api.listNotifications(true);
    setNotifications(list);

    for (const note of list) {
      if (seenRef.current.has(note.id)) continue;
      seenRef.current.add(note.id);

      const isLunch =
        note.kind === "auto_lunch_start" || note.kind === "auto_lunch_end";
      if (isLunch) {
        Alert.alert(note.title, note.body, [
          {
            text: "OK",
            onPress: () => {
              void api.markNotificationRead(note.id).then(() => {
                setNotifications((prev) =>
                  prev.filter((n) => n.id !== note.id),
                );
                onChangeRef.current?.();
              });
            },
          },
        ]);
        onChangeRef.current?.();
      }
    }
  }, [active, api]);

  useEffect(() => {
    if (!active) return;
    void refresh();
    const id = setInterval(() => {
      void refresh();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [active, refresh]);

  const dismiss = useCallback(
    async (id: string) => {
      await api.markNotificationRead(id);
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      onChangeRef.current?.();
    },
    [api],
  );

  return { notifications, refresh, dismiss };
}
