import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next");
  // Accept only local absolute paths. Concatenating an unchecked @host value
  // would turn our origin into URL credentials and redirect to that host.
  const safeNext = next?.startsWith("/") && !next.startsWith("//") &&
    !/[\\\u0000-\u0020\u007f]/.test(next) ? next : "/account";

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error && data.user) {
      const user = data.user;
      if (!user.email || !user.email_confirmed_at) {
        await supabase.auth.signOut({ scope: "local" });
        return NextResponse.redirect(`${origin}/account/login?error=auth_failed`);
      }
      const metadata = user.user_metadata;
      const name = typeof metadata?.full_name === "string" ? metadata.full_name.trim().split(/\s+/) : [];
      const { error: profileError } = await supabaseAdmin.from("storefront_customers").upsert({
        id: user.id,
        email: user.email,
        first_name: name[0] || null,
        last_name: name.slice(1).join(" ") || null,
        avatar_url: typeof metadata?.avatar_url === "string" ? metadata.avatar_url : null,
        marketing_consent: false,
      }, { onConflict: "id", ignoreDuplicates: true });
      if (profileError) {
        console.error("Customer profile creation failed", profileError.code);
        await supabase.auth.signOut({ scope: "local" });
        return NextResponse.redirect(`${origin}/account/login?error=auth_failed`);
      }

      return NextResponse.redirect(`${origin}${safeNext}`);
    }
  }

  // Auth error — redirect to login with error
  return NextResponse.redirect(`${origin}/account/login?error=auth_failed`);
}
