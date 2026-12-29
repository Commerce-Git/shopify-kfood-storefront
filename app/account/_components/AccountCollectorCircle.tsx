import NewsletterSignup from "@/app/components/NewsletterSignup";

export default function AccountCollectorCircle({ email }: { email: string }) {
  return (
    <div className="mb-8 sm:mb-10 bg-white rounded-3xl p-8 sm:p-10 border border-stone-200/80 shadow-xs text-center">
      <div className="max-w-lg mx-auto">
        <span className="text-xs font-bold uppercase tracking-widest text-[#C77B4A] block mb-1.5">
          STUDIO ALERTS & CURATION
        </span>
        <h2
          className="text-xl sm:text-2xl font-extrabold text-[#18181B] mb-2 tracking-tight"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          Join the Collector Circle
        </h2>
        <p className="text-xs sm:text-sm text-stone-500 leading-relaxed mb-6 max-w-md mx-auto">
          Get updates on new products from the Korean makers and brands you follow.
        </p>

        <NewsletterSignup email={email} variant="account" />
      </div>
    </div>
  );
}
