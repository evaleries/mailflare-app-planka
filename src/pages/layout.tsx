"use client";

import { Suspense, useState, type ReactNode } from "react";
import { AppToaster } from "@mailflare/plugin-sdk/host/components/app-toaster";
import { AuthGuard } from "@mailflare/plugin-sdk/host/components/auth/auth-guard";
import { useBranding } from "@mailflare/plugin-sdk/host/components/branding-provider";
import { MailboxProvider } from "@mailflare/plugin-sdk/host/components/mailbox-provider";
import { MailboxSelector } from "@mailflare/plugin-sdk/host/components/mailbox-selector";
import { SettingsModal } from "@mailflare/plugin-sdk/host/components/settings/settings-modal";
import { SkipToContent } from "@mailflare/plugin-sdk/host/components/skip-to-content";

/** The installation's icon and name, then the app's. The icon falls back to the default one if it cannot load. */
function Brand() {
	const branding = useBranding();
	const [failedUrl, setFailedUrl] = useState<string | null>(null);
	const src = failedUrl === branding.iconUrl ? "/icon-96.png" : branding.iconUrl;
	return (
		<div className="flex min-w-0 items-center gap-2">
			<img src={src} alt="" className="size-8 shrink-0 object-contain" onError={() => setFailedUrl(branding.iconUrl)} />
			<span className="truncate text-base font-semibold text-fg max-sm:hidden">{branding.appName}</span>
			<span aria-hidden="true" className="mx-2 h-3.5 w-px shrink-0 bg-line max-sm:hidden" />
			<h1 className="shrink-0 text-base text-fg">Planka</h1>
		</div>
	);
}

/** The frame of the Planka screens: a header with the apps menu and account menu, and the screen below it. */
export default function PlankaLayout({ children }: { children: ReactNode }) {
	return (
		<AuthGuard>
			<MailboxProvider>
				<div className="safe-area flex h-dvh flex-col overflow-hidden bg-canvas">
					<SkipToContent />
					<header className="flex h-16 w-full shrink-0 items-center justify-between gap-1 px-4 text-sm">
						<Brand />
						<div className="flex shrink-0 items-center gap-1">
							<Suspense fallback={null}><SettingsModal /></Suspense>
							<MailboxSelector />
						</div>
					</header>
					<AppToaster />
					<main id="main-content" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto focus:outline-none"><Suspense fallback={null}>{children}</Suspense></main>
				</div>
			</MailboxProvider>
		</AuthGuard>
	);
}
