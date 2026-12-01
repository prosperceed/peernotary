"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useInView, useReducedMotion } from "framer-motion";
import { ArrowRight, Check, FileCheck2, Lock, Send } from "lucide-react";

const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * The same three steps, played through different real-world settlements.
 * The first is live; the others show where the rule goes next.
 */
const SCENARIOS = [
	{
		name: "USDC ⇄ fiat",
		live: true,
		lock: "250 USDC locked",
		proof: "Bank payment confirmed",
		settle: "USDC released to buyer",
	},
	{
		name: "Goods and delivery",
		live: false,
		lock: "1,200 USDC locked for an order",
		proof: "Courier confirms delivery",
		settle: "Supplier paid",
	},
	{
		name: "Invoices",
		live: false,
		lock: "Invoice advance locked",
		proof: "Debtor pays the invoice",
		settle: "Lender repaid",
	},
	{
		name: "Property and titles",
		live: false,
		lock: "Purchase price locked",
		proof: "Registry records the transfer",
		settle: "Seller paid",
	},
] as const;

const STEPS = [
	{ key: "lock", icon: Lock, title: "Commit", note: "Value waits in escrow" },
	{ key: "proof", icon: FileCheck2, title: "Prove", note: "Checked at the source" },
	{ key: "settle", icon: Send, title: "Settle", note: "Released by rule, once" },
] as const;

/** ms spent on each phase: idle, commit, prove, settle, then a pause on the finished state. */
const TIMING = [700, 1500, 1700, 1500, 2600];

function Node({ state, icon: Icon }: { state: "idle" | "active" | "done"; icon: typeof Lock }) {
	return (
		<div className="relative flex h-14 w-14 items-center justify-center sm:h-16 sm:w-16">
			{state === "active" && (
				<motion.span
					className="absolute inset-0 rounded-full bg-accent/25"
					initial={{ scale: 0.8, opacity: 0.8 }}
					animate={{ scale: 1.6, opacity: 0 }}
					transition={{ duration: 1.2, repeat: Infinity, ease: "easeOut" }}
				/>
			)}
			<motion.div
				className="relative flex h-14 w-14 items-center justify-center rounded-full ring-1 sm:h-16 sm:w-16"
				animate={{
					backgroundColor: state === "active" ? "rgb(47 64 150)" : state === "done" ? "rgb(234 245 239)" : "rgb(255 255 255)",
					color: state === "active" ? "rgb(255 255 255)" : state === "done" ? "rgb(46 128 90)" : "rgb(120 128 160)",
					scale: state === "active" ? 1.06 : 1,
				}}
				style={{ ["--tw-ring-color" as string]: state === "idle" ? "rgb(222 226 240)" : "transparent" }}
				transition={{ duration: 0.45, ease: EASE }}
			>
				<Icon size={22} strokeWidth={1.9} />
				<AnimatePresence>
					{state === "done" && (
						<motion.span
							className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-mint text-white ring-2 ring-white"
							initial={{ scale: 0 }}
							animate={{ scale: 1 }}
							exit={{ scale: 0 }}
							transition={{ type: "spring", stiffness: 420, damping: 20 }}
						>
							<Check size={11} strokeWidth={3} />
						</motion.span>
					)}
				</AnimatePresence>
			</motion.div>
		</div>
	);
}

function SettlementRail() {
	const reduce = useReducedMotion();
	const ref = useRef<HTMLDivElement>(null);
	const inView = useInView(ref, { margin: "-80px" });
	const [scenario, setScenario] = useState(0);
	// 0 idle · 1 committed · 2 proven · 3 settled · 4 holding the finished state
	const [phase, setPhase] = useState(reduce ? 4 : 0);

	useEffect(() => {
		if (reduce || !inView) return;
		const timer = window.setTimeout(() => {
			if (phase < 4) setPhase(phase + 1);
			else {
				setPhase(0);
				setScenario((s) => (s + 1) % SCENARIOS.length);
			}
		}, TIMING[phase]);
		return () => window.clearTimeout(timer);
	}, [phase, inView, reduce]);

	const current = SCENARIOS[scenario];
	const reached = Math.min(phase, 3); // how many steps have happened
	const fill = reached <= 1 ? 0 : reached === 2 ? 50 : 100;

	const choose = (i: number) => {
		setScenario(i);
		setPhase(reduce ? 4 : 0);
	};

	return (
		<div ref={ref} className="relative">
			{/* Dotted field with a soft bloom, instead of a box */}
			<div
				aria-hidden
				className="pointer-events-none absolute -inset-x-6 -inset-y-10 bg-[radial-gradient(rgb(47_64_150/0.13)_1px,transparent_1px)] [background-size:18px_18px] [mask-image:radial-gradient(ellipse_at_center,black_35%,transparent_72%)]"
			/>
			<div
				aria-hidden
				className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-[80%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(150_160_220/0.25),transparent)] blur-2xl"
			/>

			<div className="relative">
				{/* Which settlement is playing */}
				<div className="flex flex-wrap items-center justify-center gap-1.5" role="tablist" aria-label="Settlement examples">
					{SCENARIOS.map((s, i) => (
						<button
							key={s.name}
							type="button"
							role="tab"
							aria-selected={i === scenario}
							onClick={() => choose(i)}
							className={`relative rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors ${
								i === scenario ? "text-ink" : "text-ink-3 hover:text-ink-2"
							}`}
						>
							{i === scenario && (
								<motion.span
									layoutId="scenario-pill"
									className="absolute inset-0 rounded-full bg-white shadow-card ring-1 ring-line"
									transition={{ type: "spring", stiffness: 380, damping: 32 }}
								/>
							)}
							<span className="relative flex items-center gap-1.5">
								{s.live && <span className="net-dot h-1.5 w-1.5 rounded-full" />}
								{s.name}
							</span>
						</button>
					))}
				</div>

				{/* The rail */}
				<div className="relative mt-12">
					<div className="absolute left-[16.66%] right-[16.66%] top-7 h-[2px] sm:top-8 -translate-y-1/2 rounded-full bg-line-strong/60">
						<motion.div
							className="h-full rounded-full bg-gradient-to-r from-accent to-mint"
							initial={false}
							animate={{ width: `${fill}%` }}
							transition={{ duration: 0.9, ease: EASE }}
						/>
						{!reduce && phase > 0 && phase < 4 && (
							<motion.span
								className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent shadow-[0_0_0_4px_rgb(47_64_150/0.15)]"
								initial={false}
								animate={{ left: `${fill}%` }}
								transition={{ duration: 0.9, ease: EASE }}
							/>
						)}
					</div>

					<ol className="relative grid grid-cols-3 gap-2">
						{STEPS.map(({ key, icon, title, note }, i) => {
							const state = reached > i ? (reached === i + 1 && phase < 4 ? "active" : "done") : "idle";
							return (
								<li key={key} className="flex flex-col items-center text-center">
									<Node state={state} icon={icon} />
									<h3 className="mt-4 text-[15px] font-semibold text-ink">{title}</h3>
									<p className="mt-0.5 text-[12px] text-ink-3 sm:text-[13px]">{note}</p>
									<div className="mt-3 flex h-12 items-start justify-center">
										<AnimatePresence mode="wait">
											{reached > i && (
												<motion.span
													key={`${scenario}-${key}`}
													className="rounded-lg bg-white px-2.5 py-1.5 font-mono text-[10.5px] leading-snug text-ink-2 shadow-card ring-1 ring-line sm:text-[12px]"
													initial={{ opacity: 0, y: 8, scale: 0.96 }}
													animate={{ opacity: 1, y: 0, scale: 1 }}
													exit={{ opacity: 0, y: -4 }}
													transition={{ duration: 0.4, ease: EASE }}
												>
													{current[key]}
												</motion.span>
											)}
										</AnimatePresence>
									</div>
								</li>
							);
						})}
					</ol>
				</div>

				{/* Live or coming */}
				<div className="mt-4 flex h-6 items-center justify-center">
					<AnimatePresence mode="wait">
						<motion.p
							key={scenario}
							className="flex items-center gap-2 text-[12px] text-ink-3"
							initial={{ opacity: 0 }}
							animate={{ opacity: 1 }}
							exit={{ opacity: 0 }}
							transition={{ duration: 0.3 }}
						>
							{current.live ? (
								<>
									<span className="rounded bg-mint-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-mint">
										Live
									</span>
									Running today on PeerNotary
								</>
							) : (
								<>
									<span className="rounded bg-subtle px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-3">
										Coming
									</span>
									Same rule, different proof
								</>
							)}
						</motion.p>
					</AnimatePresence>
				</div>
			</div>
		</div>
	);
}

/** Home-page section: PeerNotary as a settlement layer, with the off-ramp as its first use. */
export default function SettlementLayer() {
	const reduce = useReducedMotion();
	return (
		<section className="mx-auto max-w-9xl px-6 py-20">
			<div className="grid items-center gap-14 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
				<motion.div
					initial={reduce ? false : { opacity: 0, y: 20 }}
					whileInView={{ opacity: 1, y: 0 }}
					viewport={{ once: true, margin: "-60px" }}
					transition={{ duration: 0.7, ease: EASE }}
				>
					<p className="kicker">More than an off-ramp</p>
					<h2 className="mt-5 max-w-lg text-[32px] font-bold leading-[1.15] text-ink sm:text-[40px]">
						One settlement rule for anything that can be proven.
					</h2>
					<p className="mt-5 max-w-md text-[15px] leading-relaxed text-ink-2">
						Money on-chain moves in seconds. The things it pays for happen off-chain, and the gap between them is
						usually filled with trust. PeerNotary fills it with proof.
					</p>
					<p className="mt-4 max-w-md text-[15px] leading-relaxed text-ink-2">
						Bank payments are the first proof it settles on. Expect it to do a lot more.
					</p>
					<Link
						href="/about"
						className="group mt-8 inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-accent-hover"
					>
						Read the vision
						<ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
					</Link>
				</motion.div>

				<SettlementRail />
			</div>
		</section>
	);
}
