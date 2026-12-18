/**
 * UCL production account service (not wired into the local-demo UI).
 * Pass an initialized @supabase/supabase-js v2 client using ONLY the publishable key.
 * No roles are accepted from signup or profile edits. Privileges are server-managed.
 */
const NAME_LIMIT = 80;
const userEmail = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase();
const safeName = (value) => String(value ?? "").trim();
const allowedProfileFields = new Set([
  "display_name",
  "username",
  "city",
  "state",
  "avatar_url",
  "discoverable",
]);
function expect(result) {
  if (result?.error) throw result.error;
  return result?.data ?? null;
}
function validEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
function passwordInput(value) {
  if (typeof value !== "string" || value.length < 12 || value.length > 256)
    throw Error("Password must contain 12–256 characters");
  return value;
}
function validateProfile(profile) {
  if (profile === null || typeof profile !== "object" || Array.isArray(profile))
    throw Error("Profile fields must be an object");
  const fields = Object.keys(profile);
  if (!fields.length || fields.some((k) => !allowedProfileFields.has(k)))
    throw Error("Only editable profile fields can be changed");
  const changes = {};
  for (const field of fields) {
    const v = profile[field];
    if (field === "discoverable") {
      if (typeof v !== "boolean") throw Error("Discoverable must be boolean");
      changes[field] = v;
      continue;
    }
    if (v !== null && typeof v !== "string") throw Error("Profile text must be a string");
    changes[field] = v === null ? null : v.trim();
    if (
      field === "display_name" &&
      (!changes[field] || changes[field].length < 2 || changes[field].length > NAME_LIMIT)
    )
      throw Error("Display name must be 2–80 characters");
    if (
      field === "username" &&
      changes[field] !== null &&
      !/^[a-z0-9_]{3,24}$/.test(changes[field])
    )
      throw Error("Username must use 3–24 lowercase letters, digits or underscores");
    if (["city", "state"].includes(field) && changes[field]?.length > 100)
      throw Error("Location is too long");
    if (
      field === "avatar_url" &&
      changes[field] !== null &&
      (!/^https:\/\//.test(changes[field]) || changes[field].length > 2048)
    )
      throw Error("Avatar URL must be HTTPS");
  }
  return changes;
}
export function createProductionAccountService(
  supabase,
  { passwordResetRedirectTo, emailConfirmRedirectTo } = {}
) {
  if (!supabase?.auth?.signUp || !supabase?.auth?.getUser || !supabase?.from || !supabase?.rpc)
    throw Error("A configured Supabase client is required");
  return {
    async signUp({
      email,
      password,
      confirmPassword,
      firstName,
      lastName,
      city = "",
      state = "",
      registrationKind = "player",
      requestedRole = "",
      directorStatement = "",
    }) {
      const normalized = userEmail(email),
        first = safeName(firstName),
        last = safeName(lastName);
      if (!validEmail(normalized)) throw Error("Enter a valid email address");
      passwordInput(password);
      if (password !== confirmPassword) throw Error("Passwords must match");
      if (!first || first.length > 39 || !last || last.length > 40)
        throw Error("Enter your first and last name");
      const locationCity = safeName(city),
        locationState = safeName(state).toUpperCase();
      if (
        !locationCity ||
        locationCity.length > 100 ||
        ![
          "AL",
          "AK",
          "AZ",
          "AR",
          "CA",
          "CO",
          "CT",
          "DE",
          "DC",
          "FL",
          "GA",
          "HI",
          "ID",
          "IL",
          "IN",
          "IA",
          "KS",
          "KY",
          "LA",
          "ME",
          "MD",
          "MA",
          "MI",
          "MN",
          "MS",
          "MO",
          "MT",
          "NE",
          "NV",
          "NH",
          "NJ",
          "NM",
          "NY",
          "NC",
          "ND",
          "OH",
          "OK",
          "OR",
          "PA",
          "RI",
          "SC",
          "SD",
          "TN",
          "TX",
          "UT",
          "VT",
          "VA",
          "WA",
          "WV",
          "WI",
          "WY",
        ].includes(locationState)
      )
        throw Error("Enter your city and state");
      if (!["player", "director"].includes(registrationKind))
        throw Error("Invalid registration type");
      const statement = safeName(directorStatement);
      if (
        registrationKind === "director" &&
        (!["local", "state"].includes(requestedRole) ||
          statement.length < 15 ||
          statement.length > 1200)
      )
        throw Error("Choose a director role and describe your experience");
      const request =
        registrationKind === "director"
          ? { requested_director_role: requestedRole, director_statement: statement }
          : {};

      const data = expect(
        await supabase.auth.signUp({
          email: normalized,
          password,
          options: {
            data: {
              first_name: first,
              last_name: last,
              display_name: first + " " + last,
              city: locationCity,
              state: locationState,
              registration_kind: registrationKind,
              ...request,
            },
            ...(emailConfirmRedirectTo ? { emailRedirectTo: emailConfirmRedirectTo } : {}),
          },
        })
      );
      // An email confirmation may be required; do not claim the user is signed in.
      return { userId: data?.user?.id ?? null, emailConfirmationRequired: !data?.session };
    },
    async resendConfirmation(email) {
      const normalized = userEmail(email);
      if (!validEmail(normalized)) throw Error("Enter a valid email address");
      expect(
        await supabase.auth.resend({
          type: "signup",
          email: normalized,
          options: emailConfirmRedirectTo ? { emailRedirectTo: emailConfirmRedirectTo } : {},
        })
      );
    },
    async signIn({ email, password }) {
      const normalized = userEmail(email);
      if (!validEmail(normalized) || typeof password !== "string" || !password)
        throw Error("Email and password are required");
      const data = expect(await supabase.auth.signInWithPassword({ email: normalized, password }));
      return { userId: data?.user?.id ?? null, authenticated: Boolean(data?.session) };
    },
    async sendPasswordReset(email) {
      const normalized = userEmail(email);
      if (!validEmail(normalized)) throw Error("Enter a valid email address");
      const options = passwordResetRedirectTo ? { redirectTo: passwordResetRedirectTo } : {};
      expect(await supabase.auth.resetPasswordForEmail(normalized, options));
      return true;
    },
    async signOut() {
      expect(await supabase.auth.signOut());
      return true;
    },
    async loadMyAccount({ client = supabase, accessToken, expectedUserId } = {}) {
      // getUser validates the current auth token against the auth server.
      const result = await supabase.auth.getUser(accessToken);
      if (result.error) throw result.error;
      const user = result.data?.user;
      if (expectedUserId && user?.id !== expectedUserId)
        throw Error("Account changed. Sign in again.");
      if (!user) return null;
      const profile = expect(
        await client
          .from("profiles")
          .select(
            "id,display_name,first_name,last_name,account_kind,username,city,state,avatar_url,discoverable"
          )
          .eq("id", user.id)
          .single()
      );
      const access = expect(await client.rpc("get_my_access"));
      if (expectedUserId && (profile?.id !== expectedUserId || access?.user_id !== expectedUserId))
        throw Error("Account changed. Sign in again.");
      return {
        user: {
          id: user.id,
          email: user.email ?? null,
          emailConfirmed: Boolean(user.email_confirmed_at),
        },
        profile,
        access,
      };
    },
    async editMyProfile(profile) {
      const data = validateProfile(profile);
      const result = await supabase.auth.getUser();
      if (result.error) throw result.error;
      if (!result.data?.user?.id) throw Error("Sign in before updating your profile");
      return expect(
        await supabase
          .from("profiles")
          .update(data)
          .eq("id", result.data.user.id)
          .select(
            "id,display_name,first_name,last_name,account_kind,username,city,state,avatar_url,discoverable"
          )
          .single()
      );
    },
    watchSession(listener) {
      if (typeof listener !== "function") throw Error("A session listener is required");
      const response = supabase.auth.onAuthStateChange((event, session) =>
        listener({
          event,
          signedIn: Boolean(session?.user),
          userId: session?.user?.id ?? null,
        })
      );
      return () => response?.data?.subscription?.unsubscribe?.();
    },
  };
}
