import { useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { Storefront } from './components/Storefront.tsx';

function getCurrentRoute(): 'store' | 'admin' {
  return window.location.pathname.startsWith('/admin') ? 'admin' : 'store';
}

export default function App() {
  const [route, setRoute] = useState<'store' | 'admin'>(getCurrentRoute);
  // Keep session token strictly in memory so navigation between / and /admin preserves it
  // without persisting credentials to browser storage.
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminUser, setAdminUser] = useState<string | null>(null);

  useEffect(() => {
    function handlePopState() {
      setRoute(getCurrentRoute());
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  function navigate(target: 'store' | 'admin') {
    const nextPath = target === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute(target);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  if (route === 'admin') {
    return (
      <AdminDashboard
        token={adminToken}
        username={adminUser}
        onAuthenticated={(token, username) => {
          setAdminToken(token);
          setAdminUser(username);
        }}
        onLogout={() => {
          setAdminToken(null);
          setAdminUser(null);
        }}
        onNavigateStore={() => navigate('store')}
      />
    );
  }

  return <Storefront onNavigateAdmin={() => navigate('admin')} />;
}
