import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { reconcilePayments } from "@/lib/payments/watcher";

/**
 * Runs one payment-watcher pass. Call it from a scheduler (Vercel Cron sends
 * `Authorization: Bearer $CRON_SECRET`) or from the Rust service's worker.
 * Protected by PAYMENT_RECONCILE_SECRET (or CRON_SECRET).
 */
/**
 * Strips the slips that happen when a secret is copied into a dashboard: stray
 * whitespace or quotes, a leading `NAME=`, or a leading `Bearer `. The secret
 * itself must still match exactly.
 */
function normalizeSecret(value: string): string {
	return value
		.trim()
		.replace(/^(PAYMENT_RECONCILE_SECRET|CRON_SECRET)\s*=\s*/, "")
		.replace(/^["']|["']$/g, "")
		.replace(/^Bearer\s+/i, "")
		.trim();
}

function authorized(request: NextRequest): boolean {
	const secret = normalizeSecret(process.env.PAYMENT_RECONCILE_SECRET || process.env.CRON_SECRET || "");
	if (!secret) return false;
	const header = request.headers.get("authorization") ?? "";
	if (!/^\s*Bearer\s+/i.test(header)) return false;
	const token = normalizeSecret(header);
	const a = Buffer.from(token);
	const b = Buffer.from(secret);
	const ok = a.length === b.length && timingSafeEqual(a, b);
	// Lengths only, never values: enough to spot a wrong value in the server logs.
	if (!ok) console.warn(`payment watcher rejected: token length ${a.length}, configured length ${b.length}`);
	return ok;
}

async function handle(request: NextRequest) {
	if (!process.env.PAYMENT_RECONCILE_SECRET && !process.env.CRON_SECRET) {
		return NextResponse.json({ error: "RECONCILE_NOT_CONFIGURED" }, { status: 503 });
	}
	if (!authorized(request)) {
		return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
	}
	const summary = await reconcilePayments({ force: true });
	return NextResponse.json({ ok: true, ...summary });
}

export const GET = handle;
export const POST = handle;
export const dynamic = "force-dynamic";
export const maxDuration = 60;
