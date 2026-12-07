import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json(405, { error: "Method not allowed" });
  }

  try {
    const body = await req.json();
    const fullName = String(body.full_name ?? "").trim();
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const rollNo = String(body.roll_no ?? "").trim();
    const department = String(body.department ?? "").trim();
    const phone = String(body.phone ?? "").trim();

    if (!fullName || !email || password.length < 6) {
      return json(400, { error: "Full name, valid email, and password (min 6 chars) are required." });
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        roll_no: rollNo,
        department,
        phone,
      },
      app_metadata: { role: "student" },
    });

    if (error) {
      return json(400, { error: error.message });
    }

    await supabaseAdmin.from("activity_logs").insert({
      user_id: data.user.id,
      user_name: fullName,
      action: "STUDENT_REGISTER",
      details: `New student registered (${rollNo || email}).`,
    });

    return json(201, { user: { id: data.user.id, email: data.user.email } });
  } catch (err) {
    return json(400, { error: err instanceof Error ? err.message : "Invalid request" });
  }
});
