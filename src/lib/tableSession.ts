// Smart Table Security, customer side: remembers the table session token
// verify-table-pin handed back, so a customer enters the PIN once per visit
// (reloads and "Order again" keep working). Keyed by QR id, so each table's
// token is separate. The server is the only judge of validity: a stored
// token for a session staff have since closed is simply rejected and
// cleared (see Menu.tsx). Losing it (private browsing, cleared storage)
// only means typing the PIN again.

const KEY_PREFIX = "qw_table_session:";

interface StoredSession {
  token: string;
  expiresAt: string;
}

export function getTableSessionToken(qrCodeId: string): string | null {
  try {
    const raw = localStorage.getItem(KEY_PREFIX + qrCodeId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    if (!parsed.token || new Date(parsed.expiresAt).getTime() <= Date.now()) {
      localStorage.removeItem(KEY_PREFIX + qrCodeId);
      return null;
    }
    return parsed.token;
  } catch {
    return null;
  }
}

export function saveTableSessionToken(qrCodeId: string, token: string, expiresAt: string) {
  try {
    localStorage.setItem(KEY_PREFIX + qrCodeId, JSON.stringify({ token, expiresAt } satisfies StoredSession));
  } catch {
    // localStorage unavailable: the token still lives in page state for this visit.
  }
}

export function clearTableSessionToken(qrCodeId: string) {
  try {
    localStorage.removeItem(KEY_PREFIX + qrCodeId);
  } catch {
    // ignore
  }
}

// Every server-side Smart Table Security rejection contains this phrase
// (see the migration's RAISE messages), so the menu can reopen the PIN
// prompt instead of showing a dead-end error.
export function isTablePinError(message: string): boolean {
  return message.toLowerCase().includes("table pin");
}
