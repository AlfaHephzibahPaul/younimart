import { createAdminClient } from "@/lib/supabase/admin";
import { NextResponse } from "next/server";
import crypto from "crypto";

function calculateExpiry(startsAt: Date, plan: string): Date {
  const expiresAt = new Date(startsAt);
  switch (plan) {
    case "3_day":
      expiresAt.setDate(expiresAt.getDate() + 3);
      break;
    case "7_day":
      expiresAt.setDate(expiresAt.getDate() + 7);
      break;
    case "14_day":
      expiresAt.setDate(expiresAt.getDate() + 14);
      break;
    case "30_day":
      expiresAt.setDate(expiresAt.getDate() + 30);
      break;
    default:
      expiresAt.setDate(expiresAt.getDate() + 7);
  }
  return expiresAt;
}

export async function POST(request: Request) {
  try {
    const payload = await request.text();
    const signature = request.headers.get("x-paystack-signature");

    if (!signature) {
      return new Response("Missing Paystack signature", { status: 401 });
    }

    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      console.error("PAYSTACK_SECRET_KEY is missing from environment");
      return new Response("Secret key not configured", { status: 500 });
    }

    const hash = crypto
      .createHmac("sha512", secret)
      .update(payload)
      .digest("hex");

    if (hash !== signature) {
      console.warn("Invalid Paystack signature, verification failed.");
      return new Response("Invalid signature", { status: 400 });
    }

    const event = JSON.parse(payload);

    if (event.event === "charge.success") {
      const { reference, status: paymentStatus } = event.data;

      if (paymentStatus === "success" && reference) {
        const supabase = createAdminClient();

        const { data: sub, error: subError } = await supabase
          .from("subscriptions")
          .select("*")
          .eq("paystack_reference", reference)
          .maybeSingle();

        if (subError) {
          console.error("Error fetching subscription:", subError);
          return new Response("Database error", { status: 500 });
        }

        if (!sub) {
          console.warn(`No subscription record found for reference: ${reference}`);
          return new Response("Subscription not found", { status: 404 });
        }

        if (sub.status === "active") {
          return NextResponse.json({ success: true, message: "Already processed" });
        }

        const startsAt = new Date();
        const expiresAt = calculateExpiry(startsAt, sub.plan);

        const { error: subUpdateError } = await supabase
          .from("subscriptions")
          .update({
            status: "active",
            starts_at: startsAt.toISOString(),
            expires_at: expiresAt.toISOString(),
          })
          .eq("id", sub.id);

        if (subUpdateError) {
          console.error("Failed to update subscription to active:", subUpdateError);
          return new Response("Database update error", { status: 500 });
        }

        const { error: listingUpdateError } = await supabase
          .from("listings")
          .update({ status: "active" })
          .eq("id", sub.listing_id);

        if (listingUpdateError) {
          console.error("Failed to update listing status to active:", listingUpdateError);
          return new Response("Database update error", { status: 500 });
        }

        console.log(`Activated listing ${sub.listing_id} via reference ${reference}`);
      }
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error("Webhook processing error:", err);
    return new Response(err.message || "Webhook error", { status: 500 });
  }
}