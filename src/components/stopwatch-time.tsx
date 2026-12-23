"use client";

import { useEffect, useState } from "react";
import type { Stopwatch } from "../types";
import { formatSeconds, secondsOf } from "./card-utils";

function RunningTime({ stopwatch }: { stopwatch: Stopwatch }) {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);
	return formatSeconds(secondsOf(stopwatch, now));
}

/** The time on a stopwatch, counting on while it runs. */
export function StopwatchTime({ stopwatch }: { stopwatch: Stopwatch }) {
	return <span className="tabular-nums">{stopwatch.startedAt ? <RunningTime key={stopwatch.startedAt} stopwatch={stopwatch} /> : formatSeconds(stopwatch.total)}</span>;
}
