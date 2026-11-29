import { NextRequest, NextResponse } from "next/server";
import { AdminAccessError, requireSuperAdmin } from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

type PostHogRow = [string | number | null, string | number | null, string | number | null];

/** A PostHog failure with a reason an administrator can act on. */
class PostHogError extends Error {}

function config() {
	const host = (process.env.POSTHOG_API_HOST || process.env.POSTHOG_HOST || "https://us.posthog.com").trim().replace(/\/$/, "");
	const projectId = process.env.POSTHOG_PROJECT_ID?.trim();
	const apiKey = process.env.POSTHOG_PERSONAL_API_KEY?.trim();
	const missing = [!projectId && "POSTHOG_PROJECT_ID", !apiKey && "POSTHOG_PERSONAL_API_KEY"].filter(Boolean);
	if (missing.length) throw new PostHogError(`PostHog is not configured: set ${missing.join(" and ")} on the server.`);
	if (apiKey!.startsWith("phc_")) {
		throw new PostHogError("POSTHOG_PERSONAL_API_KEY holds the project key (phc_…). Use a personal API key (phx_…) with Query: Read.");
	}
	return { host, projectId: projectId!, apiKey: apiKey! };
}

function explain(status: number, detail: string, projectId: string, host: string): string {
	const suffix = detail ? ` PostHog said: ${detail}` : "";
	switch (status) {
		case 401:
			return `PostHog rejected the personal API key: it is invalid, expired or was rolled. Update POSTHOG_PERSONAL_API_KEY.${suffix}`;
		case 403:
			return `The personal API key may not run queries on project ${projectId}. Give it the Query: Read scope and access to this project.${suffix}`;
		case 404:
			return `Project ${projectId} was not found at ${host}. Check POSTHOG_PROJECT_ID and POSTHOG_API_HOST (US or EU).${suffix}`;
		case 429:
			return `PostHog is rate limiting queries. Try again in a minute.${suffix}`;
		default:
			return `PostHog returned HTTP ${status}.${suffix}`;
	}
}

async function queryPostHog(query: string): Promise<PostHogRow[]> {
	const { host, projectId, apiKey } = config();
	let response: Response;
	try {
		response = await fetch(`${host}/api/projects/${encodeURIComponent(projectId)}/query`, {
			method: "POST",
			headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
			body: JSON.stringify({ query: { kind: "HogQLQuery", query } }),
			cache: "no-store",
			signal: AbortSignal.timeout(8_000),
		});
	} catch (error) {
		const timedOut = error instanceof Error && error.name === "TimeoutError";
		throw new PostHogError(timedOut ? `PostHog did not answer within 8 seconds (${host}).` : `Could not reach PostHog at ${host}.`);
	}
	if (!response.ok) {
		const body = (await response.json().catch(() => ({}))) as { detail?: unknown };
		const detail = typeof body.detail === "string" ? body.detail.replace(/phx_\w+/g, "phx_…").slice(0, 200) : "";
		throw new PostHogError(explain(response.status, detail, projectId, host));
	}
	const body = (await response.json()) as { results?: unknown[] };
	return Array.isArray(body.results) ? (body.results as PostHogRow[]) : [];
}

export async function GET(request: NextRequest) {
	try {
		await requireSuperAdmin(request.headers.get("x-wallet-address") || undefined);
	} catch (error) {
		const status = error instanceof AdminAccessError ? error.status : 500;
		return NextResponse.json({ error: error instanceof AdminAccessError ? error.message : "Administrator access required" }, { status });
	}

	try {
		const [dailyRows, regionRows] = await Promise.all([
			queryPostHog(`SELECT toDate(timestamp) AS day, count() AS pageviews, uniq(distinct_id) AS visitors FROM events WHERE event = '$pageview' AND timestamp >= now() - INTERVAL 30 DAY GROUP BY day ORDER BY day`),
			queryPostHog(`SELECT ifNull(properties.$geoip_country_name, 'Unknown') AS region, count() AS pageviews, uniq(distinct_id) AS visitors FROM events WHERE event = '$pageview' AND timestamp >= now() - INTERVAL 30 DAY GROUP BY region ORDER BY pageviews DESC LIMIT 8`),
		]);
		return NextResponse.json({
			daily: dailyRows.map((row) => ({ day: String(row[0] ?? ""), pageviews: Number(row[1]), visitors: Number(row[2]) })),
			regions: regionRows.map((row) => ({ region: String(row[0] ?? "Unknown"), pageviews: Number(row[1]), visitors: Number(row[2]) })),
			totalVisitors: regionRows.reduce((sum, row) => sum + Number(row[2] || 0), 0),
			totalPageviews: dailyRows.reduce((sum, row) => sum + Number(row[1] || 0), 0),
		});
	} catch (error) {
		const message = error instanceof PostHogError ? error.message : "Traffic data could not be loaded.";
		console.error("admin analytics:", error instanceof Error ? error.message : error);
		// 200 so the rest of the console still renders; the panel shows the reason.
		return NextResponse.json({ daily: [], regions: [], totalVisitors: 0, totalPageviews: 0, error: message });
	}
}
