import React from 'react';
import ReactDOM from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './styles/globals.css';
import App from './App';
import { startClickDiagnostics } from './lib/clickDiagnostics';
import { setAuthToken, setUnauthorizedHandler } from './lib/api';
import { useAuthStore } from './store/authStore';
import { applyTheme, useThemeStore } from './store/themeStore';

startClickDiagnostics(); // off unless ?diag=1

// Hydrate runtime singletons before first render.
setAuthToken(useAuthStore.getState().token);
setUnauthorizedHandler(({ code, message }) => {
  // The server already ended this session: clear local state without another API call, and say why.
  useAuthStore.getState().logout({ server: false, notice: code === 'AUTH_REQUIRED' ? undefined : message });
});
useAuthStore.getState().syncOnLoad?.();
applyTheme(useThemeStore.getState().theme);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
