import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { beginResourceInvalidationBatch, endResourceInvalidationBatch } from './resourceInvalidation';

const OperationContext = createContext(null);

export function OperationProvider({ children }) {
  const [activeOperation, setActiveOperation] = useState('');
  const operationInProgress = useRef(false);

  const runOperation = useCallback(async (label, operation) => {
    if (operationInProgress.current) return false;
    operationInProgress.current = true;
    beginResourceInvalidationBatch();
    setActiveOperation(label);
    try {
      return await operation();
    } finally {
      endResourceInvalidationBatch();
      operationInProgress.current = false;
      setActiveOperation('');
    }
  }, []);

  return (
    <OperationContext.Provider value={runOperation}>
      <div inert={Boolean(activeOperation)}>
        {children}
      </div>
      {activeOperation && (
        <div className="app-operation-overlay" role="status" aria-live="polite" aria-busy="true">
          <div className="app-operation-card">
            <LoaderCircle className="app-operation-spinner" size={28} aria-hidden="true" />
            <strong>{activeOperation}</strong>
            <span>Espera a que termine antes de iniciar otro proceso.</span>
          </div>
        </div>
      )}
    </OperationContext.Provider>
  );
}

export function useOperation() {
  const runOperation = useContext(OperationContext);
  if (!runOperation) {
    throw new Error('useOperation debe usarse dentro de OperationProvider');
  }
  return runOperation;
}
