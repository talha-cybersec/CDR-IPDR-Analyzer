import { useCallback, useEffect, useState } from 'react';
import type { CDRRecord } from '@/types/records';
import { getAllCdrRecordsForCase } from '@/db/database';
import { useCases } from '@/context/CaseContext';

export function useCaseCdrData() {
  const { activeCaseId, activeCase } = useCases();
  const [records, setRecords] = useState<CDRRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!activeCaseId) {
      setRecords([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await getAllCdrRecordsForCase(activeCaseId);
      setRecords(data);
    } finally {
      setLoading(false);
    }
  }, [activeCaseId]);

  useEffect(() => {
    refresh();
  }, [refresh, activeCase?.cdrCount]);

  return { records, loading, refresh, activeCase };
}
