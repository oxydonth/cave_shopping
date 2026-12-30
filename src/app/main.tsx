import './zod-setup.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { slots } from '#slots';
import { App } from './App.tsx';
import './base.css';
import { loadConfig } from './config.ts';

void loadConfig();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App slots={slots} />
  </StrictMode>,
);
