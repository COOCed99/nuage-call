import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { installEmbedFetch, isEmbeddedRoute } from "./lib/embed";

// Pages embedded in HubSpot authenticate with a bearer token, not cookies.
if (isEmbeddedRoute()) {
  installEmbedFetch();
}

// Register service worker for PWA functionality (not inside HubSpot iframes)
if ('serviceWorker' in navigator && !isEmbeddedRoute()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js')
      .then((registration) => {
        console.log('[PWA] Service Worker registered:', registration.scope);
      })
      .catch((error) => {
        console.error('[PWA] Service Worker registration failed:', error);
      });
  });
}

createRoot(document.getElementById("root")!).render(<App />);
