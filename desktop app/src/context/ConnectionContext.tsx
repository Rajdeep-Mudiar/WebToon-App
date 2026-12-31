import React, { createContext, useCallback, useContext, useState } from 'react';
import {
  getAllowInsecureHttp,
  getBackendUrl,
  getConnectionMode,
  getImageServerUrl,
  setAllowInsecureHttp as persistInsecureHttp,
  setBackendUrl as persistBackendUrl,
  setConnectionMode as persistConnectionMode,
  setImageServerUrl as persistImageServerUrl,
} from '../api/client';

export type ConnectionMode = 'builtin' | 'remote';

export interface ServerHealthState {
  status: 'idle' | 'checking' | 'online' | 'offline';
  latencyMs?: number;
  message?: string;
  checkedAt?: string;
}

interface ConnectionContextValue {
  connectionMode: ConnectionMode;
  serverUrl: string;
  allowInsecureHttp: boolean;
  imageServerUrl: string;
  imageServerHealth: ServerHealthState;
  serverHealth: ServerHealthState;
  connectionEpoch: number;
  setMode: (mode: ConnectionMode) => void;
  saveServerUrl: (url: string) => void;
  setInsecureHttp: (allow: boolean) => void;
  saveImageServerUrl: (url: string) => void;
  setServerHealth: (state: ServerHealthState) => void;
  setImageServerHealth: (state: ServerHealthState) => void;
  bumpEpoch: () => void;
}

const ConnectionContext = createContext<ConnectionContextValue | null>(null);

export const ConnectionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [connectionMode, setConnModeState] = useState<ConnectionMode>(getConnectionMode());
  const [serverUrl, setServerUrlState] = useState<string>(getBackendUrl());
  const [allowInsecureHttp, setAllowInsecureState] = useState<boolean>(getAllowInsecureHttp());
  const [imageServerUrl, setImageServerState] = useState<string>(getImageServerUrl());
  const [serverHealth, setServerHealth] = useState<ServerHealthState>({ status: 'idle' });
  const [imageServerHealth, setImageServerHealth] = useState<ServerHealthState>({ status: 'idle' });
  const [connectionEpoch, setConnectionEpoch] = useState(0);

  const bumpEpoch = useCallback(() => setConnectionEpoch((n) => n + 1), []);

  const setMode = useCallback((mode: ConnectionMode) => {
    persistConnectionMode(mode);
    setConnModeState(mode);
    setServerHealth({ status: 'idle' });
    setConnectionEpoch((n) => n + 1);
  }, []);

  const saveServerUrl = useCallback((url: string) => {
    persistBackendUrl(url);
    setServerUrlState(getBackendUrl());
    setServerHealth({ status: 'idle' });
    setConnectionEpoch((n) => n + 1);
  }, []);

  const setInsecureHttp = useCallback((allow: boolean) => {
    persistInsecureHttp(allow);
    setAllowInsecureState(allow);
    setConnectionEpoch((n) => n + 1);
  }, []);

  const saveImageServerUrl = useCallback((url: string) => {
    persistImageServerUrl(url);
    setImageServerState(getImageServerUrl());
    setImageServerHealth({ status: 'idle' });
  }, []);

  return (
    <ConnectionContext.Provider
      value={{
        connectionMode,
        serverUrl,
        allowInsecureHttp,
        imageServerUrl,
        imageServerHealth,
        serverHealth,
        connectionEpoch,
        setMode,
        saveServerUrl,
        setInsecureHttp,
        saveImageServerUrl,
        setServerHealth,
        setImageServerHealth,
        bumpEpoch,
      }}
    >
      {children}
    </ConnectionContext.Provider>
  );
};

export function useConnection(): ConnectionContextValue {
  const ctx = useContext(ConnectionContext);
  if (!ctx) throw new Error('useConnection must be used inside ConnectionProvider');
  return ctx;
}
