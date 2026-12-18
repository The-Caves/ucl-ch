// Realtime transports are hints, not score authorities. Every hint reloads a
// role/token-scoped RPC snapshot. Missing SDK support or a failing socket must
// never prevent the existing polling path.
export function subscribeLiveSignals(client, topic, onChange, onState = () => {}) {
  let active = true;
  let channel;
  const state = (value) => {
    if (active) onState(value);
  };
  if (
    !/^ucl-(?:event:[0-9a-f-]{36}|cap:[0-9a-f]{64})$/.test(topic || "") ||
    typeof client?.channel !== "function"
  ) {
    state("polling");
    return () => {};
  }
  try {
    channel = client.channel(topic, { config: { private: true } });
    channel.on("broadcast", { event: "changed" }, () => {
      if (active) onChange();
    });
    channel.subscribe((status) => {
      if (!active) return;
      if (status === "SUBSCRIBED") {
        state("realtime");
        // Refresh after join/rejoin, so missed hints never become missed scores.
        onChange();
      } else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(status)) {
        state("polling");
      }
    });
  } catch {
    state("polling");
  }
  return () => {
    active = false;
    if (channel && typeof client.removeChannel === "function") {
      try {
        Promise.resolve(client.removeChannel(channel)).catch(() => {});
      } catch {
        /* the abandoned channel no longer invokes callbacks */
      }
    }
  };
}

// Coalesce bursts, allow one RPC at a time, and replay one invalidation received
// during the read. A pending change is not cleared by a hidden/busy view.
export function createLiveRefresh({
  read,
  eligible = () => true,
  delay = 100,
  schedule = setTimeout,
  cancel = clearTimeout,
}) {
  let pending = false,
    running = false,
    timer = null,
    stopped = false;
  function request() {
    if (stopped) return;
    pending = true;
    if (timer === null && !running && eligible()) {
      timer = schedule(async () => {
        timer = null;
        if (stopped || running || !eligible() || !pending) return;
        pending = false;
        running = true;
        try {
          await read();
        } catch {
          // Last confirmed snapshot remains; fallback will retry.
        } finally {
          running = false;
          if (pending) request();
        }
      }, delay);
    }
  }
  return {
    request,
    stop() {
      stopped = true;
      pending = false;
      if (timer !== null) cancel(timer);
      timer = null;
    },
  };
}

export function pendingRoundStore(storage, key) {
  let memory = null;
  return {
    read() {
      if (memory) return memory;
      try {
        const value = JSON.parse(storage?.getItem(key) || "null");
        if (value?.p_request && value?.p_match && Number.isInteger(value?.p_round)) {
          memory = value;
          return value;
        }
      } catch {
        /* optional browser storage */
      }
      return null;
    },
    save(request) {
      memory = { ...request };
      try {
        storage?.setItem(key, JSON.stringify(memory));
        return Boolean(storage);
      } catch {
        return false;
      }
    },
    clear() {
      memory = null;
      try {
        storage?.removeItem(key);
      } catch {
        /* optional browser storage */
      }
    },
  };
}

export function definitiveScoreError(code) {
  // Explicit SQL rejections are definitive; network/gateway/unknown errors
  // may have lost the ACK after a commit. Retain the same request in that case.
  return ["22023", "23505", "40001", "42501", "P0001"].includes(code);
}

export function scoreFormChanged(previous, next) {
  const a = previous?.match,
    b = next?.match;
  return (
    !a ||
    !b ||
    a.id !== b.id ||
    a.version !== b.version ||
    a.next_round !== b.next_round ||
    a.frozen !== b.frozen ||
    a.status !== b.status
  );
}
