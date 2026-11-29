"use client";

import { useCallback, useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { AlertTriangle, Download, ExternalLink, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/format";
import { ARCSCAN_TX } from "@/lib/web3/arcConfig";
import type { RecordRow, TradeDossier } from "./recordTypes";

const STATES = [
	"AWAITING_PAYMENT",
	"PAYMENT_CONFIRMED",
	"COMPLETED",
	"CANCELLED",
	"LATE_PAYMENT_REVIEW",
	"DISPUTED",
	"REFUND_PENDING",
	"RELEASE_ON_HOLD",
	"PAYOUT_ON_HOLD",
];

const short = (v: string) => (v.length > 14 ? `${v.slice(0, 6)}…${v.slice(-4)}` : v || "—");
const label = (v: string) => v.replace(/_/g, " ").toLowerCase();

function Section({ title, empty, children }: { title: string; empty: boolean; children: React.ReactNode }) {
	return (
		<section className="border-t border-line pt-4">
			<h3 className="text-sm font-semibold text-ink">{title}</h3>
			{empty ? <p className="mt-2 text-xs text-ink-3">Nothing recorded.</p> : <div className="mt-2 space-y-2">{children}</div>}
		</section>
	);
}

/** Every stored field of a record, so nothing relevant to a dispute is hidden. */
function Fields({ data }: { data: Record<string, unknown> }) {
	return (
		<dl className="grid grid-cols-[minmax(120px,max-content)_1fr] gap-x-3 gap-y-1 rounded-lg border border-line bg-subtle/50 p-3 text-xs">
			{Object.entries(data)
				.filter(([, v]) => v !== null && v !== "" && !(typeof v === "object" && v && !Object.keys(v).length))
				.map(([k, v]) => (
					<div key={k} className="contents">
						<dt className="text-ink-3">{label(k)}</dt>
						<dd className="break-all font-mono text-[11px] text-ink">
							{typeof v === "object"
								? JSON.stringify(v)
								: /_at$/.test(k)
									? formatDateTime(String(v))
									: String(v)}
						</dd>
					</div>
				))}
		</dl>
	);
}

export default function AdminRecordsPage() {
	const { address } = useAccount();
	const [rows, setRows] = useState<RecordRow[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [q, setQ] = useState("");
	const [state, setState] = useState("");
	const [from, setFrom] = useState("");
	const [to, setTo] = useState("");
	const [problems, setProblems] = useState(false);
	const [selected, setSelected] = useState<string | null>(null);
	const [dossier, setDossier] = useState<TradeDossier | null>(null);
	const [exporting, setExporting] = useState(false);

	const query = useCallback(() => {
		const p = new URLSearchParams();
		if (q.trim()) p.set("q", q.trim());
		if (state) p.set("state", state);
		if (from) p.set("from", from);
		if (to) p.set("to", to);
		if (problems) p.set("problems", "1");
		return p;
	}, [q, state, from, to, problems]);

	const request = useCallback(
		async (params: URLSearchParams) => {
			const res = await fetch(`/api/admin/records?${params.toString()}`, {
				headers: { "x-wallet-address": address ?? "" },
				cache: "no-store",
			});
			if (!res.ok) {
				const body = (await res.json().catch(() => ({}))) as { error?: string };
				throw new Error(body.error || "Unable to load records");
			}
			return res;
		},
		[address],
	);

	useEffect(() => {
		if (!address) return;
		const timer = window.setTimeout(() => {
			setLoading(true);
			void request(query())
				.then(async (res) => {
					setRows(((await res.json()) as { rows: RecordRow[] }).rows);
					setError(null);
				})
				.catch((e: Error) => setError(e.message))
				.finally(() => setLoading(false));
		}, 300);
		return () => window.clearTimeout(timer);
	}, [address, query, request]);

	const open = (tradeId: string) => {
		setSelected(tradeId);
		setDossier(null);
		void request(new URLSearchParams({ tradeId }))
			.then(async (res) => setDossier(((await res.json()) as { dossier: TradeDossier }).dossier))
			.catch((e: Error) => setError(e.message));
	};

	const exportCsv = async () => {
		setExporting(true);
		try {
			const params = query();
			params.set("format", "csv");
			const blob = await (await request(params)).blob();
			const url = URL.createObjectURL(blob);
			const link = document.createElement("a");
			link.href = url;
			link.download = `peernotary-records-${new Date().toISOString().slice(0, 10)}.csv`;
			link.click();
			URL.revokeObjectURL(url);
		} catch (e) {
			setError(e instanceof Error ? e.message : "Export failed");
		} finally {
			setExporting(false);
		}
	};

	const input = "h-9 rounded-md border border-line bg-white px-3 text-xs text-ink outline-none focus:border-accent";

	return (
		<div className="space-y-5">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div>
					<p className="kicker">Compliance</p>
					<h1 className="mt-3 text-2xl font-bold text-ink">Transaction records</h1>
					<p className="mt-2 max-w-2xl text-sm leading-6 text-ink-3">
						Every order with its payment reference, times, release and failures. Open one for the full history.
						Views and exports are logged.
					</p>
				</div>
				<button onClick={() => void exportCsv()} disabled={exporting || !rows.length} className="btn-primary h-9 px-4 text-xs">
					<Download size={14} />
					{exporting ? "Exporting…" : `Export CSV (${rows.length})`}
				</button>
			</div>

			<div className="card flex flex-wrap items-center gap-2 p-3">
				<div className="relative min-w-[220px] flex-1">
					<Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" />
					<input
						value={q}
						onChange={(e) => setQ(e.target.value)}
						placeholder="Trade ID, wallet, reference, transaction hash…"
						className={cn(input, "w-full pl-8")}
					/>
				</div>
				<select value={state} onChange={(e) => setState(e.target.value)} className={input} aria-label="Trade state">
					<option value="">All states</option>
					{STATES.map((s) => (
						<option key={s} value={s}>
							{label(s)}
						</option>
					))}
				</select>
				<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={input} aria-label="From date" />
				<input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={input} aria-label="To date" />
				<label className="flex h-9 items-center gap-2 px-2 text-xs text-ink-2">
					<input type="checkbox" checked={problems} onChange={(e) => setProblems(e.target.checked)} />
					Problems only
				</label>
			</div>

			{error && <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{error}</div>}

			<div className="card overflow-x-auto">
				<table className="w-full min-w-[980px] text-left text-xs">
					<thead className="bg-subtle/60 text-ink-3">
						<tr>
							{["Order", "Created", "Paid", "Payment reference", "Amount", "Seller → Buyer", "State", "Release"].map((h) => (
								<th key={h} className="px-3 py-3 font-medium">
									{h}
								</th>
							))}
						</tr>
					</thead>
					<tbody className="divide-y divide-line">
						{loading ? (
							<tr>
								<td colSpan={8} className="px-3 py-10 text-center text-ink-3">
									Loading records…
								</td>
							</tr>
						) : rows.length === 0 ? (
							<tr>
								<td colSpan={8} className="px-3 py-10 text-center text-ink-3">
									No records match these filters.
								</td>
							</tr>
						) : (
							rows.map((r) => (
								<tr key={r.tradeId} onClick={() => open(r.tradeId)} className="cursor-pointer hover:bg-subtle/60">
									<td className="px-3 py-3 font-mono font-semibold text-ink">
										<button type="button" className="inline-flex items-center gap-1.5">
											{r.problem && <AlertTriangle size={13} className="text-red-600" />}#{r.tradeId}
										</button>
									</td>
									<td className="whitespace-nowrap px-3 py-3 text-ink-2">{formatDateTime(r.createdAt)}</td>
									<td className="whitespace-nowrap px-3 py-3 text-ink-2">{formatDateTime(r.paidAt)}</td>
									<td className="max-w-[180px] px-3 py-3 font-mono text-[11px] text-ink">
										<div className="truncate">{r.paymentRef || "—"}</div>
										{r.providerTxId && <div className="text-ink-3">FLW #{r.providerTxId}</div>}
									</td>
									<td className="whitespace-nowrap px-3 py-3 font-mono text-ink">
										<div>{r.usdc} USDC</div>
										<div className="text-ink-3">
											{r.fiat} {r.currency}
										</div>
									</td>
									<td className="whitespace-nowrap px-3 py-3 font-mono text-[11px] text-ink-2">
										{short(r.seller)} → {short(r.buyer)}
									</td>
									<td className="px-3 py-3">
										<span
											className={cn(
												"rounded px-1.5 py-0.5 text-[11px] font-medium",
												r.problem ? "bg-red-50 text-red-700" : r.lifecycle === "COMPLETED" ? "bg-mint-soft text-mint" : "bg-subtle text-ink-2",
											)}
										>
											{label(r.lifecycle)}
										</span>
										{r.failure && <div className="mt-1 max-w-[200px] truncate text-[11px] text-red-700">{r.failure}</div>}
									</td>
									<td className="px-3 py-3 font-mono text-[11px] text-ink-2">{r.releaseTx ? short(r.releaseTx) : "—"}</td>
								</tr>
							))
						)}
					</tbody>
				</table>
			</div>

			{selected && (
				<div className="fixed inset-0 z-[60] flex justify-end bg-ink/30" onClick={() => setSelected(null)}>
					<aside className="h-full w-full max-w-xl overflow-y-auto bg-white p-6 shadow-pop" onClick={(e) => e.stopPropagation()}>
						<div className="flex items-center justify-between">
							<h2 className="text-lg font-bold text-ink">Order #{selected}</h2>
							<button onClick={() => setSelected(null)} aria-label="Close" className="btn-ghost h-8 w-8 px-0">
								<X size={16} />
							</button>
						</div>
						{!dossier ? (
							<p className="mt-6 text-sm text-ink-3">Loading full history…</p>
						) : (
							<div className="mt-4 space-y-5">
								{typeof dossier.trade.release_tx_hash === "string" && dossier.trade.release_tx_hash.startsWith("0x") && (
									<a
										href={ARCSCAN_TX(dossier.trade.release_tx_hash)}
										target="_blank"
										rel="noreferrer"
										className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
									>
										View release on the explorer <ExternalLink size={12} />
									</a>
								)}
								<Section title="Order" empty={false}>
									<Fields data={dossier.trade} />
								</Section>
								<Section title="Payment attempts" empty={!dossier.attempts.length}>
									{dossier.attempts.map((a) => (
										<Fields key={String(a.id)} data={a} />
									))}
								</Section>
								<Section title="Payment provider events" empty={!dossier.paymentEvents.length}>
									{dossier.paymentEvents.map((a) => (
										<Fields key={String(a.id)} data={a} />
									))}
								</Section>
								<Section title="Escrow releases" empty={!dossier.operations.length}>
									{dossier.operations.map((a) => (
										<Fields key={String(a.id)} data={a} />
									))}
								</Section>
								<Section title="Audit trail" empty={!dossier.audit.length}>
									{dossier.audit.map((a) => (
										<Fields key={String(a.id)} data={a} />
									))}
								</Section>
							</div>
						)}
					</aside>
				</div>
			)}
		</div>
	);
}
