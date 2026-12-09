const url = (v: string | undefined) => (v || "").trim().replace(/\/$/, "");

export const env = {
  supabaseUrl: () => url(process.env.SUPABASE_URL),
  supabaseKey: () => process.env.SUPABASE_SERVICE_ROLE_KEY || "",
  sessionSecret: () => {
    const v = process.env.SESSION_SECRET;
    if (!v) throw new Error("Missing environment variable SESSION_SECRET");
    return v;
  },
  /** EKON's own key: the password for the admin page. */
  adminSetupKey: () => process.env.ADMIN_SETUP_KEY || "",
  /** The same key the other EKON menu links carry (&k=), so only the CRM can open the page. */
  embedKey: () => process.env.EMBED_KEY || "",
  /** Local JSON file used instead of the database (local development and tests only). */
  localStore: () => process.env.A2P_LOCAL_STORE || "",
  isProd: () => process.env.NODE_ENV === "production",
};
