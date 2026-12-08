import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import '@fontsource/plus-jakarta-sans/latin-400.css';
import '@fontsource/plus-jakarta-sans/latin-500.css';
import '@fontsource/plus-jakarta-sans/latin-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import '@fontsource/plus-jakarta-sans/latin-800.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import './index.css';
import App from './App';
import NotificationToast from './components/NotificationToast';
import ServiceWorkerNavigation from './components/ServiceWorkerNavigation';
import { checkForUpdatesOnVisible } from './services/sw-update';

registerSW({ immediate: true, onRegisteredSW: (_url, registration) => registration && checkForUpdatesOnVisible(registration) });

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ServiceWorkerNavigation />
      <NotificationToast />
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
