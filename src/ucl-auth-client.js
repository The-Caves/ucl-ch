// Loads Supabase SDK only when real authentication is used. No privileged keys.
import {
  UCL_SUPABASE_URL,
  UCL_SUPABASE_PUBLISHABLE_KEY,
  UCL_AUTH_REDIRECT_URL,
} from "./ucl-public-config.js";
import { createProductionAccountService } from "./production-account-service.js";
let singleton;
export async function getUclAuth() {
  if (singleton) return singleton;
  singleton = (async () => {
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.120.1?bundle");
    if (typeof createClient !== "function")
      throw Error("UCL authentication library could not be initialized");
    const client = createClient(
      UCL_SUPABASE_URL,
      UCL_SUPABASE_PUBLISHABLE_KEY,
      UCL_AUTH_REDIRECT_URL,
      {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      }
    );
    return {
      client,
      accounts: createProductionAccountService(client, {
        passwordResetRedirectTo: UCL_AUTH_REDIRECT_URL,
        emailConfirmRedirectTo: UCL_AUTH_REDIRECT_URL,
      }),
    };
  })();
  try {
    return await singleton;
  } catch (e) {
    singleton = null;
    throw e;
  }
}
