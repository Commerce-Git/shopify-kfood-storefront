"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import EmailConsentNotice from "./EmailConsentNotice";

type SignupState =
  | { status: "idle" | "loading" }
  | { status: "error" | "success"; message: string };

interface Props {
  email: string;
  variant: "account" | "tracking";
}

/** The containing account and tracking pages are keyed by the signed-in user. */
export default function NewsletterSignup({ email, variant }: Props) {
  const [state, setState] = useState<SignupState>({ status: "idle" });
  const pending = useRef<AbortController | null>(null);
  const loading = state.status === "loading";
  const account = variant === "account";

  useEffect(() => () => pending.current?.abort(), []);

  async function subscribe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const address = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    if (!address) return;

    const controller = new AbortController();
    pending.current = controller;
    setState({ status: "loading" });
    try {
      const response = await fetch("/api/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: address }),
        signal: controller.signal,
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (response.ok && data?.success === true) {
        setState({ status: "success", message: data.message || "Welcome to the Collector Circle." });
      } else {
        setState({ status: "error", message: data?.error || "Failed to subscribe. Please try again." });
      }
    } catch {
      if (!controller.signal.aborted) {
        setState({ status: "error", message: "Network error. Please check your connection." });
      }
    } finally {
      pending.current = null;
    }
  }

  if (state.status === "success") {
    return (
      <p role="status" className="mx-auto max-w-md rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-3 text-sm font-semibold text-emerald-800">
        {state.message}
      </p>
    );
  }

  return (
    <form onSubmit={subscribe} aria-label="Newsletter signup" aria-busy={loading}
      className={account ? "max-w-md mx-auto" : "max-w-sm mx-auto"}>
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="email"
          name="email"
          aria-label="Newsletter email"
          autoComplete="email"
          defaultValue={email}
          placeholder="your@email.com"
          required
          disabled={loading}
          className={`min-w-0 flex-1 border px-4 py-3 text-base sm:text-sm disabled:opacity-50 ${account
            ? "rounded-full border-stone-300 bg-stone-50 text-stone-900"
            : "rounded-xl border-gray-300 bg-white text-gray-900"}`}
        />
        <button
          type="submit"
          disabled={loading}
          className={`shrink-0 px-5 py-3 font-bold text-sm text-white cursor-pointer disabled:opacity-50 ${account
            ? "rounded-full bg-[#C77B4A] hover:bg-[#b56b3c]"
            : "rounded-xl bg-orange-500 hover:bg-orange-600"}`}
        >
          {loading ? "Joining…" : account ? "Join Circle →" : "Subscribe →"}
        </button>
      </div>
      <EmailConsentNotice align={account ? "center" : "left"} compact className="mt-4 text-stone-500" />
      {state.status === "error" && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{state.message}</p>}
    </form>
  );
}
