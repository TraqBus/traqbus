import '../../../packages/ui/theme.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { AuthGate } from './auth-gate.tsx';
import { LangProvider } from './lang.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode><LangProvider><AuthGate><App /></AuthGate></LangProvider></StrictMode>,
);
