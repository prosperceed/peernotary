import "server-only";

import { supabaseServerSelect } from "@/lib/supabase/server";
import type { UserTransaction } from "@/types";

/** PostgREST `in.(…)` list for trade ids like `12` or `12-1718900000`. */
export function inList(values: string[]): string {
	return `in.(${values.map((v) => `"${encodeURIComponent(v.replace(/["\\]/g, ""))}"`).join(",")})`;
}

/**
 * Adds recorded times and the payment reference to a user's order history.
 * Orders with no database record (for example ones only seen on-chain) are
 * returned unchanged.
 */
export async function withRecordDetails(transactions: UserTransaction[]): Promise<UserTransaction[]> {
	const ids = [...new Set(transactions.map((t) => t.tradeId))].slice(0, 100);
	if (!ids.length) return transactions;

	const [trades, attempts] = await Promise.all([
		supabaseServerSelect<{ trade_id: string; created_at: string; release_tx_hash: string | null }>(
			"trades",
			`trade_id=${inList(ids)}&select=trade_id,created_at,release_tx_hash`,
		),
		supabaseServerSelect<{
			trade_id: string;
			tx_ref: string;
			status: string;
			flw_tx_id: number | null;
			verified_at: string | null;
			created_at: string;
		}>(
			"payment_attempts",
			`trade_id=${inList(ids)}&select=trade_id,tx_ref,status,flw_tx_id,verified_at,created_at&order=created_at.desc`,
		),
	]);

	const tradeById = new Map(trades.map((t) => [t.trade_id, t]));
	return transactions.map((tx) => {
		const trade = tradeById.get(tx.tradeId);
		const mine = attempts.filter((a) => a.trade_id === tx.tradeId);
		// The confirmed payment if there is one, otherwise the latest attempt.
		const attempt = mine.find((a) => a.verified_at) ?? mine[0];
		return {
			...tx,
			createdAt: trade?.created_at ?? attempt?.created_at ?? tx.createdAt,
			paidAt: attempt?.verified_at ?? tx.paidAt,
			paymentRef: attempt?.tx_ref ?? tx.txRef ?? tx.paymentRef,
			flwTxId: attempt?.flw_tx_id ?? tx.flwTxId,
		};
	});
}
