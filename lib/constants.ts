// App-wide constants

/**
 * Storefront behavior, independent of the deployment environment.
 * "preview" shows the launch waitlist. "live" enables the purchase flow.
 */
export const STORE_LAUNCH_STATUS: "preview" | "live" =
  (process.env.NEXT_PUBLIC_STORE_LAUNCH_STATUS as "preview" | "live") || "preview";

export function isStoreLive(): boolean {
  return STORE_LAUNCH_STATUS === "live";
}
