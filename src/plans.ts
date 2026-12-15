/** Tsuko's plans, shared by the pricing screen and the server's monthly allowance. Prices are what
 *  Stripe charges (set as VAT-inclusive prices in Stripe); change both together. */
export const PLANS = {
  free: { name: 'Free', callsPerMonth: 2 },
  tsuko: { name: 'Tsuko', callsPerMonth: 30, monthly: 19, yearly: 190 },
} as const;
export type PlanId = keyof typeof PLANS;
export type Interval = 'month' | 'year';

/** What the app shows about the signed-in person's plan (status.plan). */
export type PlanStatus = {
  plan: PlanId;
  callsPerMonth: number;
  callsLeftThisMonth: number;
  /** When a paid plan renews, or ends if it was cancelled. */
  renewsAt: number | null;
  cancelAtPeriodEnd: boolean;
  /** Stripe couldn't take the last payment: the plan drops to free until the card is fixed. */
  paymentProblem: boolean;
};
