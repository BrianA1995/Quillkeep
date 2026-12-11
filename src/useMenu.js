import { useEffect, useState } from 'react';

// State for a right-click menu ({ x, y, ... } or null). Any click, key press or scroll closes it.
export function useMenu() {
  const [menu, setMenu] = useState(null);
  useEffect(() => {
    if (!menu) return undefined;
    const close = () => setMenu(null);
    const events = ['click', 'keydown'];
    events.forEach((e) => window.addEventListener(e, close));
    window.addEventListener('scroll', close, true);
    return () => {
      events.forEach((e) => window.removeEventListener(e, close));
      window.removeEventListener('scroll', close, true);
    };
  }, [menu]);
  return [menu, setMenu];
}
