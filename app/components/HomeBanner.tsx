import Image from "next/image";

export default function HomeBanner({ preview = false }: { preview?: boolean }) {
  const Heading = preview ? "h1" : "h2";
  const Detail = preview ? "h2" : "h3";

  return (
    <section className={`${preview ? "pt-2 sm:pt-4 pb-8 sm:pb-12" : "py-8 sm:py-12"} bg-[#FBF9F5]`}>
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6">
        <div className="rounded-3xl p-8 sm:p-12 lg:p-14 bg-[#1A2F25] text-white relative overflow-hidden border border-[#2D4A3E] shadow-lg">
          <div className="absolute top-0 right-0 w-96 h-96 bg-[#C25E38]/20 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-0 w-80 h-80 bg-[#D4A373]/10 rounded-full blur-3xl pointer-events-none" />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center relative z-10">
            <div className="lg:col-span-7 flex flex-col gap-4 text-center lg:text-left">
              <div className="inline-flex items-center justify-center lg:justify-start gap-2 text-[11px] font-extrabold uppercase tracking-widest text-[#D4A373]">
                {preview ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                    <span>OFFICIAL LAUNCH &middot; COLLECTION PREVIEW</span>
                  </>
                ) : (
                  <>
                    <span aria-hidden="true">🇰🇷</span>
                    <span>DIRECT DISPATCH FROM KOREA</span>
                  </>
                )}
              </div>

              <Heading
                className="text-3xl sm:text-4xl lg:text-[44px] font-serif font-bold leading-tight"
                style={{ fontFamily: "Georgia, serif" }}
              >
                {preview && <span className="text-[#D4A373] block mb-1">Opening Soon.</span>}
                <span className="text-white">All Products Made in Korea.</span>
              </Heading>

              <p className="text-xs sm:text-sm text-white/85 leading-relaxed max-w-xl mx-auto lg:mx-0 font-normal">
                {preview
                  ? "Discover products made in Korea and curated in Seoul. Direct international shipping from Korea is coming soon."
                  : "Explore products made in Korea, curated in Seoul and shipped directly from Korea with international tracking."}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-6 mt-2 border-t border-white/15 text-left max-w-lg">
                <div className="flex items-start gap-2.5">
                  <span aria-hidden="true" className="text-base shrink-0">🏛️</span>
                  <div>
                    <Detail className="text-xs font-bold text-[#D4A373]">Made in Korea</Detail>
                    <p className="text-[11px] text-white/70 leading-snug mt-0.5">
                      Products from Korean makers, brands and manufacturers.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <span aria-hidden="true" className="text-base shrink-0">✈️</span>
                  <div>
                    <Detail className="text-xs font-bold text-[#D4A373]">
                      {preview ? "Shipping From Korea" : "Tracked Shipping"}
                    </Detail>
                    <p className="text-[11px] text-white/70 leading-snug mt-0.5">
                      {preview
                        ? "International shipping opens at launch."
                        : "Get a tracking number for each parcel."}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 relative w-full aspect-4/3 rounded-2xl overflow-hidden shadow-2xl border border-white/20 bg-[#243E32] group">
              <Image
                src="/assets/korean_silk_taegeukgi_luxury_texture.jpg"
                alt="Made in Korea - Natural Korean Silk Woven Taegeukgi"
                fill
                preload={preview}
                sizes="(max-width: 1024px) 100vw, 500px"
                className="object-cover transition-transform duration-700 group-hover:scale-105"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
