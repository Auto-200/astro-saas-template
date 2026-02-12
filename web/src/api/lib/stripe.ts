import Stripe from "stripe";
import type { Env } from "../../env";

let stripeInstance: Stripe | null = null;

export function getStripe(env: Env) {
  if (stripeInstance) return stripeInstance;

  const stripeSecretKey = env.STRIPE_SECRET_KEY;
  if (!stripeSecretKey) throw new Error("Missing STRIPE_SECRET_KEY");

  stripeInstance = new Stripe(stripeSecretKey, {
    apiVersion: "2026-01-28.clover",
    typescript: true,
    httpClient: Stripe.createFetchHttpClient(),
  });

  return stripeInstance;
}
