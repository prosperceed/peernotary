"use client";

import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";

const EASE = [0.16, 1, 0.3, 1] as const;
const HOLD_MS = 7000;

/** What PeerNotary does today, then what it is. The hero moves between the two. */
const MESSAGES = [
	{
		title: "Swap USDC and fiat with escrow that pays on proof.",
		body: "PeerNotary locks the seller's USDC on Arc and releases it only when the buyer's bank payment is proven. Buy from funded offers or sell at your own rate, paying from your local bank.",
	},
	{
		title: "Programmable money that settles on real-world proof.",
		body: "Underneath the swap is a trust and settlement layer: value waits in escrow and moves only when what happened off-chain is proven. USDC and fiat is where it starts.",
	},
];

/**
 * Both messages sit in the same grid cell, so the hero never changes height.
 * Each line of the headline rises in with a soft blur; the inactive message is
 * hidden from assistive tech. Hovering or focusing pauses the cycle.
 */
export default function HeroMessage() {
	const reduce = useReducedMotion();
	const [active, setActive] = useState(0);
	const [paused, setPaused] = useState(false);

	useEffect(() => {
		if (reduce || paused) return;
		const timer = window.setTimeout(() => setActive((i) => (i + 1) % MESSAGES.length), HOLD_MS);
		return () => window.clearTimeout(timer);
	}, [active, paused, reduce]);

	return (
		<div onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
			<h1 className="grid max-w-xl text-[38px] font-bold leading-[1.1] text-ink sm:text-[48px] lg:text-[52px]">
				{MESSAGES.map((m, i) => (
					<span key={m.title} aria-hidden={i !== active} className="[grid-area:1/1]">
						{m.title.split(" ").map((word, w) => (
							<motion.span
								key={`${word}-${w}`}
								className="inline-block whitespace-pre"
								initial={false}
								animate={
									i === active
										? { opacity: 1, y: 0, filter: "blur(0px)" }
										: { opacity: 0, y: reduce ? 0 : -10, filter: reduce ? "blur(0px)" : "blur(6px)" }
								}
								transition={{ duration: 0.6, ease: EASE, delay: i === active && !reduce ? 0.25 + w * 0.04 : w * 0.015 }}
							>
								{word}{" "}
							</motion.span>
						))}
					</span>
				))}
			</h1>

			<div className="mt-6 grid max-w-lg text-[15px] leading-relaxed text-ink-2">
				{MESSAGES.map((m, i) => (
					<motion.p
						key={m.body}
						aria-hidden={i !== active}
						className="[grid-area:1/1]"
						initial={false}
						animate={{ opacity: i === active ? 1 : 0, y: i === active || reduce ? 0 : 6 }}
						transition={{ duration: 0.6, ease: EASE, delay: i === active ? 0.45 : 0 }}
					>
						{m.body}
					</motion.p>
				))}
			</div>

			<div className="mt-6 flex items-center gap-2" role="tablist" aria-label="Hero message">
				{MESSAGES.map((m, i) => (
					<button
						key={m.title}
						type="button"
						role="tab"
						aria-selected={i === active}
						aria-label={i === 0 ? "What it does" : "What it is"}
						onClick={() => setActive(i)}
						className="relative h-1 w-10 overflow-hidden rounded-full bg-line-strong/70"
					>
						{i === active && (
							<motion.span
								key={`${active}-${paused}`}
								className="absolute inset-y-0 left-0 rounded-full bg-accent"
								initial={{ width: reduce || paused ? "100%" : "0%" }}
								animate={{ width: "100%" }}
								transition={{ duration: reduce || paused ? 0 : HOLD_MS / 1000, ease: "linear" }}
							/>
						)}
					</button>
				))}
			</div>
		</div>
	);
}
