import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { I18nProvider } from './lib/i18n.jsx';
import { SyncProvider } from './offline/SyncProvider.jsx';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <I18nProvider>
        <SyncProvider>
          <App />
        </SyncProvider>
      </I18nProvider>
    </BrowserRouter>
  </React.StrictMode>
);
