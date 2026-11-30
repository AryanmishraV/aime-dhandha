// AI voice understanding via the backend, with the offline rule-based parser as fallback.
import { parseDealUtterance, finalizeParsed } from './voiceAssistant.js';

export async function understandDeal(transcript, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch('/api/extract-deal', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ transcript }),
      signal: controller.signal,
    });
    if (response.ok) {
      const { fields } = await response.json();
      const parsed = finalizeParsed({ ...fields });
      if (parsed.found) return { parsed, source: 'ai' };
    }
  } catch {
    // Offline, no backend, or timeout: fall through to the local parser.
  } finally {
    clearTimeout(timer);
  }
  return { parsed: parseDealUtterance(transcript), source: 'offline' };
}
