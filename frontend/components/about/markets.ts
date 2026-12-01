import { ArrowLeftRight, Banknote, Building2, CodeXml, Globe2, Package, Receipt, type LucideIcon } from "lucide-react";

/** Where a market stands. Only "live" is something people can use today. */
export type MarketStatus = "live" | "next" | "planned";

export const STATUS_LABEL: Record<MarketStatus, string> = {
	live: "Live",
	next: "Next",
	planned: "Planned",
};

export const STATUS_TONE: Record<MarketStatus, string> = {
	live: "bg-mint-soft text-mint",
	next: "bg-accent-soft text-accent-ink",
	planned: "bg-subtle text-ink-3",
};

export type Market = {
	icon: LucideIcon;
	title: string;
	status: MarketStatus;
	/** What is locked, and what proof releases it. */
	locked: string;
	proof: string;
	body: string;
};

/**
 * The same rule (lock, prove, settle) applied to different real-world events.
 * The off-ramp is the first market; the rest are on the roadmap.
 */
export const MARKETS: Market[] = [
	{
		icon: Banknote,
		title: "USDC ⇄ fiat off-ramp",
		status: "live",
		locked: "Seller's USDC",
		proof: "Confirmed bank payment",
		body: "Sellers cash out USDC to local currency; buyers pay from their bank and receive USDC. Partial fills, provider-verified payments and a full audit trail.",
	},
	{
		icon: ArrowLeftRight,
		title: "More currencies and rails",
		status: "next",
		locked: "Seller's USDC",
		proof: "Payment on any supported rail",
		body: "New countries, currencies and payment providers on the same escrow, so the off-ramp works wherever people bank.",
	},
	{
		icon: CodeXml,
		title: "Settlement API",
		status: "next",
		locked: "Any escrowed balance",
		proof: "Whatever your app can prove",
		body: "Webhooks and endpoints so wallets, exchanges and marketplaces can settle on PeerNotary's rules without rebuilding them.",
	},
	{
		icon: Package,
		title: "Commerce and delivery",
		status: "planned",
		locked: "Payment for goods or work",
		proof: "Delivery or milestone confirmed",
		body: "Pay a supplier or freelancer up front without the risk: funds release when the courier, platform or client confirms.",
	},
	{
		icon: Receipt,
		title: "Invoices and trade finance",
		status: "planned",
		locked: "Invoice funding",
		proof: "Buyer's payment of the invoice",
		body: "Advance against an invoice and settle automatically when the debtor pays, with every step on record.",
	},
	{
		icon: Building2,
		title: "Real-world assets",
		status: "planned",
		locked: "Purchase price",
		proof: "Title or registry transfer",
		body: "Settle property, vehicles or commodities against proof that ownership actually changed hands.",
	},
	{
		icon: Globe2,
		title: "Cross-border payouts",
		status: "planned",
		locked: "Payroll or remittance",
		proof: "Local payout confirmed",
		body: "Fund once in USDC and pay people in their own currency, each payout released against its own receipt.",
	},
];
