import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/nunito';
import './styles/tokens.css';
import './styles/app.css';
import './styles/report.css';
import './styles/mindmap.css';
import './styles/reimbursement.css';
import App from './App.tsx';
import { applyFontPreset, readInitialFontPreset } from './utils/fonts.ts';

void applyFontPreset(readInitialFontPreset());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
