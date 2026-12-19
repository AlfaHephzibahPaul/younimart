import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const admin = createAdminClient();
    const nowIso = new Date().toISOString();

    // Subscriptions whose plan has run out
    const { data: ended, error: endedError } = await admin
      .from("subscriptions")
      .select("listing_id")
      .eq("status", "active")
      .lt("expires_at", nowIso);

    if (endedError) {
      console.error("Expiry: could not read subscriptions", endedError);
      return NextResponse.json({ error: endedError.message }, { status: 500 });
    }

    const endedIds = Array.from(new Set((ended ?? []).map((s) => s.listing_id)));

    if (endedIds.length === 0) {
      return NextResponse.json({ success: true, expired: 0 });
    }

    // Skip listings that were renewed and still have a running plan
    const { data: stillCovered, error: coveredError } = await admin
      .from("subscriptions")
      .select("listing_id")
      .in("listing_id", endedIds)
      .eq("status", "active")
      .gte("expires_at", nowIso);

    if (coveredError) {
      console.error("Expiry: could not check renewals", coveredError);
      return NextResponse.json({ error: coveredError.message }, { status: 500 });
    }

    const covered = new Set((stillCovered ?? []).map((s) => s.listing_id));
    const toExpire = endedIds.filter((id) => !covered.has(id));

    if (toExpire.length === 0) {
      return NextResponse.json({ success: true, expired: 0 });
    }

    const { data: updated, error: updateError } = await admin
      .from("listings")
      .update({ status: "expired" })
      .in("id", toExpire)
      .eq("status", "active")
      .select("id");

    if (updateError) {
      console.error("Expiry: could not expire listings", updateError);
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, expired: updated?.length ?? 0 });
  } catch (err: any) {
    console.error("Expiry job failed:", err);
    return NextResponse.json({ error: err.message || "Server error" }, { status: 500 });
  }
}