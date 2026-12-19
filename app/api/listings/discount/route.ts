import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Please log in" }, { status: 401 });
    }

    const body = await request.json();
    const listingId = String(body.listingId || "");
    const action = body.action === "remove" ? "remove" : "set";

    if (!listingId) {
      return NextResponse.json({ error: "Missing listing" }, { status: 400 });
    }

    const admin = createAdminClient();

    const { data: listing, error: fetchError } = await admin
      .from("listings")
      .select("id, seller_id, price, original_price")
      .eq("id", listingId)
      .single();

    if (fetchError || !listing) {
      return NextResponse.json({ error: "Listing not found" }, { status: 404 });
    }

    if (listing.seller_id !== user.id) {
      return NextResponse.json({ error: "Not your listing" }, { status: 403 });
    }

    if (action === "remove") {
      if (listing.original_price == null) {
        return NextResponse.json({ success: true, price: listing.price, original_price: null });
      }

      const { error: removeError } = await admin
        .from("listings")
        .update({ price: listing.original_price, original_price: null })
        .eq("id", listingId);

      if (removeError) {
        return NextResponse.json({ error: removeError.message }, { status: 500 });
      }

      return NextResponse.json({
        success: true,
        price: listing.original_price,
        original_price: null,
      });
    }

    const newPrice = Math.round(Number(body.newPrice));
    const basePrice = Number(listing.original_price ?? listing.price);

    if (!Number.isFinite(newPrice) || newPrice <= 0) {
      return NextResponse.json({ error: "Enter a valid price" }, { status: 400 });
    }

    if (newPrice >= basePrice) {
      return NextResponse.json(
        { error: "Discount price must be lower than the original price" },
        { status: 400 }
      );
    }

    const { error: updateError } = await admin
      .from("listings")
      .update({ price: newPrice, original_price: basePrice })
      .eq("id", listingId);

    if (updateError) {
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      price: newPrice,
      original_price: basePrice,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Server error" }, { status: 500 });
  }
}