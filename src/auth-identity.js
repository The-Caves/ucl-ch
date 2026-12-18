// A session identity is a local invalidation boundary, never an authorization grant.
// Each identity transition (including sign-out and A -> B -> A) gets a new scope.
export function createAuthIdentityBoundary(onChange = () => {}) {
  let scope = Object.freeze({ actor: null });
  return {
    observe(session) {
      const actor = session?.user?.id || null;
      if (actor === scope.actor) return false;
      const previous = scope;
      scope = Object.freeze({ actor });
      onChange(scope, previous);
      return true;
    },
    capture(actor) {
      return actor && scope.actor === actor ? scope : null;
    },
    current(candidate) {
      return Boolean(candidate?.actor && candidate === scope);
    },
    snapshot() {
      return scope;
    },
  };
}

export function changedIdentityError() {
  return Object.assign(Error("Account changed. Sign in and review the details again."), {
    code: "UCL_ACCOUNT_CHANGED",
  });
}

// Called at the SDK's bearer-token boundary, not merely before constructing a
// query. A refresh for the same account can supply a new token, but a request
// reviewed under A can never pick up B's bearer from shared storage.
export function identityAccessToken(boundary, scope, getSession) {
  return async () => {
    if (!boundary.current(scope)) throw changedIdentityError();
    const { data, error } = await getSession();
    if (!boundary.current(scope)) throw changedIdentityError();
    if (error) throw error;
    const session = data?.session;
    if (session?.user?.id !== scope.actor) {
      boundary.observe(session);
      throw changedIdentityError();
    }
    const token = session.access_token;
    // The JWT subject must match the reviewed identity even if the cached user
    // object is inconsistent. This is a fail-closed consistency check only:
    // Supabase still verifies the bearer signature and authorizes every RPC.
    try {
      const claims = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      if (claims.sub !== scope.actor || claims.role !== "authenticated")
        throw changedIdentityError();
    } catch {
      throw changedIdentityError();
    }
    return token;
  };
}

// Recheck after transport completion too, including when the Auth broadcast is
// delayed. A previous-account private response never reaches the application.
export function identityFetch(accessToken, transport = (...args) => fetch(...args)) {
  return async (...args) => {
    await accessToken();
    try {
      return await transport(...args);
    } finally {
      await accessToken();
    }
  };
}
