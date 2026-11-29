import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { NETWORK } from "@/lib/env/network";
import { isSupabaseConfigured, supabaseServerSelect, supabaseServerUpsert } from "@/lib/supabase/server";

/**
 * Permanent transaction records for compliance, disputes and failure tracking:
 *   trade_audit_events  every state change (the database forbids edits/deletes)
 *   payment_events      every provider interaction, including failures
 *   escrow_operations   every on-chain release attempt and its outcome
 *
 * Writes are queued and awaited with `flushRecords()` before a serverless
 * function returns. A failed write is logged, never thrown: record keeping must
 * not block a payment.
 */

const pending = new Set<Promise<unknown>>();
const tradeUuids = new Map<string, string>();

function queue(work: () => Promise<unknown>): void {
	if (!isSupabaseConfigured()) return;
	const p = work()
		.catch((err) => console.error("record not saved:", err instanceof Error ? err.message : err))
		.finally(() => pending.delete(p));
	pending.add(p);
}

export async function flushRecords(): Promise<void> {
	await Promise.all([...pending]);
}

async function findTradeUuid(tradeId: string): Promise<string | null> {
	const cached = tradeUuids.get(tradeId);
	if (cached) return cached;
	const rows = await supabaseServerSelect<{ id: string }>(
		"trades",
		`trade_id=eq.${encodeURIComponent(tradeId)}&select=id&limit=1`,
	);
	if (rows[0]) tradeUuids.set(tradeId, rows[0].id);
	return rows[0]?.id ?? null;
}

const ALLOWED_ROLES = new Set(["buyer", "seller", "system", "oracle", "webhook", "admin"]);

export function recordAuditEvent(event: {
	id?: string;
	tradeId: string;
	actorRole: string;
	actorAddress?: string;
	eventType: string;
	previousState?: string;
	newState?: string;
	metadata?: Record<string, unknown>;
	createdAt?: string;
}): void {
	queue(async () => {
		// The table only accepts a fixed set of roles; keep the precise one in metadata.
		const role = ALLOWED_ROLES.has(event.actorRole) ? event.actorRole : "system";
		await supabaseServerUpsert("trade_audit_events", {
			id: event.id ?? randomUUID(),
			trade_uuid: await findTradeUuid(event.tradeId),
			trade_id: event.tradeId,
			actor_address: event.actorAddress?.toLowerCase() ?? null,
			actor_role: role,
			event_type: event.eventType,
			previous_state: event.previousState ?? null,
			new_state: event.newState ?? null,
			metadata: { ...(event.metadata ?? {}), ...(role !== event.actorRole ? { source: event.actorRole } : {}) },
			created_at: event.createdAt ?? new Date().toISOString(),
		});
	});
}

/** The parts of a Flutterwave transaction worth keeping. No card numbers, no IPs. */
export function redactProviderData(data: unknown): Record<string, unknown> {
	if (!data || typeof data !== "object") return {};
	const d = data as Record<string, unknown>;
	const keep = [
		"id",
		"tx_ref",
		"flw_ref",
		"status",
		"amount",
		"charged_amount",
		"currency",
		"app_fee",
		"merchant_fee",
		"amount_settled",
		"payment_type",
		"processor_response",
		"auth_model",
		"narration",
		"created_at",
	];
	const out: Record<string, unknown> = {};
	for (const key of keep) if (d[key] !== undefined && d[key] !== null) out[key] = d[key];
	const card = d.card as Record<string, unknown> | undefined;
	if (card) out.card = { type: card.type, issuer: card.issuer, country: card.country, last4: card.last_4digits };
	return out;
}

export function recordPaymentEvent(event: {
	/** Stable per occurrence: repeating the same event doesn't create a second row. */
	eventId: string;
	eventType: string;
	txRef?: string;
	flwTxId?: number;
	signatureVerified?: boolean;
	status: "RECEIVED" | "PROCESSED" | "IGNORED" | "FAILED";
	payload?: Record<string, unknown>;
	error?: string;
}): void {
	queue(() =>
		supabaseServerUpsert(
			"payment_events",
			{
				event_id: event.eventId.slice(0, 200),
				provider: "flutterwave",
				event_type: event.eventType,
				tx_ref: event.txRef ?? null,
				flw_tx_id: event.flwTxId || null,
				signature_verified: event.signatureVerified ?? false,
				processing_status: event.status,
				redacted_payload: event.payload ?? {},
				error_message: event.error?.slice(0, 500) ?? null,
				processed_at: new Date().toISOString(),
			},
			{ onConflict: "event_id" },
		),
	);
}

export function recordEscrowOperation(op: {
	tradeId: string;
	type: "ORACLE_RELEASE" | "SELLER_RELEASE";
	/** The proof id: one row per payment, updated as retries resolve. */
	key: string;
	status: "CONFIRMED" | "FAILED";
	txHash?: string;
	proofId?: string;
	failureReason?: string;
}): void {
	queue(async () => {
		const tradeUuid = await findTradeUuid(op.tradeId);
		if (!tradeUuid) throw new Error(`no database row for trade ${op.tradeId}`);
		const now = new Date().toISOString();
		await supabaseServerUpsert(
			"escrow_operations",
			{
				trade_uuid: tradeUuid,
				trade_id: op.tradeId,
				operation_type: op.type,
				idempotency_key: createHash("sha256").update(`${op.type}:${op.key}`).digest("hex"),
				chain_id: NETWORK.chainId,
				contract_address: NETWORK.escrowAddress,
				tx_hash: op.txHash ?? null,
				proof_id_bytes32: op.proofId ?? null,
				status: op.status,
				failure_reason: op.failureReason?.slice(0, 500) ?? null,
				...(op.status === "CONFIRMED" ? { confirmed_at: now } : {}),
			},
			{ onConflict: "idempotency_key" },
		);
	});
}
