import { Suspense } from "react";
import CategoryPills from "@/components/CategoryPills";
import Hero from "@/components/Hero";
import ListingCard from "@/components/ListingCard";
import Navbar from "@/components/Navbar";
import { FUD_UNIVERSITY_SLUG } from "@/lib/constants";
import { createClient } from "@/lib/supabase/server";
import type { Listing } from "@/types";

export type ListingWithSeller = Listing & {
  seller: { full_name: string; is_verified?: boolean } | null;
};

type HomeProps = {
  searchParams: Promise<{
    q?: string;
    category?: string;
  }>;
};

function EmptyListings() {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 200 160"
        className="mb-6 h-40 w-48 text-brand-green/30"
        aria-hidden="true"
      >
        <rect x="20" y="40" width="160" height="100" rx="12" fill="currentColor" opacity="0.15" />
        <rect x="35" y="55" width="60" height="45" rx="6" fill="currentColor" opacity="0.25" />
        <rect x="105" y="55" width="60" height="20" rx="4" fill="currentColor" opacity="0.25" />
        <rect x="105" y="85" width="40" height="15" rx="4" fill="currentColor" opacity="0.2" />
        <circle cx="100" cy="25" r="18" fill="currentColor" opacity="0.2" />
        <path d="M90 25 L100 15 L110 25 L100 35 Z" fill="currentColor" opacity="0.35" />
      </svg>
      <h2 className="text-xl font-semibold text-gray-800">
        No listings yet. Be the first to post something!
      </h2>
      <p className="mt-2 max-w-md text-sm text-gray-500">
        The FUD marketplace is ready — sign up, get verified, and share what you
        have with fellow students.
      </p>
    </div>
  );
}

async function getListings(
  query?: string,
  category?: string
): Promise<ListingWithSeller[]> {
  try {
    const supabase = await createClient();

    let listingsQuery = supabase
      .from("listings")
      .select("*, seller:profiles!seller_id(full_name, is_verified)")
      .eq("status", "active")
      .order("created_at", { ascending: false });

    // Normalize category checks to account for variations like Clothing vs Fashion
    if (category === "Deals") {
      listingsQuery = listingsQuery.not("original_price", "is", null);
    } else if (category && category !== "All" && category !== "all") {
      let targetCat = category.trim();
      if (targetCat === "Fashion") {
        listingsQuery = listingsQuery.in("category", ["Fashion", "Clothing"]);
      } else {
        listingsQuery = listingsQuery.eq("category", targetCat);
      }
    }

    if (query?.trim()) {
      const q = query.trim();
      listingsQuery = listingsQuery.or(`title.ilike.%${q}%,description.ilike.%${q}%`);
    }

    const { data, error } = await listingsQuery;

    if (error) {
      console.error("Supabase data load error:", error.message);
      return [];
    }

    const rawListings = (data as any) ?? [];
    const bucketName = "listing-images";

    // Direct manual fallback to match your exact project config domain
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://your-project.supabase.co";

    return rawListings.map((listing: any) => {
      if (!listing.image_url) {
        return listing;
      }

      if (listing.image_url.startsWith("http")) {
        return listing;
      }

      // Explicitly construct the public CDN asset path
      const publicUrl = `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/${bucketName}/${listing.image_url}`;

      return {
        ...listing,
        image_url: publicUrl,
      };
    });
  } catch (catchErr) {
    console.error("Network connection breakdown inside server-side getListings:", catchErr);
    return [];
  }
}

export default async function HomePage({ searchParams }: HomeProps) {
  const params = await searchParams;
  const listings = await getListings(params.q, params.category);

  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar />
      <Suspense fallback={<div className="h-48 bg-brand-green" />}>
        <Hero defaultQuery={params.q} />
      </Suspense>

      <main className="mx-auto max-w-7xl px-4 py-8">
        <Suspense fallback={<div className="h-10" />}>
          <CategoryPills activeCategory={params.category ?? "All"} />
        </Suspense>

        {listings.length === 0 ? (
          <EmptyListings />
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {listings.map((listing) => (
              <ListingCard key={listing.id} listing={listing} />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}