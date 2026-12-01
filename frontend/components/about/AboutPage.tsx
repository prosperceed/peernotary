"use client";

import Link from "next/link";
import { motion, useReducedMotion, type Variants } from "framer-motion";
import {
	ArrowRight,
	BookOpen,
	Building2,
	Camera,
	Clock3,
	Coins,
	EyeOff,
	FileCheck2,
	Globe2,
	Hourglass,
	Landmark,
	Lock,
	Package,
	Radar,
	Receipt,
	Scale,
	ScrollText,
	Send,
	ShieldCheck,
	UserRoundX,
	Wallet,
	Zap,
} from "lucide-react";
import WaveLines from "@/components/home/WaveLines";
import { MARKETS, STATUS_LABEL, STATUS_TONE, type MarketStatus } from "./markets";

const EASE = [0.16, 1, 0.3, 1] as const;
const stagger: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.08, delayChildren: 0.05 } } };
const fadeUp: Variants = {
	hidden: { opacity: 0, y: 16 },
	show: { opacity: 1, y: 0, transition: { duration: 0.7, ease: EASE } },
};

function Reveal({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
	const reduce = useReducedMotion();
	return (
		<motion.div
			className={className}
			initial={reduce ? false : { opacity: 0, y: 20 }}
			whileInView={{ opacity: 1, y: 0 }}
			viewport={{ once: true, margin: "-60px" }}
			transition={{ duration: 0.7, delay, ease: EASE }}
		>
			{children}
		</motion.div>
	);
}

/* ── Bridge diagram ─────────────────────────────────────────────────────── */

const MONEY = [
	{ icon: Coins, label: "USDC and stablecoins" },
	{ icon: Wallet, label: "Wallets and treasuries" },
	{ icon: Zap, label: "Smart contracts" },
];
const WORLD = [
	{ icon: Landmark, label: "Bank payments" },
	{ icon: Package, label: "Deliveries and work" },
	{ icon: Receipt, label: "Invoices" },
	{ icon: Building2, label: "Titles and registries" },
];

function Side({ title, items }: { title: string; items: { icon: typeof Coins; label: string }[] }) {
	return (
		<div className="card p-4">
			<p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-3">{title}</p>
			<ul className="mt-3 space-y-2">
				{items.map(({ icon: Icon, label }) => (
					<li key={label} className="flex items-center gap-2.5 text-[13px] text-ink-2">
						<span className="flex h-7 w-7 items-center justify-center rounded-md bg-subtle text-ink-2">
							<Icon size={14} strokeWidth={2} />
						</span>
						{label}
					</li>
				))}
			</ul>
		</div>
	);
}

function Connector() {
	const reduce = useReducedMotion();
	return (
		<div aria-hidden className="relative flex items-center justify-center py-2 lg:py-0">
			<div className="h-8 w-px bg-line-strong lg:h-px lg:w-full" />
			{!reduce && (
				<motion.span
					className="absolute h-1.5 w-1.5 rounded-full bg-accent"
					animate={{ opacity: [0, 1, 0], scale: [0.6, 1, 0.6] }}
					transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
				/>
			)}
		</div>
	);
}

function Bridge() {
	return (
		<div className="grid items-center gap-1 lg:grid-cols-[1fr_44px_1.1fr_44px_1fr] lg:gap-0">
			<Side title="Programmable money" items={MONEY} />
			<Connector />
			<div className="relative rounded-card bg-[#1a2148] p-5 text-white shadow-pop">
				<p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/55">PeerNotary</p>
				<ol className="mt-3 space-y-2.5">
					{[
						{ icon: Lock, label: "Commit", note: "escrow on Arc" },
						{ icon: FileCheck2, label: "Prove", note: "at the source" },
						{ icon: Send, label: "Settle", note: "by rule, once" },
					].map(({ icon: Icon, label, note }) => (
						<li key={label} className="flex items-center gap-2.5 text-[13px]">
							<span className="flex h-7 w-7 items-center justify-center rounded-md bg-white/10">
								<Icon size={14} strokeWidth={2} />
							</span>
							<span className="font-semibold">{label}</span>
							<span className="text-white/55">{note}</span>
						</li>
					))}
				</ol>
			</div>
			<Connector />
			<Side title="Real world" items={WORLD} />
		</div>
	);
}

/* ── Content ────────────────────────────────────────────────────────────── */

const GAP = [
	{
		icon: Camera,
		title: "Screenshots stand in for proof",
		body: "A payment receipt is an image anyone can edit. Most peer-to-peer settlement still rests on one.",
	},
	{
		icon: UserRoundX,
		title: "Someone always goes first",
		body: "Either the money or the goods move before the other side delivers, and the first mover carries all the risk.",
	},
	{
		icon: Hourglass,
		title: "Middlemen hold the money and the rules",
		body: "Custodians and platforms sit in the gap, adding days, fees and decisions nobody else can check.",
	},
];

const BLOCKS = [
	{
		icon: Lock,
		title: "Escrow on Arc",
		body: "Value is locked before an offer or order exists. Partial fills, refunds on expiry and disputes are part of the contract, and each proof can release funds only once.",
	},
	{
		icon: ShieldCheck,
		title: "Proof at the source",
		body: "Payments are confirmed with the provider's own records and signed webhooks. TLSNotary proofs let a bank or any website vouch for a fact without handing over the whole session.",
	},
	{
		icon: Radar,
		title: "An always-on watcher",
		body: "Webhooks, a reconciliation pass every minute and expiry checks keep every open order moving, even when nobody has the page open.",
	},
	{
		icon: ScrollText,
		title: "A permanent record",
		body: "Every state change, provider event and on-chain release is written to an append-only log, ready for disputes, audits and compliance.",
	},
];

const PRINCIPLES = [
	{ icon: FileCheck2, title: "Proof over promises", body: "Funds move on evidence that can be checked, never on someone's word." },
	{ icon: Scale, title: "Rules, not referees", body: "The same contract terms apply to everyone, and they are public." },
	{ icon: EyeOff, title: "Reveal only what's needed", body: "Prove the fact, not the whole bank statement. No card numbers are stored." },
	{ icon: Globe2, title: "Global by default", body: "Built for fiat in general: new currencies and payment rails plug into the same rule." },
	{ icon: Clock3, title: "Final, quickly", body: "Once the proof lands, settlement takes seconds instead of business days." },
];

const COLUMNS: { status: MarketStatus; title: string; note: string }[] = [
	{ status: "live", title: "Live now", note: "Available to use today." },
	{ status: "next", title: "Next", note: "In design, built on what already runs." },
	{ status: "planned", title: "Planned", note: "Direction, not dates." },
];

export default function AboutPage() {
	const reduce = useReducedMotion();
	return (
		<div className="overflow-x-clip">
			{/* Hero */}
			<section className="relative">
				<WaveLines className="pointer-events-none absolute inset-x-0 top-[40%] h-[420px] w-full" />
				<div className="relative mx-auto max-w-9xl px-6 pb-16 pt-12 md:pt-20">
					<motion.div variants={stagger} initial={reduce ? false : "hidden"} animate="show" className="max-w-3xl">
						<motion.p variants={fadeUp} className="kicker">
							About PeerNotary
						</motion.p>
						<motion.h1
							variants={fadeUp}
							className="mt-5 text-[38px] font-bold leading-[1.1] text-ink sm:text-[48px] lg:text-[54px]"
						>
							Settlement you don&apos;t have to take on trust.
						</motion.h1>
						<motion.p variants={fadeUp} className="mt-6 max-w-2xl text-[16px] leading-relaxed text-ink-2">
							PeerNotary is a trust and settlement layer between programmable money and the real world. Value waits
							in escrow and moves only when the thing it pays for is proven, whether that is a bank payment, a
							delivery or a change of ownership.
						</motion.p>
						<motion.p variants={fadeUp} className="mt-4 max-w-2xl text-[16px] leading-relaxed text-ink-2">
							Turning USDC into local fiat is the first market built on it. It won&apos;t be the last.
						</motion.p>
					</motion.div>

					<Reveal className="mt-14" delay={0.2}>
						<Bridge />
					</Reveal>
				</div>
			</section>

			{/* The gap */}
			<section className="mx-auto max-w-9xl px-6 py-20">
				<Reveal className="max-w-2xl">
					<p className="kicker">The problem</p>
					<h2 className="mt-5 text-[30px] font-bold leading-[1.15] text-ink sm:text-[38px]">
						Money became programmable. Trust didn&apos;t.
					</h2>
					<p className="mt-5 text-[15px] leading-relaxed text-ink-2">
						A stablecoin can cross the world in seconds, but the moment it has to meet a bank account, a parcel or
						a land registry, the rules stop applying. What fills the gap today is fragile.
					</p>
				</Reveal>
				<div className="mt-10 grid gap-5 md:grid-cols-3">
					{GAP.map(({ icon: Icon, title, body }, i) => (
						<Reveal key={title} delay={i * 0.08} className="card p-6">
							<span className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
								<Icon size={17} strokeWidth={2} />
							</span>
							<h3 className="mt-5 text-[15px] font-semibold text-ink">{title}</h3>
							<p className="mt-2 text-[13px] leading-relaxed text-ink-3">{body}</p>
						</Reveal>
					))}
				</div>
			</section>

			{/* Building blocks */}
			<section className="border-y border-line/70 bg-white/60">
				<div className="mx-auto grid max-w-9xl gap-12 px-6 py-20 lg:grid-cols-[0.9fr_1.4fr]">
					<Reveal>
						<p className="kicker">How it closes the gap</p>
						<h2 className="mt-5 text-[30px] font-bold leading-[1.15] text-ink sm:text-[38px]">
							Four building blocks, already running.
						</h2>
						<p className="mt-5 max-w-md text-[15px] leading-relaxed text-ink-2">
							The off-ramp isn&apos;t a one-off product. It is these pieces working together, and every future
							market reuses them with a different kind of proof.
						</p>
						<Link href="/docs" className="btn-secondary mt-8 h-11 px-5">
							<BookOpen size={15} />
							Read the docs
						</Link>
					</Reveal>
					<div className="grid gap-5 sm:grid-cols-2">
						{BLOCKS.map(({ icon: Icon, title, body }, i) => (
							<Reveal key={title} delay={i * 0.08} className="card p-6">
								<span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-soft text-accent">
									<Icon size={17} strokeWidth={2} />
								</span>
								<h3 className="mt-5 text-[15px] font-semibold text-ink">{title}</h3>
								<p className="mt-2 text-[13px] leading-relaxed text-ink-3">{body}</p>
							</Reveal>
						))}
					</div>
				</div>
			</section>

			{/* Roadmap */}
			<section className="mx-auto max-w-9xl px-6 py-20">
				<Reveal className="max-w-2xl">
					<p className="kicker">Where it goes</p>
					<h2 className="mt-5 text-[30px] font-bold leading-[1.15] text-ink sm:text-[38px]">
						One rule, many markets.
					</h2>
					<p className="mt-5 text-[15px] leading-relaxed text-ink-2">
						Each market locks something different and waits for a different proof. The escrow, the watcher and the
						record stay the same.
					</p>
				</Reveal>
				<div className="mt-10 grid gap-6 lg:grid-cols-4">
					{COLUMNS.map(({ status, title, note }, col) => (
						<Reveal key={status} delay={col * 0.1} className={status === "planned" ? "lg:col-span-2" : undefined}>
							<div className="flex items-baseline justify-between border-b border-line pb-3">
								<h3 className="text-[15px] font-semibold text-ink">{title}</h3>
								<span className="text-xs text-ink-3">{note}</span>
							</div>
							<ul className={status === "planned" ? "mt-4 grid gap-4 sm:grid-cols-2" : "mt-4 space-y-4"}>
								{MARKETS.filter((m) => m.status === status).map(({ icon: Icon, title: name, locked, proof, body }) => (
									<li key={name} className="card p-5">
										<div className="flex items-center justify-between gap-3">
											<span className="flex items-center gap-2.5 text-[14px] font-semibold text-ink">
												<Icon size={16} strokeWidth={2} className="text-accent" />
												{name}
											</span>
											<span
												className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${STATUS_TONE[status]}`}
											>
												{STATUS_LABEL[status]}
											</span>
										</div>
										<p className="mt-2.5 text-[13px] leading-relaxed text-ink-3">{body}</p>
										<dl className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-subtle/70 p-3 text-[12px]">
											<div>
												<dt className="text-ink-3">Locked</dt>
												<dd className="mt-0.5 font-medium text-ink">{locked}</dd>
											</div>
											<div>
												<dt className="text-ink-3">Released on</dt>
												<dd className="mt-0.5 font-medium text-ink">{proof}</dd>
											</div>
										</dl>
									</li>
								))}
							</ul>
						</Reveal>
					))}
				</div>
			</section>

			{/* Principles */}
			<section className="mx-auto max-w-9xl px-6 pb-20">
				<Reveal className="max-w-2xl">
					<p className="kicker">What we hold to</p>
					<h2 className="mt-5 text-[30px] font-bold leading-[1.15] text-ink sm:text-[38px]">Principles</h2>
				</Reveal>
				<div className="mt-10 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-5">
					{PRINCIPLES.map(({ icon: Icon, title, body }, i) => (
						<Reveal key={title} delay={i * 0.06} className="border-t border-line pt-5">
							<Icon size={18} strokeWidth={2} className="text-accent" />
							<h3 className="mt-4 text-[14px] font-semibold text-ink">{title}</h3>
							<p className="mt-1.5 text-[13px] leading-relaxed text-ink-3">{body}</p>
						</Reveal>
					))}
				</div>
			</section>

			{/* Call to action */}
			<section className="mx-auto max-w-9xl px-6 pb-24">
				<Reveal className="relative overflow-hidden rounded-[22px] bg-[#1a2148] px-6 py-12 text-white sm:px-12">
					<div
						aria-hidden
						className="pointer-events-none absolute -left-20 -bottom-24 h-72 w-72 rounded-full bg-[radial-gradient(closest-side,rgb(120_134_220/0.35),transparent)] blur-2xl"
					/>
					<div className="relative flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
						<div className="max-w-xl">
							<h2 className="text-[26px] font-bold leading-tight sm:text-[32px]">Start with the first market.</h2>
							<p className="mt-3 text-[15px] leading-relaxed text-white/70">
								Sell USDC from a funded escrow and get paid in local currency, or build on the same rules through
								the API.
							</p>
						</div>
						<div className="flex flex-wrap gap-3">
							<Link
								href="/trade"
								className="inline-flex h-11 items-center gap-2 rounded-md bg-white px-5 text-sm font-semibold text-[#1a2148] hover:bg-white/90"
							>
								<Zap size={15} />
								Open the trading desk
							</Link>
							<Link
								href="/docs"
								className="inline-flex h-11 items-center gap-2 rounded-md px-4 text-sm font-medium text-white/85 ring-1 ring-white/20 hover:bg-white/10"
							>
								Developer docs
								<ArrowRight size={15} />
							</Link>
						</div>
					</div>
				</Reveal>
			</section>
		</div>
	);
}
