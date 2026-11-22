import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './assets/fonts/fonts.css';
import './index.css';

// Apply the saved theme before React paints so dark mode never flashes light.
// Always set an explicit theme: the compiled DaisyUI palette defaults to the
// dark theme at :root, which would otherwise be paired with the light custom
// tokens (and unreadable text) on pages that render outside the app shell.
const storedTheme = window.localStorage.getItem('theme');
document.documentElement.setAttribute('data-theme', storedTheme === 'dark' ? 'dark' : 'light');

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
