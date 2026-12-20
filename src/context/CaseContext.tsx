import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { CaseRecord } from '@/types/records';
import { createCase, deleteCase, getAllCases, updateCase } from '@/db/database';

interface CaseContextValue {
  cases: CaseRecord[];
  activeCaseId: string | null;
  activeCase: CaseRecord | null;
  loading: boolean;
  refreshCases: () => Promise<void>;
  createNewCase: (name: string, description?: string) => Promise<CaseRecord>;
  selectCase: (caseId: string) => void;
  renameCase: (caseId: string, name: string, description?: string) => Promise<void>;
  removeCase: (caseId: string) => Promise<void>;
}

const CaseContext = createContext<CaseContextValue | null>(null);
const ACTIVE_CASE_KEY = 'cdr_analyzer_active_case_id';

// Prevent React StrictMode double-mount from creating two default cases concurrently
let initDefaultPromise: Promise<CaseRecord[]> | null = null;

async function ensureCasesInitialized(): Promise<CaseRecord[]> {
  if (!initDefaultPromise) {
    initDefaultPromise = (async () => {
      let list = await getAllCases();
      if (list.length === 0) {
        const def = await createCase(
          'Default Investigation',
          'Initial workspace for CDR & IPDR analysis'
        );
        list = [def];
      } else {
        // Clean up any previously duplicated empty "Default Investigation" cases
        const defaults = list.filter((c) => c.name === 'Default Investigation');
        if (defaults.length > 1) {
          let keptOne = defaults.find(
            (c) => c.cdrCount > 0 || c.ipdrCount > 0 || c.files.length > 0
          );
          if (!keptOne) {
            keptOne = defaults[0];
          }
          for (const d of defaults) {
            if (
              d.id !== keptOne.id &&
              d.cdrCount === 0 &&
              d.ipdrCount === 0 &&
              d.files.length === 0
            ) {
              await deleteCase(d.id);
            }
          }
          list = await getAllCases();
        }
      }
      return list;
    })().finally(() => {
      initDefaultPromise = null;
    });
  }
  return initDefaultPromise;
}

export function CaseProvider({ children }: { children: React.ReactNode }) {
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(() => {
    return localStorage.getItem(ACTIVE_CASE_KEY);
  });
  const [loading, setLoading] = useState(true);

  const refreshCases = useCallback(async () => {
    const list = await ensureCasesInitialized();
    setCases(list);

    setActiveCaseId((current) => {
      const valid = current && list.some((c) => c.id === current);
      const nextId = valid ? current : list[0].id;
      localStorage.setItem(ACTIVE_CASE_KEY, nextId);
      return nextId;
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    refreshCases();
  }, [refreshCases]);

  const createNewCase = useCallback(
    async (name: string, description?: string) => {
      const created = await createCase(name, description);
      await refreshCases();
      setActiveCaseId(created.id);
      localStorage.setItem(ACTIVE_CASE_KEY, created.id);
      return created;
    },
    [refreshCases]
  );

  const selectCase = useCallback((caseId: string) => {
    setActiveCaseId(caseId);
    localStorage.setItem(ACTIVE_CASE_KEY, caseId);
  }, []);

  const renameCase = useCallback(
    async (caseId: string, name: string, description?: string) => {
      await updateCase(caseId, { name, description });
      await refreshCases();
    },
    [refreshCases]
  );

  const removeCase = useCallback(
    async (caseId: string) => {
      await deleteCase(caseId);
      await refreshCases();
    },
    [refreshCases]
  );

  const activeCase = cases.find((c) => c.id === activeCaseId) ?? null;

  return (
    <CaseContext.Provider
      value={{
        cases,
        activeCaseId,
        activeCase,
        loading,
        refreshCases,
        createNewCase,
        selectCase,
        renameCase,
        removeCase,
      }}
    >
      {children}
    </CaseContext.Provider>
  );
}

export function useCases() {
  const ctx = useContext(CaseContext);
  if (!ctx) throw new Error('useCases must be used within CaseProvider');
  return ctx;
}
