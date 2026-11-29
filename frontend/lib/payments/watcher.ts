import "server-only";

import {
	getFlutterwaveChargeStatus,
	settleAndReleaseEscrowAfterPaymentConfirmed,
	verifyFlutterwaveTransactionServerSide,
} from "@/lib/payments/flutterwaveServer";
import {
	cancelPeerTradeUser,
	flushPaymentWrites,
	getOrHydratePaymentAttempt,
	getOrHydrateSharedTrade,
	getProviderConfirmedPayment,
	listTradesForPaymentWatch,
	loadOpenPaymentsForWatch,
	markPaymentAttemptFailed,
	reconcileExpiredTrades,
} from "@/lib/trades/tradeStore";

/**
 * Payment watcher.
 *
 * The escrow releases USDC only after the payment provider confirms a charge.
 * Webhooks are the fast path; this watcher is the safety net that keeps
 * asking Flutterwave about every open payment so nothing depends on a buyer
 * clicking a button or on a webhook arriving:
 *
 *   successful at provider  → record it (verify API) and release on-chain
 *   failed / cancelled      → mark the attempt failed; buyer can retry
 *   confirmed, not released → retry the on-chain release (idempotent proof id)
 *   deadline passed, unpaid → cancel the order and free the seller's USDC
 *
 * It runs from: the Flutterwave webhook, an in-process timer (instrumentation.ts),
 * POST /api/payments/reconcile (cron or the Rust service's worker), and a
 * throttled check whenever a trade's status is polled.
 */

export interface WatchSummary {
	checked: number;
	released: string[];
	failed: string[];
	retried: string[];
	expired: string[];
	errors: { tradeId: string; error: string }[];
}

const lastChecked = new Map<string, number>();
const MIN_RECHECK_MS = 10_000;
/* cron-job.org gives up after 30s, so a full pass stops starting new checks early. */
const PASS_BUDGET_MS = 18_000;
let passInFlight: Promise<WatchSummary> | null = null;

async function watchTrade(tradeId: string, txRef: string, lifecycleState: string, summary: WatchSummary) {
	// Confirmed by the provider but the release didn't go through: retry it.
	const confirmed = getProviderConfirmedPayment(tradeId);
	if (confirmed && lifecycleState !== "COMPLETED") {
		await settleAndReleaseEscrowAfterPaymentConfirmed({
			tradeId,
			txRef: confirmed.txRef,
			flwTxId: confirmed.flwTxId ?? 0,
		});
		summary.retried.push(tradeId);
		return;
	}

	const status = await getFlutterwaveChargeStatus(txRef);
	if (status.state === "successful") {
		// Re-verifies with Flutterwave, records the payment and settles on-chain.
		await verifyFlutterwaveTransactionServerSide({ tradeId, txRef, flwTransactionId: status.flwTxId });
		summary.released.push(tradeId);
	} else if (status.state === "failed") {
		markPaymentAttemptFailed(txRef, `Provider reported the charge as ${status.reason}`);
		summary.failed.push(tradeId);
	}
}

/**
 * One reconciliation pass. Concurrent callers share the same pass. Pass a
 * tradeId to check just that trade (throttled), e.g. when its page polls.
 */
export async function reconcilePayments(opts: { tradeId?: string; force?: boolean } = {}): Promise<WatchSummary> {
	if (!opts.tradeId && passInFlight) return passInFlight;

	const run = async (): Promise<WatchSummary> => {
		const summary: WatchSummary = { checked: 0, released: [], failed: [], retried: [], expired: [], errors: [] };
		const now = Date.now();
		// Pick up payments opened by other server instances or before a restart.
		if (!opts.tradeId) await loadOpenPaymentsForWatch();
		// Least recently checked first, so a busy queue is covered over several passes.
		const trades = listTradesForPaymentWatch()
			.filter((t) => !opts.tradeId || t.tradeId === opts.tradeId)
			.sort((a, b) => (lastChecked.get(a.tradeId) ?? 0) - (lastChecked.get(b.tradeId) ?? 0));

		for (const trade of trades) {
			if (Date.now() - now > PASS_BUDGET_MS) break;
			if (!opts.force && now - (lastChecked.get(trade.tradeId) ?? 0) < MIN_RECHECK_MS) continue;
			lastChecked.set(trade.tradeId, now);
			summary.checked += 1;
			try {
				await watchTrade(trade.tradeId, trade.activeTxRef!, trade.lifecycleState, summary);
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				// "Not confirmed yet" is the normal waiting state, not an error.
				if (!message.includes("PAYMENT_NOT_CONFIRMED")) summary.errors.push({ tradeId: trade.tradeId, error: message });
			}
		}

		if (!opts.tradeId) summary.expired = reconcileExpiredTrades().expiredCancelled;
		await flushPaymentWrites();
		if (summary.errors.length) console.error("payment watcher errors", summary.errors);
		return summary;
	};

	if (opts.tradeId) return run();
	passInFlight = run().finally(() => {
		passInFlight = null;
	});
	return passInFlight;
}

/**
 * Cancels an order only once the provider has been asked about its payment, so a
 * paid order can never be cancelled out from under the buyer.
 */
export async function cancelOrderSafely(tradeId: string, callerAddress: string, reason?: string) {
	const trade = await getOrHydrateSharedTrade(tradeId, callerAddress);
	if (!trade) throw new Error("TRADE_NOT_FOUND");
	const caller = callerAddress.toLowerCase();
	const isSeller = trade.sellerAddress.toLowerCase() === caller;
	const isBuyer = trade.buyerAddress?.toLowerCase() === caller;
	if (!isSeller && !isBuyer) throw new Error("CALLER_NOT_AUTHORIZED_TO_CANCEL");

	if (trade.activeTxRef && trade.lifecycleState !== "COMPLETED") {
		await getOrHydratePaymentAttempt(trade.activeTxRef);
		const status = await getFlutterwaveChargeStatus(trade.activeTxRef);
		if (status.state === "successful") {
			// The money has been paid: release instead of cancelling.
			await verifyFlutterwaveTransactionServerSide({
				tradeId,
				txRef: trade.activeTxRef,
				flwTransactionId: status.flwTxId,
			});
			throw new Error("CANNOT_CANCEL_CONFIRMED_PAYMENT: the buyer has paid; the USDC is being released");
		}
		const windowOpen = !!trade.paymentDeadlineAt && new Date(trade.paymentDeadlineAt) > new Date();
		// A checkout is open: only the buyer may abandon it before the window closes.
		if (isSeller && !isBuyer && windowOpen && status.state !== "failed") {
			throw new Error("PAYMENT_WINDOW_OPEN: wait for the buyer's payment window to end before cancelling");
		}
		if (status.state === "unknown" && process.env.FLW_ALLOW_SIMULATED_PAYMENTS !== "true") {
			throw new Error("PAYMENT_STATUS_UNKNOWN: couldn't check the payment provider; try again shortly");
		}
	}
	const cancelled = cancelPeerTradeUser(tradeId, callerAddress, reason);
	await flushPaymentWrites();
	return cancelled;
}

let timerStarted = false;

/** Starts the in-process watcher once per server process (long-running hosts). */
export function startPaymentWatcher(intervalMs: number): void {
	if (timerStarted || intervalMs <= 0) return;
	timerStarted = true;
	const tick = () => {
		void reconcilePayments().catch((err) => console.error("payment watcher pass failed", err));
	};
	const handle = setInterval(tick, intervalMs);
	// Don't keep the process alive just for the watcher.
	(handle as { unref?: () => void }).unref?.();
	console.log(`payment watcher running every ${Math.round(intervalMs / 1000)}s`);
}
