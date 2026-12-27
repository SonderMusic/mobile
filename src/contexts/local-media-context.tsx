import React, { useEffect } from 'react';
import { setupLocalMediaAutoScan, useLocalMediaStore } from '../stores/local-media-store';

/**
 * Keeps the SQLite local-media index warm for the lifetime of the app.
 * Screens read directly from the zustand store, so this provider is purely
 * about lifecycle (initial load + periodic rescans).
 */
export const LocalMediaProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  useEffect(() => setupLocalMediaAutoScan(), []);
  return <>{children}</>;
};

export { useLocalMediaStore };
