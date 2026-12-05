import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Loader2, PackageCheck, Search } from 'lucide-react';
import { Database } from '../db';
import { formatDate, getLocalDate } from '../utils';

interface OutstandingReturn {
  id: string;
  oldBatteryId: string;
  newBatteryId: string;
  dealerId: string;
  dealerName: string | null;
  replacementDate: string;
  settlementType?: string;
  settlementDate?: string;
  reason?: string;
}

const OldBatteryReturns: React.FC = () => {
  const [records, setRecords] = useState<OutstandingReturn[]>([]);
  const [receivedDates, setReceivedDates] = useState<Record<string, string>>({});
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRecords(await Database.getUnreturnedOldBatteryExchanges());
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the outstanding return log.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    window.addEventListener('db-synced', load);
    return () => window.removeEventListener('db-synced', load);
  }, [load]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return records;
    return records.filter(record => [record.oldBatteryId, record.newBatteryId, record.dealerName, record.reason]
      .some(value => String(value || '').toLowerCase().includes(term)));
  }, [records, query]);

  const markReceived = async (record: OutstandingReturn) => {
    const date = receivedDates[record.id] || getLocalDate();
    setSavingId(record.id);
    setError('');
    try {
      await Database.markOldBatteryReceived(record.id, date);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the received date.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-16">
      <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-3"><span className="rounded-xl bg-amber-50 p-2.5 text-amber-700"><PackageCheck size={22} /></span><h1 className="text-xl font-bold text-slate-900">Old battery returns</h1></div>
          <p className="mt-2 text-sm text-slate-500">Exchanges where the dealer has not yet returned the old battery to the factory.</p>
        </div>
        <div className="rounded-xl bg-amber-50 px-4 py-3 text-sm font-bold text-amber-800">{records.length} outstanding</div>
      </header>

      <div className="relative max-w-md"><Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={17} /><input aria-label="Search outstanding returns" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search dealer or battery serial" className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-4 text-sm outline-none focus:border-blue-500" /></div>

      {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-800"><AlertCircle size={18} className="mt-0.5 shrink-0" />{error}</div>}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left">
            <thead><tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500"><th className="px-5 py-4">Dealer</th><th className="px-5 py-4">Old battery</th><th className="px-5 py-4">Replacement</th><th className="px-5 py-4">Exchanged on</th><th className="px-5 py-4">Battery received date</th><th className="px-5 py-4">Action</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? <tr><td colSpan={6} className="py-16 text-center text-sm text-slate-500"><Loader2 className="mx-auto mb-2 animate-spin" />Loading return log…</td></tr>
                : filtered.length ? filtered.map(record => <tr key={record.id} className="text-sm">
                  <td className="px-5 py-4"><div className="font-semibold text-slate-900">{record.dealerName || record.dealerId}</div><div className="mt-1 text-xs text-slate-400">{record.reason || 'No reason recorded'}</div></td>
                  <td className="px-5 py-4 font-mono font-semibold text-slate-800">{record.oldBatteryId}</td>
                  <td className="px-5 py-4 font-mono font-semibold text-blue-700">{record.newBatteryId}</td>
                  <td className="px-5 py-4 text-slate-600">{formatDate(record.replacementDate)}</td>
                  <td className="px-5 py-4"><input type="date" min={record.replacementDate} max={getLocalDate()} value={receivedDates[record.id] || getLocalDate()} onChange={event => setReceivedDates(prev => ({ ...prev, [record.id]: event.target.value }))} className="rounded-lg border border-slate-200 px-3 py-2 text-sm" /></td>
                  <td className="px-5 py-4"><button type="button" disabled={savingId === record.id} onClick={() => void markReceived(record)} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50">{savingId === record.id ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}Mark received</button></td>
                </tr>)
                : <tr><td colSpan={6} className="py-16 text-center"><PackageCheck className="mx-auto mb-3 text-emerald-500" size={28} /><p className="font-semibold text-slate-800">No outstanding old battery returns</p><p className="mt-1 text-sm text-slate-500">New exchanges marked as not received will appear here.</p></td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default OldBatteryReturns;
