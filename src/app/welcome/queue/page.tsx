import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { inviteQueueEnabled } from "@/lib/queue-engine";
import {
  queueAccount,
  portalEnabled,
  portalHome,
  portalUrl,
  viewFor,
} from "@/lib/queue-portal";
import QueuePortal from "@/components/live/QueuePortal";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "My clinics and queue",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export default async function PortalPage({
  searchParams,
}: {
  searchParams: Promise<{ e?: string }>;
}) {
  if (!inviteQueueEnabled()) notFound();
  if (!portalEnabled()) redirect(portalUrl());
  const account = await queueAccount();
  return (
    <QueuePortal
      key={account ? viewFor(account) : "guest"}
      view={account ? viewFor(account) : ""}
      initial={account ? await portalHome(account) : null}
      loginError={(await searchParams).e === "login"}
    />
  );
}
