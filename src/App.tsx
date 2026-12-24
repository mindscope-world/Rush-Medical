import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { Storefront } from './components/Storefront.tsx';
import { auth } from './lib/firebase.ts';

function getCurrentRoute(): 'store' | 'admin' {
  return window.location.pathname.startsWith('/admin') ? 'admin' : 'store';
}

export default function App() {
  const [route, setRoute] = useState<'store' | 'admin'>(getCurrentRoute);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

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
        user={firebaseUser}
        authReady={authReady}
        onNavigateStore={() => navigate('store')}
      />
    );
  }

  return <Storefront onNavigateAdmin={() => navigate('admin')} />;
}
