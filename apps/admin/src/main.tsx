import '@fontsource-variable/anek-latin';
import '@fontsource-variable/anek-devanagari';
import '@fontsource/mukta/400.css';
import '@fontsource/mukta/600.css';
import '@fontsource/mukta/700.css';
import '../../../packages/ui/theme.css';
import './admin.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { AuthGate } from './auth-gate.tsx';
import { LangProvider } from './lang.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode><LangProvider><AuthGate><App /></AuthGate></LangProvider></StrictMode>,
);
