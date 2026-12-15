import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { native } from './native';
import './layout.css';
import './motion.css';
import './theme.css';
import './marks.css';
import '@fontsource-variable/hanken-grotesk/wght.css';
import './home.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
if ('serviceWorker' in navigator && import.meta.env.PROD && !native) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
