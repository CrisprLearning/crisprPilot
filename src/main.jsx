import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import DialogHost from './components/DialogHost';
import ToastHost from './components/ToastRegion';
import { installDrawerExit } from './lib/drawerExit';
import { installEscapeClose } from './lib/escapeClose';
import { isFramedByAnotherSite, leaveForeignFrame } from './lib/frameGuard';
import { installTheme } from './lib/theme';
import './styles/tokens.css';
import './styles/app.css';
import './styles/dataTable.css';
import './styles/drawer.css';
import './components/sectionTabs.css';
import './styles/responsive.css';
import './styles/system.css';
import './styles/firstLoad.css';

installTheme();
installDrawerExit();
installEscapeClose();

// Sign-in and the session check both end on Home: fetch its chunk while the
// browser is idle so the redirect does not wait on the network.
if (['/', '/login'].includes(window.location.pathname)) {
  const warmHome = () => { import('./pages/LandingPage').catch(() => {}); };
  if ('requestIdleCallback' in window) window.requestIdleCallback(warmHome, { timeout: 3000 });
  else window.setTimeout(warmHome, 1500);
}

const root = document.getElementById('root');
if (isFramedByAnotherSite()) {
  leaveForeignFrame(root);
} else {
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <BrowserRouter>
        <App />
        <DialogHost />
        <ToastHost />
      </BrowserRouter>
    </React.StrictMode>
  );
}
