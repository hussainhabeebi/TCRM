import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import './styles.css';
import { usePath, Toasts } from './lib.jsx';
import { Desk } from './desk.jsx';
import { Login, Portal, Site } from './public.jsx'; import { SiteMode } from './site.jsx'; import { VendorPage } from './vendor.jsx';

document.documentElement.dataset.theme = localStorage.getItem('theme') || 'light';
function App() {
  const path = usePath(); const desk = path.startsWith('/app');
  // The theme choice belongs to the staff workspace; public pages are always light.
  useEffect(() => { document.documentElement.dataset.theme = desk ? localStorage.getItem('theme') || 'light' : 'light'; if (desk) document.title = 'Talenmark workspace'; }, [desk]);
  return <>{/^\/app\/site(\?|$)/.test(path) ? <SiteMode /> : path.startsWith('/v/') ? <VendorPage token={path.split(/[/?]/)[2]} /> : desk ? <Desk path={path} /> : path.startsWith('/login') ? <Login next={new URLSearchParams(path.split('?')[1]).get('next')} /> : path.startsWith('/portal') ? <Portal /> : <Site path={path} />}<Toasts /></>;
}
createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
