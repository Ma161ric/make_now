import React, { ReactNode, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../auth/authContext';
import { hasOnboarded } from '../utils/onboarding';
import { cloudLoaded } from '../sync/cloudMirror';

interface OnboardingGuardProps {
  children: ReactNode;
}

export const OnboardingGuard: React.FC<OnboardingGuardProps> = ({ children }) => {
  const { firebaseUser, user } = useAuth();
  const uid = firebaseUser?.uid || user?.id || '';
  const [state, setState] = useState<'yes' | 'no' | 'checking'>(() => (uid && hasOnboarded(uid) ? 'yes' : 'checking'));

  useEffect(() => {
    if (!uid) return;
    if (hasOnboarded(uid)) {
      setState('yes');
      return;
    }
    // not on this device yet: maybe on another one; wait briefly for the account's copy
    let alive = true;
    setState('checking');
    cloudLoaded('onboarding').then(() => {
      if (alive) setState(hasOnboarded(uid) ? 'yes' : 'no');
    });
    return () => {
      alive = false;
    };
  }, [uid]);

  if (state === 'checking') return null;
  if (state === 'no') return <Navigate to="/onboarding" replace />;
  return <>{children}</>;
};
