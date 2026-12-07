import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import DialogHost from './components/DialogHost';
import { installDrawerExit } from './lib/drawerExit';
import { installEscapeClose } from './lib/escapeClose';
import './styles/app.css';
import './styles/dataTable.css';
import './styles/drawer.css';
import './styles/responsive.css';

installDrawerExit();
installEscapeClose();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
      <DialogHost />
    </BrowserRouter>
  </React.StrictMode>
);
