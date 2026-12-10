import { useState } from 'react';

const keyFor = (sessionId: string) => `gymjam:dismissed-hints:${sessionId}`;

function read(sessionId: string): string[] {
  try {
    const raw = localStorage.getItem(keyFor(sessionId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Progression hints the user closed in a session, remembered on this device
 * so reopening the session keeps them closed. Storage failures only forget.
 */
export function useDismissedHints(sessionId: string) {
  const [state, setState] = useState(() => ({ sessionId, ids: read(sessionId) }));
  if (state.sessionId !== sessionId) setState({ sessionId, ids: read(sessionId) });

  function dismiss(id: string) {
    const ids = [...state.ids, id];
    setState({ sessionId, ids });
    try {
      localStorage.setItem(keyFor(sessionId), JSON.stringify(ids));
    } catch {
      // Not remembered after a reload; the hint is still closed now.
    }
  }

  return { isDismissed: (id: string) => state.ids.includes(id), dismiss };
}
