"use client";

import { useEffect, useRef, useState } from "react";
import { errorMessage } from "@/lib/errors";
import { readStoredValue, writeStoredValue } from "@/lib/browser-storage";
import { notifyStorageChanged, useStoredValue } from "./useStoredValue";
import { ACCOUNT_STORAGE_OWNER, WAITLIST_STORAGE_KEY } from "@/lib/security/account-storage";

interface WaitlistItem {
  title: string;
  variantTitle?: string;
  price?: string;
}

/** The card mounts after authentication settles and remounts on account changes. */
export function useLaunchWaitlist(owner: string | null, accountEmail: string) {
  const storedEmail = useStoredValue(WAITLIST_STORAGE_KEY);
  const storedOwner = useStoredValue(ACCOUNT_STORAGE_OWNER);
  // A server lookup or a blocked storage write belongs only to the mounted form.
  const [localResult, setLocalResult] = useState<string | null | undefined>();
  const savedForOwner = storedOwner === owner ? storedEmail : null;
  const registeredEmail = localResult === undefined ? savedForOwner : localResult;
  const [draft, setDraft] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submission = useRef<AbortController | null>(null);
  const email = draft ?? registeredEmail ?? accountEmail;

  useEffect(() => () => submission.current?.abort(), []);

  useEffect(() => {
    if (!accountEmail || registeredEmail || draft !== null) return;
    const controller = new AbortController();
    // Skip a mount that is immediately cleaned up (including Strict Mode replays).
    queueMicrotask(async () => {
      if (controller.signal.aborted) return;
      try {
        const response = await fetch(`/api/launch-waitlist?email=${encodeURIComponent(accountEmail)}`, {
          signal: controller.signal,
        });
        const data = response.ok ? await response.json() : null;
        if (data?.registered && !controller.signal.aborted) setLocalResult(accountEmail);
      } catch { /* An unavailable lookup must not prevent an explicit signup. */ }
    });
    return () => controller.abort();
  }, [accountEmail, registeredEmail, draft]);

  function saveRegistration(address: string | null) {
    if (readStoredValue(ACCOUNT_STORAGE_OWNER) === owner && writeStoredValue(WAITLIST_STORAGE_KEY, address)) {
      setLocalResult(undefined);
      notifyStorageChanged();
    } else {
      setLocalResult(address);
    }
  }

  function editEmail() {
    setDraft(registeredEmail ?? accountEmail);
    saveRegistration(null);
    setError(null);
  }

  async function submitWaitlist(items: WaitlistItem[]) {
    if (submission.current) return;
    const address = email.trim().toLowerCase();
    if (!address || !address.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    const controller = new AbortController();
    submission.current = controller;
    setDraft(address);
    setIsLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/launch-waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: address,
          items: items.map(({ title, variantTitle, price }) => ({ title, variantTitle, price })),
        }),
        signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Could not join the waitlist. Please try again.");
      }
      if (!controller.signal.aborted) saveRegistration(address);
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorMessage(cause, "Please try again."));
    } finally {
      submission.current = null;
      if (!controller.signal.aborted) setIsLoading(false);
    }
  }

  return { email, setEmail: setDraft, registeredEmail, isLoading, error, submitWaitlist, editEmail };
}
