import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/wallet";
import {
	readEscrowTrade,
	readListingInventory,
	readNextTradeId,
	verifySellerListing,
} from "@/lib/oracle/escrow";

const ONCHAIN_SCAN_WINDOW = 40n;
const LISTING_CACHE_MS = 30_000;
const listingCache = new Map<string, { live: boolean | null; at: number }>();

/** null = couldn't reach Arc; keep the offer rather than blank the market. */
async function isListingLive(tradeId: string): Promise<boolean | null> {
	if (!/^[1-9]\d*$/.test(tradeId)) return false;
	const hit = listingCache.get(tradeId);
	if (hit && Date.now() - hit.at < LISTING_CACHE_MS) return hit.live;
	let live: boolean | null;
	try {
		const inv = await readListingInventory(BigInt(tradeId));
		live = Boolean(inv.active) && BigInt(inv.availableAmount) > 0n;
	} catch {
		live = null;
	}
	listingCache.set(tradeId, { live, at: Date.now() });
	return live;
}

/** Market offers, minus sell listings that have no USDC locked on Arc. */
async function liveOffers() {
	const offers = getActivePeerOffers();
	const checks = await Promise.all(
		offers.map((o) => (o.side === "buy" ? Promise.resolve(true) : isListingLive(o.tradeId))),
	);
	return offers.filter((_, i) => checks[i] !== false);
}
import { formatUsdc } from "@/lib/web3/arcConfig";
import { RATE } from "@/lib/utils";
import {
	activateBuyerQueueEntry,
	cancelBuyerQueueEntry,
	completePeerTrade,
	createPeerOffer,
	getActivePeerOffers,
	getUserLedger,
	getUserQueueEntries,
	getUserTrustSummary,
	hydrateListingsFromSupabase,
	hydrateUserTradesFromSupabase,
	reconcileExpiredTrades,
	submitGuarantorCommitment,
	takePeerOffer,
	verifyStrongerIdentity,
	flushPaymentWrites,
} from "@/lib/trades/tradeStore";
import { cancelOrderSafely } from "@/lib/payments/watcher";
import { withRecordDetails } from "@/lib/records/history";

export async function GET(request: NextRequest) {
	try {
		await hydrateListingsFromSupabase();

		const expectedAddress = request.headers.get("x-wallet-address") || undefined;
		let user;
		try {
			user = await getAuthenticatedUser(expectedAddress);
		} catch {
			return NextResponse.json({
				authenticated: false,
				peerOffers: await liveOffers(),
				transactions: [],
			});
		}

		const current = user.walletAddress.toLowerCase();

		reconcileExpiredTrades();
		await hydrateUserTradesFromSupabase(current);
		const transactions = [...getUserLedger(current)];

		// Mirror the most recent on-chain escrow records this wallet is party to.
		const nextId = await readNextTradeId().catch(() => 1n);
		const firstId = nextId > ONCHAIN_SCAN_WINDOW ? nextId - ONCHAIN_SCAN_WINDOW : 1n;
		const ids: bigint[] = [];
		for (let id = firstId; id < nextId; id++) ids.push(id);
		const onChainChecks = await Promise.allSettled(
			ids.map(async (id) => {
				const trade = await readEscrowTrade(id);
				return { id: id.toString(), trade };
			}),
		);

		for (const item of onChainChecks) {
			if (item.status !== "fulfilled") continue;
			const { id, trade } = item.value;
			const seller = String(trade.seller ?? "").toLowerCase();
			const buyer = String(trade.buyer ?? "").toLowerCase();

			if (
				seller !== "0x0000000000000000000000000000000000000000" &&
				(seller === current || buyer === current)
			) {
				const statusNum = Number(trade.status ?? 0);
				const isCompletedOnChain = statusNum === 3;

				if (isCompletedOnChain) {
					// proofId is the payment proof, not a transaction hash.
					completePeerTrade(id, { proofId: String(trade.proofId ?? "") });
				}

				if (!transactions.some((t) => t.tradeId === id)) {
					const usdc = formatUsdc(BigInt(trade.cryptoAmount ?? 0n));
					const ngn = Math.round(parseFloat(usdc) * RATE).toLocaleString("en-NG");
					const mappedStatus = isCompletedOnChain
						? "completed"
						: statusNum === 5
							? "disputed"
							: statusNum === 1 || statusNum === 2
								? "escrow"
								: "pending";
					const mappedLifecycle = isCompletedOnChain
						? "COMPLETED"
						: statusNum === 5
							? "DISPUTED"
							: statusNum === 2
								? "PAYMENT_CONFIRMED"
								: statusNum === 1
									? "AWAITING_PAYMENT"
									: "OPEN";

					transactions.unshift({
						id: `ONCHAIN-${id}`,
						tradeId: id,
						type: buyer === current ? "buy" : "sell",
						role: buyer === current ? "buyer" : "seller",
						counterparty:
							buyer === current
								? `${trade.seller.slice(0, 6)}…${trade.seller.slice(-4)}`
								: `${trade.buyer.slice(0, 6)}…${trade.buyer.slice(-4)}`,
						counterpartyAddress:
							buyer === current ? String(trade.seller) : String(trade.buyer),
						usdcAmount: usdc,
						ngnAmount: `₦${ngn}`,
						bankName: "Arc Escrow",
						verificationMethod: "Flutterwave Checkout",
						status: mappedStatus,
						lifecycleState: mappedLifecycle,
						txHash: "",
						proofId: String(trade.proofId ?? ""),
						timestamp: isCompletedOnChain ? "Settled" : mappedLifecycle.replace(/_/g, " "),
					});
				}
			}
		}

		return NextResponse.json({
			authenticated: true,
			user: {
				id: user.id,
				walletAddress: user.walletAddress,
				username: user.username ?? null,
				onboardingCompleted: user.onboardingCompleted,
				createdAt: user.createdAt,
				lastAuthenticatedAt: user.lastAuthenticatedAt,
			},
			transactions: await withRecordDetails(transactions),
			peerOffers: await liveOffers(),
			trustSummary: getUserTrustSummary(current),
			queueEntries: getUserQueueEntries(current),
		});
	} catch {
		return NextResponse.json(
			{ authenticated: false, error: "AUTHENTICATION_REQUIRED" },
			{ status: 401 },
		);
	}
}

export async function POST(request: NextRequest) {
	try {
		const expectedAddress = request.headers.get("x-wallet-address") || undefined;
		const user = await getAuthenticatedUser(expectedAddress);
		const current = user.walletAddress.toLowerCase();
		const body = (await request.json()) as {
			action?:
				| "create_offer"
				| "take_offer"
				| "update_status"
				| "cancel_queue"
				| "activate_queue"
				| "cancel_trade"
				| "submit_guarantor"
				| "verify_identity";
			usdcAmount?: string;
			requestedUsdcAmount?: string;
			bankName?: string;
			accountNumber?: string;
			side?: "buy" | "sell";
			tradeId?: string;
			queueRef?: string;
			cancelReason?: string;
			guarantorAddress?: string;
			maxBackedUsdc?: string;
			status?: "completed" | "escrow" | "disputed" | "pending";
			txHash?: string;
			proofId?: string;
			rateNgn?: number;
		};

		if (body.action === "create_offer" && body.usdcAmount && body.bankName) {
			const numericUsdc = parseFloat(body.usdcAmount.replace(/,/g, "")) || 0;
			if (numericUsdc <= 0) {
				return NextResponse.json({ error: "INVALID_AMOUNT" }, { status: 400 });
			}

			// Sell listings must be backed by USDC the seller locked on Arc.
			if ((body.side ?? "sell") === "sell") {
				if (!body.tradeId || !/^[1-9]\d*$/.test(body.tradeId)) {
					return NextResponse.json(
						{ error: "ESCROW_NOT_FUNDED: lock USDC on Arc before publishing a sell offer." },
						{ status: 400 },
					);
				}
				const check = await verifySellerListing(
					BigInt(body.tradeId),
					user.walletAddress,
					BigInt(Math.round(numericUsdc * 1_000_000)),
				);
				if (!check.ok) {
					return NextResponse.json({ error: `ESCROW_NOT_VERIFIED: ${check.reason}` }, { status: 400 });
				}
			} else {
				body.tradeId = undefined;
			}

			try {
				const { offer, transaction } = createPeerOffer(user.walletAddress, {
					usdcAmount: numericUsdc,
					bankName: body.bankName,
					accountNumber: body.accountNumber,
					side: body.side,
					txHash: body.txHash,
					tradeId: body.tradeId,
					rateNgn: typeof body.rateNgn === "number" && body.rateNgn > 0 ? body.rateNgn : undefined,
				});

				await flushPaymentWrites();
				return NextResponse.json({
					ok: true,
					offer,
					transaction,
					transactions: await withRecordDetails(getUserLedger(current)),
					peerOffers: await liveOffers(),
					trustSummary: getUserTrustSummary(current),
					queueEntries: getUserQueueEntries(current),
				});
			} catch (err) {
				const msg = err instanceof Error ? err.message : "INVALID_OFFER";
				return NextResponse.json({ error: msg }, { status: 400 });
			}
		}

		if (body.action === "take_offer" && body.tradeId) {
			const activeOffers = getActivePeerOffers();
			const target = activeOffers.find((o) => o.tradeId === body.tradeId);
			if (target && target.peerAddress.toLowerCase() === current) {
				return NextResponse.json(
					{ error: "CANNOT_BUY_OWN_OFFER" },
					{ status: 400 },
				);
			}

			const reqUsdc = body.requestedUsdcAmount
				? parseFloat(body.requestedUsdcAmount.replace(/,/g, ""))
				: undefined;

			try {
				const result = takePeerOffer(
					user.walletAddress,
					body.tradeId,
					body.txHash,
					reqUsdc,
				);
				await flushPaymentWrites();
				return NextResponse.json({
					ok: true,
					executionMode: result.executionMode,
					activeTradeId: result.sharedTrade?.tradeId ?? null,
					queueEntry: result.queueEntry ?? null,
					transactions: await withRecordDetails(getUserLedger(current)),
					peerOffers: await liveOffers(),
					trustSummary: getUserTrustSummary(current),
					queueEntries: getUserQueueEntries(current),
				});
			} catch (err) {
				const msg = err instanceof Error ? err.message : "OFFER_NOT_FOUND";
				return NextResponse.json(
					{ error: msg },
					{ status: msg === "OFFER_NOT_FOUND" ? 404 : 400 },
				);
			}
		}

		if (body.action === "cancel_queue" && body.queueRef) {
			try {
				const cancelled = cancelBuyerQueueEntry(
					user.walletAddress,
					body.queueRef,
					body.cancelReason,
				);
				await flushPaymentWrites();
				return NextResponse.json({
					ok: true,
					cancelled,
					transactions: await withRecordDetails(getUserLedger(current)),
					peerOffers: await liveOffers(),
					trustSummary: getUserTrustSummary(current),
					queueEntries: getUserQueueEntries(current),
				});
			} catch (err) {
				const msg =
					err instanceof Error ? err.message : "QUEUE_ENTRY_NOT_FOUND";
				return NextResponse.json({ error: msg }, { status: 400 });
			}
		}

		if (body.action === "activate_queue" && body.queueRef) {
			try {
				const activated = activateBuyerQueueEntry(
					user.walletAddress,
					body.queueRef,
				);
				await flushPaymentWrites();
				return NextResponse.json({
					ok: true,
					executionMode: "ACTIVE_SLOT",
					activeTradeId: activated.sharedTrade.tradeId,
					transactions: await withRecordDetails(getUserLedger(current)),
					peerOffers: await liveOffers(),
					trustSummary: getUserTrustSummary(current),
					queueEntries: getUserQueueEntries(current),
				});
			} catch (err) {
				const msg =
					err instanceof Error ? err.message : "QUEUE_ACTIVATION_FAILED";
				return NextResponse.json({ error: msg }, { status: 400 });
			}
		}

		if (body.action === "cancel_trade" && body.tradeId) {
			try {
				const cancelled = await cancelOrderSafely(
					body.tradeId,
					user.walletAddress,
					body.cancelReason,
				);
				await flushPaymentWrites();
				return NextResponse.json({
					ok: true,
					cancelled,
					transactions: await withRecordDetails(getUserLedger(current)),
					peerOffers: await liveOffers(),
					trustSummary: getUserTrustSummary(current),
					queueEntries: getUserQueueEntries(current),
				});
			} catch (err) {
				const msg = err instanceof Error ? err.message : "CANCEL_FAILED";
				return NextResponse.json({ error: msg }, { status: 400 });
			}
		}

		if (
			body.action === "submit_guarantor" &&
			body.guarantorAddress &&
			body.maxBackedUsdc
		) {
			try {
				const maxBacked =
					parseFloat(body.maxBackedUsdc.replace(/,/g, "")) || 1000;
				const trustSummary = submitGuarantorCommitment(
					user.walletAddress,
					body.guarantorAddress,
					maxBacked,
				);
				await flushPaymentWrites();
				return NextResponse.json({
					ok: true,
					trustSummary,
				});
			} catch (err) {
				const msg =
					err instanceof Error ? err.message : "INVALID_GUARANTOR_COMMITMENT";
				return NextResponse.json({ error: msg }, { status: 400 });
			}
		}

		if (body.action === "verify_identity") {
			const trustSummary = verifyStrongerIdentity(user.walletAddress);
			await flushPaymentWrites();
			return NextResponse.json({
				ok: true,
				trustSummary,
			});
		}

		if (body.action === "update_status" && body.tradeId && body.status) {
			if (body.status === "completed") {
				completePeerTrade(body.tradeId, {
					proofId: body.proofId,
					txHash: body.txHash,
				});
			}

			await flushPaymentWrites();
			return NextResponse.json({
				ok: true,
				transactions: await withRecordDetails(getUserLedger(current)),
				peerOffers: await liveOffers(),
				trustSummary: getUserTrustSummary(current),
				queueEntries: getUserQueueEntries(current),
			});
		}

		return NextResponse.json({ error: "INVALID_ACTION" }, { status: 400 });
	} catch {
		return NextResponse.json(
			{ authenticated: false, error: "AUTHENTICATION_REQUIRED" },
			{ status: 401 },
		);
	}
}
