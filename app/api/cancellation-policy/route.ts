import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const { data, error } = await supabaseAdmin.from("settings").select("value").eq("key", "app_config").single();
  const hours = data?.value?.order_buffer_hours ?? 3;
  if (error || !Number.isInteger(hours) || hours < 0) {
    return NextResponse.json({ hours: null }, { status: 503 });
  }
  return NextResponse.json({ hours }, { headers: { "Cache-Control": "no-store" } });
}
