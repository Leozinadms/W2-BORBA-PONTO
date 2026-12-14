import { createClient } from "https://esm.sh/@supabase/supabaexport const SUPABASE_URL = "export const SUPABASE_ANON_KEY = "363636";se-js@2";

type ExpiringRecord = { id: string; photo_path: string };

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const expectedSecret = Deno.env.get("RETENTION_JOB_SECRET");
  const suppliedSecret = request.headers.get("x-retention-secret");
  if (!expectedSecret || !suppliedSecret || suppliedSecret !== expectedSecret) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return Response.json({ error: "Server configuration is incomplete" }, { status: 500 });
  }

  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  try {
    const { data: setting, error: settingsError } = await client
      .from("app_settings")
      .select("setting_value")
      .eq("setting_key", "photo_retention_days")
      .maybeSingle();
    if (settingsError) throw settingsError;

    const retentionDays = Number(setting?.setting_value ?? 0);
    if (!Number.isInteger(retentionDays) || retentionDays < 0 || retentionDays > 3650) {
      throw new Error("The configured photo retention period is invalid.");
    }
    if (retentionDays === 0) {
      return Response.json({ deleted: 0, message: "Automatic photo retention is disabled." });
    }

    const cutoff = new Date(Date.now() - retentionDays * 86400000).toISOString();
    let deleted = 0;
    while (true) {
      const { data: records, error: recordsError } = await client
        .from("operational_records")
        .select("id,photo_path")
        .lt("received_at", cutoff)
        .order("received_at", { ascending: true })
        .limit(100);
      if (recordsError) throw recordsError;
      const batch = (records || []) as ExpiringRecord[];
      if (!batch.length) break;

      const { error: storageError } = await client.storage
        .from("operational-photos")
        .remove(batch.map((record) => record.photo_path));
      if (storageError) throw storageError;

      const { error: deleteError } = await client
        .from("operational_records")
        .delete()
        .in("id", batch.map((record) => record.id));
      if (deleteError) throw deleteError;
      deleted += batch.length;
    }

    return Response.json({ deleted, cutoff });
  } catch (error) {
    console.error("Retention cleanup failed:", error);
    return Response.json({ error: "Retention cleanup failed." }, { status: 500 });
  }
});
