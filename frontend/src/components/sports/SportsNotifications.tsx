"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type SportsNotification } from "@/lib/api";
import { Button } from "@/components/ui/button";

export function SportsNotifications() {
  const [items, setItems] = useState<SportsNotification[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (nextOffset: number) => {
    setBusy(true);
    try {
      setItems(await api.sports.getNotifications(nextOffset));
      setOffset(nextOffset);
      setLoaded(true);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load notifications.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.sports.getNotifications().then((notifications) => {
      if (active) {
        setItems(notifications);
        setLoaded(true);
      }
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Unable to load notifications.");
    });
    return () => { active = false; };
  }, []);

  const markRead = async (id: string) => {
    setBusy(true);
    try {
      await api.sports.markNotificationRead(id);
      setItems((previous) => previous.map((item) => item.id === id ? { ...item, read: true } : item));
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to update notification.");
    } finally {
      setBusy(false);
    }
  };

  const unread = items.filter((item) => !item.read).length;
  return (
    <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
      <summary className="cursor-pointer font-bold">
        Sports notifications{loaded ? ` (${unread} unread on this page)` : ""}
      </summary>
      <div className="mt-3 space-y-3">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void load(offset)}>Refresh</Button>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        {!loaded && !error && <p>Loading notifications...</p>}
        {loaded && items.length === 0 && <p>No notifications.</p>}
        {items.map((item) => (
          <div key={item.id} className="border-t border-slate-100 pt-2">
            <p className="font-semibold">{item.title}{!item.read && " · New"}</p>
            <p>{item.message}</p>
            <p className="text-xs text-slate-500">{new Date(item.createdAt).toLocaleString()}</p>
            {!item.read && <Button size="sm" variant="outline" disabled={busy}
              onClick={() => void markRead(item.id)}>Mark as read</Button>}
          </div>
        ))}
        {loaded && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={busy || offset === 0}
              onClick={() => void load(Math.max(0, offset - 100))}>Previous</Button>
            <Button size="sm" variant="outline" disabled={busy || items.length < 100}
              onClick={() => void load(offset + 100)}>Next</Button>
          </div>
        )}
      </div>
    </details>
  );
}
