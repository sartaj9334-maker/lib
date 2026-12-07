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
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!jwt) {
      return json(401, { error: "Missing authorization token." });
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { data: userRes, error: authErr } = await supabaseAdmin.auth.getUser(jwt);
    if (authErr || !userRes?.user) {
      return json(401, { error: "Invalid or expired session." });
    }

    const callerId = userRes.user.id;
    const { data: callerProfile, error: profErr } = await supabaseAdmin
      .from("profiles")
      .select("id, full_name, role, status")
      .eq("id", callerId)
      .single();

    if (profErr || !callerProfile || callerProfile.status !== "active" || callerProfile.role !== "admin") {
      return json(403, { error: "Admin privileges required." });
    }

    const body = await req.json();
    const action = String(body.action ?? "");

    if (action === "create_user") {
      const fullName = String(body.full_name ?? "").trim();
      const email = String(body.email ?? "").trim().toLowerCase();
      const password = String(body.password ?? "");
      const role = String(body.role ?? "librarian").trim();
      const rollNo = String(body.roll_no ?? "").trim();
      const department = String(body.department ?? "").trim();
      const phone = String(body.phone ?? "").trim();

      if (!["admin", "librarian", "student"].includes(role)) {
        return json(400, { error: "Invalid role." });
      }
      if (!fullName || !email || password.length < 6) {
        return json(400, { error: "Name, email, and password (min 6 chars) are required." });
      }

      const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
          roll_no: rollNo,
          department,
          phone,
        },
        app_metadata: { role },
      });
      if (createErr) {
        return json(400, { error: createErr.message });
      }

      await supabaseAdmin
        .from("profiles")
        .upsert({
          id: created.user.id,
          full_name: fullName,
          email,
          role,
          roll_no: rollNo,
          department,
          phone,
          status: "active",
        });

      await supabaseAdmin.from("activity_logs").insert({
        user_id: callerId,
        user_name: callerProfile.full_name,
        action: "CREATE_USER",
        details: `Created ${role} account for ${fullName}.`,
      });

      return json(201, { user_id: created.user.id });
    }

    if (action === "update_status") {
      const targetId = String(body.user_id ?? "");
      const status = String(body.status ?? "");
      if (!targetId || !["active", "inactive"].includes(status)) {
        return json(400, { error: "Valid user_id and status are required." });
      }
      if (targetId === callerId && status === "inactive") {
        return json(400, { error: "You cannot deactivate your own admin account." });
      }

      const { data: target, error: tErr } = await supabaseAdmin
        .from("profiles")
        .update({ status })
        .eq("id", targetId)
        .select("full_name, role")
        .single();
      if (tErr || !target) {
        return json(404, { error: tErr?.message ?? "User not found." });
      }

      await supabaseAdmin.auth.admin.updateUserById(targetId, {
        ban_duration: status === "inactive" ? "876000h" : "none",
      });

      await supabaseAdmin.from("activity_logs").insert({
        user_id: callerId,
        user_name: callerProfile.full_name,
        action: "UPDATE_USER",
        details: `Updated ${target.role} "${target.full_name}" (Status: ${status}).`,
      });

      return json(200, { message: `Account updated to ${status}.` });
    }

    if (action === "delete_user") {
      const targetId = String(body.user_id ?? "");
      if (!targetId) {
        return json(400, { error: "user_id is required." });
      }
      if (targetId === callerId) {
        return json(400, { error: "Cannot delete your own account." });
      }

      const { count } = await supabaseAdmin
        .from("issues")
        .select("*", { count: "exact", head: true })
        .eq("student_id", targetId)
        .eq("status", "issued");

      if ((count ?? 0) > 0) {
        return json(400, { error: "Cannot delete student with unreturned books." });
      }

      const { data: target } = await supabaseAdmin
        .from("profiles")
        .select("full_name, role")
        .eq("id", targetId)
        .single();

      const { error: delErr } = await supabaseAdmin.auth.admin.deleteUser(targetId);
      if (delErr) {
        return json(400, { error: delErr.message });
      }

      await supabaseAdmin.from("activity_logs").insert({
        user_id: callerId,
        user_name: callerProfile.full_name,
        action: "DELETE_USER",
        details: `Removed ${target?.role ?? "user"} "${target?.full_name ?? targetId}".`,
      });

      return json(200, { message: "User deleted." });
    }

    return json(400, { error: "Unsupported action." });
  } catch (err) {
    return json(400, { error: err instanceof Error ? err.message : "Bad request" });
  }
});
