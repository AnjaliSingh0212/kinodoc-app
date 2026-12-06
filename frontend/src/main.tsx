import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Theme } from '@astryxdesign/core/theme';
import { kinodocTheme } from './themes/kinodoc';
import './bones';
import './styles/globals.css';
import App from './App.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Theme theme={kinodocTheme} mode="light">
      <App />
    </Theme>
  </StrictMode>,
);
