import { NextRequest, NextResponse } from "next/server";
import { AdminAccessError, requireSuperAdmin } from "@/lib/auth/admin";
import { supabaseServerSelect, supabaseServerUpsert } from "@/lib/supabase/server";
import { inList } from "@/lib/records/history";
import type { RecordRow, TradeDossier } from "@/components/dashboard/admin/recordTypes";

/**
 * Transaction records for compliance, disputes and failure tracking.
 *
 *   GET /api/admin/records?q=&state=&from=&to=&problems=1   list
 *   GET /api/admin/records?tradeId=12                        full dossier
 *   GET /api/admin/records?format=csv&…                      export
 *
 * Super-admin wallets only. Exports and dossier views are written to
 * admin_action_log.
 */

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

const PROBLEM_LIFECYCLES = new Set([
	"PAYOUT_ON_HOLD",
	"RELEASE_ON_HOLD",
	"LATE_PAYMENT_REVIEW",
	"REFUND_PENDING",
	"DISPUTED",
]);
const PROBLEM_ATTEMPTS = new Set(["FAILED", "MISMATCH_HOLD", "LATE_VERIFIED"]);

async function loadRows(params: URLSearchParams): Promise<RecordRow[]> {
	const filters: string[] = ["order=created_at.desc", "limit=1000"];
	const from = params.get("from");
	const to = params.get("to");
	const state = params.get("state");
	if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) filters.push(`created_at=gte.${from}T00:00:00Z`);
	if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) filters.push(`created_at=lte.${to}T23:59:59.999Z`);
	if (state && /^[A-Z_]+$/.test(state)) filters.push(`lifecycle_state=eq.${state}`);

	const trades = await supabaseServerSelect<Row>("trades", filters.join("&"));
	if (!trades.length) return [];

	const ids = trades.map((t) => str(t.trade_id));
	const chunks: string[][] = [];
	for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
	const fetchAll = async (table: string, select: string) =>
		(
			await Promise.all(
				chunks.map((c) =>
					supabaseServerSelect<Row>(table, `trade_id=${inList(c)}&select=${select}&order=created_at.desc`),
				),
			)
		).flat();
	const [attempts, operations] = await Promise.all([
		fetchAll("payment_attempts", "trade_id,tx_ref,status,flw_tx_id,verified_at,failure_reason,created_at"),
		fetchAll("escrow_operations", "trade_id,status,tx_hash,failure_reason,created_at"),
	]);

	const rows: RecordRow[] = trades.map((t) => {
		const tradeId = str(t.trade_id);
		const mine = attempts.filter((a) => a.trade_id === tradeId);
		const ops = operations.filter((o) => o.trade_id === tradeId);
		const attempt = mine.find((a) => a.verified_at) ?? mine[0];
		const released = ops.find((o) => o.status === "CONFIRMED");
		const failure =
			(!released && str(ops.find((o) => o.status === "FAILED")?.failure_reason)) ||
			(!attempt?.verified_at && str(mine.find((a) => a.failure_reason)?.failure_reason)) ||
			"";
		return {
			tradeId,
			createdAt: str(t.created_at),
			updatedAt: str(t.updated_at),
			seller: str(t.seller_address),
			buyer: str(t.buyer_address),
			usdc: (Number(t.usdc_amount_units) / 1_000_000).toFixed(2),
			fiat: (Number(t.fiat_amount_minor) / 100).toFixed(2),
			currency: str(t.fiat_currency),
			rate: (Number(t.exchange_rate_minor) / 100).toFixed(2),
			bank: str(t.seller_bank_name),
			account: str(t.seller_account_masked),
			lifecycle: str(t.lifecycle_state),
			paymentState: str(t.payment_state),
			paymentRef: str(attempt?.tx_ref),
			providerTxId: str(attempt?.flw_tx_id),
			paidAt: str(attempt?.verified_at),
			attempts: mine.length,
			releaseTx: str(released?.tx_hash) || str(t.release_tx_hash),
			failure,
			problem:
				!!failure ||
				PROBLEM_LIFECYCLES.has(str(t.lifecycle_state)) ||
				["UNDERPAID", "OVERPAID", "FAILED"].includes(str(t.payment_state)) ||
				(!released && mine.some((a) => PROBLEM_ATTEMPTS.has(str(a.status)))),
		};
	});

	const q = (params.get("q") ?? "").trim().toLowerCase();
	return rows.filter((r) => {
		if (params.get("problems") === "1" && !r.problem) return false;
		if (!q) return true;
		return [r.tradeId, r.seller, r.buyer, r.paymentRef, r.providerTxId, r.releaseTx, r.bank].some((v) =>
			v.toLowerCase().includes(q),
		);
	});
}

async function loadDossier(tradeId: string): Promise<TradeDossier | null> {
	const filter = `trade_id=eq.${encodeURIComponent(tradeId)}`;
	const trades = await supabaseServerSelect<Row>("trades", `${filter}&limit=1`);
	if (!trades[0]) return null;
	const [attempts, audit, operations] = await Promise.all([
		supabaseServerSelect<Row>("payment_attempts", `${filter}&order=created_at.asc`),
		supabaseServerSelect<Row>("trade_audit_events", `${filter}&order=created_at.asc&limit=500`),
		supabaseServerSelect<Row>("escrow_operations", `${filter}&order=created_at.asc`),
	]);
	const refs = attempts.map((a) => str(a.tx_ref)).filter(Boolean);
	const paymentEvents = refs.length
		? await supabaseServerSelect<Row>("payment_events", `tx_ref=${inList(refs)}&order=received_at.asc&limit=500`)
		: [];
	return { trade: trades[0], attempts, paymentEvents, audit, operations };
}

/** One CSV cell; a leading =,+,-,@ is neutralised so spreadsheets don't run it. */
function cell(value: string | number | boolean): string {
	let text = String(value);
	if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
	return `"${text.replace(/"/g, '""')}"`;
}

const CSV_COLUMNS: [keyof RecordRow, string][] = [
	["tradeId", "Trade ID"],
	["createdAt", "Created (UTC)"],
	["paidAt", "Paid (UTC)"],
	["updatedAt", "Last updated (UTC)"],
	["seller", "Seller wallet"],
	["buyer", "Buyer wallet"],
	["usdc", "USDC"],
	["fiat", "Fiat amount"],
	["currency", "Currency"],
	["rate", "Rate"],
	["bank", "Bank"],
	["account", "Account (masked)"],
	["lifecycle", "Trade state"],
	["paymentState", "Payment state"],
	["paymentRef", "Payment reference"],
	["providerTxId", "Flutterwave transaction ID"],
	["attempts", "Payment attempts"],
	["releaseTx", "Release transaction"],
	["failure", "Failure reason"],
];

async function logAccess(admin: string, action: string, target: string, metadata: Row) {
	await supabaseServerUpsert("admin_action_log", {
		admin_wallet_address: admin.toLowerCase(),
		action,
		target_type: "transaction_records",
		target_id: target,
		metadata,
	});
}

export async function GET(request: NextRequest) {
	try {
		const { walletAddress } = await requireSuperAdmin(request.headers.get("x-wallet-address") || undefined);
		const params = request.nextUrl.searchParams;

		const tradeId = params.get("tradeId");
		if (tradeId) {
			const dossier = await loadDossier(tradeId);
			if (!dossier) return NextResponse.json({ error: "TRADE_NOT_FOUND" }, { status: 404 });
			await logAccess(walletAddress, "VIEW_RECORD", tradeId, {});
			return NextResponse.json({ dossier });
		}

		const rows = await loadRows(params);
		if (params.get("format") === "csv") {
			await logAccess(walletAddress, "EXPORT_RECORDS", "list", {
				rows: rows.length,
				filters: Object.fromEntries(params.entries()),
			});
			const csv = [
				CSV_COLUMNS.map(([, title]) => cell(title)).join(","),
				...rows.map((r) => CSV_COLUMNS.map(([key]) => cell(r[key])).join(",")),
			].join("\r\n");
			return new NextResponse(csv, {
				headers: {
					"content-type": "text/csv; charset=utf-8",
					"content-disposition": `attachment; filename="peernotary-records-${new Date().toISOString().slice(0, 10)}.csv"`,
					"cache-control": "no-store",
				},
			});
		}
		return NextResponse.json({ rows });
	} catch (error) {
		const status = error instanceof AdminAccessError ? error.status : 500;
		if (status === 500) console.error("admin records failed:", error instanceof Error ? error.message : error);
		return NextResponse.json(
			{ error: status === 500 ? "ADMIN_RECORDS_UNAVAILABLE" : "Administrator access required" },
			{ status },
		);
	}
}
