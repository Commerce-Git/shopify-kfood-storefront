export interface ArtistProfile {
  slug: string;
  name: string;
  nameEn: string;
  discipline: string;
  location: string;
  bio: string;
  avatar: string;
  coverImage: string;
  specialties: string[];
  established?: string;
  instagram?: string;
}

// Vendor to Slug mapping dictionary for common Korean vendor names
const VENDOR_TO_SLUG_MAP: Record<string, string> = {
  "BlankSeoul": "blank-seoul",
  "Blank Seoul": "blank-seoul",
  "블랭크서울": "blank-seoul",
  "Soyo Studio": "soyo-studio",
  "Soyo": "soyo-studio",
  "소요": "soyo-studio",
  "소요 스튜디오": "soyo-studio",
  "바늘꽃 라라비": "lalavi",
  "바늘꽃라라비": "lalavi",
  "Lalabi": "lalavi",
  "Lalabi Studio": "lalavi",
  "LALAVI": "lalavi",
  "Lalavi": "lalavi",
  "lalabi": "lalavi",
  "lalavi": "lalavi",
  "까마귀 수장고": "kkamagwi",
  "까마귀수장고": "kkamagwi",
  "Kkamagwi": "kkamagwi",
  "Kkamagwi Atelier": "kkamagwi",
  "미유": "miyu",
  "Miyu": "miyu",
  "Miyu Art Atelier": "miyu",
  "소심한곰손": "sosimhan-gomson",
  "소심한 곰손": "sosimhan-gomson",
  "Sosimhan Gomson": "sosimhan-gomson",
};

/**
 * Extract consistent artist info (slug, name, nameKo) from product vendor and tags
 */
export function extractArtistFromProduct(product: {
  vendor?: string;
  tags?: string[];
}): { slug: string; name: string; nameKo?: string } {
  const vendor = (product.vendor || "").trim();
  const tags = Array.isArray(product.tags) ? product.tags : [];

  let nameEn = "";
  let nameKo = "";

  for (const tag of tags) {
    const trimmed = tag.trim();
    if (trimmed.toLowerCase().startsWith("artist:")) {
      nameEn = trimmed.replace(/^artist:\s*/i, "").trim();
    } else if (trimmed.toLowerCase().startsWith("artist-ko:")) {
      nameKo = trimmed.replace(/^artist-ko:\s*/i, "").trim();
    }
  }

  let primaryName = nameEn || vendor || "Blank Seoul";
  if (primaryName.toLowerCase() === "soyo") {
    primaryName = "Soyo Studio";
  }
  const slug = getArtistSlug(nameEn || vendor);

  return {
    slug,
    name: primaryName,
    nameKo: nameKo || undefined,
  };
}


/**
 * Get slug from vendor name with automatic fallback (Shopify-standard handleize)
 */
export function getArtistSlug(vendor: string = ""): string {
  const trimmed = (vendor || "").trim();
  if (!trimmed) return "blank-seoul";
  if (Object.hasOwn(VENDOR_TO_SLUG_MAP, trimmed)) {
    return VENDOR_TO_SLUG_MAP[trimmed];
  }
  // Generic slug generator: preserve word unity (CamelCase), convert spaces/symbols to hyphens
  return (
    trimmed
      .toLowerCase()
      .replace(/[^\w\s가-힣-]/g, "") // Safe Korean & alphanumeric with trailing hyphen
      .replace(/[\s_]+/g, "-")        // Replace spaces & underscores with single hyphen
      .replace(/^-+|-+$/g, "") || "blank-seoul"
  );
}

export function getArtistBySlug(slug: string, rawVendor?: string): ArtistProfile {
  const normalized = slug.toLowerCase();

  // Use rawVendor if available, or reverse-lookup in VENDOR_TO_SLUG_MAP, otherwise reconstruct title from slug
  let displayName = rawVendor?.trim();
  if (!displayName) {
    const reverseEntry = Object.entries(VENDOR_TO_SLUG_MAP).find(([, s]) => s === normalized);
    if (reverseEntry) {
      displayName = reverseEntry[0];
    } else {
      displayName = slug
        .split("-")
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(" ");
    }
  }

  return {
    slug: normalized,
    name: displayName,
    nameEn: displayName,
    discipline: "Korean Products & Design",
    location: "South Korea",
    bio: `Explore products made in Korea and shipped from Korea through Blank Seoul.`,
    avatar: "/assets/blank_seoul_symbol.png",
    coverImage: "/assets/korean_artisan_crafts_hero.jpg",
    specialties: ["Made in Korea", "Authentic Quality", "Verified Studio"],
  };
}

export interface ArtistAccount {
  artist_name: string | null;
  artist_name_en: string | null;
  avatar_url: string | null;
}

export type StudioProfile = Pick<ArtistProfile, 'slug' | 'name' | 'nameEn' | 'avatar' | 'location'>;

export interface Studio {
  profile: StudioProfile;
  vendors: string[];
}

export interface ArtistDirectory {
  studios: Studio[];
  bySlug: Map<string, Studio>;
  byVendor: Map<string, Studio>;
}

// Admin's all-products selector can also be an active, approved artist_accounts row.
function isAdminSelector(name: string | null) {
  const value = name?.normalize('NFKC').trim() ?? '';
  return /^__ALL__$/i.test(value) || /관리자[\s_-]*모드/.test(value);
}

// Only an account creates a public studio. A URL alias is not proof of a vendor match.
export function groupStudios(accounts: ArtistAccount[]): ArtistDirectory {
  const bySlug = new Map<string, Studio>();
  const byVendor = new Map<string, Studio>();
  for (const row of accounts) {
    if (isAdminSelector(row.artist_name) || isAdminSelector(row.artist_name_en)) continue;
    const name = row.artist_name?.trim() || row.artist_name_en?.trim();
    if (!name) continue;
    const slug = getArtistSlug(name);
    const profile = {
      slug, name, nameEn: row.artist_name_en?.trim() || name,
      avatar: row.avatar_url || '/assets/blank_seoul_symbol.png', location: 'South Korea',
    };
    bySlug.set(slug, { profile, vendors: [name] });
  }

  // Reserve primary slugs before assigning translations and legacy vendor spellings.
  const studios = [...bySlug.values()];
  for (const studio of studios) {
    const alias = getArtistSlug(studio.profile.nameEn);
    if (!bySlug.has(alias)) bySlug.set(alias, studio);
    if (bySlug.get(alias) === studio && !studio.vendors.includes(studio.profile.nameEn)) {
      studio.vendors.push(studio.profile.nameEn);
    }
  }
  for (const [name, slug] of Object.entries(VENDOR_TO_SLUG_MAP)) {
    const studio = bySlug.get(slug);
    if (studio && !studio.vendors.includes(name)) studio.vendors.push(name);
  }
  for (const studio of studios) {
    for (const vendor of studio.vendors) byVendor.set(vendor, studio);
  }
  const collator = new Intl.Collator('en', { sensitivity: 'base' });
  studios.sort((a, b) => collator.compare(a.profile.nameEn, b.profile.nameEn) ||
    a.profile.slug.localeCompare(b.profile.slug, 'en'));
  return { studios, bySlug, byVendor };
}

export function findStudio(directory: ArtistDirectory, slug: string) {
  try {
    return directory.bySlug.get(decodeURIComponent(slug).toLowerCase());
  } catch {
    return undefined;
  }
}
