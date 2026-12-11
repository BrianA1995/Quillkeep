// Things remembered per computer (which panels are open, a half-made plan…). Never essential:
// an unreadable or full browser store just means starting from the default.
export function recall(key, fallback) {
  try {
    const text = localStorage.getItem(key);
    return text === null ? fallback : JSON.parse(text);
  } catch {
    return fallback;
  }
}

export function remember(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* convenience only */
  }
}
