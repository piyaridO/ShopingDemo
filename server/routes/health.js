export async function handleHealth(db, env = {}) {
  try {
    if (!db) {
      return {
        ok: false,
        error: "Database client is not initialized",
        hasHyperdrive: Boolean(env?.HYPERDRIVE),
      };
    }

    let serverTime = null;

    if (typeof db.query === "function") {
      const result = await db.query("SELECT NOW() AS server_time");
      serverTime = result?.rows?.[0]?.server_time ?? null;
    } else if (typeof db === "function") {
      const rows = await db`SELECT NOW() AS server_time`;
      serverTime = rows?.[0]?.server_time ?? null;
    } else {
      throw new Error("Unsupported database client interface");
    }

    return {
      ok: true,
      serverTime,
      hasHyperdrive: Boolean(env?.HYPERDRIVE),
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || String(err),
      hasHyperdrive: Boolean(env?.HYPERDRIVE),
    };
  }
}