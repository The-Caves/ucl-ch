import { createProvisionHandler } from "./handler.mjs";

Deno.serve(
  createProvisionHandler({
    url: Deno.env.get("SUPABASE_URL"),
    anonKey: Deno.env.get("SUPABASE_ANON_KEY"),
    adminKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  })
);
