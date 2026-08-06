import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ThemeColorsProvider } from './hooks/useThemeColors';
import { ClickSoundProvider } from './hooks/useClickSound';
import { ApiKeyProvider } from './contexts';
import './src/index.css';
import { version } from './package.json';

// Set document title with version
document.title = `storywell.games v${version}`;

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <ThemeColorsProvider>
      <ClickSoundProvider>
        {/*
          A chave do OpenRouter para a árvore inteira. Fica ACIMA de <App /> para
          que nenhum componente precise recebê-la por prop: quem escreve continua
          sendo o motor, quem lê usa `useApiKey()`.
        */}
        <ApiKeyProvider>
          <App />
        </ApiKeyProvider>
      </ClickSoundProvider>
    </ThemeColorsProvider>
  </React.StrictMode>
);
