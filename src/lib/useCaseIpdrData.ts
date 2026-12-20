import { useCallback, useEffect, useState } from 'react';
import type { IPDRRecord } from '@/types/records';
import { getAllIpdrRecordsForCase } from '@/db/database';
import { useCases } from '@/context/CaseContext';

export function useCaseIpdrData() {
  const { activeCaseId, activeCase } = useCases();
  const [records, setRecords] = useState<IPDRRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!activeCaseId) {
      setRecords([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await getAllIpdrRecordsForCase(activeCaseId);
      setRecords(data);
    } finally {
      setLoading(false);
    }
  }, [activeCaseId]);

  useEffect(() => {
    refresh();
  }, [refresh, activeCase?.ipdrCount]);

  return { records, loading, refresh, activeCase };
}
