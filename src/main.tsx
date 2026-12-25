import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';
import RenderStage from './components/RenderStage.tsx';
import './index.css';

const isRenderMode =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('render') === '1';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      {isRenderMode ? <RenderStage /> : <App />}
    </ErrorBoundary>
  </StrictMode>
);
