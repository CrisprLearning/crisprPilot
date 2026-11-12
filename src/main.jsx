import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import DialogHost from './components/DialogHost';
import './styles/app.css';
import './styles/dataTable.css';
import './styles/drawer.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
      <DialogHost />
    </BrowserRouter>
  </React.StrictMode>
);
