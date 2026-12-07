import { useCallback, useEffect, useState } from 'react';

function readViewFromUrl(allowedViews, defaultView) {
  const requestedView = new URLSearchParams(window.location.search).get('vista');
  return allowedViews.includes(requestedView) ? requestedView : defaultView;
}

export function useUrlView(allowedViews, defaultView) {
  const [view, setView] = useState(() => readViewFromUrl(allowedViews, defaultView));

  useEffect(() => {
    const syncViewFromUrl = () => {
      const nextView = readViewFromUrl(allowedViews, defaultView);
      const url = new URL(window.location.href);
      if (url.searchParams.get('vista') !== nextView) {
        url.searchParams.set('vista', nextView);
        window.history.replaceState(null, '', url);
      }
      setView(nextView);
    };

    syncViewFromUrl();
    window.addEventListener('popstate', syncViewFromUrl);
    return () => window.removeEventListener('popstate', syncViewFromUrl);
  }, [allowedViews, defaultView]);

  const navigate = useCallback((nextView) => {
    if (!allowedViews.includes(nextView)) {
      throw new Error(`Vista no permitida: ${nextView}`);
    }

    const url = new URL(window.location.href);
    if (url.searchParams.get('vista') !== nextView) {
      url.searchParams.set('vista', nextView);
      window.history.pushState(null, '', url);
    }
    setView(nextView);
  }, [allowedViews]);

  return [view, navigate];
}
