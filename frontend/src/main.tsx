import React from 'react';
import ReactDOM from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './styles/globals.css';
import App from './App';
import { setAuthToken, setUnauthorizedHandler } from './lib/api';
import { useAuthStore } from './store/authStore';
import { applyTheme, useThemeStore } from './store/themeStore';

// Hydrate runtime singletons before first render.
setAuthToken(useAuthStore.getState().token);
setUnauthorizedHandler(() => {
  useAuthStore.getState().logout();
});
useAuthStore.getState().syncOnLoad?.();
applyTheme(useThemeStore.getState().theme);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
